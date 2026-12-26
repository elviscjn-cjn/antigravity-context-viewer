'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const glowMod = require('../src/renderer/composer-glow.js');

function createGlowMockEnv() {
  const styleByEl = new WeakMap();
  const rectByEl = new WeakMap();
  const winListeners = new Map();
  const docListeners = new Map();
  let doc = null;

  function mkEl(tag, opts = {}) {
    const attrs = new Map();
    const listeners = new Map();
    const el = {
      tagName: String(tag || 'div').toUpperCase(),
      nodeType: 1,
      children: [],
      parentElement: null,
      ownerDocument: null,
      hidden: false,
      isConnected: true,
      style: {
        setProperty(k, v) { this[k] = String(v); },
        removeProperty(k) { delete this[k]; }
      },
      get id() { return attrs.get('id') || ''; },
      set id(v) { attrs.set('id', String(v || '')); },
      get className() { return attrs.get('class') || ''; },
      set className(v) { attrs.set('class', String(v || '')); },
      classList: {
        add(...cs) { const s = new Set(el.className.split(/\s+/).filter(Boolean)); cs.forEach((c) => c && s.add(c)); el.className = [...s].join(' '); },
        remove(...cs) { const s = new Set(el.className.split(/\s+/).filter(Boolean)); cs.forEach((c) => s.delete(c)); el.className = [...s].join(' '); },
        contains(c) { return el.className.split(/\s+/).includes(c); }
      },
      setAttribute(k, v) { attrs.set(String(k), String(v)); },
      getAttribute(k) { return attrs.has(String(k)) ? attrs.get(String(k)) : null; },
      hasAttribute(k) { return attrs.has(String(k)); },
      removeAttribute(k) { attrs.delete(String(k)); },
      appendChild(ch) {
        if (!ch) return ch;
        if (ch.parentElement) ch.remove();
        ch.parentElement = el;
        ch.ownerDocument = doc;
        el.children.push(ch);
        return ch;
      },
      removeChild(ch) {
        const i = el.children.indexOf(ch);
        if (i >= 0) { el.children.splice(i, 1); ch.parentElement = null; }
        return ch;
      },
      remove() {
        if (el.parentElement) el.parentElement.removeChild(el);
      },
      contains(node) {
        return node === el || el.children.some((c) => c.contains(node));
      },
      getBoundingClientRect() {
        return rectByEl.get(el) || { left: 100, top: 600, right: 700, bottom: 720, width: 600, height: 120 };
      },
      matches(sel) {
        return String(sel || '').split(',').map((s) => s.trim()).filter(Boolean).some((part) => {
          if (part === '*') return true;
          let r = part;
          const attrRe = /\[([^\]=*^$]+)(?:([*^$]?=)"([^"]*)")?\]/g;
          let m;
          while ((m = attrRe.exec(part)) !== null) {
            const [, k, op, val] = m;
            const actual = el.getAttribute(k);
            if (actual === null) return false;
            if (op === '=' && actual !== val) return false;
            if (op === '^=' && !actual.startsWith(val)) return false;
            if (op === '*=' && !actual.includes(val)) return false;
            r = r.replace(m[0], '');
          }
          const idM = r.match(/#([\w.-]+)/);
          if (idM) {
            if (el.id !== idM[1].replace(/\\/g, '')) return false;
            r = r.replace(idM[0], '');
          }
          for (const cm of [...r.matchAll(/\.([\w-]+)/g)]) {
            if (!el.classList.contains(cm[1])) return false;
            r = r.replace(cm[0], '');
          }
          const tagPart = r.trim();
          if (tagPart && el.tagName.toLowerCase() !== tagPart.toLowerCase()) return false;
          return true;
        });
      },
      closest(sel) {
        let cur = el;
        while (cur) {
          if (cur.matches(sel)) return cur;
          cur = cur.parentElement;
        }
        return null;
      },
      querySelectorAll(sel) {
        const res = [];
        const walk = (n) => {
          for (const c of n.children) {
            if (c.matches(sel)) res.push(c);
            walk(c);
          }
        };
        walk(el);
        return res;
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
      getContext() {
        return null;
      }
    };
    if (opts.style) styleByEl.set(el, opts.style);
    if (opts.rect) rectByEl.set(el, opts.rect);
    return el;
  }

  const head = mkEl('head');
  const body = mkEl('body');
  const html = mkEl('html');
  html.appendChild(head);
  html.appendChild(body);

  doc = {
    head,
    body,
    documentElement: html,
    hidden: false,
    visibilityState: 'visible',
    activeElement: null,
    createElement: (tag) => { const n = mkEl(tag); n.ownerDocument = doc; return n; },
    getElementById: (id) => html.querySelector(`#${id}`),
    querySelector: (sel) => html.querySelector(sel),
    querySelectorAll: (sel) => html.querySelectorAll(sel),
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      docListeners.get(type)?.delete(fn);
    }
  };
  head.ownerDocument = doc;
  body.ownerDocument = doc;
  html.ownerDocument = doc;

  const win = {
    document: doc,
    innerWidth: 1280,
    innerHeight: 800,
    devicePixelRatio: 1,
    getComputedStyle(el) {
      return Object.assign({
        display: 'block',
        visibility: 'visible',
        opacity: '1',
        position: 'relative',
        overflowX: 'visible',
        overflowY: 'visible',
        borderTopLeftRadius: '0px',
        borderRadius: '0px',
        backgroundColor: 'rgba(0, 0, 0, 0)',
        borderTopWidth: '0px',
        boxShadow: 'none',
        backdropFilter: 'none',
        webkitBackdropFilter: 'none',
        transform: 'none',
        filter: 'none',
        perspective: 'none',
        contain: 'none',
        clipPath: 'none',
        willChange: 'auto',
        zIndex: 'auto'
      }, styleByEl.get(el) || {});
    },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      winListeners.get(type)?.delete(fn);
    },
    requestAnimationFrame() { return 1; },
    cancelAnimationFrame() {}
  };

  return { doc, win, mkEl, styleByEl, rectByEl };
}

test('1. 静态契约：composer-glow.js 与构建产物支持动态背景毛玻璃内卡优先识别及热重载单例防重入', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'composer-glow.js'), 'utf8');
  const bundle = fs.readFileSync(path.join(ROOT, 'lib', 'meter-renderer.js'), 'utf8');
  for (const [label, code] of [['src/renderer/composer-glow.js', src], ['lib/meter-renderer.js', bundle]]) {
    assert.match(code, /hasShadow\s*\|\|\s*hasBackdrop/, `${label} hasVisibleBoxSurface 必须判定 boxShadow 与 backdropFilter`);
    assert.match(code, /surface-composer-card/, `${label} resolveComposerVisualShell 必须优先识别 .surface-composer-card`);
    assert.match(code, /__agComposerGlowActiveCtrl/, `${label} start/dispose 必须维护全局活跃控制器单例防重入`);
  }
});

test('2. 动态背景透明输入卡识别：优先锁定内部 .surface-composer-card，不误包外层容器与顶部栏', () => {
  const { doc, win, mkEl, styleByEl, rectByEl } = createGlowMockEnv();

  const outerBox = mkEl('div');
  outerBox.id = 'antigravity.agentSidePanelInputBox';
  outerBox.className = 'surface-composer';
  styleByEl.set(outerBox, { borderTopLeftRadius: '16px', backgroundColor: 'rgba(0, 0, 0, 0)', borderTopWidth: '0px' });
  rectByEl.set(outerBox, { left: 100, top: 540, right: 700, bottom: 720, width: 600, height: 180 });

  const topWorkspaceBar = mkEl('div');
  topWorkspaceBar.className = 'workspace-header';
  outerBox.appendChild(topWorkspaceBar);

  // 动态背景下内卡背景透明、无边框，但具备圆角 + backdrop-filter 毛玻璃与阴影
  const innerCard = mkEl('div');
  innerCard.className = 'surface-composer-card';
  styleByEl.set(innerCard, {
    borderTopLeftRadius: '14px',
    backgroundColor: 'rgba(0, 0, 0, 0)',
    borderTopWidth: '0px',
    backdropFilter: 'blur(16px)',
    boxShadow: '0 8px 24px rgba(0, 0, 0, 0.25)'
  });
  rectByEl.set(innerCard, { left: 108, top: 580, right: 692, bottom: 712, width: 584, height: 132 });

  const editor = mkEl('div');
  editor.setAttribute('contenteditable', 'true');
  const sendBtn = mkEl('button');
  innerCard.appendChild(editor);
  innerCard.appendChild(sendBtn);
  outerBox.appendChild(innerCard);
  doc.body.appendChild(outerBox);

  const shells = glowMod.discoverComposerShells(doc, win);
  assert.equal(shells.length, 1, '应仅识别到一个流光挂载壳');
  assert.equal(shells[0], innerCard, '必须锁定内部 .surface-composer-card 而非外层 surface-composer / agentSidePanelInputBox');
});

test('3. 热重载单例防重入：新控制器 start 自动 dispose 旧实例并清理孤立 [data-ag-composer-glow] 节点', () => {
  const { doc, win, mkEl, styleByEl, rectByEl } = createGlowMockEnv();

  const card = mkEl('div');
  card.className = 'surface-composer surface-composer-card';
  styleByEl.set(card, { borderTopLeftRadius: '14px', backgroundColor: 'rgb(24, 24, 27)' });
  rectByEl.set(card, { left: 100, top: 600, right: 700, bottom: 720, width: 600, height: 120 });
  const editor = mkEl('div');
  editor.setAttribute('contenteditable', 'true');
  const sendBtn = mkEl('button');
  card.appendChild(editor);
  card.appendChild(sendBtn);
  doc.body.appendChild(card);

  // 预埋一个热重载遗留的孤立流光节点
  const orphan = mkEl('canvas');
  orphan.setAttribute('data-ag-composer-glow', 'webgl');
  doc.body.appendChild(orphan);

  const ctrl1 = glowMod.createComposerGlowController({
    document: doc,
    window: win,
    initialConfig: { enabled: true }
  });
  ctrl1.start();
  assert.equal(win.__agComposerGlowActiveCtrl, ctrl1, 'ctrl1 启动后应登记为活跃单例');
  assert.equal(orphan.parentElement, null, 'ctrl1 启动前应清理遗留孤立流光节点');
  assert.equal(ctrl1.getInstanceCount(), 1, 'ctrl1 应为输入卡创建 1 个实例');

  // 模拟热重载 / host-guard 并发启动第二个控制器
  const ctrl2 = glowMod.createComposerGlowController({
    document: doc,
    window: win,
    initialConfig: { enabled: true }
  });
  ctrl2.start();
  assert.equal(win.__agComposerGlowActiveCtrl, ctrl2, 'ctrl2 启动后应接管活跃单例');
  assert.equal(ctrl1.getInstanceCount(), 0, '旧控制器 ctrl1 必须被自动 dispose 释放实例');
  assert.equal(ctrl2.getInstanceCount(), 1, '新控制器 ctrl2 应持有唯一实例');
  assert.equal(doc.querySelectorAll('[data-ag-composer-glow="webgl"]').length, 1, '全局仅允许存在 1 个 WebGL 流光画布（无双画布叠绘）');
  assert.equal(doc.querySelectorAll('[data-ag-composer-glow="css-fallback"]').length, 1, '全局仅允许存在 1 个 CSS 回退节点');

  // 旧控制器重复 dispose 不得误清 ctrl2 的单例引用
  ctrl1.dispose();
  assert.equal(win.__agComposerGlowActiveCtrl, ctrl2, '旧控制器再次 dispose 不得清空新控制器引用');

  ctrl2.dispose();
  assert.equal(win.__agComposerGlowActiveCtrl, null, '当前活跃控制器 dispose 后应清空单例引用');
});
