'use strict';
/**
 * Issue #516 & #515 回归压测单测 (tests/meter-issue516-long-session-switch-and-gate.test.js)
 *
 * 覆盖核心验证项：
 * 1. 连续 150 次会话切换 + 一次性插入 2,000 步消息（含代码块、工作步骤、工具栏、图片）的 DOM 突变风暴：
 *    - 断言活跃 MutationObserver 与全局事件监听器数量严格恒定不增长；
 *    - 断言所有模块内部强引用缓存/跟踪集大小受硬上限控制且离树旧节点已回收；
 *    - 断言单次 MutationObserver 回调同步耗时与每帧 rAF 切片同步耗时均 < 35ms，且中途切路由立即丢弃旧队列；
 *    - 断言 session-storage-ui / session-batch-manager 在聊天区 2,000 步风暴期间零阻塞且不重复触发全盘扫描。
 * 2. plugin-gate 在 initialEnabled: false 及运行期切换为 false 后进入新会话路由时：
 *    - 全局硬样式铁闸（data-ag-plugin-disabled="true" + #ag-plugin-disabled-kill-switch）覆盖全部顶栏控件并自愈；
 *    - 阻断未授权重挂载；恢复 enabled: true 后无缝清除铁闸并恢复所有模块。
 * 3. lib/meter-main.js did-navigate-in-page 智能冷却保护、超冷却空闲轻量探测与刷新/崩溃 100% 自动重注入可靠性。
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

process.env.AG_METER_TEST_MODE = '1';

const pluginGateMod = require('../src/renderer/plugin-gate.js');
const codeCollapseMod = require('../src/renderer/code-block-collapse.js');
const turnBranchMod = require('../src/renderer/turn-branch.js');
const workStepsMod = require('../src/renderer/work-steps-translator.js');
const storageUiMod = require('../src/renderer/session-storage-ui.js');
const batchMgrMod = require('../src/renderer/session-batch-manager.js');
require('../src/renderer/media-lightbox.js');
const mediaLightboxMod = globalThis.AGMediaLightbox;

/**
 * 构造可精确审计 MutationObserver、事件监听器与每帧 rAF 切片耗时的轻量浏览器环境。
 */
function createStressDomEnv() {
  const activeObservers = new Set();
  const createdObservers = [];
  const docListeners = [];
  const winListeners = [];
  const rafQueue = new Map();
  let rafSeq = 1;
  let qsaCalls = 0;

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
    contains(it) {
      return this._set.has(String(it));
    }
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
    get textContent() {
      return this.nodeValue;
    }
    set textContent(v) {
      this.nodeValue = String(v ?? '');
    }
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
    // 支持简单后代选择器尾部段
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
    // :not(...) 处理
    const notRe = /:not\(([^)]+)\)/g;
    let nm;
    while ((nm = notRe.exec(rest)) !== null) {
      if (matchSingleSelector(el, nm[1])) return false;
    }
    rest = rest.replace(/:not\([^)]+\)/g, '');

    // [attr...] 条件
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

    // #id
    const idM = rest.match(/#([a-zA-Z0-9_-]+)/);
    if (idM) {
      if (el.id !== idM[1]) return false;
      rest = rest.replace(/#[a-zA-Z0-9_-]+/g, '');
    }

    // .class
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
      this.style = {
        setProperty() {},
        removeProperty() {},
        getPropertyValue() { return ''; }
      };
      this.hidden = false;
      this.disabled = false;
      this.value = '';
      this.type = '';
      this.title = '';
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
    get textContent() {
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
    get innerHTML() { return this._innerHTML || this.textContent; }
    set innerHTML(v) {
      this._innerHTML = String(v ?? '');
      for (const ch of this.childNodes) { ch.parentNode = null; ch.parentElement = null; }
      this.childNodes = [];
      this.children = [];
    }
    setAttribute(k, v) {
      const key = String(k);
      const val = String(v ?? '');
      this._attrs.set(key, val);
      if (key === 'id') this._id = val;
      if (key === 'class') this.classList._syncFrom(val);
    }
    getAttribute(k) {
      const key = String(k);
      return this._attrs.has(key) ? this._attrs.get(key) : null;
    }
    hasAttribute(k) { return this._attrs.has(String(k)); }
    removeAttribute(k) {
      const key = String(k);
      this._attrs.delete(key);
      if (key === 'id') this._id = '';
      if (key === 'class') this.classList._syncFrom('');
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
    insertBefore(child, ref) {
      if (!ref) return this.appendChild(child);
      if (child.parentNode && typeof child.parentNode.removeChild === 'function') {
        child.parentNode.removeChild(child);
      }
      const idx = this.childNodes.indexOf(ref);
      if (idx < 0) return this.appendChild(child);
      child.parentNode = this;
      child.parentElement = this;
      this.childNodes.splice(idx, 0, child);
      if (child.nodeType === 1) {
        const elIdx = this.children.indexOf(ref);
        if (elIdx >= 0) this.children.splice(elIdx, 0, child);
        else this.children.push(child);
      }
      return child;
    }
    removeChild(child) {
      const idx = this.childNodes.indexOf(child);
      if (idx >= 0) this.childNodes.splice(idx, 1);
      if (child.nodeType === 1) {
        const elIdx = this.children.indexOf(child);
        if (elIdx >= 0) this.children.splice(elIdx, 1);
      }
      child.parentNode = null;
      child.parentElement = null;
      return child;
    }
    remove() {
      if (this.parentNode && typeof this.parentNode.removeChild === 'function') {
        this.parentNode.removeChild(this);
      }
    }
    append(...nodes) {
      for (const n of nodes) if (n && typeof n === 'object') this.appendChild(n);
    }
    after(node) {
      if (!this.parentNode) return;
      this.parentNode.insertBefore(node, this.nextSibling);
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
      for (let i = 0; i < groups.length; i += 1) {
        if (matchSingleSelector(this, groups[i])) return true;
      }
      return false;
    }
    closest(sel) {
      let cur = this;
      while (cur && cur.nodeType === 1) {
        if (cur.matches(sel)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
    querySelectorAll(sel) {
      qsaCalls += 1;
      const groups = splitSelectorGroups(sel);
      const out = [];
      const stack = [];
      for (let i = this.children.length - 1; i >= 0; i -= 1) stack.push(this.children[i]);
      while (stack.length > 0) {
        const cur = stack.pop();
        for (let g = 0; g < groups.length; g += 1) {
          if (matchSingleSelector(cur, groups[g])) {
            out.push(cur);
            break;
          }
        }
        for (let i = cur.children.length - 1; i >= 0; i -= 1) stack.push(cur.children[i]);
      }
      return out;
    }
    querySelector(sel) {
      return this.querySelectorAll(sel)[0] || null;
    }
    getBoundingClientRect() {
      return { left: 20, top: 20, right: 820, bottom: 600, width: 800, height: 580 };
    }
    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, new Set());
      this._listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) {
      this._listeners.get(type)?.delete(fn);
    }
    attachShadow() {
      const sr = new MockElement('shadow-root', this.ownerDocument);
      this.shadowRoot = sr;
      return sr;
    }
  }

  class TrackedMutationObserver {
    constructor(cb) {
      this.cb = cb;
      this.active = false;
      this.target = null;
      this.options = null;
      createdObservers.push(this);
    }
    observe(target, options) {
      this.active = true;
      this.target = target;
      this.options = options || {};
      activeObservers.add(this);
    }
    disconnect() {
      this.active = false;
      activeObservers.delete(this);
    }
  }

  const doc = {
    hidden: false,
    visibilityState: 'visible',
    documentElement: null,
    head: null,
    body: null,
    createElement(tag) { return new MockElement(tag, doc); },
    createTextNode(txt) { return new MockTextNode(txt, doc); },
    createTreeWalker(root, whatToShow) {
      const list = [];
      const stack = [root];
      while (stack.length > 0) {
        const n = stack.pop();
        if (!n) continue;
        if (whatToShow === 4 && n.nodeType === 3) list.push(n);
        const kids = n.childNodes || n.children || [];
        for (let i = kids.length - 1; i >= 0; i -= 1) stack.push(kids[i]);
      }
      let idx = 0;
      return {
        nextNode() {
          if (idx >= list.length) return null;
          return list[idx++];
        }
      };
    },
    getElementById(id) {
      const needle = String(id || '');
      const stack = [doc.documentElement];
      while (stack.length > 0) {
        const cur = stack.pop();
        if (!cur) continue;
        if (cur.nodeType === 1 && cur.id === needle) return cur;
        for (let i = (cur.children || []).length - 1; i >= 0; i -= 1) stack.push(cur.children[i]);
      }
      return null;
    },
    querySelector(sel) { return doc.documentElement.querySelector(sel); },
    querySelectorAll(sel) { return doc.documentElement.querySelectorAll(sel); },
    addEventListener(type, fn, opts) {
      docListeners.push({ type, fn, opts });
    },
    removeEventListener(type, fn) {
      for (let i = docListeners.length - 1; i >= 0; i -= 1) {
        if (docListeners[i].type === type && docListeners[i].fn === fn) {
          docListeners.splice(i, 1);
          break;
        }
      }
    }
  };

  doc.documentElement = new MockElement('html', doc);
  doc.head = new MockElement('head', doc);
  doc.body = new MockElement('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  const win = {
    innerWidth: 1440,
    innerHeight: 900,
    location: { href: 'http://127.0.0.1:54321/c/session-0' },
    document: doc,
    MutationObserver: TrackedMutationObserver,
    requestAnimationFrame(cb) {
      const id = rafSeq++;
      rafQueue.set(id, cb);
      return id;
    },
    cancelAnimationFrame(id) {
      rafQueue.delete(id);
    },
    addEventListener(type, fn, opts) {
      winListeners.push({ type, fn, opts });
    },
    removeEventListener(type, fn) {
      for (let i = winListeners.length - 1; i >= 0; i -= 1) {
        if (winListeners[i].type === type && winListeners[i].fn === fn) {
          winListeners.splice(i, 1);
          break;
        }
      }
    },
    getComputedStyle() {
      return {
        fontSize: '16px',
        overflowY: 'auto',
        overflow: 'auto',
        display: 'block',
        visibility: 'visible',
        getPropertyValue() { return ''; }
      };
    }
  };

  function emitMutations(records) {
    const start = performance.now();
    for (const obs of Array.from(activeObservers)) {
      const matched = [];
      for (let i = 0; i < records.length; i += 1) {
        const rec = records[i];
        if (!rec || !rec.target) continue;
        if (obs.target === rec.target || (obs.options.subtree && obs.target?.contains?.(rec.target))) {
          matched.push(rec);
        }
      }
      if (matched.length > 0) {
        obs.cb(matched, obs);
      }
    }
    return performance.now() - start;
  }

  function flushOneRafFrame() {
    const entries = Array.from(rafQueue.entries());
    rafQueue.clear();
    const start = performance.now();
    for (const [, cb] of entries) {
      cb(performance.now());
    }
    return { count: entries.length, durationMs: performance.now() - start };
  }

  return {
    doc,
    win,
    activeObservers,
    createdObservers,
    docListeners,
    winListeners,
    rafQueue,
    emitMutations,
    flushOneRafFrame,
    getQsaCalls: () => qsaCalls
  };
}

test('Issue #516 压测 1：150 次会话切换 + 2,000 步长会话 DOM 突变风暴 -> 监听器/Observer 恒定、缓存受控、单帧 < 35ms、切路由秒丢旧队列', async () => {
  const env = createStressDomEnv();
  const { doc, win } = env;

  // 为 media-lightbox 绑定沙箱全局变量并在 finally 恢复
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevMO = globalThis.MutationObserver;
  const prevRAF = globalThis.requestAnimationFrame;
  const prevCAF = globalThis.cancelAnimationFrame;
  globalThis.document = doc;
  globalThis.window = win;
  globalThis.MutationObserver = win.MutationObserver;
  globalThis.requestAnimationFrame = win.requestAnimationFrame;
  globalThis.cancelAnimationFrame = win.cancelAnimationFrame;

  const sidebar = doc.createElement('div');
  sidebar.setAttribute('data-testid', 'conversation-list-sidebar');
  const header = doc.createElement('div');
  header.setAttribute('data-testid', 'conversation-header');
  const titleSeg = doc.createElement('span');
  titleSeg.setAttribute('data-testid', 'breadcrumb-segment');
  titleSeg.textContent = 'Session 0';
  header.appendChild(titleSeg);

  const chatView = doc.createElement('div');
  chatView.setAttribute('data-testid', 'conversation-view');
  doc.body.appendChild(sidebar);
  doc.body.appendChild(header);
  doc.body.appendChild(chatView);

  let storageFetchCalls = 0;
  const initialSessions = Array.from({ length: 12 }, (_, i) => ({
    conversationId: `session-${i}`,
    title: `Session ${i}`,
    totalBytes: (i + 1) * 1024 * 1024,
    transcriptBytes: 512 * 1024,
    mediaBytes: 256 * 1024,
    tempSystemBytes: 128 * 1024,
    artifactOtherBytes: 128 * 1024,
    reclaimableBytes: 64 * 1024,
    fileCount: 8
  }));

  const codeCtrl = codeCollapseMod.createCodeBlockCollapseController({
    document: doc,
    window: win,
    lang: 'zh-CN',
    prefs: { enabled: true, thresholdLines: 12, previewLines: 6 }
  });
  const turnCtrl = turnBranchMod.createTurnBranchController({
    document: doc,
    window: win,
    t: (k) => k
  });
  const wsCtrl = workStepsMod.createWorkStepsTranslatorController({
    document: doc,
    window: win,
    enabled: true,
    forceActiveForTest: true
  });
  const lightboxCtrl = mediaLightboxMod.createMediaLightbox({
    t: (k) => k,
    mode: 'collapsed',
    lightboxEnabled: true,
    canReadFiles: () => false
  });
  const storageCtrl = storageUiMod.createSessionStorageUiController({
    document: doc,
    window: win,
    lang: 'zh-CN',
    activeConversationId: 'session-0',
    initialSnapshot: { sessions: initialSessions },
    fetchStorageStats: async () => {
      storageFetchCalls += 1;
      return { sessions: initialSessions };
    }
  });
  const batchCtrl = batchMgrMod.createSessionBatchController({
    document: doc,
    window: win,
    lang: 'zh-CN'
  });

  try {
    // 幂等性验证：连续重复调用 start() / mount() 3 次绝不叠加双份 MutationObserver 或事件监听
    for (let r = 0; r < 3; r += 1) {
      codeCtrl.start();
      codeCtrl.mount();
      turnCtrl.observe(chatView);
      turnCtrl.mount(chatView);
      wsCtrl.start();
      wsCtrl.mount();
      lightboxCtrl.start();
      lightboxCtrl.mount();
      storageCtrl.start();
      storageCtrl.mount();
      batchCtrl.start();
      batchCtrl.mount();
    }

    const baselineObservers = env.activeObservers.size;
    const baselineDocListeners = env.docListeners.length;
    const baselineWinListeners = env.winListeners.length;
    const fetchCallsAfterBoot = storageFetchCalls;

    assert.ok(baselineObservers >= 6 && baselineObservers <= 10, `启动后活跃 Observer 应为恒定单份集合，实际=${baselineObservers}`);

    // 1. 模拟连续 150 次会话切换（含侧栏行替换、对话消息增删、工作步骤翻译、代码块折叠、路由变更）
    for (let s = 1; s <= 150; s += 1) {
      win.location.href = `http://127.0.0.1:54321/c/session-${s}`;

      // 替换侧栏中的会话行模拟长运行 DOM 重建
      while (sidebar.children.length > 0) sidebar.removeChild(sidebar.children[0]);
      const row = doc.createElement('div');
      row.setAttribute('data-testid', 'conversation-row-sidebar');
      row.setAttribute('data-cascade-id', `session-${s}`);
      const titleEl = doc.createElement('span');
      titleEl.className = 'truncate';
      titleEl.textContent = `Session ${s}`;
      row.appendChild(titleEl);
      sidebar.appendChild(row);

      // 卸载旧会话消息并挂载新会话 10 步消息
      const removed = chatView.children.slice();
      while (chatView.children.length > 0) chatView.removeChild(chatView.children[0]);

      const addedSteps = [];
      for (let k = 0; k < 10; k += 1) {
        const msg = doc.createElement('div');
        msg.setAttribute('data-testid', 'agent-response');
        const thought = doc.createElement('button');
        thought.textContent = `Thought for ${k + 1}s`;
        msg.appendChild(thought);

        const pre = doc.createElement('pre');
        const code = doc.createElement('code');
        code.textContent = Array.from({ length: 16 }, (_, ln) => `const v_${s}_${k}_${ln} = ${ln};`).join('\n');
        pre.appendChild(code);
        msg.appendChild(pre);

        const tb = doc.createElement('div');
        tb.setAttribute('data-testid', 'cascade-system-message-toolbar');
        const tbRow = doc.createElement('div');
        const cpBtn = doc.createElement('button');
        cpBtn.setAttribute('aria-label', 'Copy');
        tbRow.appendChild(cpBtn);
        tb.appendChild(tbRow);
        msg.appendChild(tb);

        chatView.appendChild(msg);
        addedSteps.push(msg);
      }

      codeCtrl.notifyRouteChange();
      turnCtrl.notifyRouteChange();
      wsCtrl.notifyRouteChange();
      lightboxCtrl.notifyRouteChange();
      storageCtrl.setActiveConversationId(`session-${s}`);
      batchCtrl.sync();

      env.emitMutations([
        { type: 'childList', target: chatView, addedNodes: addedSteps, removedNodes: removed }
      ]);
      env.flushOneRafFrame();
    }

    // 断言 150 次会话切换后：监听器与 Observer 严格恒定零增长，磁盘统计零多余全盘重扫，所有缓存严格有界
    assert.equal(env.activeObservers.size, baselineObservers, '150 次会话切换后活跃 MutationObserver 数量必须严格恒定');
    assert.equal(env.docListeners.length, baselineDocListeners, '150 次会话切换后 document 事件监听器数量必须严格恒定');
    assert.equal(env.winListeners.length, baselineWinListeners, '150 次会话切换后 window 事件监听器数量必须严格恒定');
    assert.equal(storageFetchCalls, fetchCallsAfterBoot, '150 次切会话不得重复触发 session-storage-ui 全盘扫描');

    assert.ok(codeCtrl.getStats().barMapSize <= 600, `code-block-collapse barMap 必须受上限约束，实际=${codeCtrl.getStats().barMapSize}`);
    assert.ok(wsCtrl.getStats().trackedNodeCount <= 2000, `work-steps trackedNodes 必须受上限约束，实际=${wsCtrl.getStats().trackedNodeCount}`);
    assert.ok(wsCtrl.getStats().markedElementCount <= 1500, `work-steps markedElements 必须受上限约束，实际=${wsCtrl.getStats().markedElementCount}`);
    assert.ok(storageCtrl.getStats().knownTitlesCount <= 1000, `session-storage knownTitles 必须受上限约束，实际=${storageCtrl.getStats().knownTitlesCount}`);
    assert.ok(batchCtrl.getStats().rowHandlerCount <= 1500, `session-batch rowClickHandlers 必须清理离树节点并受上限约束，实际=${batchCtrl.getStats().rowHandlerCount}`);
    assert.ok(batchCtrl.getStats().rowHandlerCount <= 5, `旧会话行离开 DOM 后 rowClickHandlers 必须即时回收，实际=${batchCtrl.getStats().rowHandlerCount}`);

    // 2. 一次性插入 2,000 步消息（含代码块、工作步骤、工具栏、图片）的 DOM 突变风暴
    win.location.href = 'http://127.0.0.1:54321/c/session-mega-2000';
    codeCtrl.notifyRouteChange();
    turnCtrl.notifyRouteChange();
    wsCtrl.notifyRouteChange();
    lightboxCtrl.notifyRouteChange();

    const oldChildren = chatView.children.slice();
    while (chatView.children.length > 0) chatView.removeChild(chatView.children[0]);

    const stormNodes = [];
    for (let i = 0; i < 2000; i += 1) {
      const stepEl = doc.createElement('div');
      stepEl.setAttribute('data-testid', 'agent-response');

      const stepHeader = doc.createElement('span');
      stepHeader.textContent = (i % 2 === 0) ? `Thought for ${(i % 9) + 1}s` : 'Explored files, ran command';
      stepEl.appendChild(stepHeader);

      if (i % 5 === 0) {
        const pre = doc.createElement('pre');
        const code = doc.createElement('code');
        code.textContent = Array.from({ length: 16 }, (_, l) => `line_${i}_${l}();`).join('\n');
        pre.appendChild(code);
        stepEl.appendChild(pre);
      }
      if (i % 4 === 0) {
        const tb = doc.createElement('div');
        tb.setAttribute('data-testid', 'cascade-system-message-toolbar');
        const tbRow = doc.createElement('div');
        const cpBtn = doc.createElement('button');
        cpBtn.setAttribute('aria-label', 'Copy');
        tbRow.appendChild(cpBtn);
        tb.appendChild(tbRow);
        stepEl.appendChild(tb);
      }
      if (i % 10 === 0) {
        const img = doc.createElement('img');
        img.setAttribute('src', `https://example.local/img_${i}.png`);
        stepEl.appendChild(img);
      }

      chatView.appendChild(stepEl);
      stormNodes.push(stepEl);
    }

    const mutationCallbackMs = env.emitMutations([
      { type: 'childList', target: chatView, addedNodes: stormNodes, removedNodes: oldChildren }
    ]);

    // 断言 MutationObserver 回调同步阶段零重扫、低耗时 (< 35ms)
    assert.ok(
      mutationCallbackMs < 35,
      `2,000 步 DOM 突变风暴的 MutationObserver 回调总同步耗时必须 < 35ms，实际=${mutationCallbackMs.toFixed(2)}ms`
    );
    assert.equal(storageCtrl.getStats().hasPendingSync, false, '聊天区 2,000 步突变不得唤醒 session-storage-ui 侧栏重扫');
    assert.equal(batchCtrl.getStats().hasPendingSync, false, '聊天区 2,000 步突变不得唤醒 session-batch-manager 侧栏重扫');

    // 跑若干帧 rAF 时间切片，验证每帧同步耗时 < 35ms
    let maxFrameMs = 0;
    let framesRun = 0;
    for (let f = 0; f < 6; f += 1) {
      if (env.rafQueue.size === 0) break;
      const res = env.flushOneRafFrame();
      framesRun += 1;
      if (res.durationMs > maxFrameMs) maxFrameMs = res.durationMs;
      assert.ok(
        res.durationMs < 35,
        `第 ${f + 1} 帧 rAF 切片同步耗时必须 < 35ms，实际=${res.durationMs.toFixed(2)}ms`
      );
    }
    assert.ok(framesRun >= 1, '应通过 rAF 切片帧异步消费突变队列');

    // 3. 验证中途路由再次切换时，所有模块立即丢弃未消费完的旧队列
    win.location.href = 'http://127.0.0.1:54321/c/session-next-instant';
    codeCtrl.notifyRouteChange();
    turnCtrl.notifyRouteChange();
    wsCtrl.notifyRouteChange();
    lightboxCtrl.notifyRouteChange();

    assert.equal(codeCtrl.getStats().pendingAddedCount, 0, '切路由后 code-block-collapse 必须清空旧队列');
    assert.equal(codeCtrl.getStats().pendingPreQueueLength, 0, '切路由后 code-block-collapse pre 切片队列必须归零');
    assert.equal(turnCtrl.getState().pendingDirtyCount, 0, '切路由后 turn-branch 脏节点队列必须归零');
    assert.equal(turnCtrl.getState().pendingToolbarCount, 0, '切路由后 turn-branch toolbar 队列必须归零');
    assert.equal(wsCtrl.getStats().pendingScanRootCount, 0, '切路由后 work-steps 扫描队列必须归零');
    assert.equal(lightboxCtrl.getStats().pendingAddedCount, 0, '切路由后 media-lightbox 增量队列必须归零');
  } finally {
    codeCtrl.dispose();
    turnCtrl.dispose();
    wsCtrl.dispose();
    lightboxCtrl.dispose();
    storageCtrl.dispose();
    batchCtrl.dispose();

    assert.equal(env.activeObservers.size, 0, '全部模块 dispose 后活跃 MutationObserver 必须严格归 0');
    assert.equal(env.docListeners.length, 0, '全部模块 dispose 后 document 监听器必须严格归 0');
    assert.equal(env.winListeners.length, 0, '全部模块 dispose 后 window 监听器必须严格归 0');

    globalThis.document = prevDoc;
    globalThis.window = prevWin;
    globalThis.MutationObserver = prevMO;
    globalThis.requestAnimationFrame = prevRAF;
    globalThis.cancelAnimationFrame = prevCAF;
  }
});

test('Issue #516 回归 2：plugin-gate Disabled 态全局硬样式铁闸（initialEnabled:false & 运行期切关进入新会话）零顶栏控件泄漏', () => {
  const env = createStressDomEnv();
  const { doc, win } = env;

  // 场景 A：initialEnabled: false 启动时首帧即上锁全局硬样式铁闸
  const bootGate = pluginGateMod.createPluginToggleGate({
    initialEnabled: false,
    document: doc,
    MutationObserver: win.MutationObserver,
    requestAnimationFrame: win.requestAnimationFrame,
    cancelAnimationFrame: win.cancelAnimationFrame
  });

  assert.equal(bootGate.isEnabled(), false);
  assert.equal(bootGate.isSuspended(), true);
  assert.equal(bootGate.getStatus().killSwitchActive, true, 'initialEnabled:false 时硬样式铁闸必须立即激活');
  assert.equal(
    doc.documentElement.getAttribute(pluginGateMod.DISABLED_ATTR),
    'true',
    'initialEnabled:false 时 documentElement 必须立即标记 data-ag-plugin-disabled="true"'
  );
  const bootStyle = doc.getElementById(pluginGateMod.DISABLED_STYLE_ID);
  assert.ok(bootStyle, 'initialEnabled:false 时必须注入全局隐藏样式表 #ag-plugin-disabled-kill-switch');
  for (const mustHideSelector of [
    '#ag-context-meter',
    '#ag-om-main-capsule-host',
    '#ag-classic-topbar-strip-host',
    '#ag-topbar-ws-controls',
    '#ag-topbar-storage-wrap',
    '#ag-session-status-pill-host',
    '#ag-overview-mode-toggle-btn',
    '#ag-compact-right-pane-root',
    '#ag-compact-topbar-host',
    '#ag-composer-status-bar',
    '#ag-theme-tri-switch-host'
  ]) {
    assert.ok(
      bootStyle.textContent.includes(mustHideSelector),
      `硬样式铁闸必须覆盖隐藏顶栏/状态栏控件 ${mustHideSelector}`
    );
  }
  assert.ok(bootStyle.textContent.includes('display: none !important'), '硬样式铁闸必须使用 display: none !important');

  // 销毁后应完整移除铁闸属性与样式表
  bootGate.destroy();
  assert.equal(doc.documentElement.getAttribute(pluginGateMod.DISABLED_ATTR), null);
  assert.equal(doc.getElementById(pluginGateMod.DISABLED_STYLE_ID), null);

  // 场景 B：运行期从 enabled:true 切换为 false，随后进入新会话路由并遭遇 DOM 重绘 -> 铁闸自愈 + 阻断重挂载
  let coreMounts = 0;
  let coreDisposes = 0;
  let topbarWidgetMounts = 0;
  let topbarWidgetDisposes = 0;

  const liveGate = pluginGateMod.createPluginToggleGate({
    initialEnabled: true,
    document: doc,
    MutationObserver: win.MutationObserver,
    requestAnimationFrame: win.requestAnimationFrame,
    cancelAnimationFrame: win.cancelAnimationFrame,
    observeTarget: doc.body
  });
  liveGate.register('core-host-ui', {
    order: 10,
    mount: () => { coreMounts += 1; },
    dispose: () => { coreDisposes += 1; }
  });
  liveGate.register('topbar-usage-widgets', {
    order: 20,
    mount: () => { topbarWidgetMounts += 1; },
    dispose: () => { topbarWidgetDisposes += 1; }
  });

  // 激活态下不得注入铁闸样式或标记 disabled
  assert.equal(doc.documentElement.getAttribute(pluginGateMod.DISABLED_ATTR), null);
  assert.equal(doc.getElementById(pluginGateMod.DISABLED_STYLE_ID), null);

  // 运行期停用插件
  const suspendRes = liveGate.setEnabled(false, { reason: 'user_disabled_in_plugins' });
  assert.equal(suspendRes.changed, true);
  assert.equal(coreDisposes, 1);
  assert.equal(topbarWidgetDisposes, 1);
  assert.equal(doc.documentElement.getAttribute(pluginGateMod.DISABLED_ATTR), 'true');
  assert.ok(doc.getElementById(pluginGateMod.DISABLED_STYLE_ID));

  // 模拟停用期间点击进入新会话：宿主重绘 DOM 甚至外部代码误移除了样式表或延迟注册新模块
  const newConv = doc.createElement('div');
  newConv.setAttribute('data-testid', 'conversation-view');
  doc.body.appendChild(newConv);
  doc.getElementById(pluginGateMod.DISABLED_STYLE_ID)?.remove();
  doc.documentElement.removeAttribute(pluginGateMod.DISABLED_ATTR);

  let lateDisposes = 0;
  liveGate.register('late-topbar-widget', {
    order: 30,
    initialMounted: true,
    mount: () => {},
    dispose: () => { lateDisposes += 1; }
  });
  assert.equal(lateDisposes, 1, 'Disabled 态下延迟注册的新顶栏模块必须立即被收敛卸载');

  // DOM 路由变更触发 MutationObserver -> 自动自愈被破坏的铁闸属性与样式表
  env.emitMutations([{ type: 'childList', target: doc.body, addedNodes: [newConv], removedNodes: [] }]);
  assert.equal(
    doc.documentElement.getAttribute(pluginGateMod.DISABLED_ATTR),
    'true',
    'Disabled 态切进新会话发生 DOM 变更后，铁闸属性必须自动保持/自愈为 true'
  );
  assert.ok(
    doc.getElementById(pluginGateMod.DISABLED_STYLE_ID),
    'Disabled 态切进新会话发生 DOM 变更后，铁闸隐藏样式表必须自动存在'
  );

  // 重新启用插件 -> 立即解除铁闸并调用所有注册模块 mount() 无缝恢复
  const resumeRes = liveGate.setEnabled(true, { reason: 'user_reenabled_in_plugins' });
  assert.equal(resumeRes.changed, true);
  assert.equal(liveGate.getStatus().killSwitchActive, false);
  assert.equal(doc.documentElement.getAttribute(pluginGateMod.DISABLED_ATTR), null, '恢复启用后必须移除 disabled 属性');
  assert.equal(doc.getElementById(pluginGateMod.DISABLED_STYLE_ID), null, '恢复启用后必须移除隐藏样式表');
  assert.equal(coreMounts, 1, '恢复启用后应调用 core-host-ui mount()');
  assert.equal(topbarWidgetMounts, 1, '恢复启用后应调用 topbar-usage-widgets mount()');

  liveGate.destroy();
  assert.equal(env.activeObservers.size, 0);
});

test('Issue #516 & #515 回归 3：meter-main did-navigate-in-page 高频切换冷却跳过 + 超期空闲轻量探测 + 刷新/崩溃 100% 重注入', async () => {
  const prevStateDir = process.env.AG_METER_STATE_DIR;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-issue516-main-'));
  process.env.AG_METER_STATE_DIR = tmpDir;

  const mainPath = require.resolve('../lib/meter-main');
  delete require.cache[mainPath];
  const meterMain = require('../lib/meter-main');

  try {
    const wcListeners = new Map();
    const winListeners = new Map();
    const execCalls = [];
    let currentUrl = 'http://127.0.0.1:54321/c/conv-a';
    let rendererInjected = false;

    const mockWc = {
      id: 51601,
      isDestroyed: () => false,
      getURL: () => currentUrl,
      on(evt, fn) {
        if (!wcListeners.has(evt)) wcListeners.set(evt, []);
        wcListeners.get(evt).push(fn);
      },
      once(evt, fn) { this.on(evt, fn); },
      removeListener(evt, fn) {
        const list = wcListeners.get(evt);
        if (!list) return;
        const idx = list.indexOf(fn);
        if (idx >= 0) list.splice(idx, 1);
      },
      async executeJavaScript(code) {
        const str = String(code || '');
        const isProbe = str.includes('window.__AGContextMeter && document.getElementById');
        const callsEnsureAlive = str.includes('ensureAlive');
        execCalls.push({ isProbe, callsEnsureAlive, at: Date.now() });
        if (isProbe) {
          return rendererInjected;
        }
        rendererInjected = true;
        return true;
      }
    };

    const mockWin = {
      id: 516,
      isDestroyed: () => false,
      webContents: mockWc,
      on(evt, fn) {
        if (!winListeners.has(evt)) winListeners.set(evt, []);
        winListeners.get(evt).push(fn);
      },
      once(evt, fn) { this.on(evt, fn); },
      removeListener(evt, fn) {
        const list = winListeners.get(evt);
        if (!list) return;
        const idx = list.indexOf(fn);
        if (idx >= 0) list.splice(idx, 1);
      }
    };

    const emitWc = (evt) => {
      for (const fn of (wcListeners.get(evt) || []).slice()) fn();
    };

    meterMain.installContextMeter(mockWin);

    // 1. 首次加载执行完整注入
    const ok1 = await meterMain.ensureMeterInjected(mockWin, { force: false });
    assert.equal(ok1, true);
    assert.equal(rendererInjected, true);
    const baselineCalls = execCalls.length;
    assert.ok(mockWc.__agLastAliveConfirmedAt > 0, '首次注入成功后必须立即记录存活时间戳');
    assert.equal(mockWc.__agDocumentAliveConfirmed, true);

    // 2. 连续 50 次 SPA 页内切会话（did-navigate-in-page）：在冷却窗口内必须 0 次 executeJavaScript 抢占渲染主线程
    for (let i = 0; i < 50; i += 1) {
      currentUrl = `http://127.0.0.1:54321/c/conv-${i % 2 === 0 ? '210-steps' : '1758-steps'}`;
      emitWc('did-navigate-in-page');
    }
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(
      execCalls.length,
      baselineCalls,
      '已存活同文档在冷却期内连续 50 次 did-navigate-in-page 必须 0 次调用 executeJavaScript'
    );

    // 3. 模拟 90 分钟运行后超出 60s 冷却：did-navigate-in-page 同步瞬间仍必须 0 阻塞，仅延迟到空闲窗口发 1 次轻量无 ensureAlive 探针
    mockWc.__agLastAliveConfirmedAt = Date.now() - (meterMain.IN_PAGE_SKIP_PROBE_COOLDOWN_MS + 5000);
    const beforeExpired = execCalls.length;
    const retExpired = await meterMain.ensureMeterInjected(mockWin, {
      force: false,
      softEvent: true,
      inPageNavigation: true,
      idleProbeDelayMs: 60
    });
    assert.equal(retExpired, true);
    assert.equal(execCalls.length, beforeExpired, '超冷却期切会话瞬间不得同步执行 executeJavaScript');

    await new Promise((r) => setTimeout(r, 120));
    assert.equal(execCalls.length, beforeExpired + 1, '空闲延迟窗口过后应执行且仅执行 1 次轻量探活');
    assert.equal(execCalls[execCalls.length - 1].isProbe, true);
    assert.equal(
      execCalls[execCalls.length - 1].callsEnsureAlive,
      false,
      'SPA 页内空闲探活必须为轻量只读探测，严禁调用重型 ensureAlive() 触发布局计算'
    );

    // 4. 真实跨文档导航/刷新（did-start-loading 不得误清页内冷却，跨文档 did-navigate 立即重置存活标记，did-finish-load 100% 重注入）
    const beforeReload = execCalls.length;
    rendererInjected = false;
    emitWc('did-start-loading');
    assert.equal(mockWc.__agDocumentAliveConfirmed, true, 'did-start-loading 不得误清 SPA 同文档存活标记');
    emitWc('did-navigate', {}, 'https://127.0.0.1:59999/workbench.html?reload=1');
    assert.equal(mockWc.__agDocumentAliveConfirmed, false, '跨文档 did-navigate 必须复位文档存活标记');
    assert.equal(mockWc.__agLastAliveConfirmedAt, 0, '跨文档 did-navigate 必须清零存活时间戳');

    emitWc('did-finish-load');
    await new Promise((r) => setTimeout(r, 40));
    assert.equal(rendererInjected, true, 'did-finish-load 刷新后必须 100% 重新注入');
    assert.ok(execCalls.length > beforeReload);

    // 5. 渲染进程崩溃重建（render-process-gone + dom-ready）：必须复位存活标记并 100% 自动恢复注入
    const beforeCrash = execCalls.length;
    rendererInjected = false;
    emitWc('render-process-gone');
    assert.equal(mockWc.__agDocumentAliveConfirmed, false, 'render-process-gone 必须复位文档存活标记');
    assert.equal(mockWc.__agLastAliveConfirmedAt, 0, 'render-process-gone 必须清零存活时间戳');

    emitWc('dom-ready');
    await new Promise((r) => setTimeout(r, 40));
    assert.equal(rendererInjected, true, 'render-process-gone 后 dom-ready 必须 100% 自动重新注入');
    assert.ok(execCalls.length > beforeCrash);

    // 6. 窗口卸载后清理全部监听器与定时器
    meterMain.detachWindowMeter(mockWin);
    for (const [evt, arr] of wcListeners.entries()) {
      assert.equal(arr.length, 0, `detachWindowMeter 后 webContents 事件 ${evt} 监听必须归 0`);
    }
  } finally {
    if (prevStateDir === undefined) delete process.env.AG_METER_STATE_DIR;
    else process.env.AG_METER_STATE_DIR = prevStateDir;
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { }
  }
});
