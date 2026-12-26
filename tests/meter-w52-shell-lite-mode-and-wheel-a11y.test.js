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
const { createSidebarAccountController } = require(path.join(ROOT, 'src', 'renderer', 'sidebar-account.js'));
const statusPillMod = require(path.join(ROOT, 'src', 'renderer', 'status-pill.js'));
const mtbMod = require(path.join(ROOT, 'src', 'renderer', 'morph-indicator-toolbar.js'));
const { findBrowserExecutable } = require(path.join(ROOT, 'tests', 'host-settings-browser-fixture.js'));

const TRI_SWITCH_SRC = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'theme-tri-switch.js'), 'utf8');
const SIDEBAR_ACCOUNT_SRC = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'sidebar-account.js'), 'utf8');
const STATUS_PILL_SRC = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'status-pill.js'), 'utf8');
const MTB_SRC = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'morph-indicator-toolbar.js'), 'utf8');

function loadThemeTriSwitchModule() {
  const win = {};
  const fn = new Function('window', 'module', 'exports', `${TRI_SWITCH_SRC}\n;`);
  fn(win, {}, {});
  return win.AGThemeTriSwitch;
}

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

  const isAllowedDirective = (txt) => /@(?:ag-ide-exclude-(?:start|end)|INSERT_[A-Z0-9_]+)/.test(txt);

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

  const scanStringChunk = (chunk, startLine, kindPrefix) => {
    let pos = 0;
    while (pos < chunk.length) {
      const hIdx = chunk.indexOf(htmlOpen, pos);
      if (hIdx === -1) break;
      const hEnd = chunk.indexOf(htmlClose, hIdx + 4);
      const raw = hEnd >= 0 ? chunk.slice(hIdx, hEnd + 3) : chunk.slice(hIdx, hIdx + 48);
      if (!isAllowedDirective(raw)) {
        const nlCount = (chunk.slice(0, hIdx).match(/\n/g) || []).length;
        hits.push({ line: startLine + nlCount, kind: `${kindPrefix}_html`, text: raw.slice(0, 80) });
      }
      pos = hEnd >= 0 ? hEnd + 3 : chunk.length;
    }
    pos = 0;
    while (pos < chunk.length) {
      const cIdx = chunk.indexOf(blockOpen, pos);
      if (cIdx === -1) break;
      const cEnd = chunk.indexOf(blockClose, cIdx + 2);
      const raw = cEnd >= 0 ? chunk.slice(cIdx, cEnd + 2) : chunk.slice(cIdx, cIdx + 48);
      if (!isAllowedDirective(raw)) {
        const nlCount = (chunk.slice(0, cIdx).match(/\n/g) || []).length;
        hits.push({ line: startLine + nlCount, kind: `${kindPrefix}_css`, text: raw.slice(0, 80) });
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
        scanStringChunk(src.slice(chunkStart, i), chunkStartLine, 'template');
        i += 1;
        prevTokenType = 'value';
        prevWord = '';
        return;
      }
      if (code === DOLLAR && i + 1 < len && src.charCodeAt(i + 1) === LBRACE) {
        scanStringChunk(src.slice(chunkStart, i), chunkStartLine, 'template');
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
      const strStart = i + 1;
      const strStartLine = line;
      i += 1;
      while (i < len) {
        const sc = src.charCodeAt(i);
        if (sc === BACKSLASH) {
          if (i + 1 < len && src.charCodeAt(i + 1) === NEWLINE) line += 1;
          i += 2;
          continue;
        }
        if (sc === NEWLINE) line += 1;
        if (sc === q) {
          scanStringChunk(src.slice(strStart, i), strStartLine, 'string');
          i += 1;
          break;
        }
        i += 1;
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
        if (!isAllowedDirective(raw)) hits.push({ line, kind: 'js_line', text: raw.slice(0, 80) });
        i = nl >= 0 ? nl : len;
        continue;
      }
      if (next === STAR) {
        const startLine = line;
        const end = src.indexOf(blockClose, i + 2);
        const raw = end >= 0 ? src.slice(i, end + 2) : src.slice(i);
        if (!isAllowedDirective(raw)) hits.push({ line: startLine, kind: 'js_block', text: raw.slice(0, 80) });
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

function parseRgbaChannels(cssColor) {
  const s = String(cssColor || '').trim();
  const m = s.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)/i);
  if (m) {
    return {
      r: Number(m[1]),
      g: Number(m[2]),
      b: Number(m[3]),
      a: m[4] === undefined ? 1 : Number(m[4])
    };
  }
  const cs = s.match(/color\(\s*srgb\s+([-+\d.eE]+)\s+([-+\d.eE]+)\s+([-+\d.eE]+)(?:\s*\/\s*([-+\d.eE]+))?\s*\)/i);
  if (cs) {
    return {
      r: Number(cs[1]) * 255,
      g: Number(cs[2]) * 255,
      b: Number(cs[3]) * 255,
      a: cs[4] === undefined ? 1 : Number(cs[4])
    };
  }
  return null;
}

function computeContrastRatio(fgCss, bgCss) {
  const fg = parseRgbaChannels(fgCss);
  const bg = parseRgbaChannels(bgCss);
  if (!fg || !bg) return 0;
  const relLum = (c) => {
    const ch = [c.r, c.g, c.b].map((v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
  };
  const l1 = relLum(fg);
  const l2 = relLum(bg);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

function createTrackedShellDom() {
  const winListeners = new Map();
  const docListeners = new Map();
  const observers = [];
  let nowMs = 10000;
  let timerSeq = 1;
  let rafSeq = 1;
  const timers = new Map();
  const rafs = new Map();

  class TrackedMutationObserver {
    constructor(cb) {
      this._cb = cb;
      this.targets = [];
      this.disconnected = false;
      observers.push(this);
    }
    observe(target, options) {
      this.targets.push({ target, options });
    }
    disconnect() {
      this.disconnected = true;
      this.targets = [];
    }
    notifyAttr(targetNode, attrName) {
      if (this.disconnected) return;
      const hit = this.targets.some((entry) => {
        if (entry.target !== targetNode) return false;
        const filter = entry.options?.attributeFilter;
        return !Array.isArray(filter) || filter.includes(attrName);
      });
      if (hit) {
        this._cb([{ type: 'attributes', target: targetNode, attributeName: attrName }], this);
      }
    }
  }

  function parseHtmlInto(parent, html, ownerDoc) {
    const src = String(html || '');
    const stack = [parent];
    const tokenRe = /<(\/?)([a-zA-Z][a-zA-Z0-9-]*)([^>]*?)(\/?)>|([^<]+)/g;
    const voidTags = new Set(['input', 'img', 'br', 'hr', 'meta', 'link', 'path', 'circle', 'rect', 'ellipse', 'line', 'polygon', 'polyline', 'stop']);
    let m;
    while ((m = tokenRe.exec(src)) !== null) {
      if (m[5] !== undefined) {
        const txt = m[5];
        if (txt.trim()) {
          const cur = stack[stack.length - 1];
          if (cur && cur._children.length === 0) cur._text += txt;
        }
        continue;
      }
      const isClose = m[1] === '/';
      const tag = m[2].toLowerCase();
      const attrStr = m[3] || '';
      const selfClose = m[4] === '/' || voidTags.has(tag);
      if (isClose) {
        while (stack.length > 1) {
          const popped = stack.pop();
          if (String(popped.tagName || '').toLowerCase() === tag) break;
        }
        continue;
      }
      const el = ownerDoc.createElement(tag);
      const attrRe = /([a-zA-Z_:][a-zA-Z0-9_.:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
      let am;
      while ((am = attrRe.exec(attrStr)) !== null) {
        el.setAttribute(am[1], am[2] ?? am[3] ?? am[4] ?? '');
      }
      stack[stack.length - 1].appendChild(el);
      if (!selfClose) stack.push(el);
    }
  }

  function matchSingle(el, sel) {
    const s = String(sel || '').trim();
    if (!s || !el || el.nodeType !== 1) return false;
    if (s === '*') return true;
    let rest = s;
    const tagM = rest.match(/^([a-zA-Z0-9_-]+)/);
    if (tagM) {
      if (String(el.tagName || '').toLowerCase() !== tagM[1].toLowerCase()) return false;
      rest = rest.slice(tagM[0].length);
    }
    while (rest.length > 0) {
      if (rest[0] === '#') {
        const m = rest.match(/^#([a-zA-Z0-9_-]+)/);
        if (!m || el.id !== m[1]) return false;
        rest = rest.slice(m[0].length);
      } else if (rest[0] === '.') {
        const m = rest.match(/^\.([a-zA-Z0-9_-]+)/);
        if (!m || !el.classList.contains(m[1])) return false;
        rest = rest.slice(m[0].length);
      } else if (rest[0] === '[') {
        const m = rest.match(/^\[([a-zA-Z0-9_:-]+)(?:=(?:"([^"]*)"|'([^']*)'|([^\]]*)))?\]/);
        if (!m) return false;
        const attrName = m[1];
        const expected = m[2] ?? m[3] ?? m[4];
        if (expected === undefined) {
          if (attrName === 'hidden') { if (!el.hidden) return false; }
          else if (attrName === 'disabled') { if (!el.disabled && !el.hasAttribute('disabled')) return false; }
          else if (!el.hasAttribute(attrName)) return false;
        } else if (el.getAttribute(attrName) !== expected) {
          return false;
        }
        rest = rest.slice(m[0].length);
      } else if (rest.startsWith(':not(')) {
        const end = rest.indexOf(')');
        if (end < 0) return false;
        if (matchSingle(el, rest.slice(5, end))) return false;
        rest = rest.slice(end + 1);
      } else {
        return false;
      }
    }
    return true;
  }

  function matchesList(el, selector) {
    if (!selector) return false;
    for (const part of String(selector).split(',')) {
      const tokens = part.trim().split(/\s+/).filter(Boolean);
      if (tokens.length === 1) {
        if (matchSingle(el, tokens[0])) return true;
      } else if (tokens.length > 1 && matchSingle(el, tokens[tokens.length - 1])) {
        let cur = el.parentElement;
        let idx = tokens.length - 2;
        while (cur && idx >= 0) {
          if (matchSingle(cur, tokens[idx])) idx -= 1;
          cur = cur.parentElement;
        }
        if (idx < 0) return true;
      }
    }
    return false;
  }

  class MockEl {
    constructor(tag, ownerDoc, nodeType = 1) {
      this.tagName = String(tag || 'DIV').toUpperCase();
      this.nodeType = nodeType;
      this.ownerDocument = ownerDoc;
      this._attrs = new Map();
      this._listeners = new Map();
      this._children = [];
      this._text = '';
      this._className = '';
      this._innerHTML = '';
      this.parentElement = null;
      this.parentNode = null;
      this.shadowRoot = null;
      this.host = null;
      this.hidden = false;
      this.disabled = false;
      this.title = '';
      this.value = '';
      this.dataset = {};
      this.width = 0;
      this.height = 0;
      this.offsetWidth = 240;
      this.offsetHeight = 320;
      this._rect = { left: 20, top: 40, right: 220, bottom: 72, width: 200, height: 32 };
      const styleMap = {};
      this.style = new Proxy(styleMap, {
        set(t, k, v) { t[k] = String(v ?? ''); return true; },
        get(t, k) {
          if (k === 'setProperty') return (pk, pv) => { t[pk] = String(pv ?? ''); };
          if (k === 'getPropertyValue') return (pk) => t[pk] || '';
          if (k === 'getPropertyPriority') return () => '';
          if (k === 'removeProperty') return (pk) => { delete t[pk]; };
          return t[k] || '';
        }
      });
      const clsSet = new Set();
      this.classList = {
        _sync: (str) => {
          clsSet.clear();
          for (const c of String(str || '').split(/\s+/).filter(Boolean)) clsSet.add(c);
          this._className = Array.from(clsSet).join(' ');
        },
        add: (...ns) => { for (const n of ns) if (n) clsSet.add(n); this._className = Array.from(clsSet).join(' '); },
        remove: (...ns) => { for (const n of ns) clsSet.delete(n); this._className = Array.from(clsSet).join(' '); },
        toggle: (n, f) => {
          const next = f === undefined ? !clsSet.has(n) : Boolean(f);
          if (next) clsSet.add(n); else clsSet.delete(n);
          this._className = Array.from(clsSet).join(' ');
          return next;
        },
        contains: (n) => clsSet.has(n)
      };
      if (this.tagName === 'CANVAS') {
        this._ctx2d = {
          canvas: this,
          setTransform() {},
          clearRect() {},
          save() {},
          restore() {},
          beginPath() {},
          roundRect() {},
          rect() {},
          fill() {}
        };
      }
    }
    get id() { return this._attrs.get('id') || ''; }
    set id(v) { if (!v) this._attrs.delete('id'); else this._attrs.set('id', String(v)); }
    get className() { return this._className; }
    set className(v) { this.classList._sync(v); }
    get children() { return this._children; }
    get childElementCount() { return this._children.length; }
    get firstChild() { return this._children[0] || null; }
    get firstElementChild() { return this._children[0] || null; }
    get nextElementSibling() {
      if (!this.parentElement) return null;
      const idx = this.parentElement._children.indexOf(this);
      return idx >= 0 && idx + 1 < this.parentElement._children.length ? this.parentElement._children[idx + 1] : null;
    }
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === doc.documentElement || cur === doc.body || cur === doc.head) return true;
        cur = cur.parentElement || cur.parentNode || cur.host;
      }
      return false;
    }
    get textContent() {
      if (!this._children.length) return this._text;
      return this._text + this._children.map((c) => c.textContent).join('');
    }
    set textContent(v) {
      this._children = [];
      this._text = String(v ?? '');
    }
    get innerHTML() { return this._innerHTML; }
    set innerHTML(v) {
      this._innerHTML = String(v ?? '');
      this._children = [];
      this._text = '';
      if (this._innerHTML) parseHtmlInto(this, this._innerHTML, this.ownerDocument);
    }
    setAttribute(k, v) {
      const key = String(k);
      const val = String(v ?? '');
      if (key === 'class') { this.className = val; }
      else {
        if (key === 'hidden') this.hidden = true;
        this._attrs.set(key, val);
        if (key.startsWith('data-')) {
          const camel = key.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
          this.dataset[camel] = val;
        }
      }
      for (const obs of observers) obs.notifyAttr(this, key);
    }
    getAttribute(k) {
      if (k === 'class') return this._className || null;
      if (k === 'hidden') return this.hidden ? '' : null;
      return this._attrs.has(k) ? this._attrs.get(k) : null;
    }
    hasAttribute(k) {
      if (k === 'hidden') return Boolean(this.hidden);
      return this._attrs.has(k);
    }
    removeAttribute(k) {
      const key = String(k);
      if (key === 'hidden') this.hidden = false;
      this._attrs.delete(key);
      for (const obs of observers) obs.notifyAttr(this, key);
    }
    appendChild(ch) {
      if (!ch) return ch;
      if (ch.parentNode) {
        const idx = ch.parentNode._children.indexOf(ch);
        if (idx >= 0) ch.parentNode._children.splice(idx, 1);
      }
      ch.parentNode = this;
      ch.parentElement = this.nodeType === 1 ? this : null;
      this._children.push(ch);
      return ch;
    }
    append(...items) {
      for (const it of items) this.appendChild(it);
    }
    insertBefore(ch, ref) {
      if (!ref) return this.appendChild(ch);
      if (ch.parentNode) {
        const oldIdx = ch.parentNode._children.indexOf(ch);
        if (oldIdx >= 0) ch.parentNode._children.splice(oldIdx, 1);
      }
      const idx = this._children.indexOf(ref);
      ch.parentNode = this;
      ch.parentElement = this.nodeType === 1 ? this : null;
      if (idx >= 0) this._children.splice(idx, 0, ch);
      else this._children.push(ch);
      return ch;
    }
    remove() {
      if (this.parentNode) {
        const idx = this.parentNode._children.indexOf(this);
        if (idx >= 0) this.parentNode._children.splice(idx, 1);
        this.parentNode = null;
        this.parentElement = null;
      }
    }
    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode || cur.parentElement;
      }
      return false;
    }
    getRootNode() {
      let cur = this;
      while (cur.parentNode) cur = cur.parentNode;
      return cur;
    }
    attachShadow() {
      const sr = new MockEl('#shadow-root', this.ownerDocument, 11);
      sr.host = this;
      this.shadowRoot = sr;
      return sr;
    }
    getContext(kind) {
      return kind === '2d' ? (this._ctx2d || null) : null;
    }
    getBoundingClientRect() { return { ...this._rect }; }
    closest(sel) {
      let cur = this;
      while (cur && cur.nodeType === 1) {
        if (matchesList(cur, sel)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
    querySelectorAll(sel) {
      const out = [];
      const walk = (n) => {
        for (const c of n._children) {
          if (matchesList(c, sel)) out.push(c);
          walk(c);
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    getElementById(id) { return this.querySelector(`#${id}`); }
    focus() { this.ownerDocument.activeElement = this; }
    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, new Set());
      this._listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) { this._listeners.get(type)?.delete(fn); }
    dispatchEvent(rawEv) {
      const ev = rawEv || { type: '' };
      if (!ev.target) ev.target = this;
      let stopped = false;
      ev.stopPropagation = () => { stopped = true; };
      ev.stopImmediatePropagation = () => { stopped = true; };
      ev.preventDefault = () => { ev.defaultPrevented = true; };
      let cur = this;
      while (cur && !stopped) {
        const set = cur._listeners.get(ev.type);
        if (set) {
          for (const fn of Array.from(set)) fn(ev);
        }
        cur = cur.parentNode;
      }
      return !ev.defaultPrevented;
    }
    click() {
      this.dispatchEvent({ type: 'click', button: 0 });
    }
  }

  const win = {
    innerWidth: 1280,
    innerHeight: 800,
    devicePixelRatio: 1,
    screenX: 100,
    screenY: 100,
    MutationObserver: TrackedMutationObserver,
    performance: { now: () => nowMs },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    getComputedStyle: (el) => el?.style || { display: 'block', visibility: 'visible', opacity: '1' },
    setTimeout(fn, delay = 0) {
      const id = timerSeq++;
      timers.set(id, { fn, due: nowMs + Math.max(0, Number(delay) || 0) });
      return id;
    },
    clearTimeout(id) { timers.delete(id); },
    requestAnimationFrame(fn) {
      const id = rafSeq++;
      rafs.set(id, fn);
      return id;
    },
    cancelAnimationFrame(id) { rafs.delete(id); },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      const set = winListeners.get(type);
      if (set) {
        set.delete(fn);
        if (set.size === 0) winListeners.delete(type);
      }
    },
    dispatchEvent(ev) {
      const e = typeof ev === 'string' ? { type: ev } : ev;
      const set = winListeners.get(e.type);
      if (set) for (const fn of Array.from(set)) fn(e);
    },
    getListenerCount(type) {
      if (type) return winListeners.get(type)?.size || 0;
      let total = 0;
      for (const s of winListeners.values()) total += s.size;
      return total;
    }
  };

  const doc = {
    hidden: false,
    visibilityState: 'visible',
    defaultView: win,
    activeElement: null,
    documentElement: null,
    head: null,
    body: null,
    createElement(tag) { return new MockEl(tag, doc, 1); },
    createElementNS(_ns, tag) { return new MockEl(tag, doc, 1); },
    querySelector(sel) { return doc.documentElement.querySelector(sel); },
    querySelectorAll(sel) { return doc.documentElement.querySelectorAll(sel); },
    getElementById(id) { return doc.documentElement.getElementById(id); },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      const set = docListeners.get(type);
      if (set) {
        set.delete(fn);
        if (set.size === 0) docListeners.delete(type);
      }
    },
    dispatchEvent(ev) {
      const e = typeof ev === 'string' ? { type: ev } : ev;
      const set = docListeners.get(e.type);
      if (set) for (const fn of Array.from(set)) fn(e);
    },
    getListenerCount(type) {
      if (type) return docListeners.get(type)?.size || 0;
      let total = 0;
      for (const s of docListeners.values()) total += s.size;
      return total;
    }
  };

  doc.documentElement = new MockEl('html', doc, 1);
  doc.head = new MockEl('head', doc, 1);
  doc.body = new MockEl('body', doc, 1);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  return {
    doc,
    win,
    observers,
    getActiveObserverCount: () => observers.filter((o) => !o.disconnected).length,
    getPendingTimerCount: () => timers.size,
    getPendingRafCount: () => rafs.size
  };
}

async function runBrowserHarness(html, extraRoutes = {}) {
  const browserInfo = findBrowserExecutable();
  const browserExe = typeof browserInfo === 'string' ? browserInfo : browserInfo?.path;
  if (!browserExe) return { skipped: true };

  let reportResolve = null;
  const reportPromise = new Promise((resolve) => { reportResolve = resolve; });

  const server = http.createServer((req, res) => {
    const reqUrl = String(req.url || '/').split('?')[0];
    if (reqUrl === '/__report__' && req.method === 'POST') {
      let body = '';
      req.on('data', (chunk) => { body += chunk; });
      req.on('end', () => {
        res.writeHead(200, { 'Content-Type': 'application/json', Connection: 'close' });
        res.end('{"ok":true}');
        try { reportResolve(JSON.parse(body)); } catch (e) { reportResolve({ error: String(e) }); }
      });
      return;
    }
    if (Object.prototype.hasOwnProperty.call(extraRoutes, reqUrl)) {
      const item = extraRoutes[reqUrl];
      res.writeHead(200, { 'Content-Type': item.contentType || 'application/javascript; charset=utf-8', Connection: 'close' });
      res.end(item.body);
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', Connection: 'close' });
    res.end(html);
  });

  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-w52-shell-'));
  let proc = null;
  let timeoutTimer = null;
  try {
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();
    const baseUrl = `http://127.0.0.1:${port}/`;

    proc = spawn(browserExe, [
      '--headless=new',
      '--disable-gpu',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-extensions',
      `--user-data-dir=${profileDir}`,
      baseUrl
    ], { stdio: 'ignore', windowsHide: true });

    const out = await Promise.race([
      reportPromise,
      new Promise((_, reject) => {
        timeoutTimer = setTimeout(() => reject(new Error('W52 Chromium harness timed out')), 14000);
        if (timeoutTimer && typeof timeoutTimer.unref === 'function') timeoutTimer.unref();
      })
    ]);
    if (out && out.error) throw new Error(out.error);
    return { skipped: false, result: out.result };
  } finally {
    if (timeoutTimer) clearTimeout(timeoutTimer);
    try { proc?.kill(); } catch { }
    try { server.closeAllConnections?.(); } catch { }
    await new Promise((resolve) => server.close(() => resolve()));
    try { fs.rmSync(profileDir, { recursive: true, force: true }); } catch { }
  }
}

test('W52-01: 全部触碰与新建白名单文件满足词法级 0 普通注释红线且 4 大壳层均包含深浅双主题轻量模式 CSS 规则', () => {
  const touchedFiles = [
    'src/renderer/theme-tri-switch.js',
    'src/renderer/sidebar-account.js',
    'src/renderer/status-pill.js',
    'src/renderer/morph-indicator-toolbar.js',
    'tests/rsi-w29-pro6-swarm-cache-theme-sidebar.test.js',
    'tests/rsi-w6-pro6-predictor-tab-ime-and-plan-wheel.test.js',
    'tests/meter-w52-shell-lite-mode-and-wheel-a11y.test.js'
  ];

  for (const relPath of touchedFiles) {
    const src = fs.readFileSync(path.join(ROOT, relPath), 'utf8');
    const hits = scanOrdinaryCommentsLexical(src);
    assert.deepEqual(
      hits,
      [],
      `${relPath} 必须严格满足 0 普通注释红线，实际检出: ${JSON.stringify(hits.slice(0, 5))}`
    );
  }

  for (const [name, src] of [
    ['theme-tri-switch.js', TRI_SWITCH_SRC],
    ['sidebar-account.js', SIDEBAR_ACCOUNT_SRC],
    ['status-pill.js', STATUS_PILL_SRC],
    ['morph-indicator-toolbar.js', MTB_SRC]
  ]) {
    assert.match(src, /data-ag-lite-mode="true"/, `${name} 必须声明 data-ag-lite-mode="true" 选择器`);
    assert.match(src, /ag:lite-mode-changed/, `${name} 必须监听 ag:lite-mode-changed`);
    assert.match(src, /ag-lite-mode-change/, `${name} 必须监听 ag-lite-mode-change`);
    assert.match(src, /backdrop-filter:\s*none\s*!important/, `${name} 必须在轻量模式下置空 backdrop-filter`);
    assert.match(src, /-webkit-backdrop-filter:\s*none\s*!important/, `${name} 必须在轻量模式下置空 -webkit-backdrop-filter`);
    assert.match(src, /transition-duration:\s*0s\s*!important/, `${name} 必须在轻量模式下置空 transition-duration`);
  }
});

test('W52-02: 4 大全天常驻壳层均响应 DOM 属性与双事件同步 Shadow Host 轻量态并在销毁时 100% 对称解绑', () => {
  const env = createTrackedShellDom();
  const triMod = loadThemeTriSwitchModule();
  let triMode = 'dark';
  const sw = triMod.mount({
    document: env.doc,
    window: env.win,
    labels: { group: 'Theme', dark: 'Dark', auto: 'Auto', light: 'Light' },
    getMode: () => triMode,
    onSelect: (m) => { triMode = m; }
  });
  env.doc.body.appendChild(sw.host);
  const triCanvas = sw.host.shadowRoot.querySelector('canvas');
  assert.equal(sw.getState().liteMode, false);
  assert.equal(sw.host.getAttribute('data-ag-lite-mode'), null);

  env.doc.documentElement.setAttribute('data-ag-lite-mode', 'true');
  assert.equal(sw.getState().liteMode, true);
  assert.equal(sw.host.getAttribute('data-ag-lite-mode'), 'true');
  assert.equal(triCanvas.style.filter, 'none');

  sw.choose('light');
  assert.equal(sw.getState().animating, false);
  assert.equal(sw.getState().mode, 'light');
  assert.equal(sw.getState().progress, 1);

  env.doc.documentElement.removeAttribute('data-ag-lite-mode');
  assert.equal(sw.getState().liteMode, false);
  assert.equal(sw.host.getAttribute('data-ag-lite-mode'), null);

  env.win.dispatchEvent({ type: 'ag:lite-mode-changed', detail: { enabled: true } });
  assert.equal(sw.getState().liteMode, true);
  assert.equal(sw.host.getAttribute('data-ag-lite-mode'), 'true');
  env.doc.dispatchEvent({ type: 'ag-lite-mode-change', detail: { enabled: false } });
  assert.equal(sw.getState().liteMode, false);
  assert.equal(sw.host.getAttribute('data-ag-lite-mode'), null);

  sw.dispose();
  assert.equal(env.win.getListenerCount('ag:lite-mode-changed'), 0);
  assert.equal(env.win.getListenerCount('ag-lite-mode-change'), 0);
  assert.equal(env.doc.getListenerCount('ag:lite-mode-changed'), 0);
  assert.equal(env.doc.getListenerCount('ag-lite-mode-change'), 0);
  assert.equal(env.win.getListenerCount(), 0);
  assert.equal(env.doc.getListenerCount(), 0);

  const pill = statusPillMod.createSessionStatusPillController({
    document: env.doc,
    window: env.win,
    theme: 'dark'
  });
  env.doc.body.appendChild(pill.host);
  const pillRoot = pill.host.shadowRoot.querySelector('#ag-status-pill-root');
  assert.equal(pill.getState().liteMode, false);
  assert.equal(pillRoot.getAttribute('data-animated'), 'true');

  env.doc.body.setAttribute('data-ag-lite-mode', 'true');
  assert.equal(pill.getState().liteMode, true);
  assert.equal(pill.host.getAttribute('data-ag-lite-mode'), 'true');
  assert.equal(pillRoot.getAttribute('data-ag-lite-mode'), 'true');
  assert.equal(pillRoot.getAttribute('data-animated'), 'false');

  pill.selectStatus('in_progress', 'api');
  assert.equal(pillRoot.classList.contains('ag-status-pill-is-morphing'), false);

  pill.openMenu();
  const menuHost = pill.getMenuHost();
  const menuCard = menuHost.shadowRoot.querySelector('.ag-sp-menu');
  assert.equal(menuHost.getAttribute('data-ag-lite-mode'), 'true');
  assert.equal(menuCard.getAttribute('data-ag-lite-mode'), 'true');

  env.doc.body.removeAttribute('data-ag-lite-mode');
  assert.equal(pill.getState().liteMode, false);
  assert.equal(pill.host.getAttribute('data-ag-lite-mode'), null);
  assert.equal(menuHost.getAttribute('data-ag-lite-mode'), null);
  assert.equal(pillRoot.getAttribute('data-animated'), 'true');

  env.win.dispatchEvent({ type: 'ag-lite-mode-change', detail: { litePerformanceMode: true } });
  assert.equal(pill.getState().liteMode, true);
  assert.equal(menuHost.getAttribute('data-ag-lite-mode'), 'true');
  env.win.dispatchEvent({ type: 'ag:lite-mode-changed', detail: { enabled: false } });
  assert.equal(pill.getState().liteMode, false);

  pill.destroy();
  assert.equal(env.win.getListenerCount('ag:lite-mode-changed'), 0);
  assert.equal(env.win.getListenerCount('ag-lite-mode-change'), 0);
  assert.equal(env.doc.getListenerCount('ag:lite-mode-changed'), 0);
  assert.equal(env.doc.getListenerCount('ag-lite-mode-change'), 0);
  assert.equal(env.win.getListenerCount(), 0);
  assert.equal(env.doc.getListenerCount(), 0);

  const shadowHost = env.doc.createElement('div');
  env.doc.body.appendChild(shadowHost);
  const mtbSr = shadowHost.attachShadow({ mode: 'open' });
  const mtbCtrl = mtbMod.createMorphIndicatorToolbarController({
    document: env.doc,
    window: env.win,
    lang: 'zh-CN'
  });
  const mtbRoot = mtbCtrl.mount(mtbSr, mtbSr);
  assert.equal(mtbCtrl.getState().liteMode, false);
  assert.equal(shadowHost.getAttribute('data-ag-lite-mode'), null);

  env.doc.documentElement.setAttribute('data-ag-lite-mode', 'true');
  assert.equal(mtbCtrl.getState().liteMode, true);
  assert.equal(mtbRoot.getAttribute('data-ag-lite-mode'), 'true');
  assert.equal(shadowHost.getAttribute('data-ag-lite-mode'), 'true');

  mtbCtrl.openGroup('ttft-group');
  const speedBtn = mtbRoot.querySelector('#ag-v2-mtb-tool-tok-speed');
  speedBtn.click();
  assert.equal(mtbCtrl.getState().openGroupId, null);

  const quotaSlot = mtbRoot.querySelector('#ag-v2-mtb-slot-ring-primary');
  quotaSlot.click();
  assert.equal(quotaSlot.getAttribute('data-refreshing'), 'false');

  env.doc.documentElement.removeAttribute('data-ag-lite-mode');
  assert.equal(mtbCtrl.getState().liteMode, false);
  assert.equal(mtbRoot.getAttribute('data-ag-lite-mode'), null);
  assert.equal(shadowHost.getAttribute('data-ag-lite-mode'), null);

  env.win.dispatchEvent({ type: 'ag:lite-mode-changed', detail: { enabled: true } });
  assert.equal(mtbRoot.getAttribute('data-ag-lite-mode'), 'true');
  assert.equal(shadowHost.getAttribute('data-ag-lite-mode'), 'true');
  env.doc.dispatchEvent({ type: 'ag-lite-mode-change', detail: { enabled: false } });
  assert.equal(mtbRoot.getAttribute('data-ag-lite-mode'), null);
  assert.equal(shadowHost.getAttribute('data-ag-lite-mode'), null);

  mtbCtrl.destroy();
  assert.equal(env.win.getListenerCount('ag:lite-mode-changed'), 0);
  assert.equal(env.win.getListenerCount('ag-lite-mode-change'), 0);
  assert.equal(env.doc.getListenerCount('ag:lite-mode-changed'), 0);
  assert.equal(env.doc.getListenerCount('ag-lite-mode-change'), 0);
  assert.equal(env.win.getListenerCount(), 0);
  assert.equal(env.doc.getListenerCount(), 0);

  const savedGlobals = {
    document: global.document,
    window: global.window,
    MutationObserver: global.MutationObserver
  };
  global.document = env.doc;
  global.window = env.win;
  global.MutationObserver = env.win.MutationObserver;
  try {
    const aside = env.doc.createElement('aside');
    aside.setAttribute('data-testid', 'left-sidebar');
    const nativeBtn = env.doc.createElement('button');
    nativeBtn.setAttribute('data-testid', 'settings-button');
    aside.appendChild(nativeBtn);
    env.doc.body.appendChild(aside);

    const sa = createSidebarAccountController({
      t: (k) => k,
      getState: () => ({
        lang: 'zh-CN',
        theme: 'dark',
        account: { name: 'Tester', email: 'tester@example.com', planLabel: 'Google AI Ultra' },
        accounts: [{ name: 'Tester', email: 'tester@example.com', isActive: true, planLabel: 'Google AI Ultra' }],
        quotaView: {
          currentModel: { productLabel: 'Gemini', poolKey: 'shared_gemini_main' },
          pools: [{
            poolKey: 'shared_gemini_main',
            title: 'Gemini',
            buckets: [
              { windowKey: '5h', remainingFraction: 0.72, countdownText: '3h' },
              { windowKey: 'weekly', remainingFraction: 0.85, countdownText: '5d' }
            ]
          }]
        }
      }),
      onSelectLanguage: () => {}
    });

    assert.equal(sa.start({ watchDom: false }), true);
    const saHost = sa.getHostElement();
    const saPopHost = sa.getPopoverHostElement();
    const saQuotaHost = sa.getQuotaPortalHostElement();
    assert.equal(sa.getStateForTest().liteModeActive, false);

    sa.openMenu();
    sa.getPopoverShadowRoot().getElementById('ag-sa-act-language').click();
    const lwItems = sa.getPopoverShadowRoot().querySelectorAll('.sa-lw-item');
    assert.equal(lwItems.length, 32);
    assert.ok(lwItems.some((n) => String(n.style.filter || '').startsWith('blur(')));

    env.doc.documentElement.setAttribute('data-ag-lite-mode', 'true');
    assert.equal(sa.getStateForTest().liteModeActive, true);
    assert.equal(saHost.getAttribute('data-ag-lite-mode'), 'true');
    assert.equal(saPopHost.getAttribute('data-ag-lite-mode'), 'true');
    assert.equal(saQuotaHost.getAttribute('data-ag-lite-mode'), 'true');
    for (const item of lwItems) {
      assert.equal(item.style.filter === 'none' || item.style.display === 'none', true);
    }

    sa.closeMenu(false, false);
    assert.equal(sa.getStateForTest().isClosing, false);
    assert.equal(saPopHost.hidden, true);

    env.doc.documentElement.removeAttribute('data-ag-lite-mode');
    assert.equal(sa.getStateForTest().liteModeActive, false);
    assert.equal(saHost.getAttribute('data-ag-lite-mode'), null);
    assert.equal(saPopHost.getAttribute('data-ag-lite-mode'), null);
    assert.equal(saQuotaHost.getAttribute('data-ag-lite-mode'), null);

    env.win.dispatchEvent({ type: 'ag:lite-mode-changed', detail: { enabled: true } });
    assert.equal(saHost.getAttribute('data-ag-lite-mode'), 'true');
    assert.equal(saPopHost.getAttribute('data-ag-lite-mode'), 'true');
    assert.equal(saQuotaHost.getAttribute('data-ag-lite-mode'), 'true');
    env.doc.dispatchEvent({ type: 'ag-lite-mode-change', detail: { enabled: false } });
    assert.equal(saHost.getAttribute('data-ag-lite-mode'), null);
    assert.equal(saPopHost.getAttribute('data-ag-lite-mode'), null);
    assert.equal(saQuotaHost.getAttribute('data-ag-lite-mode'), null);

    sa.dispose();
    assert.equal(sa.getStateForTest().hasLiteModeListener, false);
    assert.equal(env.win.getListenerCount('ag:lite-mode-changed'), 0);
    assert.equal(env.win.getListenerCount('ag-lite-mode-change'), 0);
    assert.equal(env.doc.getListenerCount('ag:lite-mode-changed'), 0);
    assert.equal(env.doc.getListenerCount('ag-lite-mode-change'), 0);
    assert.equal(env.win.getListenerCount(), 0);
    assert.equal(env.doc.getListenerCount(), 0);
  } finally {
    global.document = savedGlobals.document;
    global.window = savedGlobals.window;
    global.MutationObserver = savedGlobals.MutationObserver;
  }
});

test('W52-03: theme-tri-switch 对桌面指针 buttons===0 失焦拖拽取消回归防护且不误杀 touch 指针', () => {
  const env = createTrackedShellDom();
  const triMod = loadThemeTriSwitchModule();
  let mode = 'auto';
  let cancelCount = 0;
  const sw = triMod.mount({
    document: env.doc,
    window: env.win,
    labels: { group: 'Theme', dark: 'Dark', auto: 'Auto', light: 'Light' },
    getMode: () => mode,
    onSelect: (m) => { mode = m; },
    onDragCancel: () => { cancelCount += 1; }
  });
  env.doc.body.appendChild(sw.host);
  const track = sw.host.shadowRoot.querySelector('.track');

  track.dispatchEvent({ type: 'pointerdown', button: 0, pointerType: 'mouse', pointerId: 7, clientX: 50 });
  assert.equal(sw.getState().dragging, true);
  track.dispatchEvent({ type: 'pointermove', pointerId: 7, buttons: 0, clientX: 88 });
  assert.equal(sw.getState().dragging, false);
  assert.equal(cancelCount, 1);

  track.dispatchEvent({ type: 'pointerdown', button: 0, pointerType: 'touch', pointerId: 8, clientX: 50 });
  assert.equal(sw.getState().dragging, true);
  track.dispatchEvent({ type: 'pointermove', pointerType: 'touch', pointerId: 8, buttons: 0, clientX: 70 });
  assert.equal(sw.getState().dragging, true);
  assert.equal(cancelCount, 1);
  track.dispatchEvent({ type: 'pointercancel', pointerId: 8 });
  assert.equal(sw.getState().dragging, false);
  assert.equal(cancelCount, 2);

  sw.dispose();
  assert.equal(env.win.getListenerCount(), 0);
  assert.equal(env.doc.getListenerCount(), 0);
});

test('W52-04: 真 Chromium E2E 验证 4 大壳层在深浅双主题下开启轻量模式 0 backdrop-filter、0 过渡、实色高对比底板及关闭无损恢复', async (t) => {
  const html = `<!DOCTYPE html>
<html lang="zh-CN" class="ag-dynbg-active ag-dynbg-thinking">
<head>
<meta charset="utf-8">
<style>
  html, body { margin: 0; padding: 16px; background: #14161b; color: #f4f4f6; font-family: system-ui, -apple-system, "Segoe UI", sans-serif; }
  #mount-zone { display: flex; flex-wrap: wrap; align-items: center; gap: 16px; }
  aside[data-testid="left-sidebar"] { width: 240px; padding: 8px; background: #181a20; border-radius: 10px; }
</style>
<script src="/theme-tri-switch.js"></script>
<script src="/status-pill.js"></script>
<script src="/morph-indicator-toolbar.js"></script>
<script src="/sidebar-account.js"></script>
</head>
<body>
  <div id="mount-zone">
    <div id="tri-slot"></div>
    <div id="pill-slot"></div>
    <div id="mtb-slot"></div>
  </div>
  <aside data-testid="left-sidebar" id="left-sidebar">
    <button data-testid="settings-button" type="button">Settings</button>
  </aside>
  <script>
    (async () => {
      try {
        const waitFrame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

        let themeMode = 'dark';
        const sw = window.AGThemeTriSwitch.mount({
          document,
          window,
          labels: { group: 'Theme', dark: 'Dark', auto: 'Auto', light: 'Light' },
          getMode: () => themeMode,
          getEffective: () => themeMode,
          onSelect: (m) => { themeMode = m; }
        });
        sw.host.setAttribute('data-dynbg-thinking', 'true');
        document.getElementById('tri-slot').appendChild(sw.host);

        const pill = window.AGStatusPill.createSessionStatusPillController({
          document,
          window,
          theme: 'dark'
        });
        pill.host.setAttribute('data-dynbg-thinking', 'true');
        document.getElementById('pill-slot').appendChild(pill.host);
        pill.sync({ sessionId: 's1', status: 'in_progress', theme: 'dark' });
        pill.openMenu();

        const mtbHost = document.createElement('div');
        mtbHost.setAttribute('data-dynbg-thinking', 'true');
        document.getElementById('mtb-slot').appendChild(mtbHost);
        const mtbSr = mtbHost.attachShadow({ mode: 'open' });
        const mtbCtrl = window.AGMorphIndicatorToolbar.createMorphIndicatorToolbarController({
          document,
          window,
          lang: 'zh-CN'
        });
        const mtbRoot = mtbCtrl.mount(mtbSr, mtbSr);
        mtbCtrl.render({
          scopeKey: 's1',
          auxViewerVisible: true,
          phase: 'streaming',
          tps: 68,
          contextUsed: 42000,
          contextBudget: 200000,
          quota5h: { remainingFraction: 0.78 },
          quota7d: { remainingFraction: 0.66 },
          showRetractHandle: true
        });

        let saTheme = 'dark';
        const sa = createSidebarAccountController({
          t: (k) => k,
          syncThemeTarget: (el) => {
            if (!el) return;
            el.setAttribute('data-theme', saTheme);
            el.setAttribute('data-panel-tone', saTheme);
          },
          getState: () => ({
            lang: 'zh-CN',
            theme: saTheme,
            account: { name: 'Alex', email: 'alex@example.com', planLabel: 'Google AI Ultra' },
            accounts: [{ name: 'Alex', email: 'alex@example.com', isActive: true, planLabel: 'Google AI Ultra' }],
            quotaView: {
              currentModel: { productLabel: 'Gemini', poolKey: 'shared_gemini_main' },
              pools: [{
                poolKey: 'shared_gemini_main',
                title: 'Gemini',
                buckets: [
                  { windowKey: '5h', remainingFraction: 0.82, countdownText: '3h' },
                  { windowKey: 'weekly', remainingFraction: 0.64, countdownText: '4d' }
                ]
              }]
            }
          }),
          onSelectLanguage: () => {}
        });
        sa.start({ watchDom: false });
        sa.openQuotaCard();
        sa.openMenu();

        const setTheme = async (nextTheme) => {
          themeMode = nextTheme;
          saTheme = nextTheme;
          document.documentElement.classList.toggle('ag-dynbg-light', nextTheme === 'light');
          sw.sync(nextTheme, nextTheme);
          pill.sync({ sessionId: 's1', status: 'in_progress', theme: nextTheme });
          mtbHost.setAttribute('data-theme', nextTheme);
          mtbHost.setAttribute('data-panel-tone', nextTheme);
          sa.syncTheme();
          await waitFrame();
        };

        const readBackdrop = (cs) => cs.backdropFilter || cs.webkitBackdropFilter || 'none';
        const readSnapshot = () => {
          const triTrack = sw.host.shadowRoot.querySelector('.track');
          const triBody = sw.host.shadowRoot.querySelector('.body');
          const triBloom = sw.host.shadowRoot.querySelector('.bloom');
          const triCanvas = sw.host.shadowRoot.querySelector('canvas');
          const pillShell = pill.host.shadowRoot.querySelector('.ag-status-pill-shell');
          const pillLabel = pill.host.shadowRoot.querySelector('#ag-status-pill-label');
          const pillProgress = pill.host.shadowRoot.querySelector('.ag-status-pill-progress-group');
          const pillMenu = pill.getMenuHost().shadowRoot.querySelector('.ag-sp-menu');
          const mtbShell = mtbRoot.querySelector('.ag-v2-mtb-shell');
          const mtbHandle = mtbRoot.querySelector('.ag-v2-mtb-retract-handle');
          const mtbNeedle = mtbRoot.querySelector('.ag-v2-mtb-needle-idle-sway');
          const saPop = sa.getPopoverShadowRoot().querySelector('#ag-sa-popover');
          const saTitle = sa.getPopoverShadowRoot().querySelector('#ag-sa-pop-title');
          const saCard = sa.getQuotaPortalShadowRoot().querySelector('#ag-sa-quota-card');
          const saTip = sa.getQuotaPortalShadowRoot().querySelector('#ag-sa-quota-tooltip');

          const cs = (el) => getComputedStyle(el);
          return {
            triTrack: { backdrop: readBackdrop(cs(triTrack)), bg: cs(triTrack).backgroundColor, shadow: cs(triTrack).boxShadow, dur: cs(triTrack).transitionDuration },
            triBody: { backdrop: readBackdrop(cs(triBody)), bg: cs(triBody).backgroundColor, shadow: cs(triBody).boxShadow, dur: cs(triBody).transitionDuration },
            triBloomDisplay: cs(triBloom).display,
            triCanvasFilter: cs(triCanvas).filter,
            pillShell: { backdrop: readBackdrop(cs(pillShell)), bg: cs(pillShell).backgroundColor, color: cs(pillLabel).color, dur: cs(pillShell).transitionDuration },
            pillProgressAnim: cs(pillProgress).animationName,
            pillMenu: { backdrop: readBackdrop(cs(pillMenu)), bg: cs(pillMenu).backgroundColor, color: cs(pillMenu).color, shadow: cs(pillMenu).boxShadow },
            mtbShell: { backdrop: readBackdrop(cs(mtbShell)), bg: cs(mtbShell).backgroundColor, color: cs(mtbShell).color, dur: cs(mtbShell).transitionDuration },
            mtbHandle: { backdrop: readBackdrop(cs(mtbHandle)), bg: cs(mtbHandle).backgroundColor, dur: cs(mtbHandle).transitionDuration },
            mtbNeedleAnim: cs(mtbNeedle).animationName,
            saPop: { backdrop: readBackdrop(cs(saPop)), bg: cs(saPop).backgroundColor, color: cs(saPop).color, titleColor: cs(saTitle).color, dur: cs(saPop).transitionDuration },
            saCard: { backdrop: readBackdrop(cs(saCard)), bg: cs(saCard).backgroundColor, color: cs(saCard).color, dur: cs(saCard).transitionDuration },
            saTip: { backdrop: readBackdrop(cs(saTip)), bg: cs(saTip).backgroundColor, dur: cs(saTip).transitionDuration }
          };
        };

        await setTheme('dark');
        const normalDark = readSnapshot();

        document.documentElement.setAttribute('data-ag-lite-mode', 'true');
        await waitFrame();
        const liteDark = readSnapshot();

        await setTheme('light');
        const liteLight = readSnapshot();

        document.documentElement.removeAttribute('data-ag-lite-mode');
        await setTheme('dark');
        const restoredDark = readSnapshot();

        window.dispatchEvent(new CustomEvent('ag:lite-mode-changed', { detail: { enabled: true } }));
        await waitFrame();
        const liteByEvent = readSnapshot();

        window.dispatchEvent(new CustomEvent('ag-lite-mode-change', { detail: { enabled: false } }));
        await waitFrame();
        const restoredAfterEvent = readSnapshot();

        await fetch('/__report__', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            result: { normalDark, liteDark, liteLight, restoredDark, liteByEvent, restoredAfterEvent }
          })
        });
      } catch (err) {
        await fetch('/__report__', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ error: String(err && err.stack || err) })
        });
      }
    })();
  </script>
</body>
</html>`;

  const out = await runBrowserHarness(html, {
    '/theme-tri-switch.js': { body: TRI_SWITCH_SRC },
    '/status-pill.js': { body: STATUS_PILL_SRC },
    '/morph-indicator-toolbar.js': { body: MTB_SRC },
    '/sidebar-account.js': { body: SIDEBAR_ACCOUNT_SRC }
  });
  if (out.skipped) {
    t.skip('No local Chromium/Edge binary found');
    return;
  }

  const r = out.result;

  assert.match(r.normalDark.saPop.backdrop, /blur\(/);
  assert.match(r.normalDark.saCard.backdrop, /blur\(/);
  assert.match(r.normalDark.saTip.backdrop, /blur\(/);
  assert.ok(parseRgbaChannels(r.normalDark.triTrack.bg).a < 1);
  assert.ok(parseRgbaChannels(r.normalDark.mtbShell.bg).a < 1);
  assert.equal(r.normalDark.triBloomDisplay, 'block');
  assert.notEqual(r.normalDark.triCanvasFilter, 'none');
  assert.notEqual(r.normalDark.pillProgressAnim, 'none');
  assert.notEqual(r.normalDark.mtbNeedleAnim, 'none');
  assert.notEqual(r.normalDark.triTrack.dur, '0s');
  assert.notEqual(r.normalDark.pillShell.dur, '0s');
  assert.notEqual(r.normalDark.mtbShell.dur, '0s');

  const assertZeroLiteLayers = (snap, label) => {
    assert.equal(snap.triTrack.backdrop, 'none', `${label} triTrack backdrop`);
    assert.equal(snap.triBody.backdrop, 'none', `${label} triBody backdrop`);
    assert.equal(snap.triTrack.shadow, 'none', `${label} triTrack shadow`);
    assert.equal(snap.triBody.shadow, 'none', `${label} triBody shadow`);
    assert.equal(snap.triTrack.dur, '0s', `${label} triTrack transition`);
    assert.equal(snap.triBody.dur, '0s', `${label} triBody transition`);
    assert.equal(snap.triBloomDisplay, 'none', `${label} triBloom hidden`);
    assert.equal(snap.triCanvasFilter, 'none', `${label} triCanvas filter`);

    assert.equal(snap.pillShell.backdrop, 'none', `${label} pillShell backdrop`);
    assert.equal(snap.pillShell.dur, '0s', `${label} pillShell transition`);
    assert.equal(snap.pillProgressAnim, 'none', `${label} pillProgress animation`);
    assert.equal(snap.pillMenu.backdrop, 'none', `${label} pillMenu backdrop`);
    assert.equal(snap.pillMenu.shadow, 'none', `${label} pillMenu shadow`);

    assert.equal(snap.mtbShell.backdrop, 'none', `${label} mtbShell backdrop`);
    assert.equal(snap.mtbShell.dur, '0s', `${label} mtbShell transition`);
    assert.equal(snap.mtbHandle.backdrop, 'none', `${label} mtbHandle backdrop`);
    assert.equal(snap.mtbHandle.dur, '0s', `${label} mtbHandle transition`);
    assert.equal(snap.mtbNeedleAnim, 'none', `${label} mtbNeedle animation`);

    assert.equal(snap.saPop.backdrop, 'none', `${label} saPop backdrop`);
    assert.equal(snap.saPop.dur, '0s', `${label} saPop transition`);
    assert.equal(snap.saCard.backdrop, 'none', `${label} saCard backdrop`);
    assert.equal(snap.saCard.dur, '0s', `${label} saCard transition`);
    assert.equal(snap.saTip.backdrop, 'none', `${label} saTip backdrop`);
    assert.equal(snap.saTip.dur, '0s', `${label} saTip transition`);
  };

  assertZeroLiteLayers(r.liteDark, 'liteDark');
  assertZeroLiteLayers(r.liteLight, 'liteLight');
  assertZeroLiteLayers(r.liteByEvent, 'liteByEvent');

  for (const [label, snap] of [['liteDark', r.liteDark], ['liteLight', r.liteLight]]) {
    assert.equal(parseRgbaChannels(snap.triTrack.bg).a, 1, `${label} triTrack must be opaque`);
    assert.equal(parseRgbaChannels(snap.triBody.bg).a, 1, `${label} triBody must be opaque`);
    assert.equal(parseRgbaChannels(snap.saPop.bg).a, 1, `${label} saPop must be opaque`);
    assert.equal(parseRgbaChannels(snap.pillMenu.bg).a, 1, `${label} pillMenu must be opaque`);
    assert.equal(parseRgbaChannels(snap.mtbShell.bg).a, 1, `${label} mtbShell must be opaque`);
    assert.ok(computeContrastRatio(snap.saPop.color, snap.saPop.bg) >= 7.0, `${label} saPop contrast`);
    assert.ok(computeContrastRatio(snap.pillMenu.color, snap.pillMenu.bg) >= 7.0, `${label} pillMenu contrast`);
    assert.ok(computeContrastRatio(snap.pillShell.color, snap.pillShell.bg) >= 4.5, `${label} pillShell contrast`);
  }
  assert.notEqual(r.liteDark.saPop.bg, r.liteLight.saPop.bg);
  assert.notEqual(r.liteDark.triTrack.bg, r.liteLight.triTrack.bg);
  assert.notEqual(r.liteDark.mtbShell.bg, r.liteLight.mtbShell.bg);

  for (const [label, snap] of [['restoredDark', r.restoredDark], ['restoredAfterEvent', r.restoredAfterEvent]]) {
    assert.match(snap.saPop.backdrop, /blur\(/, `${label} saPop backdrop restored`);
    assert.match(snap.saCard.backdrop, /blur\(/, `${label} saCard backdrop restored`);
    assert.match(snap.saTip.backdrop, /blur\(/, `${label} saTip backdrop restored`);
    assert.ok(parseRgbaChannels(snap.triTrack.bg).a < 1, `${label} triTrack translucent glass restored`);
    assert.notEqual(snap.mtbShell.bg, r.liteDark.mtbShell.bg, `${label} mtbShell glass surface restored`);
    assert.equal(snap.triBloomDisplay, 'block', `${label} triBloom restored`);
    assert.notEqual(snap.pillProgressAnim, 'none', `${label} pillProgress animation restored`);
    assert.notEqual(snap.mtbNeedleAnim, 'none', `${label} mtbNeedle animation restored`);
    assert.notEqual(snap.triTrack.dur, '0s', `${label} triTrack transition restored`);
    assert.notEqual(snap.mtbHandle.dur, '0s', `${label} mtbHandle transition restored`);
  }
});
