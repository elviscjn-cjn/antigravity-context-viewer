'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

const fxMod = require('../src/renderer/typing-prediction-fx.js');

function createMockTextNode(value, ownerDoc) {
  return {
    nodeType: 3,
    nodeValue: String(value ?? ''),
    ownerDocument: ownerDoc,
    parentElement: null,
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

function matchesSingleSelector(el, rawSel) {
  const sel = String(rawSel || '').trim();
  if (!sel) return false;
  let rest = sel;
  const tagMatch = rest.match(/^[a-zA-Z][a-zA-Z0-9-]*/);
  if (tagMatch) {
    if (el.tagName !== tagMatch[0].toUpperCase()) return false;
    rest = rest.slice(tagMatch[0].length);
  }
  const attrRe = /\[([^\]=]+)(?:="([^"]*)")?\]/g;
  let m;
  while ((m = attrRe.exec(rest)) !== null) {
    const k = m[1].trim();
    const expected = m[2];
    const actual = el.getAttribute(k);
    if (expected === undefined) {
      if (actual === null) return false;
    } else if (actual !== expected) {
      return false;
    }
  }
  rest = rest.replace(attrRe, '');
  const idMatches = rest.match(/#[a-zA-Z0-9_\\.-]+/g) || [];
  for (const idTok of idMatches) {
    const wantId = idTok.slice(1).replace(/\\/g, '');
    if (el.id !== wantId) return false;
  }
  rest = rest.replace(/#[a-zA-Z0-9_\\.-]+/g, '');
  const clsMatches = rest.match(/\.[a-zA-Z0-9_-]+/g) || [];
  for (const clsTok of clsMatches) {
    if (!el.classList.contains(clsTok.slice(1))) return false;
  }
  return true;
}

function matchesSimpleSelector(el, sel) {
  return String(sel || '').split(',').some((part) => matchesSingleSelector(el, part));
}

function createMockElement(tagName, ownerDoc, rectCounter) {
  const listeners = new Map();
  const attrs = new Map();
  const classes = new Set();
  const styleMap = new Map();

  const styleProxy = new Proxy({}, {
    get(_target, prop) {
      if (prop === 'setProperty') return (k, v) => { styleMap.set(String(k), String(v)); };
      if (prop === 'getPropertyValue') return (k) => styleMap.get(String(k)) || '';
      if (prop === 'removeProperty') return (k) => { styleMap.delete(String(k)); };
      return styleMap.get(String(prop)) || '';
    },
    set(_target, prop, val) {
      styleMap.set(String(prop), String(val));
      return true;
    }
  });

  const el = {
    nodeType: 1,
    tagName: String(tagName || 'DIV').toUpperCase(),
    ownerDocument: ownerDoc,
    parentElement: null,
    childNodes: [],
    hidden: false,
    disabled: false,
    readOnly: false,
    scrollTop: 0,
    scrollLeft: 0,
    width: 0,
    height: 0,
    value: '',
    selectionStart: 0,
    selectionEnd: 0,
    _rect: { left: 100, top: 400, width: 620, height: 40, right: 720, bottom: 440 },
    _computedStyle: {
      display: 'block',
      visibility: 'visible',
      opacity: '1',
      position: 'relative',
      fontSize: '16px',
      lineHeight: '24px',
      paddingLeft: '8px',
      paddingTop: '8px',
      paddingRight: '8px',
      paddingBottom: '8px',
      backgroundColor: 'transparent'
    },
    style: styleProxy,
    get children() {
      return el.childNodes.filter((n) => n.nodeType === 1);
    },
    get id() { return attrs.get('id') || ''; },
    set id(v) { attrs.set('id', String(v || '')); },
    get className() { return Array.from(classes).join(' '); },
    set className(v) {
      classes.clear();
      String(v || '').split(/\s+/).filter(Boolean).forEach((c) => classes.add(c));
    },
    classList: {
      add(...cs) { cs.forEach((c) => classes.add(c)); },
      remove(...cs) { cs.forEach((c) => classes.delete(c)); },
      contains(c) { return classes.has(c); },
      toggle(c, force) {
        if (force === undefined) {
          if (classes.has(c)) { classes.delete(c); return false; }
          classes.add(c); return true;
        }
        if (force) classes.add(c); else classes.delete(c);
        return Boolean(force);
      }
    },
    get isConnected() {
      let cur = el;
      while (cur) {
        if (cur === ownerDoc.documentElement || cur === ownerDoc.body || cur === ownerDoc.head) return true;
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
        const tn = createMockTextNode(s, ownerDoc);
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
    hasAttribute(k) { return attrs.has(String(k)); },
    removeAttribute(k) { attrs.delete(String(k)); },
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
    getBoundingClientRect() {
      if (rectCounter) rectCounter.count += 1;
      return { ...el._rect };
    },
    matches(sel) {
      return matchesSimpleSelector(el, sel);
    },
    closest(sel) {
      let cur = el;
      while (cur && cur.nodeType === 1) {
        if (matchesSimpleSelector(cur, sel)) return cur;
        cur = cur.parentElement;
      }
      return null;
    },
    querySelectorAll(sel) {
      const out = [];
      const walk = (node) => {
        for (const ch of node.children) {
          if (matchesSimpleSelector(ch, sel)) out.push(ch);
          walk(ch);
        }
      };
      walk(el);
      return out;
    },
    querySelector(sel) {
      return el.querySelectorAll(sel)[0] || null;
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      const e = ev || { type: '' };
      if (!e.target) e.target = el;
      if (typeof e.preventDefault !== 'function') {
        e.defaultPrevented = false;
        e.preventDefault = () => { e.defaultPrevented = true; };
      }
      if (typeof e.stopPropagation !== 'function') {
        e.stopPropagation = () => { };
      }
      const set = listeners.get(e.type);
      if (set) {
        for (const fn of Array.from(set)) fn(e);
      }
      return !e.defaultPrevented;
    }
  };

  if (el.tagName === 'CANVAS') {
    const mockCtx = {
      globalCompositeOperation: 'source-over',
      globalAlpha: 1,
      fillStyle: '#000',
      shadowColor: 'transparent',
      shadowBlur: 0,
      filter: 'none',
      setTransform() { },
      clearRect() { },
      save() { },
      restore() { },
      translate() { },
      scale() { },
      beginPath() { },
      moveTo() { },
      lineTo() { },
      closePath() { },
      arc() { },
      rect() { },
      roundRect() { },
      fill() { },
      fillRect() { },
      createRadialGradient() { return { addColorStop() { } }; },
      createLinearGradient() { return { addColorStop() { } }; }
    };
    el.getContext = (kind) => (kind === '2d' ? mockCtx : null);
  }

  return el;
}

function createSplitPaneTestEnv(opts = {}) {
  let now = 1000;
  let rafSeq = 1;
  const rafQueue = new Map();
  const moInstances = [];
  const rectCounter = { count: 0 };
  const docListeners = new Map();
  const winListeners = new Map();
  let selectionState = { rangeCount: 0, range: null, focusNode: null, focusOffset: 0 };

  const doc = {
    hidden: false,
    visibilityState: 'visible',
    activeElement: null,
    documentElement: null,
    head: null,
    body: null,
    createElement(tag) { return createMockElement(tag, doc, rectCounter); },
    createTextNode(val) { return createMockTextNode(val, doc); },
    createRange() {
      const r = {
        startContainer: null,
        startOffset: 0,
        endContainer: null,
        endOffset: 0,
        collapsed: true,
        setStart(node, off) {
          this.startContainer = node;
          this.startOffset = off;
          if (!this.endContainer) {
            this.endContainer = node;
            this.endOffset = off;
          }
          this.collapsed = (this.startContainer === this.endContainer && this.startOffset === this.endOffset);
        },
        setEnd(node, off) {
          this.endContainer = node;
          this.endOffset = off;
          this.collapsed = (this.startContainer === this.endContainer && this.startOffset === this.endOffset);
        },
        collapse(toStart) {
          if (toStart) {
            this.endContainer = this.startContainer;
            this.endOffset = this.startOffset;
          } else {
            this.startContainer = this.endContainer;
            this.startOffset = this.endOffset;
          }
          this.collapsed = true;
        },
        getClientRects() { return []; },
        getBoundingClientRect() { return { left: 108, top: 408, width: 0, height: 20, right: 108, bottom: 428 }; }
      };
      return r;
    },
    getElementById(id) { return doc.documentElement.querySelector(`#${id}`); },
    querySelector(sel) { return doc.documentElement.querySelector(sel); },
    querySelectorAll(sel) { return doc.documentElement.querySelectorAll(sel); },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { docListeners.get(type)?.delete(fn); },
    dispatchEvent(ev) {
      const e = ev || { type: '' };
      const set = docListeners.get(e.type);
      if (set) for (const fn of Array.from(set)) fn(e);
    },
    getSelection() {
      return {
        rangeCount: selectionState.rangeCount,
        focusNode: selectionState.focusNode,
        focusOffset: selectionState.focusOffset,
        getRangeAt(idx) { return idx === 0 ? selectionState.range : null; }
      };
    }
  };

  doc.documentElement = createMockElement('html', doc, rectCounter);
  doc.head = createMockElement('head', doc, rectCounter);
  doc.body = createMockElement('body', doc, rectCounter);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  class FakeMutationObserver {
    constructor(cb) {
      this._cb = cb;
      this._targets = [];
      this._disconnected = false;
      moInstances.push(this);
    }
    observe(target, options) {
      this._targets.push({ target, options });
    }
    disconnect() {
      this._disconnected = true;
    }
    emit(records) {
      if (this._disconnected) return;
      this._cb(records, this);
    }
  }

  const win = {
    document: doc,
    devicePixelRatio: opts.dpr || 1,
    innerWidth: 1600,
    innerHeight: 900,
    screenX: 80,
    screenY: 60,
    performance: { now: () => now },
    MutationObserver: FakeMutationObserver,
    getComputedStyle(el) { return el?._computedStyle || { display: 'block', visibility: 'visible', opacity: '1' }; },
    getSelection() { return doc.getSelection(); },
    matchMedia() {
      return { matches: false, addEventListener() { }, removeEventListener() { } };
    },
    requestAnimationFrame(cb) {
      const id = rafSeq++;
      rafQueue.set(id, cb);
      return id;
    },
    cancelAnimationFrame(id) {
      rafQueue.delete(id);
    },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { winListeners.get(type)?.delete(fn); },
    dispatchEvent(ev) {
      const e = ev || { type: '' };
      const set = winListeners.get(e.type);
      if (set) for (const fn of Array.from(set)) fn(e);
    }
  };
  doc.defaultView = win;

  const advanceTime = (ms) => { now += ms; };
  const flushRaf = (stepMs = 16) => {
    now += stepMs;
    const batch = Array.from(rafQueue.entries());
    rafQueue.clear();
    for (const [, cb] of batch) cb(now);
    return batch.length;
  };
  const setSelectionRange = (range) => {
    selectionState = {
      rangeCount: range ? 1 : 0,
      range: range || null,
      focusNode: range ? range.endContainer : null,
      focusOffset: range ? range.endOffset : 0
    };
  };

  return { doc, win, moInstances, rectCounter, advanceTime, flushRaf, setSelectionRange };
}

function createDeepNestedLeaf(doc, root, depth, tagList = ['div', 'section', 'pre', 'code', 'span']) {
  let cur = root;
  for (let i = 0; i < depth; i += 1) {
    const child = doc.createElement(tagList[i % tagList.length]);
    cur.appendChild(child);
    cur = child;
  }
  const leafText = doc.createTextNode('stream-token');
  cur.appendChild(leafText);
  return { leafEl: cur, leafText };
}

function mountEditorInContainer(doc, parent, opts = {}) {
  const ed = doc.createElement('div');
  ed.setAttribute('contenteditable', 'true');
  ed.setAttribute('role', 'combobox');
  ed.setAttribute('data-lexical-editor', 'true');
  ed.setAttribute('aria-label', opts.label || 'Message input');
  ed._rect = opts.rect || { left: 100, top: 400, width: 620, height: 40, right: 720, bottom: 440 };
  const p = doc.createElement('p');
  p._rect = { left: 108, top: 408, width: 604, height: 24, right: 712, bottom: 432 };
  const txt = doc.createTextNode(opts.initialText || '');
  p.appendChild(txt);
  ed.appendChild(p);
  parent.appendChild(ed);
  return { editor: ed, p, txt };
}

test('1. 2.43.1 双栏多 conversation-view 集合缓存过滤右栏 24/46/60 层深层流式子树，零重排且保留左栏空闲 followup', async () => {
  const env = createSplitPaneTestEnv();
  const splitShell = env.doc.createElement('div');
  splitShell.id = 'split-shell';
  env.doc.body.appendChild(splitShell);

  const leftConv = env.doc.createElement('div');
  leftConv.setAttribute('data-testid', 'conversation-view');
  const leftViewport = env.doc.createElement('div');
  leftViewport.setAttribute('data-testid', 'autoscroll-viewport');
  leftConv.appendChild(leftViewport);
  splitShell.appendChild(leftConv);

  const leftEd = mountEditorInContainer(env.doc, splitShell, { label: 'Left composer', initialText: '' });

  const rightConv = env.doc.createElement('div');
  rightConv.setAttribute('data-testid', 'conversation-view');
  const rightViewport = env.doc.createElement('div');
  rightViewport.setAttribute('data-testid', 'autoscroll-viewport');
  const rightMd = env.doc.createElement('div');
  rightMd.className = 'markdown-body prose prose-invert';
  rightViewport.appendChild(rightMd);
  rightConv.appendChild(rightViewport);
  splitShell.appendChild(rightConv);

  const deep24 = createDeepNestedLeaf(env.doc, rightMd, 24);
  const deep46 = createDeepNestedLeaf(env.doc, rightConv, 46);
  const deep60 = createDeepNestedLeaf(env.doc, rightConv, 60);

  const toolCard = env.doc.createElement('div');
  toolCard.setAttribute('data-testid', 'tool-call-card');
  rightConv.appendChild(toolCard);
  const deepTool36 = createDeepNestedLeaf(env.doc, toolCard, 36);

  const ctrl = fxMod.createTypingPredictionFxController({
    document: env.doc,
    window: env.win,
    initialConfig: fxMod.normalizeTypingPredictionFxConfig({ enabled: true, predictEnabled: true })
  });
  ctrl.start();

  const sess = ctrl.getSessionForTest(leftEd.editor);
  assert.ok(sess);

  ctrl.setInlinePrediction(leftEd.editor, { text: '继续补充右栏的单元测试', mode: 'followup', source: 'test' });
  assert.equal(sess.ghostOverlayEl.hidden, false);
  assert.equal(sess.getStateForTest().hasPrediction, true);

  const mo = env.moInstances.find((m) => m._targets.some((t) => t.target === splitShell));
  assert.ok(mo);

  const rectBefore = env.rectCounter.count;
  for (let frame = 0; frame < 8; frame += 1) {
    mo.emit([
      { type: 'childList', target: deep24.leafEl, addedNodes: [deep24.leafText], removedNodes: [] },
      { type: 'characterData', target: deep24.leafText },
      { type: 'childList', target: deep46.leafEl, addedNodes: [], removedNodes: [] },
      { type: 'childList', target: deep60.leafEl, addedNodes: [], removedNodes: [] },
      { type: 'characterData', target: deepTool36.leafText }
    ]);
  }

  await new Promise((resolve) => setTimeout(resolve, 70));
  env.flushRaf(16);

  const st = sess.getStateForTest();
  assert.ok(st.cachedChatFlowRootCount >= 3);
  assert.equal(st.metrics.chatFlowSkippedMutations, 40);
  assert.equal(st.metrics.siblingLayoutTriggers, 0);
  assert.equal(env.rectCounter.count, rectBefore);
  assert.equal(st.hasPrediction, true);
  assert.equal(sess.ghostOverlayEl.hidden, false);

  ctrl.dispose();
});

test('2. TTL 内动态新挂载右分栏 54 层深层流式节点与旧右栏断开卸载均可自动刷新缓存且零逃逸', async () => {
  const env = createSplitPaneTestEnv();
  const root = env.doc.createElement('div');
  env.doc.body.appendChild(root);

  const leftConv = env.doc.createElement('div');
  leftConv.setAttribute('data-testid', 'conversation-view');
  const leftViewport = env.doc.createElement('div');
  leftViewport.setAttribute('data-testid', 'autoscroll-viewport');
  leftConv.appendChild(leftViewport);
  root.appendChild(leftConv);

  const leftEd = mountEditorInContainer(env.doc, root, { label: 'Main composer', initialText: 'hello' });

  const ctrl = fxMod.createTypingPredictionFxController({
    document: env.doc,
    window: env.win,
    initialConfig: fxMod.normalizeTypingPredictionFxConfig({ enabled: true, predictEnabled: true })
  });
  ctrl.start();

  const sess = ctrl.getSessionForTest(leftEd.editor);
  const mo = env.moInstances.find((m) => m._targets.some((t) => t.target === root));
  assert.ok(sess && mo);

  const leftLeaf = createDeepNestedLeaf(env.doc, leftViewport, 12);
  mo.emit([{ type: 'characterData', target: leftLeaf.leafText }]);
  assert.equal(sess.getStateForTest().cachedChatFlowRootCount, 2);

  env.advanceTime(200);
  const dynamicRightConv = env.doc.createElement('div');
  dynamicRightConv.setAttribute('data-testid', 'conversation-view');
  root.appendChild(dynamicRightConv);
  const deep54 = createDeepNestedLeaf(env.doc, dynamicRightConv, 54);

  const rectBefore = env.rectCounter.count;
  mo.emit([{ type: 'characterData', target: deep54.leafText }]);
  await new Promise((resolve) => setTimeout(resolve, 65));
  env.flushRaf(16);

  let st = sess.getStateForTest();
  assert.equal(st.metrics.siblingLayoutTriggers, 0);
  assert.equal(st.metrics.chatFlowSkippedMutations, 2);
  assert.equal(st.cachedChatFlowRootCount, 3);
  assert.equal(env.rectCounter.count, rectBefore);

  dynamicRightConv.remove();
  const replacedRightConv = env.doc.createElement('div');
  replacedRightConv.setAttribute('data-testid', 'conversation-view');
  root.appendChild(replacedRightConv);
  const deep32 = createDeepNestedLeaf(env.doc, replacedRightConv, 32);

  mo.emit([{ type: 'childList', target: deep32.leafEl, addedNodes: [], removedNodes: [] }]);
  st = sess.getStateForTest();
  assert.equal(st.metrics.siblingLayoutTriggers, 0);
  assert.equal(st.metrics.chatFlowSkippedMutations, 3);
  assert.equal(st.cachedChatFlowRootCount, 3);

  ctrl.dispose();
});

test('3. 同栏 40 层 .markdown-body / prose 子树被过滤，而同级非消息流布局变更仍正常触发同步', async () => {
  const env = createSplitPaneTestEnv();
  const hostConv = env.doc.createElement('div');
  hostConv.setAttribute('data-testid', 'conversation-view');
  env.doc.body.appendChild(hostConv);

  const mdStream = env.doc.createElement('div');
  mdStream.className = 'prose-lg markdown-body';
  hostConv.appendChild(mdStream);
  const deep40 = createDeepNestedLeaf(env.doc, mdStream, 40);

  const ed = mountEditorInContainer(env.doc, hostConv, { label: 'Inline composer', initialText: 'draft' });
  const siblingAttachmentBar = env.doc.createElement('div');
  siblingAttachmentBar.className = 'composer-attachment-bar';
  hostConv.appendChild(siblingAttachmentBar);

  env.doc.activeElement = ed.editor;
  const ctrl = fxMod.createTypingPredictionFxController({
    document: env.doc,
    window: env.win,
    initialConfig: fxMod.normalizeTypingPredictionFxConfig({ enabled: true, predictEnabled: true })
  });
  ctrl.start();

  const sess = ctrl.getSessionForTest(ed.editor);
  const mo = env.moInstances.find((m) => m._targets.some((t) => t.target === hostConv));
  assert.ok(sess && mo);

  const rectBeforeMd = env.rectCounter.count;
  mo.emit([{ type: 'characterData', target: deep40.leafText }]);
  await new Promise((resolve) => setTimeout(resolve, 65));
  env.flushRaf(16);

  assert.equal(sess.getStateForTest().metrics.chatFlowSkippedMutations, 1);
  assert.equal(sess.getStateForTest().metrics.siblingLayoutTriggers, 0);
  assert.equal(env.rectCounter.count, rectBeforeMd);

  const chip = env.doc.createElement('span');
  siblingAttachmentBar.appendChild(chip);
  const rectBeforeSibling = env.rectCounter.count;
  mo.emit([{ type: 'childList', target: siblingAttachmentBar, addedNodes: [chip], removedNodes: [] }]);
  await new Promise((resolve) => setTimeout(resolve, 65));
  env.flushRaf(16);

  assert.equal(sess.getStateForTest().metrics.siblingLayoutTriggers, 1);
  assert.ok(env.rectCounter.count > rectBeforeSibling);

  ctrl.dispose();
});

test('4. 全局休眠判定覆盖 doc.hidden、Windows 最小化屏外坐标与全屏独立二级页，休眠期零动画帧零几何测量', () => {
  const env = createSplitPaneTestEnv();
  const host = env.doc.createElement('div');
  env.doc.body.appendChild(host);
  const ed = mountEditorInContainer(env.doc, host, { label: 'Composer', initialText: 'abc' });
  env.doc.activeElement = ed.editor;

  const ctrl = fxMod.createTypingPredictionFxController({
    document: env.doc,
    window: env.win,
    initialConfig: fxMod.normalizeTypingPredictionFxConfig({ enabled: true, predictEnabled: true })
  });
  ctrl.start();

  const sess = ctrl.getSessionForTest(ed.editor);
  assert.ok(sess);
  assert.equal(ctrl.isGloballyPaused(), false);
  env.flushRaf(20);
  assert.ok(ctrl.getMetrics().totalFrames >= 1);

  env.win.screenX = -32000;
  env.win.screenY = -32000;
  assert.equal(ctrl.isGloballyPaused(), true);
  assert.equal(ctrl.getMetrics().globallyPaused, true);

  const framesAtMin = ctrl.getMetrics().totalFrames;
  const rectsAtMin = env.rectCounter.count;
  env.win.dispatchEvent({ type: 'resize' });
  ed.editor.dispatchEvent({ type: 'input' });
  env.flushRaf(20);
  env.flushRaf(20);
  assert.equal(ctrl.getMetrics().totalFrames, framesAtMin);
  assert.equal(sess.getStateForTest().rafRunning, false);
  assert.equal(env.rectCounter.count, rectsAtMin);

  env.win.screenX = 120;
  env.win.screenY = 80;
  assert.equal(ctrl.isGloballyPaused(), false);
  env.win.dispatchEvent({ type: 'resize' });
  env.flushRaf(20);
  assert.ok(ctrl.getMetrics().totalFrames > framesAtMin);

  const standaloneIds = [
    'ag-context-insights-page',
    'ag-profile-home-page',
    'ag-community-lounge-page'
  ];
  for (const pageId of standaloneIds) {
    const pageEl = env.doc.createElement('div');
    pageEl.id = pageId;
    env.doc.body.appendChild(pageEl);

    assert.equal(ctrl.isGloballyPaused(), true);
    const framesBeforePage = ctrl.getMetrics().totalFrames;
    const rectsBeforePage = env.rectCounter.count;
    ed.editor.dispatchEvent({ type: 'input' });
    env.flushRaf(20);
    assert.equal(ctrl.getMetrics().totalFrames, framesBeforePage);
    assert.equal(sess.getStateForTest().rafRunning, false);
    assert.equal(env.rectCounter.count, rectsBeforePage);

    pageEl.style.display = 'none';
    assert.equal(ctrl.isGloballyPaused(), false);
    pageEl.remove();
  }

  env.doc.visibilityState = 'hidden';
  assert.equal(ctrl.isGloballyPaused(), true);
  env.doc.dispatchEvent({ type: 'visibilitychange' });
  assert.equal(sess.getStateForTest().rafRunning, false);

  env.doc.visibilityState = 'visible';
  env.doc.hidden = false;
  assert.equal(ctrl.isGloballyPaused(), false);

  ctrl.dispose();
});

test('5. 设置页预览控制器在 Windows 最小化屏外坐标时休眠，且在原生设置页容器内保持正常工作', () => {
  const env = createSplitPaneTestEnv();
  const settingsPage = env.doc.createElement('div');
  settingsPage.id = 'ag-cm-host-settings-page';
  const sec = env.doc.createElement('div');
  sec.id = 'ag-ns-sec-typing-fx';
  const advBody = env.doc.createElement('div');
  advBody.id = 'ag-tfx-advanced-body';
  advBody.hidden = false;
  const card = env.doc.createElement('div');
  card.id = 'ag-tfx-preview-card';
  const stage = env.doc.createElement('div');
  stage.id = 'ag-tfx-preview-stage';
  const editorBox = env.doc.createElement('div');
  editorBox.id = 'ag-tfx-preview-editor';
  const canvas = env.doc.createElement('canvas');
  canvas.id = 'ag-tfx-preview-canvas';
  editorBox.appendChild(canvas);
  stage.appendChild(editorBox);
  card.appendChild(stage);
  advBody.appendChild(card);
  sec.appendChild(advBody);
  settingsPage.appendChild(sec);
  env.doc.body.appendChild(settingsPage);

  const pv = fxMod.createTypingPredictionPreviewController(settingsPage, {
    document: env.doc,
    window: env.win,
    initialConfig: fxMod.normalizeTypingPredictionFxConfig({ enabled: true, predictEnabled: true })
  });
  assert.ok(pv);
  assert.equal(pv.getMetrics().rafActive, true);

  env.win.screenX = -32000;
  pv.syncVisibility();
  assert.equal(pv.getMetrics().rafActive, false);
  assert.equal(pv.getMetrics().pausedReason, 'document_hidden');

  env.win.screenX = 120;
  pv.syncVisibility();
  assert.equal(pv.getMetrics().rafActive, true);

  pv.dispose();
});
