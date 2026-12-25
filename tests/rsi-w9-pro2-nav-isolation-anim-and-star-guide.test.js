'use strict';

process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const cmdkMod = require('../src/renderer/command-palette-and-nav.js');
const auxMod = require('../src/renderer/aux-quick-switch.js');
const insightsMod = require('../src/renderer/insights-and-views.js');
const communityMod = require('../src/renderer/community-lounge.js');

const ROOT = path.resolve(__dirname, '..');

function createTestDomEnv(options = {}) {
  const storageMap = new Map(Object.entries(options.initialStorage || {}));
  const localStorage = {
    getItem(k) { return storageMap.has(String(k)) ? storageMap.get(String(k)) : null; },
    setItem(k, v) { storageMap.set(String(k), String(v)); },
    removeItem(k) { storageMap.delete(String(k)); }
  };

  class ClassList {
    constructor(el) { this.el = el; }
    _set() { return new Set(String(this.el.className || '').split(/\s+/).filter(Boolean)); }
    add(...tokens) {
      const s = this._set();
      for (const tok of tokens) if (tok) s.add(tok);
      this.el.className = Array.from(s).join(' ');
    }
    remove(...tokens) {
      const s = this._set();
      for (const tok of tokens) s.delete(tok);
      this.el.className = Array.from(s).join(' ');
    }
    contains(tok) { return this._set().has(tok); }
  }

  class El {
    constructor(tag, doc) {
      this.tagName = String(tag || 'div').toUpperCase();
      this.nodeType = 1;
      this.ownerDocument = doc;
      this.id = '';
      this.className = '';
      this.classList = new ClassList(this);
      this.hidden = false;
      this.textContent = '';
      this._innerHTML = '';
      this.style = {};
      this.attributes = new Map();
      this.children = [];
      this.parentElement = null;
      this.parentNode = null;
      this.listeners = new Map();
      this._rect = { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 };
    }
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === this.ownerDocument?.body || cur === this.ownerDocument?.documentElement) return true;
        cur = cur.parentElement || cur.parentNode;
      }
      return false;
    }
    get innerHTML() { return this._innerHTML; }
    set innerHTML(v) {
      this._innerHTML = String(v || '');
      this.textContent = this._innerHTML.replace(/<[^>]+>/g, '');
    }
    setAttribute(k, v) {
      const key = String(k);
      const val = String(v);
      this.attributes.set(key, val);
      if (key === 'id') this.id = val;
      if (key === 'class') this.className = val;
    }
    getAttribute(k) { return this.attributes.has(String(k)) ? this.attributes.get(String(k)) : null; }
    hasAttribute(k) { return this.attributes.has(String(k)); }
    removeAttribute(k) {
      const key = String(k);
      this.attributes.delete(key);
      if (key === 'id') this.id = '';
      if (key === 'class') this.className = '';
    }
    appendChild(ch) {
      if (!ch) return ch;
      ch.remove?.();
      ch.parentElement = this;
      ch.parentNode = this;
      this.children.push(ch);
      return ch;
    }
    insertBefore(ch, ref) {
      if (!ref) return this.appendChild(ch);
      const idx = this.children.indexOf(ref);
      if (idx < 0) return this.appendChild(ch);
      ch.remove?.();
      ch.parentElement = this;
      ch.parentNode = this;
      this.children.splice(idx, 0, ch);
      return ch;
    }
    after(ch) {
      if (!this.parentElement || !ch) return;
      const idx = this.parentElement.children.indexOf(this);
      const ref = idx >= 0 ? this.parentElement.children[idx + 1] || null : null;
      this.parentElement.insertBefore(ch, ref);
    }
    removeChild(ch) {
      const idx = this.children.indexOf(ch);
      if (idx >= 0) {
        this.children.splice(idx, 1);
        ch.parentElement = null;
        ch.parentNode = null;
      }
      return ch;
    }
    remove() { if (this.parentElement) this.parentElement.removeChild(this); }
    contains(target) {
      let cur = target;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentElement || cur.parentNode;
      }
      return false;
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) { this.listeners.get(type)?.delete(fn); }
    dispatchEvent(ev) {
      const e = ev || { type: '' };
      if (!e.target) e.target = this;
      if (!e.preventDefault) e.preventDefault = () => { e.defaultPrevented = true; };
      if (!e.stopPropagation) e.stopPropagation = () => { e.stopped = true; };
      let cur = this;
      while (cur && !e.stopped) {
        const set = cur.listeners?.get?.(e.type);
        if (set) { for (const fn of Array.from(set)) fn(e); }
        cur = cur.parentElement || cur.parentNode;
      }
      if (!e.stopped) {
        const docSet = this.ownerDocument?.listeners?.get?.(e.type);
        if (docSet) { for (const fn of Array.from(docSet)) fn(e); }
      }
      return !e.defaultPrevented;
    }
    click() { this.dispatchEvent({ type: 'click', target: this }); }
    getBoundingClientRect() { return this._rect; }
    matches(sel) {
      return String(sel || '').split(',').map((s) => s.trim()).some((part) => {
        if (!part) return false;
        if (part.startsWith(':scope > ')) return false;
        const simpleTokens = part.match(/#[a-zA-Z0-9_-]+|\.[a-zA-Z0-9_-]+|\[[a-zA-Z0-9_-]+(?:="[^"]*")?\]|^[a-zA-Z0-9_-]+/g);
        if (!simpleTokens || simpleTokens.join('') !== part) return false;
        for (const tok of simpleTokens) {
          if (tok.startsWith('#')) {
            if (this.id !== tok.slice(1)) return false;
          } else if (tok.startsWith('.')) {
            if (!String(this.className || '').split(/\s+/).includes(tok.slice(1))) return false;
          } else if (tok.startsWith('[')) {
            const attrM = tok.match(/^\[([a-zA-Z0-9_-]+)(?:="([^"]*)")?\]$/);
            if (!attrM) return false;
            const val = this.getAttribute(attrM[1]);
            if (attrM[2] !== undefined ? val !== attrM[2] : val === null) return false;
          } else if (this.tagName !== tok.toUpperCase()) {
            return false;
          }
        }
        return true;
      });
    }
    closest(sel) {
      let cur = this;
      while (cur && cur.matches) {
        if (cur.matches(sel)) return cur;
        cur = cur.parentElement || cur.parentNode;
      }
      return null;
    }
    querySelectorAll(sel) {
      const out = [];
      const walk = (n) => {
        for (const c of n.children || []) {
          if (c.matches?.(sel)) out.push(c);
          walk(c);
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    get previousElementSibling() {
      if (!this.parentElement) return null;
      const idx = this.parentElement.children.indexOf(this);
      return idx > 0 ? this.parentElement.children[idx - 1] : null;
    }
  }

  const mutationObservers = [];
  class MockMutationObserver {
    constructor(cb) {
      this._cb = cb;
      this.targets = [];
      mutationObservers.push(this);
    }
    observe(target, config) { this.targets.push({ target, config }); }
    disconnect() { this.targets = []; }
    trigger(records = []) {
      if (this.targets.length > 0) this._cb(records, this);
    }
  }

  let rafSeq = 1;
  const rafQueue = new Map();
  const requestAnimationFrame = (fn) => {
    const id = rafSeq++;
    rafQueue.set(id, fn);
    return id;
  };
  const cancelAnimationFrame = (id) => { rafQueue.delete(id); };
  const flushRafs = () => {
    let ran = 0;
    while (rafQueue.size > 0 && ran < 20) {
      const first = rafQueue.entries().next();
      const [id, fn] = first.value;
      rafQueue.delete(id);
      fn();
      ran += 1;
    }
    return ran;
  };

  const doc = {
    defaultView: null,
    head: null,
    body: null,
    documentElement: null,
    listeners: new Map(),
    createElement(tag) { return new El(tag, doc); },
    createElementNS(_ns, tag) { return new El(tag, doc); },
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { this.listeners.get(type)?.delete(fn); },
    dispatchEvent(ev) {
      const set = this.listeners.get(ev.type);
      if (set) { for (const fn of Array.from(set)) fn(ev); }
    },
    getElementById(id) {
      const walk = (n) => {
        if (!n) return null;
        if (n.id === id) return n;
        for (const c of n.children || []) {
          const hit = walk(c);
          if (hit) return hit;
        }
        return null;
      };
      return walk(this.documentElement);
    },
    querySelectorAll(sel) { return this.documentElement.querySelectorAll(sel); },
    querySelector(sel) { return this.documentElement.querySelector(sel); }
  };
  doc.documentElement = new El('html', doc);
  doc.head = new El('head', doc);
  doc.body = new El('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  const winListeners = new Map();
  const win = {
    innerWidth: options.innerWidth || 1365,
    innerHeight: options.innerHeight || 912,
    document: doc,
    localStorage,
    MutationObserver: MockMutationObserver,
    requestAnimationFrame,
    cancelAnimationFrame,
    location: { pathname: '/c/sess-1', hash: '' },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { winListeners.get(type)?.delete(fn); },
    dispatchEvent(ev) {
      const set = winListeners.get(ev.type);
      if (set) { for (const fn of Array.from(set)) fn(ev); }
    }
  };
  doc.defaultView = win;

  return { doc, win, localStorage, storageMap, mutationObservers, requestAnimationFrame, cancelAnimationFrame, flushRafs };
}

test('1A: 提问导航悬浮窗在无可见对话页、小尺寸对话槽、被遮挡祖先、最大化辅助面板、全页 Context Viewer 及 Sidecar/MCP App 独立页下严格隐藏', () => {
  const env = createTestDomEnv();
  const sheet = env.doc.createElement('div');
  sheet.className = 'agy-sheet';
  const split = env.doc.createElement('div');
  split.setAttribute('data-testid', 'aux-pane-split');
  const chatSlot = env.doc.createElement('div');
  const conv = env.doc.createElement('div');
  conv.setAttribute('data-testid', 'conversation-view');
  conv._rect = { left: 256, top: 40, right: 1357, bottom: 900, width: 1101, height: 860 };
  sheet.appendChild(split);
  split.appendChild(chatSlot);
  env.doc.body.appendChild(sheet);

  const ctrl = cmdkMod.createCommandPaletteAndNavController({
    document: env.doc,
    window: env.win,
    storage: env.localStorage,
    lang: 'zh-CN',
    observeChatDom: false,
    requestAnimationFrame: env.requestAnimationFrame,
    cancelAnimationFrame: env.cancelAnimationFrame
  });
  ctrl.start();

  const cap = env.doc.querySelector('[data-ag-nav-capsule]');
  assert.ok(cap);

  const geoNoChat = ctrl.syncNavCapsuleGeometry();
  assert.equal(geoNoChat.visible, false);
  assert.equal(geoNoChat.reason, 'non-chat-view');
  assert.equal(cap.hidden, true);
  assert.equal(cap.getAttribute('data-ag-nav-hidden-reason'), 'non-chat-view');

  chatSlot.appendChild(conv);
  conv._rect = { left: 256, top: 40, right: 440, bottom: 140, width: 184, height: 100 };
  const geoTooSmall = ctrl.syncNavCapsuleGeometry();
  assert.equal(geoTooSmall.visible, false);
  assert.equal(geoTooSmall.reason, 'non-chat-view');
  assert.equal(cap.hidden, true);

  conv._rect = { left: 256, top: 40, right: 1357, bottom: 900, width: 1101, height: 860 };
  const geoVisible = ctrl.syncNavCapsuleGeometry();
  assert.equal(geoVisible.visible, true);
  assert.equal(geoVisible.reason, 'conversation-pane');
  assert.equal(cap.hidden, false);

  chatSlot.setAttribute('inert', '');
  assert.equal(ctrl.syncNavCapsuleGeometry().visible, false);
  assert.equal(cap.hidden, true);
  assert.equal(cap.getAttribute('data-ag-nav-hidden-reason'), 'non-chat-view');
  chatSlot.removeAttribute('inert');

  chatSlot.setAttribute('aria-hidden', 'true');
  assert.equal(ctrl.syncNavCapsuleGeometry().visible, false);
  assert.equal(cap.hidden, true);
  chatSlot.removeAttribute('aria-hidden');

  chatSlot.setAttribute('data-split-overlaid', 'true');
  assert.equal(ctrl.syncNavCapsuleGeometry().visible, false);
  assert.equal(cap.hidden, true);
  chatSlot.removeAttribute('data-split-overlaid');

  split.setAttribute('data-ag-has-overlaid', 'true');
  assert.equal(ctrl.syncNavCapsuleGeometry().visible, false);
  assert.equal(cap.getAttribute('data-ag-nav-hidden-reason'), 'standalone');
  split.removeAttribute('data-ag-has-overlaid');

  sheet.setAttribute('data-side-panel-maximized', 'true');
  assert.equal(ctrl.syncNavCapsuleGeometry().visible, false);
  assert.equal(cap.getAttribute('data-ag-nav-hidden-reason'), 'standalone');
  sheet.removeAttribute('data-side-panel-maximized');

  const meterPage = env.doc.createElement('div');
  meterPage.id = 'ag-context-meter';
  meterPage.setAttribute('data-dock', 'page');
  meterPage._rect = { left: 256, top: 0, right: 1365, bottom: 912, width: 1109, height: 912 };
  env.doc.body.appendChild(meterPage);
  assert.equal(ctrl.syncNavCapsuleGeometry().visible, false);
  assert.equal(cap.getAttribute('data-ag-nav-hidden-reason'), 'standalone');

  meterPage.setAttribute('data-dock', 'panel');
  env.doc.documentElement.setAttribute('data-ag-cm-aux-tab-active', 'true');
  meterPage._rect = { left: 0, top: 0, right: 1300, bottom: 912, width: 1300, height: 912 };
  assert.equal(ctrl.syncNavCapsuleGeometry().visible, false);
  assert.equal(cap.getAttribute('data-ag-nav-hidden-reason'), 'standalone');
  env.doc.documentElement.removeAttribute('data-ag-cm-aux-tab-active');
  meterPage.remove();

  const sidecarSlot = env.doc.createElement('div');
  sidecarSlot.setAttribute('data-testid', 'sidecar-iframe-slot');
  sidecarSlot.setAttribute('data-visible', 'true');
  sidecarSlot._rect = { left: 256, top: 40, right: 1365, bottom: 912, width: 1109, height: 872 };
  env.doc.body.appendChild(sidecarSlot);
  assert.equal(ctrl.syncNavCapsuleGeometry().visible, false);
  assert.equal(cap.getAttribute('data-ag-nav-hidden-reason'), 'standalone');
  sidecarSlot.setAttribute('data-visible', 'false');
  assert.equal(ctrl.syncNavCapsuleGeometry().visible, true);
  sidecarSlot.remove();

  const mcpSlot = env.doc.createElement('div');
  mcpSlot.setAttribute('data-testid', 'mcp-app-frame-slot');
  mcpSlot.setAttribute('data-visible', 'true');
  mcpSlot._rect = { left: 256, top: 40, right: 1365, bottom: 912, width: 1109, height: 872 };
  env.doc.body.appendChild(mcpSlot);
  assert.equal(ctrl.syncNavCapsuleGeometry().visible, false);
  assert.equal(cap.getAttribute('data-ag-nav-hidden-reason'), 'standalone');
  mcpSlot.remove();

  assert.equal(ctrl.syncNavCapsuleGeometry().visible, true);
  assert.equal(cap.hidden, false);

  const attrObs = env.mutationObservers.find((o) => o.targets.some((t) => t.target === sheet));
  assert.ok(attrObs);
  const sheetTarget = attrObs.targets.find((t) => t.target === sheet);
  const splitTarget = attrObs.targets.find((t) => t.target === split);
  const rootTarget = attrObs.targets.find((t) => t.target === env.doc.documentElement);
  assert.ok(sheetTarget.config.attributeFilter.includes('data-side-panel-maximized'));
  assert.ok(sheetTarget.config.attributeFilter.includes('data-ag-cm-aux-tab-active'));
  assert.ok(splitTarget.config.attributeFilter.includes('data-ag-has-overlaid'));
  assert.ok(splitTarget.config.attributeFilter.includes('data-split-overlaid'));
  assert.ok(rootTarget.config.attributeFilter.includes('data-ag-cm-aux-tab-active'));

  sheet.setAttribute('data-side-panel-maximized', 'true');
  attrObs.trigger([]);
  env.flushRafs();
  assert.equal(cap.hidden, true);
  sheet.removeAttribute('data-side-panel-maximized');
  attrObs.trigger([]);
  env.flushRafs();
  assert.equal(cap.hidden, false);

  ctrl.dispose();
});

test('1B: 宿主浮动输入框在 Context Viewer 原生标签页、上下文汇总与社区讨论全屏页下均被隔离屏障隐藏且零 :has() 回归', () => {
  const auxCss = auxMod.AUX_NATIVE_TAB_CSS;
  assert.ok(auxCss.includes('html[data-ag-cm-aux-tab-active="true"] [data-testid="aux-pane-floating-composer-host"]'));
  assert.ok(auxCss.includes('html[data-ag-cm-aux-tab-active="true"] .agy-floating-composer-host'));
  assert.ok(auxCss.includes('html[data-ag-cm-aux-tab-active="true"] [data-testid="aux-pane-floating-composer"]'));
  assert.ok(auxCss.includes('.agy-sheet[data-ag-cm-aux-tab-active="true"] [data-testid="aux-pane-floating-composer-host"]'));
  const auxRaw = fs.readFileSync(path.join(ROOT, 'src/renderer/aux-quick-switch.js'), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/[^\r\n]*/g, '');
  assert.equal(auxRaw.includes(':has('), false);

  assert.equal(insightsMod.FULLPAGE_Z_INDEX, 45);
  assert.ok(insightsMod.SIDEBAR_INSIGHTS_HOST_CSS.includes('z-index: 45 !important'));
  assert.ok(insightsMod.SIDEBAR_INSIGHTS_HOST_CSS.includes('html[data-om-fullpage-active="true"] [data-testid="aux-pane-floating-composer-host"]'));
  assert.ok(insightsMod.SIDEBAR_INSIGHTS_HOST_CSS.includes('html[data-om-fullpage-active="true"] .agy-floating-composer-host'));
  assert.ok(insightsMod.SIDEBAR_INSIGHTS_HOST_CSS.includes('html[data-om-fullpage-active="true"] [data-testid="aux-pane-floating-composer"]'));

  const clSrc = fs.readFileSync(path.join(ROOT, 'src/renderer/community-lounge.js'), 'utf8');
  assert.ok(clSrc.includes('html[data-om-fullpage-active="true"] [data-testid="aux-pane-floating-composer-host"]'));
  assert.ok(clSrc.includes('html[data-om-fullpage-active="true"] .agy-floating-composer-host'));
  assert.ok(clSrc.includes('html[data-om-fullpage-active="true"] [data-testid="aux-pane-floating-composer"]'));
  assert.ok(clSrc.includes('html[data-ag-community-fullpage="true"] [data-testid="aux-pane-floating-composer-host"]'));

  const env = createTestDomEnv();
  const sheet = env.doc.createElement('div');
  sheet.className = 'agy-sheet';
  const sidePanel = env.doc.createElement('div');
  sidePanel.setAttribute('data-side-panel-open', 'true');
  const strip = env.doc.createElement('div');
  strip.setAttribute('data-side-panel-strip', 'true');
  const nativeTab = env.doc.createElement('button');
  nativeTab.setAttribute('data-tab-id', 'browser-1');
  nativeTab.textContent = 'Browser';
  const plusBtn = env.doc.createElement('button');
  plusBtn.setAttribute('data-testid', 'side-panel-new-tab-button');
  strip.appendChild(nativeTab);
  strip.appendChild(plusBtn);
  const body = env.doc.createElement('div');
  body.setAttribute('data-side-panel-body', 'true');
  const hostChild = env.doc.createElement('div');
  body.appendChild(hostChild);
  sidePanel.appendChild(strip);
  sidePanel.appendChild(body);
  sheet.appendChild(sidePanel);
  const pluginHost = env.doc.createElement('div');
  pluginHost.id = 'ag-context-meter';
  env.doc.body.appendChild(sheet);
  env.doc.body.appendChild(pluginHost);

  const tabCtrl = auxMod.createNativeAuxTabCoexistenceController({
    document: env.doc,
    getPluginHost: () => pluginHost
  });
  tabCtrl.sync(sidePanel, pluginHost, { forceActive: true, lang: 'zh-CN' });
  assert.equal(env.doc.documentElement.getAttribute('data-ag-cm-aux-tab-active'), null,
    'An active sheet must not hide the floating composer in other panes');
  assert.equal(sheet.getAttribute('data-ag-cm-aux-tab-active'), 'true');

  tabCtrl.deactivate('host-tab-click');
  assert.equal(env.doc.documentElement.getAttribute('data-ag-cm-aux-tab-active'), null);
  assert.equal(sheet.getAttribute('data-ag-cm-aux-tab-active'), null);

  tabCtrl.activate('tab-click');
  assert.equal(env.doc.documentElement.getAttribute('data-ag-cm-aux-tab-active'), null,
    'An active sheet must not hide the floating composer in other panes');
  assert.equal(sheet.getAttribute('data-ag-cm-aux-tab-active'), 'true');

  tabCtrl.unmount();
  assert.equal(env.doc.documentElement.getAttribute('data-ag-cm-aux-tab-active'), null);
  assert.equal(sheet.getAttribute('data-ag-cm-aux-tab-active'), null);
  assert.ok(communityMod);
});

test('2: 提问导航条采用纯 GPU 合成层 transform/opacity 平滑进出过渡并融合 16x40px 贴边拉耳，无 display:none 硬切、无 will-change 与 infinite 动画', () => {
  const css = cmdkMod.buildCommandPaletteAndNavCss();
  assert.doesNotMatch(css, /\bwill-change\b/i);
  assert.doesNotMatch(css, /\binfinite\b/i);
  assert.match(css, /#ag-cmdk-nav-root \.ag-nav-capsule\s*\{[\s\S]*?transition:\s*transform 220ms cubic-bezier\(0\.22, 1, 0\.36, 1\), opacity 180ms ease;/);
  assert.match(css, /#ag-cmdk-nav-root \.ag-nav-capsule\.is-collapsed:not\(\.is-hover-expanded\)\s*\{[\s\S]*?transform:\s*translate3d\(0, -50%, 0\) scale\(1\);/);
  assert.match(css, /#ag-cmdk-nav-root \.ag-nav-capsule\.is-collapsed:not\(\.is-hover-expanded\) \.ag-nav-capsule-body,[\s\S]*?pointer-events:\s*none;/);
  const collapsedBodyBlock = css.match(/#ag-cmdk-nav-root \.ag-nav-capsule\.is-collapsed:not\(\.is-hover-expanded\) \.ag-nav-capsule-body,[\s\S]*?\}/);
  assert.ok(collapsedBodyBlock);
  assert.doesNotMatch(collapsedBodyBlock[0], /display:\s*none/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)[\s\S]*?#ag-cmdk-nav-root \.ag-nav-capsule-body/);

  const env = createTestDomEnv();
  const conv = env.doc.createElement('div');
  conv.setAttribute('data-testid', 'conversation-view');
  conv._rect = { left: 256, top: 40, right: 1357, bottom: 900, width: 1101, height: 860 };
  env.doc.body.appendChild(conv);

  const ctrl = cmdkMod.createCommandPaletteAndNavController({
    document: env.doc,
    window: env.win,
    storage: env.localStorage,
    lang: 'zh-CN',
    observeChatDom: false
  });
  ctrl.start();

  const cap = env.doc.querySelector('[data-ag-nav-capsule]');
  const expandedRight = parseInt(cap.style.right, 10);
  ctrl.setNavCapsuleCollapsed(true);
  const collapsedRight = parseInt(cap.style.right, 10);
  ctrl.expandNavCapsuleOnHover();
  const hoverExpandedRight = parseInt(cap.style.right, 10);

  assert.equal(collapsedRight, Math.max(0, expandedRight - 12));
  assert.equal(hoverExpandedRight, expandedRight);
  ctrl.dispose();
});

test('3: 收藏星星图标尺寸样式保持原样，一次性永久持久化引导具备多重防重且点击星标/关闭键/已有书签后永不复弹', () => {
  const css = cmdkMod.buildCommandPaletteAndNavCss();
  assert.match(css, /\.ag-msg-star,\s*\n#ag-cmdk-nav-root \.ag-msg-star\s*\{[\s\S]*?width:\s*22px;[\s\S]*?height:\s*22px;/);
  assert.match(cmdkMod.ICONS.star, /width="14" height="14"/);
  assert.equal(cmdkMod.BOOKMARK_STAR_GUIDE_STORAGE_KEY, 'ag.bookmarkStarGuideSeen.v1');

  const env = createTestDomEnv();
  const conv = env.doc.createElement('div');
  conv.setAttribute('data-testid', 'conversation-view');
  conv._rect = { left: 256, top: 40, right: 1357, bottom: 900, width: 1101, height: 860 };
  const msg1 = env.doc.createElement('div');
  msg1.setAttribute('data-testid', 'user-message');
  const msg2 = env.doc.createElement('div');
  msg2.setAttribute('data-testid', 'user-message');
  conv.appendChild(msg1);
  conv.appendChild(msg2);
  env.doc.body.appendChild(conv);

  const ctrl1 = cmdkMod.createCommandPaletteAndNavController({
    document: env.doc,
    window: env.win,
    storage: env.localStorage,
    lang: 'zh-CN',
    observeChatDom: false,
    getCurrentSession: () => ({ cascadeId: 'sess-1', title: 'S1' }),
    getCurrentSessionMessages: () => [
      { role: 'user', stepIndex: 0, turnIndex: 1, text: 'Q1' },
      { role: 'user', stepIndex: 1, turnIndex: 2, text: 'Q2' }
    ]
  });
  ctrl1.start();
  ctrl1.enhanceMessageStars();

  const guide1 = env.doc.querySelector('[data-ag-star-guide="1"]');
  assert.ok(guide1);
  assert.equal(guide1.hidden, false);
  assert.equal(env.localStorage.getItem('ag.bookmarkStarGuideSeen.v1'), null);

  const secondStar = msg2.querySelector('.ag-msg-star');
  assert.ok(secondStar);
  secondStar.click();

  assert.equal(env.localStorage.getItem('ag.bookmarkStarGuideSeen.v1'), '1');
  assert.equal(env.doc.querySelector('[data-ag-star-guide="1"]'), null);
  ctrl1.dispose();

  const ctrl2 = cmdkMod.createCommandPaletteAndNavController({
    document: env.doc,
    window: env.win,
    storage: env.localStorage,
    lang: 'zh-CN',
    observeChatDom: false,
    getCurrentSession: () => ({ cascadeId: 'sess-2', title: 'S2' })
  });
  ctrl2.start();
  ctrl2.enhanceMessageStars();
  assert.equal(env.doc.querySelector('[data-ag-star-guide="1"]'), null);
  ctrl2.dispose();

  const envDismiss = createTestDomEnv();
  const convD = envDismiss.doc.createElement('div');
  convD.setAttribute('data-testid', 'conversation-view');
  convD._rect = { left: 256, top: 40, right: 1357, bottom: 900, width: 1101, height: 860 };
  const msgD = envDismiss.doc.createElement('div');
  msgD.setAttribute('data-testid', 'user-message');
  convD.appendChild(msgD);
  envDismiss.doc.body.appendChild(convD);

  const ctrlDismiss = cmdkMod.createCommandPaletteAndNavController({
    document: envDismiss.doc,
    window: envDismiss.win,
    storage: envDismiss.localStorage,
    lang: 'zh-CN',
    observeChatDom: false,
    getCurrentSession: () => ({ cascadeId: 'sess-d' })
  });
  ctrlDismiss.start();
  ctrlDismiss.enhanceMessageStars();
  const closeBtn = envDismiss.doc.querySelector('[data-ag-star-guide-dismiss="close"]');
  assert.ok(closeBtn);
  closeBtn.click();
  assert.equal(envDismiss.localStorage.getItem('ag.bookmarkStarGuideSeen.v1'), '1');
  assert.equal(envDismiss.doc.querySelector('[data-ag-star-guide="1"]'), null);
  ctrlDismiss.dispose();

  const envExistingBm = createTestDomEnv({
    initialStorage: {
      [cmdkMod.BOOKMARKS_STORAGE_KEY]: JSON.stringify([
        { id: 'sess-old:0', cascadeId: 'sess-old', stepIndex: 0, role: 'user', preview: 'Old' }
      ])
    }
  });
  const convB = envExistingBm.doc.createElement('div');
  convB.setAttribute('data-testid', 'conversation-view');
  convB._rect = { left: 256, top: 40, right: 1357, bottom: 900, width: 1101, height: 860 };
  const msgB = envExistingBm.doc.createElement('div');
  msgB.setAttribute('data-testid', 'user-message');
  convB.appendChild(msgB);
  envExistingBm.doc.body.appendChild(convB);

  const ctrlExistingBm = cmdkMod.createCommandPaletteAndNavController({
    document: envExistingBm.doc,
    window: envExistingBm.win,
    storage: envExistingBm.localStorage,
    lang: 'zh-CN',
    observeChatDom: false,
    getCurrentSession: () => ({ cascadeId: 'sess-new' })
  });
  ctrlExistingBm.start();
  ctrlExistingBm.enhanceMessageStars();
  assert.equal(envExistingBm.doc.querySelector('[data-ag-star-guide="1"]'), null);
  assert.equal(envExistingBm.localStorage.getItem('ag.bookmarkStarGuideSeen.v1'), '1');
  ctrlExistingBm.dispose();
});
