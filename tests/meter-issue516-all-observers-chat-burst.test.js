'use strict';
/**
 * Issue #516 全子模块 MutationObserver 长历史会话切换风暴隔离基准与回归单测
 *
 * 覆盖范围（9 个渲染层子模块）：
 * 1. src/renderer/sidebar-account.js
 * 2. src/renderer/sidebar-quick-pin.js
 * 3. src/renderer/sidebar-status.js
 * 4. src/renderer/project-memory.js
 * 5. src/renderer/colors.js
 * 6. src/renderer/composer-drafts.js
 * 7. src/renderer/typing-predictor.js
 * 8. src/renderer/typing-prediction-fx.js
 * 9. src/renderer/next-prompt.js
 *
 * 验证目标：
 * - 连续 5 次历史长会话切换（每次在 [data-testid="conversation-view"] 内一次性替换
 *   2,000 个带代码块与多级嵌套的消息 DOM 节点）：
 *   * 单次 2,000 节点切换的全部 MutationObserver 回调同步总耗时 < 15ms；
 *   * 期间对大消息容器（conversation-view / message-list / 消息气泡）的 .textContent/.innerText 全量读取为 0；
 *   * 期间无界全文档重扫 querySelectorAll('*') 与大消息子树扫描为 0；
 *   * 期间 observer 微任务内同步回流（getBoundingClientRect / getComputedStyle / offsetWidth）为 0；
 * - 侧栏变更、设置弹窗挂载、主题切换、输入框草稿恢复与编辑、下一句预测等正常功能 100% 正常工作；
 * - 全部 9 个模块 dispose 后活跃 MutationObserver 严格归零，零游离 DOM 引用驻留。
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { performance } = require('node:perf_hooks');

process.env.AG_METER_TEST_MODE = '1';

const ROOT = path.resolve(__dirname, '..');
const sidebarAccountMod = require(path.join(ROOT, 'src', 'renderer', 'sidebar-account.js'));
const sidebarQuickPinMod = require(path.join(ROOT, 'src', 'renderer', 'sidebar-quick-pin.js'));
const sidebarStatusMod = require(path.join(ROOT, 'src', 'renderer', 'sidebar-status.js'));
const composerDraftsMod = require(path.join(ROOT, 'src', 'renderer', 'composer-drafts.js'));
const typingPredictorMod = require(path.join(ROOT, 'src', 'renderer', 'typing-predictor.js'));
const typingFxMod = require(path.join(ROOT, 'src', 'renderer', 'typing-prediction-fx.js'));

/**
 * 构造可精确追踪 MutationObserver 派发耗时、全量文本读取、子树查询与同步回流的模拟 DOM 环境。
 */
function createChatBurstDomEnv() {
  const activeObservers = new Set();
  const rafQueue = new Map();
  let rafSeq = 1;
  const scheduledTimeouts = new Map();
  let timeoutSeq = 1;

  const counters = {
    measuring: false,
    inObserverDepth: 0,
    largeContainerTextReads: 0,
    docWildcardQsaCalls: 0,
    chatSubtreeQueryCalls: 0,
    observerReflowCalls: 0,
    observerRafSchedules: 0,
    observerTimerSchedules: 0
  };

  function resetCounters() {
    counters.largeContainerTextReads = 0;
    counters.docWildcardQsaCalls = 0;
    counters.chatSubtreeQueryCalls = 0;
    counters.observerReflowCalls = 0;
    counters.observerRafSchedules = 0;
    counters.observerTimerSchedules = 0;
  }

  class MockClassList {
    constructor(el) {
      this._el = el;
      this._set = new Set();
    }
    _syncFrom(s) {
      this._set = new Set(String(s || '').trim().split(/\s+/).filter(Boolean));
    }
    _syncTo() {
      const val = Array.from(this._set).join(' ');
      this._el._className = val;
      if (val) this._el._attrs.set('class', val);
      else this._el._attrs.delete('class');
    }
    add(...items) {
      for (const it of items) if (it) this._set.add(String(it));
      this._syncTo();
    }
    remove(...items) {
      for (const it of items) this._set.delete(String(it));
      this._syncTo();
    }
    toggle(it, force) {
      const key = String(it || '');
      if (!key) return false;
      const has = this._set.has(key);
      const next = force === undefined ? !has : Boolean(force);
      if (next) this._set.add(key);
      else this._set.delete(key);
      this._syncTo();
      return next;
    }
    contains(it) {
      return this._set.has(String(it));
    }
  }

  function makeStyleObj() {
    const props = new Map();
    return new Proxy({
      cssText: '',
      setProperty(k, v) {
        props.set(String(k), String(v ?? ''));
      },
      removeProperty(k) {
        props.delete(String(k));
      },
      getPropertyValue(k) {
        return props.get(String(k)) || '';
      }
    }, {
      get(target, prop) {
        if (prop in target) return target[prop];
        if (typeof prop === 'string') return props.get(prop) || '';
        return undefined;
      },
      set(target, prop, val) {
        if (prop === 'cssText') {
          target.cssText = String(val ?? '');
          return true;
        }
        if (typeof prop === 'string') {
          props.set(prop, String(val ?? ''));
          return true;
        }
        target[prop] = val;
        return true;
      }
    });
  }

  function makeDatasetProxy(el) {
    return new Proxy({}, {
      get(_t, prop) {
        if (typeof prop !== 'string') return undefined;
        const attr = 'data-' + prop.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase());
        const v = el.getAttribute(attr);
        return v === null ? undefined : v;
      },
      set(_t, prop, val) {
        if (typeof prop !== 'string') return true;
        const attr = 'data-' + prop.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase());
        el.setAttribute(attr, String(val ?? ''));
        return true;
      },
      deleteProperty(_t, prop) {
        if (typeof prop !== 'string') return true;
        const attr = 'data-' + prop.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase());
        el.removeAttribute(attr);
        return true;
      }
    });
  }

  function splitSelectorGroups(sel) {
    const out = [];
    let buf = '';
    let depth = 0;
    for (const ch of String(sel || '')) {
      if (ch === '[' || ch === '(') depth += 1;
      else if (ch === ']' || ch === ')') depth = Math.max(0, depth - 1);
      if (ch === ',' && depth === 0) {
        if (buf.trim()) out.push(buf.trim());
        buf = '';
      } else {
        buf += ch;
      }
    }
    if (buf.trim()) out.push(buf.trim());
    return out;
  }

  function matchSingleSelector(el, rawSel) {
    if (!el || el.nodeType !== 1) return false;
    const sel = String(rawSel || '').trim();
    if (!sel) return false;
    if (sel === '*') return true;
    if (sel.includes(' ')) {
      const parts = sel.split(/\s+/).filter(Boolean);
      const tail = parts[parts.length - 1];
      if (!matchSingleSelector(el, tail)) return false;
      let anc = el.parentElement;
      for (let i = parts.length - 2; i >= 0; i -= 1) {
        let matched = false;
        while (anc) {
          if (matchSingleSelector(anc, parts[i])) {
            matched = true;
            anc = anc.parentElement;
            break;
          }
          anc = anc.parentElement;
        }
        if (!matched) return false;
      }
      return true;
    }

    let rest = sel;
    const notRe = /:not\(([^)]+)\)/g;
    let nm;
    while ((nm = notRe.exec(rest)) !== null) {
      if (matchSingleSelector(el, nm[1])) return false;
    }
    rest = rest.replace(/:not\([^)]+\)/g, '');

    const attrRe = /\[([^\]=*^$]+)(?:([*^$]?=)"([^"]*)"(?:\s*i)?)?\]/g;
    let am;
    while ((am = attrRe.exec(rest)) !== null) {
      const aName = am[1].trim();
      const op = am[2];
      const expected = am[3];
      const actual = el.getAttribute(aName);
      if (!op) {
        if (actual === null) return false;
      } else if (op === '=') {
        if (actual !== expected) return false;
      } else if (op === '*=') {
        if (actual === null || !actual.toLowerCase().includes(expected.toLowerCase())) return false;
      } else if (op === '^=') {
        if (actual === null || !actual.toLowerCase().startsWith(expected.toLowerCase())) return false;
      } else if (op === '$=') {
        if (actual === null || !actual.toLowerCase().endsWith(expected.toLowerCase())) return false;
      }
    }
    rest = rest.replace(/\[[^\]]+\]/g, '');

    const idM = rest.match(/#([a-zA-Z0-9_-]+)/);
    if (idM) {
      if (el.id !== idM[1]) return false;
      rest = rest.replace(/#[a-zA-Z0-9_-]+/g, '');
    }

    const clsRe = /\.([a-zA-Z0-9_-]+)/g;
    let cm;
    while ((cm = clsRe.exec(rest)) !== null) {
      if (!el.classList.contains(cm[1])) return false;
    }
    rest = rest.replace(/\.[a-zA-Z0-9_-]+/g, '').trim();

    if (rest && rest !== '*') {
      if (el.tagName !== rest.toUpperCase()) return false;
    }
    return true;
  }

  class MockTextNode {
    constructor(text, ownerDoc) {
      this.nodeType = 3;
      this.nodeValue = String(text ?? '');
      this.ownerDocument = ownerDoc;
      this.parentNode = null;
      this.parentElement = null;
    }
    get isConnected() {
      return Boolean(this.parentElement && this.parentElement.isConnected);
    }
    get textContent() { return this.nodeValue; }
    set textContent(v) { this.nodeValue = String(v ?? ''); }
  }

  class MockShadowRoot {
    constructor(host, ownerDoc) {
      this.nodeType = 11;
      this.host = host;
      this.ownerDocument = ownerDoc;
      this.childNodes = [];
      this.children = [];
      this._innerHTML = '';
    }
    get innerHTML() { return this._innerHTML; }
    set innerHTML(v) {
      this._innerHTML = String(v ?? '');
      this.childNodes = [];
      this.children = [];
      // 轻量解析模板中带 id="..." 的元素节点，支持 sidebar-account shadowRoot.getElementById(...) 真实挂载校验
      const idRe = /<([a-zA-Z0-9-]+)\b[^>]*\bid="([^"]+)"[^>]*>/g;
      let m;
      while ((m = idRe.exec(this._innerHTML)) !== null) {
        const node = this.ownerDocument.createElement(m[1]);
        node.id = m[2];
        this.appendChild(node);
      }
    }
    appendChild(child) {
      if (!child) return child;
      if (child.parentNode && typeof child.parentNode.removeChild === 'function') {
        child.parentNode.removeChild(child);
      }
      child.parentNode = this;
      child.parentElement = this.host;
      this.childNodes.push(child);
      if (child.nodeType === 1) this.children.push(child);
      return child;
    }
    append(...nodes) {
      for (const n of nodes) this.appendChild(n);
    }
    getElementById(id) {
      return this.querySelector(`#${id}`);
    }
    querySelector(sel) {
      const list = this.querySelectorAll(sel);
      return list[0] || null;
    }
    querySelectorAll(sel) {
      const groups = splitSelectorGroups(sel);
      const out = [];
      const visit = (node) => {
        for (const ch of node.children || []) {
          if (groups.some((g) => matchSingleSelector(ch, g))) out.push(ch);
          visit(ch);
        }
      };
      visit(this);
      return out;
    }
  }

  class MockElement {
    constructor(tag, ownerDoc) {
      this.nodeType = 1;
      this.tagName = String(tag || 'DIV').toUpperCase();
      this.ownerDocument = ownerDoc;
      this.parentNode = null;
      this.parentElement = null;
      this.childNodes = [];
      this.children = [];
      this._attrs = new Map();
      this._className = '';
      this._id = '';
      this._listeners = new Map();
      this._isLargeChatContainer = false;
      this._isChatMessageNode = false;
      this._rect = { left: 10, top: 10, width: 420, height: 36, right: 430, bottom: 46 };
      this.style = makeStyleObj();
      this.hidden = false;
      this.disabled = false;
      this.readOnly = false;
      this.checked = false;
      if (this.tagName === 'INPUT' || this.tagName === 'TEXTAREA' || this.tagName === 'SELECT') {
        this.value = '';
      }
      this.type = '';
      this.title = '';
      this.tabIndex = 0;
      this.shadowRoot = null;
      this.classList = new MockClassList(this);
      this.dataset = makeDatasetProxy(this);
    }
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === this.ownerDocument.documentElement) return true;
        cur = cur.parentNode;
      }
      return false;
    }
    get isContentEditable() {
      return this.getAttribute('contenteditable') === 'true';
    }
    get id() { return this._id; }
    set id(v) {
      this._id = String(v || '');
      if (this._id) this._attrs.set('id', this._id);
      else this._attrs.delete('id');
    }
    get className() { return this._className; }
    set className(v) {
      this._className = String(v || '');
      this.classList._syncFrom(this._className);
    }
    get attributes() {
      const list = [];
      for (const [name, value] of this._attrs.entries()) list.push({ name, value });
      return list;
    }
    get firstChild() { return this.childNodes[0] || null; }
    get firstElementChild() { return this.children[0] || null; }
    get lastElementChild() { return this.children[this.children.length - 1] || null; }
    get childElementCount() { return this.children.length; }
    get nextSibling() {
      if (!this.parentNode) return null;
      const idx = this.parentNode.childNodes.indexOf(this);
      return idx >= 0 ? (this.parentNode.childNodes[idx + 1] || null) : null;
    }
    get nextElementSibling() {
      if (!this.parentElement) return null;
      const idx = this.parentElement.children.indexOf(this);
      return idx >= 0 ? (this.parentElement.children[idx + 1] || null) : null;
    }
    get previousElementSibling() {
      if (!this.parentElement) return null;
      const idx = this.parentElement.children.indexOf(this);
      return idx > 0 ? (this.parentElement.children[idx - 1] || null) : null;
    }
    get offsetWidth() {
      if (counters.measuring && counters.inObserverDepth > 0) counters.observerReflowCalls += 1;
      return this._rect.width;
    }
    get offsetHeight() {
      if (counters.measuring && counters.inObserverDepth > 0) counters.observerReflowCalls += 1;
      return this._rect.height;
    }
    getBoundingClientRect() {
      if (counters.measuring && counters.inObserverDepth > 0) counters.observerReflowCalls += 1;
      return { ...this._rect };
    }
    getClientRects() {
      if (counters.measuring && counters.inObserverDepth > 0) counters.observerReflowCalls += 1;
      return this.hidden ? [] : [{ ...this._rect }];
    }
    get textContent() {
      if (counters.measuring && (this._isLargeChatContainer || this._isChatMessageNode)) {
        counters.largeContainerTextReads += 1;
      }
      let out = '';
      for (let i = 0; i < this.childNodes.length; i += 1) {
        const ch = this.childNodes[i];
        out += ch.nodeType === 3 ? String(ch.nodeValue || '') : String(ch.textContent || '');
      }
      return out;
    }
    set textContent(v) {
      for (const ch of this.childNodes) { ch.parentNode = null; ch.parentElement = null; }
      this.childNodes = [];
      this.children = [];
      const s = String(v ?? '');
      if (s) {
        const tn = new MockTextNode(s, this.ownerDocument);
        tn.parentNode = this;
        tn.parentElement = this;
        this.childNodes.push(tn);
      }
    }
    get innerText() { return this.textContent; }
    set innerText(v) { this.textContent = v; }
    get innerHTML() { return this._innerHTML || ''; }
    set innerHTML(v) {
      this._innerHTML = String(v ?? '');
      for (const ch of this.childNodes) { ch.parentNode = null; ch.parentElement = null; }
      this.childNodes = [];
      this.children = [];
      // 轻量解析模板中带 id="..." 的元素节点，支持 sidebar-account 等模板挂载与节点搬移
      const idRe = /<([a-zA-Z0-9-]+)\b[^>]*\bid="([^"]+)"[^>]*>/g;
      let m;
      while ((m = idRe.exec(this._innerHTML)) !== null) {
        const node = this.ownerDocument.createElement(m[1]);
        node.id = m[2];
        this.appendChild(node);
      }
    }
    setAttribute(k, v) {
      const key = String(k);
      const val = String(v ?? '');
      this._attrs.set(key, val);
      if (key === 'id') this._id = val;
      if (key === 'class') {
        this._className = val;
        this.classList._syncFrom(val);
      }
    }
    getAttribute(k) {
      const key = String(k);
      if (key === 'id') return this._id || null;
      if (key === 'class') return this._className || null;
      return this._attrs.has(key) ? this._attrs.get(key) : null;
    }
    hasAttribute(k) { return this.getAttribute(k) !== null; }
    removeAttribute(k) {
      const key = String(k);
      this._attrs.delete(key);
      if (key === 'id') this._id = '';
      if (key === 'class') {
        this._className = '';
        this.classList._syncFrom('');
      }
    }
    attachShadow() {
      if (!this.shadowRoot) this.shadowRoot = new MockShadowRoot(this, this.ownerDocument);
      return this.shadowRoot;
    }
    appendChild(child) {
      if (!child) return child;
      if (child.parentNode && typeof child.parentNode.removeChild === 'function') {
        child.parentNode.removeChild(child);
      }
      child.parentNode = this;
      child.parentElement = this;
      this.childNodes.push(child);
      if (child.nodeType === 1) this.children.push(child);
      return child;
    }
    append(...nodes) {
      for (const n of nodes) {
        if (typeof n === 'string') {
          this.appendChild(new MockTextNode(n, this.ownerDocument));
        } else if (n) {
          this.appendChild(n);
        }
      }
    }
    prepend(...nodes) {
      const first = this.childNodes[0] || null;
      for (let i = nodes.length - 1; i >= 0; i -= 1) {
        const n = typeof nodes[i] === 'string' ? new MockTextNode(nodes[i], this.ownerDocument) : nodes[i];
        if (n) this.insertBefore(n, first);
      }
    }
    insertBefore(newNode, refNode) {
      if (!newNode) return newNode;
      if (newNode.parentNode && typeof newNode.parentNode.removeChild === 'function') {
        newNode.parentNode.removeChild(newNode);
      }
      if (!refNode) return this.appendChild(newNode);
      const idx = this.childNodes.indexOf(refNode);
      if (idx < 0) return this.appendChild(newNode);
      newNode.parentNode = this;
      newNode.parentElement = this;
      this.childNodes.splice(idx, 0, newNode);
      if (newNode.nodeType === 1) {
        this.children = this.childNodes.filter((n) => n.nodeType === 1);
      }
      return newNode;
    }
    removeChild(child) {
      const idx = this.childNodes.indexOf(child);
      if (idx >= 0) this.childNodes.splice(idx, 1);
      const eIdx = this.children.indexOf(child);
      if (eIdx >= 0) this.children.splice(eIdx, 1);
      if (child) {
        child.parentNode = null;
        child.parentElement = null;
      }
      return child;
    }
    remove() {
      if (this.parentNode && typeof this.parentNode.removeChild === 'function') {
        this.parentNode.removeChild(this);
      }
    }
    after(...nodes) {
      if (!this.parentNode) return;
      const next = this.nextSibling;
      for (const n of nodes) {
        if (n) this.parentNode.insertBefore(n, next);
      }
    }
    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode;
      }
      return false;
    }
    matches(sel) {
      const groups = splitSelectorGroups(sel);
      return groups.some((g) => matchSingleSelector(this, g));
    }
    closest(sel) {
      const groups = splitSelectorGroups(sel);
      let cur = this;
      while (cur && cur.nodeType === 1) {
        if (groups.some((g) => matchSingleSelector(cur, g))) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
    querySelector(sel) {
      if (counters.measuring && counters.inObserverDepth > 0 && (this._isLargeChatContainer || this._isChatMessageNode)) {
        counters.chatSubtreeQueryCalls += 1;
      }
      const groups = splitSelectorGroups(sel);
      let found = null;
      const visit = (node) => {
        for (let i = 0; i < node.children.length; i += 1) {
          const ch = node.children[i];
          if (groups.some((g) => matchSingleSelector(ch, g))) {
            found = ch;
            return;
          }
          visit(ch);
          if (found) return;
        }
      };
      visit(this);
      return found;
    }
    querySelectorAll(sel) {
      if (counters.measuring) {
        if (String(sel || '').trim() === '*') counters.docWildcardQsaCalls += 1;
        if (counters.inObserverDepth > 0 && (this._isLargeChatContainer || this._isChatMessageNode)) {
          counters.chatSubtreeQueryCalls += 1;
        }
      }
      const groups = splitSelectorGroups(sel);
      const out = [];
      const visit = (node) => {
        for (let i = 0; i < node.children.length; i += 1) {
          const ch = node.children[i];
          if (groups.some((g) => matchSingleSelector(ch, g))) out.push(ch);
          visit(ch);
        }
      };
      visit(this);
      return out;
    }
    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, new Set());
      this._listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) {
      this._listeners.get(type)?.delete(fn);
    }
    dispatchEvent(ev) {
      const list = this._listeners.get(ev?.type);
      if (list) {
        for (const fn of Array.from(list)) fn(ev);
      }
      return true;
    }
    focus() {
      this.ownerDocument.activeElement = this;
    }
    blur() {
      if (this.ownerDocument.activeElement === this) this.ownerDocument.activeElement = this.ownerDocument.body;
    }
    click() {
      this.dispatchEvent({ type: 'click', target: this, stopPropagation() {}, preventDefault() {} });
    }
    getContext() {
      return {
        clearRect() {}, save() {}, restore() {}, beginPath() {}, moveTo() {}, lineTo() {},
        arc() {}, fill() {}, stroke() {}, fillRect() {}, rect() {}, setTransform() {}, scale() {},
        createLinearGradient() { return { addColorStop() {} }; },
        createRadialGradient() { return { addColorStop() {} }; }
      };
    }
  }

  const docListeners = new Map();
  const winListeners = new Map();

  const doc = {
    nodeType: 9,
    hidden: false,
    visibilityState: 'visible',
    activeElement: null,
    defaultView: null,
    documentElement: null,
    head: null,
    body: null,
    createElement(tag) { return new MockElement(tag, doc); },
    createElementNS(_ns, tag) { return new MockElement(tag, doc); },
    createTextNode(txt) { return new MockTextNode(txt, doc); },
    getElementById(id) {
      return doc.documentElement.querySelector(`#${id}`);
    },
    querySelector(sel) {
      return doc.documentElement.querySelector(sel);
    },
    querySelectorAll(sel) {
      if (counters.measuring && String(sel || '').trim() === '*') {
        counters.docWildcardQsaCalls += 1;
      }
      return doc.documentElement.querySelectorAll(sel);
    },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      docListeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      const list = docListeners.get(ev?.type);
      if (list) {
        for (const fn of Array.from(list)) fn(ev);
      }
      return true;
    },
    execCommand(cmd, _showUi, val) {
      if (cmd === 'insertText' && doc.activeElement) {
        doc.activeElement.textContent = String(doc.activeElement.textContent || '') + String(val ?? '');
        return true;
      }
      return false;
    }
  };

  doc.documentElement = new MockElement('html', doc);
  doc.documentElement.setAttribute('data-theme', 'dark');
  doc.head = new MockElement('head', doc);
  doc.body = new MockElement('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);
  doc.activeElement = doc.body;

  class MockMutationObserver {
    constructor(cb) {
      this._cb = cb;
      this._targets = [];
      this._connected = false;
    }
    observe(target, opts = {}) {
      if (!target) return;
      this._targets.push({ target, opts: { ...opts } });
      this._connected = true;
      activeObservers.add(this);
    }
    disconnect() {
      this._targets = [];
      this._connected = false;
      activeObservers.delete(this);
    }
    takeRecords() { return []; }
    _matchesRecord(rec) {
      for (const sub of this._targets) {
        const { target, opts } = sub;
        if (!target) continue;
        const targetHit = rec.target === target || (opts.subtree && target.contains?.(rec.target));
        if (!targetHit) continue;
        if (rec.type === 'childList' && opts.childList) return true;
        if (rec.type === 'characterData' && opts.characterData) return true;
        if (rec.type === 'attributes' && opts.attributes) {
          if (!Array.isArray(opts.attributeFilter) || opts.attributeFilter.includes(rec.attributeName)) {
            return true;
          }
        }
      }
      return false;
    }
  }

  class MockResizeObserver {
    constructor(cb) { this._cb = cb; }
    observe() {}
    unobserve() {}
    disconnect() {}
  }

  const lsMap = new Map();
  const localStorageMock = {
    getItem: (k) => (lsMap.has(k) ? lsMap.get(k) : null),
    setItem: (k, v) => lsMap.set(String(k), String(v)),
    removeItem: (k) => lsMap.delete(String(k))
  };

  const requestAnimationFrameMock = (fn) => {
    if (counters.measuring && counters.inObserverDepth > 0) counters.observerRafSchedules += 1;
    const id = rafSeq++;
    rafQueue.set(id, fn);
    return id;
  };
  const cancelAnimationFrameMock = (id) => {
    rafQueue.delete(id);
  };
  const setTimeoutMock = (fn, ms = 0) => {
    if (counters.measuring && counters.inObserverDepth > 0) counters.observerTimerSchedules += 1;
    const id = timeoutSeq++;
    scheduledTimeouts.set(id, { fn, ms });
    return id;
  };
  const clearTimeoutMock = (id) => {
    scheduledTimeouts.delete(id);
  };

  const win = {
    document: doc,
    location: { pathname: '/c/11111111-1111-4111-8111-111111111111', search: '', hash: '', href: 'http://localhost/c/11111111-1111-4111-8111-111111111111' },
    history: {
      pushState(_s, _t, url) {
        win.location.pathname = String(url || '/');
        win.location.href = 'http://localhost' + win.location.pathname;
      }
    },
    localStorage: localStorageMock,
    MutationObserver: MockMutationObserver,
    ResizeObserver: MockResizeObserver,
    Node: { ELEMENT_NODE: 1, TEXT_NODE: 3 },
    Element: MockElement,
    HTMLElement: MockElement,
    CustomEvent: typeof CustomEvent === 'function' ? CustomEvent : class { constructor(t, init) { this.type = t; this.detail = init?.detail; } },
    KeyboardEvent: class { constructor(t, init) { this.type = t; Object.assign(this, init || {}); } },
    performance,
    innerWidth: 1440,
    innerHeight: 900,
    devicePixelRatio: 1,
    requestAnimationFrame: requestAnimationFrameMock,
    cancelAnimationFrame: cancelAnimationFrameMock,
    setTimeout: setTimeoutMock,
    clearTimeout: clearTimeoutMock,
    getComputedStyle(node) {
      if (counters.measuring && counters.inObserverDepth > 0) counters.observerReflowCalls += 1;
      const isDark = doc.documentElement.getAttribute('data-theme') !== 'light';
      return {
        display: node?.hidden ? 'none' : 'block',
        visibility: 'visible',
        opacity: '1',
        position: 'relative',
        fontSize: '14px',
        lineHeight: '20px',
        fontFamily: 'Inter, sans-serif',
        fontWeight: '400',
        letterSpacing: '0px',
        paddingLeft: '8px',
        paddingTop: '6px',
        paddingRight: '8px',
        paddingBottom: '6px',
        color: isDark ? 'rgb(244, 244, 245)' : 'rgb(24, 24, 27)',
        backgroundColor: isDark ? 'rgb(24, 24, 26)' : 'rgb(250, 250, 250)',
        getPropertyValue(prop) {
          if (prop === '--background') return isDark ? '#18181a' : '#fafafa';
          if (prop === '--foreground') return isDark ? '#f4f4f5' : '#18181b';
          return node?.style?.getPropertyValue?.(prop) || '';
        }
      };
    },
    matchMedia() {
      return { matches: false, addEventListener() {}, removeEventListener() {} };
    },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      winListeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      const list = winListeners.get(ev?.type);
      if (list) {
        for (const fn of Array.from(list)) fn(ev);
      }
      return true;
    }
  };
  doc.defaultView = win;

  /**
   * 同步派发一批 MutationRecord 给全部匹配的活跃 MutationObserver，并返回总耗时（ms）。
   */
  function dispatchMutationBatch(records) {
    const start = performance.now();
    counters.inObserverDepth += 1;
    try {
      for (const obs of Array.from(activeObservers)) {
        if (!obs._connected) continue;
        const matched = [];
        for (let i = 0; i < records.length; i += 1) {
          const rec = records[i];
          if (obs._matchesRecord(rec)) matched.push(rec);
        }
        if (matched.length > 0) {
          obs._cb(matched, obs);
        }
      }
    } finally {
      counters.inObserverDepth -= 1;
    }
    return performance.now() - start;
  }

  function flushAllRafs() {
    const list = Array.from(rafQueue.entries());
    rafQueue.clear();
    for (const [, fn] of list) {
      try { fn(performance.now()); } catch { }
    }
  }

  function flushAllTimeouts() {
    const list = Array.from(scheduledTimeouts.entries());
    scheduledTimeouts.clear();
    for (const [, entry] of list) {
      try { entry.fn(); } catch { }
    }
  }

  return {
    doc,
    win,
    localStorageMock,
    activeObservers,
    counters,
    resetCounters,
    dispatchMutationBatch,
    flushAllRafs,
    flushAllTimeouts,
    MockElement
  };
}

/**
 * 构建带左栏 sidebar、主区 [data-testid="conversation-view"] 与底部输入框的真实宿主 DOM 骨架。
 */
function buildRealisticHostLayout(env, { composerInsideConvView = true } = {}) {
  const { doc } = env;

  const shell = doc.createElement('div');
  shell.className = 'agy-shell';
  doc.body.appendChild(shell);

  // 左栏 sidebar：会话列表 + 底部原生设置按钮
  const sidebar = doc.createElement('aside');
  sidebar.className = 'agy-sheet';
  sidebar.setAttribute('data-testid', 'left-sidebar');

  const sidebarToggle = doc.createElement('button');
  sidebarToggle.setAttribute('aria-expanded', 'true');
  sidebarToggle.setAttribute('aria-label', 'Toggle sidebar');
  sidebar.appendChild(sidebarToggle);

  const sidebarList = doc.createElement('div');
  sidebarList.setAttribute('data-testid', 'conversation-list-sidebar');
  const makeSidebarRow = (sid, title) => {
    const row = doc.createElement('div');
    row.setAttribute('data-testid', 'conversation-row-sidebar');
    row.setAttribute('data-cascade-id', sid);
    const link = doc.createElement('a');
    link.setAttribute('href', `/c/${sid}`);
    const titleSpan = doc.createElement('span');
    titleSpan.className = 'truncate';
    titleSpan.textContent = title;
    link.appendChild(titleSpan);
    const actions = doc.createElement('div');
    actions.className = 'agy-row-actions';
    const kebabBtn = doc.createElement('button');
    kebabBtn.setAttribute('data-testid', 'conversation-kebab');
    actions.appendChild(kebabBtn);
    row.appendChild(link);
    row.appendChild(actions);
    return row;
  };
  sidebarList.appendChild(makeSidebarRow('11111111-1111-4111-8111-111111111111', 'Long Session A'));
  sidebarList.appendChild(makeSidebarRow('22222222-2222-4222-8222-222222222222', 'Long Session B'));
  sidebar.appendChild(sidebarList);

  const sidebarFooter = doc.createElement('div');
  sidebarFooter.className = 'sidebar-footer';
  const settingsBtn = doc.createElement('button');
  settingsBtn.setAttribute('data-testid', 'settings-button');
  settingsBtn.textContent = 'Settings';
  sidebarFooter.appendChild(settingsBtn);
  sidebar.appendChild(sidebarFooter);
  shell.appendChild(sidebar);

  // 主区 main + [data-testid="conversation-view"]
  const main = doc.createElement('main');
  const convView = doc.createElement('div');
  convView.setAttribute('data-testid', 'conversation-view');
  convView.setAttribute('data-cascade-id', '11111111-1111-4111-8111-111111111111');
  convView._isLargeChatContainer = true;

  const messageList = doc.createElement('div');
  messageList.setAttribute('data-testid', 'message-list');
  messageList._isLargeChatContainer = true;
  convView.appendChild(messageList);

  // 底部输入框区域
  const composer = doc.createElement('div');
  composer.className = 'surface-composer';
  composer.setAttribute('data-testid', 'agent-input-box');
  const editorWrap = doc.createElement('div');
  editorWrap.className = 'relative w-full';
  const editor = doc.createElement('div');
  editor.setAttribute('data-lexical-editor', 'true');
  editor.setAttribute('contenteditable', 'true');
  editor.setAttribute('role', 'combobox');
  editorWrap.appendChild(editor);
  composer.appendChild(editorWrap);

  const voiceBtn = doc.createElement('button');
  voiceBtn.setAttribute('aria-label', 'Voice input');
  voiceBtn.setAttribute('aria-pressed', 'false');
  composer.appendChild(voiceBtn);

  const sendBtn = doc.createElement('button');
  sendBtn.setAttribute('data-testid', 'send-button');
  composer.appendChild(sendBtn);

  if (composerInsideConvView) {
    convView.appendChild(composer);
  } else {
    main.appendChild(composer);
  }
  main.appendChild(convView);
  shell.appendChild(main);

  return {
    shell,
    sidebar,
    sidebarList,
    sidebarFooter,
    settingsBtn,
    main,
    convView,
    messageList,
    composer,
    editorWrap,
    editor,
    voiceBtn,
    sendBtn,
    makeSidebarRow
  };
}

/**
 * 构建 2,000 个带代码块与多级嵌套的真实长历史聊天消息 DOM 节点。
 */
function createNestedChatMessageNodes(doc, sessionTag, count = 2000) {
  const nodes = new Array(count);
  for (let i = 0; i < count; i += 1) {
    const isUser = (i % 2) === 0;
    const msg = doc.createElement('div');
    msg.setAttribute('data-testid', isUser ? 'user-message' : 'agent-response');
    msg.setAttribute('data-turn-index', String(i));
    msg._isChatMessageNode = true;

    const body = doc.createElement('div');
    body.className = 'msg-body';
    body._isChatMessageNode = true;

    const p = doc.createElement('p');
    p.textContent = `[${sessionTag}#${i}] ${isUser ? '请排查长对话切换时的卡顿问题' : '已检查步骤输出与渲染路径，继续核对下一步日志'}`;
    p._isChatMessageNode = true;
    body.appendChild(p);

    if (!isUser) {
      const pre = doc.createElement('pre');
      pre._isChatMessageNode = true;
      const code = doc.createElement('code');
      code.className = 'language-js';
      code.textContent = `function step_${i}() { return ${i} * 2; }`;
      code._isChatMessageNode = true;
      pre.appendChild(code);
      body.appendChild(pre);
    }

    msg.appendChild(body);
    nodes[i] = msg;
  }
  return nodes;
}

/**
 * 在 vm 沙箱中加载裸脚本模块（project-memory / colors / next-prompt），共享同一模拟 DOM。
 */
function loadVmModules(env, layout) {
  const { doc, win, localStorageMock } = env;

  // 1. project-memory.js
  const pmSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'project-memory.js'), 'utf8');
  const pmSb = {
    document: doc,
    window: win,
    MutationObserver: win.MutationObserver,
    requestAnimationFrame: win.requestAnimationFrame,
    cancelAnimationFrame: win.cancelAnimationFrame,
    setTimeout: win.setTimeout,
    clearTimeout: win.clearTimeout,
    setInterval: () => 0,
    clearInterval: () => {},
    performance,
    console,
    Date, Math, Map, Set, Array, Object, String, Number, Boolean, JSON, Promise, RegExp,
    globalThis: {}
  };
  pmSb.globalThis = pmSb;
  vm.createContext(pmSb);
  vm.runInContext(`${pmSrc}\nthis.__PM__ = { createProjectMemory };`, pmSb);

  // 2. colors.js
  const colorsSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'colors.js'), 'utf8');
  const meterHost = doc.createElement('div');
  meterHost.id = 'ag-context-meter';
  const colorDisposers = new Set();
  const colorsState = { disposed: false };
  const colorsSb = {
    host: meterHost,
    state: colorsState,
    activeDisposers: colorDisposers,
    el: () => null,
    t: (k) => k,
    document: doc,
    window: win,
    localStorage: localStorageMock,
    MutationObserver: win.MutationObserver,
    requestAnimationFrame: win.requestAnimationFrame,
    cancelAnimationFrame: win.cancelAnimationFrame,
    setTimeout: win.setTimeout,
    clearTimeout: win.clearTimeout,
    CustomEvent: win.CustomEvent,
    performance,
    console,
    Date, Math, Map, Set, Symbol, Array, Object, String, Number, Boolean, JSON, Promise, RegExp,
    globalThis: {}
  };
  colorsSb.globalThis = colorsSb;
  vm.createContext(colorsSb);
  vm.runInContext(
    `${colorsSrc}\nthis.__COLORS__ = { resolveTheme, getSystemTheme, dispose: () => { state.disposed = true; for (const fn of Array.from(activeDisposers)) fn(); } };`,
    colorsSb
  );

  // 3. next-prompt.js
  const npSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'next-prompt.js'), 'utf8');
  const npDisposers = new Set();
  const npState = { disposed: false, route: '11111111-1111-4111-8111-111111111111', count: 2, sessionCalls: [] };
  const npSb = {
    state: npState,
    activeDisposers: npDisposers,
    sameRouteId: (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase(),
    document: doc,
    window: win,
    localStorage: localStorageMock,
    MutationObserver: win.MutationObserver,
    requestAnimationFrame: win.requestAnimationFrame,
    cancelAnimationFrame: win.cancelAnimationFrame,
    setTimeout: win.setTimeout,
    clearTimeout: win.clearTimeout,
    CustomEvent: win.CustomEvent,
    AGTypingPredictor: typingPredictorMod,
    performance,
    console,
    Date, Math, Map, Set, Array, Object, String, Number, Boolean, JSON, Promise, RegExp,
    globalThis: {}
  };
  npSb.globalThis = npSb;
  vm.createContext(npSb);
  vm.runInContext(
    `${npSrc}
this.__NP__ = {
  nextPromptState,
  watchNextPromptDraft,
  dismissNextPromptSuggestion,
  extractTurnsFromVisibleConversationDom,
  disposeNextPrompt
};`,
    npSb
  );

  return {
    createProjectMemory: pmSb.__PM__.createProjectMemory,
    colorsApi: colorsSb.__COLORS__,
    nextPromptApi: npSb.__NP__
  };
}

test('Issue #516 全 9 模块 Observer 会话切换 2,000 节点突发风暴 O(1) 隔离、功能回归与零泄漏验证', async (t) => {
  const env = createChatBurstDomEnv();
  const layout = buildRealisticHostLayout(env, { composerInsideConvView: true });

  // 挂接全局 DOM 环境变量以支持 sidebar-account 等直接读全局 document/window 的模块
  const prevGlobals = {
    document: globalThis.document,
    window: globalThis.window,
    MutationObserver: globalThis.MutationObserver,
    ResizeObserver: globalThis.ResizeObserver,
    requestAnimationFrame: globalThis.requestAnimationFrame,
    cancelAnimationFrame: globalThis.cancelAnimationFrame,
    localStorage: globalThis.localStorage,
    setTimeout: globalThis.setTimeout,
    clearTimeout: globalThis.clearTimeout
  };
  globalThis.document = env.doc;
  globalThis.window = env.win;
  globalThis.MutationObserver = env.win.MutationObserver;
  globalThis.ResizeObserver = env.win.ResizeObserver;
  globalThis.requestAnimationFrame = env.win.requestAnimationFrame;
  globalThis.cancelAnimationFrame = env.win.cancelAnimationFrame;
  globalThis.localStorage = env.localStorageMock;
  t.after(() => {
    for (const [k, v] of Object.entries(prevGlobals)) {
      if (v === undefined) delete globalThis[k];
      else globalThis[k] = v;
    }
  });

  // 预加载 3 个裸脚本模块（project-memory / colors / next-prompt）
  const { createProjectMemory, colorsApi, nextPromptApi } = loadVmModules(env, layout);

  // 1. sidebar-account.js
  const saCtrl = sidebarAccountMod.createSidebarAccountController({
    getAccountList: () => [{ email: 'elvis@example.com', active: true }],
    getActiveEmail: () => 'elvis@example.com',
    getQuotaSummary: () => ({}),
    lang: 'zh-CN'
  });
  saCtrl.start({ watchDom: true });

  // 2. sidebar-quick-pin.js
  const quickPinCtrl = sidebarQuickPinMod.createSidebarQuickPinController({
    document: env.doc,
    window: env.win,
    lang: 'zh-CN'
  });
  quickPinCtrl.start();

  // 3. sidebar-status.js（独立启动激活 fallbackObserver）
  const statusCtrl = sidebarStatusMod.createSidebarStatusController({
    document: env.doc,
    window: env.win,
    storage: env.localStorageMock,
    lang: 'zh-CN'
  });
  statusCtrl.start();

  // 4. project-memory.js
  let pmCurrentSid = '11111111-1111-4111-8111-111111111111';
  const pmCtrl = createProjectMemory({
    language: () => 'zh-CN',
    conversation: () => pmCurrentSid,
    openSettings() {},
    request: async () => ({ ok: true, enabled: true, project: 'Demo', workspacePath: '/demo', notes: [] })
  });

  // 5. colors.js（已在 loadVmModules 中激活 themeObserver 与 headStyleObserver）
  assert.equal(colorsApi.resolveTheme(), 'dark');

  // 6. composer-drafts.js（激活 activeDraftObserver + bannerLayoutObserver + bannerVoiceObserver）
  // 预写入旧草稿且保持输入框为空启动，使恢复横幅及其 doc.body subtree bannerLayoutObserver 真实激活参与 2,000 节点风暴压测
  env.localStorageMock.setItem(
    composerDraftsMod.LOCAL_CACHE_KEY,
    JSON.stringify({
      '11111111-1111-4111-8111-111111111111': { text: '已保存的旧草稿内容', updatedAt: Date.now() - 1000, files: [] },
      '22222222-2222-4222-8222-222222222222': { text: '会话 B 的草稿内容', updatedAt: Date.now() - 500, files: [] }
    })
  );
  layout.editor.textContent = '';
  const draftsCtrl = composerDraftsMod.createComposerDraftsController({
    document: env.doc,
    window: env.win,
    storage: env.localStorageMock,
    enabled: true,
    lang: 'zh-CN'
  });
  draftsCtrl.start();
  await draftsCtrl.checkRecovery?.();
  assert.equal(draftsCtrl.getStatus().bannerVisible, true, '预置草稿后恢复横幅（含 bannerLayoutObserver）应真实激活');

  // 7. typing-predictor.js（激活 editorObserver）
  const predictorCtrl = typingPredictorMod.createTypingPredictorController({
    document: env.doc,
    window: env.win,
    enabled: true,
    requestPrediction: async () => ({ ok: true, suggestion: '继续检查日志' })
  });
  predictorCtrl.start();
  layout.editor.focus();
  env.doc.dispatchEvent({ type: 'focusin', target: layout.editor });
  predictorCtrl.notifyTurnCompleted({ editorEl: layout.editor, routeId: '11111111-1111-4111-8111-111111111111', forceShowWhenUnfocused: true });

  // 8. typing-prediction-fx.js（激活 mutationObserver）
  const fxCtrl = typingFxMod.createTypingPredictionFxController({
    document: env.doc,
    window: env.win,
    initialConfig: { enabled: true, predictEnabled: true }
  });
  fxCtrl.start();

  // 9. next-prompt.js（激活 nextPromptObserver）
  nextPromptApi.nextPromptState.editorEl = layout.editor;
  nextPromptApi.nextPromptState.composerEl = layout.composer;
  nextPromptApi.nextPromptState.suggestion = '请继续优化剩余模块';
  nextPromptApi.watchNextPromptDraft(layout.editor);

  // 确认全部模块的 MutationObserver 均已挂载
  assert.ok(env.activeObservers.size >= 8, `应激活至少 8 个 MutationObserver，实际=${env.activeObservers.size}`);

  // 先预置初始 2,000 条消息，避免首次计入冷启动
  let prevMessages = createNestedChatMessageNodes(env.doc, 'init', 2000);
  for (const n of prevMessages) layout.messageList.appendChild(n);

  // 清空初始化期间产生的待执行 rAF/timer
  env.flushAllRafs();
  env.flushAllTimeouts();

  // ============ 压测：连续 5 次历史长会话切换，每次替换 2,000 个嵌套消息 DOM 节点 ============
  env.resetCounters();
  env.counters.measuring = true;

  const perSwitchMs = [];
  const SWITCH_COUNT = 5;
  const NODES_PER_SWITCH = 2000;
  const CHUNK_SIZE = 10; // 每次切换产生 200 条 MutationRecord × 10 节点 = 2,000 added + 2,000 removed

  for (let round = 0; round < SWITCH_COUNT; round += 1) {
    const nextNodes = createNestedChatMessageNodes(env.doc, `sess-${round}`, NODES_PER_SWITCH);
    const removedNodes = prevMessages;

    // 卸载旧 2,000 节点，挂载新 2,000 节点
    for (let i = 0; i < removedNodes.length; i += 1) {
      layout.messageList.removeChild(removedNodes[i]);
    }
    for (let i = 0; i < nextNodes.length; i += 1) {
      layout.messageList.appendChild(nextNodes[i]);
    }
    prevMessages = nextNodes;

    // 构造真实分块 MutationRecord（包含 messageList 级 childList 与深层气泡内 childList）
    const records = [];
    for (let offset = 0; offset < NODES_PER_SWITCH; offset += CHUNK_SIZE) {
      records.push({
        type: 'childList',
        target: layout.messageList,
        addedNodes: nextNodes.slice(offset, offset + CHUNK_SIZE),
        removedNodes: removedNodes.slice(offset, offset + CHUNK_SIZE)
      });
    }
    // 再叠加一批落在消息气泡深层子节点上的局部变更，模拟 React hydration / 代码高亮补充
    for (let k = 0; k < 50; k += 1) {
      const bubbleBody = nextNodes[k * 20]?.firstElementChild;
      if (bubbleBody) {
        records.push({
          type: 'childList',
          target: bubbleBody,
          addedNodes: [bubbleBody.firstElementChild],
          removedNodes: []
        });
      }
    }

    const elapsed = env.dispatchMutationBatch(records);
    perSwitchMs.push(Number(elapsed.toFixed(3)));
  }

  env.counters.measuring = false;
  const maxMs = Math.max(...perSwitchMs);
  const avgMs = Number((perSwitchMs.reduce((a, b) => a + b, 0) / perSwitchMs.length).toFixed(3));

  console.log('[Issue516-AllObservers-Bench]', JSON.stringify({
    activeObserverCount: env.activeObservers.size,
    perSwitchMs,
    maxMs,
    avgMs,
    largeContainerTextReads: env.counters.largeContainerTextReads,
    docWildcardQsaCalls: env.counters.docWildcardQsaCalls,
    chatSubtreeQueryCalls: env.counters.chatSubtreeQueryCalls,
    observerReflowCalls: env.counters.observerReflowCalls,
    observerRafSchedules: env.counters.observerRafSchedules,
    observerTimerSchedules: env.counters.observerTimerSchedules
  }));

  assert.ok(maxMs < 15, `单次 2,000 节点会话切换同步回调耗时应 < 15ms，实际 max=${maxMs}ms, all=${JSON.stringify(perSwitchMs)}`);
  assert.equal(env.counters.largeContainerTextReads, 0, '风暴期间对大消息容器/气泡的 .textContent 全量读取必须为 0');
  assert.equal(env.counters.docWildcardQsaCalls, 0, '风暴期间严禁触发 document.querySelectorAll("*") 全文档重扫');
  assert.equal(env.counters.chatSubtreeQueryCalls, 0, '风暴期间严禁在聊天消息节点子树上运行深层 querySelector/querySelectorAll');
  assert.equal(env.counters.observerReflowCalls, 0, '风暴期间 observer 微任务内同步回流必须为 0');
  assert.equal(env.counters.observerRafSchedules, 0, '纯消息流切换风暴期间不应无谓触发 rAF 重扫调度');
  assert.equal(env.counters.observerTimerSchedules, 0, '纯消息流切换风暴期间不应无谓触发 timer 重扫调度');

  // ============ 额外验证：替换整棵 conversation-view 外层容器节点（target = main）同样零扫描免疫 ============
  env.resetCounters();
  env.counters.measuring = true;
  const freshConvView = env.doc.createElement('div');
  freshConvView.setAttribute('data-testid', 'conversation-view');
  freshConvView.setAttribute('data-cascade-id', '11111111-1111-4111-8111-111111111111');
  freshConvView._isLargeChatContainer = true;
  const freshMsgList = env.doc.createElement('div');
  freshMsgList.setAttribute('data-testid', 'message-list');
  freshMsgList._isLargeChatContainer = true;
  const fresh2k = createNestedChatMessageNodes(env.doc, 'whole-swap', 2000);
  for (const n of fresh2k) freshMsgList.appendChild(n);
  freshConvView.appendChild(freshMsgList);
  freshConvView.appendChild(layout.composer);
  const oldConvView = layout.convView;
  layout.main.removeChild(oldConvView);
  layout.main.appendChild(freshConvView);
  layout.convView = freshConvView;
  layout.messageList = freshMsgList;
  const wholeSwapMs = env.dispatchMutationBatch([{
    type: 'childList',
    target: layout.main,
    addedNodes: [freshConvView],
    removedNodes: [oldConvView]
  }]);
  env.counters.measuring = false;
  assert.ok(wholeSwapMs < 15, `整棵 conversation-view 替换同步耗时应 < 15ms，实际=${wholeSwapMs.toFixed(3)}ms`);
  assert.equal(env.counters.chatSubtreeQueryCalls, 0, '整棵 conversation-view 替换期间严禁扫描其内部 2,000 消息子树');
  assert.equal(env.counters.largeContainerTextReads, 0, '整棵 conversation-view 替换期间严禁全量读取消息文本');
  assert.equal(env.counters.observerReflowCalls, 0, '整棵 conversation-view 替换期间 observer 微任务内严禁同步回流');

  // ============ 额外验证：next-prompt 在 2,000 条消息下仅读取尾部窗口而非全量 2,000 条 ============
  env.resetCounters();
  env.counters.measuring = true;
  const extracted = nextPromptApi.extractTurnsFromVisibleConversationDom({
    editorEl: layout.editor,
    composerEl: layout.composer,
    routeId: '11111111-1111-4111-8111-111111111111'
  });
  env.counters.measuring = false;
  assert.ok(extracted.length > 0 && extracted.length <= 6, `应正确提取尾部对话轮次，实际=${extracted.length}`);
  assert.ok(
    env.counters.largeContainerTextReads < 150,
    `extractTurnsFromVisibleConversationDom 仅应读取尾部有界窗口（2,000 条全量会超 10,000 次），实际读取=${env.counters.largeContainerTextReads}`
  );
  // 确认最后一条确实来自最新一轮 whole-swap 尾部，而非旧历史头部
  assert.ok(
    extracted[extracted.length - 1].text.includes('whole-swap#1999'),
    `尾部提取结果应命中最后一条消息 whole-swap#1999，实际=${extracted[extracted.length - 1]?.text}`
  );

  // ============ 正常功能 100% 回归验证 ============
  // (A) 侧栏新增会话行：sidebar-quick-pin 与 sidebar-status 必须正常响应
  const newRow = layout.makeSidebarRow('33333333-3333-4333-8333-333333333333', 'New Sidebar Session');
  layout.sidebarList.appendChild(newRow);
  env.dispatchMutationBatch([{
    type: 'childList',
    target: layout.sidebarList,
    addedNodes: [newRow],
    removedNodes: []
  }]);
  env.flushAllRafs();
  assert.ok(
    newRow.querySelector('button[data-ag-quick-pin="true"]'),
    '侧栏新增会话行后 sidebar-quick-pin 必须正常挂载置顶星标按钮'
  );
  assert.ok(
    statusCtrl.getPerfStats().batchFlushCount >= 1 || statusCtrl.getPerfStats().fullSyncCount >= 1,
    '侧栏新增会话行后 sidebar-status 必须正常触发增量同步'
  );

  // (B) 侧栏底部原生设置按钮重建：sidebar-account 必须正常检测并重新挂载
  assert.equal(saCtrl.getStateForTest().mounted, true, '初始状态下 sidebar-account 应已健康挂载');
  const oldSettingsBtn = layout.settingsBtn;
  oldSettingsBtn.remove();
  const rebuiltSettingsBtn = env.doc.createElement('button');
  rebuiltSettingsBtn.setAttribute('data-testid', 'settings-button');
  rebuiltSettingsBtn.textContent = 'Settings';
  layout.sidebarFooter.appendChild(rebuiltSettingsBtn);
  env.dispatchMutationBatch([{
    type: 'childList',
    target: layout.sidebarFooter,
    addedNodes: [rebuiltSettingsBtn],
    removedNodes: [oldSettingsBtn]
  }]);
  env.flushAllRafs();
  env.flushAllTimeouts();
  await new Promise((r) => setTimeout(r, 110));
  assert.equal(saCtrl.getStateForTest().mounted, true, '侧栏设置按钮重建后 sidebar-account 必须自动自愈重挂');
  assert.equal(rebuiltSettingsBtn.hidden, true, '自愈重挂后新原生设置按钮应被安全隐藏');

  // (C) 设置弹窗挂载 #agent-permissions：project-memory 必须正常挂载开关行
  const permSec = env.doc.createElement('section');
  permSec.id = 'agent-permissions';
  env.doc.body.appendChild(permSec);
  env.dispatchMutationBatch([{
    type: 'childList',
    target: env.doc.body,
    addedNodes: [permSec],
    removedNodes: []
  }]);
  env.flushAllRafs();
  assert.ok(env.doc.getElementById('ag-ws-memory-setting'), '打开设置弹窗后 project-memory 必须正常挂载设置行');

  // (D) 宿主主题属性切换：colors.js themeObserver 必须正常感知
  env.doc.documentElement.setAttribute('data-theme', 'light');
  env.dispatchMutationBatch([{
    type: 'attributes',
    target: env.doc.documentElement,
    attributeName: 'data-theme'
  }]);
  assert.equal(colorsApi.getSystemTheme(), 'light', 'colors.js 必须正常响应宿主主题切换');

  // (E) 输入框变更：next-prompt 与 composer-drafts 正常响应
  layout.editor.textContent = '新输入的文本';
  env.dispatchMutationBatch([{
    type: 'characterData',
    target: layout.editor.firstChild || layout.editor
  }]);
  assert.equal(nextPromptApi.nextPromptState.suggestion, '', '输入框写入文本后 next-prompt 必须正常自动清除建议');

  // 切会话路由验证 composer-drafts 草稿恢复横幅弹出与点击恢复
  layout.editor.textContent = '';
  env.win.history.pushState({}, '', '/c/22222222-2222-4222-8222-222222222222');
  layout.convView.setAttribute('data-cascade-id', '22222222-2222-4222-8222-222222222222');
  draftsCtrl.syncScope();
  await draftsCtrl.checkRecovery?.();
  assert.equal(draftsCtrl.getStatus().bannerVisible, true, '切会话后 composer-drafts 必须正常弹出目标会话草稿恢复横幅');
  const restoreBtn = draftsCtrl.getBannerHost()?.shadowRoot?.querySelector?.('[data-testid="ag-composer-draft-restore"]');
  assert.ok(restoreBtn, '恢复横幅内应存在恢复按钮');
  restoreBtn.click();
  assert.equal(layout.editor.textContent.trim(), '会话 B 的草稿内容', '点击恢复按钮后 composer-drafts 必须将目标会话草稿精确回填至输入框');

  // ============ 全部 9 个模块 dispose 零泄漏验证 ============
  saCtrl.dispose();
  quickPinCtrl.dispose();
  statusCtrl.dispose();
  pmCtrl.dispose();
  colorsApi.dispose();
  draftsCtrl.dispose();
  predictorCtrl.dispose();
  fxCtrl.dispose();
  nextPromptApi.disposeNextPrompt();

  assert.equal(env.activeObservers.size, 0, `全部 9 个模块 dispose 后活跃 MutationObserver 必须为 0，实际=${env.activeObservers.size}`);
  assert.equal(nextPromptApi.nextPromptState.editorEl, null, 'next-prompt dispose 后不得残留 editorEl 游离 DOM 引用');
  assert.equal(nextPromptApi.nextPromptState.composerEl, null, 'next-prompt dispose 后不得残留 composerEl 游离 DOM 引用');
});

test('Issue #516 退化大容器场景（typing-prediction-fx hostParent=conversation-view & composer-drafts inFlight/reconcile）风暴免疫', (t) => {
  const env = createChatBurstDomEnv();
  const { doc, win } = env;

  // 构造退化布局：editor 直接挂在 conversation-view 下，使 typing-prediction-fx 的 hostParent = conversation-view
  const convView = doc.createElement('div');
  convView.setAttribute('data-testid', 'conversation-view');
  convView.setAttribute('data-cascade-id', '44444444-4444-4444-8444-444444444444');
  convView._isLargeChatContainer = true;
  doc.body.appendChild(convView);

  const messageList = doc.createElement('div');
  messageList.setAttribute('data-testid', 'message-list');
  messageList._isLargeChatContainer = true;
  convView.appendChild(messageList);

  const editor = doc.createElement('div');
  editor.setAttribute('data-lexical-editor', 'true');
  editor.setAttribute('contenteditable', 'true');
  editor.setAttribute('role', 'combobox');
  convView.appendChild(editor);

  const fxCtrl = typingFxMod.createTypingPredictionFxController({
    document: doc,
    window: win,
    initialConfig: { enabled: true, predictEnabled: true }
  });
  fxCtrl.start();
  fxCtrl.setInlinePrediction(editor, { text: '预测建议内容', mode: 'followup', source: 'ai' });

  env.flushAllRafs();
  env.flushAllTimeouts();

  let prevNodes = createNestedChatMessageNodes(doc, 'deg-init', 2000);
  for (const n of prevNodes) messageList.appendChild(n);

  env.resetCounters();
  env.counters.measuring = true;

  const times = [];
  for (let r = 0; r < 5; r += 1) {
    const nextNodes = createNestedChatMessageNodes(doc, `deg-${r}`, 2000);
    for (const n of prevNodes) messageList.removeChild(n);
    for (const n of nextNodes) messageList.appendChild(n);
    const records = [];
    for (let offset = 0; offset < 2000; offset += 20) {
      records.push({
        type: 'childList',
        target: messageList,
        addedNodes: nextNodes.slice(offset, offset + 20),
        removedNodes: prevNodes.slice(offset, offset + 20)
      });
    }
    prevNodes = nextNodes;
    times.push(Number(env.dispatchMutationBatch(records).toFixed(3)));
  }

  env.counters.measuring = false;
  const maxMs = Math.max(...times);
  assert.ok(maxMs < 15, `退化大容器场景单次 2,000 节点切换同步回调耗时应 < 15ms，实际 max=${maxMs}ms`);
  assert.equal(env.counters.chatSubtreeQueryCalls, 0, '退化大容器场景不应在消息流上触发 querySelectorAll/querySelector');
  assert.equal(env.counters.observerReflowCalls, 0, '退化大容器场景不应在 observer 回调内触发同步回流');
  assert.equal(env.counters.observerTimerSchedules, 0, '纯消息流变更不应触发 typing-prediction-fx 定时器重测');

  fxCtrl.dispose();
  assert.equal(env.activeObservers.size, 0, 'typing-prediction-fx dispose 后活跃 observer 必须为 0');
});
