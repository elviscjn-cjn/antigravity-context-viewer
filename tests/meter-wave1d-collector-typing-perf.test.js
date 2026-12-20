'use strict';
process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const fxMod = require('../src/renderer/typing-prediction-fx.js');
const storage = require('../lib/meter-storage.js');
const collector = require('../lib/meter-collector.js');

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
  const attrRe = /\[([^\]=*]+)(\*=|=)?"?([^"\]]*)"?\]/g;
  let m;
  while ((m = attrRe.exec(rest)) !== null) {
    const k = m[1].trim();
    const op = m[2] || '';
    const rawExpected = String(m[3] || '').replace(/\s+i$/i, '').trim();
    const caseInsensitive = /\s+i\]$/i.test(m[0]);
    const actual = el.getAttribute(k);
    if (!op) {
      if (actual === null) return false;
    } else if (op === '*=') {
      if (actual === null) return false;
      const hay = caseInsensitive ? actual.toLowerCase() : actual;
      const needle = caseInsensitive ? rawExpected.toLowerCase() : rawExpected;
      if (!hay.includes(needle)) return false;
    } else if (op === '=') {
      if (actual !== rawExpected) return false;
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

function createInstrumentedDomEnv(opts = {}) {
  let now = 2000;
  let rafSeq = 1;
  const rafQueue = new Map();
  let reducedMotion = Boolean(opts.reducedMotion);
  let selectionState = { rangeCount: 0, range: null, focusNode: null, focusOffset: 0 };
  const rangeRectResolver = opts.rangeRectResolver || (() => []);
  const opLog = [];
  const docListeners = new Map();
  let lastMutationCb = null;

  function createElement(tagName, ownerDoc) {
    const listeners = new Map();
    const attrs = new Map();
    const classes = new Set();
    const styleMap = new Map();
    let bcrCount = 0;

    const styleProxy = new Proxy({}, {
      get(_target, prop) {
        if (prop === 'setProperty') {
          return (k, v) => {
            opLog.push({ kind: 'write', tag: el.tagName, attr: el.getAttribute('data-ag-typing-fx') || '', prop: String(k) });
            styleMap.set(String(k), String(v));
          };
        }
        if (prop === 'getPropertyValue') return (k) => styleMap.get(String(k)) || '';
        if (prop === 'removeProperty') {
          return (k) => {
            opLog.push({ kind: 'write', tag: el.tagName, attr: el.getAttribute('data-ag-typing-fx') || '', prop: String(k) });
            styleMap.delete(String(k));
          };
        }
        if (prop === '_map') return styleMap;
        return styleMap.get(String(prop)) || '';
      },
      set(_target, prop, val) {
        opLog.push({ kind: 'write', tag: el.tagName, attr: el.getAttribute('data-ag-typing-fx') || '', prop: String(prop) });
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
      _rect: { left: 100, top: 600, width: 620, height: 40, right: 720, bottom: 640 },
      _computedStyle: {
        display: 'block',
        visibility: 'visible',
        opacity: '1',
        position: 'relative',
        fontSize: '16px',
        lineHeight: '24px',
        fontFamily: 'Segoe UI',
        fontWeight: '400',
        letterSpacing: '0px',
        paddingLeft: '8px',
        paddingTop: '8px',
        paddingRight: '8px',
        paddingBottom: '8px',
        backgroundColor: 'transparent'
      },
      style: styleProxy,
      get _bcrCount() { return bcrCount; },
      resetBcrCount() { bcrCount = 0; },
      get children() { return el.childNodes.filter((n) => n.nodeType === 1); },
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
        bcrCount += 1;
        opLog.push({ kind: 'read-rect', tag: el.tagName, attr: el.getAttribute('data-ag-typing-fx') || el.getAttribute('data-lexical-editor') || '' });
        return { ...el._rect };
      },
      matches(sel) { return matchesSimpleSelector(el, sel); },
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
      querySelector(sel) { return el.querySelectorAll(sel)[0] || null; },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type).add(fn);
      },
      removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
      dispatchEvent(ev) {
        const e = ev || { type: '' };
        if (!e.target) e.target = el;
        if (typeof e.preventDefault !== 'function') {
          e.defaultPrevented = false;
          e.preventDefault = () => { e.defaultPrevented = true; };
        }
        if (typeof e.stopPropagation !== 'function') e.stopPropagation = () => {};
        const set = listeners.get(e.type);
        if (set) for (const fn of Array.from(set)) fn(e);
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
        setTransform() {},
        clearRect() {},
        save() {},
        restore() {},
        translate() {},
        scale() {},
        beginPath() {},
        arc() {},
        rect() {},
        roundRect() {},
        fill() {},
        fillRect() {},
        createRadialGradient() { return { addColorStop() {} }; },
        createLinearGradient() { return { addColorStop() {} }; }
      };
      el.getContext = (kind) => (kind === '2d' ? mockCtx : null);
    }
    return el;
  }

  const doc = {
    hidden: false,
    activeElement: null,
    documentElement: null,
    head: null,
    body: null,
    createElement(tag) { return createElement(tag, doc); },
    createTextNode(val) { return createMockTextNode(val, doc); },
    createRange() {
      return {
        startContainer: null,
        startOffset: 0,
        endContainer: null,
        endOffset: 0,
        collapsed: true,
        setStart(node, off) {
          this.startContainer = node;
          this.startOffset = off;
          if (!this.endContainer) { this.endContainer = node; this.endOffset = off; }
          this.collapsed = (this.startContainer === this.endContainer && this.startOffset === this.endOffset);
        },
        setEnd(node, off) {
          this.endContainer = node;
          this.endOffset = off;
          this.collapsed = (this.startContainer === this.endContainer && this.startOffset === this.endOffset);
        },
        collapse(toStart) {
          if (toStart) { this.endContainer = this.startContainer; this.endOffset = this.startOffset; }
          else { this.startContainer = this.endContainer; this.startOffset = this.endOffset; }
          this.collapsed = true;
        },
        selectNodeContents(node) {
          this.startContainer = node;
          this.startOffset = 0;
          this.endContainer = node;
          this.endOffset = (node.childNodes || []).length;
          this.collapsed = false;
        },
        toString() {
          if (this.startContainer === this.endContainer && this.startContainer?.nodeType === 3) {
            return String(this.startContainer.nodeValue || '').slice(this.startOffset, this.endOffset);
          }
          return '';
        },
        getClientRects() { return rangeRectResolver(this); }
      };
    },
    getElementById(id) {
      const walk = (node) => {
        if (!node) return null;
        if (node.id === id) return node;
        for (const ch of (node.children || [])) {
          const hit = walk(ch);
          if (hit) return hit;
        }
        return null;
      };
      return walk(doc.documentElement);
    },
    querySelectorAll(sel) { return doc.documentElement.querySelectorAll(sel); },
    querySelector(sel) { return doc.documentElement.querySelector(sel); },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { docListeners.get(type)?.delete(fn); },
    dispatchEvent(ev) {
      const set = docListeners.get(ev.type);
      if (set) for (const fn of Array.from(set)) fn(ev);
    }
  };

  doc.documentElement = createElement('html', doc);
  doc.head = createElement('head', doc);
  doc.body = createElement('body', doc);
  doc.body.className = 'theme-standalone dark dark-theme theme-dark';
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  class FakeMutationObserver {
    constructor(cb) {
      this.cb = cb;
      lastMutationCb = cb;
    }
    observe() {}
    disconnect() {
      if (lastMutationCb === this.cb) lastMutationCb = null;
    }
  }

  const win = {
    devicePixelRatio: 1.25,
    performance: { now: () => now },
    MutationObserver: FakeMutationObserver,
    getComputedStyle(el) {
      return el?._computedStyle || {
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
        backgroundColor: 'rgb(20, 20, 20)'
      };
    },
    getSelection() {
      return {
        get rangeCount() { return selectionState.rangeCount; },
        get focusNode() { return selectionState.focusNode; },
        get focusOffset() { return selectionState.focusOffset; },
        getRangeAt(idx) {
          if (idx === 0 && selectionState.range) return selectionState.range;
          throw new Error('Range out of bounds');
        }
      };
    },
    matchMedia(query) {
      const isReduce = String(query).includes('prefers-reduced-motion');
      return {
        matches: isReduce ? reducedMotion : false,
        addEventListener() {},
        removeEventListener() {}
      };
    },
    requestAnimationFrame(cb) {
      const id = rafSeq++;
      rafQueue.set(id, cb);
      return id;
    },
    cancelAnimationFrame(id) { rafQueue.delete(id); },
    addEventListener() {},
    removeEventListener() {}
  };

  function stepFrames(count = 1, dtMs = 16) {
    let executed = 0;
    for (let i = 0; i < count; i++) {
      now += dtMs;
      const batch = Array.from(rafQueue.entries());
      rafQueue.clear();
      if (!batch.length) break;
      for (const [, cb] of batch) {
        cb(now);
        executed += 1;
      }
    }
    return executed;
  }

  function setSelectionRange(range) {
    if (!range) {
      selectionState = { rangeCount: 0, range: null, focusNode: null, focusOffset: 0 };
      return;
    }
    selectionState = {
      rangeCount: 1,
      range,
      focusNode: range.endContainer,
      focusOffset: range.endOffset
    };
  }

  return {
    doc,
    win,
    opLog,
    stepFrames,
    advanceTime: (ms) => { now += ms; },
    setSelectionRange,
    triggerHostMutation: (records = []) => { if (lastMutationCb) lastMutationCb(records); }
  };
}

test('W1-D 1: 打字预测同帧几何测量缓存降次、读写分离顺序与 textarea 镜像精确局部失效验证', () => {
  let caretLeft = 188;
  const env = createInstrumentedDomEnv({
    rangeRectResolver: () => [{ left: caretLeft, top: 610, right: caretLeft, bottom: 630, width: 0, height: 20 }]
  });
  const composer = env.doc.createElement('div');
  composer.className = 'surface-composer';
  composer._rect = { left: 92, top: 592, width: 636, height: 56, right: 728, bottom: 648 };

  const hostParent = env.doc.createElement('div');
  hostParent.className = 'relative w-full';
  hostParent._rect = { left: 100, top: 600, width: 620, height: 40, right: 720, bottom: 640 };

  const editor = env.doc.createElement('div');
  editor.setAttribute('contenteditable', 'true');
  editor.setAttribute('data-lexical-editor', 'true');
  editor.setAttribute('role', 'combobox');
  editor._rect = { left: 100, top: 600, width: 620, height: 40, right: 720, bottom: 640 };

  const p = env.doc.createElement('p');
  p._rect = { left: 108, top: 608, width: 604, height: 24, right: 712, bottom: 632 };
  const txt = env.doc.createTextNode('优化打字预测帧缓存');
  p.appendChild(txt);
  editor.appendChild(p);
  hostParent.appendChild(editor);
  composer.appendChild(hostParent);
  env.doc.body.appendChild(composer);

  const range = env.doc.createRange();
  range.setStart(txt, txt.nodeValue.length);
  range.collapse(true);
  env.setSelectionRange(range);
  env.doc.activeElement = editor;

  const ctrl = fxMod.createTypingPredictionFxController({
    document: env.doc,
    window: env.win,
    initialConfig: fxMod.normalizeTypingPredictionFxConfig({ enabled: true, predictEnabled: true })
  });
  ctrl.start();
  const sess = ctrl.getSessionForTest(editor);
  assert.ok(sess, '应挂载 Lexical 会话');

  // 推进一帧进入新的渲染帧周期，清零计数器测量同帧高频突发事件
  env.stepFrames(1, 16);
  editor.resetBcrCount();
  hostParent.resetBcrCount();
  composer.resetBcrCount();
  fxMod.resetFrameGeometryStatsForTest();
  env.opLog.length = 0;

  // 在同一 16ms 渲染帧周期内连续触发 input + selectionchange + keyup + click + 两次预测更新 + refresh
  txt.nodeValue += 'A';
  caretLeft = 198;
  editor.dispatchEvent({ type: 'input' });
  env.doc.dispatchEvent({ type: 'selectionchange' });
  editor.dispatchEvent({ type: 'keyup', key: 'a' });
  editor.dispatchEvent({ type: 'click' });
  ctrl.setInlinePrediction(editor, { text: '与后端增量扫描', mode: 'inline', source: 'test' });
  ctrl.setInlinePrediction(editor, { text: '与后端增量流式扫描', mode: 'inline', source: 'test' });
  sess.refresh(false);

  const statsSameFrame = fxMod.getFrameGeometryStatsForTest();
  assert.equal(
    editor._bcrCount,
    1,
    `同一帧内多次光标定位与预测更新只应读取宿主 editor.getBoundingClientRect 1 次，实际 ${editor._bcrCount} 次`
  );
  assert.ok(statsSameFrame.domRectCacheHits >= 6, `同帧应产生多次 WeakMap DOMRect 缓存命中，实际 ${statsSameFrame.domRectCacheHits}`);

  // 验证读写分离：单次同步周期内所有 DOMRect 读取均发生在幽灵覆盖层 style 写入之前
  env.opLog.length = 0;
  sess.refresh(false);
  const firstGhostWriteIdx = env.opLog.findIndex((op) => op.kind === 'write' && op.attr === 'ghost-overlay');
  const lastEditorReadIdx = env.opLog.reduce((acc, op, idx) => (op.kind === 'read-rect' ? idx : acc), -1);
  if (firstGhostWriteIdx !== -1 && lastEditorReadIdx !== -1) {
    assert.ok(
      lastEditorReadIdx < firstGhostWriteIdx,
      `全部 DOM 几何读取 (${lastEditorReadIdx}) 必须先于幽灵预测层样式写入 (${firstGhostWriteIdx})`
    );
  }

  // 跨入下一帧后修改编辑器尺寸：frameReadEpoch 随新帧推进并立即感知新几何
  editor._rect = { left: 100, top: 600, width: 680, height: 44, right: 780, bottom: 644 };
  env.stepFrames(1, 16);
  sess.refresh(false);
  assert.equal(sess.getStateForTest().overlayW, 680, '跨帧后应立即读取最新编辑器宽度');

  // 验证 textarea 镜像测量缓存与局部精确失效（镜像写入只失效 mirror/anchor，不击穿宿主 editor 缓存）
  const ta = env.doc.createElement('textarea');
  ta.value = 'first line';
  ta.selectionStart = 10;
  ta.selectionEnd = 10;
  ta._rect = { left: 100, top: 700, width: 500, height: 60, right: 600, bottom: 760 };
  env.doc.body.appendChild(ta);

  const mirrorState = { mirrorEl: null };
  fxMod.bumpFrameReadEpoch(env.win);
  ta.resetBcrCount();
  const edRectTa = ta._rect;
  fxMod.measureCaretInEditor(ta, edRectTa, env.win, env.doc, mirrorState);
  assert.ok(mirrorState.mirrorEl && mirrorState.anchorEl, '应创建持久化复用镜像与锚点节点');
  mirrorState.mirrorEl._rect = { left: -99999, top: 0, width: 500, height: 24, right: -99499, bottom: 24 };
  mirrorState.anchorEl._rect = { left: -99910, top: 4, width: 1, height: 18, right: -99909, bottom: 22 };
  fxMod.bumpFrameReadEpoch(env.win);

  // 先缓存宿主 editor 的同帧 DOMRect
  ctrl.syncTargets();
  editor.resetBcrCount();
  sess.refresh(false);
  const editorReadsBeforeMirrorWrite = editor._bcrCount;

  // 同帧相同文本二次测量：0 镜像写入、0 mirror/anchor getBoundingClientRect
  mirrorState.mirrorEl.resetBcrCount();
  mirrorState.anchorEl.resetBcrCount();
  const mSame1 = fxMod.measureCaretInEditor(ta, edRectTa, env.win, env.doc, mirrorState);
  const mSame2 = fxMod.measureCaretInEditor(ta, edRectTa, env.win, env.doc, mirrorState);
  assert.deepEqual(mSame2, mSame1);
  assert.equal(mirrorState.mirrorEl._bcrCount, 1, '同帧未改镜像内容时连续测量只读 1 次 mirror DOMRect');
  assert.equal(mirrorState.anchorEl._bcrCount, 1, '同帧未改镜像内容时连续测量只读 1 次 anchor DOMRect');

  // 同帧修改 textarea 文本触发镜像节点写入：精确只失效 mirror/anchor，宿主 Lexical editor 缓存不失效
  ta.value = 'first line updated';
  ta.selectionStart = ta.value.length;
  ta.selectionEnd = ta.value.length;
  mirrorState.anchorEl._rect = { left: -99860, top: 4, width: 1, height: 18, right: -99859, bottom: 22 };
  const mUpdated = fxMod.measureCaretInEditor(ta, edRectTa, env.win, env.doc, mirrorState);
  assert.ok(mUpdated.x > mSame1.x, '镜像内容更新后应立即重测新光标 X 坐标');
  assert.equal(mirrorState.mirrorEl._bcrCount, 2, '镜像写入后 mirror DOMRect 应精确重读');
  sess.refresh(false);
  assert.equal(editor._bcrCount, editorReadsBeforeMirrorWrite, '镜像局部失效绝不应击穿宿主 editor 同帧 DOMRect 缓存');

  ctrl.dispose();
});

test('W1-D 2: 幽灵预测层 GPU 合成微淡入样式、prefers-reduced-motion 遵循与 IME/语音输入 0ms 瞬时清除零残留验证', () => {
  const env = createInstrumentedDomEnv({
    rangeRectResolver: () => [{ left: 140, top: 610, right: 140, bottom: 630, width: 0, height: 20 }]
  });
  const composer = env.doc.createElement('div');
  composer.className = 'surface-composer';
  const hostParent = env.doc.createElement('div');
  const editor = env.doc.createElement('div');
  editor.setAttribute('contenteditable', 'true');
  editor.setAttribute('data-lexical-editor', 'true');
  const p = env.doc.createElement('p');
  const txt = env.doc.createTextNode('');
  p.appendChild(txt);
  editor.appendChild(p);
  hostParent.appendChild(editor);

  const micBtn = env.doc.createElement('button');
  micBtn.setAttribute('aria-label', '语音输入');
  composer.appendChild(hostParent);
  composer.appendChild(micBtn);
  env.doc.body.appendChild(composer);

  const range = env.doc.createRange();
  range.setStart(txt, 0);
  range.collapse(true);
  env.setSelectionRange(range);
  env.doc.activeElement = editor;

  const ctrl = fxMod.createTypingPredictionFxController({
    document: env.doc,
    window: env.win,
    initialConfig: fxMod.normalizeTypingPredictionFxConfig({ enabled: true, predictEnabled: true, ghostOpacity: 0.82 })
  });
  ctrl.start();
  const sess = ctrl.getSessionForTest(editor);
  const ghost = sess.ghostOverlayEl;
  const ghostText = ghost.querySelector('[data-ag-typing-fx="ghost-text"]');

  // 1. 验证运行时 CSS 包含 GPU 合成层微淡入与瞬时隐藏规则
  const styleCss = env.doc.getElementById(fxMod.TYPING_PREDICTION_FX_STYLE_TAG_ID).textContent;
  assert.match(styleCss, /@keyframes\s+ag-tfx-ghost-micro-in/);
  assert.match(styleCss, /will-change:\s*transform,\s*opacity/);
  assert.match(styleCss, /data-ag-tfx-instant-hide="true"/);

  // 2. 显示预测时批量应用 GPU 合成层 transform 与 opacity
  ctrl.setInlinePrediction(editor, { text: '帮我检查增量解析游标边界', mode: 'inline', source: 'test' });
  assert.equal(ghost.hidden, false);
  assert.equal(ghostText.textContent, '帮我检查增量解析游标边界');
  assert.equal(ghost.style.transform, 'translate3d(0px, 0px, 0px)');
  assert.equal(ghost.style.opacity, '0.82');

  // 3. IME 组词触发时必须 0ms 瞬时消失（transition: none, opacity: 0, hidden: true, textContent: ''），且 compositionend 后旧预测绝不闪回
  editor.dispatchEvent({ type: 'compositionstart', data: 'j' });
  assert.equal(ghost.hidden, true, 'IME 开始时幽灵层必须同步隐藏');
  assert.equal(ghostText.textContent, '', 'IME 开始时幽灵文本必须清空');
  assert.equal(ghost.style.opacity, '0', 'IME 开始时 opacity 必须瞬时置 0');
  assert.equal(ghost.style.transition, 'none', 'IME 开始时必须禁用过渡以 0ms 消失');
  assert.equal(ghost.getAttribute('data-ag-tfx-instant-hide'), 'true');

  txt.nodeValue = '检查';
  editor.dispatchEvent({ type: 'compositionend', data: '检查' });
  assert.equal(ghost.hidden, true, 'IME 组词结束后旧的过期预测文本绝不可残影闪回');
  assert.equal(ghostText.textContent, '');

  // 4. 语音输入进入录音态 / 外部转写首字写入时 0ms 瞬时消失零重叠
  txt.nodeValue = '';
  ctrl.setInlinePrediction(editor, { text: '继续验证存储缓存隔离性', mode: 'followup', source: 'test' });
  assert.equal(ghost.hidden, false);
  micBtn.setAttribute('data-state', 'listening');
  env.triggerHostMutation([{ type: 'attributes', target: micBtn, attributeName: 'data-state' }]);
  assert.equal(ghost.hidden, true, '进入语音录音态必须 0ms 瞬时清除预测层');
  assert.equal(ghostText.textContent, '');
  assert.equal(ghost.style.transition, 'none');
  assert.equal(ghost.style.opacity, '0');

  // 5. prefers-reduced-motion: reduce 模式下彻底禁用微淡入动画与位移过渡
  micBtn.removeAttribute('data-state');
  ctrl.setReducedMotionForTest(true);
  ctrl.setInlinePrediction(editor, { text: '无障碍静态即时显示', mode: 'followup', source: 'test' });
  assert.equal(ghost.hidden, false);
  assert.equal(ghost.style.animation, 'none');
  assert.equal(ghost.style.transition, 'none');
  assert.equal(ghost.style.transform, 'none');

  ctrl.dispose();
});

test('W1-D 3: 存储与采集 JSON 热路径 mtimeMs+size 未变短路缓存、更新/删除即时感知与跨 agDir/stateDir 严格隔离验证', (t) => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-w1d-cache-iso-'));
  t.after(() => {
    collector.clearIncrementalReadCachesForTest();
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  const agDirA = path.join(tmpRoot, 'env-A', 'ag');
  const agDirB = path.join(tmpRoot, 'env-B', 'ag');
  fs.mkdirSync(agDirA, { recursive: true });
  fs.mkdirSync(agDirB, { recursive: true });

  collector.clearIncrementalReadCachesForTest();

  // 1. 验证 meter-storage safeReadJsonSync 的 mtimeMs+size 缓存命中、返回对象防篡改克隆、更新与删除即时失效
  const fileA = path.join(agDirA, 'sample_state.json');
  const fileB = path.join(agDirB, 'sample_state.json');
  storage.safeWriteJsonSync(fileA, { env: 'A', count: 10, nested: { tag: 'alpha' } });
  storage.safeWriteJsonSync(fileB, { env: 'B', count: 99, nested: { tag: 'beta' } });
  storage.resetJsonReadCacheForTest();

  const readA1 = storage.safeReadJsonSync(fileA, null);
  assert.equal(readA1.ok, true);
  assert.equal(readA1.fromCache, undefined);
  assert.equal(readA1.data.env, 'A');
  // 故意修改首次读回对象，验证不会污染后续缓存命中结果
  readA1.data.env = 'MUTATED_A';
  readA1.data.nested.tag = 'MUTATED_TAG';

  const readA2 = storage.safeReadJsonSync(fileA, null);
  assert.equal(readA2.ok, true);
  assert.equal(readA2.fromCache, true, '文件 mtimeMs+size 未变时应直接命中内存缓存');
  assert.equal(readA2.data.env, 'A', '外部修改上次返回对象不得污染缓存快照');
  assert.equal(readA2.data.nested.tag, 'alpha');

  // 不同目录下同名文件严格按完整规范化路径隔离，绝不串缓存
  const readB1 = storage.safeReadJsonSync(fileB, null);
  assert.equal(readB1.data.env, 'B');
  assert.equal(readB1.data.count, 99);

  // 通过 safeWriteJsonSync 同尺寸原地原子替换（如 10 -> 20 字节数完全相同），必须立即失效并感知新值
  storage.safeWriteJsonSync(fileA, { env: 'A', count: 20, nested: { tag: 'alpha' } });
  const readA3 = storage.safeReadJsonSync(fileA, null);
  assert.equal(readA3.data.count, 20, '文件原子替换更新后即使字节大小相同也必须立即感知新内容');

  // 删除文件后必须立即清除缓存并返回 exists: false
  fs.unlinkSync(fileA);
  const readADeleted = storage.safeReadJsonSync(fileA, { empty: true });
  assert.equal(readADeleted.exists, false);
  assert.deepEqual(readADeleted.data, { empty: true });

  // 2. 验证 meter-collector getPluginSettings / loadCustomPlanSettings / loadSessionStatusStore 热路径缓存与跨目录隔离
  collector.savePluginSettings({
    customPlan: { country: 'US', currency: 'USD' },
    typingPredictionFx: { enabled: true, palette: 'google', beamRange: 310 }
  }, { targetDir: agDirA });
  collector.savePluginSettings({
    customPlan: { country: 'JP', currency: 'JPY' },
    typingPredictionFx: { enabled: false, palette: 'sakura', beamRange: 180 }
  }, { targetDir: agDirB });
  storage.safeWriteJsonSync(path.join(agDirA, 'session_status_v1.json'), {
    version: '1.0.0',
    entries: { '11111111-1111-4111-8111-000000000001': 'in_progress' }
  });
  storage.safeWriteJsonSync(path.join(agDirB, 'session_status_v1.json'), {
    version: '1.0.0',
    entries: { '11111111-1111-4111-8111-000000000001': 'completed' }
  });

  collector.clearIncrementalReadCachesForTest();
  const sA1 = collector.getPluginSettings({ targetDir: agDirA });
  const sB1 = collector.getPluginSettings({ targetDir: agDirB });
  assert.equal(sA1.customPlan.country, 'US');
  assert.equal(sA1.typingPredictionFx.palette, 'google');
  assert.equal(sB1.customPlan.country, 'JP');
  assert.equal(sB1.typingPredictionFx.palette, 'sakura');

  const hitsBeforeRepeat = collector.getIncrementalReadStats().jsonSnapshotCacheHits;
  const sA2 = collector.getPluginSettings({ targetDir: agDirA });
  const sB2 = collector.getPluginSettings({ targetDir: agDirB });
  const hitsAfterRepeat = collector.getIncrementalReadStats().jsonSnapshotCacheHits;
  assert.ok(
    hitsAfterRepeat >= hitsBeforeRepeat + 4,
    `未变配置文件与状态存储二次读取应命中快照缓存 (before=${hitsBeforeRepeat}, after=${hitsAfterRepeat})`
  );
  assert.equal(sA2.typingPredictionFx.beamRange, 310);
  assert.equal(sB2.typingPredictionFx.beamRange, 180);

  // 更新 agDirA 配置后立即感知新值，且 agDirB 不受任何影响
  collector.savePluginSettings({
    typingPredictionFx: { enabled: true, palette: 'aurora', beamRange: 380 }
  }, { targetDir: agDirA });
  const sA3 = collector.getPluginSettings({ targetDir: agDirA });
  const sB3 = collector.getPluginSettings({ targetDir: agDirB });
  assert.equal(sA3.typingPredictionFx.palette, 'aurora');
  assert.equal(sA3.typingPredictionFx.beamRange, 380);
  assert.equal(sB3.typingPredictionFx.palette, 'sakura');
});

test('W1-D 4: 长会话 JSONL 含损坏行、尾部未闭合半行与巨型工具输出时的游标零污染及增量恢复验证', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-w1d-jsonl-recover-'));
  const prevHome = process.env.HOME;
  const prevUserProfile = process.env.USERPROFILE;
  process.env.HOME = root;
  process.env.USERPROFILE = root;
  t.after(() => {
    if (prevHome === undefined) delete process.env.HOME; else process.env.HOME = prevHome;
    if (prevUserProfile === undefined) delete process.env.USERPROFILE; else process.env.USERPROFILE = prevUserProfile;
    collector.clearIncrementalReadCachesForTest();
    collector.transcriptFileCache.clear();
    fs.rmSync(root, { recursive: true, force: true });
  });

  collector.clearIncrementalReadCachesForTest();
  collector.transcriptFileCache.clear();

  const agDir = path.join(root, '.gemini', 'antigravity');
  const convDir = path.join(agDir, 'conversations');
  const cid = '88888888-8888-4888-8888-000000000088';
  const logDir = path.join(agDir, 'brain', cid, '.system_generated', 'logs');
  const stateDir = path.join(root, 'state');
  fs.mkdirSync(convDir, { recursive: true });
  fs.mkdirSync(logDir, { recursive: true });
  fs.mkdirSync(stateDir, { recursive: true });

  const transcriptPath = path.join(logDir, 'transcript.jsonl');
  const baseTs = Date.UTC(2026, 11, 20, 10, 0, 0);

  // 构造 120 轮长会话，夹杂多种损坏行（非 JSON 乱码行、花括号残缺损坏 JSON 行）与大段工具输出
  const initialLines = [];
  let expectedTokensStage1 = 0;
  for (let s = 1; s <= 120; s++) {
    const iso = new Date(baseTs + s * 1000).toISOString();
    if (s % 30 === 0) {
      initialLines.push('<<<CORRUPTED_NON_JSON_DISK_SECTOR_GARBAGE>>>');
      initialLines.push('{"type":"MODEL_RESPONSE","created_at":"2026-12-20T10:00:00Z","broken": }');
    }
    initialLines.push(JSON.stringify({
      type: 'USER_INPUT',
      created_at: iso,
      stepIndex: s * 2 - 1,
      content: `请排查第 ${s} 组模块性能`
    }));
    if (s % 25 === 0) {
      initialLines.push(JSON.stringify({
        type: 'TOOL_RESULT',
        created_at: iso,
        stepIndex: s * 2,
        content: 'X'.repeat(16384)
      }));
    }
    const inp = 1000 + s;
    const out = 200 + (s % 50);
    const cap = 500;
    expectedTokensStage1 += inp + out + cap;
    initialLines.push(JSON.stringify({
      type: 'MODEL_RESPONSE',
      created_at: iso,
      responseId: `w1d_resp_${s}`,
      stepIndex: s * 2,
      chatModel: {
        model: 'MODEL_PLACEHOLDER_M532',
        usage: { inputTokens: inp, outputTokens: out, cacheReadTokens: cap }
      }
    }));
  }

  const committedPrefixText = initialLines.join('\n') + '\n';
  const committedPrefixBytes = Buffer.byteLength(committedPrefixText, 'utf8');

  // 追加半截尚未刷盘结束的 UTF-8 多字节模型响应行（无末尾 } 与 \n）
  const splitLineFullObj = {
    type: 'MODEL_RESPONSE',
    created_at: new Date(baseTs + 200_000).toISOString(),
    responseId: 'w1d_resp_121_split',
    stepIndex: 242,
    content: '多字节中文流式半截测试内容——确保跨块拼接零乱码',
    chatModel: {
      model: 'MODEL_PLACEHOLDER_M532',
      usage: { inputTokens: 3000, outputTokens: 600, cacheReadTokens: 1400 }
    }
  };
  const splitLineBuf = Buffer.from(JSON.stringify(splitLineFullObj), 'utf8');
  // 故意切在多字节 UTF-8 中间且未闭合 JSON
  const splitCutPoint = Math.floor(splitLineBuf.length * 0.55);
  const halfPart1 = splitLineBuf.subarray(0, splitCutPoint);
  const halfPart2 = splitLineBuf.subarray(splitCutPoint);

  fs.writeFileSync(transcriptPath, Buffer.concat([Buffer.from(committedPrefixText, 'utf8'), halfPart1]));

  // 阶段 1：扫描含损坏行 + 尾部半行的长 JSONL
  const st1 = fs.statSync(transcriptPath);
  const inc1 = collector.loadIncrementalTranscriptRecords(transcriptPath, st1);
  assert.equal(inc1.mode, 'full');
  assert.equal(
    inc1.cachedEntry.parsedOffset,
    committedPrefixBytes,
    '尾部半行绝对不能污染 parsedOffset 游标，游标必须精确停在最后一个完整换行符处'
  );
  const usageRecs1 = inc1.records.filter((r) => r.tot > 0);
  assert.equal(usageRecs1.length, 120);
  assert.equal(usageRecs1.reduce((acc, r) => acc + r.tot, 0), expectedTokensStage1);

  const tl1 = collector.parseTranscriptForSessionTimeline(transcriptPath, cid, convDir, 'desktop');
  assert.equal(tl1.calls.length, 120, '会话时间线流式扫描应安全跳过损坏行与未完半行，精确产出 120 条有效调用');
  assert.ok(
    collector.getIncrementalReadStats().transcriptCorruptOrHalfLinesSkipped >= 4,
    '应准确记录被安全跳过的损坏行与尾部半行计数'
  );

  // 阶段 2：宿主补齐尾部半行的剩余字节 + 换行符，并再追加一条损坏行与第 122 条正常调用
  const finalCallObj = {
    type: 'MODEL_RESPONSE',
    created_at: new Date(baseTs + 260_000).toISOString(),
    responseId: 'w1d_resp_122_final',
    stepIndex: 244,
    chatModel: {
      model: 'MODEL_PLACEHOLDER_M532',
      usage: { inputTokens: 2000, outputTokens: 500, cacheReadTokens: 500 }
    }
  };
  const appendBuf = Buffer.concat([
    halfPart2,
    Buffer.from('\n{"corrupt_tail_mid_stream": [1, 2, }\n' + JSON.stringify(finalCallObj) + '\n', 'utf8')
  ]);
  fs.appendFileSync(transcriptPath, appendBuf);
  const futureSec = Math.floor(Date.now() / 1000) + 5;
  fs.utimesSync(transcriptPath, futureSec, futureSec);

  const st2 = fs.statSync(transcriptPath);
  const inc2 = collector.loadIncrementalTranscriptRecords(transcriptPath, st2);
  assert.equal(inc2.mode, 'incremental', '补齐半行后必须走增量续读而非回退全量重扫');
  assert.ok(inc2.bytesRead < committedPrefixBytes, '增量续读读取字节数应远小于历史前缀体积');
  const usageRecs2 = inc2.records.filter((r) => r.tot > 0);
  assert.equal(usageRecs2.length, 122, '之前未闭合的第 121 条与新增第 122 条必须全部无损恢复且零重复');
  assert.equal(
    usageRecs2.reduce((acc, r) => acc + r.tot, 0),
    expectedTokensStage1 + 5000 + 3000
  );

  const tl2 = collector.parseTranscriptForSessionTimeline(transcriptPath, cid, convDir, 'desktop');
  assert.equal(tl2.calls.length, 122, '时间线增量续读应将跨次半行无缝拼合，精确恢复至 122 条调用');
  assert.equal(tl2.calls[120].callId, 'w1d_resp_121_split');
  assert.equal(tl2.calls[120].totalTokens, 5000);
  assert.equal(tl2.calls[121].callId, 'w1d_resp_122_final');
  assert.equal(tl2.calls[121].totalTokens, 3000);

  // 阶段 3：验证带真实 created_at 的非用量事件与损坏行追加命中 collectTokenHistoryAsync 的 noop 快路径
  const histBase = await collector.collectTokenHistoryAsync({ force: true, useWorker: false, stateDir });
  assert.equal(histBase.summary.grandTotalTokens, expectedTokensStage1 + 8000);

  const noopBefore = collector.getIncrementalReadStats().transcriptNoopFastPathHits;
  fs.appendFileSync(
    transcriptPath,
    '{"corrupt_noop_line": ???}\n' + JSON.stringify({
      type: 'USER_INPUT',
      created_at: new Date(baseTs + 300_000).toISOString(),
      content: '仅追加一条带 created_at 的普通用户提问，不含任何新 Token 用量'
    }) + '\n',
    'utf8'
  );
  fs.utimesSync(transcriptPath, futureSec + 10, futureSec + 10);
  collector.expireTokenHistoryTtlForTest();

  const histAfterNoop = await collector.collectTokenHistoryAsync({ useWorker: false, stateDir });
  const noopAfter = collector.getIncrementalReadStats().transcriptNoopFastPathHits;
  assert.equal(histAfterNoop.summary.grandTotalTokens, histBase.summary.grandTotalTokens);
  assert.equal(noopAfter, noopBefore + 1, '带真实 created_at 的非用量追加与损坏行应稳定命中 noop 增量快路径');
});
