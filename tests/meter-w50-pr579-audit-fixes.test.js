'use strict';

process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const collector = require(path.join(ROOT, 'lib', 'meter-collector.js'));
const AGSidebarStatus = require(path.join(ROOT, 'src', 'renderer', 'sidebar-status.js'));
const AGSidebarRecent = require(path.join(ROOT, 'src', 'renderer', 'sidebar-recent.js'));
const { CdpClient, findBrowserExecutable, waitForPageReady } = require(path.join(ROOT, 'tests', 'host-settings-browser-fixture.js'));

function scanOrdinaryCommentsLexical(src) {
  const SLASH = 47;
  const STAR = 42;
  const BACKSLASH = 92;
  const NEWLINE = 10;
  const SQUOTE = 39;
  const DQUOTE = 34;
  const BACKTICK = 96;
  const DOLLAR = 36;
  const LBRACE = 123;
  const RBRACE = 125;

  const htmlOpen = String.fromCharCode(60, 33, 45, 45);
  const htmlClose = String.fromCharCode(45, 45, 62);
  const blockOpen = String.fromCharCode(47, 42);
  const blockClose = String.fromCharCode(42, 47);

  const isDirectiveText = (txt) => (
    /@(?:ag-ide-exclude-(?:start|end)|INSERT_[A-Z0-9_]+)/.test(txt)
    || /BEGIN FSP_PROTO|END FSP_PROTO|MIT License|Permission is hereby granted/i.test(txt)
  );

  const hits = [];
  let i = 0;
  let line = 1;
  const len = src.length;
  let prevTokenType = 'start';
  let prevWord = '';
  const templateBraceStack = [];
  const regexPrefixWords = new Set([
    'return', 'throw', 'case', 'delete', 'void', 'typeof',
    'instanceof', 'in', 'of', 'new', 'yield', 'await', 'else', 'do'
  ]);
  const canStartRegex = () => (
    prevTokenType === 'start'
    || prevTokenType === 'punct'
    || (prevTokenType === 'word' && regexPrefixWords.has(prevWord))
  );

  const scanTemplateChunk = (chunk, startLine) => {
    let pos = 0;
    while (pos < chunk.length) {
      const hIdx = chunk.indexOf(htmlOpen, pos);
      if (hIdx === -1) break;
      const hEnd = chunk.indexOf(htmlClose, hIdx + 4);
      const raw = hEnd >= 0 ? chunk.slice(hIdx, hEnd + 3) : chunk.slice(hIdx, hIdx + 48);
      if (!isDirectiveText(raw)) {
        const nlCount = (chunk.slice(0, hIdx).match(/\n/g) || []).length;
        hits.push({ line: startLine + nlCount, kind: 'template_html', text: raw.slice(0, 80) });
      }
      pos = hEnd >= 0 ? hEnd + 3 : chunk.length;
    }
    pos = 0;
    while (pos < chunk.length) {
      const cIdx = chunk.indexOf(blockOpen, pos);
      if (cIdx === -1) break;
      const cEnd = chunk.indexOf(blockClose, cIdx + 2);
      const raw = cEnd >= 0 ? chunk.slice(cIdx, cEnd + 2) : chunk.slice(cIdx, cIdx + 48);
      if (!isDirectiveText(raw)) {
        const nlCount = (chunk.slice(0, cIdx).match(/\n/g) || []).length;
        hits.push({ line: startLine + nlCount, kind: 'template_block', text: raw.slice(0, 80) });
      }
      pos = cEnd >= 0 ? cEnd + 2 : chunk.length;
    }
  };

  const readTemplateSegment = () => {
    const chunkStart = i;
    const chunkStartLine = line;
    while (i < len) {
      const code = src.charCodeAt(i);
      if (code === BACKSLASH) {
        if (i + 1 < len && src.charCodeAt(i + 1) === NEWLINE) line += 1;
        i += 2;
        continue;
      }
      if (code === NEWLINE) {
        line += 1;
        i += 1;
        continue;
      }
      if (code === BACKTICK) {
        scanTemplateChunk(src.slice(chunkStart, i), chunkStartLine);
        i += 1;
        prevTokenType = 'value';
        prevWord = '';
        return;
      }
      if (code === DOLLAR && i + 1 < len && src.charCodeAt(i + 1) === LBRACE) {
        scanTemplateChunk(src.slice(chunkStart, i), chunkStartLine);
        i += 2;
        templateBraceStack.push(0);
        prevTokenType = 'punct';
        prevWord = '';
        return;
      }
      i += 1;
    }
  };

  while (i < len) {
    const c = src.charCodeAt(i);
    if (c === NEWLINE) { line += 1; i += 1; continue; }
    if (c === 32 || c === 9 || c === 13) { i += 1; continue; }
    if (c === SQUOTE || c === DQUOTE) {
      const q = c;
      i += 1;
      while (i < len) {
        const sc = src.charCodeAt(i);
        if (sc === BACKSLASH) {
          if (i + 1 < len && src.charCodeAt(i + 1) === NEWLINE) line += 1;
          i += 2;
          continue;
        }
        if (sc === NEWLINE) line += 1;
        i += 1;
        if (sc === q) break;
      }
      prevTokenType = 'value';
      prevWord = '';
      continue;
    }
    if (c === BACKTICK) {
      i += 1;
      readTemplateSegment();
      continue;
    }
    if (c === LBRACE) {
      if (templateBraceStack.length > 0) templateBraceStack[templateBraceStack.length - 1] += 1;
      i += 1;
      prevTokenType = 'punct';
      prevWord = '';
      continue;
    }
    if (c === RBRACE) {
      if (templateBraceStack.length > 0 && templateBraceStack[templateBraceStack.length - 1] === 0) {
        templateBraceStack.pop();
        i += 1;
        readTemplateSegment();
        continue;
      }
      if (templateBraceStack.length > 0) templateBraceStack[templateBraceStack.length - 1] -= 1;
      i += 1;
      prevTokenType = 'close';
      prevWord = '';
      continue;
    }
    if (c === SLASH && i + 1 < len) {
      const next = src.charCodeAt(i + 1);
      if (next === SLASH) {
        const nl = src.indexOf('\n', i + 2);
        const raw = nl >= 0 ? src.slice(i, nl) : src.slice(i);
        if (!isDirectiveText(raw)) hits.push({ line, kind: 'line', text: raw.slice(0, 80) });
        i = nl >= 0 ? nl : len;
        continue;
      }
      if (next === STAR) {
        const startLine = line;
        const end = src.indexOf(blockClose, i + 2);
        const raw = end >= 0 ? src.slice(i, end + 2) : src.slice(i);
        if (!isDirectiveText(raw)) hits.push({ line: startLine, kind: 'block', text: raw.slice(0, 80) });
        for (const ch of raw) if (ch === '\n') line += 1;
        i = end >= 0 ? end + 2 : len;
        continue;
      }
      if (canStartRegex()) {
        i += 1;
        let inClass = false;
        while (i < len) {
          const rc = src.charCodeAt(i);
          if (rc === BACKSLASH) { i += 2; continue; }
          if (rc === 91) inClass = true;
          else if (rc === 93) inClass = false;
          else if (rc === SLASH && !inClass) {
            i += 1;
            while (i < len && /[a-z]/i.test(src[i])) i += 1;
            break;
          }
          if (rc === NEWLINE) { line += 1; break; }
          i += 1;
        }
        prevTokenType = 'value';
        prevWord = '';
        continue;
      }
    }
    if (/[A-Za-z0-9_$]/.test(src[i])) {
      const start = i;
      i += 1;
      while (i < len && /[A-Za-z0-9_$]/.test(src[i])) i += 1;
      prevWord = src.slice(start, i);
      prevTokenType = 'word';
      continue;
    }
    const ch = src[i];
    i += 1;
    prevTokenType = (ch === ')' || ch === ']') ? 'close' : 'punct';
    prevWord = '';
  }
  return hits;
}

function createAuditMiniDom(opts = {}) {
  const listenersByTarget = new WeakMap();
  const docListeners = new Map();
  const winListeners = new Map();
  const rafQueue = [];
  let nextRafId = 1;
  const mutationObservers = [];

  class FakeMutationObserver {
    constructor(cb) {
      this._cb = cb;
      this._active = false;
      mutationObservers.push(this);
    }
    observe() { this._active = true; }
    disconnect() { this._active = false; }
    emit(records) {
      if (this._active) this._cb(records);
    }
  }

  class MiniElement {
    constructor(tagName, ownerDocument) {
      this.nodeType = 1;
      this.tagName = String(tagName || 'DIV').toUpperCase();
      this.ownerDocument = ownerDocument;
      this.parentElement = null;
      this.children = [];
      this.attrs = new Map();
      this.dataset = {};
      this.style = {
        setProperty(k, v) { this[k] = v; },
        removeProperty(k) { delete this[k]; }
      };
      this.hidden = false;
      this.disabled = false;
      this.tabIndex = -1;
      this.scrollTop = 0;
      this.offsetHeight = 0;
      this.scrollHeight = 0;
      this.clientHeight = 0;
      this._textContent = '';
      this._innerHTML = '';
      this._rect = { top: 0, left: 0, right: 240, bottom: 0, width: 240, height: 0 };
      this.classList = {
        add: (...cls) => {
          const cur = new Set(String(this.className || '').split(/\s+/).filter(Boolean));
          for (const c of cls) cur.add(c);
          this.className = Array.from(cur).join(' ');
        },
        remove: (...cls) => {
          const cur = new Set(String(this.className || '').split(/\s+/).filter(Boolean));
          for (const c of cls) cur.delete(c);
          this.className = Array.from(cur).join(' ');
        },
        contains: (c) => String(this.className || '').split(/\s+/).includes(c)
      };
    }

    get parentNode() { return this.parentElement; }
    get childNodes() { return this.children; }
    get childElementCount() { return this.children.length; }
    get firstChild() { return this.children[0] || null; }
    get firstElementChild() { return this.children[0] || null; }
    get nextElementSibling() {
      if (!this.parentElement) return null;
      const idx = this.parentElement.children.indexOf(this);
      return idx >= 0 ? (this.parentElement.children[idx + 1] || null) : null;
    }
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === this.ownerDocument.documentElement) return true;
        cur = cur.parentElement;
      }
      return false;
    }
    get id() { return this.attrs.get('id') || ''; }
    set id(v) { this.attrs.set('id', String(v || '')); }
    get className() { return this.attrs.get('class') || ''; }
    set className(v) { this.attrs.set('class', String(v || '')); }
    get title() { return this.attrs.get('title') || ''; }
    set title(v) { this.attrs.set('title', String(v || '')); }
    get textContent() {
      if (this.children.length === 0) return this._textContent;
      return this.children.map((c) => c.textContent).join(' ');
    }
    set textContent(v) {
      this.children = [];
      this._textContent = String(v ?? '');
    }
    get innerHTML() { return this._innerHTML; }
    set innerHTML(v) {
      this.children = [];
      this._innerHTML = String(v ?? '');
    }
    setAttribute(name, val) {
      const k = String(name);
      const v = String(val ?? '');
      this.attrs.set(k, v);
      if (k.startsWith('data-')) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        this.dataset[camel] = v;
      }
    }
    getAttribute(name) {
      const k = String(name);
      return this.attrs.has(k) ? this.attrs.get(k) : null;
    }
    hasAttribute(name) { return this.attrs.has(String(name)); }
    removeAttribute(name) {
      const k = String(name);
      this.attrs.delete(k);
      if (k.startsWith('data-')) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        delete this.dataset[camel];
      }
    }
    appendChild(child) {
      if (!child) return child;
      if (child.parentElement) child.remove();
      child.parentElement = this;
      this.children.push(child);
      return child;
    }
    insertBefore(child, refNode) {
      if (!child) return child;
      if (child.parentElement) child.remove();
      child.parentElement = this;
      if (!refNode) {
        this.children.push(child);
        return child;
      }
      const idx = this.children.indexOf(refNode);
      if (idx === -1) this.children.push(child);
      else this.children.splice(idx, 0, child);
      return child;
    }
    replaceChildren(...nodes) {
      for (const old of this.children) old.parentElement = null;
      this.children = [];
      for (const n of nodes) this.appendChild(n);
    }
    remove() {
      if (!this.parentElement) return;
      const idx = this.parentElement.children.indexOf(this);
      if (idx >= 0) this.parentElement.children.splice(idx, 1);
      this.parentElement = null;
    }
    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentElement;
      }
      return false;
    }
    focus() {
      this.ownerDocument.activeElement = this;
    }
    blur() {
      if (this.ownerDocument.activeElement === this) {
        this.ownerDocument.activeElement = this.ownerDocument.body;
      }
    }
    getBoundingClientRect() {
      const h = this.offsetHeight || this._rect.height || 0;
      return {
        top: this._rect.top,
        left: this._rect.left,
        right: this._rect.right,
        bottom: this._rect.top + h,
        width: this._rect.width,
        height: h
      };
    }
    addEventListener(type, fn, capture = false) {
      if (!listenersByTarget.has(this)) listenersByTarget.set(this, []);
      listenersByTarget.get(this).push({ type, fn, capture: Boolean(capture) });
    }
    removeEventListener(type, fn, capture = false) {
      const list = listenersByTarget.get(this);
      if (!list) return;
      const idx = list.findIndex((x) => x.type === type && x.fn === fn && x.capture === Boolean(capture));
      if (idx >= 0) list.splice(idx, 1);
    }
    dispatchEvent(ev) {
      const e = ev || {};
      if (!e.target) e.target = this;
      e.preventDefault = e.preventDefault || (() => { e.defaultPrevented = true; });
      e.stopPropagation = e.stopPropagation || (() => { e._stopped = true; });
      e.stopImmediatePropagation = e.stopImmediatePropagation || (() => { e._stopped = true; });
      const list = listenersByTarget.get(this) || [];
      for (const item of list.slice()) {
        if (item.type === e.type) item.fn(e);
      }
      return true;
    }
    matches(selector) {
      return matchSelector(this, selector);
    }
    closest(selector) {
      let cur = this;
      while (cur) {
        if (matchSelector(cur, selector)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
    querySelectorAll(selector) {
      const out = [];
      const walk = (node) => {
        for (const ch of node.children) {
          if (matchSelector(ch, selector)) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    }
    querySelector(selector) {
      return this.querySelectorAll(selector)[0] || null;
    }
  }

  function matchSinglePart(el, part) {
    if (!el || el.nodeType !== 1 || !part) return false;
    let s = part.trim();
    if (!s || s === '*') return true;
    const tagMatch = s.match(/^[a-zA-Z][a-zA-Z0-9_-]*/);
    if (tagMatch) {
      if (el.tagName !== tagMatch[0].toUpperCase()) return false;
      s = s.slice(tagMatch[0].length);
    }
    const idMatch = s.match(/#([a-zA-Z0-9_-]+)/);
    if (idMatch) {
      if (el.id !== idMatch[1]) return false;
      s = s.replace(idMatch[0], '');
    }
    const clsRe = /\.([a-zA-Z0-9_-]+)/g;
    let cm;
    while ((cm = clsRe.exec(s)) !== null) {
      if (!el.classList.contains(cm[1])) return false;
    }
    s = s.replace(clsRe, '');
    const attrRe = /\[([a-zA-Z0-9_:-]+)(?:(\^=|\*=|=)"([^"]*)")?\]/g;
    let am;
    while ((am = attrRe.exec(s)) !== null) {
      const [, attrName, op, expected] = am;
      if (!op) {
        if (!el.hasAttribute(attrName)) return false;
      } else {
        const actual = el.getAttribute(attrName);
        if (actual === null) return false;
        if (op === '=' && actual !== expected) return false;
        if (op === '^=' && !actual.startsWith(expected)) return false;
        if (op === '*=' && !actual.includes(expected)) return false;
      }
    }
    return true;
  }

  function matchCompound(el, sel) {
    const clean = String(sel || '').trim();
    if (!clean) return false;
    if (clean.includes('>')) {
      const segs = clean.split('>').map((x) => x.trim()).filter(Boolean);
      if (segs.length === 2 && segs[1] === '*') {
        return Boolean(el.parentElement && matchSinglePart(el.parentElement, segs[0]));
      }
      if (!matchSinglePart(el, segs[segs.length - 1])) return false;
      let cur = el.parentElement;
      for (let i = segs.length - 2; i >= 0; i -= 1) {
        if (!cur || !matchSinglePart(cur, segs[i])) return false;
        cur = cur.parentElement;
      }
      return true;
    }
    const tokens = clean.split(/\s+/).filter(Boolean);
    if (!matchSinglePart(el, tokens[tokens.length - 1])) return false;
    let cur = el.parentElement;
    for (let i = tokens.length - 2; i >= 0; i -= 1) {
      let found = false;
      while (cur) {
        if (matchSinglePart(cur, tokens[i])) {
          found = true;
          cur = cur.parentElement;
          break;
        }
        cur = cur.parentElement;
      }
      if (!found) return false;
    }
    return true;
  }

  function matchSelector(el, selector) {
    const parts = String(selector || '').split(',').map((x) => x.trim()).filter(Boolean);
    for (const part of parts) {
      if (matchCompound(el, part)) return true;
    }
    return false;
  }

  const doc = {
    nodeType: 9,
    hidden: false,
    visibilityState: 'visible',
    activeElement: null,
    documentElement: null,
    head: null,
    body: null,
    defaultView: null,
    createElement(tag) { return new MiniElement(tag, doc); },
    createElementNS(_ns, tag) { return new MiniElement(tag, doc); },
    createTextNode(txt) { return { nodeType: 3, textContent: String(txt ?? ''), parentElement: null }; },
    getElementById(id) { return doc.documentElement.querySelector(`#${id}`); },
    querySelector(sel) { return doc.documentElement.querySelector(sel); },
    querySelectorAll(sel) { return doc.documentElement.querySelectorAll(sel); },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      docListeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      const list = Array.from(docListeners.get(ev.type) || []);
      for (const fn of list) fn(ev);
      return true;
    }
  };
  doc.documentElement = new MiniElement('html', doc);
  doc.head = new MiniElement('head', doc);
  doc.body = new MiniElement('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  const win = {
    document: doc,
    innerWidth: 1280,
    innerHeight: 800,
    screenX: 120,
    screenY: 80,
    location: { pathname: '/c/s-1', search: '', href: 'http://localhost/c/s-1' },
    history: {
      pushState(_st, _t, url) {
        const s = String(url || '');
        const [p, q] = s.split('?');
        win.location.pathname = p || '/';
        win.location.search = q ? `?${q}` : '';
        win.location.href = `http://localhost${s}`;
      }
    },
    MutationObserver: FakeMutationObserver,
    CustomEvent: class CustomEvent {
      constructor(type, init = {}) {
        this.type = type;
        this.detail = init.detail;
      }
    },
    matchMedia: () => ({ matches: false }),
    getComputedStyle: () => ({ overflowY: 'auto', overflow: 'auto' }),
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    requestAnimationFrame: opts.manualRaf
      ? (fn) => {
        const id = nextRafId++;
        rafQueue.push({ id, fn });
        return id;
      }
      : undefined,
    cancelAnimationFrame: opts.manualRaf
      ? (id) => {
        const idx = rafQueue.findIndex((x) => x.id === id);
        if (idx >= 0) rafQueue.splice(idx, 1);
      }
      : undefined,
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      winListeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      const list = Array.from(winListeners.get(ev.type) || []);
      for (const fn of list) fn(ev);
      return true;
    }
  };
  doc.defaultView = win;

  const flushRaf = () => {
    const batch = rafQueue.splice(0, rafQueue.length);
    for (const item of batch) item.fn(Date.now());
    return batch.length;
  };

  return { doc, win, docListeners, winListeners, flushRaf, mutationObservers };
}

function createMemoryStorage() {
  const m = new Map();
  return {
    getItem(k) { return m.has(k) ? m.get(k) : null; },
    setItem(k, v) { m.set(String(k), String(v)); },
    removeItem(k) { m.delete(String(k)); }
  };
}

test('F-01: Spacer height lock eliminates :has() in host Light DOM and prevents workspace-folder height inflation', async () => {
  const lightDomAuditTargets = [
    'src/renderer/sidebar-recent.js',
    'src/renderer/sidebar-status.js',
    'src/renderer/session-storage-ui.js',
    'src/renderer/session-batch-manager.js'
  ];
  for (const rel of lightDomAuditTargets) {
    const raw = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.equal(raw.includes(':has('), false, `${rel} must contain zero :has() selectors`);
  }

  const { doc, win } = createAuditMiniDom();
  const storage = createMemoryStorage();
  const hostWrap = doc.createElement('div');
  const sidebarList = doc.createElement('div');
  sidebarList.setAttribute('data-testid', 'conversation-list-sidebar');
  sidebarList.setAttribute('data-sidebar-scroll-container', 'true');
  const virtualInner = doc.createElement('div');

  const pinnedHdrWrap = doc.createElement('div');
  pinnedHdrWrap.setAttribute('data-index', '0');
  const pinnedHdr = doc.createElement('div');
  pinnedHdr.setAttribute('data-testid', 'section-header');
  pinnedHdr.setAttribute('data-section-id', 'pinned');
  pinnedHdrWrap.appendChild(pinnedHdr);

  const spacerWrap = doc.createElement('div');
  spacerWrap.setAttribute('data-index', '3');
  spacerWrap.__reactFiber$mock = { key: 'spacer-section-pinned', return: null };
  spacerWrap.offsetHeight = 168;
  const spInner = doc.createElement('div');
  spInner.style.height = '12px';
  spacerWrap.appendChild(spInner);

  const mainHdrWrap = doc.createElement('div');
  mainHdrWrap.setAttribute('data-index', '4');
  const mainHdr = doc.createElement('div');
  mainHdr.setAttribute('data-testid', 'section-header');
  mainHdr.setAttribute('data-section-id', 'main-section-header');
  mainHdrWrap.appendChild(mainHdr);

  virtualInner.appendChild(pinnedHdrWrap);
  virtualInner.appendChild(spacerWrap);
  virtualInner.appendChild(mainHdrWrap);
  sidebarList.appendChild(virtualInner);
  hostWrap.appendChild(sidebarList);
  doc.body.appendChild(hostWrap);

  const base = Date.now() - 100000;
  sidebarList.__reactFiber$mock = {
    memoizedProps: {
      value: {
        store: {
          getState: () => ({
            trajectorySummaries: {
              summaries: {
                s1: { summary: 'Task 1', lastUserInputTime: base + 10000, lastModifiedTime: base + 10000 }
              }
            }
          }),
          subscribe: () => () => {}
        }
      }
    },
    return: null
  };

  const ctrl = AGSidebarRecent.createSidebarRecentController({
    document: doc,
    window: win,
    storage,
    enabled: true,
    limit: 5
  });
  ctrl.start();
  const sec = ctrl.getSectionEl();
  sec.offsetHeight = 156;
  ctrl.refresh();

  const lockStyleEl = doc.getElementById(AGSidebarRecent.SPACER_LOCK_STYLE_ID);
  assert.ok(lockStyleEl && lockStyleEl.textContent.length > 0);
  assert.equal(lockStyleEl.textContent.includes(':has('), false);
  assert.ok(lockStyleEl.textContent.includes('[data-index="3"]:empty'));
  assert.ok(lockStyleEl.textContent.includes('[data-index="3"] > :only-child:empty'));
  ctrl.dispose();

  const browserInfo = findBrowserExecutable();
  const browserPath = typeof browserInfo === 'string' ? browserInfo : browserInfo?.path;
  if (!browserPath) return;

  const lockRule = `[data-testid="conversation-list-sidebar"] [data-index="3"]:empty, [data-testid="conversation-list-sidebar"] [data-index="3"] > :only-child:empty { min-height: 180px !important; }`;
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>
    body{margin:0;padding:0;}
    .folder-row{height:32px;display:flex;align-items:center;}
    ${lockRule}
  </style></head><body>
    <div data-testid="conversation-list-sidebar">
      <div id="empty-spacer" data-index="3"><div style="height:12px;"></div></div>
    </div>
  </body></html>`;

  const server = http.createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-f01-cdp-'));
  let proc = null;
  let cdp = null;
  try {
    proc = spawn(browserPath, [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      '--remote-debugging-port=0',
      `--user-data-dir=${userDataDir}`,
      `http://127.0.0.1:${port}/`
    ], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });

    const wsUrl = await new Promise((resolve, reject) => {
      let buf = '';
      const timer = setTimeout(() => reject(new Error('CDP timeout')), 15000);
      const onData = (chunk) => {
        buf += chunk.toString('utf8');
        const m = buf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
        if (m) {
          clearTimeout(timer);
          resolve(m[1]);
        }
      };
      proc.stderr.on('data', onData);
      proc.stdout.on('data', onData);
      proc.on('exit', (code) => { clearTimeout(timer); reject(new Error(`Browser exited ${code}`)); });
    });

    const targets = await new Promise((resolve, reject) => {
      const baseHttp = wsUrl.replace(/^ws:\/\//, 'http://').replace(/\/devtools\/browser\/.*$/, '/json/list');
      http.get(baseHttp, (res) => {
        let body = '';
        res.on('data', (d) => { body += d; });
        res.on('end', () => { try { resolve(JSON.parse(body)); } catch (e) { reject(e); } });
      }).on('error', reject);
    });
    const pageTarget = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
    assert.ok(pageTarget);
    cdp = new CdpClient(pageTarget.webSocketDebuggerUrl);
    await cdp.connect();
    await waitForPageReady(cdp, 'document.readyState === "complete" && Boolean(document.getElementById("empty-spacer"))');

    const evalRes = await cdp.send('Runtime.evaluate', {
      returnByValue: true,
      expression: `(() => {
        const list = document.querySelector('[data-testid="conversation-list-sidebar"]');
        const emptySpacer = document.getElementById('empty-spacer');
        const lockedEmptyH = Math.round(emptySpacer.getBoundingClientRect().height);

        const sec = document.createElement('section');
        sec.style.height = '64px';
        sec.textContent = 'Recent';
        emptySpacer.appendChild(sec);
        const afterAttachH = Math.round(emptySpacer.getBoundingClientRect().height);

        emptySpacer.remove();
        const folderHost = document.createElement('div');
        folderHost.setAttribute('data-index', '3');
        const folderBtn = document.createElement('button');
        folderBtn.className = 'folder-row';
        folderBtn.setAttribute('data-testid', 'workspace-folder-header');
        folderBtn.textContent = 'Pinned Folder';
        folderHost.appendChild(folderBtn);
        list.appendChild(folderHost);
        const folderHostH = Math.round(folderHost.getBoundingClientRect().height);

        return { lockedEmptyH, afterAttachH, folderHostH };
      })()`
    });
    const val = evalRes?.result?.value;
    assert.equal(val.lockedEmptyH, 180, 'Empty single-child spacer must hold 180px lock height before section re-attachment');
    assert.equal(val.afterAttachH, 76, 'Once section attaches, spacer lock must release so natural 12+64=76px height takes over');
    assert.equal(val.folderHostH, 32, 'Shifted workspace folder row at same data-index must never be inflated by spacer lock');
  } finally {
    try { await cdp?.close?.(); } catch { }
    try { if (proc && proc.pid) process.kill(proc.pid); } catch { }
    try { server.close(); } catch { }
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch { }
  }
});

test('F-02: Lexical 0-ordinary-comment gate across all PR #579 touched source and test files', () => {
  const checkedFiles = [
    'src/renderer/sidebar-recent.js',
    'src/renderer/sidebar-status.js',
    'src/renderer/context-settings-ui.js',
    'src/renderer/main.js',
    'src/renderer/session-storage-ui.js',
    'src/renderer/session-batch-manager.js',
    'lib/meter-collector.js',
    'tests/meter-sidebar-recent.test.js',
    'tests/meter-w35-req4-recent-sessions-native-menu.test.js',
    'tests/meter-issue265-pdf-viewer-perf.test.js',
    'tests/meter-w50-pr579-audit-fixes.test.js'
  ];

  for (const rel of checkedFiles) {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    const hits = scanOrdinaryCommentsLexical(src);
    assert.equal(
      hits.length,
      0,
      `${rel} must have 0 ordinary comments, found ${hits.length}: ${JSON.stringify(hits.slice(0, 5))}`
    );
  }
});

test('F-03: Order-Frozen state machine heals window blur, detached/hidden/scrolled-away section, and non-edit focus idle timeout without blurring DOM focus', async () => {
  const { doc, win } = createAuditMiniDom();
  const storage = createMemoryStorage();
  const base = Date.now() - 600000;

  const hostWrap = doc.createElement('div');
  const listEl = doc.createElement('div');
  listEl.setAttribute('data-testid', 'conversation-list-sidebar');
  listEl.setAttribute('data-sidebar-scroll-container', 'true');
  const vInner = doc.createElement('div');
  const row0 = doc.createElement('div');
  row0.setAttribute('data-index', '0');
  vInner.appendChild(row0);
  listEl.appendChild(vInner);
  hostWrap.appendChild(listEl);
  doc.body.appendChild(hostWrap);

  const summaries = {
    's-1': { summary: 'One', lastUserInputTime: base + 300000, lastModifiedTime: base + 300000, createdTime: base + 10000 },
    's-2': { summary: 'Two', lastUserInputTime: base + 200000, lastModifiedTime: base + 200000, createdTime: base + 20000 },
    's-3': { summary: 'Three', lastUserInputTime: base + 100000, lastModifiedTime: base + 100000, createdTime: base + 30000 }
  };
  listEl.__reactFiber$mock = {
    memoizedProps: {
      groups: [{ id: 'g1', label: 'WS', conversationIds: ['s-1', 's-2', 's-3'] }],
      store: {
        getState: () => ({ trajectorySummaries: { summaries } }),
        subscribe: () => () => {}
      }
    },
    return: null
  };

  const ctrl = AGSidebarRecent.createSidebarRecentController({
    document: doc,
    window: win,
    storage,
    enabled: true,
    limit: 3,
    sortBy: 'last_active',
    orderFreezeLeaveGraceMs: 40,
    orderFreezeBlurGraceMs: 40,
    orderFreezeClickCooldownMs: 60,
    orderFreezeFocusIdleMs: 110
  });
  ctrl.start();

  const secEl = ctrl.getSectionEl();
  assert.deepEqual(ctrl.getState().renderedIds, ['s-1', 's-2', 's-3']);

  secEl.dispatchEvent({ type: 'mouseenter' });
  summaries['s-3'].lastModifiedTime = base + 500000;
  AGSidebarStatus.invalidateHostSidebarContextCache(doc);
  ctrl.syncAll();
  assert.equal(ctrl.getState().orderFrozen, true);
  assert.equal(ctrl.getState().pendingOrderDirty, true);
  assert.deepEqual(ctrl.getState().renderedIds, ['s-1', 's-2', 's-3']);

  doc.hidden = false;
  win.screenX = 120;
  win.screenY = 80;
  win.dispatchEvent({ type: 'blur' });
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(ctrl.getState().orderFrozen, false, 'Non-minimized window blur (Alt+Tab) must release hover freeze after grace');
  assert.equal(ctrl.getState().pendingOrderDirty, false);
  assert.deepEqual(ctrl.getState().renderedIds, ['s-3', 's-1', 's-2']);

  const firstRow = secEl.querySelector('[data-ag-recent-row="true"]');
  firstRow.focus();
  secEl.dispatchEvent({ type: 'focusin', target: firstRow });
  summaries['s-2'].lastModifiedTime = base + 550000;
  AGSidebarStatus.invalidateHostSidebarContextCache(doc);
  ctrl.syncAll();
  assert.equal(ctrl.getState().orderFrozen, true);
  assert.deepEqual(ctrl.getState().renderedIds, ['s-3', 's-1', 's-2']);

  await new Promise((r) => setTimeout(r, 55));
  secEl.dispatchEvent({ type: 'keydown', key: 'ArrowDown', target: firstRow });
  await new Promise((r) => setTimeout(r, 65));
  assert.equal(ctrl.getState().orderFrozen, true, 'Active keyboard navigation must refresh non-edit focus idle timer');

  await new Promise((r) => setTimeout(r, 140));
  assert.equal(ctrl.getState().orderFrozen, false, 'Idle non-edit focus must release freeze automatically');
  assert.equal(doc.activeElement, firstRow, 'Releasing order freeze must preserve DOM focus for accessibility');
  assert.deepEqual(ctrl.getState().renderedIds, ['s-2', 's-3', 's-1']);

  const renameInput = doc.createElement('input');
  renameInput.setAttribute('data-testid', 'ag-sbr-rename-input');
  secEl.appendChild(renameInput);
  renameInput.focus();
  secEl.dispatchEvent({ type: 'focusin', target: renameInput });
  await new Promise((r) => setTimeout(r, 150));
  win.dispatchEvent({ type: 'blur' });
  await new Promise((r) => setTimeout(r, 70));
  assert.equal(ctrl.getState().renderedIds[0], 's-2', 'Text input editing focus must not be interrupted by idle release or blur');
  renameInput.remove();
  secEl.dispatchEvent({ type: 'focusout', relatedTarget: null });
  await new Promise((r) => setTimeout(r, 70));

  const scrollSlotEl = ctrl.getScrollSlotEl();
  assert.ok(scrollSlotEl, 'Expected fallback-scroll-away scrollSlotEl');
  secEl.dispatchEvent({ type: 'mouseenter' });
  summaries['s-1'].lastModifiedTime = base + 600000;
  AGSidebarStatus.invalidateHostSidebarContextCache(doc);
  ctrl.syncAll();
  assert.equal(ctrl.getState().orderFrozen, true);
  assert.deepEqual(ctrl.getState().renderedIds, ['s-2', 's-3', 's-1']);

  scrollSlotEl.setAttribute('data-scrolled-away', 'true');
  assert.equal(ctrl.getState().orderFrozen, false, 'Scrolled-away section must auto-clear stale hover lock');

  scrollSlotEl.setAttribute('data-scrolled-away', 'false');
  secEl.dispatchEvent({ type: 'mouseenter' });
  ctrl.syncAll();
  secEl.remove();
  assert.equal(ctrl.getState().orderFrozen, false, 'Disconnected section must auto-clear stale hover lock');

  ctrl.dispose();
});

test('F-04: last_user_prompt comparator aligns 1:1 monotonically with trailing display timestamp in sidebar-recent and sidebar-status', () => {
  const now = 1770000000000;
  const twoWeeksAgo = now - 14 * 86400 * 1000;
  const oneMinAgo = now - 60 * 1000;
  const thirtyDaysAgo = now - 30 * 86400 * 1000;

  assert.equal(
    AGSidebarRecent.resolveEffectiveLastPromptMs({ lastUserPromptMs: 0, createdAtMs: oneMinAgo, lastActiveMs: now }),
    oneMinAgo
  );
  assert.equal(
    AGSidebarStatus.resolveEffectiveLastPromptMs({ lastUserPromptMs: 0, createdAtMs: 0, lastActiveMs: twoWeeksAgo }),
    twoWeeksAgo
  );

  const candidates = [
    { id: 'old-prompt', title: 'Old Prompt', lastUserPromptMs: twoWeeksAgo, createdAtMs: thirtyDaysAgo, lastActiveMs: twoWeeksAgo },
    { id: 'brand-new', title: 'Brand New', lastUserPromptMs: 0, createdAtMs: oneMinAgo, lastActiveMs: oneMinAgo },
    { id: 'bg-noisy-old', title: 'Old BG Noise', lastUserPromptMs: 0, createdAtMs: thirtyDaysAgo, lastActiveMs: now },
    { id: 'legacy-active-only', title: 'Legacy Active Only', lastUserPromptMs: 0, createdAtMs: 0, lastActiveMs: now - 3600 * 1000 }
  ];

  const selected = AGSidebarRecent.selectRecentSessions(candidates, {}, { limit: 4, sortBy: 'last_user_prompt' });
  assert.deepEqual(
    selected.items.map((x) => x.id),
    ['brand-new', 'legacy-active-only', 'old-prompt', 'bg-noisy-old'],
    'New session without lastUserPromptMs must rank above 14-day-old session, while old session with bg noise stays at bottom'
  );

  const displayTimes = selected.items.map((it) => AGSidebarRecent.resolveRecentDisplayTimeMs(it, 'last_user_prompt'));
  for (let i = 1; i < displayTimes.length; i += 1) {
    assert.ok(displayTimes[i - 1] >= displayTimes[i], `Display timestamps must be monotonically non-increasing: ${JSON.stringify(displayTimes)}`);
  }

  const { doc, win } = createAuditMiniDom();
  const storage = createMemoryStorage();
  const hostWrap = doc.createElement('div');
  const listEl = doc.createElement('div');
  listEl.setAttribute('data-testid', 'conversation-list-sidebar');
  const vInner = doc.createElement('div');
  for (const id of ['old-prompt', 'brand-new']) {
    const wrap = doc.createElement('div');
    const row = doc.createElement('div');
    row.setAttribute('data-testid', 'conversation-row-sidebar');
    row.setAttribute('data-cascade-id', id);
    const title = doc.createElement('span');
    title.setAttribute('data-testid', 'conversation-title');
    title.textContent = id;
    row.appendChild(title);
    wrap.appendChild(row);
    vInner.appendChild(wrap);
  }
  listEl.appendChild(vInner);
  hostWrap.appendChild(listEl);
  doc.body.appendChild(hostWrap);

  const statusMap = {
    'old-prompt': { status: 'in_progress', updatedAt: twoWeeksAgo },
    'brand-new': { status: 'in_progress', updatedAt: oneMinAgo }
  };
  listEl.__reactFiber$mock = {
    memoizedProps: {
      groups: [{ id: 'g1', label: 'WS', conversationIds: ['old-prompt', 'brand-new'] }],
      store: {
        getState: () => ({
          trajectorySummaries: {
            summaries: {
              'old-prompt': { summary: 'Old Prompt', lastUserInputTime: twoWeeksAgo, createdTime: thirtyDaysAgo, lastModifiedTime: twoWeeksAgo },
              'brand-new': { summary: 'Brand New', lastUserInputTime: 0, createdTime: oneMinAgo, lastModifiedTime: oneMinAgo }
            }
          }
        })
      }
    },
    return: null
  };

  const statusCtrl = AGSidebarStatus.createSidebarStatusController({
    document: doc,
    window: win,
    storage,
    filterBarEnabled: true,
    iconEnabled: true,
    recentEnabled: true,
    recentLimit: 1,
    recentSyncFilterLimit: true,
    recentSortBy: 'last_user_prompt',
    readStatusMap: () => statusMap
  });
  statusCtrl.start();
  statusCtrl.setSelectedStatuses(['in_progress']);
  const resultsEl = statusCtrl.getFilterResultsEl();
  const shownIds = Array.from(resultsEl.querySelectorAll('[data-ag-sb-result-row="true"]')).map((el) => el.getAttribute('data-cascade-id'));
  assert.deepEqual(shownIds, ['brand-new'], 'sidebar-status recent filter truncation must align with resolveEffectiveLastPromptMs');
  statusCtrl.dispose();
});

test('F-05: 0-pinned deep scroll batches layout reads in single rAF and steady-state syncAllCore skips full-document menu scans', () => {
  const { doc, win, flushRaf, mutationObservers } = createAuditMiniDom({ manualRaf: true });
  const storage = createMemoryStorage();
  const base = Date.now() - 300000;

  const hostWrap = doc.createElement('div');
  hostWrap.offsetHeight = 600;
  const listEl = doc.createElement('div');
  listEl.setAttribute('data-testid', 'conversation-list-sidebar');
  listEl.setAttribute('data-sidebar-scroll-container', 'true');
  listEl.offsetHeight = 600;
  const vInner = doc.createElement('div');
  const idx0 = doc.createElement('div');
  idx0.setAttribute('data-index', '0');
  vInner.appendChild(idx0);
  listEl.appendChild(vInner);
  hostWrap.appendChild(listEl);
  doc.body.appendChild(hostWrap);

  listEl.__reactFiber$mock = {
    memoizedProps: {
      groups: [{ id: 'g1', label: 'WS', conversationIds: ['s-1', 's-2'] }],
      store: {
        getState: () => ({
          trajectorySummaries: {
            summaries: {
              's-1': { summary: 'One', lastUserInputTime: base + 20000, lastModifiedTime: base + 20000 },
              's-2': { summary: 'Two', lastUserInputTime: base + 10000, lastModifiedTime: base + 10000 }
            }
          }
        }),
        subscribe: () => () => {}
      }
    },
    return: null
  };

  let menuScanQueries = 0;
  const origDocQsa = doc.querySelectorAll.bind(doc);
  doc.querySelectorAll = (sel) => {
    if (String(sel).includes('[role="menu"]') && String(sel).includes('[data-radix-menu-content]')) {
      menuScanQueries += 1;
    }
    return origDocQsa(sel);
  };

  const ctrl = AGSidebarRecent.createSidebarRecentController({
    document: doc,
    window: win,
    storage,
    enabled: true,
    limit: 5
  });
  ctrl.start();
  assert.equal(menuScanQueries, 1, 'Initial startup syncAllCore should scan customizer menus once');

  for (let i = 0; i < 5; i += 1) {
    ctrl.syncAll();
    ctrl.refresh();
  }
  assert.equal(menuScanQueries, 1, 'Steady-state syncAllCore / refresh must perform zero full-document menu scans');

  const secEl = ctrl.getSectionEl();
  secEl.offsetHeight = 160;
  ctrl.refresh();

  let secRectReads = 0;
  const origSecRect = secEl.getBoundingClientRect.bind(secEl);
  secEl.getBoundingClientRect = () => {
    secRectReads += 1;
    return origSecRect();
  };

  for (let step = 1; step <= 10; step += 1) {
    listEl.scrollTop = step * 100;
    listEl.dispatchEvent({ type: 'scroll' });
  }
  assert.equal(secRectReads, 0, 'Synchronous scroll handler must perform zero getBoundingClientRect calls before rAF');

  const ran = flushRaf();
  assert.equal(ran, 1, '10 rapid scroll events must coalesce into a single rAF callback');
  assert.equal(ctrl.getState().stickyBarActive, true);
  assert.equal(ctrl.getState().scrollAwayOffset, 160);

  secRectReads = 0;
  listEl.scrollTop = 1400;
  listEl.dispatchEvent({ type: 'scroll' });
  flushRaf();
  assert.equal(secRectReads, 0, 'Steady-state deep scroll with collapsed scrollAwayOffset must reuse cached natural height without re-measuring sectionEl');

  const customizerMenu = doc.createElement('div');
  customizerMenu.setAttribute('role', 'menu');
  const grpItem = doc.createElement('div');
  grpItem.textContent = 'Group by';
  const filtItem = doc.createElement('div');
  filtItem.textContent = 'Last activity';
  const advItem = doc.createElement('div');
  advItem.textContent = 'Auto pin';
  customizerMenu.appendChild(grpItem);
  customizerMenu.appendChild(filtItem);
  customizerMenu.appendChild(advItem);
  doc.body.appendChild(customizerMenu);

  const obs = mutationObservers[mutationObservers.length - 1];
  assert.ok(obs);
  obs.emit([{ type: 'childList', target: doc.body, addedNodes: [customizerMenu], removedNodes: [] }]);
  assert.equal(menuScanQueries, 2, 'MutationObserver detecting a new menu candidate must trigger on-demand menu scan');
  assert.ok(customizerMenu.querySelector('[data-ag-recent-menu-entry="true"]'), 'On-demand scan must inject Recent sessions menu entry');

  ctrl.dispose();
});

test('F-06: Lite Low-Memory Mode (data-ag-lite-mode) disables animations and smooth scrolling and unbinds symmetrically on dispose', () => {
  const recentCss = AGSidebarRecent.buildSidebarRecentCss();
  assert.ok(recentCss.includes('html[data-ag-lite-mode="true"] .ag-sbr-sticky-slot'));
  assert.ok(recentCss.includes('html[data-ag-lite-mode="true"] .ag-sbr-section .ag-sb-status-icon'));
  assert.ok(recentCss.includes('body[data-ag-lite-mode="true"] .ag-sbr-section .ag-sb-status-icon'));

  const { doc, win, docListeners, winListeners } = createAuditMiniDom();
  const storage = createMemoryStorage();
  const hostWrap = doc.createElement('div');
  const listEl = doc.createElement('div');
  listEl.setAttribute('data-testid', 'conversation-list-sidebar');
  listEl.setAttribute('data-sidebar-scroll-container', 'true');
  const scrollToCalls = [];
  listEl.scrollTo = (arg) => { scrollToCalls.push(arg); };
  const vInner = doc.createElement('div');
  const pinnedHdrWrap = doc.createElement('div');
  pinnedHdrWrap.setAttribute('data-index', '0');
  const pinnedHdr = doc.createElement('div');
  pinnedHdr.setAttribute('data-testid', 'pinned-section-header');
  pinnedHdrWrap.appendChild(pinnedHdr);
  const spacerWrap = doc.createElement('div');
  spacerWrap.setAttribute('data-index', '1');
  spacerWrap.__reactFiber$mock = { key: 'spacer-section-pinned', return: null };
  spacerWrap.appendChild(doc.createElement('div'));
  vInner.appendChild(pinnedHdrWrap);
  vInner.appendChild(spacerWrap);
  listEl.appendChild(vInner);
  hostWrap.appendChild(listEl);
  doc.body.appendChild(hostWrap);

  const base = Date.now() - 60000;
  listEl.__reactFiber$mock = {
    memoizedProps: {
      groups: [{ id: 'g1', label: 'WS', conversationIds: ['s-1'] }],
      store: {
        getState: () => ({
          trajectorySummaries: {
            summaries: { 's-1': { summary: 'Running', lastUserInputTime: base, lastModifiedTime: base } }
          }
        }),
        subscribe: () => () => {}
      }
    },
    return: null
  };

  const ctrl = AGSidebarRecent.createSidebarRecentController({
    document: doc,
    window: win,
    storage,
    enabled: true,
    limit: 5,
    statusIconEnabled: true,
    readStatusMap: () => ({ 's-1': { status: 'in_progress', updatedAt: base } })
  });
  ctrl.start();

  const iconEl = () => ctrl.getSectionEl()?.querySelector('[data-ag-sidebar-status="icon"]');
  assert.equal(iconEl()?.getAttribute('data-animated'), 'true');
  ctrl.scrollBackToRecent();
  assert.equal(scrollToCalls[scrollToCalls.length - 1]?.behavior, 'smooth');

  doc.documentElement.setAttribute('data-ag-lite-mode', 'true');
  win.dispatchEvent(new win.CustomEvent('ag-lite-mode-change', { detail: { enabled: true } }));
  assert.equal(iconEl()?.getAttribute('data-animated'), 'false', 'Lite mode must disable row status icon animation immediately');
  ctrl.scrollBackToRecent();
  assert.equal(scrollToCalls[scrollToCalls.length - 1]?.behavior, 'auto', 'Lite mode must downgrade scrollBackToRecent to behavior: auto');

  doc.documentElement.removeAttribute('data-ag-lite-mode');
  doc.dispatchEvent(new win.CustomEvent('ag-lite-mode-change', { detail: { enabled: false } }));
  assert.equal(iconEl()?.getAttribute('data-animated'), 'true', 'Disabling lite mode must restore status icon animation');
  ctrl.scrollBackToRecent();
  assert.equal(scrollToCalls[scrollToCalls.length - 1]?.behavior, 'smooth');

  assert.equal(winListeners.get('ag-lite-mode-change')?.size || 0, 1);
  assert.equal(docListeners.get('ag-lite-mode-change')?.size || 0, 1);
  ctrl.dispose();
  assert.equal(winListeners.get('ag-lite-mode-change')?.size || 0, 0, 'dispose must unbind window ag-lite-mode-change');
  assert.equal(docListeners.get('ag-lite-mode-change')?.size || 0, 0, 'dispose must unbind document ag-lite-mode-change');
});

test('F-07: getPluginSettings is pure read-only with zero disk writes and marks existing configs for incremental V2 migration persistence', () => {
  const cases = [
    {
      name: 'legacy explicit last_active',
      initialUiPrefs: { sidebarRecentEnabled: true, sidebarRecentSortBy: 'last_active' },
      expectedSort: 'last_user_prompt'
    },
    {
      name: 'legacy implicit undefined sortBy',
      initialUiPrefs: { sidebarRecentEnabled: true },
      expectedSort: 'last_user_prompt'
    },
    {
      name: 'legacy explicit created_at',
      initialUiPrefs: { sidebarRecentEnabled: true, sidebarRecentSortBy: 'created_at' },
      expectedSort: 'created_at'
    },
    {
      name: 'legacy explicit status_priority',
      initialUiPrefs: { sidebarRecentEnabled: true, sidebarRecentSortBy: 'status_priority' },
      expectedSort: 'status_priority'
    }
  ];

  for (const tc of cases) {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-f07-mig-'));
    try {
      const settingsPath = path.join(tmpDir, 'custom_plan_v1.json');
      const rawJson = JSON.stringify({ version: 1, uiPreferences: tc.initialUiPrefs }, null, 2);
      fs.writeFileSync(settingsPath, rawJson, 'utf8');

      const readRes = collector.getPluginSettings({ stateDir: tmpDir });
      assert.equal(readRes.sidebarRecentSortBy, tc.expectedSort, `${tc.name}: resolved sort mismatch`);
      assert.equal(readRes.sidebarRecentSortByV2Migrated, true, `${tc.name}: logical V2 migrated flag must be true`);
      assert.equal(readRes.sidebarRecentSortByV2MigrationPending, true, `${tc.name}: must signal incremental persistence pending`);
      assert.equal(fs.readFileSync(settingsPath, 'utf8'), rawJson, `${tc.name}: pure read getPluginSettings must never mutate disk file`);

      collector.savePluginSettings({
        sidebarRecentSortBy: readRes.sidebarRecentSortBy,
        sidebarRecentSortByV2Migrated: true
      }, { stateDir: tmpDir });

      const diskAfter = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
      assert.equal(diskAfter.uiPreferences.sidebarRecentSortBy, tc.expectedSort);
      assert.equal(diskAfter.uiPreferences.sidebarRecentSortByV2Migrated, true);

      const secondRead = collector.getPluginSettings({ stateDir: tmpDir });
      assert.equal(secondRead.sidebarRecentSortBy, tc.expectedSort);
      assert.equal(secondRead.sidebarRecentSortByV2Migrated, true);
      assert.equal(secondRead.sidebarRecentSortByV2MigrationPending, false);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }

  const freshDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-f07-fresh-'));
  try {
    const freshRes = collector.getPluginSettings({ stateDir: freshDir });
    assert.equal(freshRes.sidebarRecentSortBy, 'last_user_prompt');
    assert.equal(freshRes.sidebarRecentSortByV2MigrationPending, false);
    assert.equal(fs.existsSync(path.join(freshDir, 'custom_plan_v1.json')), false, 'Fresh read must not create settings file on disk');
  } finally {
    fs.rmSync(freshDir, { recursive: true, force: true });
  }

  const mainSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'main.js'), 'utf8');
  assert.ok(mainSrc.includes('settingsRes.sidebarRecentSortByV2MigrationPending === true'));
  assert.ok(mainSrc.includes('diskMigrationPatch.sidebarRecentSortByV2Migrated = true'));
});

test('F-08: normalizeSessionIdKey blocks prototype keys and control chars, and sanitizeDecorationStack blocks unsafe SVG url()/expression() attributes', () => {
  const blockedKeys = ['__proto__', 'constructor', 'prototype', 'toString', 'valueOf', 'TOSTRING', 'VALUEOF', 'abc\u0000def', 'abc\ndef', 'abc\u001fdef', 'abc\u007fdef'];
  for (const bad of blockedKeys) {
    assert.equal(AGSidebarRecent.normalizeSessionIdKey(bad), '', `AGSidebarRecent must reject "${JSON.stringify(bad)}"`);
    assert.equal(AGSidebarStatus.normalizeSessionIdKey(bad), '', `AGSidebarStatus must reject "${JSON.stringify(bad)}"`);
  }
  assert.equal(
    AGSidebarRecent.normalizeSessionIdKey('12345678-1234-1234-1234-123456789ABC'),
    '12345678-1234-1234-1234-123456789abc'
  );
  assert.equal(AGSidebarRecent.normalizeSessionIdKey('session-alpha_1'), 'session-alpha_1');

  const protoCheck = AGSidebarRecent.selectRecentSessions([
    { id: '__proto__', title: 'Bad1', lastUserPromptMs: 1770000000000 },
    { id: 'toString', title: 'Bad2', lastUserPromptMs: 1770000000000 },
    { id: 'valid-1', title: 'Good', lastUserPromptMs: 1770000000000 }
  ], {}, { limit: 5 });
  assert.deepEqual(protoCheck.items.map((x) => x.id), ['valid-1']);

  const { doc } = createAuditMiniDom();
  const stack = doc.createElement('span');
  const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('fill', 'url(https://evil.example/a.svg#x)');
  svg.setAttribute('stroke', 'url(#bad-stroke)');
  svg.setAttribute('transform', 'expression(alert(1))');
  svg.setAttribute('filter', 'url(#f)');
  svg.setAttribute('clip-path', 'url(#c)');
  svg.setAttribute('mask', 'url(#m)');

  const safePath = doc.createElementNS('http://www.w3.org/2000/svg', 'path');
  safePath.setAttribute('d', 'M2 2 L14 14');
  safePath.setAttribute('fill', 'currentColor');
  safePath.setAttribute('stroke', '#22c55e');
  safePath.setAttribute('transform', 'translate(1 1)');
  svg.appendChild(safePath);
  stack.appendChild(svg);

  const sanitized = AGSidebarRecent.sanitizeDecorationStack(stack);
  assert.ok(sanitized && sanitized.spec);
  const svgSpec = sanitized.spec.children[0];
  assert.equal(svgSpec.tag, 'svg');
  assert.equal(svgSpec.attrs.fill, undefined, 'Unsafe SVG fill url(...) must be stripped');
  assert.equal(svgSpec.attrs.stroke, undefined, 'Unsafe SVG stroke url(...) must be stripped');
  assert.equal(svgSpec.attrs.transform, undefined, 'Unsafe SVG transform expression(...) must be stripped');
  assert.equal(svgSpec.attrs.filter, undefined, 'Unsafe SVG filter must be stripped');
  assert.equal(svgSpec.attrs['clip-path'], undefined, 'Unsafe SVG clip-path must be stripped');
  assert.equal(svgSpec.attrs.mask, undefined, 'Unsafe SVG mask must be stripped');

  const pathSpec = svgSpec.children[0];
  assert.equal(pathSpec.attrs.fill, 'currentColor', 'Safe SVG fill must be preserved');
  assert.equal(pathSpec.attrs.stroke, '#22c55e', 'Safe SVG stroke must be preserved');
  assert.equal(pathSpec.attrs.transform, 'translate(1 1)', 'Safe SVG transform must be preserved');
});
