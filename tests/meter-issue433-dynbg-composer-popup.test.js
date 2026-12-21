'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const dynamicBgMod = require('../src/renderer/dynamic-bg.js');

function createMockElement(tagName, ownerDoc) {
  const attrs = new Map();
  const children = [];
  const classSet = new Set();
  const styleProps = new Map();

  const styleProxy = new Proxy({}, {
    get(_, prop) {
      if (prop === 'setProperty') return (k, v) => styleProps.set(String(k), String(v));
      if (prop === 'removeProperty') return (k) => styleProps.delete(String(k));
      if (prop === 'getPropertyValue') return (k) => styleProps.get(String(k)) || '';
      return styleProps.get(String(prop)) || '';
    },
    set(_, prop, val) {
      styleProps.set(String(prop), String(val));
      return true;
    }
  });

  const el = {
    nodeType: 1,
    tagName: String(tagName || 'DIV').toUpperCase(),
    parentElement: null,
    children,
    style: styleProxy,
    __rect: { left: 260, top: 680, width: 760, height: 96, right: 1020, bottom: 776 },
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === ownerDoc.documentElement || cur === ownerDoc.body || cur === ownerDoc.head) return true;
        cur = cur.parentElement;
      }
      return false;
    },
    get id() { return attrs.get('id') || ''; },
    set id(v) { attrs.set('id', String(v)); },
    get className() { return Array.from(classSet).join(' '); },
    set className(v) {
      classSet.clear();
      String(v || '').split(/\s+/).filter(Boolean).forEach((c) => classSet.add(c));
    },
    classList: {
      add: (...cs) => cs.forEach((c) => classSet.add(c)),
      remove: (...cs) => cs.forEach((c) => classSet.delete(c)),
      toggle: (c, force) => {
        const next = force === undefined ? !classSet.has(c) : Boolean(force);
        if (next) classSet.add(c);
        else classSet.delete(c);
        return next;
      },
      contains: (c) => classSet.has(c)
    },
    setAttribute(k, v) { attrs.set(String(k), String(v)); },
    getAttribute(k) { return attrs.has(String(k)) ? attrs.get(String(k)) : null; },
    hasAttribute(k) { return attrs.has(String(k)); },
    removeAttribute(k) { attrs.delete(String(k)); },
    appendChild(child) {
      if (child.parentElement) child.remove();
      child.parentElement = this;
      children.push(child);
      return child;
    },
    remove() {
      if (!this.parentElement) return;
      const idx = this.parentElement.children.indexOf(this);
      if (idx >= 0) this.parentElement.children.splice(idx, 1);
      this.parentElement = null;
    },
    addEventListener() { },
    removeEventListener() { },
    getBoundingClientRect() { return { ...this.__rect }; },
    matches(sel) {
      const parts = String(sel || '').split(',').map((s) => s.trim()).filter(Boolean);
      return parts.some((p) => {
        if (p.startsWith('#')) return this.id === p.slice(1).replace(/\\./g, '.');
        if (p.startsWith('.')) return classSet.has(p.slice(1));
        const attrEq = /^\[([^=\]]+)="([^"]*)"\]$/.exec(p);
        if (attrEq) return this.getAttribute(attrEq[1]) === attrEq[2];
        const attrOnly = /^\[([^=\]]+)\]$/.exec(p);
        if (attrOnly) return this.hasAttribute(attrOnly[1]);
        return this.tagName === p.toUpperCase();
      });
    },
    closest(sel) {
      let cur = this;
      while (cur) {
        if (cur.matches && cur.matches(sel)) return cur;
        cur = cur.parentElement;
      }
      return null;
    },
    querySelectorAll(sel) {
      if (String(sel).startsWith(':scope >')) return [];
      const out = [];
      const walk = (node) => {
        for (const ch of node.children || []) {
          if (ch.matches && ch.matches(sel)) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    },
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
    getContext() {
      return {
        fillStyle: '',
        fillRect: () => { },
        createRadialGradient: () => ({ addColorStop: () => { } }),
        createLinearGradient: () => ({ addColorStop: () => { } })
      };
    }
  };
  return el;
}

test('Issue #433: 开启「动态光学背景」在深色与浅色主题下均不得对输入框施加 overflow:hidden 裁切向上溢出的 @ / / 补全弹窗', () => {
  const doc = {
    hidden: false,
    documentElement: null,
    head: null,
    body: null,
    createElement(tag) { return createMockElement(tag, doc); },
    addEventListener() { },
    removeEventListener() { },
    querySelectorAll(sel) {
      return doc.head.querySelectorAll(sel).concat(doc.body.querySelectorAll(sel));
    },
    querySelector(sel) { return doc.querySelectorAll(sel)[0] || null; },
    getElementById(id) { return doc.querySelector(`#${id}`); }
  };
  doc.documentElement = createMockElement('html', doc);
  doc.head = createMockElement('head', doc);
  doc.body = createMockElement('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  const stage = doc.createElement('div');
  stage.setAttribute('data-testid', 'conversation-view');
  stage.__rect = { left: 240, top: 44, width: 1040, height: 756, right: 1280, bottom: 800 };

  // 还原 Antigravity 2.42 真实输入框与 @ / / 补全弹窗层级：
  // .surface-composer > .surface-composer-card > (form[editor] + div[role="listbox"][data-mention-menu].absolute.bottom-full.mb-2)
  const composerOuter = doc.createElement('div');
  composerOuter.className = 'surface-composer';
  composerOuter.__rect = { left: 340, top: 680, width: 720, height: 96, right: 1060, bottom: 776 };

  const composerCard = doc.createElement('div');
  composerCard.className = 'surface-composer-card';
  composerCard.__rect = { left: 344, top: 684, width: 712, height: 88, right: 1056, bottom: 772 };

  const formEl = doc.createElement('form');
  const lexicalEditor = doc.createElement('div');
  lexicalEditor.setAttribute('contenteditable', 'true');
  lexicalEditor.setAttribute('data-lexical-editor', 'true');
  lexicalEditor.textContent = '@';
  formEl.appendChild(lexicalEditor);

  const mentionMenu = doc.createElement('div');
  mentionMenu.setAttribute('role', 'listbox');
  mentionMenu.setAttribute('data-mention-menu', '');
  mentionMenu.className = 'absolute left-0 w-full bottom-full mb-2 bg-card rounded-2xl border z-[6000]';
  mentionMenu.__rect = { left: 344, top: 436, width: 712, height: 240, right: 1056, bottom: 676 };

  const statusBar = doc.createElement('div');
  statusBar.id = 'composer-status-bar';

  composerCard.appendChild(formEl);
  composerCard.appendChild(mentionMenu);
  composerOuter.appendChild(composerCard);
  composerOuter.appendChild(statusBar);
  stage.appendChild(composerOuter);
  doc.body.appendChild(stage);

  const win = {
    innerWidth: 1280,
    innerHeight: 800,
    devicePixelRatio: 1,
    performance: { now: () => 1000 },
    addEventListener() { },
    removeEventListener() { },
    requestAnimationFrame: () => 1,
    cancelAnimationFrame() { },
    matchMedia: () => ({ matches: false, addEventListener() { }, removeEventListener() { } }),
    getComputedStyle: (el) => ({
      display: 'block',
      visibility: 'visible',
      opacity: '1',
      borderRadius: el === composerCard ? '16px' : (el === composerOuter ? '20px' : '0px'),
      borderTopLeftRadius: el === composerCard ? '16px' : (el === composerOuter ? '20px' : '0px'),
      backgroundColor: el === mentionMenu ? 'rgb(255, 255, 255)' : 'rgba(0, 0, 0, 0)',
      backgroundImage: 'none'
    })
  };

  for (const isLight of [false, true]) {
    const ctrl = dynamicBgMod.createDynamicBgController({
      document: doc,
      window: win,
      initialConfig: {
        dynamicBgEnabled: true,
        dynamicBgScope: 'canvas',
        dynamicBgThinkingMode: 'every'
      },
      getIsLightTheme: () => isLight,
      getMainStageEl: () => stage
    });
    ctrl.start();
    ctrl.setStateForTest('typing');

    const styleEl = doc.getElementById(dynamicBgMod.DYNAMIC_BG_STYLE_TAG_ID);
    assert.ok(styleEl, '动态光学背景运行时样式表应成功挂载');
    const css = String(styleEl.textContent || '');

    // 1. 核心根因校验：任何针对 composer / .surface-composer / .surface-composer-card 的规则均不得再设置 overflow: hidden
    const composerCssBlocks = css.match(/[^{}]*(?:data-ag-dynbg-chrome="composer"|surface-composer)[^{}]*\{[^}]*\}/g) || [];
    assert.ok(composerCssBlocks.length >= 2, '应包含深浅模式输入框样式规则块');
    for (const block of composerCssBlocks) {
      assert.doesNotMatch(
        block,
        /overflow\s*:\s*(?:hidden|clip|auto|scroll)/i,
        `输入框样式块不得设置会裁切 bottom-full 补全弹窗的 overflow: ${block}`
      );
    }
    assert.match(
      css,
      /html\.ag-dynbg-active\s+\[data-ag-dynbg-chrome="composer"\][\s\S]*?overflow:\s*visible\s*!important/,
      '深浅通用 composer 规则必须显式保持 overflow: visible !important'
    );
    assert.match(
      css,
      /html\.ag-dynbg-active\.ag-dynbg-light[\s\S]*?\.surface-composer-card[\s\S]*?overflow:\s*visible\s*!important/,
      '浅色模式毛玻璃输入框卡片必须显式保持 overflow: visible !important，同时保留 rgba(255, 255, 255, 0.84) 轻透毛玻璃'
    );

    // 2. DOM 标记校验：[data-mention-menu] 补全菜单绝不得被打上透明化或毛玻璃属性
    assert.equal(composerOuter.getAttribute('data-ag-dynbg-chrome'), 'composer-outer');
    assert.equal(composerCard.getAttribute('data-ag-dynbg-chrome'), 'composer');
    assert.equal(formEl.getAttribute('data-ag-dynbg-inner-clear'), 'true');
    assert.equal(mentionMenu.hasAttribute('data-ag-dynbg-inner-clear'), false, '@ / / 补全菜单不得被打上 inner-clear 透明标记');
    assert.equal(mentionMenu.hasAttribute('data-ag-dynbg-surface'), false, '@ / / 补全菜单不得被打上 surface 透明标记');
    assert.equal(mentionMenu.hasAttribute('data-ag-dynbg-glass'), false, '@ / / 补全菜单不得被打上 glass 标记');

    ctrl.dispose();
  }
});
