'use strict';

process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const http = require('node:http');
const { spawn, execFileSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const settingsUi = require(path.join(ROOT, 'src', 'renderer', 'context-settings-ui.js'));
const dynamicBgMod = require(path.join(ROOT, 'src', 'renderer', 'dynamic-bg.js'));
const composerGlowMod = require(path.join(ROOT, 'src', 'renderer', 'composer-glow.js'));
const typingFxMod = require(path.join(ROOT, 'src', 'renderer', 'typing-prediction-fx.js'));
const { CdpClient, findBrowserExecutable, waitForPageReady } = require(path.join(ROOT, 'tests', 'host-settings-browser-fixture.js'));

const MAIN_SRC = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'main.js'), 'utf8');
const STYLES_CSS = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'styles.css'), 'utf8');

function scanOrdinaryCommentsLexical(src, opts = {}) {
  const isCss = Boolean(opts.isCss);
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

  const isDirectiveText = (txt) => /@(?:ag-ide-exclude-(?:start|end)|INSERT_[A-Z0-9_]+)/.test(txt);

  const hits = [];
  let i = 0;
  let line = 1;
  const len = src.length;

  if (isCss) {
    while (i < len) {
      const c = src.charCodeAt(i);
      if (c === NEWLINE) { line += 1; i += 1; continue; }
      if (c === SQUOTE || c === DQUOTE) {
        const q = c;
        i += 1;
        while (i < len) {
          if (src.charCodeAt(i) === BACKSLASH) { i += 2; continue; }
          if (src.charCodeAt(i) === NEWLINE) line += 1;
          const cur = src.charCodeAt(i);
          i += 1;
          if (cur === q) break;
        }
        continue;
      }
      if (c === SLASH && i + 1 < len && src.charCodeAt(i + 1) === STAR) {
        const startLine = line;
        const end = src.indexOf(blockClose, i + 2);
        const raw = end >= 0 ? src.slice(i, end + 2) : src.slice(i);
        if (!isDirectiveText(raw)) hits.push({ line: startLine, kind: 'css_block', text: raw.slice(0, 80) });
        for (const ch of raw) if (ch === '\n') line += 1;
        i = end >= 0 ? end + 2 : len;
        continue;
      }
      i += 1;
    }
    return hits;
  }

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
    let curLine = startLine;
    let pos = 0;
    while (pos < chunk.length) {
      const hIdx = chunk.indexOf(htmlOpen, pos);
      if (hIdx === -1) break;
      const hEnd = chunk.indexOf(htmlClose, hIdx + 4);
      const raw = hEnd >= 0 ? chunk.slice(hIdx, hEnd + 3) : chunk.slice(hIdx, hIdx + 48);
      if (!isDirectiveText(raw)) {
        const nlCount = (chunk.slice(0, hIdx).match(/\n/g) || []).length;
        hits.push({ line: curLine + nlCount, kind: 'template_html', text: raw.slice(0, 80) });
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
        hits.push({ line: curLine + nlCount, kind: 'template_block', text: raw.slice(0, 80) });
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

function extractMainFunctionSource(source, funcName) {
  const sig = `function ${funcName}(`;
  const start = source.indexOf(sig);
  assert.notEqual(start, -1, `Expected ${sig} in main.js`);
  const paramOpen = source.indexOf('(', start);
  let paramDepth = 0;
  let paramClose = -1;
  for (let i = paramOpen; i < source.length; i += 1) {
    const ch = source[i];
    if (ch === '(') paramDepth += 1;
    else if (ch === ')') {
      paramDepth -= 1;
      if (paramDepth === 0) {
        paramClose = i;
        break;
      }
    }
  }
  const bodyStart = source.indexOf('{', paramClose);
  let depth = 0;
  let inStr = null;
  for (let i = bodyStart; i < source.length; i += 1) {
    const ch = source[i];
    if (inStr) {
      if (ch === '\\') { i += 1; continue; }
      if (ch === inStr) inStr = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      inStr = ch;
      continue;
    }
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(start, i + 1);
    }
  }
  throw new Error(`Unclosed function ${funcName}`);
}

function createMiniDomFromHtml(htmlString) {
  const docListeners = new Map();
  const winListeners = new Map();
  const attrsToDataset = (k) => k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());

  const decodeEntities = (str) => String(str || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");

  const doc = {
    nodeType: 9,
    documentElement: null,
    body: null,
    head: null,
    activeElement: null,
    defaultView: null,
    createElement(tag) { return makeEl(tag); },
    createElementNS(_ns, tag) { return makeEl(tag); },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { docListeners.get(type)?.delete(fn); },
    dispatchEvent(ev) {
      for (const fn of Array.from(docListeners.get(ev.type) || [])) fn(ev);
    }
  };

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
      const parts = grp.split(/\s+/).filter(Boolean);
      if (!parts.length || !matchSimple(node, parts[parts.length - 1])) return false;
      let cur = node.parentElement;
      let idx = parts.length - 2;
      while (idx >= 0 && cur) {
        if (matchSimple(cur, parts[idx])) idx -= 1;
        cur = cur.parentElement;
      }
      return idx < 0;
    });
  }

  function makeEl(tagName) {
    const attrs = new Map();
    const classes = new Set();
    const listeners = new Map();
    const children = [];
    let textVal = '';
    let hiddenFlag = false;
    let disabledFlag = false;
    let rawValue = '';
    const styleBag = new Map();
    const style = new Proxy({
      setProperty(k, v) { styleBag.set(String(k), String(v)); this[k] = String(v); },
      getPropertyValue(k) { return styleBag.get(String(k)) || this[k] || ''; },
      removeProperty(k) { styleBag.delete(String(k)); delete this[k]; }
    }, {
      set(t, p, v) { t[p] = v; if (typeof p === 'string') styleBag.set(p, String(v ?? '')); return true; }
    });

    const el = {
      nodeType: 1,
      tagName: String(tagName || 'DIV').toUpperCase(),
      ownerDocument: doc,
      parentElement: null,
      parentNode: null,
      isConnected: true,
      children,
      style,
      dataset: {},
      checked: false,
      type: '',
      get firstChild() { return children[0] || null; },
      get innerHTML() { return textVal; },
      set innerHTML(v) {
        for (const ch of children.slice()) ch.remove();
        textVal = String(v ?? '');
      },
      get value() { return rawValue; },
      set value(v) { rawValue = String(v ?? ''); },
      get id() { return attrs.get('id') || ''; },
      set id(v) { const s = String(v || ''); if (s) attrs.set('id', s); else attrs.delete('id'); },
      get title() { return attrs.get('title') || ''; },
      set title(v) { const s = String(v ?? ''); if (s) attrs.set('title', s); else attrs.delete('title'); },
      get hidden() { return hiddenFlag; },
      set hidden(v) { hiddenFlag = Boolean(v); if (hiddenFlag) attrs.set('hidden', ''); else attrs.delete('hidden'); },
      get disabled() { return disabledFlag; },
      set disabled(v) { disabledFlag = Boolean(v); if (disabledFlag) attrs.set('disabled', ''); else attrs.delete('disabled'); },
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
        return textVal + children.map((c) => c.textContent).join('');
      },
      set textContent(v) {
        for (const ch of children.slice()) ch.remove();
        textVal = String(v ?? '');
      },
      setAttribute(k, v) {
        const key = String(k);
        const val = String(v ?? '');
        if (key === 'class') { el.className = val; return; }
        if (key === 'hidden') { hiddenFlag = true; attrs.set('hidden', val); return; }
        if (key === 'disabled') { disabledFlag = true; attrs.set('disabled', val); return; }
        if (key === 'value') rawValue = val;
        attrs.set(key, val);
        if (key.startsWith('data-')) el.dataset[attrsToDataset(key)] = val;
      },
      getAttribute(k) {
        const key = String(k);
        if (key === 'class') return el.className || null;
        return attrs.has(key) ? attrs.get(key) : null;
      },
      hasAttribute(k) {
        if (k === 'hidden') return hiddenFlag || attrs.has('hidden');
        if (k === 'disabled') return disabledFlag || attrs.has('disabled');
        return attrs.has(String(k));
      },
      removeAttribute(k) {
        if (k === 'hidden') hiddenFlag = false;
        if (k === 'disabled') disabledFlag = false;
        attrs.delete(String(k));
      },
      appendChild(ch) {
        if (!ch) return ch;
        if (ch.parentElement) ch.remove();
        ch.parentElement = el;
        ch.parentNode = el;
        children.push(ch);
        return ch;
      },
      insertBefore(ch, refNode) {
        if (!ch) return ch;
        if (ch.parentElement) ch.remove();
        ch.parentElement = el;
        ch.parentNode = el;
        const idx = refNode ? children.indexOf(refNode) : -1;
        if (idx >= 0) children.splice(idx, 0, ch);
        else children.push(ch);
        return ch;
      },
      replaceChildren(...nodes) {
        for (const ch of children.slice()) ch.remove();
        textVal = '';
        for (const n of nodes) el.appendChild(n);
      },
      focus() { doc.activeElement = el; },
      blur() { if (doc.activeElement === el) doc.activeElement = null; },
      getRootNode() { return root; },
      removeChild(ch) {
        const idx = children.indexOf(ch);
        if (idx >= 0) {
          children.splice(idx, 1);
          ch.parentElement = null;
          ch.parentNode = null;
        }
        return ch;
      },
      remove() { if (el.parentElement) el.parentElement.removeChild(el); },
      contains(other) {
        let cur = other;
        while (cur) { if (cur === el) return true; cur = cur.parentElement; }
        return false;
      },
      matches(sel) { return matchSelector(el, sel); },
      closest(sel) {
        let cur = el;
        while (cur && cur.nodeType === 1) {
          if (matchSelector(cur, sel)) return cur;
          cur = cur.parentElement;
        }
        return null;
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = (n) => {
          for (const ch of n.children) {
            if (matchSelector(ch, sel)) out.push(ch);
            walk(ch);
          }
        };
        walk(el);
        return out;
      },
      querySelector(sel) { return el.querySelectorAll(sel)[0] || null; },
      getElementById(id) {
        let hit = null;
        const walk = (n) => {
          for (const ch of n.children) {
            if (ch.id === id) { hit = ch; return; }
            walk(ch);
            if (hit) return;
          }
        };
        walk(el);
        return hit;
      },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type).add(fn);
      },
      removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
      dispatchEvent(rawEv) {
        const ev = Object.assign({
          target: el,
          bubbles: true,
          defaultPrevented: false,
          _stopped: false,
          preventDefault() { this.defaultPrevented = true; },
          stopPropagation() { this._stopped = true; }
        }, rawEv);
        let cur = el;
        while (cur) {
          ev.currentTarget = cur;
          for (const fn of Array.from(cur._listeners?.get(ev.type) || [])) fn(ev);
          if (!ev.bubbles || ev._stopped) break;
          cur = cur.parentElement;
        }
        return !ev.defaultPrevented;
      },
      click() {
        if (el.disabled) return;
        el.dispatchEvent({ type: 'click', bubbles: true, detail: 0 });
      },
      _listeners: listeners
    };
    return el;
  }

  const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
  const htmlOpenSeq = String.fromCharCode(60, 33, 45, 45);
  const htmlCloseSeq = String.fromCharCode(45, 45, 62);
  let cleaned = String(htmlString || '');
  while (true) {
    const a = cleaned.indexOf(htmlOpenSeq);
    if (a < 0) break;
    const b = cleaned.indexOf(htmlCloseSeq, a + 4);
    if (b < 0) break;
    cleaned = cleaned.slice(0, a) + cleaned.slice(b + 3);
  }

  doc.documentElement = makeEl('html');
  doc.head = makeEl('head');
  doc.body = makeEl('body');
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);
  const root = makeEl('div');
  doc.body.appendChild(root);

  const stack = [root];
  const tokenRe = /<(\/?)([a-zA-Z][a-zA-Z0-9:-]*)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>|([^<]+)/g;
  let m;
  while ((m = tokenRe.exec(cleaned)) !== null) {
    if (m[5] !== undefined) {
      const txt = decodeEntities(m[5]).trim();
      if (txt) {
        const top = stack[stack.length - 1];
        if (top && !top.children.length) top.textContent = (top.textContent || '') + txt;
      }
      continue;
    }
    const isClose = m[1] === '/';
    const tag = m[2];
    const attrStr = m[3] || '';
    const selfClose = m[4] === '/' || VOID.has(tag.toLowerCase());
    if (isClose) {
      for (let k = stack.length - 1; k > 0; k -= 1) {
        if (stack[k].tagName.toLowerCase() === tag.toLowerCase()) { stack.length = k; break; }
      }
      continue;
    }
    const elem = makeEl(tag);
    const attrRe = /([a-zA-Z_:][a-zA-Z0-9_.:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
    let am;
    while ((am = attrRe.exec(attrStr)) !== null) {
      const aVal = am[2] !== undefined ? am[2] : (am[3] !== undefined ? am[3] : (am[4] !== undefined ? am[4] : ''));
      elem.setAttribute(am[1], decodeEntities(aVal));
    }
    stack[stack.length - 1].appendChild(elem);
    if (!selfClose) stack.push(elem);
  }

  const win = {
    document: doc,
    CustomEvent: function (type, init) { return { type, detail: init?.detail, bubbles: Boolean(init?.bubbles) }; },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { winListeners.get(type)?.delete(fn); },
    dispatchEvent(ev) {
      for (const fn of Array.from(winListeners.get(ev.type) || [])) fn(ev);
    },
    matchMedia() { return { matches: false, addEventListener() {}, removeEventListener() {} }; },
    getSelection() { return { toString: () => '' }; }
  };
  doc.defaultView = win;
  return { root, doc, win };
}

test('W46-01: lexical scan confirms 0 ordinary comments in new test, full canvas modules, and all modified diff lines', () => {
  const fullCleanFiles = [
    path.join(ROOT, 'src', 'renderer', 'dynamic-bg.js'),
    path.join(ROOT, 'src', 'renderer', 'composer-glow.js'),
    path.join(ROOT, 'src', 'renderer', 'typing-prediction-fx.js'),
    __filename
  ];
  for (const fp of fullCleanFiles) {
    const src = fs.readFileSync(fp, 'utf8');
    const hits = scanOrdinaryCommentsLexical(src, { isCss: fp.endsWith('.css') });
    assert.deepEqual(hits, [], `Expected 0 ordinary comments in ${path.relative(ROOT, fp)}`);
  }

  const diffTargets = [
    'src/renderer/context-settings-ui.js',
    'src/renderer/main.js',
    'src/renderer/styles.css',
    'src/renderer/dynamic-bg.js',
    'src/renderer/composer-glow.js',
    'src/renderer/typing-prediction-fx.js'
  ];
  for (const rel of diffTargets) {
    const diffOut = execFileSync('git', ['diff', '-U0', '--', rel], { cwd: ROOT, encoding: 'utf8' });
    const addedLines = diffOut
      .split('\n')
      .filter((ln) => ln.startsWith('+') && !ln.startsWith('+++'))
      .map((ln) => ln.slice(1));
    if (addedLines.length === 0) continue;
    const joined = addedLines.join('\n');
    const hits = scanOrdinaryCommentsLexical(joined, { isCss: rel.endsWith('.css') });
    assert.deepEqual(hits, [], `Expected 0 ordinary comments in added lines of ${rel}`);
  }
});

test('W46-02: settings UI renders litePerformanceMode row at top of appearance, matches zh/en search, and preserves original visual toggles non-destructively', () => {
  assert.equal(settingsUi.SETTING_SINCE_VERSIONS.litePerformanceMode, '1.1.81');
  assert.equal(settingsUi.SETTING_SINCE_VERSIONS['ag-ns-row-lite-performance-mode'], '1.1.81');

  globalThis.AGDynamicBg = dynamicBgMod;
  globalThis.AGTypingPredictionFx = typingFxMod;

  const html = settingsUi.buildNativeSettingsPageHtml();
  const { root } = createMiniDomFromHtml(html);

  const secAppearance = root.getElementById('ag-ns-sec-appearance');
  assert.ok(secAppearance, 'Appearance section must exist');
  const firstRow = secAppearance.querySelector('.ag-ns-card .ag-ns-row');
  assert.equal(firstRow?.id, 'ag-ns-row-lite-performance-mode', 'Lite mode row must be the first row in #ag-ns-sec-appearance');
  assert.equal(firstRow?.getAttribute('data-switch-row'), 'litePerformanceMode');

  const titleEl = root.getElementById('ag-ns-title-litePerformanceMode');
  const badgeEl = root.getElementById('ag-ns-badge-litePerformanceMode');
  const descEl = root.getElementById('ag-ns-desc-litePerformanceMode');
  const swEl = root.getElementById('ag-ns-sw-litePerformanceMode');
  const activeHintEl = root.getElementById('ag-ns-hint-litePerformanceMode');
  assert.ok(titleEl && badgeEl && descEl && swEl && activeHintEl);
  assert.equal(titleEl.getAttribute('data-i18n'), 'ns.liteMode.title');
  assert.equal(badgeEl.getAttribute('data-i18n'), 'ns.liteMode.badge');
  assert.equal(descEl.getAttribute('data-i18n'), 'ns.liteMode.desc');
  assert.equal(swEl.getAttribute('role'), 'switch');
  assert.equal(swEl.getAttribute('data-ag-ns-switch'), 'litePerformanceMode');

  const changeEvents = [];
  settingsUi.initContextSettingsUI(root, {
    onChange(key, value) {
      changeEvents.push({ key, value });
    }
  });

  const baseData = {
    lang: 'zh-CN',
    isLightTheme: false,
    settings: {
      panelLanguage: 'zh-CN',
      litePerformanceMode: false,
      composerGlowEnabled: true,
      dynamicBg: { dynamicBgEnabled: true, dynamicBgScope: 'canvas' },
      typingPredictionFx: { enabled: true, predictEnabled: true }
    },
    colors: {},
    status: {}
  };

  settingsUi.syncSettingsUiState(root, baseData);
  assert.equal(swEl.getAttribute('aria-checked'), 'false');
  assert.equal(activeHintEl.hidden, true);
  assert.equal(root.getElementById('ag-ns-lite-pause-composer-glow')?.hidden, true);
  assert.equal(root.getElementById('ag-dbg-lite-pause-banner')?.hidden, true);
  assert.equal(root.getElementById('ag-tfx-lite-pause-banner')?.hidden, true);

  swEl.click();
  assert.equal(changeEvents.length, 1);
  assert.equal(changeEvents[0].key, 'litePerformanceMode');
  assert.equal(changeEvents[0].value, true);

  const liteOnData = {
    ...baseData,
    settings: {
      ...baseData.settings,
      litePerformanceMode: true
    }
  };
  settingsUi.syncSettingsUiState(root, liteOnData);

  assert.equal(swEl.getAttribute('aria-checked'), 'true');
  assert.equal(activeHintEl.hidden, false);
  assert.equal(root.getElementById('ag-ns-lite-pause-composer-glow')?.hidden, false);
  assert.equal(root.getElementById('ag-dbg-lite-pause-banner')?.hidden, false);
  assert.equal(root.getElementById('ag-tfx-lite-pause-banner')?.hidden, false);
  assert.equal(root.getElementById('ag-ns-sw-composerGlowEnabled')?.getAttribute('aria-checked'), 'true');
  assert.equal(root.getElementById('ag-dbg-sw-dynamicBgEnabled')?.getAttribute('aria-checked'), 'true');
  assert.equal(root.getElementById('ag-tfx-sw-enabled')?.getAttribute('aria-checked'), 'true');

  const cgDom = createMiniDomFromHtml(settingsUi.buildComposerGlowPageHtml());
  settingsUi.renderComposerGlowPage(cgDom.root, {
    config: { enabled: true },
    litePerformanceMode: true,
    lang: 'en'
  });
  const cgBanner = cgDom.root.getElementById('ag-cg-lite-pause-banner');
  assert.equal(cgBanner?.hidden, false);
  assert.ok(cgBanner.textContent.includes('Lite Low-Memory Mode'));
  assert.equal(cgDom.root.getElementById('ag-cg-sw-enabled')?.getAttribute('aria-checked'), 'true');

  settingsUi.syncSettingsUiState(root, baseData);
  assert.equal(swEl.getAttribute('aria-checked'), 'false');
  assert.equal(activeHintEl.hidden, true);
  assert.equal(root.getElementById('ag-ns-lite-pause-composer-glow')?.hidden, true);
  assert.equal(root.getElementById('ag-dbg-lite-pause-banner')?.hidden, true);
  assert.equal(root.getElementById('ag-tfx-lite-pause-banner')?.hidden, true);
  assert.equal(root.getElementById('ag-ns-sw-composerGlowEnabled')?.getAttribute('aria-checked'), 'true');

  const mockW461Dict = {
    'ns.liteMode.title': 'Custom Localized Lite Title',
    'ns.liteMode.desc': 'Custom Localized Lite Desc',
    'ns.cat.performance.liteKeywords': 'customkw lowram'
  };
  const customEntries = settingsUi.buildPluginSettingsSearchIndex({
    lang: 'fr',
    t: (k) => mockW461Dict[k] || k
  });
  const customHit = settingsUi.matchPluginSettingsSearch(customEntries, 'customkw');
  assert.ok(customHit.some((e) => e.targetId === 'ag-ns-row-lite-performance-mode' && e.label === 'Custom Localized Lite Title'));

  const zhEntries = settingsUi.buildPluginSettingsSearchIndex({ lang: 'zh-CN', t: (k) => k });
  for (const q of ['省内存', '关闭动效', '内存', '卡顿', '动效', '精简', '轻量']) {
    const matched = settingsUi.matchPluginSettingsSearch(zhEntries, q);
    assert.ok(matched.some((e) => e.targetId === 'ag-ns-row-lite-performance-mode'), `Query "${q}" should match lite mode row`);
  }

  const enEntries = settingsUi.buildPluginSettingsSearchIndex({ lang: 'en', t: (k) => k });
  for (const q of ['low memory', 'disable animation', 'lite', 'memory', 'lag', 'blur']) {
    const matched = settingsUi.matchPluginSettingsSearch(enEntries, q);
    assert.ok(matched.some((e) => e.targetId === 'ag-ns-row-lite-performance-mode'), `Query "${q}" should match lite mode row`);
  }
});

test('W46-03: snapshot cache prunes immediately to <=12 on lite mode and view-switch frame coalescing deduplicates rapid switches', async () => {
  const getCapSrc = extractMainFunctionSource(MAIN_SRC, 'getEffectiveSessionSnapshotMaxEntries');
  const pruneSrc = extractMainFunctionSource(MAIN_SRC, 'pruneSessionSnapshotCacheToEffectiveLimit');
  const saveSrc = extractMainFunctionSource(MAIN_SRC, 'saveSessionSnapshotToCache');
  const cancelSrc = extractMainFunctionSource(MAIN_SRC, 'cancelViewSwitchDeferredHandles');
  const beginSrc = extractMainFunctionSource(MAIN_SRC, 'beginViewSwitchFrameProtection');
  const inWinSrc = extractMainFunctionSource(MAIN_SRC, 'isInViewSwitchProtectWindow');
  const flushSrc = extractMainFunctionSource(MAIN_SRC, 'flushDeferredViewSwitchTasks');
  const schedSrc = extractMainFunctionSource(MAIN_SRC, 'scheduleDeferredViewSwitchTask');
  const statsSrc = extractMainFunctionSource(MAIN_SRC, 'getViewSwitchSchedulerStats');

  let clockNow = 1000;
  let nextRafId = 1;
  let nextTimerId = 1;
  const rafQueue = new Map();
  const timerQueue = new Map();

  const sandbox = {
    SESSION_SNAPSHOT_MAX_ENTRIES: 64,
    MAX_SESSION_SNAPSHOT_CACHE_ENTRIES: 24,
    SESSION_SNAPSHOT_LITE_MAX_ENTRIES: 12,
    SNAPSHOT_STATE_KEYS: ['count', 'latest'],
    VIEW_SWITCH_PROTECT_WINDOW_MS: 120,
    VIEW_SWITCH_DEFER_DELAY_MS: 32,
    litePerformanceMode: false,
    sessionSnapshotCache: new Map(),
    bgPaneSyncInFlight: new Set(),
    bgPaneSyncLastAt: new Map(),
    bgPaneSyncSeq: new Map(),
    quotaState: { accountScopeKey: 'acct-w46' },
    state: {
      disposed: false,
      route: 'sess-01',
      count: 0,
      latest: null,
      sessionCalls: [],
      sessionCallsMap: new Map()
    },
    viewSwitchCoalescerState: {
      generation: 0,
      protectUntilMs: 0,
      activeReason: '',
      pendingTasks: new Map(),
      rafId: null,
      timerId: null,
      stats: {
        totalSwitches: 0,
        coalescedTaskDrops: 0,
        deferredFlushes: 0,
        executedTaskCount: 0,
        lastSwitchReason: '',
        lastFlushedGeneration: 0
      }
    },
    sanitizeSnapshotSpeedEval: (x) => x,
    nowPerfMs: () => clockNow,
    requestAnimationFrame: (cb) => {
      const id = nextRafId++;
      rafQueue.set(id, cb);
      return id;
    },
    cancelAnimationFrame: (id) => {
      rafQueue.delete(id);
    },
    setTimeout: (cb, ms) => {
      const id = nextTimerId++;
      timerQueue.set(id, { cb, due: clockNow + Math.max(0, Number(ms) || 0) });
      return id;
    },
    clearTimeout: (id) => {
      timerQueue.delete(id);
    },
    Date,
    Math,
    Number,
    String,
    Boolean,
    Array,
    Map,
    Set
  };
  sandbox.sessionRenderSnapshotCache = sandbox.sessionSnapshotCache;
  vm.createContext(sandbox);
  vm.runInContext(
    [getCapSrc, pruneSrc, saveSrc, cancelSrc, beginSrc, inWinSrc, flushSrc, schedSrc, statsSrc].join('\n'),
    sandbox
  );

  assert.equal(sandbox.getEffectiveSessionSnapshotMaxEntries(), 64);
  for (let i = 1; i <= 24; i += 1) {
    const sid = `sess-${String(i).padStart(2, '0')}`;
    sandbox.state.count = i;
    sandbox.state.latest = { actual: i * 1000 };
    sandbox.state.sessionCalls = [{ callId: `call-${i}`, generatorIndex: i - 1 }];
    sandbox.state.sessionCallsMap = new Map([[`call-${i}`, sandbox.state.sessionCalls[0]]]);
    sandbox.saveSessionSnapshotToCache(sid);
  }
  assert.equal(sandbox.sessionRenderSnapshotCache.size, 24);

  sandbox.litePerformanceMode = true;
  assert.equal(sandbox.getEffectiveSessionSnapshotMaxEntries(), 12);
  const pruneRes = sandbox.pruneSessionSnapshotCacheToEffectiveLimit('sess-03');
  assert.equal(pruneRes.cap, 12);
  assert.equal(pruneRes.size, 12);
  assert.equal(sandbox.sessionRenderSnapshotCache.size, 12);
  assert.equal(sandbox.sessionRenderSnapshotCache.has('sess-03'), true, 'Active protected session must be preserved during pruning');

  sandbox.state.count = 99;
  sandbox.state.latest = { actual: 99000 };
  sandbox.saveSessionSnapshotToCache('sess-25');
  assert.equal(sandbox.sessionRenderSnapshotCache.size, 12, 'Subsequent saves in lite mode must stay capped at 12');

  const executedLog = [];
  for (let s = 1; s <= 5; s += 1) {
    const sid = `rapid-sess-${s}`;
    sandbox.beginViewSwitchFrameProtection('route-switch');
    assert.equal(sandbox.isInViewSwitchProtectWindow(), true);
    sandbox.scheduleDeferredViewSwitchTask('turnFooter', () => executedLog.push(`turnFooter:${sid}`));
    sandbox.scheduleDeferredViewSwitchTask('turnFooter', () => executedLog.push(`turnFooter-dedup:${sid}`));
    sandbox.scheduleDeferredViewSwitchTask('routeSecondaryDom', () => executedLog.push(`secondary:${sid}`));
    sandbox.scheduleDeferredViewSwitchTask('bgSplitSync', () => executedLog.push(`bgSync:${sid}`));
    clockNow += 15;
  }

  assert.equal(executedLog.length, 0, 'Secondary tasks must not execute synchronously during the switch frame');
  const midStats = sandbox.getViewSwitchSchedulerStats();
  assert.equal(midStats.totalSwitches, 5);
  assert.ok(midStats.coalescedTaskDrops >= 16, `Expected dropped stale/duplicate tasks >= 16, got ${midStats.coalescedTaskDrops}`);

  for (const [id, fn] of Array.from(rafQueue.entries())) {
    rafQueue.delete(id);
    fn(clockNow);
  }
  clockNow += 140;
  for (const [id, item] of Array.from(timerQueue.entries())) {
    if (item.due <= clockNow) {
      timerQueue.delete(id);
      item.cb();
    }
  }

  assert.deepEqual(executedLog, [
    'turnFooter-dedup:rapid-sess-5',
    'secondary:rapid-sess-5',
    'bgSync:rapid-sess-5'
  ], 'Only the final session deduplicated tasks should execute once after protection window');
  const finalStats = sandbox.getViewSwitchSchedulerStats();
  assert.equal(finalStats.deferredFlushes, 1);
  assert.equal(finalStats.pendingTaskCount, 0);

  assert.ok(MAIN_SRC.includes('__agLiteGuardWrapped'), 'main.js must guard next-prompt-particles under lite mode');
});

test('W46-04: headless Chromium CDP E2E verifies default 0-canvas, lite mode GPU/canvas release, backdrop-filter none, ghost text & code-collapse preservation, and lossless restore', async (t) => {
  const browser = findBrowserExecutable();
  if (!browser.path) {
    t.skip('No local Chromium browser available');
    return;
  }

  const collapseSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'code-block-collapse.js'), 'utf8');
  const dynamicBgSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'dynamic-bg.js'), 'utf8');
  const composerGlowSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'composer-glow.js'), 'utf8');
  const typingFxSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'typing-prediction-fx.js'), 'utf8');
  const settingsUiSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'context-settings-ui.js'), 'utf8');

  const assets = {
    '/styles.css': { type: 'text/css; charset=utf-8', body: STYLES_CSS },
    '/dynamic-bg.js': { type: 'application/javascript; charset=utf-8', body: dynamicBgSrc },
    '/composer-glow.js': { type: 'application/javascript; charset=utf-8', body: composerGlowSrc },
    '/typing-prediction-fx.js': { type: 'application/javascript; charset=utf-8', body: typingFxSrc },
    '/context-settings-ui.js': { type: 'application/javascript; charset=utf-8', body: settingsUiSrc },
    '/code-block-collapse.js': { type: 'application/javascript; charset=utf-8', body: collapseSrc }
  };

  const pageHtml = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <title>W46 Issue 572 Lite Mode E2E</title>
  <link rel="stylesheet" href="/styles.css" />
  <style>
    html, body { margin: 0; padding: 0; width: 1200px; height: 800px; background: #141416; color: #ececef; font-family: sans-serif; }
    #chat-stage { position: relative; display: flex; flex-direction: column; width: 900px; height: 520px; padding: 16px; background: #16161a; box-sizing: border-box; }
    #chat-stream { flex: 1 1 auto; min-height: 0; overflow-y: auto; }
    .surface-composer { position: relative; flex: 0 0 auto; width: 620px; min-height: 68px; padding: 10px 12px; border-radius: 14px; background: #1f2026; border: 1px solid #333; margin-top: 12px; }
    #composer-editor { width: 100%; min-height: 40px; outline: none; color: #ececef; font-size: 14px; }
    #test-blur-orb { position: fixed; right: 24px; bottom: 24px; width: 48px; height: 48px; border-radius: 999px; background: rgba(24,24,28,0.42); backdrop-filter: blur(14px) saturate(1.26); -webkit-backdrop-filter: blur(14px) saturate(1.26); }
    #test-blur-panel { position: fixed; left: 24px; top: 24px; width: 220px; height: 80px; background: rgba(24,24,28,0.45); backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px); }
    #settings-shadow-host { width: 760px; margin-top: 12px; }
  </style>
</head>
<body>
  <main id="chat-stage" data-testid="conversation-view">
    <div id="chat-stream">
      <pre id="sample-code-pre"><code id="sample-code-block"></code></pre>
    </div>
    <div id="composer-shell" class="surface-composer" data-testid="composer">
      <div id="composer-editor" contenteditable="true" data-lexical-editor="true"></div>
    </div>
  </main>
  <div id="test-blur-orb" class="ctx-radial-orb"></div>
  <div id="test-blur-panel" class="panel ag-bar"></div>
  <div id="settings-shadow-host"></div>
  <script src="/dynamic-bg.js"></script>
  <script src="/composer-glow.js"></script>
  <script src="/typing-prediction-fx.js"></script>
  <script src="/context-settings-ui.js"></script>
  <script src="/code-block-collapse.js"></script>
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
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-w46-572-e2e-'));

  let chromeProc = null;
  let cdp = null;
  t.after(async () => {
    try { if (cdp) await cdp.send('Browser.close').catch(() => { }); } catch { }
    try { cdp?.close?.(); } catch { }
    try { chromeProc?.kill?.(); } catch { }
    await new Promise((r) => setTimeout(r, 120));
    await new Promise((resolve) => server.close(resolve));
    try { fs.rmSync(userDataDir, { recursive: true, force: true, maxRetries: 6, retryDelay: 80 }); } catch { }
  });

  chromeProc = spawn(browser.path, [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--remote-debugging-port=0',
    `--user-data-dir=${userDataDir}`,
    `http://127.0.0.1:${port}/`
  ], { stdio: ['ignore', 'ignore', 'pipe'] });

  const wsUrl = await new Promise((resolve, reject) => {
    let stderrBuf = '';
    const timer = setTimeout(() => reject(new Error(`Timed out waiting for DevTools wsUrl. stderr=${stderrBuf.slice(0, 400)}`)), 12000);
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
  assert.ok(pageTarget && pageTarget.webSocketDebuggerUrl, 'Expected page DevTools target');

  cdp = new CdpClient(pageTarget.webSocketDebuggerUrl);
  await cdp.connect();
  await cdp.send('Runtime.enable');
  await cdp.send('Page.enable');
  await waitForPageReady(
    cdp,
    'document.readyState === "complete" && Boolean(window.AGDynamicBg && window.AGComposerGlow && window.AGTypingPredictionFx && window.AGContextSettingsUI && window.AGCodeBlockCollapse)',
    10000
  );

  const report = await cdp.evaluate(`(async () => {
    const codeEl = document.getElementById('sample-code-block');
    codeEl.textContent = Array.from({ length: 28 }, (_, i) => 'const line_' + i + ' = ' + i + ';').join('\\n');

    const shadowHost = document.getElementById('settings-shadow-host');
    const sr = shadowHost.attachShadow({ mode: 'open' });
    const st = document.createElement('style');
    st.textContent = window.AGContextSettingsUI.buildNativeSettingsPageCss();
    sr.appendChild(st);
    const wrap = document.createElement('div');
    wrap.innerHTML = window.AGContextSettingsUI.buildNativeSettingsPageHtml();
    sr.appendChild(wrap);
    window.AGContextSettingsUI.initContextSettingsUI(sr, { onChange() {} });
    window.AGContextSettingsUI.renderContextSettingsUI(sr, {
      lang: 'zh-CN',
      isLightTheme: false,
      settings: {
        panelLanguage: 'zh-CN',
        litePerformanceMode: false,
        composerGlowEnabled: true,
        dynamicBg: { dynamicBgEnabled: false },
        typingPredictionFx: { enabled: true, predictEnabled: true }
      },
      colors: {},
      status: {}
    });

    const collapseCtrl = window.AGCodeBlockCollapse.createCodeBlockCollapseController({
      document,
      window,
      lang: 'zh-CN',
      prefs: { enabled: true, thresholdLines: 12, previewLines: 6 },
      copyText: async () => true
    });
    collapseCtrl.start();

    const dbgCtrl = window.AGDynamicBg.createDynamicBgController({
      document,
      window,
      initialConfig: { dynamicBgEnabled: false },
      getIsLightTheme: () => false,
      getMainStageEl: () => document.getElementById('chat-stage')
    });
    dbgCtrl.start();
    const defaultDbgCanvasCount = document.querySelectorAll('#ag-dynamic-bg-canvas').length;

    const cgCtrl = window.AGComposerGlow.createComposerGlowController({
      document,
      window,
      initialConfig: { enabled: true, trigger: 'always' },
      getIsLightTheme: () => false
    });
    cgCtrl.start();

    const tfxCtrl = window.AGTypingPredictionFx.createTypingPredictionFxController({
      document,
      window,
      initialConfig: { enabled: true, predictEnabled: true, triggerMode: 'always-focus' },
      getIsLightTheme: () => false
    });
    tfxCtrl.start();
    const editorEl = document.getElementById('composer-editor');
    editorEl.focus();
    tfxCtrl.setInlinePrediction(editorEl, { text: 'hello ghost completion', mode: 'inline', source: 'test' });

    const normalBackdropBeforeLite = {
      orbBackdrop: getComputedStyle(document.getElementById('test-blur-orb')).backdropFilter,
      panelBackdrop: getComputedStyle(document.getElementById('test-blur-panel')).backdropFilter,
      tabsBackdrop: getComputedStyle(sr.getElementById('ag-ns-flat-tabs')).backdropFilter
    };

    dbgCtrl.setConfig({ dynamicBgEnabled: true, dynamicBgScope: 'canvas' });
    dbgCtrl.setStateForTest('thinking', { snapWeights: true });

    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

    const beforeLite = {
      defaultDbgCanvasCount,
      dbgCanvasCount: document.querySelectorAll('#ag-dynamic-bg-canvas').length,
      cgCanvasCount: document.querySelectorAll('.ag-composer-glow-canvas').length,
      tfxCanvasCount: document.querySelectorAll('.ag-typing-fx-canvas').length,
      orbBackdrop: normalBackdropBeforeLite.orbBackdrop,
      panelBackdrop: normalBackdropBeforeLite.panelBackdrop,
      tabsBackdrop: normalBackdropBeforeLite.tabsBackdrop,
      ghostText: document.querySelector('[data-ag-typing-fx="ghost-text"]')?.textContent || ''
    };

    document.documentElement.setAttribute('data-ag-lite-mode', 'true');
    document.body.setAttribute('data-ag-lite-mode', 'true');
    shadowHost.setAttribute('data-ag-lite-mode', 'true');
    window.AGContextSettingsUI.renderContextSettingsUI(sr, {
      lang: 'zh-CN',
      isLightTheme: false,
      settings: {
        panelLanguage: 'zh-CN',
        litePerformanceMode: true,
        composerGlowEnabled: true,
        dynamicBg: { dynamicBgEnabled: true },
        typingPredictionFx: { enabled: true, predictEnabled: true }
      },
      colors: {},
      status: {}
    });
    dbgCtrl.setLiteModeSuspended(true);
    cgCtrl.setLiteModeSuspended(true);
    tfxCtrl.setLiteModeSuspended(true);
    window.dispatchEvent(new CustomEvent('ag-lite-mode-change', { detail: { enabled: true } }));

    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

    const bar = document.querySelector('[data-ag-code-collapse-bar="true"]');
    const toggleBtn = bar?.querySelector('button[data-ag-cc-action="toggle"]');
    const copyBtn = bar?.querySelector('button[data-ag-cc-action="copy"]');
    toggleBtn?.click();
    copyBtn?.click();
    await new Promise((r) => setTimeout(r, 40));

    const orbCs = getComputedStyle(document.getElementById('test-blur-orb'));
    const panelCs = getComputedStyle(document.getElementById('test-blur-panel'));
    const tabsCs = getComputedStyle(sr.getElementById('ag-ns-flat-tabs'));
    const chevronSvg = bar?.querySelector('.ag-cc-chevron-svg');
    const chevronCs = chevronSvg ? getComputedStyle(chevronSvg) : null;
    const copyCs = copyBtn ? getComputedStyle(copyBtn) : null;

    const duringLite = {
      htmlAttr: document.documentElement.getAttribute('data-ag-lite-mode'),
      dbgCanvasCount: document.querySelectorAll('#ag-dynamic-bg-canvas').length,
      cgCanvasCount: document.querySelectorAll('.ag-composer-glow-canvas').length,
      tfxCanvasCount: document.querySelectorAll('.ag-typing-fx-canvas').length,
      dbgMetrics: dbgCtrl.getMetrics(),
      cgMetrics: cgCtrl.getMetrics(),
      tfxMetrics: tfxCtrl.getMetrics(),
      orbBackdrop: orbCs.backdropFilter,
      panelBackdrop: panelCs.backdropFilter,
      tabsBackdrop: tabsCs.backdropFilter,
      panelBg: panelCs.backgroundColor,
      ghostText: document.querySelector('[data-ag-typing-fx="ghost-text"]')?.textContent || '',
      chevronRotVar: toggleBtn?.style?.getPropertyValue('--ag-cc-chevron-rot') || '',
      chevronTransform: chevronCs ? chevronCs.transform : 'none',
      copyCopiedAttr: copyBtn?.getAttribute('data-ag-cc-copied') || '',
      copyBg: copyCs ? copyCs.backgroundColor : '',
      copyColor: copyCs ? copyCs.color : ''
    };

    document.documentElement.removeAttribute('data-ag-lite-mode');
    document.body.removeAttribute('data-ag-lite-mode');
    shadowHost.removeAttribute('data-ag-lite-mode');
    dbgCtrl.setLiteModeSuspended(false);
    cgCtrl.setLiteModeSuspended(false);
    tfxCtrl.setLiteModeSuspended(false);
    window.dispatchEvent(new CustomEvent('ag-lite-mode-change', { detail: { enabled: false } }));
    dbgCtrl.setStateForTest('thinking', { snapWeights: true });

    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

    const afterRestore = {
      htmlAttr: document.documentElement.getAttribute('data-ag-lite-mode'),
      dbgCanvasCount: document.querySelectorAll('#ag-dynamic-bg-canvas').length,
      cgCanvasCount: document.querySelectorAll('.ag-composer-glow-canvas').length,
      tfxCanvasCount: document.querySelectorAll('.ag-typing-fx-canvas').length,
      dbgSuspended: dbgCtrl.getMetrics().liteModeSuspended,
      cgSuspended: cgCtrl.getMetrics().liteModeSuspended,
      tfxSuspended: tfxCtrl.getMetrics().liteModeSuspended
    };

    dbgCtrl.dispose();
    cgCtrl.dispose();
    tfxCtrl.dispose();
    collapseCtrl.dispose();

    return { beforeLite, duringLite, afterRestore };
  })()`);

  assert.equal(report.beforeLite.defaultDbgCanvasCount, 0, 'Default disabled dynamicBg must mount 0 #ag-dynamic-bg-canvas nodes');
  assert.equal(report.beforeLite.dbgCanvasCount, 1);
  assert.equal(report.beforeLite.cgCanvasCount, 1);
  assert.equal(report.beforeLite.tfxCanvasCount, 1);
  assert.notEqual(report.beforeLite.orbBackdrop, 'none');
  assert.notEqual(report.beforeLite.panelBackdrop, 'none');
  assert.notEqual(report.beforeLite.tabsBackdrop, 'none');
  assert.equal(report.beforeLite.ghostText, 'hello ghost completion');

  assert.equal(report.duringLite.htmlAttr, 'true');
  assert.equal(report.duringLite.dbgCanvasCount, 0, 'dynamicBg canvas must be unmounted in lite mode');
  assert.equal(report.duringLite.cgCanvasCount, 0, 'composerGlow canvas must be unmounted in lite mode');
  assert.equal(report.duringLite.tfxCanvasCount, 0, 'typingPredictionFx canvas must be unmounted in lite mode');
  assert.equal(report.duringLite.dbgMetrics.liteModeSuspended, true);
  assert.equal(report.duringLite.dbgMetrics.rafActive, false);
  assert.equal(report.duringLite.cgMetrics.liteModeSuspended, true);
  assert.equal(report.duringLite.cgMetrics.rafRunning, false);
  assert.equal(report.duringLite.tfxMetrics.liteModeSuspended, true);
  assert.equal(report.duringLite.tfxMetrics.activeRafCount, 0);
  assert.equal(report.duringLite.orbBackdrop, 'none');
  assert.equal(report.duringLite.panelBackdrop, 'none');
  assert.equal(report.duringLite.tabsBackdrop, 'none');
  assert.ok(!/rgba\(\s*\d+,\s*\d+,\s*\d+,\s*0(?:\.[0-6])?\s*\)/.test(report.duringLite.panelBg), `Expected opaque fallback panel background, got ${report.duringLite.panelBg}`);
  assert.equal(report.duringLite.ghostText, 'hello ghost completion', 'Pure text ghost completion must remain intact in lite mode');
  assert.notEqual(report.duringLite.chevronTransform, 'none', 'Code collapse chevron 180deg rotation must stay preserved in lite mode');
  assert.equal(report.duringLite.copyCopiedAttr, 'true');
  assert.equal(report.duringLite.copyBg, 'rgb(46, 52, 43)', 'Copied green pill background #2E342B must be preserved in lite mode');
  assert.equal(report.duringLite.copyColor, 'rgb(127, 183, 102)', 'Copied green pill foreground #7FB766 must be preserved in lite mode');

  assert.equal(report.afterRestore.htmlAttr, null);
  assert.equal(report.afterRestore.dbgSuspended, false);
  assert.equal(report.afterRestore.cgSuspended, false);
  assert.equal(report.afterRestore.tfxSuspended, false);
  assert.equal(report.afterRestore.dbgCanvasCount, 1, 'dynamicBg must restore automatically when lite mode is turned off');
  assert.equal(report.afterRestore.cgCanvasCount, 1, 'composerGlow must restore automatically when lite mode is turned off');
  assert.equal(report.afterRestore.tfxCanvasCount, 1, 'typingPredictionFx must restore automatically when lite mode is turned off');
});
