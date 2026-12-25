'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const storageUi = require('../src/renderer/session-storage-ui.js');
const insightsMod = require('../src/renderer/insights-and-views.js');

function matchesSingleSelector(node, rawSel) {
  if (!node || node.nodeType !== 1) return false;
  const sel = String(rawSel || '').trim();
  if (!sel) return false;
  if (sel === '*') return true;
  let rest = sel;
  const tagMatch = rest.match(/^([a-zA-Z0-9_-]+)/);
  if (tagMatch) {
    if (String(node.tagName || '').toLowerCase() !== tagMatch[1].toLowerCase()) return false;
    rest = rest.slice(tagMatch[0].length);
  }
  while (rest.length > 0) {
    if (rest[0] === '#') {
      const m = rest.match(/^#([a-zA-Z0-9_-]+)/);
      if (!m || node.id !== m[1]) return false;
      rest = rest.slice(m[0].length);
      continue;
    }
    if (rest[0] === '.') {
      const m = rest.match(/^\.([a-zA-Z0-9_-]+)/);
      if (!m || !node.classList?.contains(m[1])) return false;
      rest = rest.slice(m[0].length);
      continue;
    }
    if (rest[0] === '[') {
      const m = rest.match(/^\[([a-zA-Z0-9_-]+)(?:(\^=|=)["']?([^"'\]]*)["']?)?\]/);
      if (!m) return false;
      const attrName = m[1];
      const op = m[2] || '';
      const attrVal = m[3];
      const cur = node.getAttribute(attrName);
      if (!op) {
        if (cur === null || cur === undefined) return false;
      } else if (op === '=') {
        if (cur !== attrVal) return false;
      } else if (op === '^=') {
        if (typeof cur !== 'string' || !cur.startsWith(attrVal)) return false;
      }
      rest = rest.slice(m[0].length);
      continue;
    }
    return false;
  }
  return true;
}

function matchesCompoundSelector(node, selector) {
  const parts = String(selector || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return false;
  if (!matchesSingleSelector(node, parts[parts.length - 1])) return false;
  let cur = node.parentElement || node.parentNode || null;
  for (let i = parts.length - 2; i >= 0; i--) {
    let found = false;
    while (cur && cur.nodeType === 1) {
      if (matchesSingleSelector(cur, parts[i])) {
        found = true;
        cur = cur.parentElement || cur.parentNode || null;
        break;
      }
      cur = cur.parentElement || cur.parentNode || null;
    }
    if (!found) return false;
  }
  return true;
}

function matchesSelectorList(node, selector) {
  return String(selector || '')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean)
    .some(sel => matchesCompoundSelector(node, sel));
}

function parseMiniHtml(doc, html) {
  const root = [];
  const stack = [{ children: root }];
  const voidTags = new Set(['input', 'img', 'br', 'hr', 'meta', 'link', 'path', 'circle', 'line', 'rect', 'stop']);
  const tokenRe = /<\/([a-zA-Z0-9_-]+)\s*>|<([a-zA-Z0-9_-]+)([^>]*?)(\/?)>|([^<]+)/g;
  let m;
  while ((m = tokenRe.exec(String(html || ''))) !== null) {
    if (m[1]) {
      const closeTag = m[1].toLowerCase();
      for (let i = stack.length - 1; i >= 1; i--) {
        if (String(stack[i].tagName || '').toLowerCase() === closeTag) {
          stack.length = i;
          break;
        }
      }
      continue;
    }
    if (m[2]) {
      const tag = m[2];
      const attrRaw = m[3] || '';
      const selfClosing = m[4] === '/' || voidTags.has(tag.toLowerCase());
      const el = doc.createElement(tag);
      const attrRe = /([a-zA-Z0-9_:@.-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
      let am;
      while ((am = attrRe.exec(attrRaw)) !== null) {
        const k = am[1];
        const v = am[2] !== undefined ? am[2] : (am[3] !== undefined ? am[3] : (am[4] !== undefined ? am[4] : ''));
        el.setAttribute(k, v);
      }
      const parent = stack[stack.length - 1];
      if (parent.appendChild) parent.appendChild(el);
      else parent.children.push(el);
      if (!selfClosing) stack.push(el);
      continue;
    }
    if (m[5]) {
      const text = m[5];
      if (text) {
        const parent = stack[stack.length - 1];
        if (parent.nodeType === 1) {
          parent._textChunks.push(text);
        }
      }
    }
  }
  return root;
}

function createFakeCanvasContext() {
  const ops = [];
  return {
    ops,
    fillStyle: '',
    strokeStyle: '',
    globalAlpha: 1,
    lineWidth: 1,
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    lineJoin: 'miter',
    lineCap: 'butt',
    clearRect() {},
    fillRect(...a) { ops.push(['fillRect', ...a]); },
    strokeRect(...a) { ops.push(['strokeRect', ...a]); },
    fillText() {},
    beginPath() {},
    moveTo() {},
    lineTo() {},
    arc() {},
    rect() {},
    roundRect(...a) { ops.push(['roundRect', ...a]); },
    clip() {},
    fill() { ops.push(['fill']); },
    stroke() { ops.push(['stroke']); },
    save() {},
    restore() {},
    setLineDash() {}
  };
}

function createRichDom(winOverrides = {}) {
  const listenersByDoc = new Map();

  class FakeClassList {
    constructor(el) {
      this.el = el;
      this.set = new Set();
    }
    syncFromString(str) {
      this.set = new Set(String(str || '').split(/\s+/).filter(Boolean));
    }
    add(...names) {
      for (const n of names) if (n) this.set.add(n);
      this.el._className = Array.from(this.set).join(' ');
    }
    remove(...names) {
      for (const n of names) this.set.delete(n);
      this.el._className = Array.from(this.set).join(' ');
    }
    toggle(name, force) {
      if (force === true) { this.add(name); return true; }
      if (force === false) { this.remove(name); return false; }
      if (this.set.has(name)) { this.remove(name); return false; }
      this.add(name);
      return true;
    }
    contains(name) {
      return this.set.has(name);
    }
  }

  class FakeElement {
    constructor(tagName, ownerDocument) {
      this.nodeType = 1;
      this.tagName = String(tagName || 'div').toUpperCase();
      this.ownerDocument = ownerDocument;
      this.parentElement = null;
      this.parentNode = null;
      this.children = [];
      this.attrs = new Map();
      this.listeners = new Map();
      this.classList = new FakeClassList(this);
      this._className = '';
      this._textChunks = [];
      this._innerHTML = '';
      this.disabled = false;
      this.checked = false;
      this.hidden = false;
      this.value = '';
      this._type = '';
      this.title = '';
      this.clientWidth = 420;
      this.clientHeight = 168;
      this.width = 420;
      this.height = 168;
      this.scrollTop = 0;
      this._rect = { left: 0, top: 0, right: 420, bottom: 168, width: 420, height: 168 };
      const styleBacking = {};
      this.style = new Proxy(styleBacking, {
        get(target, prop) {
          if (prop === 'setProperty') return (k, v) => { target[k] = String(v); };
          if (prop === 'getPropertyValue') return (k) => target[k] || '';
          if (prop === 'removeProperty') return (k) => { delete target[k]; };
          return target[prop] ?? '';
        },
        set(target, prop, value) {
          target[prop] = value;
          return true;
        }
      });
      this.dataset = new Proxy({}, {
        get: (_, prop) => {
          const attr = 'data-' + String(prop).replace(/[A-Z]/g, ch => '-' + ch.toLowerCase());
          const val = this.attrs.get(attr);
          return val === undefined ? undefined : val;
        },
        set: (_, prop, value) => {
          const attr = 'data-' + String(prop).replace(/[A-Z]/g, ch => '-' + ch.toLowerCase());
          this.setAttribute(attr, String(value));
          return true;
        }
      });
    }

    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === this.ownerDocument.documentElement || cur === this.ownerDocument) return true;
        cur = cur.parentElement || cur.parentNode || cur.host || null;
      }
      return false;
    }

    attachShadow() {
      const sr = new FakeElement('#shadow-root', this.ownerDocument);
      sr.nodeType = 11;
      sr.host = this;
      sr.activeElement = null;
      this.shadowRoot = sr;
      return sr;
    }

    get firstChild() { return this.children[0] || null; }
    get firstElementChild() { return this.children[0] || null; }
    get childNodes() { return this.children; }

    get nextElementSibling() {
      const p = this.parentElement || this.parentNode;
      if (!p || !Array.isArray(p.children)) return null;
      const idx = p.children.indexOf(this);
      return idx >= 0 ? (p.children[idx + 1] || null) : null;
    }

    get id() { return this.attrs.get('id') || ''; }
    set id(v) { this.setAttribute('id', String(v || '')); }

    get type() { return this._type; }
    set type(v) {
      this._type = String(v || '');
      this.attrs.set('type', this._type);
    }

    get className() { return this._className; }
    set className(v) {
      this._className = String(v || '');
      this.classList.syncFromString(this._className);
      this.attrs.set('class', this._className);
    }

    get textContent() {
      if (this.children.length === 0) return this._textChunks.join('');
      return this._textChunks.join('') + this.children.map(c => c.textContent).join('');
    }
    set textContent(v) {
      this.children = [];
      this._textChunks = [String(v ?? '')];
      this._innerHTML = String(v ?? '');
    }

    get innerHTML() { return this._innerHTML; }
    set innerHTML(v) {
      this._innerHTML = String(v || '');
      this.children = [];
      this._textChunks = [];
      const nodes = parseMiniHtml(this.ownerDocument, this._innerHTML);
      for (const n of nodes) this.appendChild(n);
    }

    get ariaPressed() { return this.getAttribute('aria-pressed'); }

    getBoundingClientRect() { return this._rect; }

    getContext(kind) {
      if (kind === '2d') {
        if (!this._ctx2d) this._ctx2d = createFakeCanvasContext();
        return this._ctx2d;
      }
      return null;
    }

    getRootNode() { return this.ownerDocument; }

    setAttribute(name, value) {
      const k = String(name);
      const v = String(value);
      this.attrs.set(k, v);
      if (k === 'class') {
        this._className = v;
        this.classList.syncFromString(v);
      } else if (k === 'hidden') {
        this.hidden = true;
      } else if (k === 'value') {
        this.value = v;
      } else if (k === 'type') {
        this._type = v;
      } else if (k === 'disabled') {
        this.disabled = true;
      }
    }

    getAttribute(name) {
      const k = String(name);
      if (k === 'hidden' && this.hidden) return '';
      return this.attrs.has(k) ? this.attrs.get(k) : null;
    }

    hasAttribute(name) {
      return this.getAttribute(name) !== null;
    }

    removeAttribute(name) {
      const k = String(name);
      this.attrs.delete(k);
      if (k === 'hidden') this.hidden = false;
      if (k === 'disabled') this.disabled = false;
    }

    toggleAttribute(name, force) {
      const exists = this.hasAttribute(name);
      const want = force === undefined ? !exists : Boolean(force);
      if (want) this.setAttribute(name, '');
      else this.removeAttribute(name);
      return want;
    }

    appendChild(child) {
      if (!child) return child;
      if (child.parentElement) child.parentElement.removeChild(child);
      child.parentElement = this;
      child.parentNode = this;
      this.children.push(child);
      return child;
    }

    insertBefore(newNode, refNode) {
      if (!refNode) return this.appendChild(newNode);
      const idx = this.children.indexOf(refNode);
      if (idx < 0) return this.appendChild(newNode);
      if (newNode.parentElement) newNode.parentElement.removeChild(newNode);
      newNode.parentElement = this;
      newNode.parentNode = this;
      this.children.splice(idx, 0, newNode);
      return newNode;
    }

    removeChild(child) {
      const idx = this.children.indexOf(child);
      if (idx >= 0) {
        this.children.splice(idx, 1);
        child.parentElement = null;
        child.parentNode = null;
      }
      return child;
    }

    replaceChildren(...nodes) {
      for (const c of this.children) {
        c.parentElement = null;
        c.parentNode = null;
      }
      this.children = [];
      this._textChunks = [];
      for (const n of nodes) {
        if (n && typeof n === 'object') this.appendChild(n);
      }
    }

    remove() {
      if (this.parentElement) this.parentElement.removeChild(this);
    }

    contains(target) {
      let cur = target;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentElement || cur.parentNode || null;
      }
      return false;
    }

    matches(selector) {
      return matchesSelectorList(this, selector);
    }

    closest(selector) {
      let cur = this;
      while (cur && cur.nodeType === 1) {
        if (matchesSelectorList(cur, selector)) return cur;
        cur = cur.parentElement || cur.parentNode || null;
      }
      return null;
    }

    addEventListener(type, fn, opts) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      const capture = typeof opts === 'boolean' ? opts : Boolean(opts && opts.capture);
      this.listeners.get(type).add({ fn, capture });
    }

    removeEventListener(type, fn, opts) {
      const set = this.listeners.get(type);
      if (!set) return;
      const capture = typeof opts === 'boolean' ? opts : Boolean(opts && opts.capture);
      for (const entry of Array.from(set)) {
        if (entry.fn === fn && entry.capture === capture) set.delete(entry);
      }
    }

    focus() {
      this.ownerDocument.activeElement = this;
      this.dispatchEvent({ type: 'focus', bubbles: false });
    }

    blur() {
      if (this.ownerDocument.activeElement === this) {
        this.ownerDocument.activeElement = this.ownerDocument.body;
      }
      this.dispatchEvent({ type: 'blur', bubbles: false });
    }

    dispatchEvent(event) {
      const ev = { bubbles: true, detail: 1, ...event };
      if (!ev.target) ev.target = this;
      let stopped = false;
      let immediateStopped = false;
      ev.stopPropagation = () => { stopped = true; };
      ev.stopImmediatePropagation = () => { stopped = true; immediateStopped = true; };
      ev.preventDefault = () => { ev.defaultPrevented = true; };
      const path = [];
      let cur = this;
      while (cur) {
        path.push(cur);
        cur = cur.parentElement || cur.parentNode || cur.host || null;
      }
      path.push(this.ownerDocument);
      ev.composedPath = () => path.slice();

      const invokeList = (targetNode, useCapture) => {
        if (targetNode === this.ownerDocument) {
          const list = listenersByDoc.get(ev.type);
          if (!list) return;
          for (const entry of Array.from(list)) {
            if (Boolean(entry.capture) !== useCapture) continue;
            entry.fn(ev);
            if (immediateStopped) return;
          }
          return;
        }
        if (useCapture) {
          const set = targetNode.listeners?.get(ev.type);
          if (set) {
            for (const entry of Array.from(set)) {
              if (!entry.capture) continue;
              entry.fn(ev);
              if (immediateStopped) return;
            }
          }
          return;
        }
        const propHandler = targetNode['on' + ev.type];
        if (typeof propHandler === 'function') propHandler(ev);
        if (immediateStopped) return;
        const set = targetNode.listeners?.get(ev.type);
        if (set) {
          for (const entry of Array.from(set)) {
            if (entry.capture) continue;
            entry.fn(ev);
            if (immediateStopped) return;
          }
        }
      };

      for (let idx = path.length - 1; idx >= 0; idx--) {
        ev.currentTarget = path[idx];
        invokeList(path[idx], true);
        if (stopped) return !ev.defaultPrevented;
      }

      for (const node of path) {
        ev.currentTarget = node;
        invokeList(node, false);
        if (stopped || !ev.bubbles) break;
      }
      return !ev.defaultPrevented;
    }

    click(extra = {}) {
      if (this.disabled) return;
      this.dispatchEvent({ type: 'click', bubbles: true, detail: 1, ...extra });
    }

    fire(type, extra = {}) {
      return this.dispatchEvent({ type, bubbles: type !== 'mouseenter' && type !== 'mouseleave' && type !== 'focus' && type !== 'blur', ...extra });
    }

    querySelector(selector) {
      return this.querySelectorAll(selector)[0] || null;
    }

    querySelectorAll(selector) {
      const out = [];
      const walk = (node) => {
        for (const child of node.children) {
          if (matchesSelectorList(child, selector)) out.push(child);
          walk(child);
        }
      };
      walk(this);
      return out;
    }

    scrollIntoView() {}
    animate() { return { onfinish: null, oncancel: null, cancel() {} }; }
  }

  const doc = {
    nodeType: 9,
    hidden: false,
    visibilityState: 'visible',
    activeElement: null,
    createElement(tag) { return new FakeElement(tag, doc); },
    createElementNS(_, tag) { return new FakeElement(tag, doc); },
    getElementById(id) {
      return doc.documentElement.querySelector(`#${id}`);
    },
    querySelector(sel) { return doc.documentElement.querySelector(sel); },
    querySelectorAll(sel) { return doc.documentElement.querySelectorAll(sel); },
    addEventListener(type, fn, opts) {
      if (!listenersByDoc.has(type)) listenersByDoc.set(type, new Set());
      const capture = typeof opts === 'boolean' ? opts : Boolean(opts && opts.capture);
      listenersByDoc.get(type).add({ fn, capture });
    },
    removeEventListener(type, fn, opts) {
      const set = listenersByDoc.get(type);
      if (!set) return;
      const capture = typeof opts === 'boolean' ? opts : Boolean(opts && opts.capture);
      for (const entry of Array.from(set)) {
        if (entry.fn === fn && entry.capture === capture) set.delete(entry);
      }
    },
    dispatchEvent(event) {
      const ev = { bubbles: false, ...event };
      if (!ev.target) ev.target = doc;
      ev.preventDefault = () => { ev.defaultPrevented = true; };
      ev.stopPropagation = () => {};
      const set = listenersByDoc.get(ev.type);
      if (set) {
        for (const entry of Array.from(set)) entry.fn(ev);
      }
      return !ev.defaultPrevented;
    }
  };

  doc.documentElement = new FakeElement('html', doc);
  doc.head = new FakeElement('head', doc);
  doc.body = new FakeElement('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);
  doc.activeElement = doc.body;

  const storageMap = new Map();
  const localStorage = {
    getItem: (k) => (storageMap.has(String(k)) ? storageMap.get(String(k)) : null),
    setItem: (k, v) => { storageMap.set(String(k), String(v)); },
    removeItem: (k) => { storageMap.delete(String(k)); },
    clear: () => { storageMap.clear(); }
  };

  const win = {
    document: doc,
    localStorage,
    innerWidth: 1280,
    innerHeight: 800,
    devicePixelRatio: 1,
    getComputedStyle: () => ({
      color: '#ececef',
      fontFamily: 'system-ui',
      backgroundColor: '#191919',
      getPropertyValue: () => ''
    }),
    matchMedia: () => ({ matches: false }),
    requestAnimationFrame: (fn) => { fn(); return 1; },
    cancelAnimationFrame: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    ...winOverrides
  };
  doc.defaultView = win;

  return { doc, win, localStorage };
}

test('1. insights-and-views: 侧栏按钮双态关闭、四视图二次点击回 chat、来源分段退回 all、heroTierPill 双态与请求明细收起', () => {
  const { doc, win, localStorage } = createRichDom();

  const sidebar = doc.createElement('aside');
  const navList = doc.createElement('div');
  const newChat = doc.createElement('a');
  newChat.setAttribute('data-testid', 'new-conversation-button');
  newChat.textContent = '新建会话';
  navList.appendChild(newChat);
  const projectsHeaderRow = doc.createElement('div');
  projectsHeaderRow.className = 'flex items-center justify-between';
  const projectsTitle = doc.createElement('button');
  projectsTitle.textContent = '项目列表';
  projectsHeaderRow.appendChild(projectsTitle);
  sidebar.appendChild(navList);
  sidebar.appendChild(projectsHeaderRow);
  doc.body.appendChild(sidebar);

  const today = '2026-12-20';
  const tokenData = {
    todayStr: today,
    dailyMap: {
      [today]: { total: 50000, input: 30000, cache: 15000, output: 5000, steps: 4, sessions: 2 }
    },
    crossSessionInsights: {
      sessionArchives: [
        { cascadeId: 'c-1', title: 'S1', date: today, totalTokens: 30000, costUSD: 0.4, callCount: 2, source: 'desktop' },
        { cascadeId: 'c-2', title: 'S2', date: today, totalTokens: 20000, costUSD: 0.2, callCount: 2, source: 'cli' }
      ]
    }
  };

  const ctrl = insightsMod.createSidebarInsightsHostController({
    document: doc,
    window: win,
    lang: 'zh-CN',
    tokenData,
    accountState: {
      accounts: [{
        email: 'elvis@example.com',
        accountId: 'acc-1',
        accountScopeKey: 'acct_1111222233334444',
        tierKey: 'ultra20',
        tierName: '20x ULTRA',
        isActive: true
      }]
    },
    getPlanStatus: () => ({ tierKey: 'ultra20', tierName: '20x ULTRA', priceMode: 'preset' })
  });

  ctrl.syncMount('zh-CN');
  const mountedBtn = ctrl.getButtonEl() || doc.getElementById(insightsMod.SIDEBAR_INSIGHTS_BTN_ID);
  assert.ok(mountedBtn, '侧栏入口按钮已挂载');

  ctrl.openContextDetails();
  assert.equal(ctrl.getState().active, true);

  const fullPage = doc.getElementById(insightsMod.INSIGHTS_FULLPAGE_ID);
  const fullDesktopBtn = fullPage.querySelector('.ag-ci-source-seg [data-source="desktop"]');
  const fullAllBtn = fullPage.querySelector('.ag-ci-source-seg [data-source="all"]');
  const fullCliBtn = fullPage.querySelector('.ag-ci-source-seg [data-source="cli"]');
  assert.ok(fullDesktopBtn && fullAllBtn && fullCliBtn);

  fullDesktopBtn.click();
  assert.equal(fullDesktopBtn.getAttribute('aria-pressed'), 'true');
  assert.equal(fullAllBtn.getAttribute('aria-pressed'), 'false');
  fullDesktopBtn.click();
  assert.equal(fullDesktopBtn.getAttribute('aria-pressed'), 'false');
  assert.equal(fullAllBtn.getAttribute('aria-pressed'), 'true');

  fullCliBtn.click();
  assert.equal(fullCliBtn.getAttribute('aria-pressed'), 'true');
  fullCliBtn.click();
  assert.equal(fullCliBtn.getAttribute('aria-pressed'), 'false');
  assert.equal(fullAllBtn.getAttribute('aria-pressed'), 'true');

  mountedBtn.click();
  assert.equal(ctrl.getState().active, false, '汇总页打开时点击侧栏按钮应关闭汇总页');

  ctrl.openProfileHome({ subtab: 'tokens' });
  assert.equal(ctrl.getState().profileActive, true);

  const profileEl = doc.getElementById(insightsMod.PROFILE_HOME_PAGE_ID);
  const phDesktopBtn = profileEl.querySelector('[data-om-ph-source="desktop"]');
  const phCliBtn = profileEl.querySelector('[data-om-ph-source="cli"]');
  const phAllBtn = profileEl.querySelector('[data-om-ph-source="all"]');
  phDesktopBtn.click();
  assert.equal(phDesktopBtn.getAttribute('aria-pressed'), 'true');
  phDesktopBtn.click();
  assert.equal(phDesktopBtn.getAttribute('aria-pressed'), 'false');
  assert.equal(phAllBtn.getAttribute('aria-pressed'), 'true');
  phCliBtn.click();
  assert.equal(phCliBtn.getAttribute('aria-pressed'), 'true');
  phCliBtn.click();
  assert.equal(phAllBtn.getAttribute('aria-pressed'), 'true');

  const heroPill = profileEl.querySelector('[data-om-ph-hero-tier-badge="true"]');
  assert.ok(heroPill);
  assert.equal(heroPill.getAttribute('aria-pressed'), 'false');
  heroPill.click();
  assert.equal(ctrl.getState().profileSubtab, 'plan');
  assert.equal(heroPill.getAttribute('aria-pressed'), 'true');
  heroPill.click();
  assert.equal(ctrl.getState().profileSubtab, 'tokens');
  assert.equal(heroPill.getAttribute('aria-pressed'), 'false');

  mountedBtn.click();
  assert.equal(ctrl.getState().profileActive, false, '个人主页打开时点击侧栏按钮应直接关闭个人主页切回原生对话');
  assert.equal(ctrl.getState().active, false);

  ctrl.destroy();

  const viewChanges = [];
  const fourViews = insightsMod.createSessionFourViewsController({
    document: doc,
    localStorage,
    lang: 'zh-CN',
    onViewChange: (info) => viewChanges.push(info)
  });
  const switcherHost = doc.createElement('div');
  doc.body.appendChild(switcherHost);
  fourViews.mountSwitcher(switcherHost, 'pane-1');

  const traceTab = switcherHost.querySelector('[data-view-key="trace"]');
  const squadTab = switcherHost.querySelector('[data-view-key="squad"]');
  const chatTab = switcherHost.querySelector('[data-view-key="chat"]');

  traceTab.click();
  assert.equal(fourViews.getView('pane-1'), 'trace');
  assert.equal(traceTab.getAttribute('aria-selected'), 'true');

  traceTab.click();
  assert.equal(fourViews.getView('pane-1'), 'chat', '默认开启二次点击退回 chat');
  assert.equal(chatTab.getAttribute('aria-selected'), 'true');
  assert.equal(traceTab.getAttribute('aria-selected'), 'false');

  localStorage.setItem('ag_second_click_toggle_dismiss_enabled', 'false');
  squadTab.click();
  assert.equal(fourViews.getView('pane-1'), 'squad');
  squadTab.click();
  assert.equal(fourViews.getView('pane-1'), 'squad', '开关设为 false 时二次点击不退回 chat');

  localStorage.setItem('ag_second_click_toggle_dismiss_enabled', 'true');
  squadTab.click();
  assert.equal(fourViews.getView('pane-1'), 'chat');

  const reqBox = insightsMod.buildSessionRequestDetail(doc, {
    sessionCalls: [
      { stepIndex: 1, modelLabel: 'Gemini', totalTokens: 4000, inputTokens: 3000, cacheReadTokens: 1000, durationSec: 2.1 },
      { stepIndex: 2, modelLabel: 'Claude', totalTokens: 6000, inputTokens: 4000, cacheReadTokens: 2000, durationSec: 3.4 }
    ],
    contextByStep: [
      { stepIndex: 1, usedTokens: 4000, maxTokens: 20000, groups: [{ label: 'Messages', tokens: 4000 }] }
    ]
  }, {});
  const rows = reqBox.querySelectorAll('.ag-ci-sess-req-item');
  const detailHost = reqBox.querySelector('[data-om-ci-session-req-detail="true"]');
  assert.equal(rows.length, 2);
  assert.equal(rows[1].getAttribute('aria-pressed'), 'true');
  assert.equal(detailHost.hidden, false);

  rows[1].click();
  assert.equal(rows[1].getAttribute('aria-pressed'), 'false', '二次点击同一调用行应取消选中');
  assert.equal(rows[0].getAttribute('aria-pressed'), 'false');
  assert.equal(detailHost.hidden, true, '取消选中后应收起 detailHost');
  assert.equal(detailHost.children.length, 0);

  rows[0].click();
  assert.equal(rows[0].getAttribute('aria-pressed'), 'true');
  assert.equal(detailHost.hidden, false);
  rows[0].click();
  assert.equal(rows[0].getAttribute('aria-pressed'), 'false');
  assert.equal(detailHost.hidden, true);
});

test('2. quota-activity: .om-qa-hit-rect 实装 pinnedIdx 锁定、鼠标移开不消失、二次点击与 Escape 解锁并同步 aria-pressed', () => {
  const { doc, win } = createRichDom();
  const qaSrc = fs.readFileSync(path.join(ROOT, 'src/renderer/quota-activity.js'), 'utf8');

  const wrap = doc.createElement('div');
  doc.body.appendChild(wrap);
  const pad2 = n => String(n).padStart(2, '0');
  const formatYmd = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  const parseYmd = (s) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ''));
    return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
  };
  const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

  const sandbox = {
    window: win,
    document: doc,
    localStorage: win.localStorage,
    globalThis: null,
    console,
    Math,
    Date,
    Number,
    String,
    Array,
    Object,
    Set,
    Map,
    WeakSet,
    Promise,
    CustomEvent: class CustomEvent { constructor(type, opts) { this.type = type; this.detail = opts?.detail; } },
    omHmParseYmd: parseYmd,
    omHmFormatYmd: formatYmd,
    omHmAddDays: addDays,
    omHmShortTok: (n) => String(n),
    omHmMonotoneSplinePath: (pts) => pts.map((p, idx) => `${idx ? 'L' : 'M'}${p.x} ${p.y}`).join(' '),
    __AG_T_FOR_LANG__: (_lang, key) => key.split('.').pop()
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(qaSrc, sandbox);

  const st = {
    lang: 'zh-CN',
    range: 'day',
    subviews: { day: 'daily_slots_line' },
    disposed: false,
    opts: { todayStr: '2026-12-20', navState: { activityMetric: 'tokens' } },
    data: {
      todayStr: '2026-12-20',
      dailyMap: {
        '2026-12-20': { total: 4000, slots: [1000, 1200, 800, 1000] },
        '2026-12-19': { total: 3000, slots: [600, 900, 700, 800] }
      },
      quotaLedger: {
        pools: [],
        byPool: {},
        tokenStartDayYmd: '2026-12-10',
        tokenEndDayYmd: '2026-12-20',
        tokenSlots: {
          '2026-12-20': [1000, 1200, 800, 1000],
          '2026-12-19': [600, 900, 700, 800]
        }
      }
    }
  };

  const qa = sandbox.omCreateQuotaActivity({
    doc,
    wrap,
    st,
    renderAll: () => {},
    notifyNavState: () => {},
    createSvgNode: (tag, attrs) => {
      const el = doc.createElementNS('http://www.w3.org/2000/svg', tag);
      for (const [k, v] of Object.entries(attrs || {})) el.setAttribute(k, String(v));
      return el;
    }
  });

  const host = doc.createElement('div');
  wrap.appendChild(host);
  qa.drawLines(host, {
    today: parseYmd('2026-12-20'),
    todayKey: '2026-12-20',
    firstStr: '2026-12-01'
  }, false);

  const tooltip = host.querySelector('[data-qa-tooltip="true"]');
  const cross = host.querySelector('[data-qa-crosshair="true"]');
  const stage = host.querySelector('[data-qa-chart-stage="true"]');
  const slot0 = host.querySelector('[data-qa-inspect="0"]');
  const slot2 = host.querySelector('[data-qa-inspect="2"]');

  assert.equal(slot2.getAttribute('role'), 'button');
  assert.equal(slot2.getAttribute('aria-pressed'), 'false');

  slot2.click();
  assert.equal(tooltip.classList.contains('is-visible'), true);
  assert.equal(tooltip.classList.contains('is-pinned'), true);
  assert.equal(cross.classList.contains('is-pinned'), true);
  assert.equal(tooltip.getAttribute('data-pinned'), 'true');
  assert.equal(host.querySelector('[data-qa-pinned-badge="true"]').hidden, false);
  assert.equal(slot2.getAttribute('aria-pressed'), 'true');
  assert.equal(slot0.getAttribute('aria-pressed'), 'false');

  slot0.fire('mouseenter');
  assert.equal(tooltip.getAttribute('data-active-idx'), '2', '锁定时悬停其他点不覆盖锁定浮窗');
  stage.fire('mouseleave');
  assert.equal(tooltip.classList.contains('is-visible'), true, '锁定时鼠标移开图表浮窗不消失');
  assert.equal(tooltip.getAttribute('data-pinned'), 'true');

  slot2.click();
  assert.equal(tooltip.classList.contains('is-visible'), false, '原处二次点击解除锁定并关闭浮窗');
  assert.equal(tooltip.getAttribute('data-pinned'), 'false');
  assert.equal(slot2.getAttribute('aria-pressed'), 'false');

  slot0.fire('keydown', { key: 'Enter' });
  assert.equal(tooltip.classList.contains('is-visible'), true);
  assert.equal(tooltip.getAttribute('data-pinned'), 'true');
  assert.equal(slot0.getAttribute('aria-pressed'), 'true');

  slot0.fire('keydown', { key: ' ' });
  assert.equal(tooltip.classList.contains('is-visible'), false, '空格键再次按下应解除锁定');
  assert.equal(slot0.getAttribute('aria-pressed'), 'false');

  slot0.fire('keydown', { key: 'Enter' });
  assert.equal(tooltip.getAttribute('data-pinned'), 'true');
  slot0.fire('keydown', { key: 'Escape' });
  assert.equal(tooltip.classList.contains('is-visible'), false, 'Escape 应解除锁定并关闭浮窗');
  assert.equal(slot0.getAttribute('aria-pressed'), 'false');

  qa.destroy();
});

test('3. cross-session-insights: 工作区胶囊二次点击退回 all 同步 aria-pressed，归档卡片支持键盘 Enter/Space Toggle', () => {
  const { doc, win } = createRichDom();
  const csiSrc = fs.readFileSync(path.join(ROOT, 'src/renderer/cross-session-insights.js'), 'utf8');

  const sec = doc.createElement('section');
  sec.id = 'cross-session-insights-section';
  const ids = [
    'csi-date-filter-pill', 'btn-csi-clear-date', 'csi-summary-pills',
    'csi-7d-chart-svg', 'csi-top-tools', 'csi-top-commands',
    'csi-top-skills', 'csi-workspace-filters', 'csi-archive-sorts', 'csi-archive-list'
  ];
  const byId = new Map([[sec.id, sec]]);
  for (const id of ids) {
    const n = doc.createElement(id.endsWith('svg') ? 'svg' : 'div');
    n.id = id;
    sec.appendChild(n);
    byId.set(id, n);
  }
  doc.body.appendChild(sec);

  const csiState = {
    lang: 'zh-CN',
    theme: 'dark',
    csiSelectedDate: null,
    csiWorkspaceFilter: 'all',
    csiSortBy: 'recent',
    csiSearchQuery: ''
  };
  const sandbox = {
    window: win,
    document: doc,
    globalThis: null,
    console,
    Math,
    Number,
    String,
    Array,
    Object,
    Set,
    Map,
    state: csiState,
    currentPanelLanguage: 'zh-CN',
    el: (id) => byId.get(id) || null,
    t: (k) => k,
    short: (n) => String(n),
    createSvgEl: (tag, attrs) => {
      const node = doc.createElementNS('http://www.w3.org/2000/svg', tag);
      for (const [k, v] of Object.entries(attrs || {})) node.setAttribute(k, String(v));
      return node;
    },
    ANTIGRAVITY_TOKEN_DATA: {
      dailyMap: { '2026-12-20': { total: 5000, input: 3000, cache: 1000, output: 1000, steps: 2 } },
      crossSessionInsights: {
        dailyInsights: { '2026-12-20': { tokens: 5000, costUSD: 0.12, calls: 2, sessions: 2 } },
        topTools: [],
        topCommands: [],
        topSkills: [],
        sessionArchives: [
          { cascadeId: 'arch-1', title: 'Alpha', date: '2026-12-20', workspaceTag: 'repo-a', totalTokens: 3000, costUSD: 0.08, callCount: 2, updatedAt: 20 },
          { cascadeId: 'arch-2', title: 'Beta', date: '2026-12-20', workspaceTag: 'repo-b', totalTokens: 2000, costUSD: 0.04, callCount: 1, updatedAt: 10 }
        ]
      }
    }
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(csiSrc, sandbox);

  sandbox.renderCrossSessionInsightsSection();
  const wsHost = byId.get('csi-workspace-filters');
  const btnAll = wsHost.querySelector('[data-csi-ws="all"]');
  const btnRepoA = wsHost.querySelector('[data-csi-ws="repo-a"]');
  assert.equal(btnAll.getAttribute('aria-pressed'), 'true');
  assert.equal(btnRepoA.getAttribute('aria-pressed'), 'false');

  btnRepoA.click();
  assert.equal(csiState.csiWorkspaceFilter, 'repo-a');
  assert.equal(wsHost.querySelector('[data-csi-ws="repo-a"]').getAttribute('aria-pressed'), 'true');
  assert.equal(wsHost.querySelector('[data-csi-ws="all"]').getAttribute('aria-pressed'), 'false');
  assert.equal(byId.get('csi-archive-list').querySelectorAll('.csi-archive-card').length, 1);

  wsHost.querySelector('[data-csi-ws="repo-a"]').click();
  assert.equal(csiState.csiWorkspaceFilter, 'all', '二次点击已激活工作区胶囊应退回 all');
  assert.equal(wsHost.querySelector('[data-csi-ws="all"]').getAttribute('aria-pressed'), 'true');
  assert.equal(byId.get('csi-archive-list').querySelectorAll('.csi-archive-card').length, 2);

  const firstCard = byId.get('csi-archive-list').querySelector('.csi-archive-card');
  const detail = firstCard.querySelector('.csi-archive-detail');
  assert.equal(firstCard.getAttribute('tabindex'), '0');
  assert.equal(firstCard.getAttribute('role'), 'button');
  assert.equal(firstCard.getAttribute('aria-expanded'), 'false');
  assert.equal(detail.hidden, true);

  firstCard.fire('keydown', { key: 'Enter' });
  assert.equal(firstCard.getAttribute('aria-expanded'), 'true');
  assert.equal(firstCard.classList.contains('is-expanded'), true);
  assert.equal(detail.hidden, false);

  firstCard.fire('keydown', { key: ' ' });
  assert.equal(firstCard.getAttribute('aria-expanded'), 'false');
  assert.equal(firstCard.classList.contains('is-expanded'), false);
  assert.equal(detail.hidden, true);
});

test('4. usage-billing-center: drawBalance 点击与 Enter/Space 锁定及二次点击解锁，legend 按钮实时同步 aria-pressed', () => {
  const { doc, win } = createRichDom();
  const billingSrc = fs.readFileSync(path.join(ROOT, 'src/renderer/usage-billing-center.js'), 'utf8');
  const sandbox = {
    window: win,
    document: doc,
    globalThis: null,
    console,
    Math,
    Date,
    Number,
    String,
    Array,
    Object,
    Set,
    Map,
    Intl,
    Promise,
    CSS: { escape: (s) => String(s) },
    getComputedStyle: win.getComputedStyle,
    matchMedia: win.matchMedia,
    requestAnimationFrame: win.requestAnimationFrame,
    cancelAnimationFrame: win.cancelAnimationFrame,
    ResizeObserver: class ResizeObserver { observe() {} disconnect() {} },
    setTimeout,
    clearTimeout,
    setInterval: (fn, ms) => { const id = setInterval(fn, ms); id?.unref?.(); return id; },
    clearInterval
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(billingSrc, sandbox);

  const now = Date.UTC(2026, 11, 20, 12, 0, 0);
  const hour = 3600000;
  const acctScope = 'acct_aaaabbbbccccdddd';
  const rawCalls = [
    [now - 4 * hour, 0, 1, 2, 3, 4, 1, 1000, 5000, 2000, 0.25, 0, 2, [2, 1, 0, 0], 80, 5],
    [now - 2 * hour, 0, 1, 6, 3, 4, 0, 500, 3000, 1000, 0.15, 0, 6, [1, 0, 0, 0], 95, 5],
    [now - 26 * hour, 0, 1, 2, 3, 4, 1, 800, 4000, 1500, 0.2, 0, 2, [1, 0, 0, 0], 85, 5]
  ];
  const labels = [acctScope, 'sess-1', 'Gemini 3', 'high', 'shared_gemini_main', 'chat', 'Claude 4'];

  const center = sandbox.createUsageBillingCenter({
    t: (k) => k,
    locale: () => 'zh-CN',
    now: () => now,
    storage: win.localStorage,
    read: () => ({
      scope: acctScope,
      accounts: [{ isActive: true, accountScopeKey: acctScope, email: 'elvis@example.com' }],
      plan: { tierName: 'Pro', officialPriceMonthly: 20 },
      snapshot: {
        fetchedAtMs: now,
        pools: [{
          poolKey: 'shared_gemini_main',
          buckets: [{
            windowKey: '5h',
            remainingFraction: 0.72,
            resetAtMs: now + 2 * hour
          }]
        }]
      },
      quotaLedger: {
        ok: true,
        accountScopeKey: acctScope,
        rawTimelineByWindow: {
          '5h': {
            shared_gemini_main: {
              snapshots: [
                { ts: now - 2.5 * hour, pct: 92, resetAtMs: now + 2 * hour },
                { ts: now - 1.5 * hour, pct: 84, resetAtMs: now + 2 * hour },
                { ts: now - 0.5 * hour, pct: 72, resetAtMs: now + 2 * hour }
              ]
            }
          }
        },
        byPool: {
          shared_gemini_main: {
            recentSnapshots: [
              { ts: now - 2.5 * hour, remainingPct: 92 },
              { ts: now - 1.5 * hour, remainingPct: 84 },
              { ts: now - 0.5 * hour, remainingPct: 72 }
            ]
          }
        }
      },
      intervals: [],
      raw: {
        usageBilling: { labels, calls: rawCalls, titles: { 'sess-1': 'Billing Test' } }
      }
    })
  });

  const host = doc.createElement('div');
  doc.body.appendChild(host);
  const mounted = center.mount(host, { account: acctScope });
  const sr = host.shadowRoot || host;

  const bhCanvas = sr.querySelector('.bh-canvas');
  assert.ok(bhCanvas && bhCanvas.pg && bhCanvas.pg.bars.length > 0);
  const valEl = sr.querySelector('.bh-v');
  const defaultReadout = valEl.textContent;

  const validIdx = bhCanvas.pg.bars.findIndex(b => b.pct != null && Math.round(b.pct) !== 72);
  assert.ok(validIdx >= 0, '存在可点击的有效余额柱');
  const targetBar = bhCanvas.pg.bars[validIdx];
  const clickX = (targetBar.x + targetBar.w / 2) * bhCanvas._rect.width / bhCanvas.width;

  bhCanvas.fire('click', { clientX: clickX, clientY: 40 });
  assert.equal(bhCanvas.pg.selected, validIdx, '首次点击余额柱应锁定 selected');
  assert.ok(bhCanvas.pg.selBox, '锁定态应绘制选中框 selBox');
  const lockedReadout = valEl.textContent;
  assert.notEqual(lockedReadout, defaultReadout);

  bhCanvas.fire('pointerleave');
  assert.equal(bhCanvas.pg.selected, validIdx, '移出画布后仍保持选中锁定');
  assert.equal(valEl.textContent, lockedReadout, '移出画布后读数不丢失');

  bhCanvas.fire('click', { clientX: clickX, clientY: 40 });
  assert.equal(bhCanvas.pg.selected, -1, '原处二次点击同一余额柱应解锁');
  assert.equal(bhCanvas.pg.selBox, null);
  assert.equal(valEl.textContent, defaultReadout, '解锁后应立即恢复默认读数');

  bhCanvas.fire('keydown', { key: 'ArrowLeft' });
  bhCanvas.fire('keydown', { key: 'Enter' });
  assert.ok(bhCanvas.pg.selected >= 0, 'Enter 键应锁定当前余额柱');
  bhCanvas.fire('keydown', { key: ' ' });
  assert.equal(bhCanvas.pg.selected, -1, '空格键原处二次按下应解锁');
  assert.equal(valEl.textContent, defaultReadout);

  bhCanvas.fire('keydown', { key: 'Enter' });
  assert.ok(bhCanvas.pg.selected >= 0);
  bhCanvas.fire('keydown', { key: 'Escape' });
  assert.equal(bhCanvas.pg.selected, -1, 'Escape 应重置 selected 为 -1');
  assert.equal(valEl.textContent, defaultReadout);

  const analyticsTab = sr.querySelector('[data-action="tab:analytics"]');
  assert.ok(analyticsTab);
  analyticsTab.click();

  const legendBtns = sr.querySelectorAll('[data-action^="legend:"]');
  assert.ok(legendBtns.length >= 2);
  assert.equal(legendBtns[0].getAttribute('aria-pressed'), 'true');

  legendBtns[0].click({ detail: 0 });
  assert.equal(sr.querySelector('[data-action="legend:0"]').getAttribute('aria-pressed'), 'false', '键盘点击图例立即同步 aria-pressed=false');
  sr.querySelector('[data-action="legend:0"]').click({ detail: 0 });
  assert.equal(sr.querySelector('[data-action="legend:0"]').getAttribute('aria-pressed'), 'true', '二次点击图例立即同步 aria-pressed=true');

  sr.querySelector('[data-action="legend:0"]').click({ detail: 1 });
  assert.equal(sr.querySelector('[data-action="legend:0"]').getAttribute('aria-pressed'), 'false', '鼠标单击图例应即时同步 aria-pressed');

  mounted.destroy();
});

test('5. model-speed-compare: 非按钮 [data-series] 聚光灯双态与防误触、standing-row 键盘与 aria-pressed、Arena field 模式对决格双态', () => {
  const { doc, win } = createRichDom();
  const mscSrc = fs.readFileSync(path.join(ROOT, 'src/renderer/model-speed-compare.js'), 'utf8');
  const sandbox = {
    window: win,
    document: doc,
    globalThis: null,
    console,
    Math,
    Date,
    Number,
    String,
    Array,
    Object,
    Set,
    Map,
    Promise,
    setTimeout,
    clearTimeout,
    getComputedStyle: win.getComputedStyle
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(mscSrc, sandbox);

  const specs = [
    { name: 'Gemini 4 Neon (High)', key: 'gemini-4-neon', effort: 'High', baseTps: 185, baseTtft: 1.4, baseCost: 0.0018 },
    { name: 'Gemini 4 Carbon (High)', key: 'gemini-4-carbon', effort: 'High', baseTps: 120, baseTtft: 0.9, baseCost: 0.0009 },
    { name: 'Claude Sonnet 4.6 (High)', key: 'claude-sonnet-4.6', effort: 'High', baseTps: 145, baseTtft: 1.8, baseCost: 0.0031 }
  ];
  const records = [];
  let seq = 0;
  for (const sp of specs) {
    for (let i = 0; i < 12; i++) {
      const jitter = ((i % 5) - 2) * 0.06;
      const streamingTps = Number((sp.baseTps * (1 + jitter)).toFixed(1));
      const ttftSec = Number((sp.baseTtft * (1 + jitter * 0.4)).toFixed(2));
      const outTok = 500 + (i % 4) * 200;
      const streamingSec = Number((outTok / streamingTps).toFixed(3));
      const durationSec = Number((ttftSec + streamingSec).toFixed(3));
      records.push({
        callId: `r-${++seq}`,
        source: 'desktop',
        accountScopeKey: 'acct_main',
        model: sp.name,
        modelKey: sp.key,
        modelLabel: sp.name,
        effort: sp.effort,
        date: `2026-12-${String(10 + (i % 10)).padStart(2, '0')}`,
        timestamp: Date.parse(`2026-12-${String(10 + (i % 10)).padStart(2, '0')}T10:${String(i).padStart(2, '0')}:00Z`),
        inputTokens: 2000 + i * 5000,
        contextWindowTokens: 8000 + i * 16000,
        cacheReadTokens: 4000,
        outputTokens: outTok,
        responseTokens: outTok,
        thinkingTokens: 80,
        ttftSec,
        streamingSec,
        durationSec,
        streamingTps,
        e2eTps: Number((outTok / durationSec).toFixed(1)),
        costUSD: sp.baseCost
      });
    }
  }

  const host = doc.createElement('div');
  doc.body.appendChild(host);
  const ctrl = sandbox.AGModelSpeedCompare.mount(host, {
    window: win,
    document: doc,
    lang: 'zh-CN',
    theme: 'dark'
  });
  ctrl.update({ records });

  const lbRows = host.querySelectorAll('.ag-spd-line[data-series]');
  assert.equal(lbRows.length, 3, '排行榜模型行应带 data-series');
  lbRows[0].click();
  assert.equal(lbRows[0].classList.contains('is-lit'), true, '点击非按钮排行榜行应锁定聚光灯');
  assert.equal(lbRows[1].classList.contains('is-muted'), true);

  const nestedLink = doc.createElement('a');
  nestedLink.setAttribute('href', '#ignore');
  lbRows[0].appendChild(nestedLink);
  nestedLink.click();
  assert.equal(lbRows[0].classList.contains('is-lit'), true, '点击内部 a[href] 不应误切 pinned 状态');

  const nestedAct = doc.createElement('button');
  nestedAct.setAttribute('data-spd-act', 'noop');
  lbRows[0].appendChild(nestedAct);
  nestedAct.click();
  assert.equal(lbRows[0].classList.contains('is-lit'), true, '点击内部 [data-spd-act] 不应误切 pinned 状态');

  const nestedInput = doc.createElement('input');
  lbRows[0].appendChild(nestedInput);
  nestedInput.click();
  assert.equal(lbRows[0].classList.contains('is-lit'), true, '点击内部 input 不应误切 pinned 状态');

  lbRows[0].click();
  assert.equal(lbRows[0].classList.contains('is-lit'), false, '原处二次点击排行榜行应取消聚光灯');
  assert.equal(lbRows[1].classList.contains('is-muted'), false);

  ctrl.setView('quadrant');
  const frontierCard = host.querySelector('.ag-spd-mini[data-series]');
  assert.ok(frontierCard);
  frontierCard.click();
  assert.equal(frontierCard.classList.contains('is-lit'), true);
  frontierCard.click();
  assert.equal(frontierCard.classList.contains('is-lit'), false);

  ctrl.setView('ctxscale');
  const slaCard = host.querySelector('.ag-spd-mini[data-series]');
  assert.ok(slaCard);
  slaCard.click();
  assert.equal(slaCard.classList.contains('is-lit'), true);
  slaCard.click();
  assert.equal(slaCard.classList.contains('is-lit'), false);

  ctrl.setView('matrix');
  const standingRows = host.querySelectorAll('[data-msc-standing-id]');
  assert.ok(standingRows.length >= 2);
  assert.equal(standingRows[0].getAttribute('tabindex'), '0');
  assert.equal(standingRows[0].getAttribute('role'), 'button');
  assert.equal(standingRows[0].getAttribute('aria-pressed'), 'false');

  standingRows[0].click();
  assert.equal(standingRows[0].classList.contains('is-lit'), true);
  assert.equal(standingRows[0].getAttribute('aria-pressed'), 'true');
  standingRows[0].click();
  assert.equal(standingRows[0].classList.contains('is-lit'), false);
  assert.equal(standingRows[0].getAttribute('aria-pressed'), 'false');

  standingRows[1].fire('keydown', { key: 'Enter' });
  assert.equal(standingRows[1].classList.contains('is-lit'), true);
  assert.equal(standingRows[1].getAttribute('aria-pressed'), 'true');
  standingRows[1].fire('keydown', { key: ' ' });
  assert.equal(standingRows[1].classList.contains('is-lit'), false);
  assert.equal(standingRows[1].getAttribute('aria-pressed'), 'false');

  const fieldBtn = host.querySelector('[data-spd-act="set-opt"][data-key="dumbMode"][data-val="field"]');
  assert.ok(fieldBtn);
  fieldBtn.click();

  const fieldDuelCells = host.querySelectorAll('[data-spd-act="duel"]');
  assert.ok(fieldDuelCells.length >= 2);
  assert.equal(fieldDuelCells[0].getAttribute('aria-pressed'), 'false');
  const targetVal = fieldDuelCells[0].getAttribute('data-val');

  fieldDuelCells[0].click();
  const pickedCell = host.querySelector(`[data-spd-act="duel"][data-val="${targetVal}"]`);
  assert.equal(pickedCell.getAttribute('aria-pressed'), 'true', 'field 模式点击对决格应聚焦并同步 aria-pressed=true');
  assert.equal(host.querySelectorAll('[data-kde-model]').length, 2, 'field 模式聚焦后应只展示对决 2 款模型');

  pickedCell.click();
  const restoredCell = host.querySelector(`[data-spd-act="duel"][data-val="${targetVal}"]`);
  assert.equal(restoredCell.getAttribute('aria-pressed'), 'false', 'field 模式二次点击同一对决格应取消聚焦并复原');
  assert.equal(host.querySelectorAll('[data-kde-model]').length, 3, '取消聚焦后应复原全部模型');

  ctrl.destroy();
});

test('6. session-storage-ui: 排序按钮退回 total + aria-pressed，顶部 4 类图例 button Toggle 筛选且保护勾选与搜索 IME', async () => {
  const { doc, win } = createRichDom();

  const snapshot = {
    totals: {
      totalBytes: 120 * 1024 * 1024,
      transcriptBytes: 30 * 1024 * 1024,
      mediaBytes: 50 * 1024 * 1024,
      tempSystemBytes: 25 * 1024 * 1024,
      artifactOtherBytes: 15 * 1024 * 1024,
      reclaimableBytes: 25 * 1024 * 1024,
      sessionCount: 3,
      fileCount: 12
    },
    sessions: [
      {
        conversationId: 's-media',
        title: 'Media Heavy Session',
        totalBytes: 60 * 1024 * 1024,
        transcriptBytes: 10 * 1024 * 1024,
        mediaBytes: 50 * 1024 * 1024,
        tempSystemBytes: 0,
        artifactOtherBytes: 0,
        reclaimableBytes: 0,
        fileCount: 4
      },
      {
        conversationId: 's-temp',
        title: 'Temp Spill Session',
        totalBytes: 35 * 1024 * 1024,
        transcriptBytes: 10 * 1024 * 1024,
        mediaBytes: 0,
        tempSystemBytes: 25 * 1024 * 1024,
        artifactOtherBytes: 0,
        reclaimableBytes: 25 * 1024 * 1024,
        fileCount: 5
      },
      {
        conversationId: 's-art',
        title: 'Artifact Only Session',
        totalBytes: 25 * 1024 * 1024,
        transcriptBytes: 10 * 1024 * 1024,
        mediaBytes: 0,
        tempSystemBytes: 0,
        artifactOtherBytes: 15 * 1024 * 1024,
        reclaimableBytes: 0,
        fileCount: 3
      }
    ]
  };

  const controller = storageUi.createSessionStorageUiController({
    document: doc,
    window: win,
    lang: 'zh-CN',
    initialSnapshot: snapshot,
    fetchStorageStats: async () => snapshot
  });
  controller.updateStorageSnapshot(snapshot);
  controller.openCleanupCenter();

  const modal = doc.getElementById('ag-storage-cleanup-modal');
  assert.ok(modal);

  const sortTotal = modal.querySelector('[data-ag-scc-sort="total"]');
  const sortMedia = modal.querySelector('[data-ag-scc-sort="media"]');
  const sortReclaim = modal.querySelector('[data-ag-scc-sort="reclaimable"]');
  assert.equal(sortReclaim.getAttribute('aria-pressed'), 'true');
  assert.equal(sortTotal.getAttribute('aria-pressed'), 'false');

  sortReclaim.click();
  assert.equal(sortTotal.getAttribute('aria-pressed'), 'true', '二次点击已激活的 reclaimable 排序应退回 total');
  assert.equal(sortReclaim.getAttribute('aria-pressed'), 'false');

  sortMedia.click();
  assert.equal(sortMedia.getAttribute('aria-pressed'), 'true');
  sortMedia.click();
  assert.equal(sortTotal.getAttribute('aria-pressed'), 'true', '二次点击已激活的 media 排序应退回 total');
  assert.equal(sortMedia.getAttribute('aria-pressed'), 'false');

  const tempCheckbox = modal.querySelector('.ag-scc-row-checkbox[data-session-id="s-temp"]');
  assert.ok(tempCheckbox);
  tempCheckbox.checked = true;
  tempCheckbox.fire('change');

  const searchInput = modal.querySelector('#ag-scc-search-input');
  assert.ok(searchInput);
  searchInput.focus();
  searchInput.fire('compositionstart');
  searchInput.value = 'Temp';
  searchInput.fire('compositionend');

  const legendBtns = modal.querySelectorAll('.ag-scc-legend-item');
  assert.equal(legendBtns.length, 4);
  for (const lb of legendBtns) {
    assert.equal(lb.tagName, 'BUTTON', '4 类存储图例应为原生 button');
    assert.equal(lb.getAttribute('type'), 'button');
    assert.equal(lb.getAttribute('aria-pressed'), 'false');
  }

  searchInput.value = '';
  searchInput.fire('input');

  const mediaLegend = modal.querySelector('.ag-scc-legend-item[data-ag-scc-legend-cat="media"]');
  mediaLegend.click();
  assert.equal(modal.querySelector('.ag-scc-legend-item[data-ag-scc-legend-cat="media"]').getAttribute('aria-pressed'), 'true');
  assert.deepEqual(
    modal.querySelectorAll('.ag-scc-row').map(r => r.getAttribute('data-session-row-id')),
    ['s-media'],
    '点击 media 图例应仅展示 mediaBytes > 0 的会话'
  );

  modal.querySelector('.ag-scc-legend-item[data-ag-scc-legend-cat="media"]').click();
  assert.equal(modal.querySelector('.ag-scc-legend-item[data-ag-scc-legend-cat="media"]').getAttribute('aria-pressed'), 'false');
  assert.equal(modal.querySelectorAll('.ag-scc-row').length, 3, '二次点击 media 图例应恢复全部会话');

  const restoredCheckbox = modal.querySelector('.ag-scc-row-checkbox[data-session-id="s-temp"]');
  assert.equal(restoredCheckbox.checked, true, '切换图例筛选不得丢失会话勾选状态');
  assert.equal(modal.querySelector('#ag-scc-search-input'), searchInput, '切换图例筛选不得重建搜索框打断 IME');

  const artLegend = modal.querySelector('.ag-scc-legend-item[data-ag-scc-legend-cat="artifact"]');
  artLegend.click();
  assert.deepEqual(
    modal.querySelectorAll('.ag-scc-row').map(r => r.getAttribute('data-session-row-id')),
    ['s-art']
  );

  controller.dispose();
});
