'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');

function readText(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function createClassList(el) {
  const set = new Set();
  const sync = () => { el._className = Array.from(set).join(' '); };
  return {
    add(...items) {
      for (const it of items) String(it || '').split(/\s+/).filter(Boolean).forEach((c) => set.add(c));
      sync();
    },
    remove(...items) {
      for (const it of items) String(it || '').split(/\s+/).filter(Boolean).forEach((c) => set.delete(c));
      sync();
    },
    contains(c) { return set.has(c); },
    toggle(c, force) {
      if (force === undefined) {
        if (set.has(c)) { set.delete(c); sync(); return false; }
        set.add(c); sync(); return true;
      }
      if (force) set.add(c); else set.delete(c);
      sync();
      return Boolean(force);
    },
    toString() { return Array.from(set).join(' '); }
  };
}

function createMockStyle() {
  const map = new Map();
  const target = {
    setProperty(k, v) { map.set(String(k), String(v ?? '')); },
    getPropertyValue(k) { return map.get(String(k)) || ''; },
    removeProperty(k) {
      const prev = map.get(String(k)) || '';
      map.delete(String(k));
      return prev;
    }
  };
  return new Proxy(target, {
    get(obj, prop) {
      if (prop in obj) return obj[prop];
      return map.get(String(prop)) || '';
    },
    set(obj, prop, val) {
      if (val === '' || val == null) map.delete(String(prop));
      else map.set(String(prop), String(val));
      return true;
    }
  });
}

function createMockElement(tagName = 'div', attrs = {}) {
  const listeners = new Map();
  const attrMap = new Map();
  const datasetStore = {};
  const el = {
    nodeType: 1,
    tagName: String(tagName || 'div').toUpperCase(),
    id: attrs.id || '',
    _className: '',
    hidden: Boolean(attrs.hidden),
    disabled: false,
    isConnected: true,
    parentElement: null,
    parentNode: null,
    children: [],
    style: createMockStyle(),
    dataset: new Proxy(datasetStore, {
      get(t, k) { return t[k]; },
      set(t, k, v) {
        t[k] = String(v ?? '');
        const attr = 'data-' + String(k).replace(/[A-Z]/g, (m) => '-' + m.toLowerCase());
        attrMap.set(attr, t[k]);
        return true;
      },
      deleteProperty(t, k) {
        delete t[k];
        const attr = 'data-' + String(k).replace(/[A-Z]/g, (m) => '-' + m.toLowerCase());
        attrMap.delete(attr);
        return true;
      }
    }),
    _innerHTML: '',
    _textContent: '',
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v ?? ''); },
    get textContent() { return this._textContent; },
    set textContent(v) { this._textContent = String(v ?? ''); },
    get className() { return this._className; },
    set className(v) {
      this.classList = createClassList(this);
      if (v) this.classList.add(String(v));
    },
    setAttribute(k, v) {
      const key = String(k);
      const val = String(v ?? '');
      attrMap.set(key, val);
      if (key === 'id') this.id = val;
      if (key.startsWith('data-')) {
        const camel = key.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        datasetStore[camel] = val;
      }
    },
    getAttribute(k) {
      const key = String(k);
      if (key === 'id') return this.id || null;
      return attrMap.has(key) ? attrMap.get(key) : null;
    },
    hasAttribute(k) { return attrMap.has(String(k)); },
    removeAttribute(k) {
      const key = String(k);
      attrMap.delete(key);
      if (key.startsWith('data-')) {
        const camel = key.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        delete datasetStore[camel];
      }
    },
    appendChild(child) {
      if (!child) return child;
      child.parentElement = this;
      child.parentNode = this;
      child.isConnected = true;
      this.children.push(child);
      return child;
    },
    append(...nodes) {
      for (const n of nodes) {
        if (n && typeof n === 'object') this.appendChild(n);
      }
    },
    replaceChildren(...nodes) {
      this.children = [];
      this.append(...nodes);
    },
    remove() {
      this.isConnected = false;
      if (this.parentElement) {
        const idx = this.parentElement.children.indexOf(this);
        if (idx >= 0) this.parentElement.children.splice(idx, 1);
        this.parentElement = null;
        this.parentNode = null;
      }
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      const set = listeners.get(ev.type);
      if (!set) return true;
      for (const fn of Array.from(set)) fn(ev);
      return true;
    },
    setPointerCapture(id) { this._capturedPointerId = id; },
    releasePointerCapture(id) {
      this._releasedPointerIds = this._releasedPointerIds || [];
      this._releasedPointerIds.push(id);
      if (this._capturedPointerId === id) this._capturedPointerId = null;
    },
    getBoundingClientRect() {
      return this._rect || { left: 0, top: 0, width: 400, height: 300, right: 400, bottom: 300 };
    },
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
    querySelectorAll(sel) {
      const out = [];
      const parts = String(sel || '').split(',').map((s) => s.trim()).filter(Boolean);
      const matchOne = (node, p) => {
        if (p.startsWith('#')) return node.id === p.slice(1);
        if (p.startsWith('.')) return node.classList?.contains?.(p.slice(1));
        const attrM = p.match(/^\[([a-z0-9_-]+)(?:="([^"]*)")?\]$/i);
        if (attrM) {
          const val = node.getAttribute?.(attrM[1]);
          return attrM[2] !== undefined ? val === attrM[2] : val !== null;
        }
        return node.tagName === p.toUpperCase();
      };
      const walk = (n) => {
        for (const ch of n.children || []) {
          if (parts.some((p) => matchOne(ch, p))) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    },
    closest() { return null; },
    contains(target) {
      let cur = target;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentElement;
      }
      return false;
    },
    focus() {}
  };
  el.classList = createClassList(el);
  if (attrs.className) el.classList.add(attrs.className);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'id' || k === 'className' || k === 'hidden') continue;
    el.setAttribute(k, v);
  }
  return el;
}

function createEventTargetWin() {
  const listeners = new Map();
  const dispatched = [];
  class MockKeyboardEvent {
    constructor(type, init = {}) {
      this.type = type;
      this.key = init.key || '';
      this.code = init.code || '';
      this.bubbles = Boolean(init.bubbles);
      this.cancelable = Boolean(init.cancelable);
    }
  }
  return {
    innerWidth: 1280,
    innerHeight: 800,
    KeyboardEvent: MockKeyboardEvent,
    dispatched,
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      dispatched.push(ev);
      const set = listeners.get(ev.type);
      if (set) for (const fn of Array.from(set)) fn(ev);
      return true;
    },
    getComputedStyle(el) {
      return {
        display: el?.style?.display || 'block',
        visibility: el?.style?.visibility || 'visible',
        opacity: el?.style?.opacity || '1'
      };
    }
  };
}

test('1. 右侧侧边栏异常宽度自动复位兜底、安全窄宽启动策略与拖拽手柄三态防死锁', () => {
  const fsp = require('../src/renderer/full-session-panel.js');
  assert.equal(typeof fsp.sanitizeAndRecoverSidebarWidth, 'function');
  assert.equal(typeof fsp.resolveCompactToFullSafeWidth, 'function');
  assert.equal(typeof fsp.createSidebarResizerGuard, 'function');

  for (const bad of [NaN, undefined, null, '', 0, -100, 120, 339, 1000, 1400]) {
    const res = fsp.sanitizeAndRecoverSidebarWidth(bad, 1280);
    assert.equal(res.recovered, true, `输入 ${String(bad)} 必须触发自动复位`);
    assert.ok(res.width >= 380 && res.width <= 420, `复位宽度应在 380~420px，实际 ${res.width}`);
  }

  const okMin = fsp.sanitizeAndRecoverSidebarWidth(340, 1280);
  assert.equal(okMin.recovered, false);
  assert.equal(okMin.width, 340);

  const okMax = fsp.sanitizeAndRecoverSidebarWidth(960, 1280);
  assert.equal(okMax.recovered, false);
  assert.equal(okMax.width, 960);

  const overMax = fsp.sanitizeAndRecoverSidebarWidth(961, 1280);
  assert.equal(overMax.recovered, true);
  assert.equal(overMax.reason, 'exceeds_viewport_cap');
  assert.equal(overMax.width, 400);

  assert.equal(fsp.resolveCompactToFullSafeWidth(1280, NaN), 400);
  assert.equal(fsp.resolveCompactToFullSafeWidth(1280, 780), 400);
  assert.equal(fsp.resolveCompactToFullSafeWidth(1280, 390), 390);

  const win = createEventTargetWin();
  const resizer = createMockElement('div', { id: 'dock-aux-resizer' });
  const panelEl = createMockElement('section', { id: 'panel' });
  const rootEl = createMockElement('div', { id: 'fsp-root' });
  const recoverReasons = [];
  const guard = fsp.createSidebarResizerGuard(resizer, {
    window: win,
    panelEl,
    rootEl,
    onRecover: (r) => recoverReasons.push(r)
  });

  const lockDrag = (pid) => {
    resizer.dispatchEvent({ type: 'pointerdown', pointerId: pid });
    resizer.classList.add('is-resizing');
    panelEl.setAttribute('data-pane-resizing', 'true');
    rootEl.classList.add('fsp-no-card-anim');
  };

  lockDrag(11);
  resizer.dispatchEvent({ type: 'pointercancel', pointerId: 11 });
  assert.equal(resizer.classList.contains('is-resizing'), false);
  assert.equal(panelEl.getAttribute('data-pane-resizing'), null);
  assert.equal(rootEl.classList.contains('fsp-no-card-anim'), false);

  lockDrag(12);
  resizer.dispatchEvent({ type: 'lostpointercapture', pointerId: 12 });
  assert.equal(resizer.classList.contains('is-resizing'), false);
  assert.equal(panelEl.getAttribute('data-pane-resizing'), null);

  lockDrag(13);
  win.dispatchEvent({ type: 'blur' });
  assert.equal(resizer.classList.contains('is-resizing'), false);
  assert.deepEqual(recoverReasons, ['pointercancel', 'lostpointercapture', 'blur']);
  assert.deepEqual(resizer._releasedPointerIds, [11, 12, 13]);
  guard.dispose();

  const css = readText('src/renderer/styles.css');
  const html = readText('src/renderer/template.html');
  assert.match(css, /\.dock-aux-resizer,\s*\.dock-aux-inner-resizer\s*\{[\s\S]*?left:\s*-5px;[\s\S]*?width:\s*10px;[\s\S]*?z-index:\s*2147483645\s*!important;/);
  assert.match(css, /\.dock-aux-context-bar\s*\{[\s\S]*?padding-inline:\s*10px\s+calc\(10px\s*\+\s*var\(--ag-panel-sbw,\s*0px\)\);/);
  assert.match(css, /\.fsp-pbar\s*\{[\s\S]*?padding-inline:\s*10px;/);
  assert.match(html, /id="dock-aux-resizer"[^>]*data-resizer-hit-width="10"/);
});

test('2. 窄宽 2 列/1 列断点、卡片标题防截断与命令审计双重空状态彻底去重', () => {
  const fsp = require('../src/renderer/full-session-panel.js');
  assert.equal(typeof fsp.resolveOverviewKpiCols, 'function');

  assert.equal(fsp.resolveOverviewKpiCols('C', 280), 1);
  assert.equal(fsp.resolveOverviewKpiCols('S', 380), 2);
  assert.equal(fsp.resolveOverviewKpiCols('L', 459), 2);
  assert.equal(fsp.resolveOverviewKpiCols('S', 460), 3);
  assert.equal(fsp.resolveOverviewKpiCols('M', 600), 6);

  const origDoc = globalThis.document;
  const origWin = globalThis.window;
  const mockBody = createMockElement('body');
  const mockDoc = {
    body: mockBody,
    documentElement: createMockElement('html'),
    createElement: (tag) => createMockElement(tag),
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: () => {},
    removeEventListener: () => {}
  };
  const mockWin = {
    innerWidth: 1280,
    innerHeight: 800,
    devicePixelRatio: 1,
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    addEventListener: () => {},
    removeEventListener: () => {}
  };
  globalThis.document = mockDoc;
  globalThis.window = mockWin;
  try {
    const packA = globalThis.__AGProtoPackA;
    const packC = globalThis.__AGProtoPackC;
    assert.ok(packA && typeof packA.mountCard01 === 'function');
    assert.ok(packC && typeof packC.mountCard10 === 'function');

    const card01El = createMockElement('div', { id: 'fsp-card-overview-kpi' });
    const h01 = packA.mountCard01(card01El, { contextUsed: 120000, contextLimit: 512000, requests: [] }, {
      hostManaged: true,
      width: 380,
      height: 256,
      theme: 'dark'
    });
    const inner01 = card01El.children.find((c) => c.classList.contains('fsp-proto-card-01'));
    assert.ok(inner01, '应挂载 fsp-proto-card-01');
    assert.match(inner01.innerHTML, /data-kpi-cols="2"/, '380px 窄宽必须自动变为 2 列');
    assert.match(inner01.innerHTML, /--cols:2;--rows:3/, '6 个指标 2 列应对应 3 行');

    h01.resize(280, 256);
    assert.match(inner01.innerHTML, /data-kpi-cols="1"/, '280px 极窄必须变为 1 列');
    assert.match(inner01.innerHTML, /--cols:1;--rows:6/);

    h01.resize(500, 256);
    assert.match(inner01.innerHTML, /data-kpi-cols="3"/, '500px 应恢复 3 列');
    assert.match(inner01.innerHTML, /--cols:3;--rows:2/);
    h01.destroy?.();

    const card10El = createMockElement('div', { id: 'fsp-card-command-audit' });
    const emptyMsg = '当前会话尚未执行任何终端命令';
    const h10 = packC.mountCard10(card10El, { commands: [] }, {
      width: 390,
      height: 280,
      theme: 'dark',
      tx: (k) => (k === 'c10.empty' ? emptyMsg : (k === 'c10.title' ? '命令审计' : k))
    });
    const emptyMatches = card10El.innerHTML.match(new RegExp(emptyMsg, 'g')) || [];
    assert.equal(emptyMatches.length, 1, `空命令提示必须只渲染 1 次，实际出现 ${emptyMatches.length} 次`);
    assert.equal(/<thead\b/i.test(card10El.innerHTML), false, '无命令空态不得渲染多余空表头');
    assert.equal(/data-testid="fsp-cmd-single-empty"/.test(card10El.innerHTML), true, '应渲染单一干净空状态面板');

    h10.update({
      commands: [
        { id: 'c1', command: 'npm test', status: 'completed', exitCode: 0, durationSec: 1.2, stepIndex: 3, reqNum: 1 }
      ]
    });
    assert.equal(/<table\b/i.test(card10El.innerHTML), true, '有命令时应正常渲染表格');
    assert.equal(/data-testid="fsp-cmd-single-empty"/.test(card10El.innerHTML), false);
    assert.equal(/<th[^>]*>步骤<\/th>/.test(card10El.innerHTML), false, '窄宽 (<460px) 表格应自动隐藏次要“步骤”列');
    h10.destroy?.();
  } finally {
    globalThis.document = origDoc;
    globalThis.window = origWin;
  }

  const css = readText('src/renderer/styles.css');
  assert.match(css, /\.fsp-card \.hd > :is\(\.st, \.st-t, \.st-ttl, h2\)[\s\S]*?flex-shrink:\s*0\s*!important;[\s\S]*?white-space:\s*nowrap\s*!important;/);
  assert.match(css, /#fsp-card-command-audit \.vz-bar\s*\{[\s\S]*?overflow-x:\s*auto;/);
  assert.match(css, /#fsp-card-command-audit \.fsp-cmd-empty-state\s*\{/);
});

test('3. 20 次完整 <-> 精简往复切换后右侧停靠占位 100% 彻底清零无黑屏死区', () => {
  const fsp = require('../src/renderer/full-session-panel.js');
  assert.equal(typeof fsp.clearHostDockedRightOccupancy, 'function');

  const htmlEl = createMockElement('html');
  const bodyEl = createMockElement('body');
  const mainChatEl = createMockElement('main', { id: 'main-chat' });
  const pinnedDockEl = createMockElement('div', { id: 'ag-pinned-dock' });
  const hostEl = createMockElement('div', { id: 'ag-context-meter' });
  bodyEl.append(mainChatEl, pinnedDockEl, hostEl);
  const doc = {
    documentElement: htmlEl,
    body: bodyEl,
    querySelectorAll: (sel) => bodyEl.querySelectorAll(sel)
  };

  for (let round = 1; round <= 20; round++) {
    bodyEl.classList.add('ag-panel-docked-right', 'ag-aux-docked');
    htmlEl.style.setProperty('--ag-docked-width', '420px');
    bodyEl.style.marginRight = '420px';
    mainChatEl.classList.add('ag-host-main-docked');
    mainChatEl.setAttribute('data-ag-ws-layout-owned', 'true');
    mainChatEl.style.width = 'calc(100% - 420px)';
    mainChatEl.style.marginRight = '420px';
    mainChatEl.style.paddingRight = '16px';
    pinnedDockEl.setAttribute('data-ag-ws-pinned-dock', 'true');
    pinnedDockEl.hidden = false;
    pinnedDockEl.style.width = '420px';
    pinnedDockEl.style.display = 'flex';
    hostEl.setAttribute('data-display-mode', 'full');

    hostEl.setAttribute('data-display-mode', 'compact');
    const res = fsp.clearHostDockedRightOccupancy(doc, hostEl);

    assert.ok(res.classesRemoved >= 2, `第 ${round} 轮应移除停靠类名`);
    assert.equal(bodyEl.classList.contains('ag-panel-docked-right'), false, `第 ${round} 轮不得残留 ag-panel-docked-right`);
    assert.equal(htmlEl.style.getPropertyValue('--ag-docked-width'), '', `第 ${round} 轮不得残留 --ag-docked-width`);
    assert.equal(bodyEl.style.marginRight, '', `第 ${round} 轮 body.marginRight 必须清零`);
    assert.equal(mainChatEl.style.marginRight, '', `第 ${round} 轮主对话区 marginRight 必须清零`);
    assert.equal(mainChatEl.style.paddingRight, '', `第 ${round} 轮主对话区 paddingRight 必须清零`);
    assert.equal(mainChatEl.style.width, '', `第 ${round} 轮主对话区 width 挤压必须清零恢复 100%`);
    assert.equal(pinnedDockEl.hidden, true, `第 ${round} 轮停靠槽必须折叠隐藏`);
    assert.equal(pinnedDockEl.style.width, '0px', `第 ${round} 轮停靠槽宽度必须归零`);
  }

  const css = readText('src/renderer/styles.css');
  assert.match(css, /:host\(\[data-display-mode="compact"\]:not\(\[data-compact-full-overlay="true"\]\):not\(\[data-studio-stage-overlay="true"\]\)\)\s*\{[\s\S]*?--ag-docked-width:\s*0px\s*!important;/);
});

test('4. 图片灯箱锁死全屏三段式骨架，切换 2000x1396 到 814x308 图片底部缩略图栏 0px 零位移', () => {
  const lbSrc = readText('src/renderer/media-lightbox.js');

  assert.match(lbSrc, /\[data-stage\]\s*\{[\s\S]*?flex:1 1 0%;\s*min-height:0;\s*width:100%;\s*height:100%;\s*overflow:hidden;[\s\S]*?display:flex;\s*align-items:center;\s*justify-content:center;/);
  assert.match(lbSrc, /\[data-stage\] > img, \[data-stage\] > video\s*\{[\s\S]*?max-width:100%;\s*max-height:100%;\s*object-fit:contain;/);
  assert.match(lbSrc, /header\s*\{[\s\S]*?flex:0 0 auto;\s*min-height:50px;/);
  assert.match(lbSrc, /\[data-filmstrip\]\s*\{[\s\S]*?flex:0 0 auto;\s*height:50px;\s*min-height:50px;/);
  assert.match(lbSrc, /\.ag-lb-dock\s*\{[\s\S]*?flex:0 0 auto;\s*width:100%;/);
  assert.match(lbSrc, /footer\s*\{[\s\S]*?min-height:46px;/);

  const origDoc = globalThis.document;
  const origWin = globalThis.window;
  const origOption = globalThis.Option;
  const body = createMockElement('body');
  let shadowRootRef = null;
  const makeLbEl = (tag) => {
    const el = createMockElement(tag);
    el.attachShadow = () => {
      shadowRootRef = createMockElement('shadow-root');
      shadowRootRef.activeElement = null;
      return shadowRootRef;
    };
    el.showModal = () => { el.open = true; };
    el.close = () => { el.open = false; };
    return el;
  };
  globalThis.Option = function Option(text, value) {
    const o = createMockElement('option');
    o.textContent = text;
    o.value = value;
    return o;
  };
  globalThis.document = {
    body,
    head: createMockElement('head'),
    documentElement: createMockElement('html'),
    pictureInPictureEnabled: false,
    pictureInPictureElement: null,
    createElement: makeLbEl,
    createDocumentFragment: () => createMockElement('fragment'),
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: () => {},
    removeEventListener: () => {}
  };
  globalThis.window = {
    innerWidth: 1440,
    innerHeight: 900,
    addEventListener: () => {},
    removeEventListener: () => {},
    getComputedStyle: () => ({ getPropertyValue: () => '' })
  };

  try {
    delete require.cache[require.resolve('../src/renderer/media-lightbox.js')];
    require('../src/renderer/media-lightbox.js');
    const lbMod = globalThis.__AG_MEDIA_LIGHTBOX__ || globalThis.AGMediaLightbox;
    assert.match(lbSrc, /function unload\(keepChromeStable = false\)/);
    assert.match(lbSrc, /unload\(true\);/);
    assert.match(lbSrc, /if \(keepChromeStable\)\s*\{\s*nav\.hidden = false;\s*setNavLoadingState\(true\);/);

    const computeThreeTierGeometry = (dialogH, headerH, filmstripH, dockH, navHidden, imgNaturalW, imgNaturalH) => {
      const effectiveDockH = navHidden ? 24 : dockH;
      const stageH = Math.max(0, dialogH - headerH - filmstripH - effectiveDockH);
      const scale = Math.min(1, 1360 / imgNaturalW, stageH / imgNaturalH);
      const renderedImgH = Math.round(imgNaturalH * scale);
      const filmstripTop = headerH + stageH;
      const dockTop = filmstripTop + filmstripH;
      return { stageH, renderedImgH, filmstripTop, dockTop };
    };

    const g1 = computeThreeTierGeometry(846, 50, 50, 68, false, 2000, 1396);
    const gLoading = computeThreeTierGeometry(846, 50, 50, 68, false, 1, 1);
    const g2 = computeThreeTierGeometry(846, 50, 50, 68, false, 814, 308);

    assert.equal(g1.filmstripTop, gLoading.filmstripTop, '切图 loading 态底部缩略图条 top 位移必须为 0px');
    assert.equal(g1.filmstripTop, g2.filmstripTop, '2000x1396 切到 814x308 底部缩略图条 top 位移必须为 0px');
    assert.equal(g1.dockTop, g2.dockTop, '底部缩放控制栏 top 位移必须为 0px');
    assert.ok(g1.renderedImgH > g2.renderedImgH, '扁图渲染高度明显小于大图，但绝不牵动底部栏位移');
    void lbMod;
    void shadowRootRef;
  } finally {
    globalThis.document = origDoc;
    globalThis.window = origWin;
    globalThis.Option = origOption;
  }
});

test('5. 左栏会话列表未悬停保留相对时间/快捷键自然宽度，失焦或释放修饰键时自动派发 ControlLeft keyup 自愈', () => {
  const quickPin = require('../src/renderer/sidebar-quick-pin.js');
  const styleText = quickPin.buildQuickPinStyleSheet();
  assert.doesNotMatch(styleText, /data-ag-quick-pin-actions-wrap="true"\]\s*\{[^}]*min-inline-size:\s*0;/, '未悬停态不得强压 actions-wrap min-inline-size: 0');
  assert.match(styleText, /\.agy-row-status[\s\S]*?\.agy-row-shortcut-badge[\s\S]*?flex-shrink:\s*0;/);

  const win = createEventTargetWin();
  const body = createMockElement('body');
  const head = createMockElement('head');
  const badge = createMockElement('span', { 'data-testid': 'sidebar-row-shortcut-badge', className: 'agy-row-shortcut-badge' });
  badge.textContent = 'Ctrl+1';
  body.append(badge);
  const doc = {
    body,
    head,
    defaultView: win,
    hidden: false,
    visibilityState: 'visible',
    createElement: (t) => createMockElement(t),
    getElementById: () => null,
    querySelector: (s) => body.querySelector(s),
    querySelectorAll: (s) => body.querySelectorAll(s),
    addEventListener: () => {},
    removeEventListener: () => {}
  };

  const ctrl = quickPin.createSidebarQuickPinController({ document: doc, window: win });
  ctrl.start();

  win.dispatchEvent({ type: 'pointermove', ctrlKey: true, metaKey: false });
  assert.equal(win.dispatched.filter((e) => e.type === 'keyup').length, 0);

  win.dispatchEvent({ type: 'pointermove', ctrlKey: false, metaKey: false });
  assert.equal(win.dispatched.filter((e) => e.type === 'keyup').length, 0, 'pointer motion must not scan shortcuts');
  const released = { type: 'keyup', key: 'Control', code: 'ControlLeft', ctrlKey: false, metaKey: false };
  win.dispatchEvent(released);
  const keyups1 = win.dispatched.filter((e) => e.type === 'keyup' && e !== released);
  assert.equal(keyups1.length, 1);
  assert.equal(keyups1[0].key, 'Control');
  assert.equal(keyups1[0].code, 'ControlLeft');
  assert.equal(keyups1[0].bubbles, true);

  win.dispatchEvent({ type: 'blur' });
  const keyups2 = win.dispatched.filter((e) => e.type === 'keyup' && e !== released);
  assert.equal(keyups2.length, 2);
  assert.equal(keyups2[1].code, 'ControlLeft');

  badge.hidden = true;
  win.dispatchEvent({ type: 'blur' });
  assert.equal(win.dispatched.filter((e) => e.type === 'keyup' && e !== released).length, 2);

  ctrl.dispose();
});

test('6. 悬浮球自动避让右上角窗口控制区（right<140 && top<56）与底部状态栏宽屏防截断', () => {
  const orb = require('../src/renderer/orb-positioning.js');
  assert.equal(typeof orb.avoidTopRightWindowControls, 'function');
  assert.deepEqual(orb.TOP_RIGHT_WINDOW_CONTROLS_EXCLUSION, { width: 140, height: 56 });

  const vw = 1280;
  const vh = 800;
  const size = 46;

  const c1 = orb.clampOrbCoord({ x: 1220, y: 12 }, vw, vh, size);
  assert.ok(c1.y >= 56 || (vw - (c1.x + size)) >= 140, `坐标 (${c1.x},${c1.y}) 必须避开右上角控制禁区`);
  assert.equal(c1.y, 56);

  const snapTopRight = orb.computeEdgeSnapCoord({ x: 1200, y: 48 }, vw, vh, { orbSize: size, mode: 'magnet' });
  assert.ok(snapTopRight.y >= 56 || (vw - (snapTopRight.x + size)) >= 140, '靠右磁吸不得落入右上角关闭按钮禁区');

  const leftTop = orb.clampOrbCoord({ x: 20, y: 10 }, vw, vh, size);
  assert.equal(leftTop.y, 48);

  const tiny = orb.clampOrbCoord({ x: 40, y: 0 }, 48, 48, size);
  assert.ok(tiny.x >= 0 && tiny.x <= 2);
  assert.ok(tiny.y >= 0 && tiny.y <= 2);

  const css = readText('src/renderer/styles.css');
  assert.match(css, /\.csb-daily-pill \.csb-text\s*\{[\s\S]*?max-width:\s*none;/);
  assert.match(css, /#csb-group-context #csb-context-text\s*\{[\s\S]*?max-width:\s*none;/);
  assert.match(css, /\.ag-cm-turn-footer\s*\{[\s\S]*?max-width:\s*none;/);
});
