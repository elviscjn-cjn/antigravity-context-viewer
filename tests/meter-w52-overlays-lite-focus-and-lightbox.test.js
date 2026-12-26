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
const cmdkMod = require(path.join(ROOT, 'src', 'renderer', 'command-palette-and-nav.js'));
const storageUi = require(path.join(ROOT, 'src', 'renderer', 'session-storage-ui.js'));

const W52_TOUCHED_FILES = [
  'src/renderer/command-palette-and-nav.js',
  'src/renderer/session-storage-ui.js',
  'src/renderer/media-lightbox.js',
  'tests/rsi-w8-pro6-particles-storage-modal.test.js',
  'tests/rsi-w4-pro5-drafts-export-and-lightbox.test.js',
  'tests/meter-w52-overlays-lite-focus-and-lightbox.test.js'
];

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
      const nlCount = (chunk.slice(0, hIdx).match(/\n/g) || []).length;
      hits.push({ line: startLine + nlCount, kind: 'template_html', text: raw.slice(0, 80) });
      pos = hEnd >= 0 ? hEnd + 3 : chunk.length;
    }
    pos = 0;
    while (pos < chunk.length) {
      const cIdx = chunk.indexOf(blockOpen, pos);
      if (cIdx === -1) break;
      const cEnd = chunk.indexOf(blockClose, cIdx + 2);
      const raw = cEnd >= 0 ? chunk.slice(cIdx, cEnd + 2) : chunk.slice(cIdx, cIdx + 48);
      const nlCount = (chunk.slice(0, cIdx).match(/\n/g) || []).length;
      hits.push({ line: startLine + nlCount, kind: 'template_css', text: raw.slice(0, 80) });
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
    if (c === NEWLINE) {
      line += 1;
      i += 1;
      continue;
    }
    if (c === 32 || c === 9 || c === 13) {
      i += 1;
      continue;
    }
    if (c === SQUOTE || c === DQUOTE) {
      const quote = c;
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
        if (sc === quote) break;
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
        hits.push({ line, kind: 'line', text: raw.slice(0, 80) });
        i = nl >= 0 ? nl : len;
        continue;
      }
      if (next === STAR) {
        const startLine = line;
        const end = src.indexOf(blockClose, i + 2);
        const raw = end >= 0 ? src.slice(i, end + 2) : src.slice(i);
        hits.push({ line: startLine, kind: 'block', text: raw.slice(0, 80) });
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

function createTrackedDomEnv() {
  const docListeners = new Map();
  const winListeners = new Map();
  const observerRecords = [];
  let activeElement = null;

  function matchesSimpleSelector(el, selector) {
    if (!el || el.nodeType !== 1) return false;
    const parts = String(selector || '').split(',').map((s) => s.trim()).filter(Boolean);
    for (const raw of parts) {
      const token = raw.split(/\s+/).pop();
      if (!token) continue;
      if (token.startsWith('#')) {
        if (el.id === token.slice(1)) return true;
      } else if (token.startsWith('.')) {
        const clsList = String(el.className || '').split(/\s+/).filter(Boolean);
        if (clsList.includes(token.slice(1))) return true;
      } else if (token.startsWith('[')) {
        const m = token.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
        if (m) {
          const val = el.getAttribute(m[1]);
          if (m[2] !== undefined ? val === m[2] : val !== null) return true;
        }
      } else {
        const attrMatch = token.match(/^([a-z0-9_-]+)?\[([^=\]]+)(?:="([^"]*)")?\]$/i);
        if (attrMatch) {
          const tagOk = !attrMatch[1] || el.tagName.toLowerCase() === attrMatch[1].toLowerCase();
          const val = el.getAttribute(attrMatch[2]);
          const attrOk = attrMatch[3] !== undefined ? val === attrMatch[3] : val !== null;
          if (tagOk && attrOk) return true;
        } else if (el.tagName.toLowerCase() === token.toLowerCase()) {
          return true;
        }
      }
    }
    return false;
  }

  class MockMutationObserver {
    constructor(cb) {
      this._cb = cb;
      this._targets = [];
      this.disconnected = false;
      observerRecords.push(this);
    }
    observe(target, opts) {
      this._targets.push({ target, opts: opts || {} });
    }
    disconnect() {
      this.disconnected = true;
      this._targets = [];
    }
    trigger(records) {
      if (!this.disconnected) this._cb(records, this);
    }
  }

  class MockElement {
    constructor(tagName) {
      this.nodeType = 1;
      this.tagName = String(tagName || 'div').toUpperCase();
      this.id = '';
      this.className = '';
      this.attributes = new Map();
      this.children = [];
      this.parentElement = null;
      this.hidden = false;
      this.disabled = false;
      this.value = '';
      this.selectionStart = 0;
      this.selectionEnd = 0;
      this.checked = false;
      this.type = '';
      this.placeholder = '';
      this._textContent = '';
      this._innerHTML = '';
      this.listeners = new Map();
      this.dataset = new Proxy({}, {
        get: (_, k) => {
          const attr = 'data-' + String(k).replace(/[A-Z]/g, (m) => '-' + m.toLowerCase());
          const v = this.attributes.get(attr);
          return v === undefined ? undefined : v;
        },
        set: (_, k, v) => {
          const attr = 'data-' + String(k).replace(/[A-Z]/g, (m) => '-' + m.toLowerCase());
          this.setAttribute(attr, String(v ?? ''));
          return true;
        },
        deleteProperty: (_, k) => {
          const attr = 'data-' + String(k).replace(/[A-Z]/g, (m) => '-' + m.toLowerCase());
          this.removeAttribute(attr);
          return true;
        }
      });
      const styleBacking = {};
      this.style = new Proxy(styleBacking, {
        get(target, prop) {
          if (prop === 'setProperty') return (k, v) => { target[k] = String(v); };
          if (prop === 'removeProperty') return (k) => { delete target[k]; };
          if (prop === 'getPropertyValue') return (k) => String(target[k] ?? '');
          return target[prop] ?? '';
        },
        set(target, prop, val) {
          if (val === '' || val == null) delete target[prop];
          else target[prop] = val;
          return true;
        }
      });
      this.classList = {
        add: (...names) => {
          const set = new Set(String(this.className || '').split(/\s+/).filter(Boolean));
          names.forEach((n) => set.add(n));
          this.className = Array.from(set).join(' ');
        },
        remove: (...names) => {
          const set = new Set(String(this.className || '').split(/\s+/).filter(Boolean));
          names.forEach((n) => set.delete(n));
          this.className = Array.from(set).join(' ');
        },
        contains: (name) => String(this.className || '').split(/\s+/).includes(name)
      };
    }

    get parentNode() { return this.parentElement; }
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === doc.documentElement) return true;
        cur = cur.parentElement;
      }
      return false;
    }
    get firstChild() { return this.children[0] || null; }
    get nextSibling() {
      if (!this.parentElement) return null;
      const idx = this.parentElement.children.indexOf(this);
      return idx >= 0 ? (this.parentElement.children[idx + 1] || null) : null;
    }
    get nextElementSibling() { return this.nextSibling; }
    get textContent() {
      if (this.children.length === 0) return this._textContent;
      return this.children.map((c) => c.textContent).join('');
    }
    set textContent(val) {
      this._textContent = String(val ?? '');
      this.children = [];
    }
    get innerHTML() { return this._innerHTML; }
    set innerHTML(val) {
      this._innerHTML = String(val ?? '');
      this.children = [];
      if (this._innerHTML.includes('<span>')) {
        const sp = doc.createElement('span');
        this.appendChild(sp);
      }
      if (this._innerHTML.includes('ag-topbar-storage-text')) {
        const sp = doc.createElement('span');
        sp.className = 'ag-topbar-storage-text';
        this.appendChild(sp);
      }
    }

    setAttribute(k, v) {
      const key = String(k);
      const val = String(v);
      if (key === 'id') this.id = val;
      if (key === 'class') this.className = val;
      this.attributes.set(key, val);
      for (const obs of observerRecords) {
        if (obs.disconnected) continue;
        for (const item of obs._targets) {
          if (item.target === this && item.opts.attributes) {
            if (!item.opts.attributeFilter || item.opts.attributeFilter.includes(key)) {
              obs.trigger([{ type: 'attributes', target: this, attributeName: key }]);
            }
          }
        }
      }
    }

    getAttribute(k) {
      const key = String(k);
      if (key === 'id') return this.id || null;
      if (key === 'class') return this.className || null;
      return this.attributes.has(key) ? this.attributes.get(key) : null;
    }

    removeAttribute(k) {
      const key = String(k);
      if (key === 'id') this.id = '';
      if (key === 'class') this.className = '';
      this.attributes.delete(key);
      for (const obs of observerRecords) {
        if (obs.disconnected) continue;
        for (const item of obs._targets) {
          if (item.target === this && item.opts.attributes) {
            if (!item.opts.attributeFilter || item.opts.attributeFilter.includes(key)) {
              obs.trigger([{ type: 'attributes', target: this, attributeName: key }]);
            }
          }
        }
      }
    }

    appendChild(child) {
      if (!child) return child;
      if (child.parentElement) child.remove();
      child.parentElement = this;
      this.children.push(child);
      return child;
    }

    append(...nodes) {
      for (const n of nodes) {
        if (n && typeof n === 'object') this.appendChild(n);
      }
    }

    insertBefore(child, refNode) {
      if (!child) return child;
      if (child.parentElement) child.remove();
      child.parentElement = this;
      const idx = refNode ? this.children.indexOf(refNode) : -1;
      if (idx >= 0) this.children.splice(idx, 0, child);
      else this.children.push(child);
      return child;
    }

    removeChild(child) {
      const idx = this.children.indexOf(child);
      if (idx >= 0) {
        this.children.splice(idx, 1);
        child.parentElement = null;
      }
      return child;
    }

    remove() {
      if (this.parentElement) this.parentElement.removeChild(this);
    }

    contains(node) {
      let cur = node;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentElement;
      }
      return false;
    }

    closest(selector) {
      let cur = this;
      while (cur) {
        if (matchesSimpleSelector(cur, selector)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }

    matches(selector) {
      return matchesSimpleSelector(this, selector);
    }

    querySelectorAll(selector) {
      const out = [];
      const walk = (node) => {
        for (const ch of node.children) {
          if (matchesSimpleSelector(ch, selector)) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    }

    querySelector(selector) {
      return this.querySelectorAll(selector)[0] || null;
    }

    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    }

    removeEventListener(type, fn) {
      this.listeners.get(type)?.delete(fn);
    }

    dispatchEvent(ev) {
      const evt = {
        defaultPrevented: false,
        propagationStopped: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this.propagationStopped = true; },
        stopImmediatePropagation() { this.propagationStopped = true; },
        ...ev,
        target: (ev && ev.target) || this
      };
      for (const fn of Array.from(this.listeners.get(evt.type) || [])) fn(evt);
      return evt;
    }

    click() {
      if (this.disabled) return;
      this.dispatchEvent({ type: 'click', target: this });
    }

    focus() {
      activeElement = this;
    }

    setSelectionRange(start, end) {
      this.selectionStart = start;
      this.selectionEnd = end;
    }

    getBoundingClientRect() {
      return { left: 100, top: 40, right: 320, bottom: 72, width: 220, height: 32 };
    }
  }

  const doc = {
    hidden: false,
    visibilityState: 'visible',
    documentElement: null,
    head: null,
    body: null,
    get activeElement() { return activeElement || doc.body; },
    set activeElement(el) { activeElement = el; },
    createElement(tag) { return new MockElement(tag); },
    createTextNode(text) {
      const node = new MockElement('#text');
      node.nodeType = 3;
      node._textContent = String(text ?? '');
      return node;
    },
    getElementById(id) { return doc.documentElement.querySelector(`#${id}`); },
    querySelector(sel) { return doc.documentElement.querySelector(sel); },
    querySelectorAll(sel) { return doc.documentElement.querySelectorAll(sel); },
    addEventListener(type, fn, opts) {
      const key = `${type}:${Boolean(opts)}`;
      if (!docListeners.has(key)) docListeners.set(key, new Set());
      docListeners.get(key).add(fn);
    },
    removeEventListener(type, fn, opts) {
      const key = `${type}:${Boolean(opts)}`;
      docListeners.get(key)?.delete(fn);
    },
    dispatchEvent(ev) {
      const evt = {
        defaultPrevented: false,
        propagationStopped: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this.propagationStopped = true; },
        stopImmediatePropagation() { this.propagationStopped = true; },
        ...ev
      };
      for (const phase of [true, false]) {
        const key = `${evt.type}:${phase}`;
        for (const fn of Array.from(docListeners.get(key) || [])) {
          fn(evt);
          if (evt.propagationStopped) return evt;
        }
      }
      return evt;
    }
  };

  doc.documentElement = new MockElement('html');
  doc.head = new MockElement('head');
  doc.body = new MockElement('body');
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);
  doc.documentElement.clientWidth = 1280;
  doc.documentElement.clientHeight = 800;

  const win = {
    innerWidth: 1280,
    innerHeight: 800,
    document: doc,
    location: { pathname: '/', search: '', href: 'http://127.0.0.1/' },
    MutationObserver: MockMutationObserver,
    navigator: { clipboard: { writeText: async () => {} } },
    addEventListener(type, fn, opts) {
      const key = `${type}:${Boolean(opts)}`;
      if (!winListeners.has(key)) winListeners.set(key, new Set());
      winListeners.get(key).add(fn);
    },
    removeEventListener(type, fn, opts) {
      const key = `${type}:${Boolean(opts)}`;
      winListeners.get(key)?.delete(fn);
    },
    dispatchEvent(ev) {
      const evt = ev || {};
      for (const phase of [true, false]) {
        const key = `${evt.type}:${phase}`;
        for (const fn of Array.from(winListeners.get(key) || [])) fn(evt);
      }
    },
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval
  };
  doc.defaultView = win;

  const countListeners = (map, typeFilter = null) => {
    let total = 0;
    for (const [k, set] of map.entries()) {
      if (typeFilter && !k.startsWith(typeFilter + ':')) continue;
      total += set.size;
    }
    return total;
  };

  return {
    doc,
    win,
    MockMutationObserver,
    getDocListenerCount: (typeFilter = null) => countListeners(docListeners, typeFilter),
    getWinListenerCount: (typeFilter = null) => countListeners(winListeners, typeFilter),
    getActiveObserverCount: () => observerRecords.filter((o) => !o.disconnected).length
  };
}

function findBrowserExecutable() {
  const candidates = [
    process.env.AG_CM_TEST_BROWSER,
    process.env.AG_TEST_BROWSER_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser'
  ].filter(Boolean);
  return candidates.find((p) => {
    try { return fs.existsSync(p); } catch { return false; }
  }) || null;
}

async function runBrowserAssertion(htmlContent, extraRoutes = {}) {
  const chromeBin = findBrowserExecutable();
  if (!chromeBin) return { skipped: true, reason: 'no_browser_binary' };

  let settled = false;
  let resolveReport;
  let rejectReport;
  const reportPromise = new Promise((res, rej) => {
    resolveReport = res;
    rejectReport = rej;
  });

  const server = http.createServer((req, res) => {
    const reqUrl = String(req.url || '/').split('?')[0];
    if (req.method === 'POST' && reqUrl === '/__report__') {
      let body = '';
      req.on('data', (chunk) => { body += chunk; });
      req.on('end', () => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end('{"ok":true}');
        if (!settled) {
          settled = true;
          try {
            const parsed = JSON.parse(body || '{}');
            if (parsed.error) rejectReport(new Error(parsed.error));
            else resolveReport(parsed.result);
          } catch (err) {
            rejectReport(err);
          }
        }
      });
      return;
    }
    if (Object.prototype.hasOwnProperty.call(extraRoutes, reqUrl)) {
      const route = extraRoutes[reqUrl];
      res.writeHead(200, { 'Content-Type': route.contentType || 'application/javascript; charset=utf-8' });
      res.end(route.body);
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(htmlContent);
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-w52-e2e-'));
  let child = null;

  try {
    child = spawn(chromeBin, [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      '--disable-dev-shm-usage',
      '--no-first-run',
      '--no-default-browser-check',
      `--user-data-dir=${userDataDir}`,
      '--window-size=1280,860',
      `http://127.0.0.1:${port}/`
    ], { stdio: 'ignore' });

    const timeout = new Promise((_, rej) => {
      const t = setTimeout(() => rej(new Error('Headless Chromium E2E timed out')), 15000);
      t.unref?.();
    });

    const result = await Promise.race([reportPromise, timeout]);
    return { skipped: false, result };
  } finally {
    if (child && !child.killed) {
      try { child.kill('SIGKILL'); } catch { }
    }
    await new Promise((resolve) => server.close(() => resolve()));
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch { }
  }
}

test('W52-01: 全部触碰与新建文件词法级 0 普通注释硬断言', () => {
  for (const relPath of W52_TOUCHED_FILES) {
    const absPath = path.join(ROOT, relPath);
    const src = fs.readFileSync(absPath, 'utf8');
    const hits = scanOrdinaryCommentsLexical(src);
    assert.deepEqual(
      hits,
      [],
      `${relPath} 存在残留普通注释: ${hits.slice(0, 5).map((h) => `L${h.line}[${h.kind}] ${h.text}`).join(' | ')}`
    );
  }
});

test('W52-02: 三大高频浮层轻量模式 CSS 合成层卸载契约、双通道事件/属性联动与销毁对称解绑', async () => {
  const cmdkCss = cmdkMod.buildCommandPaletteAndNavCss();
  assert.match(cmdkCss, /:root\[data-ag-lite-mode="true"\] #ag-cmdk-nav-root/);
  assert.match(cmdkCss, /body\[data-ag-lite-mode="true"\] #ag-cmdk-nav-root/);
  assert.match(cmdkCss, /#ag-cmdk-nav-root\[data-ag-lite-mode="true"\] \.ag-cp-overlay/);
  assert.match(cmdkCss, /#ag-cmdk-nav-root\[data-ag-lite-mode="true"\] \.ag-cp-panel/);
  assert.match(cmdkCss, /#ag-cmdk-nav-root\[data-ag-lite-mode="true"\] \.ag-cp-drawer/);
  assert.match(cmdkCss, /#ag-cmdk-nav-root\[data-ag-lite-mode="true"\] \.ag-nav-capsule/);
  assert.match(cmdkCss, /#ag-cmdk-nav-root\[data-ag-lite-mode="true"\] \.ag-nav-toast/);
  assert.match(cmdkCss, /#ag-cmdk-nav-root\[data-ag-lite-mode="true"\] \.ag-star-guide-popover/);
  assert.match(cmdkCss, /backdrop-filter:\s*none !important/);
  assert.match(cmdkCss, /-webkit-backdrop-filter:\s*none !important/);
  assert.match(cmdkCss, /transition-duration:\s*0s !important/);
  assert.match(cmdkCss, /animation:\s*none !important/);

  const storageCss = storageUi.buildSessionStorageCss();
  assert.match(storageCss, /:root\[data-ag-lite-mode="true"\] #ag-topbar-storage-popover/);
  assert.match(storageCss, /body\[data-ag-lite-mode="true"\] #ag-storage-cleanup-modal/);
  assert.match(storageCss, /#ag-storage-cleanup-modal\[data-ag-lite-mode="true"\]/);
  assert.match(storageCss, /#ag-topbar-storage-popover\[data-ag-lite-mode="true"\]/);
  assert.match(storageCss, /backdrop-filter:\s*none !important/);
  assert.match(storageCss, /-webkit-backdrop-filter:\s*none !important/);
  assert.match(storageCss, /transition-duration:\s*0s !important/);
  assert.match(storageCss, /animation:\s*none !important/);

  const cmdkEnv = createTrackedDomEnv();
  const cmdkCtrl = cmdkMod.createCommandPaletteAndNavController({
    document: cmdkEnv.doc,
    window: cmdkEnv.win,
    observeChatDom: false,
    testMode: true
  });
  cmdkCtrl.start();
  const cmdkRoot = cmdkEnv.doc.getElementById('ag-cmdk-nav-root');
  assert.ok(cmdkRoot);
  assert.equal(cmdkRoot.getAttribute('data-ag-lite-mode'), null);
  assert.equal(cmdkCtrl.getPerfStats().liteModeActive, false);

  cmdkEnv.win.dispatchEvent({ type: 'ag:lite-mode-changed', detail: { enabled: true } });
  assert.equal(cmdkRoot.getAttribute('data-ag-lite-mode'), 'true');
  assert.equal(cmdkCtrl.getPerfStats().liteModeActive, true);

  cmdkEnv.win.dispatchEvent({ type: 'ag-lite-mode-change', detail: { active: false } });
  assert.equal(cmdkRoot.getAttribute('data-ag-lite-mode'), null);
  assert.equal(cmdkCtrl.getPerfStats().liteModeActive, false);

  cmdkEnv.doc.documentElement.setAttribute('data-ag-lite-mode', 'true');
  assert.equal(cmdkRoot.getAttribute('data-ag-lite-mode'), 'true');
  assert.equal(cmdkCtrl.getPerfStats().liteModeActive, true);

  cmdkEnv.doc.documentElement.removeAttribute('data-ag-lite-mode');
  assert.equal(cmdkRoot.getAttribute('data-ag-lite-mode'), null);
  assert.equal(cmdkCtrl.getPerfStats().liteModeActive, false);

  cmdkCtrl.dispose();
  assert.equal(cmdkEnv.getWinListenerCount('ag:lite-mode-changed'), 0);
  assert.equal(cmdkEnv.getWinListenerCount('ag-lite-mode-change'), 0);
  assert.equal(cmdkEnv.getDocListenerCount('ag:lite-mode-changed'), 0);
  assert.equal(cmdkEnv.getDocListenerCount('ag-lite-mode-change'), 0);
  assert.equal(cmdkEnv.getActiveObserverCount(), 0);

  const storageEnv = createTrackedDomEnv();
  const header = storageEnv.doc.createElement('div');
  header.setAttribute('data-testid', 'conversation-header');
  storageEnv.doc.body.appendChild(header);
  const storageCtrl = storageUi.createSessionStorageUiController({
    document: storageEnv.doc,
    window: storageEnv.win,
    activeConversationId: 'sess-lite-1',
    observeMutations: false,
    initialSnapshot: {
      totals: { totalBytes: 2048, transcriptBytes: 1024, mediaBytes: 0, tempSystemBytes: 1024, artifactOtherBytes: 0, reclaimableBytes: 1024, reclaimableFileCount: 1, fileCount: 2, sessionCount: 1 },
      sessions: [{ conversationId: 'sess-lite-1', title: 'Lite Test', totalBytes: 2048, transcriptBytes: 1024, mediaBytes: 0, tempSystemBytes: 1024, artifactOtherBytes: 0, reclaimableBytes: 1024, reclaimableFileCount: 1, fileCount: 2 }]
    }
  });
  storageCtrl.start();
  storageCtrl.openCleanupCenter({ refreshOnOpen: false });
  const modal = storageEnv.doc.getElementById('ag-storage-cleanup-modal');
  const popover = storageEnv.doc.getElementById('ag-topbar-storage-popover');
  assert.ok(modal && popover);
  assert.equal(modal.getAttribute('data-ag-lite-mode'), null);
  assert.equal(popover.getAttribute('data-ag-lite-mode'), null);

  storageEnv.doc.body.setAttribute('data-ag-lite-mode', 'true');
  assert.equal(modal.getAttribute('data-ag-lite-mode'), 'true');
  assert.equal(popover.getAttribute('data-ag-lite-mode'), 'true');
  assert.equal(storageCtrl.getStats().liteModeActive, true);

  storageEnv.doc.body.removeAttribute('data-ag-lite-mode');
  assert.equal(modal.getAttribute('data-ag-lite-mode'), null);
  assert.equal(popover.getAttribute('data-ag-lite-mode'), null);

  storageEnv.doc.dispatchEvent({ type: 'ag:lite-mode-changed', detail: { liteMode: true } });
  assert.equal(modal.getAttribute('data-ag-lite-mode'), 'true');
  assert.equal(popover.getAttribute('data-ag-lite-mode'), 'true');

  storageEnv.win.dispatchEvent({ type: 'ag-lite-mode-change', detail: false });
  assert.equal(modal.getAttribute('data-ag-lite-mode'), null);
  assert.equal(popover.getAttribute('data-ag-lite-mode'), null);

  storageCtrl.dispose();
  assert.equal(storageEnv.getDocListenerCount(), 0);
  assert.equal(storageEnv.getWinListenerCount(), 0);
  assert.equal(storageEnv.getActiveObserverCount(), 0);

  const origDoc = globalThis.document;
  const origWin = globalThis.window;
  const origOption = globalThis.Option;
  const origMO = globalThis.MutationObserver;
  const lbEnv = createTrackedDomEnv();
  lbEnv.doc.pictureInPictureEnabled = false;
  lbEnv.doc.pictureInPictureElement = null;
  lbEnv.doc.createDocumentFragment = () => lbEnv.doc.createElement('fragment');
  const origCreateEl = lbEnv.doc.createElement.bind(lbEnv.doc);
  lbEnv.doc.createElement = (tag) => {
    const el = origCreateEl(tag);
    el.open = false;
    el.replaceChildren = (...nodes) => { el.children = []; el.append(...nodes); };
    el.attachShadow = () => {
      const sr = origCreateEl('shadow-root');
      sr.activeElement = null;
      el.shadowRoot = sr;
      return sr;
    };
    el.showModal = () => { el.open = true; };
    el.close = () => { el.open = false; };
    return el;
  };
  lbEnv.win.getComputedStyle = () => ({ getPropertyValue: () => '' });
  globalThis.document = lbEnv.doc;
  globalThis.window = lbEnv.win;
  globalThis.MutationObserver = lbEnv.MockMutationObserver;
  globalThis.Option = function Option(text, value) {
    const o = lbEnv.doc.createElement('option');
    o.textContent = text;
    o.value = value;
    return o;
  };
  try {
    delete require.cache[require.resolve('../src/renderer/media-lightbox.js')];
    require('../src/renderer/media-lightbox.js');
    const lb = globalThis.AGMediaLightbox;
    assert.match(lb.dialogCss, /:host\(\[data-ag-lite-mode="true"\]\)\s+dialog::backdrop/);
    assert.match(lb.dialogCss, /:host\(\[data-ag-lite-mode="true"\]\)\s+header/);
    assert.match(lb.dialogCss, /backdrop-filter:none !important/);
    assert.match(lb.dialogCss, /-webkit-backdrop-filter:none !important/);
    assert.match(lb.dialogCss, /transition-duration:0s !important/);
    assert.match(lb.galleryCss, /:host\(\[data-ag-lite-mode="true"\]\)\s+\.ag-gal-play-icon/);
    assert.match(lb.galleryCss, /backdrop-filter:none !important/);

    const lbCtrl = lb.createMediaLightbox({
      t: (k) => k,
      readMedia: async () => ({ ok: true, kind: 'image', mime: 'image/png', base64: 'iVBORw0KGgo=', bytes: 1024 }),
      revealFile: async () => ({ ok: true }),
      openFile: async () => ({ ok: true })
    });
    lbCtrl.start();
    lbCtrl.previewFile('C:/tmp/lite-test.png');
    await new Promise((r) => setTimeout(r, 15));

    const lbHost = lbEnv.doc.querySelector('[data-ag-media-lightbox]');
    assert.ok(lbHost);
    assert.equal(lbHost.getAttribute('data-ag-lite-mode'), null);

    lbEnv.win.dispatchEvent({ type: 'ag:lite-mode-changed', detail: { enabled: true } });
    assert.equal(lbHost.getAttribute('data-ag-lite-mode'), 'true');
    assert.equal(lbCtrl.getStats().liteModeActive, true);

    lbEnv.win.dispatchEvent({ type: 'ag-lite-mode-change', detail: { enabled: false } });
    assert.equal(lbHost.getAttribute('data-ag-lite-mode'), null);
    assert.equal(lbCtrl.getStats().liteModeActive, false);

    lbEnv.doc.documentElement.setAttribute('data-ag-lite-mode', 'true');
    assert.equal(lbHost.getAttribute('data-ag-lite-mode'), 'true');
    lbEnv.doc.documentElement.removeAttribute('data-ag-lite-mode');
    assert.equal(lbHost.getAttribute('data-ag-lite-mode'), null);

    lbCtrl.dispose();
    assert.equal(lbEnv.getWinListenerCount('ag:lite-mode-changed'), 0);
    assert.equal(lbEnv.getWinListenerCount('ag-lite-mode-change'), 0);
    assert.equal(lbEnv.getDocListenerCount('ag:lite-mode-changed'), 0);
    assert.equal(lbEnv.getDocListenerCount('ag-lite-mode-change'), 0);
    assert.equal(lbEnv.getActiveObserverCount(), 0);
  } finally {
    globalThis.document = origDoc;
    globalThis.window = origWin;
    globalThis.Option = origOption;
    globalThis.MutationObserver = origMO;
  }
});

test('W52-03: 存储清理中心后台回包严格保留搜索框DOM实例/选区/IME与图例按钮焦点，失败清旧撤销且Tab陷阱闭环', async () => {
  const env = createTrackedDomEnv();
  const header = env.doc.createElement('div');
  header.setAttribute('data-testid', 'conversation-header');
  env.doc.body.appendChild(header);

  const makeSnap = (extra = []) => ({
    totals: {
      totalBytes: 30 * 1024 * 1024,
      transcriptBytes: 15 * 1024 * 1024,
      mediaBytes: 5 * 1024 * 1024,
      tempSystemBytes: 8 * 1024 * 1024,
      artifactOtherBytes: 2 * 1024 * 1024,
      reclaimableBytes: 8 * 1024 * 1024,
      reclaimableFileCount: 3,
      fileCount: 9,
      sessionCount: 2 + extra.length
    },
    sessions: [
      {
        conversationId: 'alpha-1',
        title: 'Alpha Session',
        totalBytes: 20 * 1024 * 1024,
        transcriptBytes: 10 * 1024 * 1024,
        mediaBytes: 3 * 1024 * 1024,
        tempSystemBytes: 6 * 1024 * 1024,
        artifactOtherBytes: 1 * 1024 * 1024,
        reclaimableBytes: 6 * 1024 * 1024,
        reclaimableFileCount: 2,
        fileCount: 6
      },
      {
        conversationId: 'beta-2',
        title: 'Beta Session',
        totalBytes: 10 * 1024 * 1024,
        transcriptBytes: 5 * 1024 * 1024,
        mediaBytes: 2 * 1024 * 1024,
        tempSystemBytes: 2 * 1024 * 1024,
        artifactOtherBytes: 1 * 1024 * 1024,
        reclaimableBytes: 2 * 1024 * 1024,
        reclaimableFileCount: 1,
        fileCount: 3
      },
      ...extra
    ]
  });

  let pendingResolve = null;
  let reclaimMode = 'ok';
  const ctrl = storageUi.createSessionStorageUiController({
    document: env.doc,
    window: env.win,
    activeConversationId: 'alpha-1',
    initialSnapshot: makeSnap(),
    observeMutations: false,
    fetchStorageStats: () => new Promise((resolve) => { pendingResolve = resolve; }),
    onReclaimStorage: async () => {
      if (reclaimMode === 'ok') return { ok: true, txId: 'tx-w52-1', reclaimedBytes: 6 * 1024 * 1024, deletedFileCount: 2 };
      if (reclaimMode === 'fail') return { ok: false, error: 'locked' };
      throw new Error('io err');
    }
  });

  ctrl.start();
  const pill = env.doc.getElementById('ag-topbar-storage-pill');
  assert.equal(pill.getAttribute('aria-expanded'), 'false');
  ctrl.openTopbarPopover();
  assert.equal(pill.getAttribute('aria-expanded'), 'true');
  ctrl.closeTopbarPopover();
  assert.equal(pill.getAttribute('aria-expanded'), 'false');

  ctrl.openCleanupCenter({ refreshOnOpen: true });
  const searchInput = env.doc.getElementById('ag-scc-search-input');
  assert.ok(searchInput);

  searchInput.focus();
  searchInput.value = 'Alpha';
  searchInput.setSelectionRange(2, 5);
  searchInput.dispatchEvent({ type: 'input' });

  pendingResolve(makeSnap([{
    conversationId: 'alpha-3',
    title: 'Alpha Background Sync',
    totalBytes: 4 * 1024 * 1024,
    transcriptBytes: 2 * 1024 * 1024,
    mediaBytes: 1 * 1024 * 1024,
    tempSystemBytes: 1 * 1024 * 1024,
    artifactOtherBytes: 0,
    reclaimableBytes: 1 * 1024 * 1024,
    reclaimableFileCount: 1,
    fileCount: 2
  }]));
  await Promise.resolve();
  await Promise.resolve();

  assert.equal(env.doc.getElementById('ag-scc-search-input'), searchInput);
  assert.equal(searchInput.value, 'Alpha');
  assert.equal(searchInput.selectionStart, 2);
  assert.equal(searchInput.selectionEnd, 5);
  assert.equal(env.doc.activeElement, searchInput);
  assert.ok(env.doc.getElementById('ag-scc-session-list').textContent.includes('Alpha Background Sync'));

  const tempLegendBtn = env.doc.querySelector('[data-ag-scc-legend-cat="temp"]');
  assert.ok(tempLegendBtn);
  tempLegendBtn.focus();
  ctrl.updateStorageSnapshot(makeSnap());
  assert.equal(env.doc.querySelector('[data-ag-scc-legend-cat="temp"]'), tempLegendBtn);
  assert.equal(env.doc.activeElement, tempLegendBtn);

  searchInput.value = '';
  searchInput.dispatchEvent({ type: 'input' });
  const reclaimBtn = env.doc.getElementById('ag-scc-reclaim-btn');
  reclaimBtn.click();
  await new Promise((r) => setTimeout(r, 10));
  if (pendingResolve) pendingResolve(makeSnap());
  await new Promise((r) => setTimeout(r, 10));
  assert.ok(env.doc.getElementById('ag-scc-undo-restore-btn'));

  env.doc.getElementById('ag-scc-select-all-btn').click();
  reclaimMode = 'fail';
  reclaimBtn.click();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(env.doc.getElementById('ag-scc-undo-restore-btn'), null);

  reclaimMode = 'ok';
  reclaimBtn.click();
  await new Promise((r) => setTimeout(r, 10));
  if (pendingResolve) pendingResolve(makeSnap());
  await new Promise((r) => setTimeout(r, 10));
  assert.ok(env.doc.getElementById('ag-scc-undo-restore-btn'));

  env.doc.getElementById('ag-scc-select-all-btn').click();
  reclaimMode = 'throw';
  reclaimBtn.click();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(env.doc.getElementById('ag-scc-undo-restore-btn'), null);

  const drawer = env.doc.querySelector('.ag-scc-drawer');
  const firstBtn = env.doc.getElementById('ag-scc-refresh-btn');
  drawer.focus();
  const drawerForwardTab = env.doc.dispatchEvent({ type: 'keydown', key: 'Tab', shiftKey: false });
  assert.equal(drawerForwardTab.defaultPrevented, true);
  assert.equal(env.doc.activeElement, firstBtn);

  const shiftFromFirst = env.doc.dispatchEvent({ type: 'keydown', key: 'Tab', shiftKey: true });
  assert.equal(shiftFromFirst.defaultPrevented, true);
  const lastBtn = env.doc.activeElement;
  assert.notEqual(lastBtn, firstBtn);

  const fwdFromLast = env.doc.dispatchEvent({ type: 'keydown', key: 'Tab', shiftKey: false });
  assert.equal(fwdFromLast.defaultPrevented, true);
  assert.equal(env.doc.activeElement, firstBtn);

  ctrl.dispose();
  assert.equal(env.getDocListenerCount(), 0);
  assert.equal(env.getWinListenerCount(), 0);
});

test('W52-04: 媒体预览灯箱双指捏合连续缩放光标不动点精度、旋转限位与多路径松手光标恢复', async () => {
  const origDoc = globalThis.document;
  const origWin = globalThis.window;
  const origOption = globalThis.Option;
  const origMO = globalThis.MutationObserver;
  const env = createTrackedDomEnv();
  let shadowRootRef = null;
  env.doc.pictureInPictureEnabled = false;
  env.doc.pictureInPictureElement = null;
  env.doc.createDocumentFragment = () => env.doc.createElement('fragment');
  const origCreateEl = env.doc.createElement.bind(env.doc);
  env.doc.createElement = (tag) => {
    const el = origCreateEl(tag);
    el.open = false;
    el.clientWidth = 0;
    el.clientHeight = 0;
    el.setPointerCapture = () => {};
    el.releasePointerCapture = () => {};
    el.replaceChildren = (...nodes) => { el.children = []; el.append(...nodes); };
    el.attachShadow = () => {
      shadowRootRef = origCreateEl('shadow-root');
      shadowRootRef.activeElement = null;
      el.shadowRoot = shadowRootRef;
      return shadowRootRef;
    };
    el.showModal = () => { el.open = true; };
    el.close = () => { el.open = false; };
    el.getBoundingClientRect = () => el._rect || { left: 0, top: 0, width: el.clientWidth || 1000, height: el.clientHeight || 800 };
    return el;
  };
  env.win.getComputedStyle = () => ({ getPropertyValue: () => '' });
  globalThis.document = env.doc;
  globalThis.window = env.win;
  globalThis.MutationObserver = env.MockMutationObserver;
  globalThis.Option = function Option(text, value) {
    const o = env.doc.createElement('option');
    o.textContent = text;
    o.value = value;
    return o;
  };

  try {
    delete require.cache[require.resolve('../src/renderer/media-lightbox.js')];
    require('../src/renderer/media-lightbox.js');
    const lb = globalThis.AGMediaLightbox;

    const stageRect = { left: 40, top: 20, width: 1000, height: 800 };
    const cxCenter = stageRect.left + stageRect.width / 2;
    const cyCenter = stageRect.top + stageRect.height / 2;
    let st = { scale: 1, x: 0, y: 0 };
    const steps = [
      { nextScale: 1.8, clientX: 720, clientY: 310 },
      { nextScale: 3.6, clientX: 260, clientY: 540 },
      { nextScale: 2.1, clientX: 610, clientY: 420 }
    ];
    for (const step of steps) {
      const worldBeforeX = (step.clientX - cxCenter - st.x) / st.scale;
      const worldBeforeY = (step.clientY - cyCenter - st.y) / st.scale;
      st = lb.computeCursorAnchoredZoom({
        scale: st.scale,
        nextScale: step.nextScale,
        x: st.x,
        y: st.y,
        clientX: step.clientX,
        clientY: step.clientY,
        stageRect
      });
      const worldAfterX = (step.clientX - cxCenter - st.x) / st.scale;
      const worldAfterY = (step.clientY - cyCenter - st.y) / st.scale;
      assert.ok(Math.abs(worldAfterX - worldBeforeX) < 1e-6);
      assert.ok(Math.abs(worldAfterY - worldBeforeY) < 1e-6);
    }

    assert.deepEqual(lb.computeClampedPan(500, -500, 800, 600, 1000, 800, 2, 0), { x: 300, y: -200 });
    assert.deepEqual(lb.computeClampedPan(500, -500, 800, 600, 1000, 800, 2, 90), { x: 100, y: -400 });
    assert.deepEqual(lb.computeClampedPan(500, -500, 800, 600, 1000, 800, 2, 180), { x: 300, y: -200 });
    assert.deepEqual(lb.computeClampedPan(500, -500, 800, 600, 1000, 800, 2, 270), { x: 100, y: -400 });
    assert.deepEqual(lb.computeClampedPan(99, 99, 800, 600, 1000, 800, 1, 0), { x: 0, y: 0 });

    const ctrl = lb.createMediaLightbox({
      t: (k) => k,
      readMedia: async () => ({ ok: true, kind: 'image', mime: 'image/png', base64: 'iVBORw0KGgo=', bytes: 2048 }),
      revealFile: async () => ({ ok: true }),
      openFile: async () => ({ ok: true })
    });
    ctrl.start();
    ctrl.previewFile('C:/tmp/pinch.png');
    await new Promise((r) => setTimeout(r, 15));

    const stage = shadowRootRef.querySelector('[data-stage]');
    const img = stage.querySelector('img');
    stage.clientWidth = 1000;
    stage.clientHeight = 800;
    stage._rect = { left: 0, top: 0, width: 1000, height: 800 };
    img.clientWidth = 800;
    img.clientHeight = 600;
    img._rect = { left: 100, top: 100, width: 800, height: 600 };

    stage.dispatchEvent({ type: 'wheel', ctrlKey: true, deltaY: -69.314718, deltaMode: 0, clientX: 600, clientY: 450 });
    assert.equal(img.style.cursor, 'grab');

    const releasePaths = [
      () => stage.onpointerup(),
      () => stage.dispatchEvent({ type: 'pointerup' }),
      () => stage.onpointercancel(),
      () => stage.onlostpointercapture()
    ];
    for (const finishRelease of releasePaths) {
      stage.onpointerdown({ button: 0, target: img, clientX: 500, clientY: 400, pointerId: 7 });
      assert.equal(stage.style.cursor, 'grabbing');
      assert.equal(img.style.cursor, 'grabbing');
      stage.onpointermove({ clientX: 1600, clientY: -1200, pointerType: 'mouse', buttons: 1 });
      const m = String(img.style.transform || '').match(/translate\(([-\d.]+)px,([-\d.]+)px\)/);
      assert.ok(m);
      assert.ok(Number(m[1]) <= 300.5 && Number(m[2]) >= -200.5);
      finishRelease();
      assert.equal(stage.style.cursor, '');
      assert.equal(img.style.cursor, 'grab');
    }

    ctrl.dispose();
  } finally {
    globalThis.document = origDoc;
    globalThis.window = origWin;
    globalThis.Option = origOption;
    globalThis.MutationObserver = origMO;
  }
});

test('W52-05: Chromium E2E 验证三大浮层开启/关闭轻量模式真实计算样式卸载与恢复（含 Shadow DOM 灯箱）', async (t) => {
  const cmdkSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'command-palette-and-nav.js'), 'utf8');
  const storageSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'session-storage-ui.js'), 'utf8');
  const lbSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'media-lightbox.js'), 'utf8');

  const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<style>
  html, body { margin: 0; padding: 0; width: 100%; height: 100%; background: #14161b; color: #f1f4f8; font-family: system-ui, sans-serif; }
</style>
<script src="/cmdk.js"></script>
<script src="/storage.js"></script>
<script src="/lightbox.js"></script>
</head>
<body>
  <div data-testid="conversation-header" style="height:40px;display:flex;align-items:center;"></div>
  <main data-testid="conversation-view" style="width:900px;height:600px;">
    <div data-testid="user-message">Question 1</div>
    <div data-testid="assistant-message">Answer 1</div>
  </main>
  <script>
    (async () => {
      try {
        const cmdkCtrl = window.AGCommandPaletteAndNav.createCommandPaletteAndNavController({
          document,
          window,
          observeChatDom: false,
          testMode: true
        });
        cmdkCtrl.start();
        cmdkCtrl.openPalette({ mode: 'command' });

        const storageCtrl = window.__AGSessionStorageUi.createSessionStorageUiController({
          document,
          window,
          activeConversationId: 'sess-e2e-1',
          observeMutations: false,
          initialSnapshot: {
            totals: { totalBytes: 4096, transcriptBytes: 2048, mediaBytes: 0, tempSystemBytes: 2048, artifactOtherBytes: 0, reclaimableBytes: 2048, reclaimableFileCount: 1, fileCount: 2, sessionCount: 1 },
            sessions: [{ conversationId: 'sess-e2e-1', title: 'E2E Session', totalBytes: 4096, transcriptBytes: 2048, mediaBytes: 0, tempSystemBytes: 2048, artifactOtherBytes: 0, reclaimableBytes: 2048, reclaimableFileCount: 1, fileCount: 2 }]
          }
        });
        storageCtrl.start();
        storageCtrl.openTopbarPopover();
        storageCtrl.openCleanupCenter({ refreshOnOpen: false });

        const lbCtrl = window.AGMediaLightbox.createMediaLightbox({
          t: (k) => k,
          readMedia: async () => ({ ok: true, kind: 'image', mime: 'image/png', base64: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=', bytes: 68 }),
          revealFile: async () => ({ ok: true }),
          openFile: async () => ({ ok: true })
        });
        lbCtrl.start();
        lbCtrl.previewFile('C:/tmp/e2e.png');

        await new Promise((r) => setTimeout(r, 80));
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

        const readBackdrop = (cs) => cs.backdropFilter || cs.webkitBackdropFilter || '';
        const snap = () => {
          const cpOverlay = document.querySelector('#ag-cmdk-nav-root .ag-cp-overlay');
          const cpPanel = document.querySelector('#ag-cmdk-nav-root .ag-cp-panel');
          const navCapsule = document.querySelector('#ag-cmdk-nav-root .ag-nav-capsule');
          const storageModal = document.getElementById('ag-storage-cleanup-modal');
          const storagePopover = document.getElementById('ag-topbar-storage-popover');
          const lbHost = document.querySelector('[data-ag-media-lightbox]');
          const lbSr = lbHost && lbHost.shadowRoot;
          const lbHeader = lbSr && lbSr.querySelector('header');
          const lbFooter = lbSr && lbSr.querySelector('footer');
          const lbImg = lbSr && lbSr.querySelector('[data-stage] img');
          return {
            cpOverlayBlur: readBackdrop(getComputedStyle(cpOverlay)),
            cpOverlayAnim: getComputedStyle(cpOverlay).animationName,
            cpPanelBlur: readBackdrop(getComputedStyle(cpPanel)),
            navCapsuleBlur: readBackdrop(getComputedStyle(navCapsule)),
            navCapsuleDur: getComputedStyle(navCapsule).transitionDuration,
            storageModalBlur: readBackdrop(getComputedStyle(storageModal)),
            storagePopoverBlur: readBackdrop(getComputedStyle(storagePopover)),
            storagePopoverDur: getComputedStyle(storagePopover).transitionDuration,
            lbHostLiteAttr: lbHost ? lbHost.getAttribute('data-ag-lite-mode') : null,
            lbHeaderBlur: readBackdrop(getComputedStyle(lbHeader)),
            lbFooterBlur: readBackdrop(getComputedStyle(lbFooter)),
            lbHeaderDur: getComputedStyle(lbHeader).transitionDuration,
            lbImgTransform: lbImg ? lbImg.style.transform : ''
          };
        };

        const lbHost = document.querySelector('[data-ag-media-lightbox]');
        const lbStage = lbHost.shadowRoot.querySelector('[data-stage]');
        lbStage.dispatchEvent(new WheelEvent('wheel', { ctrlKey: true, deltaY: -69.314718, deltaMode: 0, clientX: 600, clientY: 400, cancelable: true }));

        const normal = snap();

        document.documentElement.setAttribute('data-ag-lite-mode', 'true');
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        const liteAttrOn = snap();

        document.documentElement.removeAttribute('data-ag-lite-mode');
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        const restoredAfterAttr = snap();

        window.dispatchEvent(new CustomEvent('ag:lite-mode-changed', { detail: { enabled: true } }));
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        const liteEventOn = snap();

        window.dispatchEvent(new CustomEvent('ag-lite-mode-change', { detail: { active: false } }));
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        const restoredAfterEvent = snap();

        cmdkCtrl.dispose();
        storageCtrl.dispose();
        lbCtrl.dispose();

        await fetch('/__report__', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            result: { normal, liteAttrOn, restoredAfterAttr, liteEventOn, restoredAfterEvent }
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

  const out = await runBrowserAssertion(html, {
    '/cmdk.js': { body: cmdkSrc, contentType: 'application/javascript; charset=utf-8' },
    '/storage.js': { body: storageSrc, contentType: 'application/javascript; charset=utf-8' },
    '/lightbox.js': { body: lbSrc, contentType: 'application/javascript; charset=utf-8' }
  });
  if (out.skipped) {
    t.skip('No local Chromium/Edge binary found');
    return;
  }

  const { normal, liteAttrOn, restoredAfterAttr, liteEventOn, restoredAfterEvent } = out.result;

  assert.ok(normal.cpOverlayBlur.includes('blur'));
  assert.ok(normal.cpPanelBlur.includes('blur'));
  assert.ok(normal.navCapsuleBlur.includes('blur'));
  assert.ok(normal.storageModalBlur.includes('blur'));
  assert.ok(normal.storagePopoverBlur.includes('blur'));
  assert.ok(normal.lbHeaderBlur.includes('blur'));
  assert.ok(normal.lbFooterBlur.includes('blur'));
  assert.match(normal.lbImgTransform, /scale\(/);

  for (const liteSnap of [liteAttrOn, liteEventOn]) {
    assert.equal(liteSnap.cpOverlayBlur, 'none');
    assert.equal(liteSnap.cpOverlayAnim, 'none');
    assert.equal(liteSnap.cpPanelBlur, 'none');
    assert.equal(liteSnap.navCapsuleBlur, 'none');
    assert.equal(liteSnap.navCapsuleDur, '0s');
    assert.equal(liteSnap.storageModalBlur, 'none');
    assert.equal(liteSnap.storagePopoverBlur, 'none');
    assert.equal(liteSnap.storagePopoverDur, '0s');
    assert.equal(liteSnap.lbHostLiteAttr, 'true');
    assert.equal(liteSnap.lbHeaderBlur, 'none');
    assert.equal(liteSnap.lbFooterBlur, 'none');
    assert.equal(liteSnap.lbHeaderDur, '0s');
    assert.match(liteSnap.lbImgTransform, /scale\(/);
  }

  for (const restored of [restoredAfterAttr, restoredAfterEvent]) {
    assert.ok(restored.cpOverlayBlur.includes('blur'));
    assert.ok(restored.cpPanelBlur.includes('blur'));
    assert.ok(restored.navCapsuleBlur.includes('blur'));
    assert.ok(restored.storageModalBlur.includes('blur'));
    assert.ok(restored.storagePopoverBlur.includes('blur'));
    assert.equal(restored.lbHostLiteAttr, null);
    assert.ok(restored.lbHeaderBlur.includes('blur'));
    assert.ok(restored.lbFooterBlur.includes('blur'));
  }
});
