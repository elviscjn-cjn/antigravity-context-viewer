'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const fxMod = require('../src/renderer/typing-prediction-fx.js');

/* ----------------------------------------------------------------------
   轻量可编程 DOM / Canvas 2D / Selection / rAF 模拟环境
   严格复现 Antigravity 2.38.0 Lexical 编辑器 DOM 与 DPR=1.25 实机参数
   ---------------------------------------------------------------------- */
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

function createMockElement(tagName, ownerDoc) {
  const listeners = new Map();
  const attrs = new Map();
  const classes = new Set();
  const styleMap = new Map();

  const styleProxy = new Proxy({}, {
    get(_target, prop) {
      if (prop === 'setProperty') return (k, v) => { styleMap.set(String(k), String(v)); };
      if (prop === 'getPropertyValue') return (k) => styleMap.get(String(k)) || '';
      if (prop === 'removeProperty') return (k) => { styleMap.delete(String(k)); };
      if (prop === '_map') return styleMap;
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
    _rect: { left: 0, top: 0, width: 630, height: 40, right: 630, bottom: 40 },
    _computedStyle: {
      display: 'block',
      visibility: 'visible',
      opacity: '1',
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
    const drawLog = {
      transforms: [],
      composites: [],
      clearCount: 0,
      fillCount: 0,
      fillRectCount: 0
    };
    const mockCtx = {
      _drawLog: drawLog,
      globalCompositeOperation: 'source-over',
      globalAlpha: 1,
      fillStyle: '#000',
      shadowColor: 'transparent',
      shadowBlur: 0,
      filter: 'none',
      setTransform(a, b, c, d, e, f) { drawLog.transforms.push([a, b, c, d, e, f]); },
      clearRect() { drawLog.clearCount += 1; },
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
      fill() {
        drawLog.composites.push(this.globalCompositeOperation);
        drawLog.fillCount += 1;
      },
      fillRect() {
        drawLog.composites.push(this.globalCompositeOperation);
        drawLog.fillRectCount += 1;
      },
      createRadialGradient() { return { addColorStop() { } }; },
      createLinearGradient() { return { addColorStop() { } }; }
    };
    el._mockCtx = mockCtx;
    el.getContext = (kind) => (kind === '2d' ? mockCtx : null);
  }

  return el;
}

function matchesSingleSelector(el, rawSel) {
  const sel = String(rawSel || '').trim();
  if (!sel) return false;
  // 拆分为 tag + #id + .class + [attr=val]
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

function createFakeDomEnv(opts = {}) {
  let now = 1000;
  let rafSeq = 1;
  const rafQueue = new Map();
  let reducedMotion = Boolean(opts.reducedMotion);
  let selectionState = { rangeCount: 0, range: null, focusNode: null, focusOffset: 0 };
  const rangeRectResolver = opts.rangeRectResolver || (() => []);

  const docListeners = new Map();
  const doc = {
    hidden: false,
    activeElement: null,
    documentElement: null,
    head: null,
    body: null,
    createElement(tag) { return createMockElement(tag, doc); },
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
        getClientRects() {
          return rangeRectResolver(this);
        }
      };
      return r;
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
    querySelectorAll(sel) {
      return doc.documentElement.querySelectorAll(sel);
    },
    querySelector(sel) {
      return doc.documentElement.querySelector(sel);
    },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      docListeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      const set = docListeners.get(ev.type);
      if (set) for (const fn of Array.from(set)) fn(ev);
    }
  };

  doc.documentElement = createMockElement('html', doc);
  doc.head = createMockElement('head', doc);
  doc.body = createMockElement('body', doc);
  doc.body.className = 'theme-standalone dark dark-theme theme-dark';
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  const winListeners = new Map();
  const win = {
    devicePixelRatio: opts.dpr ?? 1.25,
    performance: { now: () => now },
    getComputedStyle(el) {
      return el?._computedStyle || {
        display: 'block',
        visibility: 'visible',
        opacity: '1',
        fontSize: '16px',
        lineHeight: '24px',
        paddingLeft: '8px',
        paddingTop: '8px',
        backgroundColor: 'rgb(24, 24, 24)'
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
        addEventListener() { },
        removeEventListener() { }
      };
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
    removeEventListener(type, fn) {
      winListeners.get(type)?.delete(fn);
    }
  };

  function stepFrames(count, dtMs = 16) {
    let executed = 0;
    for (let i = 0; i < count; i++) {
      now += dtMs;
      const batch = Array.from(rafQueue.entries());
      rafQueue.clear();
      if (batch.length === 0) break;
      for (const [, cb] of batch) {
        cb(now);
        executed += 1;
      }
    }
    return executed;
  }

  function advanceTime(ms) {
    now += ms;
  }

  function setSelectionRange(range, focusNode = null, focusOffset = 0) {
    if (!range) {
      selectionState = { rangeCount: 0, range: null, focusNode: null, focusOffset: 0 };
      return;
    }
    selectionState = {
      rangeCount: 1,
      range,
      focusNode: focusNode || range.endContainer,
      focusOffset: focusNode ? focusOffset : range.endOffset
    };
  }

  return {
    doc,
    win,
    stepFrames,
    advanceTime,
    getNow: () => now,
    getPendingRafCount: () => rafQueue.size,
    setSelectionRange,
    setReducedMotion: (v) => { reducedMotion = Boolean(v); }
  };
}

/**
 * 构建与 dom-probe-live.json 一致的 Lexical 输入框 + 外圈光环模拟 DOM。
 */
function buildLiveProbedComposerDom(env) {
  const { doc } = env;
  const hostParent = doc.createElement('div');
  hostParent.className = 'relative w-full';
  hostParent._rect = { left: 834, top: 1019, width: 630, height: 40, right: 1464, bottom: 1059 };

  const editor = doc.createElement('div');
  editor.setAttribute('contenteditable', 'true');
  editor.setAttribute('role', 'combobox');
  editor.setAttribute('aria-label', 'Message input');
  editor.setAttribute('data-lexical-editor', 'true');
  editor.className = 'max-h-[300px] rounded-md cursor-text overflow-x-hidden overflow-y-auto leading-6 p-2 outline-none';
  editor._rect = { left: 834, top: 1019, width: 630, height: 40, right: 1464, bottom: 1059 };
  editor._computedStyle = {
    display: 'block',
    visibility: 'visible',
    opacity: '1',
    fontSize: '16px',
    lineHeight: '24px',
    paddingLeft: '8px',
    paddingTop: '8px',
    paddingRight: '8px',
    paddingBottom: '8px',
    backgroundColor: 'transparent'
  };

  const p = doc.createElement('p');
  p.setAttribute('dir', 'auto');
  p._rect = { left: 842, top: 1027, width: 614, height: 24, right: 1456, bottom: 1051 };
  const span = doc.createElement('span');
  span.setAttribute('data-lexical-text', 'true');
  const txtNode = doc.createTextNode('请帮我检查');
  span.appendChild(txtNode);
  p.appendChild(span);
  editor.appendChild(p);
  hostParent.appendChild(editor);
  doc.body.appendChild(hostParent);

  // 同时放入外圈光环节点以验证挂载/销毁严格隔离
  const glowCanvas = doc.createElement('canvas');
  glowCanvas.className = 'ag-composer-glow-canvas';
  glowCanvas.setAttribute('data-ag-composer-glow', 'webgl');
  doc.body.appendChild(glowCanvas);

  const glowStyle = doc.createElement('style');
  glowStyle.id = 'ag-composer-glow-styles';
  glowStyle.textContent = '.ag-composer-glow-canvas{}';
  doc.head.appendChild(glowStyle);

  return { hostParent, editor, p, span, txtNode, glowCanvas, glowStyle };
}

test('1. typingPredictionFx 配置归一化、12 套色板与越界夹紧', () => {
  const def = fxMod.createDefaultTypingPredictionFxConfig();
  assert.deepEqual(def, {
    enabled: false,
    predictEnabled: false,
    triggerMode: 'always-focus',
    palette: 'starlight',
    beamRange: 250,
    beamSpread: 1.0,
    beamAlpha: 0.78,
    particleDensity: 1.0,
    ghostOpacity: 0.78,
    acceptSweep: true,
    predictBackend: 'host_account',
    predictExternalModel: 'auto',
    predictCustomBaseUrl: '',
    predictCustomModel: '',
    predictCustomApiKey: '',
    predictStrictIsolation: true
  });

  // 越界上下限与非法类型夹紧
  const clampedLow = fxMod.normalizeTypingPredictionFxConfig({
    enabled: 'yes',
    triggerMode: 'invalid-mode',
    palette: 'unknown-palette',
    beamRange: 20,
    beamSpread: 0.05,
    beamAlpha: -1,
    particleDensity: -0.5,
    ghostOpacity: 0.1,
    acceptSweep: 0
  });
  assert.equal(clampedLow.enabled, false);
  assert.equal(clampedLow.triggerMode, 'always-focus');
  assert.equal(clampedLow.palette, 'starlight');
  assert.equal(clampedLow.beamRange, 100);
  assert.equal(clampedLow.beamSpread, 0.5);
  assert.equal(clampedLow.beamAlpha, 0.15);
  assert.equal(clampedLow.particleDensity, 0);
  assert.equal(clampedLow.ghostOpacity, 0.35);
  assert.equal(clampedLow.acceptSweep, true);

  const clampedHigh = fxMod.normalizeTypingPredictionFxConfig({
    enabled: false,
    triggerMode: 'prediction-only',
    palette: 'google-prism', // 原型长 ID 别名兼容
    beamRange: 999,
    beamSpread: 9.9,
    beamAlpha: 3.5,
    particleDensity: 8.8,
    ghostOpacity: 1.5,
    acceptSweep: false
  });
  assert.equal(clampedHigh.enabled, false);
  assert.equal(clampedHigh.triggerMode, 'prediction-only');
  assert.equal(clampedHigh.palette, 'google');
  assert.equal(clampedHigh.beamRange, 420);
  assert.equal(clampedHigh.beamSpread, 2.0);
  assert.equal(clampedHigh.beamAlpha, 1.0);
  assert.equal(clampedHigh.particleDensity, 2.0);
  assert.equal(clampedHigh.ghostOpacity, 0.95);
  assert.equal(clampedHigh.acceptSweep, false);

  // 新色板改名别名兼容（CC / Codex / Harness，保留旧 ID）
  assert.equal(fxMod.normalizeTypingPredictionFxConfig({ palette: 'cc' }).palette, 'claude');
  assert.equal(fxMod.normalizeTypingPredictionFxConfig({ palette: 'CC' }).palette, 'claude');
  assert.equal(fxMod.normalizeTypingPredictionFxConfig({ palette: 'codex' }).palette, 'gpt');
  assert.equal(fxMod.normalizeTypingPredictionFxConfig({ palette: 'Codex' }).palette, 'gpt');
  assert.equal(fxMod.normalizeTypingPredictionFxConfig({ palette: 'harness' }).palette, 'deepseek');
  assert.equal(fxMod.normalizeTypingPredictionFxConfig({ palette: 'Harness' }).palette, 'deepseek');
  assert.equal(fxMod.TYPING_PREDICTION_FX_I18N['typingPredictionFx.palette.google']['zh-CN'], 'Google');
  assert.equal(fxMod.TYPING_PREDICTION_FX_I18N['typingPredictionFx.palette.claude']['zh-CN'], 'CC');
  assert.equal(fxMod.TYPING_PREDICTION_FX_I18N['typingPredictionFx.palette.gpt']['zh-CN'], 'Codex');
  assert.equal(fxMod.TYPING_PREDICTION_FX_I18N['typingPredictionFx.palette.deepseek']['zh-CN'], 'Harness');
  assert.equal(fxMod.TYPING_PREDICTION_FX_I18N['typingPredictionFx.paletteCat.vendor']['zh-CN'], '智能体与工具');
  assert.equal(fxMod.TYPING_PREDICTION_FX_I18N['typingPredictionFx.paletteCat.vendor'].en, 'Tools & Harnesses');

  // 12 套精选色板完整检查（经典 4 + 智能体与工具 3 + 组合光谱 5）
  assert.equal(fxMod.TYPING_PREDICTION_FX_PALETTES.length, 12);
  assert.equal(fxMod.TYPING_PREDICTION_FX_PALETTES.filter((p) => p.category === 'classic').length, 4);
  assert.equal(fxMod.TYPING_PREDICTION_FX_PALETTES.filter((p) => p.category === 'vendor').length, 3);
  assert.equal(fxMod.TYPING_PREDICTION_FX_PALETTES.filter((p) => p.category === 'spectrum').length, 5);
  for (const pal of fxMod.TYPING_PREDICTION_FX_PALETTES) {
    assert.ok(pal.dark.core && pal.dark.haloRGB && pal.dark.particles.length >= 3, `${pal.id} 缺少深色参数`);
    assert.ok(pal.light.core && pal.light.haloRGB && pal.light.particles.length >= 3, `${pal.id} 缺少浅色参数`);
    if (pal.isMulti) {
      assert.ok(Array.isArray(pal.dark.slices) && pal.dark.slices.length >= 3, `${pal.id} 多色深色缺少 slices`);
      assert.ok(Array.isArray(pal.light.slices) && pal.light.slices.length >= 3, `${pal.id} 多色浅色缺少 slices`);
    } else {
      assert.ok(Array.isArray(pal.dark.cones) && pal.dark.cones.length === 2, `${pal.id} 单色深色缺少 cones`);
      assert.ok(Array.isArray(pal.light.cones) && pal.light.cones.length === 2, `${pal.id} 单色浅色缺少 cones`);
    }
  }
});

test('2. 光标坐标换算与偏差实测（实机 Lexical + DPR=1.25 + 多行换行 + 内部滚动）', () => {
  // 场景 A：完全复现 dom-probe-live.json 实机探测坐标
  let activeRects = [{ left: 922, top: 1029, right: 922, bottom: 1049, width: 0, height: 20 }];
  const env = createFakeDomEnv({
    dpr: 1.25,
    rangeRectResolver: (r) => {
      if (r.collapsed) return activeRects;
      return [{ left: 906, top: 1029, right: 922, bottom: 1049, width: 16, height: 20 }];
    }
  });
  const dom = buildLiveProbedComposerDom(env);
  const range = env.doc.createRange();
  range.setStart(dom.txtNode, 5);
  range.collapse(true);
  env.setSelectionRange(range);
  env.doc.activeElement = dom.editor;

  const ctrl = fxMod.createTypingPredictionFxController({
    document: env.doc,
    window: env.win,
    initialConfig: fxMod.normalizeTypingPredictionFxConfig({ enabled: true, predictEnabled: true })
  });
  ctrl.start();
  const sess = ctrl.getSessionForTest(dom.editor);
  assert.ok(sess, '应为 Lexical 编辑器创建独立光效会话');

  const st1 = sess.getStateForTest();
  assert.equal(st1.lastCaretMeasure.source, 'selection-client-rect');
  assert.equal(Math.abs(st1.targetPos.x - 88), 0, '实机光标 X 相对坐标偏差必须为 0.0px');
  assert.equal(Math.abs(st1.targetPos.y - 20), 0, '实机光标 Y 中心偏差必须为 0.0px');
  assert.equal(Math.abs(st1.targetPos.h - 20), 0, '实机光标高度偏差必须为 0.0px');
  const pad = fxMod.TYPING_PREDICTION_FX_CANVAS_PAD;
  assert.ok(pad >= 2 * fxMod.TYPING_PREDICTION_FX_MAX_BLUR, '画布四周羽化余量必须 >= 2 倍最大模糊半径');
  assert.equal(st1.lastDpr, 1.25, '实机 DPR=1.25 必须精确保留');
  assert.equal(sess.canvasEl.width, Math.round((630 + pad * 2) * 1.25), 'Canvas 物理宽度必须包含四周柔光余量并按 DPR=1.25 缩放');
  assert.equal(sess.canvasEl.height, Math.round((40 + pad * 2) * 1.25), 'Canvas 物理高度必须包含四周柔光余量并按 DPR=1.25 缩放');
  const lastTransform = sess.canvasEl._mockCtx._drawLog.transforms.at(-1);
  assert.deepEqual(lastTransform, [1.25, 0, 0, 1.25, pad * 1.25, pad * 1.25], 'Canvas 2D transform 必须按 DPR 缩放并平移余量以 0.0px 对齐光标');

  // 场景 B：行尾折叠 Range getClientRects() 为空 -> 前一字符只读 Range 右边界回退，误差 0.0px
  activeRects = [];
  const beforeEditorKids = dom.editor.childNodes.length;
  dom.editor.dispatchEvent({ type: 'keyup', key: 'ArrowRight' });
  const st2 = sess.getStateForTest();
  assert.equal(st2.lastCaretMeasure.source, 'prev-char-range');
  assert.equal(Math.abs(st2.targetPos.x - 88), 0, '行尾回退 X 偏差必须为 0.0px');
  assert.equal(Math.abs(st2.targetPos.y - 20), 0, '行尾回退 Y 偏差必须为 0.0px');
  assert.equal(dom.editor.childNodes.length, beforeEditorKids, '严禁往 Lexical 内部注入任何节点');

  // 场景 C：多行换行后进入空段落 <p><br></p> + 内部滚动 overflow-y: auto
  const p2 = env.doc.createElement('p');
  p2.setAttribute('dir', 'auto');
  p2._rect = { left: 842, top: 1051, width: 614, height: 24, right: 1456, bottom: 1075 };
  const br = env.doc.createElement('br');
  br._rect = { left: 842, top: 1053, width: 0, height: 20, right: 842, bottom: 1073 };
  p2.appendChild(br);
  dom.editor.appendChild(p2);
  dom.editor._rect = { left: 834, top: 1019, width: 630, height: 64, right: 1464, bottom: 1083 };

  const rangeLine2 = env.doc.createRange();
  rangeLine2.setStart(p2, 0);
  rangeLine2.collapse(true);
  env.setSelectionRange(rangeLine2);
  dom.editor.dispatchEvent({ type: 'input' });
  const st3 = sess.getStateForTest();
  assert.equal(st3.lastCaretMeasure.source, 'block-element-rect');
  assert.equal(Math.abs(st3.targetPos.x - 8), 0, '第 2 行空行 X 应精确对齐左侧 padding 8px');
  assert.equal(Math.abs(st3.targetPos.y - 44), 0, '第 2 行空行 Y 应精确对齐 8 + 24 + 12 = 44px');
  assert.equal(st3.caretVisibleInViewport, true);

  // 模拟内部滚动使第 2 行滚出顶部可视区（top 变成 979，相对 overlay = -40）
  dom.editor.scrollTop = 72;
  p2._rect = { left: 842, top: 979, width: 614, height: 24, right: 1456, bottom: 1003 };
  dom.editor.dispatchEvent({ type: 'scroll' });
  const st4 = sess.getStateForTest();
  assert.equal(st4.caretVisibleInViewport, false, '光标滚出 overflow-y: auto 可视区时应停止悬空绘制');

  // 场景 D：空编辑器 padding + lineHeight * 0.5 兜底，与实机首行垂直中心 0.0px 对齐
  env.setSelectionRange(null);
  dom.editor.scrollTop = 0;
  dom.editor._rect = { left: 834, top: 1019, width: 630, height: 40, right: 1464, bottom: 1059 };
  const emptyMeasure = fxMod.measureCaretInEditor(dom.editor, dom.editor.getBoundingClientRect(), env.win, env.doc);
  assert.equal(emptyMeasure.source, 'padding-lineheight-fallback');
  assert.equal(emptyMeasure.x, 8);
  assert.equal(emptyMeasure.y, 20);
  assert.equal(emptyMeasure.h, 20);

  ctrl.dispose();
});

test('3. 中文 IME 组词/候选确认保护与零拦截宿主键盘', () => {
  const env = createFakeDomEnv({
    dpr: 1.25,
    rangeRectResolver: () => [{ left: 922, top: 1029, right: 922, bottom: 1049, width: 0, height: 20 }]
  });
  const dom = buildLiveProbedComposerDom(env);
  const range = env.doc.createRange();
  range.setStart(dom.txtNode, 5);
  range.collapse(true);
  env.setSelectionRange(range);
  env.doc.activeElement = dom.editor;

  // 放一个真实原生预测节点
  const predEl = env.doc.createElement('span');
  predEl.setAttribute('data-inline-completion', 'true');
  predEl.textContent = '并汇总全部结果';
  dom.hostParent.appendChild(predEl);

  const ctrl = fxMod.createTypingPredictionFxController({
    document: env.doc,
    window: env.win,
    initialConfig: fxMod.normalizeTypingPredictionFxConfig({ enabled: true, predictEnabled: true })
  });
  ctrl.start();
  const sess = ctrl.getSessionForTest(dom.editor);

  assert.equal(sess.getStateForTest().hasPrediction, true, '初始应探测到原生预测节点');
  assert.equal(predEl.getAttribute('data-ag-typing-fx-ghost'), 'true', '应为原生预测节点附加光学遮罩标记');

  // 开始中文 IME 组词：立即抑制预测与遮罩
  dom.editor.dispatchEvent({ type: 'compositionstart', data: 'ni' });
  assert.equal(sess.getStateForTest().isComposing, true);
  assert.equal(sess.getStateForTest().hasPrediction, false, 'IME 组词期间应暂停预测遮罩');
  assert.equal(predEl.getAttribute('data-ag-typing-fx-ghost'), null, 'IME 组词期间应还原宿主预测节点属性');

  // IME 组词中按 Tab / Enter：绝不拦截且不触发采纳扫光
  const imeTabEv = { type: 'keydown', key: 'Tab', isComposing: true, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
  dom.editor.dispatchEvent(imeTabEv);
  assert.equal(imeTabEv.defaultPrevented, false, '绝不可拦截宿主 Tab 键盘事件');

  // 结束中文 IME 组词（候选确认）
  dom.editor.dispatchEvent({ type: 'compositionupdate', data: '你好' });
  dom.editor.dispatchEvent({ type: 'compositionend', data: '你好' });
  assert.equal(sess.getStateForTest().isComposing, false);

  // 70ms 宽限期内按下 Tab 候选确认：必须抑制误判扫光
  env.advanceTime(30);
  const graceTabEv = { type: 'keydown', key: 'Tab', isComposing: false, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
  dom.editor.dispatchEvent(graceTabEv);
  assert.equal(graceTabEv.defaultPrevented, false);
  dom.txtNode.nodeValue += '你好';
  dom.editor.dispatchEvent({ type: 'input' });
  assert.equal(ctrl.getMetrics().sweepsTriggered, 0, 'IME 确认宽限期内严禁误触采纳扫光');

  ctrl.dispose();
});

test('4. 严禁伪造预测内容 + 原生预测渐显 + 真实 Tab 采纳扫光', () => {
  let caretLeft = 922;
  const env = createFakeDomEnv({
    dpr: 1.25,
    rangeRectResolver: () => [{ left: caretLeft, top: 1029, right: caretLeft, bottom: 1049, width: 0, height: 20 }]
  });
  const dom = buildLiveProbedComposerDom(env);
  // 加入实机同款空输入占位符，验证不会被误识别成预测字
  dom.txtNode.nodeValue = '';
  const placeholderP = env.doc.createElement('p');
  placeholderP.className = 'pointer-events-none absolute left-2 right-2 top-2 z-0 select-none';
  placeholderP.textContent = '输入任何问题，输入 @ 提及，输入 / 执行操作';
  dom.hostParent.appendChild(placeholderP);

  const range = env.doc.createRange();
  range.setStart(dom.txtNode, 0);
  range.collapse(true);
  env.setSelectionRange(range);
  env.doc.activeElement = dom.editor;

  const ctrl = fxMod.createTypingPredictionFxController({
    document: env.doc,
    window: env.win,
    initialConfig: { ...fxMod.createDefaultTypingPredictionFxConfig(), enabled: true, predictEnabled: true, triggerMode: 'prediction-only' }
  });
  ctrl.start();
  const sess = ctrl.getSessionForTest(dom.editor);

  assert.equal(sess.getStateForTest().hasPrediction, false, '空输入占位符绝不可被误判为预测字');
  assert.equal(sess.getStateForTest().predictionText, '', '无原生候选时严禁伪造预测文案');
  assert.equal(placeholderP.getAttribute('data-ag-typing-fx-ghost'), null);
  assert.equal(sess.getStateForTest().rafRunning, false, '仅预测字模式且无候选时不应启动空转 rAF');

  // 宿主插入真实原生预测字
  dom.txtNode.nodeValue = '请帮我检查';
  placeholderP.remove();
  const realPred = env.doc.createElement('span');
  realPred.setAttribute('data-inline-completion', 'true');
  realPred.textContent = '最新测试日志与构建结果';
  realPred._rect = { left: 922, top: 1029, width: 176, height: 20, right: 1098, bottom: 1049 };
  dom.hostParent.appendChild(realPred);

  dom.editor.dispatchEvent({ type: 'input' });
  assert.equal(sess.getStateForTest().hasPrediction, true, '应识别真实原生预测层');
  assert.equal(realPred.getAttribute('data-ag-typing-fx-ghost'), 'true');
  assert.equal(realPred.style.getPropertyValue('--ag-tfx-ghost-opacity'), '0.78');

  // 按 Tab 但宿主未改变文本 -> 不误触扫光
  const noopTab = { type: 'keydown', key: 'Tab', defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
  dom.editor.dispatchEvent(noopTab);
  assert.equal(noopTab.defaultPrevented, false, '不得拦截宿主 Tab');
  env.advanceTime(220);
  dom.editor.dispatchEvent({ type: 'keyup', key: 'Tab' });
  assert.equal(ctrl.getMetrics().sweepsTriggered, 0, '宿主未真实采纳文本时不得误触扫光');

  // 按 Tab 且宿主真实采纳（文本增长、光标右移、预测层消失）-> 触发一次性晶化扫光
  const acceptTab = { type: 'keydown', key: 'Tab', defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
  dom.editor.dispatchEvent(acceptTab);
  assert.equal(acceptTab.defaultPrevented, false, '保留宿主原生 Tab 采纳行为');
  dom.txtNode.nodeValue = '请帮我检查最新测试日志与构建结果';
  caretLeft = 1098;
  realPred.remove();
  dom.editor.dispatchEvent({ type: 'input' });
  assert.equal(ctrl.getMetrics().sweepsTriggered, 1, '真实采纳后必须触发 1 次晶化扫光');
  assert.equal(sess.getStateForTest().sweepActive, true);

  // 推进扫光结束后淡出并停帧
  env.stepFrames(80, 16);
  assert.equal(sess.getStateForTest().sweepActive, false);
  assert.equal(sess.getStateForTest().rafRunning, false, '仅预测字模式采纳完成后必须淡出停帧');

  ctrl.dispose();
});

test('5. 深浅主题跟随、prefers-reduced-motion 降级与空闲零帧验证', () => {
  const env = createFakeDomEnv({
    dpr: 1.25,
    rangeRectResolver: () => [{ left: 922, top: 1029, right: 922, bottom: 1049, width: 0, height: 20 }]
  });
  const dom = buildLiveProbedComposerDom(env);
  const range = env.doc.createRange();
  range.setStart(dom.txtNode, 5);
  range.collapse(true);
  env.setSelectionRange(range);
  env.doc.activeElement = dom.editor;

  let isLight = false;
  const ctrl = fxMod.createTypingPredictionFxController({
    document: env.doc,
    window: env.win,
    initialConfig: fxMod.normalizeTypingPredictionFxConfig({ enabled: true, predictEnabled: true }),
    getIsLightTheme: () => isLight
  });
  ctrl.start();
  const sess = ctrl.getSessionForTest(dom.editor);

  // 深色主题渲染使用 lighter 混合
  env.stepFrames(3, 16);
  assert.ok(sess.canvasEl._mockCtx._drawLog.composites.includes('lighter'), '深色主题应使用 lighter 混合模式');

  // 切换为浅色主题：使用 source-over 防过曝
  sess.canvasEl._mockCtx._drawLog.composites.length = 0;
  isLight = true;
  ctrl.notifyThemeChange();
  env.stepFrames(2, 16);
  assert.equal(sess.canvasEl._mockCtx._drawLog.composites.includes('lighter'), false, '浅色主题禁止使用过曝 lighter 混合');
  assert.ok(sess.canvasEl._mockCtx._drawLog.composites.includes('source-over'));

  // 模拟宿主深色类在启动后才异步挂载：仅调用 syncTargets() 也应刷新 isDarkTheme
  isLight = false;
  ctrl.syncTargets();
  assert.equal(ctrl.getMetrics().isDarkTheme, true, 'syncTargets 应自动同步最新宿主深色状态');

  // 失焦并推进淡出 -> 彻底停止 rAF，后续空闲帧严格为 0
  dom.editor.dispatchEvent({ type: 'blur' });
  env.stepFrames(100, 16);
  assert.equal(sess.getStateForTest().rafRunning, false, '失焦淡出后必须彻底停止 rAF');
  assert.equal(env.getPendingRafCount(), 0);
  ctrl.resetMetrics();
  const extraAfterBlur = env.stepFrames(60, 16);
  assert.equal(extraAfterBlur, 0, '失焦停帧后空闲帧必须严格为 0');
  assert.equal(ctrl.getMetrics().totalFrames, 0);

  // 重新聚焦后测试 document.hidden 立即停帧
  dom.editor.dispatchEvent({ type: 'focus' });
  env.stepFrames(2, 16);
  assert.equal(sess.getStateForTest().rafRunning, true);
  env.doc.hidden = true;
  env.doc.dispatchEvent({ type: 'visibilitychange' });
  assert.equal(sess.getStateForTest().rafRunning, false, '页面隐藏时必须立即停止 rAF');
  assert.equal(env.stepFrames(30, 16), 0, '页面隐藏期间空闲帧必须为 0');

  // 恢复可见后测试关闭总开关立即停帧
  env.doc.hidden = false;
  env.doc.dispatchEvent({ type: 'visibilitychange' });
  env.stepFrames(2, 16);
  ctrl.setConfig({ enabled: false });
  assert.equal(sess.getStateForTest().rafRunning, false, '关闭总开关后必须立即停帧');
  assert.equal(env.stepFrames(30, 16), 0, '关闭总开关后空闲帧必须为 0');

  // 减弱动效 prefers-reduced-motion：仅绘制静态单帧，零星尘、零持续 rAF
  ctrl.setConfig({ enabled: true });
  ctrl.setReducedMotionForTest(true);
  assert.equal(sess.getStateForTest().rafRunning, false, '减弱动效模式不得启动连续 rAF');
  assert.equal(sess.getStateForTest().particleCount, 0, '减弱动效模式不得生成漂浮星尘');
  assert.equal(env.stepFrames(30, 16), 0, '减弱动效静止后空闲帧必须为 0');

  ctrl.dispose();
});

test('6. 挂载与销毁严格隔离：绝不注入 Lexical 子节点，绝不影响外圈光环', () => {
  const env = createFakeDomEnv({
    dpr: 1.25,
    rangeRectResolver: () => [{ left: 922, top: 1029, right: 922, bottom: 1049, width: 0, height: 20 }]
  });
  const dom = buildLiveProbedComposerDom(env);
  const initialLexicalHtml = dom.editor.textContent;
  const initialLexicalKids = dom.editor.childNodes.length;

  const ctrl = fxMod.createTypingPredictionFxController({
    document: env.doc,
    window: env.win,
    initialConfig: fxMod.normalizeTypingPredictionFxConfig({ enabled: true, predictEnabled: true })
  });
  ctrl.start();

  // 挂载验证
  assert.equal(dom.editor.childNodes.length, initialLexicalKids, '严禁往 Lexical 内部注入子节点');
  assert.equal(dom.editor.querySelectorAll('[data-ag-typing-fx]').length, 0, 'Lexical 内部不得存在任何打字光效节点');
  assert.equal(dom.hostParent.querySelectorAll('[data-ag-typing-fx="layer"]').length, 1, '仅在直接父级挂载独立覆盖层');
  assert.equal(env.doc.getElementById('ag-typing-fx-styles') !== null, true);

  // 重复 syncTargets 必须幂等
  ctrl.syncTargets();
  assert.equal(dom.hostParent.querySelectorAll('[data-ag-typing-fx="layer"]').length, 1, '重复同步不得残留重复覆盖层');

  // 销毁验证：清理全部打字预测节点，但外圈光环与 Lexical 内容完好无损
  ctrl.dispose();
  assert.equal(env.doc.querySelectorAll('[data-ag-typing-fx]').length, 0, '销毁后不得残留任何 data-ag-typing-fx 节点');
  assert.equal(env.doc.getElementById('ag-typing-fx-styles'), null, '销毁后必须移除 #ag-typing-fx-styles');
  assert.equal(env.doc.querySelectorAll('[data-ag-composer-glow]').length, 1, '销毁绝不可触碰外圈光环节点');
  assert.equal(env.doc.getElementById('ag-composer-glow-styles'), dom.glowStyle, '销毁绝不可移除外圈光环样式');
  assert.equal(dom.editor.textContent, initialLexicalHtml, '销毁绝不可改变宿主草稿内容');
});

test('7. 设置页控件 HTML/CSS 规范、三语零括号与零原型路径泄露校验', () => {
  const html = fxMod.buildTypingPredictionSettingsHtml();
  const css = fxMod.buildTypingPredictionSettingsCss();

  // 确认 12 套色板按钮、2 个触发模式、5 个滑块、采纳扫光开关、恢复默认按钮齐全
  for (const pal of fxMod.TYPING_PREDICTION_FX_PALETTES) {
    assert.ok(html.includes(`data-ag-tfx-palette="${pal.id}"`), `设置页缺少色板按钮 ${pal.id}`);
  }
  assert.ok(html.includes('data-val="always-focus"'));
  assert.ok(html.includes('data-val="prediction-only"'));
  for (const key of ['beamRange', 'beamSpread', 'beamAlpha', 'particleDensity', 'ghostOpacity']) {
    assert.ok(html.includes(`data-ag-tfx-slider="${key}"`), `设置页缺少滑块 ${key}`);
  }
  assert.ok(html.includes('data-ag-tfx-switch="predictEnabled"'));
  assert.ok(html.includes('data-ag-tfx-switch="acceptSweep"'));
  assert.ok(html.includes('id="ag-tfx-btn-reset"'));

  // 严格禁止静态已开启/已关闭冗余文案
  assert.equal(html.includes('已开启'), false, '开关旁禁止静态已开启文案');
  assert.equal(html.includes('已关闭'), false, '开关旁禁止静态已关闭文案');

  // 设置页 CSS 严禁硬编码紫色
  assert.equal(/(?:#(?:8b5cf6|a855f7|9333ea|7c3aed|c084fc)|\bpurple\b)/i.test(css), false, '设置页 CSS 严禁硬编码紫色');

  // 三语文案完整性与严格零中英文括号
  const keys = Object.keys(fxMod.TYPING_PREDICTION_FX_I18N);
  assert.ok(keys.length >= 30, '三语文案键数应覆盖全部分组与色板');
  for (const k of keys) {
    const entry = fxMod.TYPING_PREDICTION_FX_I18N[k];
    for (const lang of ['zh-CN', 'zh-TW', 'en']) {
      const val = entry[lang];
      assert.ok(typeof val === 'string' && val.trim().length > 0, `${k}.${lang} 不得为空`);
      assert.equal(/[()（）]/.test(val), false, `${k}.${lang} 严禁包含中英文括号: ${val}`);
    }
  }

  // 源码禁止原型文件名与本机绝对路径泄露
  const modSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'typing-prediction-fx.js'), 'utf8');
  assert.equal(/打字预测\.html|typing-prediction-preview\.html|预测字\.mp4|预测字提示词/i.test(modSrc), false, '源码严禁泄露原型文件名');
  assert.equal(/[A-Za-z]:\\(?:Users|Desktop|AntigravityContextMeter|Downloads)/i.test(modSrc), false, '源码严禁泄露本机绝对路径');

  // 搜索索引条目结构完整性
  const entries = fxMod.buildTypingPredictionSearchEntries();
  assert.equal(entries.length, 16, '应为全部设置行生成搜索索引条目（含智能续写预测、推理后端及外部模型/自定义端点/严格隔离 3 项）');
  assert.equal(new Set(entries.map((e) => e.id)).size, entries.length, '搜索条目 ID 必须唯一');
});

test('8. 设置页交互绑定、关闭总开关子项派生禁用与恢复默认验证', () => {
  const env = createFakeDomEnv();
  const { doc } = env;
  const sec = doc.createElement('div');
  sec.id = 'ag-ns-sec-typing-fx';
  doc.body.appendChild(sec);

  const swEnabled = doc.createElement('button');
  swEnabled.id = 'ag-tfx-sw-enabled';
  swEnabled.setAttribute('aria-checked', 'true');
  swEnabled.setAttribute('data-ag-tfx-switch', 'enabled');
  sec.appendChild(swEnabled);

  const subRow = doc.createElement('div');
  subRow.setAttribute('data-ag-tfx-subcontrol-row', 'true');
  sec.appendChild(subRow);

  const segGroup = doc.createElement('div');
  segGroup.setAttribute('data-ag-tfx-seg', 'triggerMode');
  const btnAlways = doc.createElement('button');
  btnAlways.setAttribute('data-val', 'always-focus');
  const btnPredOnly = doc.createElement('button');
  btnPredOnly.setAttribute('data-val', 'prediction-only');
  segGroup.appendChild(btnAlways);
  segGroup.appendChild(btnPredOnly);
  subRow.appendChild(segGroup);

  const palGoogle = doc.createElement('button');
  palGoogle.setAttribute('data-ag-tfx-palette', 'google');
  subRow.appendChild(palGoogle);

  const advBtn = doc.createElement('button');
  advBtn.id = 'ag-tfx-toggle-advanced';
  advBtn.setAttribute('aria-expanded', 'false');
  const advLbl = doc.createElement('span');
  advLbl.id = 'ag-tfx-toggle-advanced-label';
  advBtn.appendChild(advLbl);
  const advBody = doc.createElement('div');
  advBody.id = 'ag-tfx-advanced-body';
  advBody.hidden = true;
  sec.appendChild(advBtn);
  sec.appendChild(advBody);

  const slRange = doc.createElement('input');
  slRange.id = 'ag-tfx-sl-beamRange';
  slRange.setAttribute('data-ag-tfx-slider', 'beamRange');
  slRange.value = '250';
  const valRange = doc.createElement('span');
  valRange.id = 'ag-tfx-val-beamRange';
  advBody.appendChild(slRange);
  advBody.appendChild(valRange);

  const swSweep = doc.createElement('button');
  swSweep.id = 'ag-tfx-sw-acceptSweep';
  swSweep.setAttribute('aria-checked', 'true');
  swSweep.setAttribute('data-ag-tfx-switch', 'acceptSweep');
  advBody.appendChild(swSweep);

  const resetBtn = doc.createElement('button');
  resetBtn.id = 'ag-tfx-btn-reset';
  advBody.appendChild(resetBtn);

  const patches = [];
  let resetCalls = 0;
  let stateCfg = fxMod.normalizeTypingPredictionFxConfig({ enabled: true, predictEnabled: true });

  fxMod.initTypingPredictionSettings(doc, {
    onPatch: (p) => {
      patches.push(p);
      stateCfg = fxMod.normalizeTypingPredictionFxConfig({ ...stateCfg, ...p });
      fxMod.renderTypingPredictionSettings(doc, stateCfg);
    },
    onReset: () => {
      resetCalls += 1;
      stateCfg = fxMod.createDefaultTypingPredictionFxConfig();
      fxMod.renderTypingPredictionSettings(doc, stateCfg);
    }
  });
  fxMod.renderTypingPredictionSettings(doc, stateCfg);

  // 切换触发模式与色板
  btnPredOnly.dispatchEvent({ type: 'click' });
  palGoogle.dispatchEvent({ type: 'click' });
  assert.equal(stateCfg.triggerMode, 'prediction-only');
  assert.equal(stateCfg.palette, 'google');
  assert.equal(palGoogle.classList.contains('is-active'), true);

  // 展开高级抽屉并调节滑块
  advBtn.dispatchEvent({ type: 'click' });
  assert.equal(advBody.hidden, false);
  assert.equal(advBtn.getAttribute('aria-expanded'), 'true');
  slRange.value = '360';
  slRange.dispatchEvent({ type: 'input' });
  assert.equal(stateCfg.beamRange, 360);
  assert.equal(valRange.textContent, '360px');

  // 关闭总开关：子项全部派生禁用，且保留已修改参数
  swEnabled.dispatchEvent({ type: 'click' });
  assert.equal(stateCfg.enabled, false);
  assert.equal(stateCfg.palette, 'google', '关闭总开关必须保留原色板参数');
  assert.equal(stateCfg.beamRange, 360, '关闭总开关必须保留原射程参数');
  assert.equal(subRow.classList.contains('ag-tfx-row-disabled'), true);
  assert.equal(btnPredOnly.disabled, true);
  assert.equal(palGoogle.disabled, true);
  assert.equal(slRange.disabled, true);
  assert.equal(swSweep.disabled, true);
  assert.equal(resetBtn.disabled, true);

  // 重新开启并恢复默认
  swEnabled.dispatchEvent({ type: 'click' });
  assert.equal(resetBtn.disabled, false);
  resetBtn.dispatchEvent({ type: 'click' });
  assert.equal(resetCalls, 1);
  assert.equal(stateCfg.palette, 'starlight');
  assert.equal(stateCfg.beamRange, 250);
  assert.equal(valRange.textContent, '250px');
  assert.ok(patches.length >= 4);
});

test('9. 后端持久化读写夹紧与渲染层接线完整性验证', () => {
  const os = require('node:os');
  const collector = require('../lib/meter-collector.js');
  assert.equal(typeof collector.sanitizeTypingPredictionFxPrefs, 'function');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-tfx-settings-'));
  try {
    const settingsPath = path.join(tmpDir, 'custom_plan_v1.json');
    const defLoaded = collector.getPluginSettings({ settingsPath });
    assert.deepEqual(defLoaded.typingPredictionFx, fxMod.createDefaultTypingPredictionFxConfig());

    // 写入越界配置，确认后端持久化前完成夹紧与别名规范化
    collector.savePluginSettings({
      typingPredictionFx: {
        enabled: true,
        triggerMode: 'prediction-only',
        palette: 'aurora-cyan-violet',
        beamRange: 999,
        beamSpread: 0.1,
        beamAlpha: 2.5,
        particleDensity: -3,
        ghostOpacity: 0.99,
        acceptSweep: false
      }
    }, { settingsPath });

    const reloaded = collector.getPluginSettings({ settingsPath });
    assert.deepEqual(reloaded.typingPredictionFx, {
      enabled: true,
      predictEnabled: false,
      triggerMode: 'prediction-only',
      palette: 'aurora',
      beamRange: 420,
      beamSpread: 0.5,
      beamAlpha: 1.0,
      particleDensity: 0,
      ghostOpacity: 0.95,
      acceptSweep: false,
      predictBackend: 'host_account',
      predictExternalModel: 'auto',
      predictCustomBaseUrl: '',
      predictCustomModel: '',
      predictCustomApiKey: '',
      predictStrictIsolation: true
    });

    // null 重置回默认值
    collector.savePluginSettings({ typingPredictionFx: null }, { settingsPath });
    const resetLoaded = collector.getPluginSettings({ settingsPath });
    assert.deepEqual(resetLoaded.typingPredictionFx, fxMod.createDefaultTypingPredictionFxConfig());

    // 通过 buildRenderer 构建到临时目录，验证渲染层接线完整性且不污染工作树产物
    const { buildRenderer } = require('../scripts/build-renderer.js');
    const tmpBundlePath = path.join(tmpDir, 'meter-renderer.tmp.js');
    buildRenderer({ rootDir: ROOT, targetFile: tmpBundlePath });
    const built = fs.readFileSync(tmpBundlePath, 'utf8');
    assert.ok(built.includes('AGTypingPredictionFx'), '构建产物必须包含 AGTypingPredictionFx');
    assert.ok(built.includes('ag-ns-sec-typing-fx'), '构建产物必须包含设置页打字预测光效分组');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('10. 预测字柔光无矩形硬边、底部 1px 平行细光线出现/淡出与高级参数实时预览卡停帧验证', () => {
  const env = createFakeDomEnv({
    dpr: 1.25,
    rangeRectResolver: () => [{ left: 922, top: 1029, right: 922, bottom: 1049, width: 0, height: 20 }]
  });
  const dom = buildLiveProbedComposerDom(env);
  const range = env.doc.createRange();
  range.setStart(dom.txtNode, 5);
  range.collapse(true);
  env.setSelectionRange(range);
  env.doc.activeElement = dom.editor;

  const ctrl = fxMod.createTypingPredictionFxController({
    document: env.doc,
    window: env.win,
    initialConfig: fxMod.normalizeTypingPredictionFxConfig({ enabled: true, predictEnabled: true })
  });
  ctrl.start();

  // 运行时样式不得对 .ag-typing-fx-layer 施加 overflow: hidden 硬切
  const styleText = env.doc.getElementById(fxMod.TYPING_PREDICTION_FX_STYLE_TAG_ID).textContent;
  assert.match(styleText, /\.ag-typing-fx-layer\[data-ag-typing-fx="layer"\][\s\S]*overflow:\s*visible/);
  assert.equal(/\.ag-typing-fx-layer\[data-ag-typing-fx="layer"\][^}]*overflow:\s*hidden/.test(styleText), false, '不得对光束层设置 overflow: hidden');

  const sess = ctrl.getSessionForTest(dom.editor);
  // 注入真实预测字 -> 底部 1px 平行细光线应平滑亮起（lineAlpha > 0.8），且渲染采用纯径向柔光无滤镜硬切
  ctrl.setInlinePrediction(dom.editor, { text: '并汇总全部结果', mode: 'inline', source: 'test' });
  env.stepFrames(24, 16);
  assert.ok(sess.getStateForTest().lineAlpha > 0.85, '有预测字时底部平行细光线必须平滑亮起');
  assert.ok(sess.getStateForTest().canvasPad >= 2 * sess.getStateForTest().maxBlurRadius);

  // 预测字消失 -> 底部平行细光线应平滑淡出至 0
  ctrl.clearInlinePrediction(dom.editor);
  env.stepFrames(40, 16);
  assert.ok(sess.getStateForTest().lineAlpha < 0.02, '无预测字时底部平行细光线必须平滑淡出');
  ctrl.dispose();

  // 设置页实时预览卡：验证展开运行、收起/滚出视口/窗口隐藏立即停帧，且共用 renderTypingPredictionBeamFrame
  const root = env.doc.createElement('div');
  const sec = env.doc.createElement('div');
  sec.id = 'ag-ns-sec-typing-fx';
  const advBody = env.doc.createElement('div');
  advBody.id = 'ag-tfx-advanced-body';
  advBody.hidden = true;
  const card = env.doc.createElement('div');
  card.id = 'ag-tfx-preview-card';
  const stage = env.doc.createElement('div');
  stage.id = 'ag-tfx-preview-stage';
  const editorBox = env.doc.createElement('div');
  editorBox.id = 'ag-tfx-preview-editor';
  const pvCanvas = env.doc.createElement('canvas');
  pvCanvas.id = 'ag-tfx-preview-canvas';
  editorBox.appendChild(pvCanvas);
  stage.appendChild(editorBox);
  card.appendChild(stage);
  advBody.appendChild(card);
  sec.appendChild(advBody);
  root.appendChild(sec);
  env.doc.body.appendChild(root);

  const pv = fxMod.createTypingPredictionPreviewController(root, {
    document: env.doc,
    window: env.win,
    initialConfig: fxMod.normalizeTypingPredictionFxConfig({ enabled: true, predictEnabled: true })
  });
  assert.ok(pv);
  assert.equal(pv.getMetrics().rafActive, false, '折叠收起时预测字预览卡必须停帧');
  advBody.hidden = false;
  pv.syncVisibility();
  assert.equal(pv.getMetrics().rafActive, true, '展开后预测字预览卡应运行');
  const beforeFrames = pv.getMetrics().frameCount;
  pv.setConfig({ ...fxMod.createDefaultTypingPredictionFxConfig(), palette: 'google', beamRange: 360 });
  assert.ok(pv.getMetrics().frameCount > beforeFrames, '切换色板与滑杆参数后应立即重绘预览');
  pv.setIntersectingForTest(false);
  assert.equal(pv.getMetrics().rafActive, false);
  assert.equal(pv.getMetrics().pausedReason, 'out_of_viewport');
  pv.setIntersectingForTest(true);
  assert.equal(pv.getMetrics().rafActive, true);
  env.doc.hidden = true;
  env.doc.dispatchEvent({ type: 'visibilitychange' });
  assert.equal(pv.getMetrics().rafActive, false);
  assert.equal(pv.getMetrics().pausedReason, 'document_hidden');
  pv.dispose();
});

test('11. 回车/Shift+Enter 换行时彩色光标与隐字提示精准落到新行，不再残留于上一行末尾', () => {
  // 模拟 Lexical 常见换行形态：第 1 行「测试」在 y=20 (top=1029..1049, right=874)，第 2 行在 y=44 (top=1053..1073, left=842)，第 3 行在 y=68 (top=1077..1097, left=842)
  let charRectResolver = () => [];
  const env = createFakeDomEnv({
    dpr: 1.25,
    rangeRectResolver: (r) => {
      if (r.collapsed) return [];
      return charRectResolver(r);
    }
  });
  const dom = buildLiveProbedComposerDom(env);
  dom.editor._rect = { left: 834, top: 1019, width: 630, height: 96, right: 1464, bottom: 1115 };
  dom.p._rect = { left: 842, top: 1027, width: 614, height: 72, right: 1456, bottom: 1099 };
  dom.txtNode.nodeValue = '测试';
  const br1 = env.doc.createElement('br');
  br1._rect = { left: 874, top: 1029, width: 0, height: 20, right: 874, bottom: 1049 };
  const br2 = env.doc.createElement('br');
  br2._rect = { left: 842, top: 1053, width: 0, height: 20, right: 842, bottom: 1073 };
  dom.p.appendChild(br1);
  dom.p.appendChild(br2);

  // 1) Lexical Shift+Enter: <p><span>测试</span><br><br></p> 光标在 (p, 2)
  const rB1 = env.doc.createRange();
  rB1.setStart(dom.p, 2);
  rB1.collapse(true);
  env.setSelectionRange(rB1);
  env.doc.activeElement = dom.editor;

  const ctrl = fxMod.createTypingPredictionFxController({
    document: env.doc,
    window: env.win,
    initialConfig: fxMod.normalizeTypingPredictionFxConfig({ enabled: true, predictEnabled: true })
  });
  ctrl.start();
  const sess = ctrl.getSessionForTest(dom.editor);
  assert.ok(sess);

  const stB1 = sess.getStateForTest();
  assert.equal(stB1.targetPos.x, 8, 'Shift+Enter 后彩色光标 X 应在第二行行首 8px，不能留在第一行末尾 40px');
  assert.equal(stB1.targetPos.y, 44, 'Shift+Enter 后彩色光标 Y 应在第二行中心 44px，不能留在第一行 20px');

  // 同步检查隐字提示浮层位置：top 应与第二行顶部对齐，textIndent 为 0px
  ctrl.setInlinePrediction(dom.editor, { text: '第二行续写', mode: 'inline', source: 'test' });
  assert.equal(sess.ghostOverlayEl.hidden, false);
  assert.equal(sess.ghostOverlayEl.style.top, '32.00px', '隐字提示 top 应随光标落至第二行 44 - 12 = 32px');
  assert.equal(sess.ghostOverlayEl.style.textIndent, '0.00px', '隐字提示 textIndent 在新行行首应为 0px');

  // 2) Lexical 连续两次换行: <p><span>测试</span><br><br><br></p> 光标在第 3 行 (p, 3)
  const br3 = env.doc.createElement('br');
  br3._rect = { left: 842, top: 1077, width: 0, height: 20, right: 842, bottom: 1097 };
  dom.p.appendChild(br3);
  const rB5 = env.doc.createRange();
  rB5.setStart(dom.p, 3);
  rB5.collapse(true);
  env.setSelectionRange(rB5);
  dom.editor.dispatchEvent({ type: 'keyup', key: 'Enter' });
  const stB5 = sess.getStateForTest();
  assert.equal(stB5.targetPos.x, 8);
  assert.equal(stB5.targetPos.y, 68, '连续两次换行后光标 Y 应落在第三行 68px');

  // 3) 单 <br> 软换行末尾: <p><span>测试</span><br></p> 光标在 (p, 2)
  br2.remove();
  br3.remove();
  const rB2 = env.doc.createRange();
  rB2.setStart(dom.p, 2);
  rB2.collapse(true);
  env.setSelectionRange(rB2);
  dom.editor.dispatchEvent({ type: 'input' });
  const stB2 = sess.getStateForTest();
  assert.equal(stB2.targetPos.x, 8);
  assert.equal(stB2.targetPos.y, 44, '单 <br> 行尾换行后应推进到下一行 44px');

  // 4) 第二行已有文本、光标停在第二行行首: <p><span>测试</span><br><span>你好</span></p> @ (p, 2)
  const span2 = env.doc.createElement('span');
  const txt2 = env.doc.createTextNode('你好');
  span2.appendChild(txt2);
  dom.p.appendChild(span2);
  charRectResolver = (r) => {
    if (r.startContainer === txt2 && r.startOffset === 0) {
      return [{ left: 842, top: 1053, right: 858, bottom: 1073, width: 16, height: 20 }];
    }
    if (r.startContainer === dom.txtNode) {
      return [{ left: 858, top: 1029, right: 874, bottom: 1049, width: 16, height: 20 }];
    }
    return [];
  };
  const rB3 = env.doc.createRange();
  rB3.setStart(dom.p, 2);
  rB3.collapse(true);
  env.setSelectionRange(rB3);
  dom.editor.dispatchEvent({ type: 'keyup', key: 'Home' });
  const stB3 = sess.getStateForTest();
  assert.equal(stB3.targetPos.x, 8);
  assert.equal(stB3.targetPos.y, 44, '第二行行首光标应落在第二行首字左缘');

  // 5) 文本节点包含末尾 \n（white-space: pre-wrap）: <span>测试\n</span> @ (text, 3) 与相邻拆出 #text("\n") @ offset=0
  br1.remove();
  span2.remove();
  dom.txtNode.nodeValue = '测试\n';
  const rD1 = env.doc.createRange();
  rD1.setStart(dom.txtNode, 3);
  rD1.collapse(true);
  env.setSelectionRange(rD1);
  dom.editor.dispatchEvent({ type: 'input' });
  const stD1 = sess.getStateForTest();
  assert.equal(stD1.targetPos.x, 8);
  assert.equal(stD1.targetPos.y, 44, '文本末尾 \\n 之后光标应推进至第二行行首');

  const splitNlNode = env.doc.createTextNode('\n');
  dom.span.appendChild(splitNlNode);
  const rSplit = env.doc.createRange();
  rSplit.setStart(splitNlNode, 0);
  rSplit.collapse(true);
  env.setSelectionRange(rSplit);
  dom.editor.dispatchEvent({ type: 'input' });
  const stSplit = sess.getStateForTest();
  assert.equal(stSplit.targetPos.x, 8);
  assert.equal(stSplit.targetPos.y, 44, 'insertLineBreak 拆出第二个换行文本节点 offset=0 时仍应落在第二行行首');

  // 6) 硬回车第二段选区落在外层 editorEl (ed, 1): <p>测试</p><p><br></p>
  splitNlNode.remove();
  dom.txtNode.nodeValue = '测试';
  const p2 = env.doc.createElement('p');
  p2._rect = { left: 842, top: 1051, width: 614, height: 24, right: 1456, bottom: 1075 };
  const p2Br = env.doc.createElement('br');
  p2Br._rect = { left: 842, top: 1053, width: 0, height: 20, right: 842, bottom: 1073 };
  p2.appendChild(p2Br);
  dom.editor.appendChild(p2);
  const rC3 = env.doc.createRange();
  rC3.setStart(dom.editor, 1);
  rC3.collapse(true);
  env.setSelectionRange(rC3);
  dom.editor.dispatchEvent({ type: 'keyup', key: 'ArrowDown' });
  const stC3 = sess.getStateForTest();
  assert.equal(stC3.targetPos.x, 8);
  assert.equal(stC3.targetPos.y, 44, '选区位于外层 editorEl 指向第二段时应落在第二段行首');

  ctrl.dispose();
});



