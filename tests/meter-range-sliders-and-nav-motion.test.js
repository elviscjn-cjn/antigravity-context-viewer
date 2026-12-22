'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { performance } = require('node:perf_hooks');

const uiFeedbackMod = require('../src/renderer/ui-feedback.js');
const settingsUiMod = require('../src/renderer/context-settings-ui.js');

const ROOT_DIR = path.resolve(__dirname, '..');
const RENDERER_DIR = path.join(ROOT_DIR, 'src', 'renderer');

const FORBIDDEN_EMOJI_RE = /[\u{1F000}-\u{1FAFF}\uFE0F\u26A0\u2699\u270E\u2600\u263D\u2B50\u2714\u2716\u2728\u26A1\u23F3\u2705\u274C]/gu;

function createMockDom({ forbidRangeGeometryReads = false } = {}) {
  function mkEl(tag) {
    const attrs = new Map();
    const listeners = new Map();
    const capListeners = new Map();
    const styleMap = new Map();
    let _text = '';
    let _html = '';
    let _val = '';
    let _offsetLeft = 0;
    let _offsetTop = 0;
    let _offsetWidth = 0;
    let _offsetHeight = 0;

    const isRange = () => {
      const tp = (attrs.get('type') || '').toLowerCase();
      return String(tag || '').toUpperCase() === 'INPUT' && tp === 'range';
    };

    const el = {
      tagName: String(tag || 'div').toUpperCase(),
      nodeType: 1,
      children: [],
      parentElement: null,
      offsetParent: null,
      hidden: false,
      disabled: false,
      isConnected: true,
      dataset: {},
      ownerDocument: null,
      tabIndex: 0,
      get type() { return attrs.get('type') || ''; },
      set type(v) { attrs.set('type', String(v || '')); },
      get min() { return attrs.get('min') || ''; },
      set min(v) { attrs.set('min', String(v ?? '')); },
      get max() { return attrs.get('max') || ''; },
      set max(v) { attrs.set('max', String(v ?? '')); },
      get step() { return attrs.get('step') || ''; },
      set step(v) { attrs.set('step', String(v ?? '')); },
      get value() {
        return _val !== '' ? _val : (attrs.get('value') || '');
      },
      set value(v) {
        _val = String(v ?? '');
        attrs.set('value', _val);
      },
      get offsetLeft() {
        if (forbidRangeGeometryReads && isRange()) {
          throw new Error('Forbidden synchronous layout read: range.offsetLeft');
        }
        return _offsetLeft;
      },
      set offsetLeft(v) { _offsetLeft = Number(v) || 0; },
      get offsetTop() {
        if (forbidRangeGeometryReads && isRange()) {
          throw new Error('Forbidden synchronous layout read: range.offsetTop');
        }
        return _offsetTop;
      },
      set offsetTop(v) { _offsetTop = Number(v) || 0; },
      get offsetWidth() {
        if (forbidRangeGeometryReads && isRange()) {
          throw new Error('Forbidden synchronous layout read: range.offsetWidth');
        }
        return _offsetWidth;
      },
      set offsetWidth(v) { _offsetWidth = Number(v) || 0; },
      get offsetHeight() {
        if (forbidRangeGeometryReads && isRange()) {
          throw new Error('Forbidden synchronous layout read: range.offsetHeight');
        }
        return _offsetHeight;
      },
      set offsetHeight(v) { _offsetHeight = Number(v) || 0; },
      get clientWidth() {
        if (forbidRangeGeometryReads && isRange()) {
          throw new Error('Forbidden synchronous layout read: range.clientWidth');
        }
        return _offsetWidth || 200;
      },
      getBoundingClientRect() {
        if (forbidRangeGeometryReads && isRange()) {
          throw new Error('Forbidden synchronous layout read: range.getBoundingClientRect()');
        }
        return { left: _offsetLeft, top: _offsetTop, width: _offsetWidth || 200, height: _offsetHeight || 28, right: (_offsetLeft + (_offsetWidth || 200)), bottom: (_offsetTop + (_offsetHeight || 28)) };
      },
      style: new Proxy({}, {
        set(t, k, v) { t[k] = String(v); styleMap.set(k, String(v)); return true; },
        get(t, k) {
          if (k === 'setProperty') return (p, v) => { t[p] = String(v); styleMap.set(p, String(v)); };
          if (k === 'removeProperty') return (p) => { delete t[p]; styleMap.delete(p); };
          if (k === 'getPropertyValue') return (p) => styleMap.get(p) || t[p] || '';
          return t[k] || '';
        }
      }),
      get id() { return attrs.get('id') || ''; },
      set id(v) { attrs.set('id', String(v || '')); },
      get className() { return attrs.get('class') || ''; },
      set className(v) { attrs.set('class', String(v || '')); },
      get textContent() {
        if (el.children.length > 0) return el.children.map((c) => c.textContent).join('');
        return _text;
      },
      set textContent(v) { el.children = []; _text = String(v ?? ''); },
      get innerHTML() { return _html; },
      set innerHTML(v) { _html = String(v ?? ''); },
      get firstChild() { return el.children[0] || null; },
      get firstElementChild() { return el.children[0] || null; },
      get lastElementChild() { return el.children[el.children.length - 1] || null; },
      get nextElementSibling() {
        if (!el.parentElement) return null;
        const idx = el.parentElement.children.indexOf(el);
        return idx >= 0 ? (el.parentElement.children[idx + 1] || null) : null;
      },
      classList: {
        add(...cs) { const s = new Set(el.className.split(/\s+/).filter(Boolean)); cs.forEach((c) => c && s.add(c)); el.className = [...s].join(' '); },
        remove(...cs) { const s = new Set(el.className.split(/\s+/).filter(Boolean)); cs.forEach((c) => s.delete(c)); el.className = [...s].join(' '); },
        toggle(c, f) { const on = f === undefined ? !this.contains(c) : Boolean(f); if (on) this.add(c); else this.remove(c); return on; },
        contains(c) { return el.className.split(/\s+/).includes(c); }
      },
      setAttribute(k, v) {
        const key = String(k);
        const str = String(v);
        attrs.set(key, str);
        if (key === 'value') _val = str;
        if (key === 'hidden') el.hidden = true;
      },
      getAttribute(k) { return attrs.has(String(k)) ? attrs.get(String(k)) : null; },
      hasAttribute(k) { return k === 'hidden' ? el.hidden : attrs.has(String(k)); },
      removeAttribute(k) {
        attrs.delete(String(k));
        if (k === 'hidden') el.hidden = false;
      },
      appendChild(ch) {
        if (!ch) return ch;
        if (ch.parentElement) ch.remove();
        ch.parentElement = el;
        el.children.push(ch);
        return ch;
      },
      insertBefore(ch, ref) {
        if (!ch) return ch;
        if (ch.parentElement) ch.remove();
        ch.parentElement = el;
        const idx = ref ? el.children.indexOf(ref) : -1;
        if (idx >= 0) el.children.splice(idx, 0, ch);
        else el.children.push(ch);
        return ch;
      },
      removeChild(ch) {
        const idx = el.children.indexOf(ch);
        if (idx >= 0) { el.children.splice(idx, 1); ch.parentElement = null; }
        return ch;
      },
      remove() { if (el.parentElement) el.parentElement.removeChild(el); },
      contains(node) { return node === el || el.children.some((c) => c.contains(node)); },
      matches(sel) {
        return String(sel || '').split(',').map((s) => s.trim()).filter(Boolean).some((part) => {
          if (part === '*') return true;
          let r = part;
          const attrRe = /\[([^\]=*^]+)(?:(\^?=|\*=)"([^"]+)")?\]/g;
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
          r = r.trim();
          if (!r) return true;
          let tagPart = '';
          let idPart = '';
          const classes = [];
          const tokens = r.match(/([#.]?[^#.]+)/g) || [];
          for (const tk of tokens) {
            if (tk.startsWith('#')) idPart = tk.slice(1);
            else if (tk.startsWith('.')) classes.push(tk.slice(1));
            else tagPart = tk.toUpperCase();
          }
          if (tagPart && el.tagName !== tagPart) return false;
          if (idPart && el.id !== idPart) return false;
          for (const c of classes) {
            if (!el.classList.contains(c)) return false;
          }
          return true;
        });
      },
      closest(sel) {
        let cur = el;
        while (cur) {
          if (cur.matches && cur.matches(sel)) return cur;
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
      querySelector(sel) { return el.querySelectorAll(sel)[0] || null; },
      getElementById(id) { return el.querySelector(`#${id}`); },
      addEventListener(type, fn, opts) {
        const cap = opts === true || (opts && opts.capture === true);
        const map = cap ? capListeners : listeners;
        if (!map.has(type)) map.set(type, []);
        map.get(type).push(fn);
      },
      removeEventListener(type, fn, opts) {
        const cap = opts === true || (opts && opts.capture === true);
        const map = cap ? capListeners : listeners;
        const arr = map.get(type);
        if (!arr) return;
        const idx = arr.indexOf(fn);
        if (idx >= 0) arr.splice(idx, 1);
      },
      dispatchEvent(ev) {
        const e = ev || {};
        if (!e.target) e.target = el;
        const chain = [];
        let p = el;
        while (p) {
          chain.push(p);
          p = p.parentElement;
        }
        if (doc && !chain.includes(doc)) chain.push(doc);
        if (typeof e.composedPath !== 'function') {
          e.composedPath = () => chain.slice();
        }
        // capture phase
        for (let i = chain.length - 1; i >= 0; i--) {
          const node = chain[i];
          const capList = node === doc ? (doc._capListeners.get(e.type) || []) : (node._capListeners?.get(e.type) || []);
          for (const fn of [...capList]) fn(e);
        }
        // target + bubble phase
        const maxIdx = e.bubbles === false ? 1 : chain.length;
        for (let i = 0; i < maxIdx; i++) {
          const node = chain[i];
          const bubList = node === doc ? (doc._listeners.get(e.type) || []) : (node._listeners?.get(e.type) || []);
          for (const fn of [...bubList]) fn(e);
        }
        return true;
      },
      click() {
        el.dispatchEvent({ type: 'click', target: el, bubbles: true });
      },
      focus() { doc.activeElement = el; }
    };
    el._listeners = listeners;
    el._capListeners = capListeners;
    return el;
  }

  const doc = {
    nodeType: 9,
    hidden: false,
    visibilityState: 'visible',
    activeElement: null,
    _listeners: new Map(),
    _capListeners: new Map(),
    documentElement: null,
    head: null,
    body: null,
    createElement(tag) {
      const n = mkEl(tag);
      n.ownerDocument = doc;
      return n;
    },
    getElementById(id) {
      return doc.body.querySelector(`#${id}`) || doc.head.querySelector(`#${id}`);
    },
    querySelector(sel) {
      return doc.body.querySelector(sel) || doc.head.querySelector(sel);
    },
    querySelectorAll(sel) {
      return [...doc.head.querySelectorAll(sel), ...doc.body.querySelectorAll(sel)];
    },
    addEventListener(type, fn, opts) {
      const cap = opts === true || (opts && opts.capture === true);
      const map = cap ? doc._capListeners : doc._listeners;
      if (!map.has(type)) map.set(type, []);
      map.get(type).push(fn);
    },
    removeEventListener(type, fn, opts) {
      const cap = opts === true || (opts && opts.capture === true);
      const map = cap ? doc._capListeners : doc._listeners;
      const arr = map.get(type);
      if (!arr) return;
      const idx = arr.indexOf(fn);
      if (idx >= 0) arr.splice(idx, 1);
    }
  };
  doc.documentElement = mkEl('html');
  doc.documentElement.ownerDocument = doc;
  doc.head = mkEl('head');
  doc.head.ownerDocument = doc;
  doc.body = mkEl('body');
  doc.body.ownerDocument = doc;
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  return { doc, mkEl };
}

test('1. enhanceRangeSliders(root): 纯数学计算 --ag-range-pct、动态拖拽实时同步且严格零 offsetWidth/getBoundingClientRect 强制回流', () => {
  assert.equal(typeof uiFeedbackMod.enhanceRangeSliders, 'function', 'ui-feedback.js 必须导出 enhanceRangeSliders');
  assert.equal(typeof uiFeedbackMod.computeRangeSliderPercent, 'function', 'ui-feedback.js 必须导出 computeRangeSliderPercent');

  const { doc } = createMockDom({ forbidRangeGeometryReads: true });
  const root = doc.createElement('div');
  doc.body.appendChild(root);

  // 滑块 1：输入框流光流速 [0.25, 4.0], value = 1.0 -> (1.0 - 0.25) / 3.75 = 20%
  const slSpeed = doc.createElement('input');
  slSpeed.setAttribute('type', 'range');
  slSpeed.setAttribute('min', '0.25');
  slSpeed.setAttribute('max', '4.0');
  slSpeed.setAttribute('step', '0.05');
  slSpeed.setAttribute('value', '1.0');
  root.appendChild(slSpeed);

  // 滑块 2：打字光束长度 [100, 420], value = 260 -> (260 - 100) / 320 = 50%
  const slBeam = doc.createElement('input');
  slBeam.setAttribute('type', 'range');
  slBeam.setAttribute('min', '100');
  slBeam.setAttribute('max', '420');
  slBeam.setAttribute('value', '260');
  root.appendChild(slBeam);

  // 滑块 3：边界退化与越界夹紧测试
  const slClamp = doc.createElement('input');
  slClamp.setAttribute('type', 'range');
  slClamp.setAttribute('min', '10');
  slClamp.setAttribute('max', '30');
  slClamp.setAttribute('value', '45');
  root.appendChild(slClamp);

  const handle = uiFeedbackMod.enhanceRangeSliders(root);
  assert.equal(handle.count, 3, '应发现并增强全部 3 个 range 滑块');
  assert.equal(slSpeed.getAttribute('data-ag-range-enhanced'), 'true');
  assert.equal(slSpeed.style.getPropertyValue('--ag-range-pct'), '20%');
  assert.equal(slBeam.style.getPropertyValue('--ag-range-pct'), '50%');
  assert.equal(slClamp.style.getPropertyValue('--ag-range-pct'), '100%');

  // 连续拖动 input 事件更新（forbidRangeGeometryReads=true 下任何 offsetWidth/getBoundingClientRect 读取会立即抛错）
  slSpeed.value = '2.125'; // (2.125 - 0.25) / 3.75 = 50%
  slSpeed.dispatchEvent({ type: 'input', bubbles: true });
  assert.equal(slSpeed.style.getPropertyValue('--ag-range-pct'), '50%');

  slBeam.value = '180'; // (180 - 100) / 320 = 25%
  slBeam.dispatchEvent({ type: 'change', bubbles: true });
  assert.equal(slBeam.style.getPropertyValue('--ag-range-pct'), '25%');

  // 动态插入新滑块（如耗时竞速卡/会话导出弹窗动态创建）通过根委托自动接管
  const slDynamic = doc.createElement('input');
  slDynamic.setAttribute('type', 'range');
  slDynamic.setAttribute('min', '9');
  slDynamic.setAttribute('max', '14');
  slDynamic.setAttribute('value', '11.5');
  root.appendChild(slDynamic);
  slDynamic.dispatchEvent({ type: 'input', bubbles: true });
  assert.equal(slDynamic.getAttribute('data-ag-range-enhanced'), 'true');
  assert.equal(slDynamic.style.getPropertyValue('--ag-range-pct'), '50%');

  // 退化区间 min === max 安全返回 0
  const slDegenerate = doc.createElement('input');
  slDegenerate.setAttribute('type', 'range');
  slDegenerate.setAttribute('min', '5');
  slDegenerate.setAttribute('max', '5');
  slDegenerate.setAttribute('value', '5');
  assert.equal(uiFeedbackMod.computeRangeSliderPercent(slDegenerate), 0);
});

test('2. 全局连续滑块 GPU 悬停/按下样式规范审计：scale(1.18) 弹性放大、主题色微光环、scale(1.08) 按压跟手与 reduced-motion', () => {
  const filesToVerify = [
    { name: 'src/renderer/styles.css', src: fs.readFileSync(path.join(RENDERER_DIR, 'styles.css'), 'utf8') },
    { name: 'src/renderer/ui-feedback.js', src: uiFeedbackMod.AG_UI_FEEDBACK_CSS },
    { name: 'src/renderer/context-settings-ui.js', src: settingsUiMod.buildNativeSettingsPageCss() },
    { name: 'src/renderer/dynamic-bg.js', src: fs.readFileSync(path.join(RENDERER_DIR, 'dynamic-bg.js'), 'utf8') },
    { name: 'src/renderer/typing-prediction-fx.js', src: fs.readFileSync(path.join(RENDERER_DIR, 'typing-prediction-fx.js'), 'utf8') },
    { name: 'src/renderer/model-speed-compare.js', src: fs.readFileSync(path.join(RENDERER_DIR, 'model-speed-compare.js'), 'utf8') }
  ];

  for (const item of filesToVerify) {
    assert.match(
      item.src,
      /--ag-range-pct/,
      `${item.name} 必须接入 --ag-range-pct 渐变填充轨道`
    );
    assert.match(
      item.src,
      /transition:\s*transform\s+150ms\s+cubic-bezier\(0\.22,\s*1,\s*0\.36,\s*1\),\s*box-shadow\s+150ms\s+ease/,
      `${item.name} 滑块圆钮必须具备 150ms cubic-bezier(0.22, 1, 0.36, 1) 纯 GPU transform + box-shadow 过渡`
    );
    assert.match(
      item.src,
      /:hover::-webkit-slider-thumb[\s\S]*?:focus-visible::-webkit-slider-thumb[\s\S]*?transform:\s*scale\(1\.18\)/,
      `${item.name} 指针移入轨道/拇指 (:hover / :focus-visible) 时必须弹性放大至 scale(1.18)`
    );
    assert.match(
      item.src,
      /:active::-webkit-slider-thumb[\s\S]*?transform:\s*scale\(1\.08\)/,
      `${item.name} 拖拽激活 (:active) 时必须紧致锁定至 scale(1.08)`
    );
    assert.match(
      item.src,
      /prefers-reduced-motion:\s*reduce/,
      `${item.name} 必须遵守 prefers-reduced-motion: reduce`
    );
  }
});

test('3. 四视图切换栏 (.om-st-tablist) 与设置顶/侧导航磁吸悬停追随 + 130ms 保活无感切页验证', async () => {
  assert.ok(
    uiFeedbackMod.AG_MAGNETIC_SEG_CONTAINER_SELECTOR.includes('.om-st-tablist'),
    '主对话顶部四视图胶囊栏 .om-st-tablist 必须纳入 AG_MAGNETIC_SEG_CONTAINER_SELECTOR'
  );
  assert.ok(
    uiFeedbackMod.AG_MAGNETIC_SEG_CONTAINER_SELECTOR.includes('.ag-ns-flat-tabs'),
    '主设置页顶栏 5 分区切换条 .ag-ns-flat-tabs 必须纳入 AG_MAGNETIC_SEG_CONTAINER_SELECTOR'
  );
  assert.ok(
    uiFeedbackMod.AG_MAGNETIC_SEG_CONTAINER_SELECTOR.includes('[data-ag-hs-nav-group-section="true"]'),
    '宿主设置左侧栏插件导航组必须纳入 AG_MAGNETIC_SEG_CONTAINER_SELECTOR'
  );

  const { doc } = createMockDom();

  // (A) 主对话顶部四视图胶囊栏 (.om-st-tablist)：悬停追随 + 激活胶囊滑行
  const tablist = doc.createElement('div');
  tablist.className = 'om-st-tablist';
  tablist.setAttribute('role', 'tablist');
  const fourViewKeys = ['chat', 'context', 'stream', 'studio', 'trace', 'collab'];
  const fourViewBtns = fourViewKeys.map((k, idx) => {
    const b = doc.createElement('button');
    b.className = 'om-st-tab';
    b.setAttribute('role', 'tab');
    b.setAttribute('data-om-tab', k);
    b.setAttribute('aria-selected', idx === 0 ? 'true' : 'false');
    b.offsetLeft = 4 + idx * 82;
    b.offsetTop = 3;
    b.offsetWidth = 76;
    b.offsetHeight = 25;
    tablist.appendChild(b);
    return b;
  });
  doc.body.appendChild(tablist);

  const omGlider = uiFeedbackMod.attachMagneticSegmentedGlider(tablist, '.om-st-tab');
  assert.ok(omGlider && omGlider.hoverPill && omGlider.activePill, '.om-st-tablist 必须挂载双层 GPU 滑块胶囊');
  assert.equal(tablist.getAttribute('data-glider-ready'), 'true');
  assert.equal(omGlider.activePill.style.transform, 'translate3d(4px, 3px, 0)');

  fourViewBtns[2].dispatchEvent({ type: 'pointerover', bubbles: true });
  assert.equal(omGlider.hoverPill.getAttribute('data-hover-active'), 'true');
  assert.equal(omGlider.hoverPill.style.transform, 'translate3d(168px, 3px, 0)');
  assert.equal(omGlider.hoverPill.style.opacity, '1');

  fourViewBtns[4].dispatchEvent({ type: 'mouseover', bubbles: true });
  assert.equal(omGlider.hoverPill.style.transform, 'translate3d(332px, 3px, 0)');

  tablist.dispatchEvent({ type: 'pointerleave', bubbles: false });
  assert.equal(omGlider.hoverPill.getAttribute('data-hover-active'), 'false');
  assert.equal(omGlider.hoverPill.style.opacity, '0');

  fourViewBtns[0].setAttribute('aria-selected', 'false');
  fourViewBtns[4].setAttribute('aria-selected', 'true');
  fourViewBtns[4].click();
  await Promise.resolve();
  assert.equal(omGlider.activePill.getAttribute('data-active-index'), '4');
  assert.equal(omGlider.activePill.style.transform, 'translate3d(332px, 3px, 0)');

  // (B) 宿主设置左侧栏插件导航组 ([data-ag-hs-nav-group-section="true"])：嵌套 wrapper 纵向 2D 悬停追随 + prependPill 不破坏末尾节点契约
  const hsSection = doc.createElement('div');
  hsSection.setAttribute('data-ag-hs-nav-group-section', 'true');
  const hsHdr = doc.createElement('div');
  hsHdr.id = 'ag-cm-host-settings-group-header';
  hsSection.appendChild(hsHdr);
  const hsNavIds = ['ag-cm-host-settings-nav', 'ag-cm-host-settings-accounts-nav', 'ag-cm-host-settings-models-nav', 'ag-cm-host-settings-usage-billing-nav'];
  const hsWrappers = [];
  const hsBtns = hsNavIds.map((id, idx) => {
    const wrap = doc.createElement('div');
    wrap.setAttribute('data-ag-hs-nav-wrapper', 'true');
    wrap.offsetLeft = 8;
    wrap.offsetTop = 28 + idx * 34;
    const btn = doc.createElement('button');
    btn.id = id;
    btn.className = 'host-nav-btn ag-cm-host-nav-item';
    btn.setAttribute('role', 'tab');
    btn.setAttribute('data-active', idx === 0 ? 'true' : 'false');
    btn.offsetLeft = 0;
    btn.offsetTop = 0;
    btn.offsetWidth = 188;
    btn.offsetHeight = 30;
    btn.offsetParent = wrap;
    wrap.appendChild(btn);
    hsSection.appendChild(wrap);
    hsWrappers.push(wrap);
    return btn;
  });
  doc.body.appendChild(hsSection);

  const hsGlider = uiFeedbackMod.attachMagneticSegmentedGlider(hsSection, '.ag-cm-host-nav-item', {
    activePill: false,
    prependPill: true
  });
  assert.ok(hsGlider && hsGlider.hoverPill);
  assert.equal(hsGlider.activePill, null, '左侧栏导航保留原生选中背景，仅挂载 GPU 悬停追随底块');
  assert.equal(hsSection.lastElementChild, hsWrappers[hsWrappers.length - 1], 'prependPill 必须保证末尾导航节点不变以维持 O(1) 挂载校验');

  hsBtns[2].dispatchEvent({ type: 'pointerover', bubbles: true });
  assert.equal(hsGlider.hoverPill.getAttribute('data-hover-active'), 'true');
  assert.equal(hsGlider.hoverPill.style.transform, 'translate3d(8px, 96px, 0)', '纵向侧栏导航应累加嵌套 wrapper 偏移量实现精准 2D translate3d 追随');

  // (C) 主设置页 5 大子分区切换 (setContextSettingsView)：方向感知 data-slide-dir 与 DOM 容器 100% 保活秒切
  const settingsRoot = doc.createElement('div');
  const nsContainer = doc.createElement('section');
  nsContainer.id = 'ag-ns-root';
  nsContainer.className = 'ag-ns-page';
  const flatTabsNav = doc.createElement('nav');
  flatTabsNav.id = 'ag-ns-flat-tabs';
  flatTabsNav.className = 'ag-ns-flat-tabs';
  const flatTabOrder = ['panel', 'sidebar', 'visual', 'kernel', 'about'];
  const groupRefs = {};
  flatTabOrder.forEach((tid, idx) => {
    const tb = doc.createElement('button');
    tb.id = `ag-ns-flat-tab-${tid}`;
    tb.className = idx === 0 ? 'ag-ns-flat-tab is-active' : 'ag-ns-flat-tab';
    tb.setAttribute('role', 'tab');
    tb.setAttribute('aria-selected', idx === 0 ? 'true' : 'false');
    tb.setAttribute('data-ag-ns-flat-trigger', tid);
    tb.offsetLeft = 4 + idx * 110;
    tb.offsetTop = 4;
    tb.offsetWidth = 106;
    tb.offsetHeight = 32;
    flatTabsNav.appendChild(tb);

    const grp = doc.createElement('div');
    grp.id = `ag-ns-sec-test-${tid}`;
    grp.className = 'ag-ns-group';
    grp.setAttribute('data-ag-ns-flat-tab', tid);
    grp.hidden = idx !== 0;
    const sentinel = doc.createElement('div');
    sentinel.setAttribute('data-keepalive-sentinel', tid);
    grp.appendChild(sentinel);
    nsContainer.appendChild(grp);
    groupRefs[tid] = { grp, sentinel };
  });
  nsContainer.insertBefore(flatTabsNav, nsContainer.firstChild);
  settingsRoot.appendChild(nsContainer);
  doc.body.appendChild(settingsRoot);

  settingsUiMod.initContextSettingsUI(settingsRoot, {});
  const flatHoverPill = flatTabsNav.querySelector('.ag-seg-hover-pill');
  assert.ok(flatHoverPill, '#ag-ns-flat-tabs 初始化后必须挂载 .ag-seg-hover-pill 悬停追随底块');

  for (let i = 1; i < flatTabOrder.length; i++) {
    const tid = flatTabOrder[i];
    const t0 = performance.now();
    settingsUiMod.setContextSettingsView(settingsRoot, { view: 'flat', subpage: tid });
    const dt = performance.now() - t0;
    assert.ok(dt < 10, `设置子分区切至 ${tid} 必须保活秒切 (<10ms)，实测 ${dt.toFixed(3)}ms`);
    assert.equal(groupRefs[tid].grp.hidden, false);
    assert.equal(groupRefs[tid].grp.getAttribute('data-slide-dir'), 'right', `向右切至 ${tid} 必须标记 data-slide-dir="right"`);
    assert.equal(groupRefs[tid].grp.firstChild, groupRefs[tid].sentinel, `${tid} 分区内部 DOM 必须 100% 保活不销毁`);
  }
  for (let i = flatTabOrder.length - 2; i >= 0; i--) {
    const tid = flatTabOrder[i];
    settingsUiMod.setContextSettingsView(settingsRoot, { view: 'flat', subpage: tid });
    assert.equal(groupRefs[tid].grp.hidden, false);
    assert.equal(groupRefs[tid].grp.getAttribute('data-slide-dir'), 'left', `向左切回 ${tid} 必须标记 data-slide-dir="left"`);
    assert.equal(groupRefs[tid].grp.firstChild, groupRefs[tid].sentinel, `${tid} 反向切回内部 DOM 必须 100% 保活`);
  }
});

test('4. 130ms 纯 opacity+translate3d 微过渡、零冗余 backdrop-filter: blur 与零 Windows 彩色立体 Emoji 门禁审计', () => {
  const mainSrc = fs.readFileSync(path.join(RENDERER_DIR, 'main.js'), 'utf8');
  const settingsSrc = fs.readFileSync(path.join(RENDERER_DIR, 'context-settings-ui.js'), 'utf8');
  const hostSettingsSrc = fs.readFileSync(path.join(RENDERER_DIR, 'host-settings.js'), 'utf8');
  const uiFeedbackSrc = fs.readFileSync(path.join(RENDERER_DIR, 'ui-feedback.js'), 'utf8');
  const tfxSrc = fs.readFileSync(path.join(RENDERER_DIR, 'typing-prediction-fx.js'), 'utf8');

  // 4.1 130ms 纯 opacity (0.72 -> 1 零黑屏) + translate3d 微位移过渡审计
  assert.match(
    mainSrc,
    /\[data-om-session-view\]:not\(\[hidden\]\)\[data-slide-dir="right"\]\s*\{\s*animation:\s*agOmViewSlideRight\s+130ms\s+cubic-bezier\(0\.22,\s*1,\s*0\.36,\s*1\)/,
    '主对话四视图容器必须具备 130ms GPU 微位移进入过渡'
  );
  assert.match(
    mainSrc,
    /@keyframes\s+agOmViewSlideRight\s*\{\s*from\s*\{\s*opacity:\s*0\.72;\s*transform:\s*translate3d\(8px,\s*0,\s*0\);/,
    '四视图过渡起始透明度应为 0.72 防止切页黑屏闪烁，并仅使用纯 translate3d'
  );
  assert.match(
    settingsSrc,
    /\.ag-ns-group\[data-ag-ns-flat-tab\]:not\(\[hidden\]\)\[data-slide-dir="right"\]\s*\{\s*animation:\s*agNsSlideInRight\s+130ms\s+cubic-bezier\(0\.22,\s*1,\s*0\.36,\s*1\)/,
    '主设置页子分区切换必须具备 130ms GPU 微位移过渡'
  );
  assert.match(
    hostSettingsSrc,
    /animation:\s*ag-hs-page-enter\s+130ms\s+cubic-bezier\(0\.22,\s*1,\s*0\.36,\s*1\)/,
    '宿主设置一级页切换必须具备 130ms GPU 微位移过渡'
  );

  // 4.2 零残留高开销 backdrop-filter: blur 审计
  const omTablistBlock = mainSrc.match(/\.om-st-tablist\s*\{[^}]*\}/);
  assert.ok(omTablistBlock, 'main.js 必须包含 .om-st-tablist 样式定义');
  assert.doesNotMatch(omTablistBlock[0], /backdrop-filter\s*:\s*blur\(/i, '.om-st-tablist 四视图切换栏严禁残留 backdrop-filter: blur');
  assert.doesNotMatch(uiFeedbackSrc, /backdrop-filter\s*:\s*blur\(/i, 'ui-feedback.js 严禁包含 backdrop-filter: blur');
  assert.doesNotMatch(settingsSrc, /backdrop-filter\s*:\s*blur\(/i, 'context-settings-ui.js 严禁包含 backdrop-filter: blur');
  assert.doesNotMatch(hostSettingsSrc, /backdrop-filter\s*:\s*blur\(/i, 'host-settings.js 严禁包含 backdrop-filter: blur');
  assert.doesNotMatch(tfxSrc, /backdrop-filter\s*:\s*blur\(/i, 'typing-prediction-fx.js 严禁包含 backdrop-filter: blur');

  // 4.3 零 Windows 彩色立体 Emoji 与 \uFE0F 变体选择符审计
  const auditedFiles = [
    'src/renderer/styles.css',
    'src/renderer/ui-feedback.js',
    'src/renderer/main.js',
    'src/renderer/context-settings-ui.js',
    'src/renderer/host-settings.js',
    'src/renderer/dynamic-bg.js',
    'src/renderer/typing-prediction-fx.js',
    'src/renderer/model-speed-compare.js',
    'src/renderer/session-export.js',
    'tests/meter-range-sliders-and-nav-motion.test.js'
  ];
  for (const rel of auditedFiles) {
    const text = fs.readFileSync(path.join(ROOT_DIR, rel), 'utf8');
    const hit = text.match(FORBIDDEN_EMOJI_RE);
    assert.equal(hit, null, `${rel} 严禁包含任何 Windows 彩色立体 Emoji 或变体选择符，发现: ${hit ? hit.join(' ') : ''}`);
  }
});
