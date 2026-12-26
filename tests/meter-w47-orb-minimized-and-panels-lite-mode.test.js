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
const coreMod = require(path.join(ROOT, 'lib', 'meter-core.js'));
const orbPosMod = require(path.join(ROOT, 'src', 'renderer', 'orb-positioning.js'));
const compactMod = require(path.join(ROOT, 'src', 'renderer', 'compact-right-pane.js'));
const fspMod = require(path.join(ROOT, 'src', 'renderer', 'full-session-panel.js'));
const { CdpClient, findBrowserExecutable, waitForPageReady } = require(path.join(ROOT, 'tests', 'host-settings-browser-fixture.js'));

function scanOrdinaryCommentsLexical(src, opts = {}) {
  const allowDirectives = opts.allowDirectives !== false;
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

  const isAllowedCommentText = (txt) => {
    if (!allowDirectives) return false;
    return /@(?:ag-ide-exclude-(?:start|end)|INSERT_[A-Z0-9_]+)|(?:BEGIN|END)\s+FSP_PROTO|MIT License|Copyright\s*\(c\)/i.test(txt);
  };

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
      if (!isAllowedCommentText(raw)) {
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
      if (!isAllowedCommentText(raw)) {
        const nlCount = (chunk.slice(0, cIdx).match(/\n/g) || []).length;
        hits.push({ line: startLine + nlCount, kind: 'template_css', text: raw.slice(0, 80) });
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
        if (!isAllowedCommentText(raw)) hits.push({ line, kind: 'line', text: raw.slice(0, 80) });
        i = nl >= 0 ? nl : len;
        continue;
      }
      if (next === STAR) {
        const startLine = line;
        const end = src.indexOf(blockClose, i + 2);
        const raw = end >= 0 ? src.slice(i, end + 2) : src.slice(i);
        if (!isAllowedCommentText(raw)) hits.push({ line: startLine, kind: 'block', text: raw.slice(0, 80) });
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

function createTrackedEventHub() {
  const map = new Map();
  return {
    addEventListener(type, fn) {
      if (!map.has(type)) map.set(type, new Set());
      map.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      const set = map.get(type);
      if (set) {
        set.delete(fn);
        if (set.size === 0) map.delete(type);
      }
    },
    dispatchEvent(ev) {
      const evt = typeof ev === 'string' ? { type: ev } : ev;
      const set = map.get(evt.type);
      if (!set) return true;
      for (const fn of Array.from(set)) fn(evt);
      return true;
    },
    count(type) {
      if (!type) {
        let total = 0;
        for (const s of map.values()) total += s.size;
        return total;
      }
      return map.get(type)?.size || 0;
    }
  };
}

function createPanelDomHarness(opts = {}) {
  const docHub = createTrackedEventHub();
  const winHub = createTrackedEventHub();
  const rafQueue = new Map();
  const timers = new Map();
  const mutationObservers = new Set();
  const resizeObservers = new Set();
  let nextRafId = 1;
  let nextTimerId = 1;
  let screenX = opts.screenX ?? 120;
  let screenY = opts.screenY ?? 80;
  let viewportW = opts.width ?? 1280;
  let viewportH = opts.height ?? 800;

  function matchSimple(node, tok) {
    if (!node || node.nodeType !== 1 || !tok) return false;
    let s = tok.trim();
    const notList = [];
    s = s.replace(/:not\(([^)]+)\)/g, (_, inner) => { notList.push(inner); return ''; });
    for (const nt of notList) if (matchSimple(node, nt)) return false;
    const attrRe = /\[([^=\]~*^$|]+)(?:([~*^$|]?=)"([^"]*)")?\]/g;
    let am;
    while ((am = attrRe.exec(s)) !== null) {
      const [, aName, op, exp] = am;
      if (aName === 'hidden') { if (!node.hidden && !node.hasAttribute('hidden')) return false; continue; }
      if (aName === 'disabled') { if (!node.disabled && !node.hasAttribute('disabled')) return false; continue; }
      if (!op) { if (!node.hasAttribute(aName)) return false; }
      else {
        const val = node.getAttribute(aName) ?? '';
        if (op === '=' && val !== exp) return false;
        if (op === '^=' && !val.startsWith(exp)) return false;
        if (op === '*=' && !val.includes(exp)) return false;
      }
    }
    s = s.replace(attrRe, '');
    const idm = s.match(/#([A-Za-z0-9_-]+)/);
    if (idm && node.id !== idm[1]) return false;
    s = s.replace(/#[A-Za-z0-9_-]+/g, '');
    const cls = [];
    s = s.replace(/\.([A-Za-z0-9_-]+)/g, (_, c) => { cls.push(c); return ''; });
    for (const c of cls) if (!node.classList.contains(c)) return false;
    const tag = s.trim();
    if (tag && tag !== '*' && node.tagName.toLowerCase() !== tag.toLowerCase()) return false;
    return true;
  }

  function matchSelector(node, sel) {
    return String(sel || '').split(',').map((g) => g.trim()).filter(Boolean).some((grp) => {
      const parts = grp.replace(/>/g, ' > ').trim().split(/\s+/).filter(Boolean);
      if (!parts.length) return false;
      let pIdx = parts.length - 1;
      if (!matchSimple(node, parts[pIdx])) return false;
      pIdx -= 1;
      let cur = node.parentElement;
      while (pIdx >= 0 && cur) {
        if (parts[pIdx] === '>') {
          pIdx -= 1;
          if (pIdx < 0 || !matchSimple(cur, parts[pIdx])) return false;
          pIdx -= 1;
          cur = cur.parentElement;
        } else {
          if (matchSimple(cur, parts[pIdx])) pIdx -= 1;
          cur = cur.parentElement;
        }
      }
      return pIdx < 0;
    });
  }

  function makeCanvasCtx() {
    return {
      setTransform() {},
      translate() {},
      scale() {},
      clearRect() {},
      save() {},
      restore() {},
      beginPath() {},
      closePath() {},
      moveTo() {},
      lineTo() {},
      quadraticCurveTo() {},
      bezierCurveTo() {},
      arc() {},
      rect() {},
      roundRect() {},
      clip() {},
      fill() {},
      stroke() {},
      fillRect() {},
      strokeRect() {},
      setLineDash() {},
      fillText() {},
      strokeText() {},
      drawImage() {},
      createLinearGradient() { return { addColorStop() {} }; },
      createRadialGradient() { return { addColorStop() {} }; },
      measureText: (t) => ({ width: String(t || '').length * 6.5 }),
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      globalAlpha: 1,
      font: '',
      textBaseline: 'top',
      textAlign: 'left'
    };
  }

  let styleWriteCount = 0;
  let doc = null;

  function makeEl(tag, nodeType = 1) {
    const attrs = new Map();
    const classes = new Set();
    const hub = createTrackedEventHub();
    const children = [];
    let textVal = '';
    let hiddenFlag = false;
    let disabledFlag = false;
    let inputVal = '';
    const styleBag = new Map();
    const style = new Proxy({
      display: '',
      visibility: '',
      opacity: '',
      backdropFilter: '',
      webkitBackdropFilter: '',
      backgroundColor: '',
      left: '',
      top: '',
      width: '',
      height: '',
      transform: '',
      transition: '',
      willChange: '',
      containIntrinsicSize: '',
      setProperty(k, v) {
        const s = String(v ?? '');
        if (styleBag.get(String(k)) !== s) styleWriteCount += 1;
        styleBag.set(String(k), s);
        this[k] = s;
      },
      getPropertyValue(k) { return styleBag.get(String(k)) || this[k] || ''; },
      removeProperty(k) {
        if (styleBag.has(String(k))) styleWriteCount += 1;
        styleBag.delete(String(k));
        delete this[k];
      }
    }, {
      set(target, prop, val) {
        const str = String(val ?? '');
        if (typeof prop === 'string' && target[prop] !== str) {
          styleWriteCount += 1;
          styleBag.set(prop, str);
        }
        target[prop] = str;
        return true;
      }
    });

    const dataset = new Proxy({}, {
      get(target, prop) {
        if (typeof prop !== 'string') return target[prop];
        const attrKey = 'data-' + prop.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase());
        return attrs.has(attrKey) ? attrs.get(attrKey) : target[prop];
      },
      set(target, prop, val) {
        if (typeof prop === 'string') {
          const attrKey = 'data-' + prop.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase());
          attrs.set(attrKey, String(val ?? ''));
        }
        target[prop] = String(val ?? '');
        return true;
      }
    });

    const el = {
      nodeType,
      tagName: String(tag || 'DIV').toUpperCase(),
      ownerDocument: doc,
      parentElement: null,
      parentNode: null,
      host: null,
      shadowRoot: null,
      children,
      style,
      dataset,
      clientWidth: opts.panelWidth ?? 880,
      clientHeight: opts.panelHeight ?? 680,
      offsetWidth: opts.panelWidth ?? 880,
      offsetHeight: 36,
      scrollWidth: opts.panelWidth ?? 880,
      scrollHeight: 900,
      scrollTop: 0,
      scrollLeft: 0,
      width: 300,
      height: 150,
      tabIndex: -1,
      get childNodes() { return children; },
      get childElementCount() { return children.filter((c) => c.nodeType === 1).length; },
      get firstChild() { return children[0] || null; },
      get firstElementChild() { return children.find((c) => c.nodeType === 1) || null; },
      get lastElementChild() {
        for (let i = children.length - 1; i >= 0; i -= 1) {
          if (children[i].nodeType === 1) return children[i];
        }
        return null;
      },
      get isConnected() {
        let cur = el;
        while (cur) {
          if (cur === doc.documentElement || cur === doc.body || cur === doc.head) return true;
          cur = cur.parentNode || cur.host || null;
        }
        return false;
      },
      get id() { return attrs.get('id') || ''; },
      set id(v) {
        const s = String(v || '');
        if (s) attrs.set('id', s);
        else attrs.delete('id');
      },
      get title() { return attrs.get('title') || ''; },
      set title(v) {
        const s = String(v ?? '');
        if (s) attrs.set('title', s);
        else attrs.delete('title');
      },
      get value() { return inputVal; },
      set value(v) { inputVal = String(v ?? ''); },
      get hidden() { return hiddenFlag; },
      set hidden(v) {
        hiddenFlag = Boolean(v);
        if (hiddenFlag) attrs.set('hidden', '');
        else attrs.delete('hidden');
      },
      get disabled() { return disabledFlag; },
      set disabled(v) {
        disabledFlag = Boolean(v);
        if (disabledFlag) attrs.set('disabled', '');
        else attrs.delete('disabled');
      },
      get className() { return Array.from(classes).join(' '); },
      set className(v) {
        classes.clear();
        String(v || '').split(/\s+/).filter(Boolean).forEach((c) => classes.add(c));
        if (classes.size) attrs.set('class', Array.from(classes).join(' '));
        else attrs.delete('class');
      },
      classList: {
        add(...cs) { cs.filter(Boolean).forEach((c) => classes.add(c)); },
        remove(...cs) { cs.forEach((c) => classes.delete(c)); },
        contains(c) { return classes.has(c); },
        toggle(c, force) {
          const next = force === undefined ? !classes.has(c) : Boolean(force);
          if (next) classes.add(c);
          else classes.delete(c);
          return next;
        }
      },
      get textContent() {
        if (!children.length) return textVal;
        return textVal + children.map((c) => c.textContent ?? '').join('');
      },
      set textContent(v) {
        for (const ch of children.slice()) ch.remove?.();
        children.length = 0;
        textVal = String(v ?? '');
      },
      get innerHTML() { return textVal; },
      set innerHTML(v) {
        for (const ch of children.slice()) ch.remove?.();
        children.length = 0;
        textVal = String(v ?? '');
      },
      setAttribute(k, v) {
        const key = String(k);
        const val = String(v ?? '');
        if (key === 'class') { el.className = val; return; }
        attrs.set(key, val);
        for (const mo of mutationObservers) mo._notifyAttr(el, key);
      },
      getAttribute(k) { return attrs.has(String(k)) ? attrs.get(String(k)) : null; },
      hasAttribute(k) { return attrs.has(String(k)); },
      removeAttribute(k) {
        const key = String(k);
        const had = attrs.delete(key);
        if (key === 'class') classes.clear();
        if (key === 'hidden') hiddenFlag = false;
        if (had) {
          for (const mo of mutationObservers) mo._notifyAttr(el, key);
        }
      },
      appendChild(child) {
        if (!child) return child;
        if (child.nodeType === 11) {
          for (const sub of child.children.slice()) el.appendChild(sub);
          child.children.length = 0;
          return child;
        }
        if (child.parentNode && child.parentNode !== el) child.remove?.();
        const existingIdx = children.indexOf(child);
        if (existingIdx >= 0) children.splice(existingIdx, 1);
        child.parentNode = el;
        child.parentElement = el.nodeType === 1 ? el : null;
        children.push(child);
        return child;
      },
      insertBefore(child, refNode) {
        if (!refNode) return el.appendChild(child);
        if (child.parentNode) child.remove?.();
        const idx = children.indexOf(refNode);
        child.parentNode = el;
        child.parentElement = el.nodeType === 1 ? el : null;
        if (idx >= 0) children.splice(idx, 0, child);
        else children.push(child);
        return child;
      },
      replaceChildren(...nodes) {
        for (const ch of children.slice()) {
          ch.parentNode = null;
          ch.parentElement = null;
        }
        children.length = 0;
        textVal = '';
        for (const n of nodes) el.appendChild(n);
      },
      replaceWith(newNode) {
        const p = el.parentNode;
        if (!p) return;
        const idx = p.children.indexOf(el);
        if (idx >= 0) {
          if (newNode.parentNode) newNode.remove?.();
          newNode.parentNode = p;
          newNode.parentElement = p.nodeType === 1 ? p : null;
          p.children.splice(idx, 1, newNode);
          el.parentNode = null;
          el.parentElement = null;
        }
      },
      remove() {
        const p = el.parentNode;
        if (!p) return;
        const idx = p.children.indexOf(el);
        if (idx >= 0) p.children.splice(idx, 1);
        el.parentNode = null;
        el.parentElement = null;
      },
      contains(target) {
        let cur = target;
        while (cur) {
          if (cur === el) return true;
          cur = cur.parentNode || null;
        }
        return false;
      },
      closest(sel) {
        let cur = el;
        while (cur && cur.nodeType === 1) {
          if (matchSelector(cur, sel)) return cur;
          cur = cur.parentElement;
        }
        return null;
      },
      querySelector(sel) {
        const walk = (parent) => {
          for (const ch of parent.children) {
            if (ch.nodeType === 1) {
              if (matchSelector(ch, sel)) return ch;
              const hit = walk(ch);
              if (hit) return hit;
            }
          }
          return null;
        };
        return walk(el);
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = (parent) => {
          for (const ch of parent.children) {
            if (ch.nodeType === 1) {
              if (matchSelector(ch, sel)) out.push(ch);
              walk(ch);
            }
          }
        };
        walk(el);
        return out;
      },
      getRootNode() {
        let cur = el;
        while (cur.parentNode) cur = cur.parentNode;
        return cur;
      },
      attachShadow() {
        const sr = makeEl('#shadow-root', 11);
        sr.host = el;
        el.shadowRoot = sr;
        return sr;
      },
      getBoundingClientRect() {
        return { left: 0, top: 0, right: el.clientWidth || 360, bottom: el.clientHeight || 600, width: el.clientWidth || 360, height: el.clientHeight || 600 };
      },
      getContext(kind) {
        return kind === '2d' ? makeCanvasCtx() : null;
      },
      focus() { doc.activeElement = el; },
      blur() { if (doc.activeElement === el) doc.activeElement = doc.body; },
      click() {
        el.dispatchEvent({ type: 'click', target: el, bubbles: true });
      },
      addEventListener: hub.addEventListener,
      removeEventListener: hub.removeEventListener,
      dispatchEvent(ev) {
        const evt = typeof ev === 'string' ? { type: ev, target: el } : { ...ev, target: ev.target || el };
        let stopped = false;
        evt.stopPropagation = () => { stopped = true; };
        evt.preventDefault = () => { evt.defaultPrevented = true; };
        let cur = el;
        while (cur) {
          cur._dispatchLocal?.(evt);
          if (stopped || evt.bubbles === false) break;
          cur = cur.parentNode || (cur === doc.documentElement ? doc : null);
        }
        return !evt.defaultPrevented;
      },
      _dispatchLocal: hub.dispatchEvent,
      listenerCount: hub.count
    };
    return el;
  }

  class MockMutationObserver {
    constructor(cb) {
      this._cb = cb;
      this._records = [];
      this.active = false;
    }
    observe(target, config = {}) {
      this._records.push({ target, config });
      this.active = true;
      mutationObservers.add(this);
    }
    disconnect() {
      this._records = [];
      this.active = false;
      mutationObservers.delete(this);
    }
    _notifyAttr(target, attrName) {
      if (!this.active) return;
      for (const rec of this._records) {
        if (rec.target === target && rec.config.attributes) {
          const filter = rec.config.attributeFilter;
          if (!Array.isArray(filter) || filter.includes(attrName)) {
            this._cb([{ type: 'attributes', target, attributeName: attrName }], this);
            return;
          }
        }
      }
    }
  }

  class MockResizeObserver {
    constructor(cb) {
      this._cb = cb;
      this.targets = new Set();
    }
    observe(t) {
      this.targets.add(t);
      resizeObservers.add(this);
    }
    unobserve(t) { this.targets.delete(t); }
    disconnect() {
      this.targets.clear();
      resizeObservers.delete(this);
    }
  }

  const win = {
    get screenX() { return screenX; },
    set screenX(v) { screenX = v; },
    get screenY() { return screenY; },
    set screenY(v) { screenY = v; },
    get innerWidth() { return viewportW; },
    set innerWidth(v) { viewportW = v; },
    get innerHeight() { return viewportH; },
    set innerHeight(v) { viewportH = v; },
    devicePixelRatio: 1,
    MutationObserver: MockMutationObserver,
    ResizeObserver: MockResizeObserver,
    CustomEvent: class MockCustomEvent {
      constructor(type, init = {}) {
        this.type = type;
        this.detail = init.detail || null;
      }
    },
    requestAnimationFrame(cb) {
      const id = nextRafId++;
      rafQueue.set(id, cb);
      return id;
    },
    cancelAnimationFrame(id) { rafQueue.delete(id); },
    setTimeout(cb, ms = 0) {
      const id = nextTimerId++;
      timers.set(id, { cb, ms });
      return id;
    },
    clearTimeout(id) { timers.delete(id); },
    getComputedStyle: () => ({
      fontFamily: 'sans-serif',
      paddingTop: '8px',
      paddingBottom: '8px',
      marginBottom: '6px'
    }),
    matchMedia: () => ({
      matches: false,
      addEventListener() {},
      removeEventListener() {}
    }),
    addEventListener: winHub.addEventListener,
    removeEventListener: winHub.removeEventListener,
    dispatchEvent: winHub.dispatchEvent,
    listenerCount: winHub.count
  };

  doc = {
    nodeType: 9,
    hidden: false,
    visibilityState: 'visible',
    activeElement: null,
    defaultView: win,
    documentElement: null,
    head: null,
    body: null,
    createElement: (tag) => makeEl(tag, 1),
    createElementNS: (_ns, tag) => makeEl(tag, 1),
    createDocumentFragment: () => makeEl('#fragment', 11),
    createTextNode: (txt) => ({ nodeType: 3, nodeValue: String(txt ?? ''), textContent: String(txt ?? ''), remove() {} }),
    getElementById(id) {
      return doc.body.querySelector(`#${id}`) || doc.head.querySelector(`#${id}`) || null;
    },
    querySelector(sel) {
      return doc.body.querySelector(sel) || doc.head.querySelector(sel) || null;
    },
    querySelectorAll(sel) {
      return [...doc.head.querySelectorAll(sel), ...doc.body.querySelectorAll(sel)];
    },
    addEventListener: docHub.addEventListener,
    removeEventListener: docHub.removeEventListener,
    dispatchEvent: docHub.dispatchEvent,
    _dispatchLocal: docHub.dispatchEvent,
    listenerCount: docHub.count
  };

  doc.documentElement = makeEl('html', 1);
  doc.head = makeEl('head', 1);
  doc.body = makeEl('body', 1);
  doc.documentElement.ownerDocument = doc;
  doc.head.ownerDocument = doc;
  doc.body.ownerDocument = doc;
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);
  doc.activeElement = doc.body;

  return {
    doc,
    win,
    rafQueue,
    timers,
    mutationObservers,
    resizeObservers,
    getStyleWrites: () => styleWriteCount,
    resetStyleWrites: () => { styleWriteCount = 0; },
    flushRaf(ts = 16) {
      const entries = Array.from(rafQueue.entries());
      rafQueue.clear();
      for (const [, cb] of entries) cb(ts);
      return entries.length;
    }
  };
}

function buildCompactSampleModels(sessionId, usedTokens, pct5h) {
  const limitTokens = 200000;
  const usedPct = Math.round((usedTokens / limitTokens) * 100);
  return {
    ctxModel: {
      sessionId,
      cascadeId: sessionId,
      lang: 'zh-CN',
      theme: 'dark',
      usedTokens,
      limitTokens,
      usedPct,
      usedSource: 'reported',
      latestStep: Math.round(usedTokens / 1000),
      updatedAt: 1700000000000 + usedTokens,
      forecast: {
        hasCompactionLine: true,
        compactionLineTokens: 194000,
        compactionLinePctOfWindow: 97,
        compactionLineSource: 'host',
        distanceToCompactionTokens: Math.max(0, 194000 - usedTokens),
        windowRemainingTokens: Math.max(0, limitTokens - usedTokens),
        windowRemainingPct: Math.max(0, 100 - usedPct),
        estimatedTurnsLeft: 12,
        isNearCompaction: false,
        isNearWindowHardCap: false
      },
      cacheWarmth: {
        active: true,
        state: 'expiring',
        mmss: '0:45',
        text: '<1m 即将冷失效',
        tooltip: 'cache expiring',
        warnRewarmPenalty: false,
        _input: { lastTurnEndedAtMs: Date.now() - 255000, ttlMs: 300000, cacheReadTokens: 12000 }
      },
      kernelXray: {
        isRunning: true,
        activeLayerCode: 'L2',
        elapsedMs: 2400,
        generatedAtMs: Date.now() - 2400,
        atomicSteps: [
          { stepIndex: 1, category: 'tool', label: 'read_file', durationMs: 120, status: 'done' }
        ]
      },
      rows: [
        {
          key: 'messages',
          label: '消息',
          tokens: Math.round(usedTokens * 0.6),
          pctOfDenom: 30,
          barWidthPct: 30,
          count: 2,
          color: '#338CED',
          children: [
            { label: '助手回复 #1', tokens: Math.round(usedTokens * 0.35), pctOfDenom: 17.5, source: 'reported', color: '#338CED' },
            { label: '用户提问 #1', tokens: Math.round(usedTokens * 0.25), pctOfDenom: 12.5, source: 'reported', color: '#5CA6F8' }
          ]
        },
        {
          key: 'tools',
          label: '工具定义',
          tokens: Math.round(usedTokens * 0.4),
          pctOfDenom: 20,
          barWidthPct: 20,
          count: 1,
          color: '#00A888',
          children: []
        }
      ],
      deferredItems: [],
      inventoryLists: []
    },
    qModel: {
      lang: 'zh-CN',
      accountDisplay: 'dev@example.com',
      accountScopeKey: 'acct-dev',
      poolKey: 'gemini',
      poolTheme: 'gemini',
      statusText: '刚刚更新',
      statusTone: 'normal',
      refreshing: false,
      cooldownRemainSec: 5,
      updatedAt: 1700000000000 + usedTokens,
      windows: [
        {
          windowKey: '5h',
          label: '5H',
          poolTheme: 'gemini',
          hasData: true,
          remainingPct: pct5h,
          pctText: `${pct5h}%`,
          tone: 'ok',
          usageTier: 'used_20',
          barColor: '#22C55E',
          resetText: '3 小时后重置'
        }
      ]
    }
  };
}

function buildFspShadowTree(env) {
  const host = env.doc.createElement('div');
  host.id = 'ag-context-meter';
  host.setAttribute('data-display-mode', 'full');
  env.doc.body.appendChild(host);
  const sr = host.attachShadow({ mode: 'open' });

  const panel = env.doc.createElement('div');
  panel.id = 'panel';
  panel.className = 'panel';
  sr.appendChild(panel);

  const pane = env.doc.createElement('div');
  pane.id = 'pane-ctx-session';
  panel.appendChild(pane);

  const root = env.doc.createElement('div');
  root.id = 'fsp-root';
  root.className = 'fsp-root';
  root.setAttribute('data-fsp-tier', 'L');
  root.setAttribute('data-fsp-active-preset', 'panorama');
  pane.appendChild(root);

  const topChrome = env.doc.createElement('div');
  topChrome.id = 'fsp-topchrome';
  topChrome.className = 'fsp-topchrome';
  root.appendChild(topChrome);

  const pbar = env.doc.createElement('div');
  pbar.id = 'fsp-pbar';
  pbar.className = 'fsp-pbar';
  topChrome.appendChild(pbar);

  const guide = env.doc.createElement('div');
  guide.id = 'fsp-guide';
  guide.className = 'fsp-guide';
  topChrome.appendChild(guide);

  const fb = env.doc.createElement('div');
  fb.id = 'fsp-fb';
  fb.className = 'fsp-fb';
  const qbox = env.doc.createElement('div');
  qbox.id = 'fsp-qbox';
  qbox.className = 'fsp-qbox';
  const qInput = env.doc.createElement('input');
  qInput.id = 'fsp-q';
  qInput.className = 'fsp-q';
  const qClear = env.doc.createElement('button');
  qClear.id = 'fsp-qclear';
  qClear.className = 'fsp-qclear';
  qbox.appendChild(qInput);
  qbox.appendChild(qClear);
  fb.appendChild(qbox);
  fb.appendChild(env.doc.createElement('div')).className = 'fsp-scopes';
  fb.appendChild(env.doc.createElement('span')).className = 'fsp-cnt';
  topChrome.appendChild(fb);

  const fsbar = env.doc.createElement('div');
  fsbar.id = 'fsp-fsbar';
  fsbar.className = 'fsp-fsbar';
  topChrome.appendChild(fsbar);

  const stage = env.doc.createElement('div');
  stage.id = 'fsp-stage';
  stage.className = 'fsp-stage';
  root.appendChild(stage);

  const grid = env.doc.createElement('div');
  grid.id = 'fsp-grid';
  grid.className = 'fsp-grid';
  stage.appendChild(grid);

  const bd = env.doc.createElement('div');
  bd.id = 'fsp-drawer-backdrop';
  bd.className = 'fsp-drawer-backdrop';
  stage.appendChild(bd);

  const drawer = env.doc.createElement('aside');
  drawer.id = 'fsp-drawer';
  drawer.className = 'fsp-drawer';
  drawer.appendChild(env.doc.createElement('div')).className = 'fsp-dh';
  const dtree = env.doc.createElement('div');
  dtree.className = 'fsp-dtree';
  dtree.appendChild(env.doc.createElement('div')).className = 'fsp-dcrumb';
  drawer.appendChild(dtree);
  drawer.appendChild(env.doc.createElement('div')).className = 'fsp-db';
  stage.appendChild(drawer);

  return { host, sr, panel, pane, root, pbar, grid, drawer, bd, qInput };
}

function buildFspSampleInput(route, reqCount, contextUsed, isStreaming = false) {
  const baseTs = 1710000000000;
  const calls = Array.from({ length: reqCount }, (_, idx) => ({
    callId: `${route}-call-${idx + 1}`,
    stepIndex: idx + 1,
    model: 'gemini-4-neon',
    inputTokens: 4000 + idx * 500,
    cacheReadTokens: 20000 + idx * 1000,
    cacheWriteTokens: idx === 0 ? 3000 : 0,
    outputTokens: 600 + idx * 80,
    thinkingTokens: 220,
    costUSD: 0.025 * (idx + 1),
    ttftSec: 0.42,
    streamingSec: 1.2,
    durationSec: 1.8,
    startedAtMs: baseTs + idx * 4000,
    endedAtMs: baseTs + idx * 4000 + 1800,
    status: isStreaming && idx === reqCount - 1 ? 'streaming' : 'completed'
  }));
  return {
    conversationId: route,
    sessionId: route,
    route,
    sessionTitle: `W47 Session ${route}`,
    contextUsed,
    contextBudget: 200000,
    calls,
    latest: {
      actual: contextUsed,
      budget: 200000,
      model: 'gemini-4-neon',
      isStreaming
    },
    timeline: {
      cascadeId: route,
      latestStep: reqCount,
      totalTokens: contextUsed,
      turns: calls.map((c, idx) => ({
        turnIndex: idx + 1,
        stepIndex: c.stepIndex,
        preview: `Prompt turn ${idx + 1}`,
        calls: [c]
      })),
      fileActivities: [
        { path: 'src/renderer/orb-positioning.js', basename: 'orb-positioning.js', readCount: 2, editCount: 1, totalCount: 3, addedLines: 24, removedLines: 6 }
      ],
      commandExecutions: [
        { id: 'cmd-1', stepIndex: 1, command: 'node --test', status: 'completed', exitCode: 0, durationSec: 0.9 }
      ],
      contextChangeEvents: []
    },
    contextInventory: {
      totalTokens: 12000,
      usedTokens: 12000,
      rules: [{ itemId: 'rule-agents', name: 'AGENTS.md', scope: 'workspace', tokens: 1800, enabled: true }]
    }
  };
}

test('W47-3 1/6: 严格 4 文件边界词法级 0 普通注释硬断言（覆盖 JS 行/块注释及模板字符串内 HTML/CSS 注释）', () => {
  const slash2 = String.fromCharCode(47, 47);
  const bOpen = String.fromCharCode(47, 42);
  const bClose = String.fromCharCode(42, 47);
  const hOpen = String.fromCharCode(60, 33, 45, 45);
  const hClose = String.fromCharCode(45, 45, 62);

  const syntheticSample = [
    `const url = "https://127.0.0.1:8080/a/b";`,
    `const re = /https?:\\/\\/[^/]+/i;`,
    `const x = 1; ${slash2} inline note`,
    `${bOpen} block note ${bClose}`,
    `const tpl = \`<div>${hOpen} html note ${hClose}<style>${bOpen} css note ${bClose}</style></div>\`;`
  ].join('\n');
  const sampleHits = scanOrdinaryCommentsLexical(syntheticSample, { allowDirectives: true });
  assert.equal(sampleHits.length, 4);
  assert.deepEqual(sampleHits.map((h) => h.kind), ['line', 'block', 'template_html', 'template_css']);

  const targetFiles = [
    { rel: 'src/renderer/orb-positioning.js', allowDirectives: true },
    { rel: 'src/renderer/full-session-panel.js', allowDirectives: true },
    { rel: 'src/renderer/compact-right-pane.js', allowDirectives: true },
    { rel: 'tests/meter-w47-orb-minimized-and-panels-lite-mode.test.js', allowDirectives: false }
  ];

  for (const entry of targetFiles) {
    const absPath = path.join(ROOT, entry.rel);
    const content = fs.readFileSync(absPath, 'utf8');
    const hits = scanOrdinaryCommentsLexical(content, { allowDirectives: entry.allowDirectives });
    assert.equal(
      hits.length,
      0,
      `${entry.rel} must have 0 ordinary comments, found: ${JSON.stringify(hits.slice(0, 5))}`
    );
  }
});

test('W47-3 2/6: orb-positioning 统一最小化判定、-30000 零写入零 rAF、多屏负坐标免误判、focus/resize 单帧合并恢复与空闲零拖拽监听', () => {
  assert.equal(orbPosMod.isWindowMinimizedOrHidden({ screenX: -11520, screenY: -2160 }, { hidden: false, visibilityState: 'visible' }), false);
  assert.equal(orbPosMod.isWindowMinimizedOrHidden({ screenX: -30000, screenY: 0 }, { hidden: false, visibilityState: 'visible' }), true);
  assert.equal(orbPosMod.isWindowMinimizedOrHidden({ screenX: 0, screenY: -32000 }, { hidden: false, visibilityState: 'visible' }), true);
  assert.equal(orbPosMod.isWindowMinimizedOrHidden({ screenX: 100, screenY: 100 }, { hidden: true, visibilityState: 'visible' }), true);
  assert.equal(orbPosMod.isWindowMinimizedOrHidden({ screenX: 100, screenY: 100 }, { hidden: false, visibilityState: 'hidden' }), true);

  const winHub = createTrackedEventHub();
  const docHub = createTrackedEventHub();
  const orbHub = createTrackedEventHub();
  const rafQueue = new Map();
  let nextRafId = 1;
  let screenX = -11520;
  let screenY = -1440;
  let viewportW = 1280;
  let viewportH = 800;
  let observerCb = null;

  const docAttrs = new Map();
  const bodyAttrs = new Map();
  const doc = {
    hidden: false,
    visibilityState: 'visible',
    documentElement: {
      classList: { contains: () => false },
      getAttribute: (k) => (docAttrs.has(k) ? docAttrs.get(k) : null),
      setAttribute: (k, v) => { docAttrs.set(k, String(v)); },
      removeAttribute: (k) => { docAttrs.delete(k); }
    },
    body: {
      children: [],
      getAttribute: (k) => (bodyAttrs.has(k) ? bodyAttrs.get(k) : null),
      setAttribute: (k, v) => { bodyAttrs.set(k, String(v)); },
      removeAttribute: (k) => { bodyAttrs.delete(k); }
    },
    addEventListener: docHub.addEventListener,
    removeEventListener: docHub.removeEventListener,
    dispatchEvent: docHub.dispatchEvent
  };

  class MockMO {
    constructor(cb) { observerCb = cb; }
    observe() {}
    disconnect() { observerCb = null; }
  }

  const win = {
    get screenX() { return screenX; },
    get screenY() { return screenY; },
    get innerWidth() { return viewportW; },
    get innerHeight() { return viewportH; },
    MutationObserver: MockMO,
    requestAnimationFrame(cb) {
      const id = nextRafId++;
      rafQueue.set(id, cb);
      return id;
    },
    cancelAnimationFrame(id) { rafQueue.delete(id); },
    matchMedia: () => ({ matches: false }),
    addEventListener: winHub.addEventListener,
    removeEventListener: winHub.removeEventListener,
    dispatchEvent: winHub.dispatchEvent
  };

  let styleWrites = 0;
  let attrWrites = 0;
  const styleBacking = {
    left: '',
    top: '',
    transform: '',
    transition: '',
    willChange: '',
    display: '',
    pointerEvents: '',
    backdropFilter: 'blur(12px)',
    webkitBackdropFilter: 'blur(12px)',
    backgroundColor: 'rgba(10, 10, 14, 0.6)'
  };
  const orbAttrs = new Map();
  const orb = {
    hidden: false,
    isConnected: true,
    classList: { add() {}, remove() {}, contains: () => false },
    style: new Proxy(styleBacking, {
      set(target, prop, val) {
        if (target[prop] !== String(val)) styleWrites += 1;
        target[prop] = String(val);
        return true;
      }
    }),
    getAttribute: (k) => (orbAttrs.has(k) ? orbAttrs.get(k) : null),
    setAttribute(k, v) {
      attrWrites += 1;
      orbAttrs.set(k, String(v));
    },
    removeAttribute(k) {
      attrWrites += 1;
      orbAttrs.delete(k);
    },
    getBoundingClientRect() {
      return { left: parseFloat(styleBacking.left) || 0, top: parseFloat(styleBacking.top) || 0, width: 46, height: 46 };
    },
    addEventListener: orbHub.addEventListener,
    removeEventListener: orbHub.removeEventListener,
    dispatchEvent: orbHub.dispatchEvent
  };

  const ctrl = orbPosMod.createOrbPositioningController({
    document: doc,
    window: win,
    initialAnchor: { x: 1222, y: 400 }
  });
  ctrl.attach(orb);

  assert.equal(winHub.count('pointermove'), 0);
  assert.equal(winHub.count('pointerup'), 0);
  assert.equal(winHub.count('pointercancel'), 0);
  assert.equal(winHub.count('blur'), 0);
  assert.equal(winHub.count('keydown'), 0);
  assert.equal(winHub.count('focus'), 1);
  assert.equal(winHub.count('resize'), 1);
  assert.equal(styleBacking.left, '1222px');

  screenX = -32000;
  screenY = -32000;
  styleWrites = 0;
  attrWrites = 0;

  doc.documentElement.setAttribute(orbPosMod.THINKING_ACTIVE_ATTR, 'true');
  observerCb?.();
  ctrl.syncThinkingCalmState();
  viewportW = 500;
  viewportH = 380;
  win.dispatchEvent({ type: 'resize' });
  const deferredSync = ctrl.syncVisibilityAndPosition();
  assert.equal(deferredSync.deferred, true);
  ctrl.setAnchorFromExternal({ x: 480, y: 360 });

  assert.equal(styleWrites, 0);
  assert.equal(attrWrites, 0);
  assert.equal(rafQueue.size, 0);
  assert.equal(ctrl.getState().pendingWakeSync, true);
  assert.equal(orb.getAttribute(orbPosMod.ORB_THINKING_CALM_ATTR), null);
  assert.equal(styleBacking.backdropFilter, 'blur(12px)');

  screenX = 120;
  screenY = 80;
  win.dispatchEvent({ type: 'focus' });
  win.dispatchEvent({ type: 'resize' });
  assert.equal(rafQueue.size, 1);

  const pending = Array.from(rafQueue.entries());
  rafQueue.clear();
  for (const [, cb] of pending) cb(16);

  assert.equal(ctrl.getState().pendingWakeSync, false);
  assert.equal(orb.getAttribute(orbPosMod.ORB_THINKING_CALM_ATTR), 'true');
  assert.equal(styleBacking.backdropFilter, 'none');
  const bounds = orbPosMod.computeSafeOrbBounds(500, 380, orbPosMod.ORB_SIZE_PX);
  assert.ok(ctrl.getState().displayPos.x >= bounds.minX && ctrl.getState().displayPos.x <= bounds.maxX);
  assert.ok(ctrl.getState().displayPos.y >= bounds.minY && ctrl.getState().displayPos.y <= bounds.maxY);

  ctrl.detach();
  assert.equal(winHub.count(), 0);
  assert.equal(docHub.count(), 0);
  assert.equal(orbHub.count(), 0);
  ctrl.destroy();
});

test('W47-3 3/6: orb-positioning 轻量省内存模式（data-ag-lite-mode="true"）退出思考态不强刷毛玻璃 backdropFilter，关闭轻量模式后自动恢复', () => {
  const env = createPanelDomHarness({ screenX: 100, screenY: 80 });
  const orb = env.doc.createElement('button');
  orb.className = 'ctx-radial-orb';
  orb.style.backdropFilter = 'blur(14px) saturate(1.26)';
  orb.style.webkitBackdropFilter = 'blur(14px) saturate(1.26)';
  orb.style.backgroundColor = 'rgba(24, 24, 28, 0.42)';
  env.doc.body.appendChild(orb);

  const ctrl = orbPosMod.createOrbPositioningController({
    document: env.doc,
    window: env.win,
    initialAnchor: { x: 800, y: 420 }
  });
  ctrl.attach(orb);

  env.doc.documentElement.setAttribute(orbPosMod.THINKING_ACTIVE_ATTR, 'true');
  assert.equal(orb.getAttribute(orbPosMod.ORB_THINKING_CALM_ATTR), 'true');
  assert.equal(orb.style.backdropFilter, 'none');
  assert.equal(orb.style.webkitBackdropFilter, 'none');

  env.doc.documentElement.setAttribute('data-ag-lite-mode', 'true');
  env.doc.body.setAttribute('data-ag-lite-mode', 'true');

  let blurWriteAttempts = 0;
  const origStyle = orb.style;
  const guardedStyle = new Proxy(origStyle, {
    set(target, prop, val) {
      if ((prop === 'backdropFilter' || prop === 'webkitBackdropFilter') && /blur\(/i.test(String(val))) {
        blurWriteAttempts += 1;
      }
      target[prop] = val;
      return true;
    }
  });
  orb.style = guardedStyle;

  env.doc.documentElement.removeAttribute(orbPosMod.THINKING_ACTIVE_ATTR);
  assert.equal(orb.getAttribute(orbPosMod.ORB_THINKING_CALM_ATTR), null);
  assert.equal(orb.getAttribute('data-ag-lite-mode'), 'true');
  assert.equal(blurWriteAttempts, 0);
  assert.equal(orb.style.backdropFilter, 'none');
  assert.equal(orb.style.webkitBackdropFilter, 'none');
  assert.equal(ctrl.getState().liteModeActive, true);
  assert.equal(ctrl.getState().liteModeGlassSuppressed, true);

  env.doc.documentElement.removeAttribute('data-ag-lite-mode');
  env.doc.body.removeAttribute('data-ag-lite-mode');
  ctrl.syncThinkingCalmState();

  assert.equal(orb.getAttribute('data-ag-lite-mode'), null);
  assert.equal(orb.style.backdropFilter, 'blur(14px) saturate(1.26)');
  assert.equal(orb.style.webkitBackdropFilter, 'blur(14px) saturate(1.26)');
  assert.equal(orb.style.backgroundColor, 'rgba(24, 24, 28, 0.42)');

  ctrl.destroy();
  assert.equal(env.win.listenerCount(), 0);
  assert.equal(env.doc.listenerCount(), 0);
});

test('W47-3 4/6: compact-right-pane 在 -30000 最小化时休眠轮询与定时器、focus 补绘快照，并在轻量模式下同步属性、停用脉冲且完整保留交互', () => {
  const env = createPanelDomHarness({ screenX: -11520, screenY: 0 });
  const overview = env.doc.createElement('aside');
  overview.setAttribute('data-testid', 'overview-panel');
  const scrollBox = env.doc.createElement('div');
  overview.appendChild(scrollBox);
  env.doc.body.appendChild(overview);

  let quotaRefreshCount = 0;
  const prevGlobals = {
    document: global.document,
    window: global.window,
    setTimeout: global.setTimeout,
    clearTimeout: global.clearTimeout,
    requestAnimationFrame: global.requestAnimationFrame,
    cancelAnimationFrame: global.cancelAnimationFrame,
    MutationObserver: global.MutationObserver,
    ResizeObserver: global.ResizeObserver
  };
  global.document = env.doc;
  global.window = env.win;
  global.setTimeout = env.win.setTimeout;
  global.clearTimeout = env.win.clearTimeout;
  global.requestAnimationFrame = env.win.requestAnimationFrame;
  global.cancelAnimationFrame = env.win.cancelAnimationFrame;
  global.MutationObserver = env.win.MutationObserver;
  global.ResizeObserver = env.win.ResizeObserver;

  try {
    const ctrl = compactMod.createCompactRightPaneController({
      document: env.doc,
      window: env.win,
      onRefreshQuota: () => { quotaRefreshCount += 1; }
    });

    const m1 = buildCompactSampleModels('sess-cp-1', 60000, 80);
    const r1 = ctrl.render(m1.ctxModel, m1.qModel);
    assert.equal(r1.rendered, true);
    const rootEl = ctrl.getHostElement();
    assert.ok(rootEl);
    assert.ok(rootEl.textContent.includes('30%'));
    assert.ok(ctrl.getListenerStats().timerCount >= 1);
    const rebuildsBeforeMin = ctrl.getState().domRebuildCount;

    env.win.screenX = -32000;
    env.win.screenY = -32000;
    env.win.dispatchEvent({ type: 'resize' });
    assert.equal(ctrl.getListenerStats().timerCount, 0);
    assert.equal(rootEl.getAttribute('data-page-hidden'), 'true');

    env.resetStyleWrites();
    const m2 = buildCompactSampleModels('sess-cp-1', 120000, 42);
    const rMin = ctrl.update(m2.ctxModel, m2.qModel);
    assert.equal(rMin.rendered, false);
    assert.equal(rMin.deferred, true);
    assert.equal(ctrl.getState().domRebuildCount, rebuildsBeforeMin);
    assert.equal(ctrl.getState().hasPendingData, true);
    assert.equal(env.getStyleWrites(), 0);
    assert.equal(rootEl.textContent.includes('42%'), false);

    env.win.screenX = 140;
    env.win.screenY = 80;
    env.win.dispatchEvent({ type: 'focus' });
    assert.equal(ctrl.getState().hasPendingData, false);
    assert.equal(rootEl.getAttribute('data-page-hidden'), 'false');
    assert.equal(rootEl.textContent.includes('42%'), true);

    env.doc.documentElement.setAttribute('data-ag-lite-mode', 'true');
    env.win.dispatchEvent(new env.win.CustomEvent('ag-lite-mode-change', { detail: { enabled: true } }));
    assert.equal(rootEl.getAttribute('data-ag-lite-mode'), 'true');
    assert.equal(ctrl.getState().liteModeActive, true);

    const refreshBtn = rootEl.querySelector('[data-testid="ag-compact-quota-refresh"]');
    assert.ok(refreshBtn);
    refreshBtn.disabled = false;
    refreshBtn.click();
    assert.equal(quotaRefreshCount, 1);
    assert.equal(refreshBtn.classList.contains('is-spinning'), false);
    const qList = rootEl.querySelector('.ag-cp-q-list');
    assert.equal(qList?.classList.contains('is-syncing-subtle'), false);

    const m3 = buildCompactSampleModels('sess-cp-1', 150000, 28);
    ctrl.render(m3.ctxModel, m3.qModel);
    assert.equal(rootEl.textContent.includes('28%'), true);

    const msgRow = rootEl.querySelector('[data-cp-row-key="messages"]');
    assert.ok(msgRow);
    assert.equal(msgRow.getAttribute('aria-expanded'), 'false');
    msgRow.dispatchEvent({ type: 'keydown', key: 'Enter', bubbles: true });
    const msgRowAfter = rootEl.querySelector('[data-cp-row-key="messages"]');
    assert.equal(msgRowAfter.getAttribute('aria-expanded'), 'true');

    const kxBtn = rootEl.querySelector('[data-testid="ag-compact-kernel-xray-toggle"]');
    if (kxBtn) {
      kxBtn.click();
      assert.equal(kxBtn.getAttribute('aria-expanded'), 'true');
      env.doc.dispatchEvent({ type: 'keydown', key: 'Escape' });
      assert.equal(kxBtn.getAttribute('aria-expanded'), 'false');
    }

    const showcase = compactMod.createDualModeShowcaseController({ document: env.doc });
    showcase.open({ lang: 'zh-CN', theme: 'dark', displayMode: 'compact' });
    const overlayEl = env.doc.getElementById(compactMod.DUAL_MODE_SHOWCASE_ID);
    assert.equal(overlayEl?.getAttribute('data-ag-lite-mode'), 'true');
    showcase.dispose();
    assert.equal(showcase.getListenerStats().listenerCount, 0);

    env.doc.documentElement.removeAttribute('data-ag-lite-mode');
    env.win.dispatchEvent(new env.win.CustomEvent('ag-lite-mode-change', { detail: { enabled: false } }));
    assert.equal(rootEl.getAttribute('data-ag-lite-mode'), null);

    ctrl.dispose();
    assert.deepEqual(ctrl.getListenerStats(), {
      observerCount: 0,
      listenerCount: 0,
      timerCount: 0,
      mounted: false
    });
    assert.equal(env.doc.listenerCount(), 0);
    assert.equal(env.win.listenerCount(), 0);
  } finally {
    for (const [k, v] of Object.entries(prevGlobals)) {
      if (v === undefined) delete global[k];
      else global[k] = v;
    }
  }
});

test('W47-3 5/6: full-session-panel 在 -30000 最小化时跳过重排与账本重算、focus 单帧补绘，并在轻量模式下停用脉冲定时器且完整保留抽屉/交互/清理', () => {
  const env = createPanelDomHarness({ screenX: -11520, screenY: -720, panelWidth: 960, panelHeight: 720 });
  const dom = buildFspShadowTree(env);

  const prevGlobals = {
    document: global.document,
    window: global.window,
    setTimeout: global.setTimeout,
    clearTimeout: global.clearTimeout,
    requestAnimationFrame: global.requestAnimationFrame,
    cancelAnimationFrame: global.cancelAnimationFrame,
    MutationObserver: global.MutationObserver,
    ResizeObserver: global.ResizeObserver
  };
  global.document = env.doc;
  global.window = env.win;
  global.setTimeout = env.win.setTimeout;
  global.clearTimeout = env.win.clearTimeout;
  global.requestAnimationFrame = env.win.requestAnimationFrame;
  global.cancelAnimationFrame = env.win.cancelAnimationFrame;
  global.MutationObserver = env.win.MutationObserver;
  global.ResizeObserver = env.win.ResizeObserver;

  try {
    const fsp = fspMod.createFullSessionPanelController({
      document: env.doc,
      window: env.win,
      getShadowRoot: () => dom.sr,
      getHostEl: () => dom.host,
      getPanelEl: () => dom.panel,
      getCore: () => coreMod,
      getLang: () => 'zh-CN',
      isLightTheme: () => false,
      isRtl: () => false
    });

    fsp.mount();
    const input1 = buildFspSampleInput('sess-fsp-1', 2, 48000, true);
    fsp.renderFullSessionPanel(input1);
    assert.equal(fsp.getState().totals.reqCount, 2);
    assert.notEqual(fsp.getState().motionMode, 'stopped');

    const domRendersBeforeMin = fsp.getState().domRenderCount;
    const layoutSeqBeforeMin = fsp.getState().layoutSeq;
    const ledgerBuildsBeforeMin = fsp.getState().ledgerBuildCount;

    env.win.screenX = -32000;
    env.win.screenY = -32000;
    env.win.dispatchEvent({ type: 'resize' });
    assert.equal(fsp.getState().isMinimizedOrHidden, true);
    assert.equal(fsp.getState().motionMode, 'stopped');

    env.resetStyleWrites();
    const input2 = buildFspSampleInput('sess-fsp-1', 5, 96000, true);
    fsp.renderFullSessionPanel(input2);
    assert.equal(fsp.getState().pendingDataDirty, true);
    assert.equal(fsp.getState().hiddenSkipCount, 1);
    assert.equal(fsp.getState().domRenderCount, domRendersBeforeMin);
    assert.equal(fsp.getState().layoutSeq, layoutSeqBeforeMin);
    assert.equal(fsp.getState().ledgerBuildCount, ledgerBuildsBeforeMin);
    assert.equal(fsp.getState().totals.reqCount, 2);
    assert.equal(env.getStyleWrites(), 0);

    env.win.screenX = 120;
    env.win.screenY = 60;
    env.win.dispatchEvent({ type: 'focus' });
    assert.equal(env.rafQueue.size, 1);
    env.flushRaf(32);

    assert.equal(fsp.getState().pendingDataDirty, false);
    assert.equal(fsp.getState().totals.reqCount, 5);
    assert.ok(fsp.getState().domRenderCount > domRendersBeforeMin);

    dom.bd.style.backdropFilter = 'blur(8px)';
    env.doc.documentElement.setAttribute('data-ag-lite-mode', 'true');
    env.doc.body.setAttribute('data-ag-lite-mode', 'true');
    env.win.dispatchEvent(new env.win.CustomEvent('ag-lite-mode-change', { detail: { enabled: true } }));

    assert.equal(dom.root.getAttribute('data-ag-lite-mode'), 'true');
    assert.equal(dom.pbar.getAttribute('data-ag-lite-mode'), 'true');
    assert.equal(dom.bd.style.backdropFilter, 'none');
    assert.equal(fsp.getState().liteModeActive, true);
    assert.equal(fsp.getState().motionMode, 'stopped');

    const input3 = buildFspSampleInput('sess-fsp-1', 7, 134000, true);
    fsp.update(input3);
    assert.equal(fsp.getState().totals.reqCount, 7);
    assert.equal(fsp.getState().motionMode, 'stopped');

    fsp.applyAction('req:1', { openDrawer: true });
    assert.equal(fsp.getState().drawerOpen, true);
    const consumed = fsp.consumeEscape({ key: 'Escape', preventDefault() {}, stopPropagation() {} });
    assert.equal(consumed, true);
    assert.equal(fsp.getState().drawerOpen, false);

    fsp.loadPreset('triad');
    assert.equal(fsp.getState().presetId, 'triad');

    env.doc.documentElement.removeAttribute('data-ag-lite-mode');
    env.doc.body.removeAttribute('data-ag-lite-mode');
    env.win.dispatchEvent(new env.win.CustomEvent('ag-lite-mode-change', { detail: { enabled: false } }));
    assert.equal(dom.root.getAttribute('data-ag-lite-mode'), null);
    assert.notEqual(fsp.getState().motionMode, 'stopped');

    fsp.dispose();
    assert.equal(fsp.getState().boundCleanupCount, 0);
    assert.equal(env.win.listenerCount(), 0);
    assert.equal(env.doc.listenerCount(), 0);
    assert.equal(env.mutationObservers.size, 0);
    assert.equal(env.resizeObservers.size, 0);
  } finally {
    for (const [k, v] of Object.entries(prevGlobals)) {
      if (v === undefined) delete global[k];
      else global[k] = v;
    }
  }
});

test('W47-3 6/6: 真实无头 Edge/Chromium CDP E2E 端到端校验悬浮球与双面板 Windows -32000 最小化唤醒及轻量省内存模式联动', async (t) => {
  const browser = findBrowserExecutable();
  if (!browser) {
    t.skip('No local Edge/Chromium executable available');
    return;
  }

  const localesDir = path.join(ROOT, 'src', 'renderer', 'locales');
  const localeBundles = {};
  for (const fname of ['zh-CN.json', 'en.json']) {
    const p = path.join(localesDir, fname);
    if (fs.existsSync(p)) {
      localeBundles[fname.slice(0, -5)] = JSON.parse(fs.readFileSync(p, 'utf8'));
    }
  }
  const i18nRaw = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'i18n.js'), 'utf8')
    .replace('/* @INSERT_PANEL_LOCALES */ {}', () => JSON.stringify(localeBundles));

  const assets = {
    '/styles.css': {
      type: 'text/css; charset=utf-8',
      body: fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'styles.css'), 'utf8')
    },
    '/i18n.js': {
      type: 'application/javascript; charset=utf-8',
      body: i18nRaw
    },
    '/meter-core.js': {
      type: 'application/javascript; charset=utf-8',
      body: fs.readFileSync(path.join(ROOT, 'lib', 'meter-core.js'), 'utf8')
    },
    '/orb-positioning.js': {
      type: 'application/javascript; charset=utf-8',
      body: fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'orb-positioning.js'), 'utf8')
    },
    '/compact-right-pane.js': {
      type: 'application/javascript; charset=utf-8',
      body: fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'compact-right-pane.js'), 'utf8')
    },
    '/full-session-panel.js': {
      type: 'application/javascript; charset=utf-8',
      body: fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'full-session-panel.js'), 'utf8')
    }
  };

  const pageHtml = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <title>W47-3 Orb & Panels Lite Mode E2E</title>
  <link rel="stylesheet" href="/styles.css" />
  <style>
    html, body { margin: 0; padding: 0; width: 1280px; height: 800px; background: #121317; color: #ececef; font-family: system-ui, sans-serif; }
    #workbench { display: flex; width: 1280px; height: 760px; }
    #fsp-host { flex: 1 1 880px; min-width: 600px; height: 760px; position: relative; }
    #native-overview { width: 360px; height: 760px; overflow-y: auto; background: #181a20; border-left: 1px solid rgba(255,255,255,0.08); }
    #test-orb { position: fixed; width: 46px; height: 46px; border-radius: 999px; background: rgba(24,24,28,0.48); backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px); }
  </style>
</head>
<body>
  <div id="workbench">
    <div id="fsp-host" data-display-mode="full"></div>
    <aside id="native-overview" data-testid="overview-panel">
      <div id="native-overview-scroll"></div>
    </aside>
  </div>
  <button id="test-orb" class="ctx-radial-orb" type="button"></button>
  <script>window.module = undefined; window.exports = undefined;</script>
  <script src="/i18n.js"></script>
  <script src="/meter-core.js"></script>
  <script src="/orb-positioning.js"></script>
  <script src="/compact-right-pane.js"></script>
  <script src="/full-session-panel.js"></script>
</body>
</html>`;

  const server = http.createServer((req, res) => {
    const u = new URL(req.url || '/', 'http://127.0.0.1');
    const asset = assets[u.pathname];
    if (asset) {
      res.writeHead(200, { 'Content-Type': asset.type });
      res.end(asset.body);
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(pageHtml);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-w47-3-e2e-'));

  let chromeProc = null;
  let cdp = null;
  t.after(async () => {
    try { if (cdp) await cdp.send('Browser.close').catch(() => {}); } catch {}
    try { cdp?.close?.(); } catch {}
    try { chromeProc?.kill?.(); } catch {}
    await new Promise((r) => setTimeout(r, 120));
    await new Promise((resolve) => server.close(resolve));
    try { fs.rmSync(userDataDir, { recursive: true, force: true, maxRetries: 6, retryDelay: 80 }); } catch {}
  });

  chromeProc = spawn(browser.path, [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--window-size=1280,800',
    '--remote-debugging-port=0',
    `--user-data-dir=${userDataDir}`,
    `http://127.0.0.1:${port}/`
  ], { stdio: ['ignore', 'ignore', 'pipe'] });

  const wsUrl = await new Promise((resolve, reject) => {
    let stderrBuf = '';
    const timer = setTimeout(() => reject(new Error(`Timed out waiting for DevTools wsUrl: ${stderrBuf.slice(0, 360)}`)), 12000);
    chromeProc.stderr.on('data', (chunk) => {
      stderrBuf += String(chunk);
      const match = stderrBuf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (match) {
        clearTimeout(timer);
        resolve(match[1]);
      }
    });
    chromeProc.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Browser exited early with code ${code}`));
    });
  });

  const browserHttpOrigin = wsUrl.replace(/^ws:\/\//, 'http://').replace(/\/devtools\/browser\/.*$/, '');
  const listRes = await fetch(`${browserHttpOrigin}/json/list`);
  const targets = await listRes.json();
  const pageTarget = targets.find((x) => x.type === 'page' && x.webSocketDebuggerUrl) || targets[0];
  assert.ok(pageTarget && pageTarget.webSocketDebuggerUrl);

  cdp = new CdpClient(pageTarget.webSocketDebuggerUrl);
  await cdp.connect();
  await cdp.send('Runtime.enable');
  await cdp.send('Page.enable');
  await waitForPageReady(
    cdp,
    'document.readyState === "complete" && Boolean(window.AGOrbPositioning && window.__AGCompactRightPane && window.__AGFullSessionPanel && window.__AGContextMeterCore)',
    10000
  );

  const report = await cdp.evaluate(`(async () => {
    let fakeScreenX = -11520;
    let fakeScreenY = 0;
    Object.defineProperty(window, 'screenX', { configurable: true, get: () => fakeScreenX });
    Object.defineProperty(window, 'screenY', { configurable: true, get: () => fakeScreenY });

    const orbEl = document.getElementById('test-orb');
    orbEl.style.backdropFilter = 'blur(12px)';
    orbEl.style.webkitBackdropFilter = 'blur(12px)';
    orbEl.style.backgroundColor = 'rgba(24, 24, 28, 0.48)';

    const orbCtrl = window.AGOrbPositioning.createOrbPositioningController({
      document,
      window,
      initialAnchor: { x: 1200, y: 420 }
    });
    orbCtrl.attach(orbEl);

    const fspHost = document.getElementById('fsp-host');
    const sr = fspHost.attachShadow({ mode: 'open' });
    const cssLink = document.createElement('style');
    cssLink.textContent = '#panel{width:880px;height:740px;overflow:auto;position:relative;display:block;} #fsp-root{width:860px;min-height:700px;position:relative;display:block;} #fsp-stage{width:860px;min-height:640px;position:relative;} #fsp-grid{width:840px;min-height:600px;position:relative;}';
    sr.appendChild(cssLink);
    const panelWrap = document.createElement('div');
    panelWrap.id = 'panel';
    panelWrap.innerHTML = [
      '<div id="pane-ctx-session">',
      '  <div id="fsp-root" class="fsp-root" data-fsp-tier="L" data-fsp-active-preset="panorama">',
      '    <div id="fsp-topchrome" class="fsp-topchrome">',
      '      <div id="fsp-pbar" class="fsp-pbar"></div>',
      '      <div id="fsp-guide" class="fsp-guide"></div>',
      '      <div id="fsp-fb" class="fsp-fb">',
      '        <div id="fsp-qbox" class="fsp-qbox"><input id="fsp-q" class="fsp-q" type="search" /><button id="fsp-qclear" class="fsp-qclear" type="button">x</button></div>',
      '        <div class="fsp-scopes"></div><span class="fsp-cnt"></span>',
      '      </div>',
      '      <div id="fsp-fsbar" class="fsp-fsbar"></div>',
      '    </div>',
      '    <div id="fsp-stage" class="fsp-stage">',
      '      <div id="fsp-grid" class="fsp-grid"></div>',
      '      <div id="fsp-drawer-backdrop" class="fsp-drawer-backdrop"></div>',
      '      <aside id="fsp-drawer" class="fsp-drawer"><div class="fsp-dh"></div><div class="fsp-dtree"><div class="fsp-dcrumb"></div></div><div class="fsp-db"></div></aside>',
      '    </div>',
      '  </div>',
      '</div>'
    ].join('');
    sr.appendChild(panelWrap);

    const makeFspPayload = (n, tok) => ({
      conversationId: 'e2e-sess',
      sessionId: 'e2e-sess',
      route: 'e2e-sess',
      contextUsed: tok,
      contextBudget: 200000,
      latest: { actual: tok, budget: 200000, model: 'gemini-4-neon', isStreaming: true },
      calls: Array.from({ length: n }, (_, i) => ({
        callId: 'c-' + (i + 1),
        stepIndex: i + 1,
        model: 'gemini-4-neon',
        inputTokens: 5000,
        cacheReadTokens: 15000,
        outputTokens: 600,
        costUSD: 0.02,
        durationSec: 1.4,
        ttftSec: 0.3,
        startedAtMs: 1710000000000 + i * 3000,
        endedAtMs: 1710000001400 + i * 3000,
        status: i === n - 1 ? 'streaming' : 'completed'
      }))
    });

    const fspCtrl = window.__AGFullSessionPanel.createFullSessionPanelController({
      document,
      window,
      getShadowRoot: () => sr,
      getHostEl: () => fspHost,
      getPanelEl: () => sr.getElementById('panel'),
      getCore: () => window.__AGContextMeterCore,
      getLang: () => 'zh-CN',
      isLightTheme: () => false,
      isRtl: () => false
    });
    fspCtrl.mount();
    fspCtrl.updateData(makeFspPayload(2, 42000));

    const makeCompactModels = (usedTok, pct) => ({
      ctx: {
        sessionId: 'e2e-sess',
        cascadeId: 'e2e-sess',
        lang: 'zh-CN',
        theme: 'dark',
        usedTokens: usedTok,
        limitTokens: 200000,
        usedPct: Math.round((usedTok / 200000) * 100),
        usedSource: 'reported',
        latestStep: Math.round(usedTok / 1000),
        updatedAt: 1710000000000 + usedTok,
        forecast: {
          hasCompactionLine: true,
          compactionLineTokens: 194000,
          compactionLinePctOfWindow: 97,
          compactionLineSource: 'host',
          distanceToCompactionTokens: 194000 - usedTok,
          windowRemainingTokens: 200000 - usedTok,
          windowRemainingPct: 100 - Math.round((usedTok / 200000) * 100)
        },
        rows: [
          {
            key: 'messages',
            label: '消息',
            tokens: usedTok,
            pctOfDenom: Math.round((usedTok / 200000) * 100),
            barWidthPct: Math.round((usedTok / 200000) * 100),
            count: 1,
            color: '#338CED',
            children: [{ label: '对话轮次 #1', tokens: usedTok, pctOfDenom: 20, source: 'reported', color: '#338CED' }]
          }
        ],
        deferredItems: [],
        inventoryLists: []
      },
      quota: {
        lang: 'zh-CN',
        accountDisplay: 'e2e@example.com',
        accountScopeKey: 'e2e',
        poolKey: 'gemini',
        poolTheme: 'gemini',
        statusText: '刚刚更新',
        statusTone: 'normal',
        refreshing: false,
        cooldownRemainSec: 0,
        updatedAt: 1710000000000 + usedTok,
        windows: [{ windowKey: '5h', label: '5H', poolTheme: 'gemini', hasData: true, remainingPct: pct, pctText: pct + '%', tone: 'ok', usageTier: 'used_20', barColor: '#22C55E', resetText: '4h' }]
      }
    });

    const compactCtrl = window.__AGCompactRightPane.createCompactRightPaneController({ document, window });
    const cm1 = makeCompactModels(40000, 85);
    compactCtrl.render(cm1.ctx, cm1.quota);

    const multiMonitorNotMisjudged = {
      orbMinimized: window.AGOrbPositioning.isWindowMinimizedOrHidden(window, document),
      fspReqs: fspCtrl.getState().totals.reqCount,
      compactMounted: compactCtrl.getState().mounted
    };

    fakeScreenX = -32000;
    fakeScreenY = -32000;
    window.dispatchEvent(new Event('resize'));

    document.documentElement.setAttribute('data-ag-thinking-active', 'true');
    await new Promise((r) => setTimeout(r, 20));

    fspCtrl.updateData(makeFspPayload(4, 88000));
    const cm2 = makeCompactModels(88000, 61);
    const cpMinRes = compactCtrl.render(cm2.ctx, cm2.quota);

    const whileMinimized = {
      orbCalmAttr: orbEl.getAttribute('data-ag-thinking-calm'),
      orbInlineBlur: orbEl.style.backdropFilter,
      fspPending: fspCtrl.getState().pendingDataDirty,
      fspReqStillOld: fspCtrl.getState().totals.reqCount,
      fspMotion: fspCtrl.getState().motionMode,
      cpDeferred: Boolean(cpMinRes.deferred),
      cpPending: compactCtrl.getState().hasPendingData,
      cpTextHas61: Boolean(compactCtrl.getHostElement()?.textContent?.includes('61%'))
    };

    fakeScreenX = 120;
    fakeScreenY = 80;
    window.dispatchEvent(new Event('focus'));
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

    const afterWake = {
      orbCalmAttr: orbEl.getAttribute('data-ag-thinking-calm'),
      orbInlineBlur: orbEl.style.backdropFilter,
      fspPending: fspCtrl.getState().pendingDataDirty,
      fspReqs: fspCtrl.getState().totals.reqCount,
      cpPending: compactCtrl.getState().hasPendingData,
      cpTextHas61: Boolean(compactCtrl.getHostElement()?.textContent?.includes('61%'))
    };

    document.documentElement.setAttribute('data-ag-lite-mode', 'true');
    document.body.setAttribute('data-ag-lite-mode', 'true');
    fspHost.setAttribute('data-ag-lite-mode', 'true');
    window.dispatchEvent(new CustomEvent('ag-lite-mode-change', { detail: { enabled: true } }));
    document.documentElement.removeAttribute('data-ag-thinking-active');
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

    const showcase = window.__AGCompactRightPane.createDualModeShowcaseController({ document });
    showcase.open({ lang: 'zh-CN', theme: 'dark', displayMode: 'compact' });
    const showcaseEl = document.getElementById(window.__AGCompactRightPane.DUAL_MODE_SHOWCASE_ID);
    const showcaseBackdrop = showcaseEl ? getComputedStyle(showcaseEl).backdropFilter : '';
    showcase.dispose();

    fspCtrl.updateData(makeFspPayload(6, 126000));
    const cm3 = makeCompactModels(126000, 39);
    compactCtrl.render(cm3.ctx, cm3.quota);

    const cpRow = compactCtrl.getHostElement()?.querySelector('[data-cp-row-key="messages"]');
    cpRow?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    const cpExpandedInLite = compactCtrl.getHostElement()?.querySelector('[data-cp-row-key="messages"]')?.getAttribute('aria-expanded');

    fspCtrl.applyAction('req:1', { openDrawer: true });
    const drawerOpenedInLite = fspCtrl.getState().drawerOpen;
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    const drawerClosedByEscInLite = !fspCtrl.getState().drawerOpen;

    const duringLite = {
      orbCalmAttr: orbEl.getAttribute('data-ag-thinking-calm'),
      orbInlineBlur: orbEl.style.backdropFilter,
      orbComputedBlur: getComputedStyle(orbEl).backdropFilter,
      showcaseBackdrop,
      fspRootLiteAttr: sr.getElementById('fsp-root')?.getAttribute('data-ag-lite-mode'),
      fspMotion: fspCtrl.getState().motionMode,
      fspReqs: fspCtrl.getState().totals.reqCount,
      cpRootLiteAttr: compactCtrl.getHostElement()?.getAttribute('data-ag-lite-mode'),
      cpTextHas39: Boolean(compactCtrl.getHostElement()?.textContent?.includes('39%')),
      cpExpandedInLite,
      drawerOpenedInLite,
      drawerClosedByEscInLite
    };

    document.documentElement.removeAttribute('data-ag-lite-mode');
    document.body.removeAttribute('data-ag-lite-mode');
    fspHost.removeAttribute('data-ag-lite-mode');
    window.dispatchEvent(new CustomEvent('ag-lite-mode-change', { detail: { enabled: false } }));
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

    const afterLiteOff = {
      orbInlineBlur: orbEl.style.backdropFilter,
      fspRootLiteAttr: sr.getElementById('fsp-root')?.getAttribute('data-ag-lite-mode'),
      cpRootLiteAttr: compactCtrl.getHostElement()?.getAttribute('data-ag-lite-mode')
    };

    orbCtrl.destroy();
    fspCtrl.dispose();
    compactCtrl.dispose();

    return {
      multiMonitorNotMisjudged,
      whileMinimized,
      afterWake,
      duringLite,
      afterLiteOff,
      cpFinalStats: compactCtrl.getListenerStats(),
      fspCleanupsLeft: fspCtrl.getState().boundCleanupCount
    };
  })()`);

  assert.equal(report.multiMonitorNotMisjudged.orbMinimized, false);
  assert.equal(report.multiMonitorNotMisjudged.fspReqs, 2);
  assert.equal(report.multiMonitorNotMisjudged.compactMounted, true);

  assert.equal(report.whileMinimized.orbCalmAttr, null);
  assert.equal(report.whileMinimized.orbInlineBlur, 'blur(12px)');
  assert.equal(report.whileMinimized.fspPending, true);
  assert.equal(report.whileMinimized.fspReqStillOld, 2);
  assert.equal(report.whileMinimized.fspMotion, 'stopped');
  assert.equal(report.whileMinimized.cpDeferred, true);
  assert.equal(report.whileMinimized.cpPending, true);
  assert.equal(report.whileMinimized.cpTextHas61, false);

  assert.equal(report.afterWake.orbCalmAttr, 'true');
  assert.equal(report.afterWake.orbInlineBlur, 'none');
  assert.equal(report.afterWake.fspPending, false);
  assert.equal(report.afterWake.fspReqs, 4);
  assert.equal(report.afterWake.cpPending, false);
  assert.equal(report.afterWake.cpTextHas61, true);

  assert.equal(report.duringLite.orbCalmAttr, null);
  assert.equal(report.duringLite.orbInlineBlur, 'none');
  assert.equal(report.duringLite.orbComputedBlur, 'none');
  assert.equal(report.duringLite.showcaseBackdrop, 'none');
  assert.equal(report.duringLite.fspRootLiteAttr, 'true');
  assert.equal(report.duringLite.fspMotion, 'stopped');
  assert.equal(report.duringLite.fspReqs, 6);
  assert.equal(report.duringLite.cpRootLiteAttr, 'true');
  assert.equal(report.duringLite.cpTextHas39, true);
  assert.equal(report.duringLite.cpExpandedInLite, 'true');
  assert.equal(report.duringLite.drawerOpenedInLite, true);
  assert.equal(report.duringLite.drawerClosedByEscInLite, true);

  assert.equal(report.afterLiteOff.orbInlineBlur, 'blur(12px)');
  assert.equal(report.afterLiteOff.fspRootLiteAttr, null);
  assert.equal(report.afterLiteOff.cpRootLiteAttr, null);

  assert.deepEqual(report.cpFinalStats, {
    observerCount: 0,
    listenerCount: 0,
    timerCount: 0,
    mounted: false
  });
  assert.equal(report.fspCleanupsLeft, 0);
});
