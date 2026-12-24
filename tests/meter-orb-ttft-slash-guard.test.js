'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const rootDir = path.resolve(__dirname, '..');
const core = require(path.join(rootDir, 'lib', 'meter-core.js'));
const AGComposerGlow = require(path.join(rootDir, 'src', 'renderer', 'composer-glow.js'));

function createOrbSlashSandbox(initialRoute = '11111111-1111-4111-8111-111111111111') {
  const rendererSrc = fs.readFileSync(path.join(rootDir, 'lib', 'meter-renderer.js'), 'utf8');

  function matchSingleSelector(el, selRaw) {
    let s = String(selRaw || '').trim();
    if (!s || !el || el.tagName === '#SHADOW-ROOT') return false;
    if (s.startsWith(':scope > ')) s = s.slice(9).trim();
    if (s === '*') return true;
    let rest = s;
    const tagMatch = rest.match(/^[a-zA-Z][a-zA-Z0-9-]*/);
    if (tagMatch) {
      if (el.tagName.toLowerCase() !== tagMatch[0].toLowerCase()) return false;
      rest = rest.slice(tagMatch[0].length);
    }
    while (rest.length > 0) {
      if (rest.startsWith('#')) {
        const m = rest.match(/^#([a-zA-Z0-9_-]+)/);
        if (!m || el.id !== m[1]) return false;
        rest = rest.slice(m[0].length);
      } else if (rest.startsWith('.')) {
        const m = rest.match(/^\.([a-zA-Z0-9_-]+)/);
        if (!m || !el.classList.contains(m[1])) return false;
        rest = rest.slice(m[0].length);
      } else if (rest.startsWith('[')) {
        const m = rest.match(/^\[([^=\]^$*]+)(?:([*^$]?=)"([^"]*)")?(?:\s+i)?\]/);
        if (!m) return false;
        const attrName = m[1];
        const op = m[2] || '';
        const expected = m[3];
        const caseInsensitive = /\s+i\]$/.test(m[0]);
        if (!el.hasAttribute(attrName)) return false;
        const actual = String(el.getAttribute(attrName) || '');
        if (op) {
          const a = caseInsensitive ? actual.toLowerCase() : actual;
          const b = caseInsensitive ? expected.toLowerCase() : expected;
          if (op === '=' && a !== b) return false;
          if (op === '*=' && !a.includes(b)) return false;
          if (op === '^=' && !a.startsWith(b)) return false;
          if (op === '$=' && !a.endsWith(b)) return false;
        }
        rest = rest.slice(m[0].length);
      } else if (rest.startsWith(':not(')) {
        const closeIdx = rest.indexOf(')');
        if (closeIdx < 0) return false;
        const inner = rest.slice(5, closeIdx).trim();
        if (matchSingleSelector(el, inner)) return false;
        rest = rest.slice(closeIdx + 1);
      } else {
        return false;
      }
    }
    return true;
  }

  function matchComplexSelector(el, rawSelector) {
    const groups = String(rawSelector || '').split(',').map((g) => g.trim()).filter(Boolean);
    return groups.some((group) => {
      const normalized = group.replace(/^:scope\s*>\s*/, '');
      const parts = normalized.split(/\s+/).filter(Boolean);
      if (!parts.length) return false;
      if (!matchSingleSelector(el, parts[parts.length - 1])) return false;
      let cur = el.parentElement;
      for (let i = parts.length - 2; i >= 0; i--) {
        if (parts[i] === '>') {
          const parentSel = parts[i - 1];
          if (!cur || !matchSingleSelector(cur, parentSel)) return false;
          cur = cur.parentElement;
          i -= 1;
          continue;
        }
        let found = false;
        while (cur) {
          if (matchSingleSelector(cur, parts[i])) {
            found = true;
            cur = cur.parentElement;
            break;
          }
          cur = cur.parentElement;
        }
        if (!found) return false;
      }
      return true;
    });
  }

  class SandboxClassList {
    constructor(el) { this._el = el; this._set = new Set(); }
    _syncFrom(s) { this._set = new Set(String(s || '').split(/\s+/).filter(Boolean)); }
    _syncTo() { this._el._className = Array.from(this._set).join(' '); this._el._attrs.set('class', this._el._className); }
    add(...cs) { cs.forEach((c) => c && this._set.add(c)); this._syncTo(); }
    remove(...cs) { cs.forEach((c) => c && this._set.delete(c)); this._syncTo(); }
    contains(c) { return this._set.has(c); }
  }

  const shadowElements = new Map();
  class SandboxElement {
    constructor(tagName, ownerDoc) {
      this.tagName = String(tagName || 'div').toUpperCase();
      this.nodeType = 1;
      this.ownerDocument = ownerDoc;
      this.children = [];
      this.parentNode = null;
      this.parentElement = null;
      this._attrs = new Map();
      this._className = '';
      this._id = '';
      this._textContent = '';
      this._innerHTML = '';
      this.hidden = false;
      this.disabled = false;
      this.value = '';
      this.shadowRoot = null;
      this.classList = new SandboxClassList(this);
      this.listeners = new Map();
      this._rect = { left: 120, top: 40, width: 520, height: 60, right: 640, bottom: 100 };
      const styleMap = new Map();
      this.style = new Proxy(styleMap, {
        get(t, p) {
          if (p === 'setProperty') return (k, v) => t.set(String(k), String(v));
          if (p === 'getPropertyValue') return (k) => t.get(String(k)) || '';
          if (p === 'removeProperty') return (k) => t.delete(String(k));
          return t.get(String(p)) || '';
        },
        set(t, p, v) { t.set(String(p), valToStr(v)); return true; }
      });
    }
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === this.ownerDocument.documentElement || cur === this.ownerDocument.body || cur === this.ownerDocument.head) return true;
        cur = cur.parentNode || cur.host || null;
      }
      return false;
    }
    get id() { return this._id; }
    set id(v) { this._id = String(v || ''); this.setAttribute('id', this._id); }
    get className() { return this._className; }
    set className(v) { this._className = String(v || ''); this.classList._syncFrom(this._className); this._attrs.set('class', this._className); }
    get textContent() {
      if (this.children.length === 0) return this._textContent;
      return this._textContent + this.children.map((c) => c.textContent).join('');
    }
    set textContent(v) { this.children = []; this._textContent = String(v ?? ''); }
    get innerHTML() { return this._innerHTML; }
    set innerHTML(v) { this._innerHTML = String(v ?? ''); this.children = []; this._textContent = ''; }
    get firstChild() { return this.children[0] || null; }
    get firstElementChild() { return this.children[0] || null; }
    get nextElementSibling() {
      const p = this.parentNode;
      if (!p || !Array.isArray(p.children)) return null;
      const idx = p.children.indexOf(this);
      return idx >= 0 && idx + 1 < p.children.length ? p.children[idx + 1] : null;
    }
    get previousElementSibling() {
      const p = this.parentNode;
      if (!p || !Array.isArray(p.children)) return null;
      const idx = p.children.indexOf(this);
      return idx > 0 ? p.children[idx - 1] : null;
    }
    setAttribute(k, v) {
      const key = String(k);
      const val = String(v ?? '');
      this._attrs.set(key, val);
      if (key === 'id') this._id = val;
      if (key === 'class') this.classList._syncFrom(val);
    }
    getAttribute(k) { const key = String(k); return this._attrs.has(key) ? this._attrs.get(key) : null; }
    hasAttribute(k) { return this._attrs.has(String(k)); }
    removeAttribute(k) { this._attrs.delete(String(k)); }
    appendChild(child) {
      if (!child) return child;
      child.remove();
      this.children.push(child);
      child.parentNode = this;
      child.parentElement = this.tagName === '#SHADOW-ROOT' ? null : this;
      return child;
    }
    insertBefore(child, ref) {
      if (!ref) return this.appendChild(child);
      child.remove();
      const idx = this.children.indexOf(ref);
      if (idx < 0) this.children.push(child);
      else this.children.splice(idx, 0, child);
      child.parentNode = this;
      child.parentElement = this.tagName === '#SHADOW-ROOT' ? null : this;
      return child;
    }
    replaceChildren(...nodes) {
      for (const c of this.children) { c.parentNode = null; c.parentElement = null; }
      this.children = [];
      for (const n of nodes) this.appendChild(n);
    }
    insertAdjacentElement(pos, child) {
      if (pos === 'afterend' && this.parentNode) {
        child.remove();
        const idx = this.parentNode.children.indexOf(this);
        this.parentNode.children.splice(idx + 1, 0, child);
        child.parentNode = this.parentNode;
        child.parentElement = this.parentNode;
        return child;
      }
      return this.appendChild(child);
    }
    remove() {
      if (this.parentNode && Array.isArray(this.parentNode.children)) {
        const idx = this.parentNode.children.indexOf(this);
        if (idx >= 0) this.parentNode.children.splice(idx, 1);
      }
      this.parentNode = null;
      this.parentElement = null;
    }
    contains(target) {
      if (!target) return false;
      if (target === this) return true;
      let cur = target.parentNode;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode;
      }
      return false;
    }
    matches(sel) { return matchComplexSelector(this, sel); }
    closest(sel) {
      let cur = this;
      while (cur) {
        if (cur.matches && cur.matches(sel)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
    querySelectorAll(sel) {
      const out = [];
      const walk = (n) => {
        for (const ch of n.children || []) {
          if (ch.matches && ch.matches(sel)) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    attachShadow() {
      const sr = new SandboxElement('#shadow-root', this.ownerDocument);
      sr.host = this;
      sr.getElementById = (id) => {
        const found = sr.querySelector(`#${id}`);
        if (found) return found;
        if (!shadowElements.has(id)) {
          const fake = new SandboxElement('div', this.ownerDocument);
          fake.id = id;
          shadowElements.set(id, fake);
        }
        return shadowElements.get(id);
      };
      this.shadowRoot = sr;
      return sr;
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) { this.listeners.get(type)?.delete(fn); }
    getBoundingClientRect() { return { ...this._rect }; }
  }
  function valToStr(v) { return v == null ? '' : String(v); }

  const doc = {
    hidden: false,
    visibilityState: 'visible',
    documentElement: null,
    head: null,
    body: null,
    activeElement: null,
    listeners: new Map(),
    createElement(tag) { return new SandboxElement(tag, doc); },
    getElementById(id) { return doc.documentElement.querySelector(`#${id}`); },
    querySelectorAll(sel) { return doc.documentElement.querySelectorAll(sel); },
    querySelector(sel) { return doc.documentElement.querySelector(sel); },
    addEventListener(type, fn) {
      if (!doc.listeners.has(type)) doc.listeners.set(type, new Set());
      doc.listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { doc.listeners.get(type)?.delete(fn); },
    dispatchEvent(ev) {
      for (const fn of Array.from(doc.listeners.get(ev.type) || [])) fn(ev);
      return true;
    }
  };
  doc.documentElement = new SandboxElement('html', doc);
  doc.head = new SandboxElement('head', doc);
  doc.body = new SandboxElement('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  let fakeNowMs = 1_760_000_000_000;
  let nextTimerId = 1;
  const scheduledTimeouts = new Map();
  let tickFn = null;

  const FakeDate = class extends Date {
    constructor(...args) {
      if (args.length === 0) super(fakeNowMs);
      else super(...args);
    }
    static now() { return fakeNowMs; }
  };

  function flushTimeoutsUpTo(targetMs) {
    while (true) {
      let nextEntry = null;
      for (const entry of scheduledTimeouts.values()) {
        if (entry.dueAt <= targetMs && (!nextEntry || entry.dueAt < nextEntry.dueAt)) {
          nextEntry = entry;
        }
      }
      if (!nextEntry) break;
      scheduledTimeouts.delete(nextEntry.id);
      fakeNowMs = nextEntry.dueAt;
      try { nextEntry.fn(); } catch { }
    }
    fakeNowMs = targetMs;
  }

  const microtasks = [];
  function flushMicrotasks() {
    while (microtasks.length > 0) {
      const fn = microtasks.shift();
      try { fn(); } catch { }
    }
  }

  const storageMap = new Map();
  const localStorage = {
    getItem: (k) => (storageMap.has(String(k)) ? storageMap.get(String(k)) : null),
    setItem: (k, v) => { storageMap.set(String(k), String(v)); },
    removeItem: (k) => { storageMap.delete(String(k)); }
  };

  const loc = {
    protocol: 'https:',
    hostname: '127.0.0.1',
    pathname: `/c/${initialRoute}`,
    search: '',
    hash: '',
    origin: 'https://127.0.0.1',
    href: `https://127.0.0.1/c/${initialRoute}`
  };

  const winListeners = new Map();
  const sandbox = {
    window: null,
    globalThis: null,
    self: null,
    document: doc,
    localStorage,
    location: loc,
    history: { pushState() {}, replaceState() {} },
    navigator: { userAgent: 'Mozilla/5.0', language: 'zh-CN', clipboard: { writeText: async () => {} } },
    Date: FakeDate,
    console: { log() {}, warn() {}, error() {}, info() {}, debug() {} },
    getComputedStyle: () => ({ display: 'flex', visibility: 'visible', opacity: '1', flexDirection: 'column', color: 'rgb(255,255,255)', backgroundColor: 'rgb(24,24,27)', fontFamily: 'sans-serif', position: 'relative' }),
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    setInterval(fn, ms) {
      if (ms === 500 && !tickFn) tickFn = fn;
      return nextTimerId++;
    },
    clearInterval() {},
    setTimeout(fn, delay = 0) {
      const id = nextTimerId++;
      scheduledTimeouts.set(id, { id, fn, dueAt: fakeNowMs + Math.max(0, Number(delay) || 0) });
      return id;
    },
    clearTimeout(id) { scheduledTimeouts.delete(id); },
    queueMicrotask(fn) { microtasks.push(fn); },
    requestAnimationFrame() { return nextTimerId++; },
    cancelAnimationFrame() {},
    MutationObserver: class { observe() {} disconnect() {} },
    ResizeObserver: class { observe() {} disconnect() {} },
    IntersectionObserver: class { observe() {} disconnect() {} },
    CustomEvent: class { constructor(type, init = {}) { this.type = type; this.detail = init.detail; } },
    Event: class { constructor(type) { this.type = type; } },
    KeyboardEvent: class { constructor(type, init = {}) { this.type = type; this.key = init.key || ''; } },
    AbortController: globalThis.AbortController,
    URL: globalThis.URL,
    URLSearchParams: globalThis.URLSearchParams,
    Intl: globalThis.Intl,
    Map, Set, WeakMap, WeakSet, Promise, Array, Object, Number, String, Boolean, RegExp, Math, JSON, Error, TypeError,
    innerWidth: 1440,
    innerHeight: 900,
    screenX: 0,
    screenY: 0,
    __AGContextMeterCore: core,
    contextMeterCore: core,
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { winListeners.get(type)?.delete(fn); },
    dispatchEvent(ev) {
      for (const fn of Array.from(winListeners.get(ev.type) || [])) fn(ev);
      return true;
    }
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;

  // Build host conversation view + Lexical composer
  const convView = doc.createElement('div');
  convView.setAttribute('data-testid', 'conversation-view');
  convView.setAttribute('data-cascade-id', initialRoute);
  convView.setAttribute('data-focused', 'true');
  const composer = doc.createElement('div');
  composer.className = 'surface-composer';
  const editor = doc.createElement('div');
  editor.setAttribute('data-lexical-editor', 'true');
  editor.setAttribute('contenteditable', 'true');
  editor.setAttribute('role', 'combobox');
  const sendBtn = doc.createElement('button');
  sendBtn.setAttribute('data-testid', 'send-button');
  sendBtn.setAttribute('aria-label', 'Send message (Enter)');
  composer.appendChild(editor);
  composer.appendChild(sendBtn);
  convView.appendChild(composer);
  doc.body.appendChild(convView);

  vm.runInNewContext(rendererSrc, sandbox, { filename: 'meter-renderer.js' });
  const api = sandbox.window.__AGContextMeter;
  if (tickFn) tickFn();

  return {
    doc,
    convView,
    composer,
    editor,
    sendBtn,
    api,
    now: () => fakeNowMs,
    advance(ms) {
      flushMicrotasks();
      flushTimeoutsUpTo(fakeNowMs + ms);
      flushMicrotasks();
    },
    flushMicrotasks,
    pressEnter(extra = {}) {
      doc.dispatchEvent({
        type: 'keydown',
        key: 'Enter',
        keyCode: 13,
        shiftKey: false,
        altKey: false,
        ctrlKey: false,
        metaKey: false,
        isComposing: false,
        target: editor,
        ...extra
      });
    },
    typeInput() {
      doc.dispatchEvent({
        type: 'input',
        target: editor
      });
    },
    getOrbMode() {
      return shadowElements.get('ctx-radial-orb')?.getAttribute('data-orb-mode') || null;
    }
  };
}

test('PR1: 选取斜杠指令菜单项按 Enter 时不启动悬浮球首字计时，且不污染后续真实 TTFT', () => {
  const h = createOrbSlashSandbox();
  try {
    // 1. L1 防护：输入 /sw 且宿主原生 typeahead-item 浮层可见时按 Enter 选取斜杠指令
    const popup = h.doc.createElement('div');
    popup.setAttribute('role', 'listbox');
    const opt = h.doc.createElement('div');
    opt.setAttribute('role', 'option');
    opt.id = 'typeahead-item-0';
    opt.textContent = '/swarm';
    popup.appendChild(opt);
    h.doc.body.appendChild(popup);

    h.editor.textContent = '/sw';
    h.pressEnter();
    // 模拟宿主选取后关闭浮层并在输入框插入斜杠指令 chip
    popup.remove();
    h.editor.textContent = '';
    const chip = h.doc.createElement('span');
    chip.setAttribute('data-lexical-decorator', 'true');
    chip.textContent = '/swarm';
    h.editor.appendChild(chip);

    h.advance(300);
    assert.equal(h.api.getPendingRequestStateForTest(), null, '斜杠补全浮层打开时按 Enter 不得启动 pending 等待态');
    assert.notEqual(h.getOrbMode(), 'waiting', '悬浮球不得进入 waiting 计时状态');

    // 2. L2 二次确认防护：即使宿主更换了菜单选择器未被 L1 命中，按 Enter 后若输入框仍有指令 chip/文本且无 RPC，也不启动计时
    h.editor.textContent = '/plugin';
    h.pressEnter();
    // 宿主把 /plugin 保留/展开为指令内容，并未发送
    h.editor.textContent = '/plugin ';
    h.advance(300);
    assert.equal(h.api.getPendingRequestStateForTest(), null, '回车后输入框未清空且无执行证据时，L2 确认应放弃假提交');
    assert.notEqual(h.getOrbMode(), 'waiting');

    // 3. 真正发出提示词：用户输入完整提示词并按 Enter，宿主清空编辑器 -> 以按键时刻精确开始计时
    h.editor.textContent = '/swarm 分析两个 bug';
    const pressTs = h.now();
    h.pressEnter();
    // 宿主同步/异步清空输入框
    h.editor.textContent = '';
    h.advance(100);
    const pending = h.api.getPendingRequestStateForTest();
    assert.ok(pending, '真实提交清空输入框后应启动首字计时');
    assert.equal(pending.stage, 'dispatched');
    assert.equal(pending.dispatchedAtMs, pressTs, 'TTFT 起点应精确对准实际提交回车时刻，不被 100ms 校验延迟吞掉');
    assert.equal(h.getOrbMode(), 'waiting');

    // 4. L3 自愈防护：未获 RPC 确认的 fromDom 等待态，用户继续编辑输入框立即撤销
    h.editor.textContent = '继续补写内容';
    h.typeInput();
    assert.equal(h.api.getPendingRequestStateForTest(), null, '未获 RPC 确认的 DOM 等待态在用户继续输入时应立即撤销');
    assert.notEqual(h.getOrbMode(), 'waiting');

    // 5. L3 超时自动回收：纯 fromDom 提交若 4.5s 仍无 RPC/宿主运行证据，自动回滚且不污染后续真实 RPC 派发
    h.editor.textContent = '测试超时回滚';
    h.pressEnter();
    h.editor.textContent = '';
    h.advance(100);
    assert.equal(h.api.getPendingRequestStateForTest()?.stage, 'dispatched');
    h.advance(4600);
    assert.equal(h.api.getPendingRequestStateForTest(), null, '超过 4.5s 仍无 RPC 或宿主运行证据时应自动回滚假等待');

    // 6. Ctrl+Enter 模式与禁用发送按钮防护
    h.sendBtn.setAttribute('aria-label', 'Send message (Ctrl+Enter)');
    h.editor.textContent = '换行测试';
    h.pressEnter();
    h.editor.textContent = '';
    h.advance(300);
    assert.equal(h.api.getPendingRequestStateForTest(), null, 'Ctrl+Enter 模式下单独按 Enter 不得触发计时');

    h.sendBtn.setAttribute('aria-label', 'Send message (Enter)');
    h.sendBtn.disabled = true;
    h.editor.textContent = '发送按钮禁用时';
    h.pressEnter();
    h.editor.textContent = '';
    h.advance(300);
    assert.equal(h.api.getPendingRequestStateForTest(), null, '发送按钮处于 disabled 时不得触发计时');
  } finally {
    h.api.dispose();
  }
});

test('PR1: composer-glow 在原生斜杠补全浮层打开按 Enter 时不误闪发送光效', () => {
  const listeners = new Map();
  const children = [];
  const makeNode = (tag, attrs = {}) => {
    const map = new Map(Object.entries(attrs));
    const node = {
      tagName: tag.toUpperCase(),
      nodeType: 1,
      isConnected: true,
      hidden: false,
      disabled: false,
      textContent: '',
      children: [],
      style: { display: '', visibility: '', setProperty() {}, getPropertyValue() { return ''; }, removeProperty() {} },
      getAttribute(k) { return map.has(k) ? map.get(k) : null; },
      setAttribute(k, v) { map.set(k, String(v)); },
      hasAttribute(k) { return map.has(k); },
      removeAttribute(k) { map.delete(k); },
      appendChild(ch) { this.children.push(ch); ch.parentElement = this; return ch; },
      remove() { this.isConnected = false; },
      closest(sel) {
        if (sel.includes('contenteditable') && this.getAttribute('contenteditable') === 'true') return this;
        return null;
      },
      contains(t) { return t === this || this.children.includes(t); },
      querySelector(sel) {
        if (sel.includes('send-button')) return sendBtn;
        if (this === shell && (sel.includes('contenteditable') || sel.includes('lexical') || sel.includes('textarea'))) return editor;
        return null;
      },
      querySelectorAll() { return []; },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type).add(fn);
      },
      removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
      getBoundingClientRect() { return { left: 100, top: 600, width: 600, height: 80, right: 700, bottom: 680 }; }
    };
    return node;
  };

  const editor = makeNode('div', { 'contenteditable': 'true', 'data-lexical-editor': 'true', role: 'combobox' });
  editor.textContent = '/sw';
  const sendBtn = makeNode('button', { 'data-testid': 'send-button', 'aria-label': 'Send message (Enter)' });
  const shell = makeNode('div', { class: 'surface-composer' });
  shell.appendChild(editor);
  shell.appendChild(sendBtn);

  const typeaheadOption = makeNode('div', { role: 'option', id: 'typeahead-item-0' });
  let popupOpen = true;

  const doc = {
    hidden: false,
    visibilityState: 'visible',
    documentElement: makeNode('html'),
    head: makeNode('head'),
    body: makeNode('body'),
    createElement: (t) => makeNode(t),
    getElementById: () => null,
    querySelector: (sel) => (sel.includes('surface-composer') ? shell : null),
    querySelectorAll: (sel) => {
      if (sel.includes('typeahead-item-')) return popupOpen ? [typeaheadOption] : [];
      if (sel.includes('surface-composer')) return [shell];
      return children;
    },
    addEventListener() {},
    removeEventListener() {}
  };
  const win = {
    innerWidth: 1440,
    innerHeight: 900,
    devicePixelRatio: 1,
    getComputedStyle: () => ({ borderRadius: '16px', display: 'block', visibility: 'visible', opacity: '1', position: 'static' }),
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    requestAnimationFrame: () => 1,
    cancelAnimationFrame() {},
    addEventListener() {},
    removeEventListener() {}
  };

  const ctrl = AGComposerGlow.createComposerGlowController({
    document: doc,
    window: win,
    initialConfig: { enabled: true, trigger: 'on-send', style: 'aurora', brightness: 1, sharpness: 1, colorPreset: 'default' }
  });
  ctrl.start();
  try {
    // 浮层打开时按 Enter：不应触发 sendActive
    for (const fn of listeners.get('keydown') || []) {
      fn({ key: 'Enter', keyCode: 13, shiftKey: false, altKey: false, ctrlKey: false, metaKey: false, isComposing: false, target: editor });
    }
    const st1 = ctrl.getMetrics();
    assert.equal(st1.instances[0].sendActive, false, '斜杠补全浮层打开按 Enter 不得触发输入框发送光效');

    // 浮层关闭后按 Enter：应正常触发 sendActive
    popupOpen = false;
    editor.textContent = '/swarm 开始执行';
    for (const fn of listeners.get('keydown') || []) {
      fn({ key: 'Enter', keyCode: 13, shiftKey: false, altKey: false, ctrlKey: false, metaKey: false, isComposing: false, target: editor });
    }
    const st2 = ctrl.getMetrics();
    assert.equal(st2.instances[0].sendActive, true, '斜杠浮层关闭后真实提交应正常触发发送光效');
  } finally {
    ctrl.dispose();
  }
});
