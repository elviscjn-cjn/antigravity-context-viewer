'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const composerGlowMod = require('../src/renderer/composer-glow.js');
const settingsUi = require('../src/renderer/context-settings-ui.js');
const collector = require('../lib/meter-collector.js');

/* ----------------------------------------------------------------------
   轻量可编程 DOM 与 Mock WebGL 环境，用于精准验证生命周期、交互、帧计数与导航
   ---------------------------------------------------------------------- */
function createMockElement(tagName, ownerDoc) {
  const listeners = new Map();
  const attrs = new Map();
  const classes = new Set();
  const styleMap = new Map();

  const styleProxy = new Proxy({}, {
    get(_target, prop) {
      if (prop === 'setProperty') {
        return (k, v) => { styleMap.set(String(k), String(v)); };
      }
      if (prop === 'getPropertyValue') {
        return (k) => styleMap.get(String(k)) || '';
      }
      if (prop === 'removeProperty') {
        return (k) => { styleMap.delete(String(k)); };
      }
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
    children: [],
    hidden: false,
    disabled: false,
    tabIndex: -1,
    scrollTop: 0,
    width: 0,
    height: 0,
    value: '',
    _textContent: '',
    _innerHTML: '',
    _rect: { left: 120, top: 620, width: 640, height: 96, right: 760, bottom: 716 },
    style: styleProxy,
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
      if (el.children.length === 0) return el._textContent;
      return el._textContent + el.children.map((c) => c.textContent).join('');
    },
    set textContent(v) {
      el._textContent = String(v ?? '');
      el.children = [];
    },
    get innerHTML() { return el._innerHTML; },
    set innerHTML(v) {
      el._innerHTML = String(v ?? '');
      if (el._innerHTML.includes('<span class="ag-hs-nav-label"')) {
        const sp = createMockElement('span', ownerDoc);
        sp.className = 'ag-hs-nav-label';
        const m = el._innerHTML.match(/>([^<]*)<\/span>/);
        sp.textContent = m ? m[1] : '';
        el.children = [sp];
        sp.parentElement = el;
      }
    },
    get firstElementChild() { return el.children[0] || null; },
    get lastElementChild() { return el.children[el.children.length - 1] || null; },
    get nextElementSibling() {
      if (!el.parentElement) return null;
      const idx = el.parentElement.children.indexOf(el);
      return idx >= 0 ? (el.parentElement.children[idx + 1] || null) : null;
    },
    get previousElementSibling() {
      if (!el.parentElement) return null;
      const idx = el.parentElement.children.indexOf(el);
      return idx > 0 ? (el.parentElement.children[idx - 1] || null) : null;
    },
    setAttribute(k, v) { attrs.set(String(k), String(v)); },
    getAttribute(k) { return attrs.has(String(k)) ? attrs.get(String(k)) : null; },
    hasAttribute(k) { return attrs.has(String(k)); },
    removeAttribute(k) { attrs.delete(String(k)); },
    appendChild(child) {
      if (!child) return child;
      if (child.parentElement) child.remove();
      child.parentElement = el;
      el.children.push(child);
      return child;
    },
    insertBefore(child, ref) {
      if (!child) return child;
      if (child.parentElement) child.remove();
      child.parentElement = el;
      const idx = ref ? el.children.indexOf(ref) : -1;
      if (idx >= 0) el.children.splice(idx, 0, child);
      else el.children.push(child);
      return child;
    },
    after(node) {
      if (!el.parentElement || !node) return;
      if (node.parentElement) node.remove();
      node.parentElement = el.parentElement;
      const idx = el.parentElement.children.indexOf(el);
      el.parentElement.children.splice(idx + 1, 0, node);
    },
    remove() {
      if (!el.parentElement) return;
      const idx = el.parentElement.children.indexOf(el);
      if (idx >= 0) el.parentElement.children.splice(idx, 1);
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
    matches(sel) {
      return sel.split(',').some((part) => {
        const s = part.trim();
        if (!s) return false;
        if (s.startsWith('#')) return el.id === s.slice(1);
        if (s.startsWith('.')) {
          return s.split('.').filter(Boolean).every((c) => classes.has(c));
        }
        if (s.startsWith('[') && s.endsWith(']')) {
          const inner = s.slice(1, -1);
          const eqIdx = inner.indexOf('=');
          if (eqIdx === -1) return attrs.has(inner);
          const kRaw = inner.slice(0, eqIdx).trim();
          const op = kRaw.endsWith('*') ? '*=' : (kRaw.endsWith('^') ? '^=' : '=');
          const key = op === '=' ? kRaw : kRaw.slice(0, -1);
          let valRaw = inner.slice(eqIdx + 1).trim();
          const ci = /\s+i$/.test(valRaw);
          valRaw = valRaw.replace(/\s+i$/, '').replace(/^["']|["']$/g, '');
          const actual = attrs.get(key);
          if (actual == null) return false;
          const a = ci ? actual.toLowerCase() : actual;
          const b = ci ? valRaw.toLowerCase() : valRaw;
          if (op === '*=') return a.includes(b);
          if (op === '^=') return a.startsWith(b);
          return a === b;
        }
        const tagMatch = s.match(/^([a-zA-Z0-9_-]+)(.*)$/);
        if (tagMatch) {
          const tagOk = el.tagName === tagMatch[1].toUpperCase();
          if (!tagOk) return false;
          if (!tagMatch[2]) return true;
          return el.matches(tagMatch[2]);
        }
        return false;
      });
    },
    closest(sel) {
      let cur = el;
      while (cur) {
        if (typeof cur.matches === 'function' && cur.matches(sel)) return cur;
        cur = cur.parentElement;
      }
      return null;
    },
    querySelectorAll(sel) {
      const out = [];
      const walk = (node) => {
        for (const ch of node.children || []) {
          if (ch.matches && ch.matches(sel)) out.push(ch);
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
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      const eventObj = ev || {};
      if (!eventObj.target) eventObj.target = el;
      const set = listeners.get(eventObj.type);
      if (set) {
        for (const fn of Array.from(set)) fn(eventObj);
      }
      return true;
    },
    click() {
      el.dispatchEvent({ type: 'click', target: el, preventDefault() { }, stopPropagation() { } });
    }
  };
  return el;
}

function createMockEnv(opts = {}) {
  let rafSeq = 1;
  const rafQueue = new Map();
  let nowMs = 1000;
  let glDrawCalls = 0;

  const doc = {
    hidden: false,
    visibilityState: 'visible',
    activeElement: null,
    _listeners: new Map(),
    createElement(tag) { return createMockElement(tag, doc); },
    getElementById(id) {
      return doc.documentElement.querySelector(`#${id}`);
    },
    querySelector(sel) { return doc.documentElement.querySelector(sel); },
    querySelectorAll(sel) { return doc.documentElement.querySelectorAll(sel); },
    addEventListener(type, fn) {
      if (!doc._listeners.has(type)) doc._listeners.set(type, new Set());
      doc._listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { doc._listeners.get(type)?.delete(fn); },
    dispatchEvent(ev) {
      const set = doc._listeners.get(ev.type);
      if (set) for (const fn of Array.from(set)) fn(ev);
    }
  };
  doc.documentElement = createMockElement('html', doc);
  doc.head = createMockElement('head', doc);
  doc.body = createMockElement('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  const win = {
    innerWidth: 1440,
    innerHeight: 900,
    devicePixelRatio: opts.dpr || 1.25,
    _listeners: new Map(),
    getComputedStyle(el) {
      return {
        display: el.style.display || 'block',
        visibility: 'visible',
        opacity: '1',
        position: el.style.position || (classesHas(el, 'relative') ? 'relative' : 'static'),
        zIndex: el.style.zIndex || (classesHas(el, 'z-0') ? '0' : (classesHas(el, 'z-10') ? '10' : 'auto')),
        transform: el.style.transform || 'none',
        filter: el.style.filter || 'none',
        backdropFilter: el.style.backdropFilter || 'none',
        perspective: el.style.perspective || 'none',
        contain: el.style.contain || 'none',
        willChange: el.style.willChange || 'auto',
        borderTopLeftRadius: el.style.borderRadius || '22px',
        borderRadius: el.style.borderRadius || '22px',
        backgroundColor: el.style.backgroundColor || 'rgb(32, 32, 34)',
        borderTopWidth: '1px'
      };
    },
    matchMedia() {
      return { matches: Boolean(opts.reducedMotion), addEventListener() { }, removeEventListener() { } };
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
      if (!win._listeners.has(type)) win._listeners.set(type, new Set());
      win._listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { win._listeners.get(type)?.delete(fn); }
  };

  const makeMockGl = () => ({
    VERTEX_SHADER: 1,
    FRAGMENT_SHADER: 2,
    COMPILE_STATUS: 3,
    LINK_STATUS: 4,
    ARRAY_BUFFER: 5,
    STATIC_DRAW: 6,
    FLOAT: 7,
    COLOR_BUFFER_BIT: 8,
    TRIANGLES: 9,
    isContextLost: () => false,
    createShader: () => ({}),
    shaderSource() { },
    compileShader() { },
    getShaderParameter: () => true,
    deleteShader() { },
    createProgram: () => ({}),
    attachShader() { },
    linkProgram() { },
    getProgramParameter: () => true,
    useProgram() { },
    deleteProgram() { },
    createBuffer: () => ({}),
    bindBuffer() { },
    bufferData() { },
    deleteBuffer() { },
    getAttribLocation: () => 0,
    enableVertexAttribArray() { },
    vertexAttribPointer() { },
    getUniformLocation: (_p, name) => ({ name }),
    viewport() { },
    clearColor() { },
    clear() { },
    uniform2f() { },
    uniform1f() { },
    uniform4f() { },
    drawArrays() { glDrawCalls += 1; }
  });

  const stepFrames = (count, dtMs = 16.67) => {
    for (let i = 0; i < count; i += 1) {
      nowMs += dtMs;
      const batch = Array.from(rafQueue.entries());
      rafQueue.clear();
      for (const [, cb] of batch) cb(nowMs);
    }
  };

  return {
    doc,
    win,
    makeMockGl,
    stepFrames,
    getPendingRafCount: () => rafQueue.size,
    getGlDrawCalls: () => glDrawCalls,
    getNow: () => nowMs
  };
}

function buildComposerFixture(doc, opts = {}) {
  const wrap = doc.createElement('div');
  const shell = doc.createElement('div');
  shell.className = 'surface-composer';
  shell.style.borderRadius = '22px';
  shell.style.backgroundColor = 'rgb(32, 32, 34)';

  const editor = doc.createElement('div');
  editor.setAttribute('data-lexical-editor', 'true');
  editor.setAttribute('contenteditable', 'true');
  editor.textContent = opts.initialText || '';

  const sendBtn = doc.createElement('button');
  sendBtn.setAttribute('data-testid', 'send-button');
  sendBtn.setAttribute('aria-label', opts.sendAria || 'Send message (Enter)');
  sendBtn.disabled = Boolean(opts.sendDisabled);

  shell.appendChild(editor);
  shell.appendChild(sendBtn);

  const statusBar = doc.createElement('div');
  statusBar.id = opts.statusBarId || 'composer-status-bar';
  if (opts.statusBarClass) statusBar.className = opts.statusBarClass;

  wrap.appendChild(shell);
  wrap.appendChild(statusBar);
  doc.body.appendChild(wrap);
  return { wrap, shell, editor, sendBtn, statusBar };
}

/* ----------------------------------------------------------------------
   1. 配置迁移、夹紧、预设、归一化与后端持久化测试
   ---------------------------------------------------------------------- */
test('composerGlow 配置迁移、枚举校验与边界夹紧', () => {
  const migrated = composerGlowMod.normalizeComposerGlowConfig({ style: 'ring' });
  assert.equal(migrated.enabled, false);
  assert.equal(migrated.disableHalo, false);
  assert.equal(migrated.style, 'ring');
  assert.equal(migrated.trigger, 'has-text');
  assert.equal(migrated.typingPulse, true);
  assert.equal(migrated.colorPreset, 'video');
  assert.deepEqual(migrated.weights, { blue: 54, green: 18, yellow: 9, red: 19 });
  assert.equal(migrated.periodSec, 3.8);
  assert.equal(migrated.arcRatio, 0.74);
  assert.equal(migrated.lineWidth, 1.7);
  assert.equal(migrated.glowIntensity, 0.92);

  const clamped = composerGlowMod.normalizeComposerGlowConfig({
    enabled: 'yes',
    disableHalo: 'yes',
    style: 'invalid-style',
    trigger: 'bogus',
    typingPulse: 'no',
    colorPreset: 'unknown',
    weights: { blue: -10, green: 0, yellow: NaN, red: 0 },
    periodSec: 99,
    arcRatio: 0.01,
    lineWidth: 9.5,
    glowIntensity: -0.5
  });
  assert.equal(clamped.enabled, false);
  assert.equal(clamped.disableHalo, false);
  assert.equal(clamped.style, 'comet');
  assert.equal(clamped.trigger, 'has-text');
  assert.equal(clamped.typingPulse, true);
  assert.equal(clamped.colorPreset, 'video');
  assert.deepEqual(clamped.weights, { blue: 54, green: 18, yellow: 9, red: 19 });
  assert.equal(clamped.periodSec, 16.0);
  assert.equal(clamped.arcRatio, 0.15);
  assert.equal(clamped.lineWidth, 4.0);
  assert.equal(clamped.glowIntensity, 0.0);

  // 允许合法 0.0 及低外晕微光与去除光晕布尔项
  const lineOnly = composerGlowMod.normalizeComposerGlowConfig({
    disableHalo: true,
    glowIntensity: 0.08
  });
  assert.equal(lineOnly.disableHalo, true);
  assert.equal(lineOnly.glowIntensity, 0.08);

  const lowerClamped = composerGlowMod.normalizeComposerGlowConfig({
    periodSec: 0.2,
    arcRatio: 0.99,
    lineWidth: 0.1,
    glowIntensity: 9.9
  });
  assert.equal(lowerClamped.periodSec, 0.8);
  assert.equal(lowerClamped.arcRatio, 0.85);
  assert.equal(lowerClamped.lineWidth, 1.0);
  assert.equal(lowerClamped.glowIntensity, 2.0);
});

test('三套色彩预设、权重归一化一致性、全零回退与持久化不覆盖其他偏好', () => {
  assert.deepEqual(composerGlowMod.COMPOSER_GLOW_PRESETS.video, { blue: 54, green: 18, yellow: 9, red: 19 });
  assert.deepEqual(composerGlowMod.COMPOSER_GLOW_PRESETS.cool, { blue: 62, green: 16, yellow: 7, red: 15 });
  assert.deepEqual(composerGlowMod.COMPOSER_GLOW_PRESETS.sparkle, { blue: 46, green: 20, yellow: 14, red: 20 });

  // 手动权重切为 custom，归一化 fractions 与 percents 同源且百分比之和为 100
  const customCfg = composerGlowMod.normalizeComposerGlowConfig({
    colorPreset: 'cool',
    weights: { blue: 30, green: 30, yellow: 30, red: 30 }
  });
  assert.equal(customCfg.colorPreset, 'custom');
  const norm = composerGlowMod.normalizeComposerGlowWeights(customCfg.weights);
  assert.equal(norm.usedFallback, false);
  assert.equal(norm.percents.blue + norm.percents.green + norm.percents.yellow + norm.percents.red, 100);
  assert.equal(norm.percents.blue, 25);
  assert.ok(Math.abs(norm.fractions.blue - 0.25) < 1e-6);

  // 总和为零安全回退
  const zeroNorm = composerGlowMod.normalizeComposerGlowWeights({ blue: 0, green: 0, yellow: 0, red: 0 });
  assert.equal(zeroNorm.usedFallback, true);
  assert.deepEqual(zeroNorm.weights, { blue: 54, green: 18, yellow: 9, red: 19 });

  // 后端持久化保存 composerGlow 不覆盖其他偏好，恢复默认仅重置 composerGlow
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-glow-prefs-'));
  try {
    const save1 = collector.savePluginSettings({
      panelLanguage: 'en',
      barFontScale: 'large',
      composerGlow: {
        style: 'breathe',
        trigger: 'always',
        colorPreset: 'sparkle',
        weights: { blue: 46, green: 20, yellow: 14, red: 20 },
        periodSec: 6.5,
        arcRatio: 0.42
      }
    }, tmpDir);
    assert.equal(save1.ok, true);

    const loaded1 = collector.getPluginSettings(tmpDir);
    assert.equal(loaded1.panelLanguage, 'en');
    assert.equal(loaded1.barFontScale, 'large');
    assert.equal(loaded1.composerGlow.style, 'breathe');
    assert.equal(loaded1.composerGlow.trigger, 'always');
    assert.equal(loaded1.composerGlow.colorPreset, 'sparkle');
    assert.equal(loaded1.composerGlow.periodSec, 6.5);
    assert.equal(loaded1.composerGlow.arcRatio, 0.42);

    // 仅重置 composerGlow，其他偏好保持原样
    const save2 = collector.savePluginSettings({ composerGlow: null }, tmpDir);
    assert.equal(save2.ok, true);
    const loaded2 = collector.getPluginSettings(tmpDir);
    assert.equal(loaded2.panelLanguage, 'en');
    assert.equal(loaded2.barFontScale, 'large');
    assert.equal(loaded2.composerGlow.style, 'comet');
    assert.equal(loaded2.composerGlow.trigger, 'has-text');
    assert.equal(loaded2.composerGlow.arcRatio, 0.74);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

/* ----------------------------------------------------------------------
   2. 四种触发时机、空闲停帧与重新唤醒、减弱动效
   ---------------------------------------------------------------------- */
test('四种触发时机与非激活态平滑淡出至 opacity <= 0.001 后停止 rAF', () => {
  const env = createMockEnv();
  const { shell, editor } = buildComposerFixture(env.doc, { initialText: '' });

  const ctrl = composerGlowMod.createComposerGlowController({
    document: env.doc,
    window: env.win,
    initialConfig: { enabled: true, trigger: 'has-text', style: 'comet' },
    canvasContextFactory: () => env.makeMockGl()
  });
  ctrl.start();
  assert.equal(ctrl.getInstanceCount(), 1);

  // has-text 无字空闲：不应持续调度 rAF
  env.stepFrames(5);
  ctrl.resetMetrics();
  env.stepFrames(30);
  const idleMetrics = ctrl.getMetrics();
  assert.equal(idleMetrics.rafRunning, false);
  assert.equal(idleMetrics.rafCallbackCount, 0);
  assert.equal(idleMetrics.drawCount, 0);

  // 输入文字唤醒
  editor.textContent = 'hello';
  shell.dispatchEvent({ type: 'input', target: editor });
  assert.equal(ctrl.getMetrics().rafRunning, true);
  env.stepFrames(10);
  assert.ok(ctrl.getMetrics().drawCount >= 5);

  // 清空文字后允许平滑淡出，到达 <= 0.001 后停帧
  editor.textContent = '';
  shell.dispatchEvent({ type: 'input', target: editor });
  env.stepFrames(180, 16.67);
  assert.equal(ctrl.getMetrics().rafRunning, false);
  ctrl.resetMetrics();
  env.stepFrames(30);
  assert.equal(ctrl.getMetrics().rafCallbackCount, 0);
  assert.equal(ctrl.getMetrics().drawCount, 0);

  // on-focus 聚焦唤醒
  ctrl.setConfig({ ...ctrl.getConfig(), trigger: 'on-focus' });
  env.doc.activeElement = editor;
  shell.dispatchEvent({ type: 'focusin', target: editor });
  assert.equal(ctrl.getMetrics().rafRunning, true);
  env.stepFrames(5);
  assert.ok(ctrl.getMetrics().drawCount > 0);

  // always 常驻
  env.doc.activeElement = null;
  ctrl.setConfig({ ...ctrl.getConfig(), trigger: 'always' });
  assert.equal(ctrl.getMetrics().rafRunning, true);
  env.stepFrames(5);
  assert.ok(ctrl.getMetrics().drawCount > 0);

  // 打开设置弹层时：常驻流光保持亮起，非常驻模式则立即停帧
  ctrl.setHostOverlayHidden(true);
  assert.equal(ctrl.getMetrics().rafRunning, true);
  ctrl.setConfig({ ...ctrl.getConfig(), trigger: 'has-text' });
  assert.equal(ctrl.getMetrics().rafRunning, false);
  ctrl.resetMetrics();
  env.stepFrames(15);
  assert.equal(ctrl.getMetrics().rafCallbackCount, 0);
  assert.equal(ctrl.getMetrics().drawCount, 0);
  ctrl.setConfig({ ...ctrl.getConfig(), trigger: 'always' });
  assert.equal(ctrl.getMetrics().rafRunning, true);
  ctrl.setHostOverlayHidden(false);

  // 流光层层级保持高于输入框且严格低于插件宿主浮层（z-index: 20）与原生概览（z-index: 30），同时持续旋转
  const styleTag = env.doc.getElementById('ag-composer-glow-styles');
  assert.ok(styleTag && styleTag.textContent.includes('var(--ag-cg-z-index, 15)'));
  const canvasEl = ctrl.getInstancesForTest()[0].getCanvas();
  const canvasZ = Number(canvasEl.style.getPropertyValue('--ag-cg-z-index') || 15);
  assert.ok(canvasZ > 10 && canvasZ < 20, `流光层级应在 (10, 20) 内，实际为 ${canvasZ}`);
  const phaseBeforeHover = ctrl.getMetrics().instances[0].phase;
  env.stepFrames(6, 16.67);
  assert.notEqual(ctrl.getMetrics().instances[0].phase, phaseBeforeHover);

  // 切离对话全屏视图时隐藏，切回后立刻恢复
  ctrl.setChatViewHidden(true);
  assert.equal(ctrl.getMetrics().rafRunning, false);
  ctrl.setChatViewHidden(false);
  assert.equal(ctrl.getMetrics().rafRunning, true);

  // document.hidden 立即停帧
  env.doc.hidden = true;
  env.doc.visibilityState = 'hidden';
  env.doc.dispatchEvent({ type: 'visibilitychange' });
  assert.equal(ctrl.getMetrics().rafRunning, false);
  ctrl.resetMetrics();
  env.stepFrames(20);
  assert.equal(ctrl.getMetrics().rafCallbackCount, 0);

  // 恢复可见后唤醒
  env.doc.hidden = false;
  env.doc.visibilityState = 'visible';
  env.doc.dispatchEvent({ type: 'visibilitychange' });
  assert.equal(ctrl.getMetrics().rafRunning, true);

  // 关闭总开关立即停帧
  ctrl.setConfig({ ...ctrl.getConfig(), enabled: false });
  assert.equal(ctrl.getMetrics().rafRunning, false);
  ctrl.resetMetrics();
  env.stepFrames(20);
  assert.equal(ctrl.getMetrics().rafCallbackCount, 0);
  assert.equal(ctrl.getMetrics().drawCount, 0);

  // 减弱动效：静态柔和微光收敛后停帧
  ctrl.setConfig({ ...ctrl.getConfig(), enabled: true, trigger: 'always' });
  ctrl.setReducedMotionForTest(true);
  env.stepFrames(80, 16.67);
  assert.equal(ctrl.getMetrics().rafRunning, false);
  ctrl.resetMetrics();
  env.stepFrames(30, 16.67);
  assert.equal(ctrl.getMetrics().rafCallbackCount, 0);
  assert.equal(ctrl.getMetrics().drawCount, 0);

  ctrl.dispose();
});

/* ----------------------------------------------------------------------
   3. 真实发送快捷键、输入法防误触、空输入/禁用拦截、去重与不改写宿主事件
   ---------------------------------------------------------------------- */
test('真实发送快捷键跟随宿主偏好、输入法组合态防误触与同次发送去重', () => {
  const env = createMockEnv();
  const { shell, editor, sendBtn } = buildComposerFixture(env.doc, {
    initialText: '',
    sendAria: 'Send message (Enter)'
  });

  const ctrl = composerGlowMod.createComposerGlowController({
    document: env.doc,
    window: env.win,
    initialConfig: { enabled: true, trigger: 'on-send' },
    canvasContextFactory: () => env.makeMockGl()
  });
  ctrl.start();

  let prevented = false;
  let stopped = false;
  const makeKeyEv = (overrides = {}) => ({
    type: 'keydown',
    key: 'Enter',
    shiftKey: false,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    isComposing: false,
    keyCode: 13,
    target: editor,
    preventDefault() { prevented = true; },
    stopPropagation() { stopped = true; },
    ...overrides
  });

  // 空输入不触发
  shell.dispatchEvent(makeKeyEv());
  assert.equal(ctrl.getMetrics().instances[0].sendActive, false);

  // 有内容但 Shift+Enter 换行不触发
  editor.textContent = '测试消息';
  shell.dispatchEvent(makeKeyEv({ shiftKey: true }));
  assert.equal(ctrl.getMetrics().instances[0].sendActive, false);

  // 输入法组合态与候选词确认不触发
  shell.dispatchEvent({ type: 'compositionstart', target: editor });
  shell.dispatchEvent(makeKeyEv({ isComposing: true }));
  assert.equal(ctrl.getMetrics().instances[0].sendActive, false);
  shell.dispatchEvent(makeKeyEv({ keyCode: 229 }));
  assert.equal(ctrl.getMetrics().instances[0].sendActive, false);
  shell.dispatchEvent({ type: 'compositionend', target: editor });
  // 刚结束组合态 70ms 窗口内的 Enter 也不误触发
  shell.dispatchEvent(makeKeyEv());
  assert.equal(ctrl.getMetrics().instances[0].sendActive, false);

  // 发送按钮禁用时不触发
  sendBtn.disabled = true;
  sendBtn.click();
  assert.equal(ctrl.getMetrics().instances[0].sendActive, false);
  sendBtn.disabled = false;

  // 切换宿主偏好为 Ctrl+Enter：纯 Enter 不触发，Ctrl+Enter 触发且不改写宿主事件
  sendBtn.setAttribute('aria-label', 'Send message (Ctrl+Enter)');
  ctrl.setHostSendKeyModeForTest('ctrl-enter');
  // 推进时间跨过 compositionend grace 期
  const realPerfNow = performance.now;
  let fakeNow = realPerfNow.call(performance) + 500;
  performance.now = () => fakeNow;
  try {
    shell.dispatchEvent(makeKeyEv({ ctrlKey: false }));
    assert.equal(ctrl.getMetrics().instances[0].sendActive, false);

    shell.dispatchEvent(makeKeyEv({ ctrlKey: true }));
    assert.equal(ctrl.getMetrics().instances[0].sendActive, true);
    assert.equal(prevented, false);
    assert.equal(stopped, false);

    // 同一次发送紧接着收到 submit 与 click，应去重只播放一次
    const firstWakeCount = ctrl.getMetrics().wakeCount;
    shell.dispatchEvent({ type: 'submit', target: shell });
    sendBtn.click();
    assert.equal(ctrl.getMetrics().wakeCount, firstWakeCount);
  } finally {
    performance.now = realPerfNow;
  }

  ctrl.dispose();
});

/* ----------------------------------------------------------------------
   4. WebGL 上下文丢失转入 CSS 兜底与恢复 + 互斥渲染层验证
   ---------------------------------------------------------------------- */
test('WebGL 获取失败或 webglcontextlost 切入纯 CSS 兜底，恢复后沿用当前配置和主题且互斥渲染', () => {
  const env = createMockEnv();
  const { shell, editor } = buildComposerFixture(env.doc, { initialText: 'hello' });

  // 1) 上下文创建失败直接走 CSS 兜底
  const ctrlFail = composerGlowMod.createComposerGlowController({
    document: env.doc,
    window: env.win,
    initialConfig: { enabled: true, trigger: 'always' },
    canvasContextFactory: () => null
  });
  ctrlFail.start();
  env.stepFrames(5);
  const stFail = ctrlFail.getMetrics().instances[0];
  assert.equal(stFail.engine, 'css-fallback');
  assert.equal(stFail.canvasDisplay, 'none');
  assert.equal(stFail.fallbackDisplay, 'block');
  assert.equal(stFail.fallbackAnimState, 'running');
  ctrlFail.dispose();

  // 2) WebGL 正常运行 -> 丢失 -> 恢复
  let lightTheme = false;
  const ctrl = composerGlowMod.createComposerGlowController({
    document: env.doc,
    window: env.win,
    initialConfig: { enabled: true, trigger: 'always', style: 'ring' },
    getIsLightTheme: () => lightTheme,
    canvasContextFactory: () => env.makeMockGl()
  });
  ctrl.start();
  env.stepFrames(5);
  let st = ctrl.getMetrics().instances[0];
  assert.equal(st.engine, 'webgl');
  assert.equal(st.canvasDisplay, 'block');
  assert.equal(st.fallbackDisplay, 'none');

  // 丢失上下文并切换为浅色主题
  lightTheme = true;
  ctrl.notifyThemeChange();
  ctrl.simulateContextLostForTest();
  env.stepFrames(5);
  st = ctrl.getMetrics().instances[0];
  assert.equal(st.engine, 'css-fallback');
  assert.equal(st.canvasDisplay, 'none');
  assert.equal(st.fallbackDisplay, 'block');
  assert.equal(st.theme, 'light');

  // 恢复上下文后恢复 WebGL 并隐藏 CSS 兜底，且保留浅色主题与配置
  ctrl.simulateContextRestoredForTest();
  env.stepFrames(5);
  st = ctrl.getMetrics().instances[0];
  assert.equal(st.engine, 'webgl');
  assert.equal(st.canvasDisplay, 'block');
  assert.equal(st.fallbackDisplay, 'none');
  assert.equal(st.theme, 'light');
  assert.equal(ctrl.getConfig().style, 'ring');

  // 卸载清理所有节点与样式
  ctrl.dispose();
  assert.equal(env.doc.querySelectorAll('[data-ag-composer-glow]').length, 0);
  assert.equal(env.doc.getElementById('ag-composer-glow-styles'), null);
});

/* ----------------------------------------------------------------------
   5. 独立设置页位置、切换高亮、唯一入口、控件联动与 Context Meter 主页零重复
   ---------------------------------------------------------------------- */
test('独立设置页位于账号与额度之后、项目列表之前，开关/切换/切语言唯一，且控件行为符合规范', () => {
  const hostSettingsSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'host-settings.js'), 'utf8');
  const env = createMockEnv();

  // 构造模拟原生设置弹窗：包含 Browser 锚点与项目列表分组
  const modal = env.doc.createElement('div');
  modal.className = 'settings-modal-container';
  modal.setAttribute('role', 'dialog');
  const splitRow = env.doc.createElement('div');
  splitRow.className = 'relative flex w-full h-full';
  const sidebar = env.doc.createElement('div');
  sidebar.setAttribute('data-testid', 'settings-sidebar');
  const listRoot = env.doc.createElement('div');
  const settingsGroup = env.doc.createElement('div');
  const browserWrap = env.doc.createElement('div');
  browserWrap.className = 'relative group/nav-item mx-2';
  const browserBtn = env.doc.createElement('button');
  browserBtn.id = 'settings-nav-item-Browser';
  browserBtn.setAttribute('data-testid', 'settings-nav-item-Browser');
  browserBtn.textContent = '浏览器';
  browserWrap.appendChild(browserBtn);
  settingsGroup.appendChild(browserWrap);

  const projectsGroup = env.doc.createElement('div');
  projectsGroup.id = 'native-projects-section';
  projectsGroup.textContent = '项目列表';

  listRoot.appendChild(settingsGroup);
  listRoot.appendChild(projectsGroup);
  sidebar.appendChild(listRoot);

  const rightPane = env.doc.createElement('div');
  rightPane.setAttribute('data-settings-content-pane', 'true');
  const nativeBody = env.doc.createElement('div');
  nativeBody.id = 'native-general-body';
  rightPane.appendChild(nativeBody);

  splitRow.appendChild(sidebar);
  splitRow.appendChild(rightPane);
  modal.appendChild(splitRow);
  env.doc.body.appendChild(modal);

  let lang = 'zh-CN';
  const dict = {
    'zh-CN': {
      'hostSettings.navLabel': 'Context Meter',
      'compactProgress.navLabel': '压缩进度',
      'accountsPage.navLabel': '账号与额度',
      'modelsPage.navLabel': '模型提供方',
      'composerGlow.navLabel': '输入框流光',
      'composerGlow.advanced.expand': '展开参数',
      'composerGlow.advanced.collapse': '收起参数'
    },
    en: {
      'hostSettings.navLabel': 'Context Meter',
      'compactProgress.navLabel': 'Compaction Progress',
      'accountsPage.navLabel': 'Accounts & Quota',
      'modelsPage.navLabel': 'Model Providers',
      'composerGlow.navLabel': 'Composer Glow',
      'composerGlow.advanced.expand': 'Expand',
      'composerGlow.advanced.collapse': 'Collapse'
    }
  };
  const t = (k) => dict[lang][k] || k;

  let glowCfg = composerGlowMod.createDefaultComposerGlowConfig();

  const sandbox = {
    document: env.doc,
    window: env.win,
    AGComposerGlow: composerGlowMod,
    buildNativeSettingsPageCss: settingsUi.buildNativeSettingsPageCss,
    buildNativeSettingsPageHtml: settingsUi.buildNativeSettingsPageHtml,
    buildCompactionProgressPageHtml: settingsUi.buildCompactionProgressPageHtml,
    buildHostAccountsPageHtml: settingsUi.buildHostAccountsPageHtml,
    buildComposerGlowPageHtml: settingsUi.buildComposerGlowPageHtml,
    initComposerGlowPage: settingsUi.initComposerGlowPage,
    renderComposerGlowPage: settingsUi.renderComposerGlowPage,
    console,
    setTimeout,
    clearTimeout,
    Promise
  };
  vm.runInNewContext(`${hostSettingsSrc}\nthis.__create = createHostSettingsController;`, sandbox);

  const ctrl = sandbox.__create({
    t,
    getComposerGlowSnapshot: () => ({ config: { ...glowCfg, weights: { ...glowCfg.weights } }, lang }),
    onComposerGlowChange: (patch) => {
      glowCfg = composerGlowMod.normalizeComposerGlowConfig({ ...glowCfg, ...patch });
      ctrl.renderPage();
    },
    onComposerGlowReset: () => {
      glowCfg = composerGlowMod.createDefaultComposerGlowConfig();
      ctrl.renderPage();
    }
  });

  ctrl.syncModalMount();
  const st1 = ctrl.getStateForTest();
  assert.equal(st1.glowNavMounted, false);
  assert.equal(st1.glowNavCountInDoc, 0);

  // 核对顺序：浏览器 -> 独立 Context Viewer 分类小标题 -> Context Viewer -> 账号与额度 -> 模型提供方 -> 项目列表
  assert.deepEqual(
    settingsGroup.children.map((row) => row.firstElementChild?.id || row.id),
    ['settings-nav-item-Browser'],
    '插件导航不得混入宿主原生分组内部'
  );
  assert.deepEqual(
    listRoot.children.map((node) => node.querySelector?.('button')?.id || node.firstElementChild?.id || node.id),
    [
      'settings-nav-item-Browser',
      'ag-cm-host-settings-group-header',
      'ag-cm-host-settings-nav',
      'ag-cm-host-settings-accounts-nav',
      'ag-cm-host-settings-models-nav',
      'native-projects-section'
    ]
  );
  const modelsNavBtn = env.doc.getElementById('ag-cm-host-settings-models-nav');
  assert.equal(modelsNavBtn.textContent.trim(), '模型提供方');
  assert.ok(modelsNavBtn.innerHTML.includes('class="ag-hs-nav-icon"'), '模型提供方导航项应包含小机器人 SVG 图标');
  assert.ok(modelsNavBtn.innerHTML.includes('<rect x="4.5" y="8" width="15" height="11.2" rx="3.2"/>'), '模型提供方导航项应使用方案 B 小机器人圆角方头路径');
  assert.ok(modelsNavBtn.innerHTML.includes('<circle cx="12" cy="3.9" r="1.4"/>'), '模型提供方导航项应包含方案 B 圆球信号天线');

  // 点击输入框流光页并核对选中态（左侧归属 Context Viewer 导航高亮）
  ctrl.activateHostPage({ page: 'composer-glow' });
  const st2 = ctrl.getStateForTest();
  assert.equal(st2.activeCustomPage, 'composer-glow');
  assert.equal(st2.glowPageHidden, false);
  assert.equal(st2.pageHidden, true);
  assert.equal(env.doc.getElementById('ag-cm-host-settings-nav').getAttribute('data-active'), 'true');

  // 切换语言 + 反复开关设置后入口依然唯一且文案同步
  lang = 'en';
  ctrl.renderPage();
  assert.equal(env.doc.getElementById('ag-cm-host-settings-accounts-nav').textContent.trim(), 'Accounts & Quota');
  assert.equal(env.doc.getElementById('ag-cm-host-settings-models-nav').textContent.trim(), 'Model Providers');
  modal.hidden = true;
  ctrl.syncModalMount();
  modal.hidden = false;
  ctrl.syncModalMount();
  assert.equal(ctrl.getStateForTest().glowNavCountInDoc, 0);

  // 检查 Context Viewer 主页 HTML 仅含快捷总开关行，不包含高级流光参数控件
  const mainPageHtml = settingsUi.buildNativeSettingsPageHtml();
  assert.equal(mainPageHtml.includes('ag-cg-'), false);

  // 检查独立设置页 HTML：默认收起高级参数、布尔开关旁无「已开启/已关闭」、无硬编码紫色
  const glowHtml = settingsUi.buildComposerGlowPageHtml();
  assert.ok(glowHtml.includes('id="ag-cg-advanced-body" class="ag-ns-collapse-body" hidden'));
  assert.equal(glowHtml.includes('已开启'), false);
  assert.equal(glowHtml.includes('已关闭'), false);
  assert.equal(/#(?:7849d1|8b5cf6|a855f7|9333ea|7c3aed)/i.test(glowHtml), false);

  // 验证 arcRatio 在非 comet 模式禁用且切回 comet 保留原值，总开关关闭禁用子控件
  const glowCss = settingsUi.buildNativeSettingsPageCss();
  assert.ok(glowCss.includes('var(--ag-ns-accent, var(--primary'));

  ctrl.dispose();
});

test('设置页子控件交互（预设回填、手动切 custom、arcRatio 保留、总开关禁用保留取值）与分屏独立实例隔离', () => {
  const env = createMockEnv();
  const root = env.doc.createElement('div');
  const idMap = new Map();
  const makeNode = (tag, id, attrs = {}) => {
    const n = env.doc.createElement(tag);
    if (id) { n.id = id; idMap.set(id, n); }
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    return n;
  };
  root.getElementById = (id) => idMap.get(id) || null;

  const swEnabled = makeNode('button', 'ag-cg-sw-enabled', { 'aria-checked': 'true', 'data-ag-cg-switch': 'enabled' });
  const swDisableHalo = makeNode('button', 'ag-cg-sw-disable-halo', { 'aria-checked': 'false', 'data-ag-cg-switch': 'disableHalo' });
  const swTyping = makeNode('button', 'ag-cg-sw-typing-pulse', { 'aria-checked': 'true', 'data-ag-cg-switch': 'typingPulse' });
  const segStyle = makeNode('div', 'seg-style', { 'data-ag-cg-seg': 'style' });
  const btnComet = makeNode('button', 'ag-cg-style-comet', { 'data-val': 'comet' });
  const btnRing = makeNode('button', 'ag-cg-style-ring', { 'data-val': 'ring' });
  segStyle.appendChild(btnComet);
  segStyle.appendChild(btnRing);

  const segPreset = makeNode('div', 'seg-preset', { 'data-ag-cg-seg': 'colorPreset' });
  const btnVideo = makeNode('button', 'ag-cg-preset-video', { 'data-val': 'video' });
  const btnCool = makeNode('button', 'ag-cg-preset-cool', { 'data-val': 'cool' });
  const btnSparkle = makeNode('button', 'ag-cg-preset-sparkle', { 'data-val': 'sparkle' });
  const btnCustom = makeNode('button', 'ag-cg-preset-custom', { 'data-val': 'custom' });
  [btnVideo, btnCool, btnSparkle, btnCustom].forEach((b) => segPreset.appendChild(b));

  const wBlue = makeNode('input', 'ag-cg-weight-blue', { 'data-ag-cg-weight': 'blue' });
  const wGreen = makeNode('input', 'ag-cg-weight-green', { 'data-ag-cg-weight': 'green' });
  const wYellow = makeNode('input', 'ag-cg-weight-yellow', { 'data-ag-cg-weight': 'yellow' });
  const wRed = makeNode('input', 'ag-cg-weight-red', { 'data-ag-cg-weight': 'red' });
  const pBlue = makeNode('span', 'ag-cg-pct-blue');
  const pGreen = makeNode('span', 'ag-cg-pct-green');
  const pYellow = makeNode('span', 'ag-cg-pct-yellow');
  const pRed = makeNode('span', 'ag-cg-pct-red');
  const arcInp = makeNode('input', 'ag-cg-arc', { 'data-ag-cg-slider': 'arcRatio' });
  const arcVal = makeNode('span', 'ag-cg-val-arc');
  const periodInp = makeNode('input', 'ag-cg-period', { 'data-ag-cg-slider': 'periodSec' });
  const periodVal = makeNode('span', 'ag-cg-val-period');
  const lwInp = makeNode('input', 'ag-cg-line-width', { 'data-ag-cg-slider': 'lineWidth' });
  const intInp = makeNode('input', 'ag-cg-intensity', { 'data-ag-cg-slider': 'glowIntensity' });
  const resetBtn = makeNode('button', 'ag-cg-btn-reset');
  const specBar = makeNode('div', 'ag-cg-spectrum-preview');

  [swEnabled, swDisableHalo, swTyping, segStyle, segPreset, wBlue, wGreen, wYellow, wRed, pBlue, pGreen, pYellow, pRed, arcInp, arcVal, periodInp, periodVal, lwInp, intInp, resetBtn, specBar].forEach((n) => root.appendChild(n));

  let cfg = composerGlowMod.normalizeComposerGlowConfig({ enabled: true });
  const render = () => settingsUi.renderComposerGlowPage(root, { config: cfg });
  settingsUi.initComposerGlowPage(root, {
    onPatch(patch) {
      cfg = composerGlowMod.normalizeComposerGlowConfig({
        ...cfg,
        ...patch,
        ...(patch.weights ? { weights: { ...cfg.weights, ...patch.weights } } : {})
      });
      render();
    },
    onReset() {
      cfg = composerGlowMod.createDefaultComposerGlowConfig();
      render();
    }
  });
  render();

  // 点击冷调克制预设：回填 62/16/7/15
  btnCool.click();
  assert.equal(cfg.colorPreset, 'cool');
  assert.equal(wBlue.value, '62');
  assert.equal(wGreen.value, '16');
  assert.equal(wYellow.value, '7');
  assert.equal(wRed.value, '15');
  assert.equal(pBlue.textContent, '62%');

  // 手动改蓝权重为 20：切为 custom 且百分比同步归一化
  wBlue.value = '20';
  wBlue.dispatchEvent({ type: 'input', target: wBlue });
  assert.equal(cfg.colorPreset, 'custom');
  const sumPct = parseInt(pBlue.textContent, 10) + parseInt(pGreen.textContent, 10) + parseInt(pYellow.textContent, 10) + parseInt(pRed.textContent, 10);
  assert.equal(sumPct, 100);

  // 调整 arcRatio = 0.45，切到 ring 后禁用，再切回 comet 保留 0.45
  arcInp.value = '0.45';
  arcInp.dispatchEvent({ type: 'input', target: arcInp });
  assert.equal(cfg.arcRatio, 0.45);
  btnRing.click();
  assert.equal(arcInp.disabled, true);
  assert.equal(cfg.arcRatio, 0.45);
  btnComet.click();
  assert.equal(arcInp.disabled, false);
  assert.equal(cfg.arcRatio, 0.45);

  // 开启去除光晕：禁用外晕强度滑块并保留原值，关闭后恢复可用
  intInp.value = '0.35';
  intInp.dispatchEvent({ type: 'input', target: intInp });
  assert.equal(cfg.glowIntensity, 0.35);
  swDisableHalo.click();
  assert.equal(cfg.disableHalo, true);
  assert.equal(intInp.disabled, true);
  assert.equal(cfg.glowIntensity, 0.35);
  swDisableHalo.click();
  assert.equal(cfg.disableHalo, false);
  assert.equal(intInp.disabled, false);
  assert.equal(cfg.glowIntensity, 0.35);

  // 关闭总开关：禁用子控件并保留原值
  swEnabled.click();
  assert.equal(cfg.enabled, false);
  assert.equal(swDisableHalo.disabled, true);
  assert.equal(btnRing.disabled, true);
  assert.equal(wBlue.disabled, true);
  assert.equal(periodInp.disabled, true);
  assert.equal(swTyping.disabled, true);
  assert.equal(cfg.arcRatio, 0.45);
  assert.equal(cfg.colorPreset, 'custom');

  // 重新开启并恢复默认
  swEnabled.click();
  assert.equal(cfg.enabled, true);
  assert.equal(cfg.arcRatio, 0.45);
  resetBtn.click();
  assert.equal(cfg.colorPreset, 'video');
  assert.equal(cfg.arcRatio, 0.74);

  // 分屏双输入框独立响应互不串扰
  const f1 = buildComposerFixture(env.doc, { statusBarId: 'composer-status-bar' });
  const f2 = buildComposerFixture(env.doc, { statusBarId: 'csb-clone-2', statusBarClass: 'ag-csb-pane-clone' });
  f1.shell._rect = { left: 40, top: 600, width: 500, height: 90, right: 540, bottom: 690 };
  f2.shell._rect = { left: 600, top: 600, width: 500, height: 90, right: 1100, bottom: 690 };

  const ctrl = composerGlowMod.createComposerGlowController({
    document: env.doc,
    window: env.win,
    initialConfig: { enabled: true, trigger: 'has-text' },
    canvasContextFactory: () => env.makeMockGl()
  });
  ctrl.start();
  assert.equal(ctrl.getInstanceCount(), 2);

  f1.editor.textContent = '左窗格文字';
  f1.shell.dispatchEvent({ type: 'input', target: f1.editor });
  env.stepFrames(15);
  const stBoth = ctrl.getMetrics().instances;
  assert.equal(stBoth[0].hasText, true);
  assert.ok(stBoth[0].visibility > 0.3);
  assert.equal(stBoth[1].hasText, false);
  assert.equal(stBoth[1].visibility, 0);
  ctrl.dispose();

  // 实时预览渲染器：激活时渲染，支持发送冲刺，离页/关闭立即停帧
  const prevStage = env.doc.createElement('div');
  const prevShell = env.doc.createElement('div');
  prevStage._rect = { left: 0, top: 0, width: 640, height: 156, right: 640, bottom: 156 };
  prevShell._rect = { left: 68, top: 40, width: 504, height: 76, right: 572, bottom: 116 };
  prevStage.appendChild(prevShell);
  env.doc.body.appendChild(prevStage);
  const preview = composerGlowMod.createComposerGlowPreview(prevStage, prevShell, {
    document: env.doc,
    window: env.win,
    initialConfig: { enabled: true, disableHalo: false, glowIntensity: 0.25 },
    canvasContextFactory: () => env.makeMockGl()
  });
  preview.setActive(true);
  env.stepFrames(5);
  assert.equal(preview.getMetrics().rafRunning, true);
  assert.ok(preview.getMetrics().drawCount >= 3);
  assert.equal(preview.triggerSendBurst(), true);
  preview.setConfig({ enabled: true, disableHalo: true, glowIntensity: 0.25 });
  assert.equal(preview.getMetrics().disableHalo, true);
  preview.setActive(false);
  const drawsBeforeIdle = preview.getMetrics().drawCount;
  env.stepFrames(15);
  assert.equal(preview.getMetrics().rafRunning, false);
  assert.equal(preview.getMetrics().drawCount, drawsBeforeIdle);
  preview.dispose();

  // 检查 Google 预设命名已更新
  const glowHtmlCheck = settingsUi.buildComposerGlowPageHtml();
  assert.ok(glowHtmlCheck.includes('>Google</button>'));
  assert.ok(glowHtmlCheck.includes('id="ag-cg-preview-stage"'));
  assert.ok(glowHtmlCheck.includes('id="ag-cg-sw-disable-halo"'));
  assert.equal(glowHtmlCheck.includes('视频原味'), false);
});

/* ----------------------------------------------------------------------
   6. 三语零括号检查 & 构建产物无原稿路径泄露检查
   ---------------------------------------------------------------------- */
test('三语 composerGlow 可见文案不含中英文括号且构建产物无原型路径泄露', () => {
  const i18nSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'i18n.js'), 'utf8');
  const keyRe = /'(composerGlow\.[^']+)':\s*\{\s*'zh-CN':\s*'([^']*)',\s*'zh-TW':\s*'([^']*)',\s*en:\s*'([^']*)'\s*\}/g;
  let match;
  let count = 0;
  while ((match = keyRe.exec(i18nSrc)) !== null) {
    count += 1;
    const [, key, zhCn, zhTw, en] = match;
    for (const [locale, txt] of [['zh-CN', zhCn], ['zh-TW', zhTw], ['en', en]]) {
      assert.ok(txt.trim().length > 0, `${key} [${locale}] 不能为空`);
      assert.equal(/[()（）]/.test(txt), false, `${key} [${locale}] 不得含中英文括号: ${txt}`);
    }
  }
  assert.ok(count >= 30, `composerGlow 三语条目数量应充足，实测 ${count}`);

  const builtRenderer = fs.readFileSync(path.join(ROOT, 'lib', 'meter-renderer.js'), 'utf8');
  const modSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'composer-glow.js'), 'utf8');
  for (const [name, content] of [['meter-renderer.js', builtRenderer], ['src/renderer/composer-glow.js', modSrc]]) {
    assert.equal(/googledesign\.html/i.test(content), false, `${name} 不得包含原稿文件名`);
    assert.equal(/D:\\Desktop|D:\/Desktop|设计稿|codex-clipboard/i.test(content), false, `${name} 不得包含本机原型路径`);
  }
  assert.ok(builtRenderer.includes('AGComposerGlow'));
  assert.ok(builtRenderer.includes('sdRoundedBox'));
  assert.ok(builtRenderer.includes('sampleDiffusedLight'));
  assert.ok(builtRenderer.includes('buildComposerGlowPageHtml'));
});

test('底栏对齐方式 composerBarAlign 支持居中、靠右、铺开持久化校验与设置页控件', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-csb-align-'));
  try {
    // 默认居中
    const defPrefs = collector.getPluginSettings(tmpDir);
    assert.equal(defPrefs.composerBarAlign, 'center');

    // 保存靠右、铺开与非法值拦截
    assert.equal(collector.savePluginSettings({ uiPreferences: { composerBarAlign: 'right' } }, tmpDir).ok, true);
    assert.equal(collector.getPluginSettings(tmpDir).composerBarAlign, 'right');

    assert.equal(collector.savePluginSettings({ composerBarAlign: 'spread' }, tmpDir).ok, true);
    assert.equal(collector.getPluginSettings(tmpDir).composerBarAlign, 'spread');

    assert.equal(collector.savePluginSettings({ uiPreferences: { composerBarAlign: 'invalid-align' } }, tmpDir).ok, true);
    assert.equal(collector.getPluginSettings(tmpDir).composerBarAlign, 'spread');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  const mainHtml = settingsUi.buildNativeSettingsPageHtml();
  assert.ok(mainHtml.includes('data-ag-ns-seg="composerBarAlign"'));
  assert.ok(mainHtml.includes('data-val="center"'));
  assert.ok(mainHtml.includes('data-val="right"'));
  assert.ok(mainHtml.includes('data-val="spread"'));

  const builtRenderer = fs.readFileSync(path.join(ROOT, 'lib', 'meter-renderer.js'), 'utf8');
  assert.ok(builtRenderer.includes('#composer-status-bar[data-align="center"]'));
  assert.ok(builtRenderer.includes('#composer-status-bar[data-align="spread"]'));
});

test('个人 Token 用量配色 heatPreset/customColors 与月度视图偏好 profileMonthPrefs 走后端持久化不随重启换端口回退蓝色', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-color-persist-'));
  try {
    const saveRes = collector.savePluginSettings({
      uiPreferences: {
        heatPreset: 'purple',
        customColors: {
          heatLvl1: '#c084fc',
          heatLvl4: '#4c1d95',
          monthAccent: '#a855f7',
          bogusKey: '#ffffff',
          heatLvl2: 'javascript:alert(1)'
        },
        profileMonthPrefs: {
          view: 'ridge',
          scaleMode: 'linear',
          showCumulative: true,
          alignMonSun: false,
          accentColor: '#ec4899'
        }
      }
    }, tmpDir);
    assert.equal(saveRes.ok, true);

    const loaded = collector.getPluginSettings(tmpDir);
    assert.equal(loaded.uiPreferences.heatPreset, 'purple');
    assert.equal(loaded.uiPreferences.customColors.heatLvl1, '#c084fc');
    assert.equal(loaded.uiPreferences.customColors.heatLvl4, '#4c1d95');
    assert.equal(loaded.uiPreferences.customColors.monthAccent, '#a855f7');
    assert.equal(loaded.uiPreferences.customColors.bogusKey, undefined);
    assert.equal(loaded.uiPreferences.customColors.heatLvl2, undefined);
    assert.deepEqual(loaded.uiPreferences.profileMonthPrefs, {
      view: 'ridge',
      scaleMode: 'linear',
      showCumulative: true,
      alignMonSun: false,
      accentColor: '#ec4899'
    });

    // 非法 heatPreset 应被拦截不覆盖有效配置
    const badRes = collector.savePluginSettings({
      uiPreferences: { heatPreset: 'neon-invalid' }
    }, tmpDir);
    assert.equal(badRes.ok, true);
    assert.equal(collector.getPluginSettings(tmpDir).uiPreferences.heatPreset, 'purple');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  const builtRenderer = fs.readFileSync(path.join(ROOT, 'lib', 'meter-renderer.js'), 'utf8');
  assert.ok(builtRenderer.includes('flushPersistCustomColorsToHost'));
  assert.ok(builtRenderer.includes('profileMonthPrefs'));
});

test('外圈光环亮度与锐利度新默认值、旧配置迁移、光学单调性、WebGL/CSS回退同步及与打字预测层销毁隔离', () => {
  // 1. 新默认值本身更亮更锐利
  const def = composerGlowMod.createDefaultComposerGlowConfig();
  assert.equal(def.brightness, 1.35);
  assert.equal(def.sharpness, 0.72);

  // 2. 旧配置迁移（不含 brightness / sharpness 时自动补新默认值，且保留既有用户参数）
  const migrated = composerGlowMod.normalizeComposerGlowConfig({
    enabled: true,
    style: 'ring',
    trigger: 'on-focus',
    colorPreset: 'custom',
    weights: { blue: 29, green: 11, yellow: 9, red: 4 },
    periodSec: 9,
    arcRatio: 0.74,
    lineWidth: 1.7,
    glowIntensity: 0.2
  });
  assert.equal(migrated.brightness, 1.35);
  assert.equal(migrated.sharpness, 0.72);
  assert.equal(migrated.style, 'ring');
  assert.equal(migrated.periodSec, 9);
  assert.equal(migrated.glowIntensity, 0.2);

  // 越界夹紧
  const clampedHi = composerGlowMod.normalizeComposerGlowConfig({ brightness: 9.9, sharpness: 2.5 });
  assert.equal(clampedHi.brightness, 2.2);
  assert.equal(clampedHi.sharpness, 1.0);
  const clampedLo = composerGlowMod.normalizeComposerGlowConfig({ brightness: -1, sharpness: -0.4 });
  assert.equal(clampedLo.brightness, 0.5);
  assert.equal(clampedLo.sharpness, 0.0);

  // 3. 光学剖面单调性：固定锐利度调亮度 -> 仅提亮、不扩大外晕衰减距离；固定亮度调锐利度 -> 核心过渡与外晕扩散严格收紧
  const pBrightLo = composerGlowMod.computeComposerGlowOpticalProfile({ brightness: 0.65, sharpness: 0.72 });
  const pBrightDef = composerGlowMod.computeComposerGlowOpticalProfile({ brightness: 1.35, sharpness: 0.72 });
  const pBrightHi = composerGlowMod.computeComposerGlowOpticalProfile({ brightness: 2.05, sharpness: 0.72 });
  assert.ok(pBrightLo.cssRingBrightness < pBrightDef.cssRingBrightness && pBrightDef.cssRingBrightness < pBrightHi.cssRingBrightness);
  assert.equal(pBrightLo.coreHalfCss, pBrightHi.coreHalfCss);
  assert.equal(pBrightLo.tightSpreadCss, pBrightHi.tightSpreadCss);

  const pSharpLo = composerGlowMod.computeComposerGlowOpticalProfile({ brightness: 1.35, sharpness: 0.10 });
  const pSharpDef = composerGlowMod.computeComposerGlowOpticalProfile({ brightness: 1.35, sharpness: 0.72 });
  const pSharpHi = composerGlowMod.computeComposerGlowOpticalProfile({ brightness: 1.35, sharpness: 1.00 });
  assert.ok(pSharpLo.coreHalfCss > pSharpDef.coreHalfCss && pSharpDef.coreHalfCss > pSharpHi.coreHalfCss);
  assert.ok(pSharpLo.aaEdgeCss > pSharpDef.aaEdgeCss && pSharpDef.aaEdgeCss > pSharpHi.aaEdgeCss);
  assert.ok(pSharpLo.rimSpreadCss > pSharpDef.rimSpreadCss && pSharpDef.rimSpreadCss > pSharpHi.rimSpreadCss);
  assert.ok(pSharpLo.tightSpreadCss > pSharpDef.tightSpreadCss && pSharpDef.tightSpreadCss > pSharpHi.tightSpreadCss);
  assert.ok(pSharpLo.wideSpreadCss > pSharpDef.wideSpreadCss && pSharpDef.wideSpreadCss > pSharpHi.wideSpreadCss);
  assert.ok(pSharpLo.innerSpreadCss > pSharpDef.innerSpreadCss && pSharpDef.innerSpreadCss > pSharpHi.innerSpreadCss);
  assert.ok(pSharpLo.cssHaloBlurPx > pSharpDef.cssHaloBlurPx && pSharpDef.cssHaloBlurPx > pSharpHi.cssHaloBlurPx);

  // 4. WebGL uniform 与着色器包含保色标量映射和独立 uBrightness/uSharpness
  assert.ok(composerGlowMod.FRAG_SRC.includes('uniform float uBrightness;'));
  assert.ok(composerGlowMod.FRAG_SRC.includes('uniform float uSharpness;'));
  assert.ok(composerGlowMod.FRAG_SRC.includes('mappedMax / lumMax'));

  // 5. WebGL 与 CSS 回退实时生效 + 与 D 层的销毁隔离
  const env = createMockEnv();
  const { shell, editor } = buildComposerFixture(env.doc, { initialText: '测试光环' });
  // 模拟 D 角色在编辑器同级挂载的打字预测层与专属样式
  const typingFxLayer = env.doc.createElement('div');
  typingFxLayer.setAttribute('data-ag-typing-fx', 'true');
  editor.parentElement.appendChild(typingFxLayer);
  const typingFxStyle = env.doc.createElement('style');
  typingFxStyle.id = 'ag-typing-fx-styles';
  env.doc.head.appendChild(typingFxStyle);

  const uniformValues = new Map();
  const mockGl = env.makeMockGl();
  const origGetLoc = mockGl.getUniformLocation;
  mockGl.getUniformLocation = (_p, name) => name;
  mockGl.uniform1f = (loc, v) => { uniformValues.set(loc, v); };

  const ctrl = composerGlowMod.createComposerGlowController({
    document: env.doc,
    window: env.win,
    initialConfig: { enabled: true, trigger: 'always', brightness: 1.85, sharpness: 0.90 },
    canvasContextFactory: () => mockGl
  });
  ctrl.start();
  env.stepFrames(3);
  assert.equal(uniformValues.get('uBrightness'), 1.85);
  assert.equal(uniformValues.get('uSharpness'), 0.90);

  // 切换至 CSS 回退验证变量同步
  const inst = ctrl.getInstancesForTest()[0];
  inst.getCanvas().dispatchEvent({ type: 'webglcontextlost', preventDefault() { } });
  env.stepFrames(2);
  const fb = inst.getFallbackEl();
  assert.equal(fb.style.getPropertyValue('--ag-cg-ring-brightness'), String(composerGlowMod.computeComposerGlowOpticalProfile({ brightness: 1.85, sharpness: 0.90 }).cssRingBrightness.toFixed(2)));
  assert.ok(parseFloat(fb.style.getPropertyValue('--ag-cg-halo-blur')) < 6.0);

  // 关闭并销毁外圈光环后，D 的预测层节点与样式完好无损
  ctrl.setConfig({ ...ctrl.getConfig(), enabled: false });
  ctrl.dispose();
  assert.equal(typingFxLayer.isConnected, true);
  assert.equal(env.doc.getElementById('ag-typing-fx-styles'), typingFxStyle);

  // 6. 后端持久化与恢复默认校验
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-glow-bright-sharp-'));
  try {
    assert.equal(collector.savePluginSettings({
      composerGlow: { brightness: 1.95, sharpness: 0.85, periodSec: 15.2 }
    }, tmpDir).ok, true);
    const loaded = collector.getPluginSettings(tmpDir);
    assert.equal(loaded.composerGlow.brightness, 1.95);
    assert.equal(loaded.composerGlow.sharpness, 0.85);
    assert.equal(loaded.composerGlow.periodSec, 15.2);

    assert.equal(collector.savePluginSettings({ composerGlow: null }, tmpDir).ok, true);
    const resetLoaded = collector.getPluginSettings(tmpDir);
    assert.equal(resetLoaded.composerGlow.brightness, 1.35);
    assert.equal(resetLoaded.composerGlow.sharpness, 0.72);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  // 7. 设置页两控件渲染、交互与 disableHalo 独立可用
  const glowHtml = settingsUi.buildComposerGlowPageHtml();
  assert.ok(glowHtml.includes('id="ag-cg-brightness"'));
  assert.ok(glowHtml.includes('id="ag-cg-sharpness"'));
  const root = env.doc.createElement('div');
  const idMap = new Map();
  const mk = (tag, id, attrs = {}) => {
    const n = env.doc.createElement(tag);
    if (id) { n.id = id; idMap.set(id, n); }
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    root.appendChild(n);
    return n;
  };
  root.getElementById = (id) => idMap.get(id) || null;
  const swEnabled = mk('button', 'ag-cg-sw-enabled', { 'aria-checked': 'true', 'data-ag-cg-switch': 'enabled' });
  const swDisableHalo = mk('button', 'ag-cg-sw-disable-halo', { 'aria-checked': 'false', 'data-ag-cg-switch': 'disableHalo' });
  const brightInp = mk('input', 'ag-cg-brightness', { 'data-ag-cg-slider': 'brightness' });
  const brightVal = mk('span', 'ag-cg-val-brightness');
  const sharpInp = mk('input', 'ag-cg-sharpness', { 'data-ag-cg-slider': 'sharpness' });
  const sharpVal = mk('span', 'ag-cg-val-sharpness');
  const resetBtn = mk('button', 'ag-cg-btn-reset');
  let uiCfg = composerGlowMod.normalizeComposerGlowConfig({ enabled: true });
  const renderUi = () => settingsUi.renderComposerGlowPage(root, { config: uiCfg });
  settingsUi.initComposerGlowPage(root, {
    onPatch(p) { uiCfg = composerGlowMod.normalizeComposerGlowConfig({ ...uiCfg, ...p }); renderUi(); },
    onReset() { uiCfg = composerGlowMod.createDefaultComposerGlowConfig(); renderUi(); }
  });
  renderUi();
  assert.equal(brightVal.textContent, '1.35x');
  assert.equal(sharpVal.textContent, '72%');
  brightInp.value = '1.85';
  brightInp.dispatchEvent({ type: 'input', target: brightInp });
  sharpInp.value = '0.90';
  sharpInp.dispatchEvent({ type: 'input', target: sharpInp });
  assert.equal(uiCfg.brightness, 1.85);
  assert.equal(uiCfg.sharpness, 0.9);
  assert.equal(brightVal.textContent, '1.85x');
  assert.equal(sharpVal.textContent, '90%');
  swDisableHalo.click();
  assert.equal(brightInp.disabled, false);
  assert.equal(sharpInp.disabled, false);
  swEnabled.click();
  assert.equal(brightInp.disabled, true);
  assert.equal(sharpInp.disabled, true);
  swEnabled.click();
  resetBtn.click();
  assert.equal(uiCfg.brightness, 1.35);
  assert.equal(uiCfg.sharpness, 0.72);
});

test('PR #200 回归：深色 WebGL 12px 窄外晕、CSS 回退窄光晕、预览发送按钮与简化样式搜索兼容', () => {
  // 1. WebGL 着色器包含深色 12 CSS px 近边门限与窄外晕系数，同时保留亮度/锐利度兼容
  assert.ok(composerGlowMod.FRAG_SRC.includes('float nearEdge = 1.0 - smoothstep(0.0, 12.0, max(0.0, dCss));'));
  assert.ok(composerGlowMod.FRAG_SRC.includes('tightHalo * 0.14 * haloGain * haloBrightMod + wideBloom * 0.035 * wideGain'));

  // 2. CSS 回退深色外晕 outset / opacity / blur / breathe 显著收窄于浅色
  const darkProf = composerGlowMod.computeComposerGlowOpticalProfile({ glowIntensity: 0.92, brightness: 1.35, sharpness: 0.72 }, false);
  const lightProf = composerGlowMod.computeComposerGlowOpticalProfile({ glowIntensity: 0.92, brightness: 1.35, sharpness: 0.72 }, true);
  assert.ok(darkProf.cssHaloInsetPx <= 2.6 && darkProf.cssHaloInsetPx < lightProf.cssHaloInsetPx);
  assert.ok(darkProf.cssHaloOpacity < lightProf.cssHaloOpacity);
  assert.ok(darkProf.cssHaloBlurPx < lightProf.cssHaloBlurPx);
  assert.equal(darkProf.cssBreatheMinPx, 2);
  assert.equal(darkProf.cssBreatheMaxPx, 4);
  assert.equal(lightProf.cssBreatheMinPx, 11);
  assert.equal(lightProf.cssBreatheMaxPx, 15);

  // 3. 设置页移除重复顶部测试发送按钮，仅保留右下发送箭头且样式名与旧搜索词均兼容
  const html = settingsUi.buildComposerGlowPageHtml();
  assert.equal(html.includes('ag-cg-preview-test-btn'), false);
  assert.ok(html.includes('id="ag-cg-preview-send"'));
  assert.ok(html.includes('data-i18n-aria="composerGlow.preview.sendTest"'));
  assert.ok(html.includes('>彗星<') && html.includes('>包围<') && html.includes('>呼吸<'));
  const entries = settingsUi.buildPluginSettingsSearchIndex();
  const styleEntry = entries.find((e) => e.id === 'composerGlow.style');
  assert.ok(styleEntry);
  for (const kw of ['彗星', '包围', '呼吸', '流光彗星', '整圈流光', '轻呼吸光晕']) {
    assert.ok(styleEntry.keywords.includes(kw), `搜索词应兼容 ${kw}`);
  }
});

function classesHas(el, cls) {
  return Boolean(el && el.classList && el.classList.contains(cls));
}

test('输入框流光层叠上下文归属宿主主容器且低于插件浮层与原生概览', () => {
  const env = createMockEnv({ webgl: true });
  const sheet = env.doc.createElement('div');
  sheet.className = 'agy-sheet relative z-0';
  const composerWrap = env.doc.createElement('div');
  composerWrap.className = 'relative z-10';
  const shell = env.doc.createElement('div');
  shell.id = 'antigravity.agentSidePanelInputBox';
  shell.className = 'surface-composer';
  const editor = env.doc.createElement('div');
  editor.setAttribute('contenteditable', 'true');
  shell.appendChild(editor);
  composerWrap.appendChild(shell);
  sheet.appendChild(composerWrap);
  env.doc.body.appendChild(sheet);

  let isLightTheme = false;
  const ctrl = composerGlowMod.createComposerGlowController({
    document: env.doc,
    window: env.win,
    now: () => env.now(),
    getIsLightTheme: () => isLightTheme,
    canvasContextFactory: () => env.makeMockGl(),
    watchDocumentMutations: false,
    initialConfig: { enabled: true, trigger: 'on-focus', style: 'comet', palette: 'google-4' }
  });
  ctrl.start();

  const inst = ctrl.getInstancesForTest()[0];
  assert.ok(inst, '应挂载流光实例');
  const canvasEl = inst.getCanvas();
  const fallbackEl = inst.getFallbackEl();

  // 1. 宿主主容器 div.relative.z-0 可安全承载 fixed 节点时，流光应挂载在其内部而非 document.body
  assert.strictEqual(canvasEl.parentElement === sheet, true, 'WebGL 流光画布应挂载在 div.relative.z-0 内部');
  assert.strictEqual(fallbackEl.parentElement === sheet, true, 'CSS 降级流光应挂载在 div.relative.z-0 内部');

  // 2. 未聚焦时（always 常驻）与聚焦时（on-focus），及宿主 z-0 抬升至 40 时，流光均正常绘制且层级位于 (10, 20)
  ctrl.setConfig({ ...ctrl.getConfig(), trigger: 'always' });
  sheet.style.zIndex = '40';
  env.stepFrames(5, 16.67);
  assert.ok(ctrl.getMetrics().drawCount > 0, '未聚焦常驻态流光应正常绘制');

  ctrl.resetMetrics();
  ctrl.setConfig({ ...ctrl.getConfig(), trigger: 'on-focus' });
  env.doc.activeElement = editor;
  shell.dispatchEvent({ type: 'focusin', target: editor });
  env.stepFrames(5, 16.67);
  const darkZ = Number(canvasEl.style.getPropertyValue('--ag-cg-z-index'));
  const darkFallbackZ = Number(fallbackEl.style.getPropertyValue('--ag-cg-z-index'));
  assert.ok(darkZ > 10 && darkZ < 20, `抬升后深色 WebGL 流光 z-index 应在 (10, 20)，实际为 ${darkZ}`);
  assert.ok(darkFallbackZ > 10 && darkFallbackZ < 20, `抬升后深色 CSS 降级流光 z-index 应在 (10, 20)，实际为 ${darkFallbackZ}`);
  assert.ok(ctrl.getMetrics().drawCount > 0, '深色聚焦态流光应正常绘制');

  isLightTheme = true;
  ctrl.notifyThemeChange();
  env.stepFrames(5, 16.67);
  const lightZ = Number(canvasEl.style.getPropertyValue('--ag-cg-z-index'));
  assert.ok(lightZ > 10 && lightZ < 20, `浅色主题流光 z-index 应在 (10, 20)，实际为 ${lightZ}`);
  assert.equal(canvasEl.getAttribute('data-theme'), 'light');

  // 3. 若 div.relative.z-0 存在 transform（会截获 position:fixed），安全回退至 document.body 且层级仍低于 20
  sheet.style.transform = 'translateZ(0)';
  env.stepFrames(2, 16.67);
  assert.strictEqual(canvasEl.parentElement === env.doc.body, true, 'z-0 存在 transform 时应回退挂载到 document.body');
  assert.strictEqual(fallbackEl.parentElement === env.doc.body, true, 'z-0 存在 transform 时降级层应回退挂载到 document.body');
  const fallbackRootZ = Number(canvasEl.style.getPropertyValue('--ag-cg-z-index'));
  assert.ok(fallbackRootZ > 0 && fallbackRootZ < 20, `回退挂 body 时 z-index 仍应低于 20，实际为 ${fallbackRootZ}`);

  // 4. 销毁后干净移除
  ctrl.dispose();
  assert.equal(env.doc.querySelectorAll('[data-ag-composer-glow]').length, 0);
});

test('深色主题流光在宿主层叠上下文内使用真透明 alpha 合成，无不透明纯黑底且不依赖 mix-blend-mode: screen', () => {
  const frag = composerGlowMod.FRAG_SRC;
  assert.equal(
    /gl_FragColor\s*=\s*vec4\(\s*clamp\(srgb,\s*0\.0,\s*1\.0\)\s*,\s*1\.0\s*\)/.test(frag),
    false,
    '深色主题片元着色器不得输出不透明 alpha=1.0 纯黑底板'
  );
  assert.match(
    frag,
    /float\s+alpha\s*=\s*max\(srgb\.r,\s*max\(srgb\.g,\s*srgb\.b\)\)/,
    '深色主题片元着色器应按峰值亮度派生真实透明 alpha'
  );
  assert.match(
    frag,
    /gl_FragColor\s*=\s*vec4\(\s*srgb\s*\/\s*alpha\s*,\s*alpha\s*\)/,
    '深色主题非预乘 WebGL 画布应输出反预乘色值与真实 alpha'
  );

  const env = createMockEnv();
  const sheet = env.doc.createElement('div');
  sheet.className = 'agy-sheet relative z-0 bg-transparent';
  sheet.style.position = 'relative';
  sheet.style.zIndex = '0';
  env.doc.body.appendChild(sheet);

  const shell = env.doc.createElement('div');
  shell.className = 'composer-shell';
  shell.style.borderRadius = '16px';
  shell.style.backgroundColor = 'rgb(30, 30, 30)';
  shell._rect = { left: 120, top: 420, width: 640, height: 112 };
  const editor = env.doc.createElement('div');
  editor.setAttribute('contenteditable', 'true');
  editor.setAttribute('data-lexical-editor', 'true');
  shell.appendChild(editor);
  sheet.appendChild(shell);

  const ctrl = composerGlowMod.createComposerGlowController({
    document: env.doc,
    window: env.win,
    initialConfig: { enabled: true, trigger: 'always' },
    getIsLightTheme: () => false,
    getExtraComposers: () => [shell]
  });
  ctrl.start();

  const styleEl = env.doc.getElementById('ag-composer-glow-styles');
  assert.ok(styleEl && typeof styleEl.textContent === 'string', '必须注入流光全局样式');
  assert.equal(
    /mix-blend-mode\s*:\s*screen/i.test(styleEl.textContent),
    false,
    '在 div.relative.z-0 独立层叠上下文内不得依赖 mix-blend-mode: screen'
  );

  const canvasEl = env.doc.querySelector('canvas[data-ag-composer-glow="webgl"]');
  assert.ok(canvasEl, '应创建 WebGL 流光画布');
  assert.strictEqual(canvasEl.parentElement === sheet, true, '流光画布仍须挂载在 div.relative.z-0 内以防遮挡插件浮层');
  ctrl.dispose();
});

test('Issue #264: 展开/收起右侧栏导致定宽输入框横向偏移 300px 或动画伸缩时，流光同帧零滞留跟随且 400ms 后无残留 rAF', () => {
  assert.equal(composerGlowMod.COMPOSER_GLOW_LAYOUT_PULSE_MS, 360);

  // Mock ResizeObserver 记录所有被观察节点并支持按目标触发回调
  const roInstances = [];
  class MockResizeObserver {
    constructor(cb) {
      this.cb = cb;
      this.targets = new Set();
      roInstances.push(this);
    }
    observe(node) { this.targets.add(node); }
    unobserve(node) { this.targets.delete(node); }
    disconnect() { this.targets.clear(); }
    notifyTarget(node) {
      if (this.targets.has(node)) {
        this.cb([{ target: node }]);
      }
    }
  }

  // 使用 reducedMotion: true 让稳态流光保持 0 常驻 rAF，从而精确校验 360ms 按需脉冲启动与 400ms 后彻底归零无泄漏
  const env = createMockEnv({ reducedMotion: true, dpr: 1 });
  let perfNow = 1000;
  env.win.performance = { now: () => perfNow };
  env.win.ResizeObserver = MockResizeObserver;

  // 构造模拟宿主 7 层深层弹性工作区：.monaco-workbench -> splitRow -> [leftChatBranch (含 5 层嵌套到 shell), rightEditorSidebar]
  const workbench = env.doc.createElement('div');
  workbench.className = 'monaco-workbench';
  const splitRow = env.doc.createElement('div');
  splitRow.className = 'split-view-container';
  const leftChatBranch = env.doc.createElement('div');
  leftChatBranch.className = 'split-view-view chat-pane';
  const rightEditorSidebar = env.doc.createElement('div');
  rightEditorSidebar.className = 'split-view-view part editor-right-pane';

  // 在 leftChatBranch 下嵌套 5 层容器（超过旧版 4 层限制），验证深层祖先链 + 同级兄弟分栏仍被完整观测
  let curParent = leftChatBranch;
  for (let i = 0; i < 5; i += 1) {
    const layer = env.doc.createElement('div');
    layer.className = `chat-nest-layer-${i}`;
    curParent.appendChild(layer);
    curParent = layer;
  }

  const shell = env.doc.createElement('div');
  shell.id = 'antigravity.agentSidePanelInputBox';
  shell.className = 'surface-composer';
  shell.style.borderRadius = '20px';
  shell.style.backgroundColor = 'rgb(30, 30, 32)';
  shell._rect = { left: 100, top: 600, width: 520, height: 96, right: 620, bottom: 696 };
  const editor = env.doc.createElement('div');
  editor.setAttribute('contenteditable', 'true');
  editor.setAttribute('data-lexical-editor', 'true');
  editor.textContent = 'hello world';
  shell.appendChild(editor);
  curParent.appendChild(shell);

  const fileTreeItem = env.doc.createElement('div');
  fileTreeItem.className = 'explorer-file-item';

  splitRow.appendChild(leftChatBranch);
  splitRow.appendChild(rightEditorSidebar);
  workbench.appendChild(fileTreeItem);
  workbench.appendChild(splitRow);
  env.doc.body.appendChild(workbench);

  const ctrl = composerGlowMod.createComposerGlowController({
    document: env.doc,
    window: env.win,
    canvasContextFactory: () => env.makeMockGl(),
    watchDocumentMutations: false,
    initialConfig: { enabled: true, trigger: 'has-text', style: 'comet' }
  });
  ctrl.start();
  try {
    // 推进初始化渐显至稳定静止态（reducedMotion 下稳定收敛后 rAF 队列必须归零）
    for (let i = 0; i < 60; i += 1) {
      perfNow += 25;
      env.stepFrames(1, 25);
    }
    assert.equal(env.getPendingRafCount(), 0, '稳态静止时应保持 0 常驻 rAF');
    assert.equal(ctrl.getMetrics().layoutPulseActive, false);

    const pad = composerGlowMod.COMPOSER_GLOW_PAD_CSS;
    const inst = ctrl.getInstancesForTest()[0];
    const canvasEl = inst.getCanvas();
    const fallbackEl = inst.getFallbackEl();
    assert.equal(canvasEl.style.left, `${100 - pad}px`, '初始 WebGL 画布 left 应对齐 100 - pad');

    // 1. 验证兄弟分栏 rightEditorSidebar 已在深层祖先链 ResizeObserver 观测集合内
    const observedRightPane = roInstances.some((ro) => ro.targets.has(rightEditorSidebar));
    assert.equal(observedRightPane, true, '深层分栏祖先链的同级右侧栏节点必须被共享 ResizeObserver 观测');

    // 2. 模拟展开右侧栏导致定宽输入框纯水平偏移 +300px（自身 width=520, height=96 完全不变）
    shell._rect = { left: 400, top: 600, width: 520, height: 96, right: 920, bottom: 696 };
    for (const ro of roInstances) ro.notifyTarget(rightEditorSidebar);

    // 断言同一帧/同步通知返回瞬间，流光覆盖层已立刻更新到新 left 坐标（0 帧滞留！）
    assert.equal(canvasEl.style.left, `${400 - pad}px`, '展开右侧栏触发 ResizeObserver 同帧内 WebGL 画布必须立即同步至新 left');
    assert.equal(inst.getDebugState().rect.left, 400);
    assert.equal(ctrl.getMetrics().layoutPulseActive, true, 'ResizeObserver 触发后应启动 360ms 按需脉冲 rAF 守护后续过渡帧');

    // 切换到 CSS Fallback 模式同样验证同帧同步
    ctrl.simulateContextLostForTest();
    shell._rect = { left: 260, top: 600, width: 520, height: 96, right: 780, bottom: 696 };
    for (const ro of roInstances) ro.notifyTarget(rightEditorSidebar);
    assert.equal(fallbackEl.style.left, '260px', 'CSS 降级流光在同帧内也必须立即同步至新 left');
    ctrl.simulateContextRestoredForTest();

    // 3. 模拟用户点击文件/关闭右侧栏并触发 CSS width 过渡动画（逐帧位移 + 宽度伸缩紧贴跟随）
    env.doc.dispatchEvent({ type: 'pointerdown', target: fileTreeItem });
    env.doc.dispatchEvent({ type: 'transitionstart', target: rightEditorSidebar, propertyName: 'width' });
    const keyframes = [
      { left: 220, width: 540 },
      { left: 160, width: 580 },
      { left: 100, width: 640 }
    ];
    for (const kf of keyframes) {
      shell._rect = { left: kf.left, top: 600, width: kf.width, height: 96, right: kf.left + kf.width, bottom: 696 };
      perfNow += 16;
      env.stepFrames(1, 16);
      assert.equal(canvasEl.style.left, `${kf.left - pad}px`, `过渡动画帧 left=${kf.left} 必须零滞留紧贴`);
      assert.equal(canvasEl.style.width, `${kf.width + pad * 2}px`, `过渡动画帧 width=${kf.width} 必须零滞留紧贴`);
    }

    // 4. 推进超过 400ms（满 360ms 脉冲窗口且静态帧重绘完毕），断言脉冲自动归零，无任何残留 rAF 泄漏
    for (let elapsed = 0; elapsed < 440; elapsed += 20) {
      perfNow += 20;
      env.stepFrames(1, 20);
    }
    assert.equal(ctrl.getMetrics().layoutPulseActive, false, '400ms 后短脉冲贴合器必须自动停止归零');
    assert.equal(env.getPendingRafCount(), 0, '400ms 后不得残留任何常驻或泄漏的 rAF');
  } finally {
    ctrl.dispose();
  }
  assert.equal(roInstances.every((ro) => ro.targets.size === 0), true, 'dispose 后所有 ResizeObserver 必须彻底解绑');
});
