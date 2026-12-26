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
const vm = require('node:vm');
const { spawn } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const cmdkMod = require(path.join(ROOT, 'src', 'renderer', 'command-palette-and-nav.js'));

const TOUCHED_AND_GUARDED_FILES = [
  'src/renderer/fsp-proto/proto-pack-a.js',
  'src/renderer/fsp-proto/proto-pack-b.js',
  'src/renderer/fsp-proto/proto-pack-c.js',
  'src/renderer/fsp-proto/proto-pack-d.js',
  'src/renderer/full-session-panel.js',
  'src/renderer/command-palette-and-nav.js',
  'tests/rsi-w14-pro5-cmdk-nav-and-batch-aside.test.js',
  'tests/meter-w49-proto-pack-parity-and-nav-reflow.test.js'
];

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

async function runInHeadlessChromium(html, routes = {}) {
  const browserPath = findBrowserExecutable();
  if (!browserPath) return { skipped: true };

  const server = http.createServer((req, res) => {
    const reqPath = (req.url || '/').split('?')[0];
    if (reqPath === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
      return;
    }
    if (Object.prototype.hasOwnProperty.call(routes, reqPath)) {
      const entry = routes[reqPath];
      res.writeHead(200, { 'Content-Type': entry.contentType || 'application/javascript; charset=utf-8' });
      res.end(entry.body);
      return;
    }
    res.writeHead(404);
    res.end('Not found');
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-w49-parity-chrome-'));
  let cdpProc = null;
  try {
    const args = [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      '--disable-dev-shm-usage',
      '--no-first-run',
      '--no-default-browser-check',
      `--user-data-dir=${userDataDir}`,
      '--window-size=1280,800',
      '--remote-debugging-port=0',
      `http://127.0.0.1:${port}/`
    ];
    cdpProc = spawn(browserPath, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let wsUrl = '';
    const deadline = Date.now() + 15000;
    await new Promise((resolve, reject) => {
      let stderrBuf = '';
      const onData = (chunk) => {
        stderrBuf += chunk.toString('utf8');
        const m = stderrBuf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
        if (m) {
          wsUrl = m[1];
          cleanup();
          resolve();
        }
      };
      const onExit = (code) => {
        cleanup();
        reject(new Error(`Browser exited early (${code}): ${stderrBuf.slice(0, 400)}`));
      };
      const timer = setInterval(() => {
        if (Date.now() > deadline) {
          cleanup();
          reject(new Error(`Timed out waiting for DevTools URL: ${stderrBuf.slice(0, 400)}`));
        }
      }, 100);
      const cleanup = () => {
        clearInterval(timer);
        cdpProc.stderr?.off('data', onData);
        cdpProc.off('exit', onExit);
      };
      cdpProc.stderr?.on('data', onData);
      cdpProc.on('exit', onExit);
    });

    const dbgPort = new URL(wsUrl).port;
    let pageTarget = null;
    for (let i = 0; i < 40; i += 1) {
      const list = await new Promise((resolve, reject) => {
        http.get(`http://127.0.0.1:${dbgPort}/json`, (r) => {
          let buf = '';
          r.on('data', (d) => { buf += d.toString('utf8'); });
          r.on('end', () => {
            try { resolve(JSON.parse(buf)); } catch (e) { reject(e); }
          });
        }).on('error', reject);
      });
      pageTarget = (Array.isArray(list) ? list : []).find((x) => x.type === 'page' && String(x.url || '').includes(`127.0.0.1:${port}`));
      if (pageTarget?.webSocketDebuggerUrl) break;
      await new Promise((r) => setTimeout(r, 80));
    }
    assert.ok(pageTarget?.webSocketDebuggerUrl, 'Expected headless Chromium page target');

    const ws = new WebSocket(pageTarget.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve, { once: true });
      ws.addEventListener('error', reject, { once: true });
    });
    let rpcId = 0;
    const pending = new Map();
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data || '{}'));
      if (msg.id && pending.has(msg.id)) {
        const p = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) p.reject(new Error(msg.error.message || 'CDP error'));
        else p.resolve(msg.result);
      }
    });
    const cdpCall = (method, params = {}) => new Promise((resolve, reject) => {
      const id = ++rpcId;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
    const evalVal = async (expression) => {
      const r = await cdpCall('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (r?.exceptionDetails) throw new Error(r.exceptionDetails.text || JSON.stringify(r.exceptionDetails));
      return r?.result?.value;
    };
    try {
      await cdpCall('Runtime.enable');
      for (let i = 0; i < 100; i += 1) {
        const ready = await evalVal('Boolean(window.__W49_DONE__)');
        if (ready) break;
        await new Promise((r) => setTimeout(r, 80));
      }
      const err = await evalVal('window.__W49_ERROR__ || null');
      if (err) throw new Error(String(err));
      const result = await evalVal('window.__W49_RESULT__');
      return { skipped: false, result };
    } finally {
      try { ws.close(); } catch { }
    }
  } finally {
    if (cdpProc) {
      try { cdpProc.kill('SIGKILL'); } catch { }
    }
    await new Promise((resolve) => server.close(resolve));
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch { }
  }
}

function createPackCSandbox(codeToRun) {
  let perfNow = 1000;
  const rafQueue = [];
  let rafSeq = 0;
  const winListeners = new Map();

  function makeClassList(el) {
    const set = new Set();
    return {
      add(...cls) { cls.filter(Boolean).forEach((c) => set.add(c)); el._syncClass(); },
      remove(...cls) { cls.filter(Boolean).forEach((c) => set.delete(c)); el._syncClass(); },
      toggle(c, force) {
        const on = force === undefined ? !set.has(c) : Boolean(force);
        if (on) set.add(c); else set.delete(c);
        el._syncClass();
        return on;
      },
      contains(c) { return set.has(c); },
      _set: set
    };
  }

  function matchSingle(el, sel) {
    const s = String(sel || '').trim();
    if (!s || !el || el.nodeType !== 1) return false;
    if (s === '*') return true;
    const parts = s.split(/(?=[.#\[])/);
    for (const part of parts) {
      if (!part) continue;
      if (part.startsWith('.')) {
        if (!el.classList.contains(part.slice(1))) return false;
      } else if (part.startsWith('#')) {
        if (el.id !== part.slice(1)) return false;
      } else if (part.startsWith('[')) {
        const m = part.match(/^\[([^=\]]+)(?:(\^|\$|\*)?=(?:"([^"]*)"|'([^']*)'|([^\]]*)))?\]$/);
        if (!m) return false;
        const attrName = m[1];
        const op = m[2] || '';
        const expected = m[3] ?? m[4] ?? m[5];
        if (!el.hasAttribute(attrName)) return false;
        if (expected !== undefined) {
          const actual = String(el.getAttribute(attrName) || '');
          if (op === '^') { if (!actual.startsWith(expected)) return false; }
          else if (op === '$') { if (!actual.endsWith(expected)) return false; }
          else if (op === '*') { if (!actual.includes(expected)) return false; }
          else if (actual !== expected) return false;
        }
      } else {
        const cleanTag = part.replace(/:not\([^)]*\)/g, '');
        if (cleanTag && el.tagName.toLowerCase() !== cleanTag.toLowerCase()) return false;
      }
    }
    return true;
  }

  function matchesSelector(el, selector) {
    const groups = String(selector || '').split(',').map((x) => x.trim()).filter(Boolean);
    for (const group of groups) {
      const tokens = group.replace(/:scope\s*>\s*/g, '').replace(/>/g, ' > ').split(/\s+/).filter(Boolean);
      if (!tokens.length) continue;
      let idx = tokens.length - 1;
      if (!matchSingle(el, tokens[idx])) continue;
      idx -= 1;
      let cur = el.parentElement;
      let ok = true;
      while (idx >= 0) {
        if (tokens[idx] === '>') {
          idx -= 1;
          if (!cur || !matchSingle(cur, tokens[idx])) { ok = false; break; }
          cur = cur.parentElement;
          idx -= 1;
        } else {
          while (cur && !matchSingle(cur, tokens[idx])) cur = cur.parentElement;
          if (!cur) { ok = false; break; }
          cur = cur.parentElement;
          idx -= 1;
        }
      }
      if (ok) return true;
    }
    return false;
  }

  function walk(root, out = []) {
    for (const ch of root.children || []) {
      out.push(ch);
      walk(ch, out);
    }
    return out;
  }

  function parseHtmlInto(parent, html) {
    parent.children.forEach((ch) => { ch.parentNode = null; ch.parentElement = null; });
    parent.children.length = 0;
    const str = String(html || '');
    const stack = [parent];
    const tokenRe = /<(\/?)([a-zA-Z0-9-]+)([^>]*)>|([^<]+)/g;
    const voidTags = new Set(['input', 'img', 'br', 'hr', 'meta', 'link', 'col']);
    let m;
    while ((m = tokenRe.exec(str)) !== null) {
      if (m[4] != null) {
        const cur = stack[stack.length - 1];
        if (cur) cur._text = (cur._text || '') + m[4];
        continue;
      }
      const isClose = m[1] === '/';
      const tag = m[2].toLowerCase();
      const attrStr = m[3] || '';
      if (isClose) {
        for (let k = stack.length - 1; k >= 1; k -= 1) {
          if (stack[k].tagName.toLowerCase() === tag) {
            stack.length = k;
            break;
          }
        }
        continue;
      }
      const el = createElement(tag);
      const attrRe = /([a-zA-Z0-9_:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
      let am;
      while ((am = attrRe.exec(attrStr)) !== null) {
        const k = am[1];
        if (!k || k === '/') continue;
        const v = am[2] != null ? am[2] : (am[3] != null ? am[3] : (am[4] != null ? am[4] : ''));
        el.setAttribute(k, v);
      }
      stack[stack.length - 1].appendChild(el);
      if (!voidTags.has(tag) && !attrStr.trim().endsWith('/')) {
        stack.push(el);
      }
    }
  }

  function makeCanvasCtx() {
    return {
      save() {},
      restore() {},
      setTransform() {},
      scale() {},
      clearRect() {},
      fillRect() {},
      strokeRect() {},
      beginPath() {},
      closePath() {},
      moveTo() {},
      lineTo() {},
      arc() {},
      rect() {},
      roundRect() {},
      fill() {},
      stroke() {},
      clip() {},
      fillText() {},
      setLineDash() {},
      measureText(txt) { return { width: String(txt || '').length * 6 }; },
      createLinearGradient() { return { addColorStop() {} }; }
    };
  }

  let doc = null;

  function createElement(tag) {
    const attrs = new Map();
    const listeners = new Map();
    const datasetRaw = {};
    const dataset = new Proxy(datasetRaw, {
      set(target, prop, val) {
        target[prop] = String(val);
        const attrKey = 'data-' + String(prop).replace(/[A-Z]/g, (ch) => '-' + ch.toLowerCase());
        attrs.set(attrKey, String(val));
        return true;
      },
      deleteProperty(target, prop) {
        delete target[prop];
        const attrKey = 'data-' + String(prop).replace(/[A-Z]/g, (ch) => '-' + ch.toLowerCase());
        attrs.delete(attrKey);
        return true;
      }
    });
    const el = {
      nodeType: 1,
      tagName: String(tag || 'div').toUpperCase(),
      id: '',
      children: [],
      parentNode: null,
      parentElement: null,
      ownerDocument: doc,
      dataset,
      style: { setProperty() {}, removeProperty() {}, getPropertyValue() { return ''; } },
      hidden: false,
      disabled: false,
      clientWidth: 1080,
      clientHeight: 520,
      offsetWidth: 1080,
      offsetHeight: 520,
      offsetLeft: 0,
      offsetTop: 0,
      scrollHeight: 100,
      scrollTop: 0,
      width: 1000,
      height: 220,
      _text: '',
      _captured: new Set(),
      _syncClass() {
        const c = Array.from(el.classList._set).join(' ');
        if (c) attrs.set('class', c);
        else attrs.delete('class');
      },
      get className() { return Array.from(el.classList._set).join(' '); },
      set className(v) {
        el.classList._set.clear();
        String(v || '').split(/\s+/).filter(Boolean).forEach((c) => el.classList._set.add(c));
        el._syncClass();
      },
      get textContent() { return (el._text || '') + el.children.map((c) => c.textContent).join(''); },
      set textContent(v) {
        el.children.forEach((c) => { c.parentNode = null; c.parentElement = null; });
        el.children.length = 0;
        el._text = String(v ?? '');
      },
      get innerHTML() { return el._rawHtml || ''; },
      set innerHTML(v) {
        el._rawHtml = String(v || '');
        el._text = '';
        parseHtmlInto(el, el._rawHtml);
      },
      setAttribute(k, v) {
        const key = String(k);
        const val = String(v ?? '');
        attrs.set(key, val);
        if (key === 'id') el.id = val;
        else if (key === 'class') el.className = val;
        else if (key === 'hidden') el.hidden = true;
        else if (key === 'disabled') el.disabled = true;
        else if (key.startsWith('data-')) {
          const dk = key.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
          datasetRaw[dk] = val;
        }
      },
      getAttribute(k) { return attrs.has(String(k)) ? attrs.get(String(k)) : null; },
      hasAttribute(k) { return attrs.has(String(k)); },
      removeAttribute(k) {
        const key = String(k);
        attrs.delete(key);
        if (key === 'hidden') el.hidden = false;
        if (key === 'disabled') el.disabled = false;
      },
      appendChild(ch) {
        if (!ch) return ch;
        if (ch.nodeType === 11) {
          for (const sub of ch.children.slice()) el.appendChild(sub);
          ch.children.length = 0;
          return ch;
        }
        if (ch.parentNode && ch.parentNode.children) {
          const idx = ch.parentNode.children.indexOf(ch);
          if (idx >= 0) ch.parentNode.children.splice(idx, 1);
        }
        ch.parentNode = el;
        ch.parentElement = el.nodeType === 1 ? el : null;
        el.children.push(ch);
        return ch;
      },
      append(...nodes) {
        for (const n of nodes) {
          if (typeof n === 'string') el._text = (el._text || '') + n;
          else if (n && n.nodeType === 3) el._text = (el._text || '') + (n.textContent || '');
          else if (n) el.appendChild(n);
        }
      },
      replaceChildren(...nodes) {
        el.children.forEach((c) => { c.parentNode = null; c.parentElement = null; });
        el.children.length = 0;
        el._text = '';
        el.append(...nodes);
      },
      matches(sel) { return matchesSelector(el, sel); },
      closest(sel) {
        let cur = el;
        while (cur && cur.nodeType === 1) {
          if (matchesSelector(cur, sel)) return cur;
          cur = cur.parentElement;
        }
        return null;
      },
      querySelectorAll(sel) { return walk(el).filter((n) => matchesSelector(n, sel)); },
      querySelector(sel) { return el.querySelectorAll(sel)[0] || null; },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type).add(fn);
      },
      removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
      dispatchEvent(ev) {
        const evt = Object.assign({
          type: '',
          target: el,
          currentTarget: el,
          bubbles: true,
          defaultPrevented: false,
          preventDefault() { this.defaultPrevented = true; },
          stopPropagation() { this._stopped = true; }
        }, ev);
        let cur = el;
        while (cur) {
          evt.currentTarget = cur;
          const prop = cur['on' + evt.type];
          if (typeof prop === 'function') prop(evt);
          const set = cur._listeners?.get(evt.type);
          if (set) for (const fn of Array.from(set)) fn(evt);
          if (evt._stopped || evt.bubbles === false) break;
          cur = cur.parentNode;
        }
        return !evt.defaultPrevented;
      },
      click() { el.dispatchEvent({ type: 'click', bubbles: true }); },
      getBoundingClientRect() {
        return { left: 10, top: 20, width: el.clientWidth || 1000, height: el.clientHeight || 220, right: 10 + (el.clientWidth || 1000), bottom: 20 + (el.clientHeight || 220) };
      },
      getContext() { return makeCanvasCtx(); },
      getRootNode() { return doc; },
      setPointerCapture(id) { el._captured.add(id); },
      hasPointerCapture(id) { return el._captured.has(id); },
      releasePointerCapture(id) { el._captured.delete(id); },
      _listeners: listeners
    };
    el.classList = makeClassList(el);
    return el;
  }

  doc = {
    nodeType: 9,
    body: null,
    documentElement: null,
    defaultView: null,
    createElement,
    createTextNode(txt) { return { nodeType: 3, textContent: String(txt ?? ''), children: [] }; },
    createDocumentFragment() {
      return {
        nodeType: 11,
        children: [],
        appendChild(ch) { this.children.push(ch); return ch; }
      };
    },
    querySelector(sel) { return doc.body ? doc.body.querySelector(sel) : null; },
    querySelectorAll(sel) { return doc.body ? doc.body.querySelectorAll(sel) : []; }
  };
  doc.documentElement = createElement('html');
  doc.body = createElement('body');
  doc.documentElement.appendChild(doc.body);

  const raf = (fn) => {
    const id = ++rafSeq;
    rafQueue.push({ id, fn });
    return id;
  };
  const caf = (id) => {
    const idx = rafQueue.findIndex((x) => x.id === id);
    if (idx >= 0) rafQueue.splice(idx, 1);
  };

  const win = {
    document: doc,
    devicePixelRatio: 1,
    innerWidth: 1280,
    innerHeight: 800,
    requestAnimationFrame: raf,
    cancelAnimationFrame: caf,
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { winListeners.get(type)?.delete(fn); },
    getComputedStyle: () => ({
      getPropertyValue: (k) => ({
        '--ink': '#ECECEF',
        '--card': '#151517',
        '--soft': '#6F7079',
        '--sea': '#51C4AE',
        '--amber': '#D49B38',
        '--red': '#E5534B',
        '--line': 'rgba(255,255,255,0.08)',
        '--line-2': 'rgba(255,255,255,0.12)',
        '--edge': '#51C4AE',
        '--wash': 'rgba(81,196,174,0.14)',
        '--t1': '#ECECEF',
        '--t2': '#A6A7AE',
        '--t3': '#6F7079',
        '--dir-bg': 'rgba(255,255,255,0.03)',
        '--dir-bd': 'rgba(255,255,255,0.08)',
        '--cell-empty': 'rgba(255,255,255,0.04)',
        '--c-write': '#5F8DE8',
        '--c-read': '#3E9E8F',
        '--c-search': '#D49B38'
      }[k] || '#888888')
    })
  };
  doc.defaultView = win;

  const sandbox = {
    window: win,
    document: doc,
    ShadowRoot: function ShadowRoot() {},
    getComputedStyle: win.getComputedStyle,
    requestAnimationFrame: raf,
    cancelAnimationFrame: caf,
    performance: { now: () => perfNow },
    globalThis: null,
    console,
    Math,
    Number,
    String,
    Boolean,
    Array,
    Object,
    Map,
    Set,
    WeakMap,
    WeakSet,
    Date,
    RegExp,
    JSON,
    Error,
    TypeError,
    parseInt,
    parseFloat,
    isNaN,
    isFinite
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(codeToRun, sandbox);
  return { packC: sandbox.__AGProtoPackC, doc, win };
}

test('W49-3 1/4: 触碰与守卫文件词法级 0 普通注释硬断言及 proto-pack / full-session-panel 同步门禁', () => {
  for (const rel of TOUCHED_AND_GUARDED_FILES) {
    const abs = path.join(ROOT, rel);
    assert.equal(fs.existsSync(abs), true, `Expected file to exist: ${rel}`);
    const src = fs.readFileSync(abs, 'utf8');
    const hits = scanOrdinaryCommentsLexical(src);
    assert.deepEqual(hits, [], `${rel} must contain 0 ordinary comments, found: ${JSON.stringify(hits.slice(0, 5))}`);
  }

  const packA = fs.readFileSync(path.join(ROOT, 'src/renderer/fsp-proto/proto-pack-a.js'), 'utf8');
  const packB = fs.readFileSync(path.join(ROOT, 'src/renderer/fsp-proto/proto-pack-b.js'), 'utf8');
  const packC = fs.readFileSync(path.join(ROOT, 'src/renderer/fsp-proto/proto-pack-c.js'), 'utf8');
  const packD = fs.readFileSync(path.join(ROOT, 'src/renderer/fsp-proto/proto-pack-d.js'), 'utf8');
  const fsp = fs.readFileSync(path.join(ROOT, 'src/renderer/full-session-panel.js'), 'utf8');

  const beginIdx = fsp.indexOf('BEGIN FSP_PROTO_JS');
  const endIdx = fsp.indexOf('END FSP_PROTO_JS');
  assert.ok(beginIdx > 0 && endIdx > beginIdx, 'full-session-panel.js must preserve FSP_PROTO_JS anchors');
  assert.ok(fsp.includes('const FSP_MINIMIZED_COORD_THRESHOLD = -30000;'), 'full-session-panel.js must preserve -30000 minimized guard');
  assert.ok(fsp.includes("const FSP_LITE_MODE_ATTR = 'data-ag-lite-mode';"), 'full-session-panel.js must preserve data-ag-lite-mode integration');

  const embedded = fsp.slice(beginIdx, endIdx);
  const parityMatrix = [
    ['proto-pack-a', packA, [
      'const onKeyDown02 = (e) =>',
      'aria-selected="${st.seg === r.id ? \'true\' : \'false\'}"',
      'aria-selected="${st.round === r.pi ? \'true\' : \'false\'}"',
      'freshInputIncludesCacheWrite'
    ]],
    ['proto-pack-b', packB, [
      'function notifySel04()',
      'data-c04-inspector="1"',
      'const hasInspector = Boolean(focusSeg().s);',
      'const nextPin = inst.pin === m.ev.id ? null : m.ev.id;',
      'freshInputIncludesCacheWrite',
      'lostpointercapture'
    ]],
    ['proto-pack-c', packC, [
      'const gRow = e.target.closest(\'tr[data-gstep]\');',
      'if (b.drillType === \'leaf\')',
      'if (state.selFile === hit.basename && state.pvOpen)',
      'const sameDir = state.fset && state.fset.size === g.fileNames.length',
      'if (state.selectedCmdId === id)',
      'if (!inDrawer && state.node === nextNode)',
      'aria-expanded="${rangeOpen ? \'true\' : \'false\'}"',
      'function c09DisambiguateFiles(files)',
      'function bindThrottledCanvasHover(cv, handler)',
      'let activePlotCleanup = null;'
    ]],
    ['proto-pack-d', packD, [
      'if (st.filter.agent === name) {',
      'lostpointercapture'
    ]]
  ];

  for (const [label, src, markers] of parityMatrix) {
    for (const marker of markers) {
      assert.equal(src.includes(marker), true, `${label} must include ${marker}`);
      assert.equal(embedded.includes(marker), true, `full-session-panel.js embedded copy must mirror ${marker}`);
    }
  }

  const disallowedBrand = 'Pro ' + 'Max';
  const bannedWordRe = new RegExp('驾驶舱|全景驾驶舱|cockpit|圣诞|火焰尺|存储舱|元凶|' + disallowedBrand, 'i');
  const bannedPurpleRe = /#(?:7c5cff|8b5cf6|a855f7|8c72d8|9b82e0|b7a2f0|7a5ac8|c76293|d56c9e)\b|--ag-host-accent\b|--primary\b/i;
  for (const [name, src] of [['proto-pack-a', packA], ['proto-pack-b', packB], ['proto-pack-c', packC], ['proto-pack-d', packD]]) {
    assert.equal(bannedWordRe.test(src), false, `${name} must not contain banned words`);
    assert.equal(bannedPurpleRe.test(src), false, `${name} must not contain banned purple palette`);
  }
});

test('W49-3 2/4: Card 09 独立包与 full-session-panel 内嵌副本在跨目录同名消歧、目录 Toggle 与画布二次点击收起上双轨一致', () => {
  const packCSrc = fs.readFileSync(path.join(ROOT, 'src/renderer/fsp-proto/proto-pack-c.js'), 'utf8');
  const fspSrc = fs.readFileSync(path.join(ROOT, 'src/renderer/full-session-panel.js'), 'utf8');
  const bLineIdx = fspSrc.indexOf('(function __initFspProtoPacks()');
  const eLineIdx = fspSrc.indexOf('END FSP_PROTO_JS');
  const embeddedProtoSrc = fspSrc.slice(bLineIdx, fspSrc.lastIndexOf('\n', eLineIdx));

  const sampleFiles = {
    files: [
      {
        path: 'src/index.js',
        basename: 'index.js',
        writeCount: 2,
        readCount: 1,
        addedLines: 24,
        removedLines: 4,
        testStatus: 'tested_ok',
        preview: { startLine: 1, lines: ['export const KIND = "SRC_INDEX";'] }
      },
      {
        path: 'lib/index.js',
        basename: 'index.js',
        writeCount: 1,
        readCount: 3,
        addedLines: 10,
        removedLines: 2,
        testStatus: 'untested',
        preview: { startLine: 1, lines: ['export const KIND = "LIB_INDEX";'] }
      },
      {
        path: 'src/unique.js',
        basename: 'unique.js',
        writeCount: 1,
        readCount: 1,
        addedLines: 5,
        removedLines: 1,
        testStatus: 'tested_ok',
        preview: { startLine: 1, lines: ['export const KIND = "UNIQUE_FILE";'] }
      }
    ]
  };

  for (const [variant, src] of [['standalone-pack-c', packCSrc], ['embedded-fsp-proto', embeddedProtoSrc]]) {
    const { packC, doc } = createPackCSandbox(src);
    assert.ok(packC && typeof packC.mountCard09 === 'function', `${variant} must expose __AGProtoPackC.mountCard09`);
    const host = doc.createElement('div');
    doc.body.appendChild(host);
    const ctrl = packC.mountCard09(host, sampleFiles, { width: 1080, height: 520, tier: 'FS', disableResizeObserver: true });

    const dirBtn1 = host.querySelector('button[data-tree-dir="src/"]');
    assert.ok(dirBtn1, `${variant}: expected src/ dir button`);
    dirBtn1.click();
    assert.deepEqual(ctrl.getState().fset.slice().sort(), ['src/index.js', 'src/unique.js'], `${variant}: dir click 1`);

    host.querySelector('button[data-tree-dir="src/"]').click();
    assert.equal(ctrl.getState().fset, null, `${variant}: dir click 2 must toggle off fset`);
    assert.equal(ctrl.getState().selFile, null, `${variant}: dir click 2 must clear selFile`);
    assert.equal(ctrl.getState().pvOpen, false, `${variant}: dir click 2 must close preview`);

    ctrl.setView('treemap');
    const clickTileByPath = (targetPath) => {
      const cv = host.querySelector('canvas[data-fsp-v="fmatrix"]');
      const tile = cv._geo.tiles.find((t) => t.path === targetPath);
      assert.ok(tile, `${variant}: expected treemap tile for ${targetPath}`);
      const br = cv.getBoundingClientRect();
      const cx = br.left + (tile.x + tile.w / 2) * (br.width / Math.max(1, cv._geo.W));
      const cy = br.top + (tile.y + tile.h / 2) * (br.height / Math.max(1, cv._geo.H));
      cv.dispatchEvent({ type: 'click', bubbles: true, clientX: cx, clientY: cy });
    };

    clickTileByPath('src/index.js');
    assert.equal(ctrl.getState().selFile, 'src/index.js');
    assert.equal(ctrl.getState().pvOpen, true);
    assert.ok(host.querySelector('[data-testid="fsp-codeview-lines"]').textContent.includes('SRC_INDEX'));

    clickTileByPath('lib/index.js');
    assert.equal(ctrl.getState().selFile, 'lib/index.js', `${variant}: duplicate basename tile click must switch path instead of dismissing`);
    assert.equal(ctrl.getState().pvOpen, true);
    assert.ok(host.querySelector('[data-testid="fsp-codeview-lines"]').textContent.includes('LIB_INDEX'));

    clickTileByPath('lib/index.js');
    assert.equal(ctrl.getState().selFile, null, `${variant}: second click on same duplicate-basename tile must dismiss`);
    assert.equal(ctrl.getState().pvOpen, false);

    clickTileByPath('src/unique.js');
    assert.equal(ctrl.getState().selFile, 'src/unique.js');
    assert.equal(ctrl.getState().pvOpen, true);
    clickTileByPath('src/unique.js');
    assert.equal(ctrl.getState().selFile, null, `${variant}: second click on unique tile must dismiss`);
    assert.equal(ctrl.getState().pvOpen, false);

    ctrl.destroy();
  }
});

test('W49-3 3/4: command-palette-and-nav 布局切换链式单定时器推进、80ms 连击节流、早停收敛与 5 跳封顶零泄漏', () => {
  const SESSION_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
  let nowMs = 50000;
  let nextRaf = 1;
  let nextTimer = 1;
  const rafs = new Map();
  const timers = new Map();
  const docListeners = new Map();
  const stats = {
    setTimeoutCalls: 0,
    maxConcurrentTimers: 0,
    delays: []
  };

  function makeSimpleNode(tag, rect = null) {
    const attrs = new Map();
    const listeners = new Map();
    const el = {
      nodeType: 1,
      tagName: String(tag || 'DIV').toUpperCase(),
      id: '',
      className: '',
      hidden: false,
      textContent: '',
      innerHTML: '',
      style: {
        setProperty(k, v) { this[k] = String(v); },
        removeProperty(k) { delete this[k]; }
      },
      children: [],
      parentNode: null,
      _rect: rect || { left: 0, top: 0, right: 1280, bottom: 800, width: 1280, height: 800 },
      get parentElement() { return this.parentNode && this.parentNode.nodeType === 1 ? this.parentNode : null; },
      get isConnected() {
        let cur = this;
        while (cur) {
          if (cur === doc.body || cur === doc.documentElement) return true;
          cur = cur.parentNode;
        }
        return false;
      },
      setAttribute(k, v) {
        attrs.set(String(k), String(v));
        if (k === 'id') this.id = String(v);
        if (k === 'class') this.className = String(v);
      },
      getAttribute(k) {
        if (k === 'id' && this.id) return this.id;
        if (k === 'class' && this.className) return this.className;
        return attrs.has(String(k)) ? attrs.get(String(k)) : null;
      },
      hasAttribute(k) { return this.getAttribute(k) !== null; },
      removeAttribute(k) {
        attrs.delete(String(k));
        if (k === 'id') this.id = '';
        if (k === 'class') this.className = '';
      },
      appendChild(ch) {
        ch.parentNode = this;
        this.children.push(ch);
        return ch;
      },
      removeChild(ch) {
        const idx = this.children.indexOf(ch);
        if (idx >= 0) {
          this.children.splice(idx, 1);
          ch.parentNode = null;
        }
        return ch;
      },
      contains(t) {
        let cur = t;
        while (cur) {
          if (cur === this) return true;
          cur = cur.parentNode;
        }
        return false;
      },
      matches(sel) {
        return String(sel || '').split(',').map((s) => s.trim()).some((part) => {
          if (!part) return false;
          if (part.startsWith('#')) return this.id === part.slice(1);
          if (part.startsWith('.')) return String(this.className || '').split(/\s+/).includes(part.slice(1));
          const m = part.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
          if (m) {
            const v = this.getAttribute(m[1]);
            return m[2] !== undefined ? v === m[2] : v !== null;
          }
          return this.tagName.toLowerCase() === part.toLowerCase();
        });
      },
      closest(sel) {
        let cur = this;
        while (cur && cur.nodeType === 1) {
          if (cur.matches(sel)) return cur;
          cur = cur.parentNode;
        }
        return null;
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = (n) => {
          for (const c of n.children) {
            if (c.matches(sel)) out.push(c);
            walk(c);
          }
        };
        walk(this);
        return out;
      },
      querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
      getBoundingClientRect() { return { ...this._rect }; },
      addEventListener(t, fn) {
        if (!listeners.has(t)) listeners.set(t, new Set());
        listeners.get(t).add(fn);
      },
      removeEventListener(t, fn) { listeners.get(t)?.delete(fn); }
    };
    return el;
  }

  const doc = {
    hidden: false,
    visibilityState: 'visible',
    documentElement: null,
    head: null,
    body: null,
    createElement: (tag) => makeSimpleNode(tag),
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
      return walk(this.head) || walk(this.body);
    },
    querySelectorAll(sel) { return this.body.querySelectorAll(sel); },
    querySelector(sel) { return this.body.querySelector(sel); },
    addEventListener(t, fn) {
      if (!docListeners.has(t)) docListeners.set(t, new Set());
      docListeners.get(t).add(fn);
    },
    removeEventListener(t, fn) { docListeners.get(t)?.delete(fn); },
    dispatch(t, ev) {
      for (const fn of Array.from(docListeners.get(t) || [])) fn(ev);
    }
  };
  doc.documentElement = makeSimpleNode('HTML');
  doc.documentElement.clientWidth = 1280;
  doc.documentElement.clientHeight = 800;
  doc.head = makeSimpleNode('HEAD');
  doc.body = makeSimpleNode('BODY');

  const win = {
    innerWidth: 1280,
    innerHeight: 800,
    location: { pathname: `/c/${SESSION_ID}`, search: '', hash: '' },
    ResizeObserver: class { observe() {} unobserve() {} disconnect() {} },
    getComputedStyle: () => ({ display: 'block', visibility: 'visible', opacity: '1', pointerEvents: 'auto' }),
    addEventListener() {},
    removeEventListener() {}
  };
  doc.defaultView = win;

  const conv = makeSimpleNode('MAIN', { left: 260, top: 0, right: 1260, bottom: 800, width: 1000, height: 800 });
  conv.setAttribute('data-testid', 'conversation-view');
  conv.setAttribute('data-cascade-id', SESSION_ID);
  conv.setAttribute('data-focused', 'true');
  doc.body.appendChild(conv);

  const toggleBtn = makeSimpleNode('BUTTON');
  toggleBtn.setAttribute('data-testid', 'toggle-sidebar-btn');
  doc.body.appendChild(toggleBtn);

  const flushRaf = () => {
    const entries = Array.from(rafs.values());
    rafs.clear();
    for (const cb of entries) cb(nowMs);
  };
  const stepTimers = (deltaMs) => {
    const target = nowMs + deltaMs;
    while (true) {
      let earliest = null;
      for (const item of timers.values()) {
        if (item.dueAt <= target && (!earliest || item.dueAt < earliest.dueAt || (item.dueAt === earliest.dueAt && item.id < earliest.id))) {
          earliest = item;
        }
      }
      if (!earliest) break;
      timers.delete(earliest.id);
      nowMs = earliest.dueAt;
      earliest.cb();
    }
    nowMs = target;
  };

  const ctrl = cmdkMod.createCommandPaletteAndNavController({
    document: doc,
    window: win,
    storage: cmdkMod.createMemoryStorage(),
    now: () => nowMs,
    requestAnimationFrame: (cb) => { const id = nextRaf++; rafs.set(id, cb); return id; },
    cancelAnimationFrame: (id) => { rafs.delete(id); },
    setTimeout: (cb, ms) => {
      stats.setTimeoutCalls += 1;
      const d = Math.max(0, Number(ms) || 0);
      stats.delays.push(d);
      const id = nextTimer++;
      timers.set(id, { id, cb, dueAt: nowMs + d });
      if (timers.size > stats.maxConcurrentTimers) stats.maxConcurrentTimers = timers.size;
      return id;
    },
    clearTimeout: (id) => { timers.delete(id); },
    observeLayout: false,
    observeChat: false
  });
  ctrl.start();
  flushRaf();

  stats.setTimeoutCalls = 0;
  stats.maxConcurrentTimers = timers.size;
  stats.delays.length = 0;

  doc.dispatch('pointerdown', { target: toggleBtn });
  assert.equal(stats.setTimeoutCalls, 0);

  doc.dispatch('click', { target: toggleBtn });
  assert.equal(stats.setTimeoutCalls, 1);
  assert.equal(timers.size, 1);
  assert.deepEqual(stats.delays, [60]);

  nowMs += 20;
  doc.dispatch('click', { target: toggleBtn });
  nowMs += 30;
  doc.dispatch('click', { target: toggleBtn });
  assert.equal(stats.setTimeoutCalls, 1);
  assert.equal(timers.size, 1);

  flushRaf();
  const rightStops = [1200, 1140, 1080, 1020, 960];
  const expectedDelays = [60, 120, 160, 180, 230];
  conv._rect = { left: 260, top: 0, right: rightStops[0], bottom: 800, width: rightStops[0] - 260, height: 800 };
  stepTimers(10);
  assert.equal(stats.setTimeoutCalls, 2);
  assert.equal(timers.size, 1);

  for (let hop = 1; hop < expectedDelays.length; hop += 1) {
    conv._rect = { left: 260, top: 0, right: rightStops[hop], bottom: 800, width: rightStops[hop] - 260, height: 800 };
    stepTimers(expectedDelays[hop]);
  }
  assert.deepEqual(stats.delays, expectedDelays);
  assert.equal(stats.setTimeoutCalls, 5);
  assert.equal(timers.size, 0, 'After all 5 chained hops complete, timer queue must terminate cleanly');
  assert.equal(stats.maxConcurrentTimers, 1, 'Chained settle must never queue more than 1 concurrent timer');
  assert.equal(ctrl.syncNavCapsuleGeometry().rightPx, 332);

  stepTimers(1000);
  assert.equal(stats.setTimeoutCalls, 5);

  nowMs += 200;
  doc.dispatch('click', { target: toggleBtn });
  assert.equal(timers.size, 1);
  ctrl.dispose();
  assert.equal(timers.size, 0, 'dispose() must clear in-flight settle timer');
});

test('W49-3 4/4: 真实无头 Chromium CDP E2E 验证 Card 09 同名消歧/画布二次点击 Toggle、宿主轻量模式恢复与导航链式单定时器收敛', async (t) => {
  const routes = {
    '/meter-core.js': { body: fs.readFileSync(path.join(ROOT, 'lib/meter-core.js'), 'utf8') },
    '/pack-a.js': { body: fs.readFileSync(path.join(ROOT, 'src/renderer/fsp-proto/proto-pack-a.js'), 'utf8') },
    '/pack-b.js': { body: fs.readFileSync(path.join(ROOT, 'src/renderer/fsp-proto/proto-pack-b.js'), 'utf8') },
    '/pack-c.js': { body: fs.readFileSync(path.join(ROOT, 'src/renderer/fsp-proto/proto-pack-c.js'), 'utf8') },
    '/pack-d.js': { body: fs.readFileSync(path.join(ROOT, 'src/renderer/fsp-proto/proto-pack-d.js'), 'utf8') },
    '/fsp.js': { body: fs.readFileSync(path.join(ROOT, 'src/renderer/full-session-panel.js'), 'utf8') },
    '/cmdk.js': { body: fs.readFileSync(path.join(ROOT, 'src/renderer/command-palette-and-nav.js'), 'utf8') }
  };

  const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head><meta charset="utf-8"><title>W49 Parity and Nav Timer E2E</title></head>
<body style="margin:0;width:1280px;height:800px;background:#121317;color:#ececef;">
  <div id="conv-wrap" style="display:flex;width:1280px;height:420px;">
    <button id="toggle-sb" type="button" data-testid="toggle-sidebar-btn">Toggle</button>
    <main id="conv-main" data-testid="conversation-view" data-cascade-id="11111111-2222-4333-8444-555555555555" data-focused="true" style="width:980px;height:420px;">
      <div data-testid="user-message" data-ag-step-index="0">W49 E2E question</div>
    </main>
  </div>
  <div id="c09-mount" style="width:1080px;height:520px;"></div>
  <div id="fsp-host"></div>
  <script>window.module = undefined; window.exports = undefined;</script>
  <script src="/meter-core.js"></script>
  <script src="/pack-a.js"></script>
  <script src="/pack-b.js"></script>
  <script src="/pack-c.js"></script>
  <script src="/pack-d.js"></script>
  <script src="/fsp.js"></script>
  <script src="/cmdk.js"></script>
  <script>
    (async function () {
      try {
        const out = {};
        const c09El = document.getElementById('c09-mount');
        const h09 = window.__AGProtoPackC.mountCard09(c09El, {
          files: [
            { path: 'src/app.js', basename: 'app.js', writeCount: 2, readCount: 1, addedLines: 20, removedLines: 3, testStatus: 'tested_ok', preview: { startLine: 1, lines: ['const A = "SRC_APP";'] } },
            { path: 'pkg/app.js', basename: 'app.js', writeCount: 1, readCount: 2, addedLines: 9, removedLines: 1, testStatus: 'untested', preview: { startLine: 1, lines: ['const A = "PKG_APP";'] } },
            { path: 'lib/util.js', basename: 'util.js', writeCount: 1, readCount: 1, addedLines: 6, removedLines: 0, testStatus: 'tested_ok', preview: { startLine: 1, lines: ['const U = "LIB_UTIL";'] } }
          ]
        }, { width: 1080, height: 520, tier: 'FS' });

        c09El.querySelector('button[data-tree-dir="src/"]').click();
        out.dirClick1 = h09.getState().fset;
        c09El.querySelector('button[data-tree-dir="src/"]').click();
        out.dirClick2 = h09.getState().fset;

        h09.setView('treemap');
        const clickTile = (p) => {
          const cv = c09El.querySelector('canvas[data-fsp-v="fmatrix"]');
          const tile = cv._geo.tiles.find((x) => x.path === p);
          const br = cv.getBoundingClientRect();
          const cx = br.left + (tile.x + tile.w / 2) * (br.width / Math.max(1, cv._geo.W));
          const cy = br.top + (tile.y + tile.h / 2) * (br.height / Math.max(1, cv._geo.H));
          cv.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: cx, clientY: cy }));
        };
        clickTile('src/app.js');
        out.tile1Sel = h09.getState().selFile;
        out.tile1Pv = h09.getState().pvOpen;
        clickTile('pkg/app.js');
        out.tile2SwitchSel = h09.getState().selFile;
        out.tile2SwitchPv = h09.getState().pvOpen;
        clickTile('pkg/app.js');
        out.tile2DismissSel = h09.getState().selFile;
        out.tile2DismissPv = h09.getState().pvOpen;
        h09.destroy();

        const hostWrap = document.getElementById('fsp-host');
        const shadow = hostWrap.attachShadow({ mode: 'open' });
        shadow.innerHTML = '<div id="panel"><div id="pane-ctx-session"><div id="fsp-root" class="fsp-root"><div id="fsp-pbar"></div><input id="fsp-q" type="text"/><div id="fsp-qpop"></div><div id="fsp-grid"><button id="b-req" type="button" data-fsp-f="req:1">R1</button></div><div id="fsp-drawer-backdrop"></div><div id="fsp-drawer"></div></div></div></div>';
        const fspCtrl = window.__AGFullSessionPanel.createFullSessionPanelController({
          getShadowRoot: () => shadow,
          getPanelEl: () => shadow.getElementById('panel'),
          getLang: () => 'zh-CN',
          isLightTheme: () => false,
          getCore: () => window.AGMeterCore
        });
        fspCtrl.mount();
        fspCtrl.renderFullSessionPanel({
          conversationId: 's1',
          sessionId: 's1',
          route: 's1',
          contextUsed: 28000,
          contextBudget: 200000,
          calls: [{ callId: 'c1', stepIndex: 1, model: 'gemini-3-pro', inputTokens: 12000, cacheReadTokens: 14000, outputTokens: 800, status: 'streaming' }]
        });
        document.documentElement.setAttribute('data-ag-lite-mode', 'true');
        window.dispatchEvent(new CustomEvent('ag-lite-mode-change', { detail: { enabled: true } }));
        out.fspLiteMotion = fspCtrl.getState().motionMode;
        document.documentElement.removeAttribute('data-ag-lite-mode');
        window.dispatchEvent(new CustomEvent('ag-lite-mode-change', { detail: { enabled: false } }));
        out.fspRecoveredMotion = fspCtrl.getState().motionMode;
        shadow.getElementById('b-req').click();
        out.fspDrawerClick1 = shadow.getElementById('fsp-drawer').classList.contains('fsp-on');
        shadow.getElementById('b-req').click();
        out.fspDrawerClick2 = shadow.getElementById('fsp-drawer').classList.contains('fsp-on');
        fspCtrl.dispose();

        const activeTimers = new Set();
        let settleCalls = 0;
        let peakConcurrent = 0;
        const delays = [];
        const trackedSetTimeout = (fn, ms) => {
          const d = Number(ms) || 0;
          settleCalls += 1;
          delays.push(d);
          const id = window.setTimeout(() => {
            activeTimers.delete(id);
            fn();
          }, d);
          activeTimers.add(id);
          if (activeTimers.size > peakConcurrent) peakConcurrent = activeTimers.size;
          return id;
        };
        const trackedClearTimeout = (id) => {
          activeTimers.delete(id);
          window.clearTimeout(id);
        };

        const navCtrl = window.AGCommandPaletteAndNav.createCommandPaletteAndNavController({
          document,
          window,
          lang: 'zh-CN',
          observeLayout: false,
          observeChatDom: false,
          setTimeout: trackedSetTimeout,
          clearTimeout: trackedClearTimeout,
          getCurrentSession: () => ({ cascadeId: '11111111-2222-4333-8444-555555555555' })
        });
        navCtrl.start();
        await new Promise((r) => window.setTimeout(r, 260));
        await new Promise((r) => requestAnimationFrame(r));
        out.navIdleTimersBeforeClick = activeTimers.size;
        settleCalls = 0;
        peakConcurrent = activeTimers.size;
        delays.length = 0;

        const sbBtn = document.getElementById('toggle-sb');
        const convMain = document.getElementById('conv-main');
        sbBtn.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
        sbBtn.click();
        out.navCallsAfterFirstClick = settleCalls;
        out.navActiveAfterFirstClick = activeTimers.size;

        sbBtn.click();
        out.navCallsAfterRapidSecondClick = settleCalls;
        out.navActiveAfterRapidSecondClick = activeTimers.size;

        convMain.style.width = '820px';
        await new Promise((r) => window.setTimeout(r, 420));
        out.navActiveAfterSettle = activeTimers.size;
        out.navPeakConcurrent = peakConcurrent;
        out.navFirstDelay = delays[0];
        out.navFinalRightPx = navCtrl.syncNavCapsuleGeometry().rightPx;
        navCtrl.dispose();

        window.__W49_RESULT__ = out;
        window.__W49_DONE__ = true;
      } catch (err) {
        window.__W49_ERROR__ = (err && err.stack) || String(err);
        window.__W49_DONE__ = true;
      }
    })();
  </script>
</body>
</html>`;

  const res = await runInHeadlessChromium(html, routes);
  if (res.skipped) {
    t.skip('No local Chromium/Edge executable available');
    return;
  }

  const r = res.result;
  assert.ok(r);
  assert.deepEqual(r.dirClick1, ['src/app.js']);
  assert.equal(r.dirClick2, null);
  assert.equal(r.tile1Sel, 'src/app.js');
  assert.equal(r.tile1Pv, true);
  assert.equal(r.tile2SwitchSel, 'pkg/app.js');
  assert.equal(r.tile2SwitchPv, true);
  assert.equal(r.tile2DismissSel, null);
  assert.equal(r.tile2DismissPv, false);

  assert.equal(r.fspLiteMotion, 'stopped');
  assert.notEqual(r.fspRecoveredMotion, 'stopped');
  assert.equal(r.fspDrawerClick1, true);
  assert.equal(r.fspDrawerClick2, false);

  assert.equal(r.navIdleTimersBeforeClick, 0);
  assert.equal(r.navCallsAfterFirstClick, 1);
  assert.equal(r.navActiveAfterFirstClick, 1);
  assert.equal(r.navCallsAfterRapidSecondClick, 1);
  assert.equal(r.navActiveAfterRapidSecondClick, 1);
  assert.equal(r.navFirstDelay, 60);
  assert.equal(r.navPeakConcurrent, 1);
  assert.equal(r.navActiveAfterSettle, 0);
  assert.ok(r.navFinalRightPx > 200);
});
