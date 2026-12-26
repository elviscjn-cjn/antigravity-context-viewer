'use strict';

process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const collapseMod = require('../src/renderer/code-block-collapse.js');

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
      if (templateBraceStack.length > 0) {
        templateBraceStack[templateBraceStack.length - 1] += 1;
      }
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
      if (templateBraceStack.length > 0) {
        templateBraceStack[templateBraceStack.length - 1] -= 1;
      }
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
        hits.push({ line, kind: 'js_line', text: raw.slice(0, 80) });
        i = nl >= 0 ? nl : len;
        continue;
      }
      if (next === STAR) {
        const startLine = line;
        const end = src.indexOf(blockClose, i + 2);
        const raw = end >= 0 ? src.slice(i, end + 2) : src.slice(i);
        hits.push({ line: startLine, kind: 'js_block', text: raw.slice(0, 80) });
        for (const ch of raw) if (ch === '\n') line += 1;
        i = end >= 0 ? end + 2 : len;
        continue;
      }
      if (canStartRegex()) {
        i += 1;
        let inClass = false;
        while (i < len) {
          const rc = src.charCodeAt(i);
          if (rc === BACKSLASH) {
            i += 2;
            continue;
          }
          if (rc === 91) inClass = true;
          else if (rc === 93) inClass = false;
          else if (rc === SLASH && !inClass) {
            i += 1;
            while (i < len && /[a-z]/i.test(src[i])) i += 1;
            break;
          }
          if (rc === NEWLINE) {
            line += 1;
            break;
          }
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

function parseRgbChannels(cssColor) {
  const m = String(cssColor || '').match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i);
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

function computeContrastRatio(fgCss, bgCss) {
  const fg = parseRgbChannels(fgCss);
  const bg = parseRgbChannels(bgCss);
  if (!fg || !bg) return 0;
  const relLum = (rgb) => {
    const ch = rgb.map((v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
  };
  const l1 = relLum(fg);
  const l2 = relLum(bg);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

function createTrackedMockDom() {
  const docListeners = new Map();
  const winListeners = new Map();

  const makeNode = (tag) => {
    const attrs = new Map();
    const listeners = new Map();
    const childNodes = [];
    const styleStore = {};
    const node = {
      nodeType: 1,
      tagName: String(tag || 'div').toUpperCase(),
      id: '',
      className: '',
      type: '',
      parentNode: null,
      childNodes,
      style: new Proxy(styleStore, {
        get(target, prop) {
          if (prop === 'setProperty') return (k, v) => { target[k] = String(v); };
          if (prop === 'getPropertyValue') return (k) => target[k] || '';
          if (prop === 'removeProperty') return (k) => { delete target[k]; };
          return target[prop];
        },
        set(target, prop, val) {
          target[prop] = val;
          return true;
        }
      }),
      get children() {
        return childNodes.filter((n) => n.nodeType === 1);
      },
      get childElementCount() {
        return this.children.length;
      },
      get firstChild() {
        return childNodes[0] || null;
      },
      get nextSibling() {
        if (!this.parentNode) return null;
        const idx = this.parentNode.childNodes.indexOf(this);
        return idx >= 0 && idx + 1 < this.parentNode.childNodes.length
          ? this.parentNode.childNodes[idx + 1]
          : null;
      },
      get nextElementSibling() {
        let cur = this.nextSibling;
        while (cur) {
          if (cur.nodeType === 1) return cur;
          cur = cur.nextSibling;
        }
        return null;
      },
      get textContent() {
        if (childNodes.length === 0) return this._text || '';
        return (this._text || '') + childNodes.map((n) => n.textContent || '').join('');
      },
      set textContent(v) {
        for (const c of childNodes) c.parentNode = null;
        childNodes.length = 0;
        this._text = String(v ?? '');
      },
      get isConnected() {
        let cur = this;
        while (cur) {
          if (cur === doc.body || cur === doc.head || cur === doc.documentElement) return true;
          cur = cur.parentNode;
        }
        return false;
      },
      setAttribute(k, v) {
        const key = String(k);
        const val = String(v);
        attrs.set(key, val);
        if (key === 'id') this.id = val;
        if (key === 'class') this.className = val;
      },
      getAttribute(k) {
        const key = String(k);
        if (key === 'class') return attrs.has('class') ? attrs.get('class') : (this.className || null);
        return attrs.has(key) ? attrs.get(key) : null;
      },
      hasAttribute(k) {
        return attrs.has(String(k));
      },
      removeAttribute(k) {
        const key = String(k);
        attrs.delete(key);
        if (key === 'class') this.className = '';
      },
      appendChild(ch) {
        if (ch.parentNode) ch.parentNode.removeChild(ch);
        ch.parentNode = this;
        childNodes.push(ch);
        return ch;
      },
      insertBefore(newNode, refNode) {
        if (!refNode) return this.appendChild(newNode);
        if (newNode.parentNode) newNode.parentNode.removeChild(newNode);
        const idx = childNodes.indexOf(refNode);
        if (idx < 0) return this.appendChild(newNode);
        newNode.parentNode = this;
        childNodes.splice(idx, 0, newNode);
        return newNode;
      },
      removeChild(ch) {
        const idx = childNodes.indexOf(ch);
        if (idx >= 0) {
          childNodes.splice(idx, 1);
          ch.parentNode = null;
        }
        return ch;
      },
      contains(target) {
        let cur = target;
        while (cur) {
          if (cur === this) return true;
          cur = cur.parentNode;
        }
        return false;
      },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      removeEventListener(type, fn) {
        const arr = listeners.get(type);
        if (!arr) return;
        const idx = arr.indexOf(fn);
        if (idx >= 0) arr.splice(idx, 1);
      },
      dispatchEvent(ev) {
        const arr = [...(listeners.get(ev.type) || [])];
        for (const fn of arr) fn(ev);
        return !ev.defaultPrevented;
      },
      click() {
        this.dispatchEvent({ type: 'click', defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, stopPropagation() {} });
      },
      matches(sel) {
        return matchSelector(this, sel);
      },
      closest(sel) {
        let cur = this;
        while (cur) {
          if (cur.nodeType === 1 && matchSelector(cur, sel)) return cur;
          cur = cur.parentNode;
        }
        return null;
      },
      querySelector(sel) {
        return this.querySelectorAll(sel)[0] || null;
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = (n) => {
          for (const ch of n.children) {
            if (matchSelector(ch, sel)) out.push(ch);
            walk(ch);
          }
        };
        walk(this);
        return out;
      }
    };
    return node;
  };

  function matchSingle(el, part) {
    let s = part.trim();
    if (!s || el.nodeType !== 1) return false;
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
    const classTokens = [];
    s = s.replace(/\.([a-zA-Z0-9_-]+)/g, (_, c) => {
      classTokens.push(c);
      return '';
    });
    if (classTokens.length > 0) {
      const elClasses = String(el.className || '').split(/\s+/).filter(Boolean);
      for (const c of classTokens) {
        if (!elClasses.includes(c)) return false;
      }
    }
    const attrMatches = [...s.matchAll(/\[([^=\]^$*]+)(?:([*^$]?=)"([^"]*)")?\]/g)];
    for (const am of attrMatches) {
      const val = el.getAttribute(am[1]);
      if (am[2] === undefined) {
        if (val === null) return false;
      } else if (am[2] === '=') {
        if (val !== am[3]) return false;
      } else if (am[2] === '*=') {
        if (val === null || !val.includes(am[3])) return false;
      } else if (am[2] === '^=') {
        if (val === null || !val.startsWith(am[3])) return false;
      } else if (am[2] === '$=') {
        if (val === null || !val.endsWith(am[3])) return false;
      }
    }
    return true;
  }

  function matchSelector(el, selector) {
    return String(selector || '')
      .split(',')
      .map((p) => p.trim())
      .filter(Boolean)
      .some((part) => matchSingle(el, part));
  }

  const doc = {
    hidden: false,
    visibilityState: 'visible',
    documentElement: null,
    head: null,
    body: null,
    createElement: (tag) => makeNode(tag),
    createElementNS: (_ns, tag) => makeNode(tag),
    getElementById(id) {
      const find = (n) => {
        if (!n) return null;
        if (n.id === id) return n;
        for (const c of n.children) {
          const hit = find(c);
          if (hit) return hit;
        }
        return null;
      };
      return find(doc.head) || find(doc.body);
    },
    querySelector(sel) {
      return doc.body ? doc.body.querySelector(sel) : null;
    },
    querySelectorAll(sel) {
      return doc.body ? doc.body.querySelectorAll(sel) : [];
    },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const arr = docListeners.get(type);
      if (!arr) return;
      const idx = arr.indexOf(fn);
      if (idx >= 0) arr.splice(idx, 1);
    },
    dispatchEvent(ev) {
      for (const fn of [...(docListeners.get(ev.type) || [])]) fn(ev);
    },
    listenerCount(type) {
      return (docListeners.get(type) || []).length;
    }
  };
  doc.documentElement = makeNode('html');
  doc.head = makeNode('head');
  doc.body = makeNode('body');

  const win = {
    screenX: 100,
    screenY: 100,
    PointerEvent: function MockPointerEvent() {},
    location: { pathname: '/c/conv-w51', href: 'http://127.0.0.1/c/conv-w51' },
    matchMedia() {
      return { matches: false };
    },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const arr = winListeners.get(type);
      if (!arr) return;
      const idx = arr.indexOf(fn);
      if (idx >= 0) arr.splice(idx, 1);
    },
    dispatchEvent(ev) {
      for (const fn of [...(winListeners.get(ev.type) || [])]) fn(ev);
    },
    listenerCount(type) {
      return (winListeners.get(type) || []).length;
    }
  };
  doc.defaultView = win;
  return { doc, win };
}

function resolveBrowserBinary() {
  const envCandidates = [
    process.env.AG_CM_TEST_BROWSER,
    process.env.AG_TEST_BROWSER_PATH,
    process.env.CHROME_PATH
  ].filter(Boolean);
  const stdCandidates = [
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser'
  ];
  for (const p of [...envCandidates, ...stdCandidates]) {
    if (p && fs.existsSync(p)) return p;
  }
  return null;
}

async function runBrowserAssertion(htmlContent, assets, timeoutMs = 20000) {
  const bin = resolveBrowserBinary();
  if (!bin) return { skipped: true };

  let resultPayload = null;
  let errorPayload = null;
  let resolveDone;
  const donePromise = new Promise((r) => { resolveDone = r; });

  const server = http.createServer((req, res) => {
    const urlObj = new URL(req.url || '/', 'http://127.0.0.1');
    if (req.method === 'POST' && urlObj.pathname === '/__report__') {
      let body = '';
      req.on('data', (chunk) => { body += String(chunk); });
      req.on('end', () => {
        try {
          const parsed = JSON.parse(body);
          if (parsed.error) errorPayload = parsed.error;
          else resultPayload = parsed.result;
        } catch (err) {
          errorPayload = String(err);
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end('{"ok":true}');
        resolveDone();
      });
      return;
    }
    const asset = assets[urlObj.pathname];
    if (asset) {
      res.writeHead(200, { 'Content-Type': asset.contentType });
      res.end(asset.body);
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(htmlContent);
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-w51-collapse-e2e-'));

  const child = spawn(bin, [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    `--user-data-dir=${profileDir}`,
    `http://127.0.0.1:${port}/`
  ], { stdio: 'ignore' });

  const timeoutId = setTimeout(() => {
    errorPayload = `Browser E2E timed out after ${timeoutMs}ms`;
    resolveDone();
  }, timeoutMs);

  await donePromise;
  clearTimeout(timeoutId);

  try { child.kill(); } catch {}
  await new Promise((r) => setTimeout(r, 120));
  await new Promise((resolve) => server.close(resolve));
  try { fs.rmSync(profileDir, { recursive: true, force: true, maxRetries: 6, retryDelay: 80 }); } catch {}

  if (errorPayload) {
    throw new Error(errorPayload);
  }
  return { skipped: false, result: resultPayload };
}

test('W51-01: lexical scanner confirms strictly 0 ordinary JS/CSS/HTML comments in code-block-collapse.js and W51 test suite', () => {
  const collapsePath = path.join(ROOT, 'src', 'renderer', 'code-block-collapse.js');
  const collapseSrc = fs.readFileSync(collapsePath, 'utf8');
  const selfSrc = fs.readFileSync(__filename, 'utf8');

  const collapseHits = scanOrdinaryCommentsLexical(collapseSrc);
  const selfHits = scanOrdinaryCommentsLexical(selfSrc);

  assert.deepEqual(collapseHits, [], `src/renderer/code-block-collapse.js must have 0 ordinary comments, found: ${JSON.stringify(collapseHits)}`);
  assert.deepEqual(selfHits, [], `W51 test file must have 0 ordinary comments, found: ${JSON.stringify(selfHits)}`);
});

test('W51-02: lite mode DOM attr & ag:lite-mode-changed event sync, copy fade suppression, and symmetric listener cleanup on dispose', async () => {
  const { doc, win } = createTrackedMockDom();
  const chat = doc.createElement('main');
  chat.setAttribute('data-testid', 'conversation-view');
  doc.body.appendChild(chat);

  const pre = doc.createElement('pre');
  const code = doc.createElement('code');
  code.textContent = Array.from({ length: 30 }, (_, i) => `const w51Row_${i + 1} = ${i + 1};`).join('\n');
  pre.appendChild(code);
  chat.appendChild(pre);

  const ctrl = collapseMod.createCodeBlockCollapseController({
    document: doc,
    window: win,
    lang: 'zh-CN',
    prefs: { enabled: true, thresholdLines: 12, previewLines: 6 },
    copyText: async () => true
  });
  ctrl.start();

  assert.equal(win.listenerCount('ag:lite-mode-changed'), 1);
  assert.equal(win.listenerCount('ag-lite-mode-change'), 1);
  assert.equal(ctrl.getStats().liteModeActive, false);

  const bar = pre.nextElementSibling;
  const copyBtn = bar.querySelector('button[data-ag-cc-action="copy"]');
  assert.ok(bar && copyBtn);

  win.dispatchEvent({ type: 'ag:lite-mode-changed', detail: { enabled: true } });
  assert.equal(ctrl.getStats().liteModeActive, true);
  assert.equal(pre.getAttribute('data-ag-cc-lite'), 'true');
  assert.equal(bar.getAttribute('data-ag-cc-lite'), 'true');

  copyBtn.click();
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(copyBtn.getAttribute('data-ag-cc-copied'), 'true');
  assert.equal(copyBtn.getAttribute('data-ag-cc-fade'), null, 'Lite mode must suppress copy keyframe fade trigger');

  win.dispatchEvent({ type: 'ag:lite-mode-changed', detail: { enabled: false } });
  assert.equal(ctrl.getStats().liteModeActive, false);
  assert.equal(pre.getAttribute('data-ag-cc-lite'), null);
  assert.equal(bar.getAttribute('data-ag-cc-lite'), null);

  doc.documentElement.setAttribute('data-ag-lite-mode', 'true');
  assert.equal(ctrl.getStats().liteModeActive, true);
  win.dispatchEvent({ type: 'ag:lite-mode-changed', detail: { enabled: true } });
  assert.equal(bar.getAttribute('data-ag-cc-lite'), null, 'DOM attr path must stay pure CSS without stale local attr');

  doc.documentElement.removeAttribute('data-ag-lite-mode');
  assert.equal(ctrl.getStats().liteModeActive, false, 'Removing DOM attr must restore immediately without waiting for event');

  doc.body.setAttribute('data-ag-lite-mode', 'true');
  assert.equal(ctrl.getStats().liteModeActive, true);
  doc.body.removeAttribute('data-ag-lite-mode');
  assert.equal(ctrl.getStats().liteModeActive, false);

  ctrl.dispose();
  assert.equal(win.listenerCount('ag:lite-mode-changed'), 0);
  assert.equal(win.listenerCount('ag-lite-mode-change'), 0);
  assert.equal(win.listenerCount('focus'), 0);
  assert.equal(win.listenerCount('blur'), 0);
  assert.equal(doc.listenerCount('visibilitychange'), 0);
  assert.equal(pre.getAttribute('data-ag-cc-lite'), null);
});

test('W51-03: Chromium E2E measures 320/360/480/760px widths x multi-locale long summaries for zero overlap, chevron centering, and 0px copy right-anchor drift', async (t) => {
  const ccSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'code-block-collapse.js'), 'utf8');
  const lines128 = Array.from({ length: 128 }, (_, i) => `const metricRow_${i + 1} = "sample_${i + 1}";`).join('\n');

  const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<style>
  html, body { margin: 0; padding: 16px; background: #181a1f; color: #e5e7eb; font-family: system-ui, -apple-system, "Segoe UI", sans-serif; font-size: 16px; }
  main { width: 760px; box-sizing: border-box; }
  pre { margin: 0; padding: 10px 12px; border-radius: 10px 10px 0 0; background: #20232a; font-family: Consolas, monospace; font-size: 13px; line-height: 20px; box-sizing: border-box; width: 100%; overflow-x: auto; }
</style>
<script src="/code-block-collapse.js"></script>
</head>
<body>
  <main id="stage" data-testid="conversation-view">
    <pre id="target-pre"><code>${lines128}</code></pre>
  </main>
  <script>
    (async () => {
      try {
        const ctrl = window.AGCodeBlockCollapse.createCodeBlockCollapseController({
          document,
          window,
          lang: 'zh-CN',
          prefs: { enabled: true, thresholdLines: 12, previewLines: 6 },
          copyText: async () => true
        });
        ctrl.start();

        const stage = document.getElementById('stage');
        const pre = document.getElementById('target-pre');
        const widths = [320, 360, 480, 760];
        const locales = ['zh-CN', 'de', 'ru', 'en', 'si', 'ar'];
        const matrix = [];

        for (const w of widths) {
          stage.style.width = w + 'px';
          for (const lang of locales) {
            ctrl.setPrefs({ enabled: false, thresholdLines: 12, previewLines: 6 });
            ctrl.setLang(lang);
            ctrl.setPrefs({ enabled: true, thresholdLines: 12, previewLines: 6 });
            await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

            const bar = pre.nextElementSibling;
            const meta = bar.querySelector('.ag-cc-meta');
            const chevronBtn = bar.querySelector('button[data-ag-cc-action="toggle"]');
            const copyBtn = bar.querySelector('button[data-ag-cc-action="copy"]');
            const copyPill = copyBtn.querySelector('.ag-cc-copy-pill');
            const isRtl = bar.getAttribute('dir') === 'rtl';

            const barRect = bar.getBoundingClientRect();
            const metaRectBefore = meta.getBoundingClientRect();
            const chevRectBefore = chevronBtn.getBoundingClientRect();
            const copyBtnRectBefore = copyBtn.getBoundingClientRect();
            const pillRectBefore = copyPill.getBoundingClientRect();

            const metaOverflowing = meta.scrollWidth > meta.clientWidth + 1;
            const metaCs = getComputedStyle(meta);

            copyBtn.click();
            await new Promise((r) => setTimeout(r, 35));
            await new Promise((r) => requestAnimationFrame(r));

            const metaRectAfter = meta.getBoundingClientRect();
            const chevRectAfter = chevronBtn.getBoundingClientRect();
            const copyBtnRectAfter = copyBtn.getBoundingClientRect();
            const pillRectAfter = copyPill.getBoundingClientRect();

            const barCenterX = barRect.left + barRect.width / 2;
            const chevCenterX = chevRectBefore.left + chevRectBefore.width / 2;
            const centerOffsetPx = Math.abs(barCenterX - chevCenterX);

            const summaryToChevGapBefore = isRtl
              ? (metaRectBefore.left - chevRectBefore.right)
              : (chevRectBefore.left - metaRectBefore.right);
            const chevToCopyGapBefore = isRtl
              ? (chevRectBefore.left - copyBtnRectBefore.right)
              : (copyBtnRectBefore.left - chevRectBefore.right);
            const summaryToChevGapAfter = isRtl
              ? (metaRectAfter.left - chevRectAfter.right)
              : (chevRectAfter.left - metaRectAfter.right);
            const chevToCopyGapAfter = isRtl
              ? (chevRectAfter.left - copyBtnRectAfter.right)
              : (copyBtnRectAfter.left - chevRectAfter.right);

            const copyAnchorDriftPx = isRtl
              ? Math.abs(pillRectAfter.left - pillRectBefore.left)
              : Math.abs(pillRectAfter.right - pillRectBefore.right);
            const chevronShiftPx = Math.max(
              Math.abs(chevRectAfter.left - chevRectBefore.left),
              Math.abs(chevRectAfter.right - chevRectBefore.right)
            );

            matrix.push({
              width: w,
              lang,
              isRtl,
              summaryText: meta.textContent,
              barWidth: Number(barRect.width.toFixed(2)),
              summaryWidth: Number(metaRectBefore.width.toFixed(2)),
              chevronWidth: Number(chevRectBefore.width.toFixed(2)),
              chevronHeight: Number(chevRectBefore.height.toFixed(2)),
              copyBtnWidth: Number(copyBtnRectBefore.width.toFixed(2)),
              pillWidthBefore: Number(pillRectBefore.width.toFixed(2)),
              pillWidthAfter: Number(pillRectAfter.width.toFixed(2)),
              centerOffsetPx: Number(centerOffsetPx.toFixed(2)),
              summaryToChevGapBefore: Number(summaryToChevGapBefore.toFixed(2)),
              chevToCopyGapBefore: Number(chevToCopyGapBefore.toFixed(2)),
              summaryToChevGapAfter: Number(summaryToChevGapAfter.toFixed(2)),
              chevToCopyGapAfter: Number(chevToCopyGapAfter.toFixed(2)),
              copyAnchorDriftPx: Number(copyAnchorDriftPx.toFixed(2)),
              chevronShiftPx: Number(chevronShiftPx.toFixed(2)),
              metaOverflowing,
              metaTextOverflow: metaCs.textOverflow,
              metaWhiteSpace: metaCs.whiteSpace
            });
          }
        }

        await fetch('/__report__', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ result: { matrix } })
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
    '/code-block-collapse.js': {
      body: ccSrc,
      contentType: 'application/javascript; charset=utf-8'
    }
  });
  if (out.skipped) {
    t.skip('No local Chromium/Edge binary found');
    return;
  }

  const { matrix } = out.result;
  assert.equal(matrix.length, 24);

  for (const row of matrix) {
    assert.ok(
      row.summaryToChevGapBefore >= 6,
      `[${row.width}px ${row.lang}] summary-to-chevron gap before copy must be >= 6px, got ${row.summaryToChevGapBefore}px`
    );
    assert.ok(
      row.chevToCopyGapBefore >= 6,
      `[${row.width}px ${row.lang}] chevron-to-copy gap before copy must be >= 6px, got ${row.chevToCopyGapBefore}px`
    );
    assert.ok(
      row.summaryToChevGapAfter >= 6,
      `[${row.width}px ${row.lang}] summary-to-chevron gap after copy must be >= 6px, got ${row.summaryToChevGapAfter}px`
    );
    assert.ok(
      row.chevToCopyGapAfter >= 6,
      `[${row.width}px ${row.lang}] chevron-to-copy gap after copy must be >= 6px, got ${row.chevToCopyGapAfter}px`
    );
    assert.ok(
      row.copyAnchorDriftPx <= 0.5,
      `[${row.width}px ${row.lang}] copy pill anchor drifted by ${row.copyAnchorDriftPx}px`
    );
    assert.ok(
      row.chevronShiftPx <= 0.5,
      `[${row.width}px ${row.lang}] chevron shifted by ${row.chevronShiftPx}px when copy pill expanded`
    );
    assert.ok(row.chevronWidth >= 36 && row.chevronHeight >= 24, `[${row.width}px ${row.lang}] chevron hit box too small: ${row.chevronWidth}x${row.chevronHeight}`);
    assert.equal(row.metaTextOverflow, 'ellipsis');
    assert.equal(row.metaWhiteSpace, 'nowrap');

    if (row.width >= 480) {
      assert.ok(
        row.centerOffsetPx <= 2,
        `[${row.width}px ${row.lang}] wide bar chevron center offset must be <= 2px, got ${row.centerOffsetPx}px`
      );
    }
    if (row.width === 320 && (row.lang === 'de' || row.lang === 'ru' || row.lang === 'zh-CN')) {
      assert.equal(row.metaOverflowing, true, `[320px ${row.lang}] long 128-line summary should cleanly truncate with ellipsis`);
    }
  }
});

test('W51-04: Chromium E2E verifies lite mode disables mask/backdrop-filter/transitions instantaneously, preserves all interactions, and restores cleanly', async (t) => {
  const ccSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'code-block-collapse.js'), 'utf8');
  const lines38 = Array.from({ length: 38 }, (_, i) => `<div class="code-line"><span class="line-content">const liteRow_${i + 1} = ${i + 1};</span></div>`).join('');

  const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<style>
  html, body { margin: 0; padding: 20px; background: #181a1f; color: #e5e7eb; font-family: system-ui, -apple-system, "Segoe UI", sans-serif; font-size: 16px; }
  main { width: 640px; }
  pre { margin: 0; border-radius: 10px 10px 0 0; background: #20232a; }
  .code-block { padding: 8px 12px; }
  .code-line { height: 22px; line-height: 22px; font-family: Consolas, monospace; font-size: 13px; }
  [data-ag-code-collapse-bar="true"] { backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px); box-shadow: 0 6px 18px rgba(0,0,0,0.35); }
</style>
<script src="/code-block-collapse.js"></script>
</head>
<body>
  <main data-testid="conversation-view">
    <pre id="lite-pre"><div class="md-code-surface"><div class="code-block" id="lite-block">${lines38}</div></div></pre>
  </main>
  <script>
    (async () => {
      try {
        const ctrl = window.AGCodeBlockCollapse.createCodeBlockCollapseController({
          document,
          window,
          lang: 'zh-CN',
          prefs: { enabled: true, thresholdLines: 12, previewLines: 6 },
          copyText: async () => true
        });
        ctrl.start();
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

        const pre = document.getElementById('lite-pre');
        const block = document.getElementById('lite-block');
        const bar = pre.nextElementSibling;
        const toggleBtn = bar.querySelector('button[data-ag-cc-action="toggle"]');
        const chevronSvg = toggleBtn.querySelector('.ag-cc-chevron-svg');
        const copyBtn = bar.querySelector('button[data-ag-cc-action="copy"]');
        const copyPill = copyBtn.querySelector('.ag-cc-copy-pill');
        const copySvg = copyBtn.querySelector('.ag-cc-svg-copy');

        const snapVisuals = () => {
          const blockCs = getComputedStyle(block);
          const barCs = getComputedStyle(bar);
          const btnCs = getComputedStyle(toggleBtn);
          const svgCs = getComputedStyle(chevronSvg);
          const pillCs = getComputedStyle(copyPill);
          const copySvgCs = getComputedStyle(copySvg);
          return {
            maskImage: blockCs.maskImage || blockCs.webkitMaskImage || 'none',
            barBackdrop: barCs.backdropFilter || barCs.webkitBackdropFilter || 'none',
            barShadow: barCs.boxShadow,
            btnTransition: btnCs.transitionDuration,
            svgTransition: svgCs.transitionDuration,
            pillTransition: pillCs.transitionDuration,
            copySvgTransition: copySvgCs.transitionDuration,
            svgTransform: svgCs.transform
          };
        };

        const normalBefore = snapVisuals();

        document.documentElement.setAttribute('data-ag-lite-mode', 'true');
        await new Promise((r) => requestAnimationFrame(r));
        const liteAttrOn = snapVisuals();

        const collapsedH = block.getBoundingClientRect().height;
        toggleBtn.click();
        await new Promise((r) => requestAnimationFrame(r));
        const expandedStateInLite = pre.getAttribute('data-ag-code-collapsed');
        const expandedHInLite = block.getBoundingClientRect().height;
        const expandedRotInLite = toggleBtn.style.getPropertyValue('--ag-cc-chevron-rot');
        const expandedTransformInLite = getComputedStyle(chevronSvg).transform;

        toggleBtn.click();
        await new Promise((r) => requestAnimationFrame(r));
        const recollapsedStateInLite = pre.getAttribute('data-ag-code-collapsed');

        const btnRect = toggleBtn.getBoundingClientRect();
        const firePtr = (target, type, clientY) => {
          target.dispatchEvent(new PointerEvent(type, {
            bubbles: true,
            cancelable: true,
            pointerId: 41,
            button: 0,
            buttons: type === 'pointerup' ? 0 : 1,
            clientX: Math.round(btnRect.left + btnRect.width / 2),
            clientY: Math.round(clientY)
          }));
        };
        const dragDelta = Math.round((expandedHInLite - collapsedH) * 0.45);
        firePtr(toggleBtn, 'pointerdown', 240);
        firePtr(window, 'pointermove', 248);
        firePtr(window, 'pointermove', 240 + dragDelta);
        const partialMaskInLite = getComputedStyle(block).maskImage || getComputedStyle(block).webkitMaskImage || 'none';
        firePtr(window, 'pointerup', 240 + dragDelta);
        const dragPartialAttrInLite = pre.getAttribute('data-ag-code-partial');
        const dragPartialHInLite = block.getBoundingClientRect().height;

        toggleBtn.focus();
        toggleBtn.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', shiftKey: true, bubbles: true, cancelable: true }));
        const afterShiftDownHInLite = block.getBoundingClientRect().height;
        toggleBtn.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true, cancelable: true }));
        const afterHomeHInLite = block.getBoundingClientRect().height;

        copyBtn.click();
        await new Promise((r) => setTimeout(r, 30));
        const copyInLite = {
          copiedAttr: copyBtn.getAttribute('data-ag-cc-copied'),
          fadeAttr: copyBtn.getAttribute('data-ag-cc-fade'),
          pillBg: getComputedStyle(copyPill).backgroundColor,
          pillFg: getComputedStyle(copyPill).color,
          pillTransition: getComputedStyle(copyPill).transitionDuration
        };

        document.documentElement.removeAttribute('data-ag-lite-mode');
        await new Promise((r) => requestAnimationFrame(r));
        const restoredAfterAttrOff = snapVisuals();

        window.dispatchEvent(new CustomEvent('ag:lite-mode-changed', { detail: { enabled: true } }));
        await new Promise((r) => requestAnimationFrame(r));
        const liteEventOn = snapVisuals();

        window.dispatchEvent(new CustomEvent('ag:lite-mode-changed', { detail: { enabled: false } }));
        await new Promise((r) => requestAnimationFrame(r));
        const restoredAfterEventOff = snapVisuals();

        await fetch('/__report__', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            result: {
              normalBefore,
              liteAttrOn,
              collapsedH,
              expandedStateInLite,
              expandedHInLite,
              expandedRotInLite,
              expandedTransformInLite,
              recollapsedStateInLite,
              partialMaskInLite,
              dragPartialAttrInLite,
              dragPartialHInLite,
              afterShiftDownHInLite,
              afterHomeHInLite,
              copyInLite,
              restoredAfterAttrOff,
              liteEventOn,
              restoredAfterEventOff
            }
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
    '/code-block-collapse.js': {
      body: ccSrc,
      contentType: 'application/javascript; charset=utf-8'
    }
  });
  if (out.skipped) {
    t.skip('No local Chromium/Edge binary found');
    return;
  }

  const r = out.result;
  assert.ok(r.normalBefore.maskImage.includes('linear-gradient'), `Normal collapsed block must show fade mask, got ${r.normalBefore.maskImage}`);
  assert.notEqual(r.normalBefore.svgTransition, '0s');
  assert.notEqual(r.normalBefore.pillTransition, '0s');

  assert.equal(r.liteAttrOn.maskImage, 'none');
  assert.equal(r.liteAttrOn.barBackdrop, 'none');
  assert.equal(r.liteAttrOn.barShadow, 'none');
  assert.equal(r.liteAttrOn.btnTransition, '0s');
  assert.equal(r.liteAttrOn.svgTransition, '0s');
  assert.equal(r.liteAttrOn.pillTransition, '0s');
  assert.equal(r.liteAttrOn.copySvgTransition, '0s');

  assert.equal(r.expandedStateInLite, 'false');
  assert.ok(r.expandedHInLite > r.collapsedH + 300);
  assert.equal(r.expandedRotInLite, '180.0deg');
  assert.notEqual(r.expandedTransformInLite, 'none');
  assert.equal(r.recollapsedStateInLite, 'true');

  assert.equal(r.partialMaskInLite, 'none');
  assert.equal(r.dragPartialAttrInLite, 'true');
  assert.ok(r.dragPartialHInLite > r.collapsedH + 100 && r.dragPartialHInLite < r.expandedHInLite - 100);
  assert.ok(r.afterShiftDownHInLite > r.dragPartialHInLite + 120);
  assert.ok(Math.abs(r.afterHomeHInLite - r.collapsedH) <= 2);

  assert.equal(r.copyInLite.copiedAttr, 'true');
  assert.equal(r.copyInLite.fadeAttr, null);
  assert.equal(r.copyInLite.pillBg, 'rgb(46, 52, 43)');
  assert.equal(r.copyInLite.pillFg, 'rgb(127, 183, 102)');
  assert.equal(r.copyInLite.pillTransition, '0s');

  assert.ok(r.restoredAfterAttrOff.maskImage.includes('linear-gradient'));
  assert.notEqual(r.restoredAfterAttrOff.svgTransition, '0s');
  assert.notEqual(r.restoredAfterAttrOff.pillTransition, '0s');

  assert.equal(r.liteEventOn.maskImage, 'none');
  assert.equal(r.liteEventOn.barBackdrop, 'none');
  assert.equal(r.liteEventOn.svgTransition, '0s');
  assert.equal(r.liteEventOn.pillTransition, '0s');

  assert.ok(r.restoredAfterEventOff.maskImage.includes('linear-gradient'));
  assert.notEqual(r.restoredAfterEventOff.svgTransition, '0s');
});

test('W51-05: Chromium E2E verifies dark/light chevron contrast & hit area, keyboard focusability, and zero text selection on double-click or drag', async (t) => {
  const ccSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'code-block-collapse.js'), 'utf8');
  const lines26 = Array.from({ length: 26 }, (_, i) => `const themeRow_${i + 1} = "token_${i + 1}";`).join('\n');

  const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<style>
  html, body { margin: 0; padding: 20px; background: #181a1f; color: #e5e7eb; font-family: system-ui, -apple-system, "Segoe UI", sans-serif; }
  .theme-box { width: 520px; padding: 16px; border-radius: 12px; margin-bottom: 16px; }
  #dark-box { background: #20232a; color: #e5e7eb; }
  #light-box { background: #f4f6f8; color: #1e293b; }
  pre { margin: 0; padding: 10px 12px; border-radius: 10px 10px 0 0; font-family: Consolas, monospace; font-size: 13px; line-height: 20px; }
  #dark-box pre { background: #1c1f26; }
  #light-box pre { background: #ffffff; }
</style>
<script src="/code-block-collapse.js"></script>
</head>
<body>
  <main data-testid="conversation-view">
    <section id="dark-box" data-theme="dark">
      <p id="dark-prose">Surrounding selectable dark prose text above code block.</p>
      <pre id="dark-pre"><code>${lines26}</code></pre>
    </section>
    <section id="light-box" data-theme="light">
      <p id="light-prose">Surrounding selectable light prose text above code block.</p>
      <pre id="light-pre"><code>${lines26}</code></pre>
    </section>
  </main>
  <script>
    (async () => {
      try {
        const ctrl = window.AGCodeBlockCollapse.createCodeBlockCollapseController({
          document,
          window,
          lang: 'zh-CN',
          prefs: { enabled: true, thresholdLines: 12, previewLines: 6 },
          copyText: async () => true
        });
        ctrl.start();
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

        const inspectTheme = (boxId, preId) => {
          const box = document.getElementById(boxId);
          const pre = document.getElementById(preId);
          const bar = pre.nextElementSibling;
          const btn = bar.querySelector('button[data-ag-cc-action="toggle"]');
          const svg = btn.querySelector('.ag-cc-chevron-svg');
          const pathEl = svg.querySelector('path');
          const btnRect = btn.getBoundingClientRect();
          const svgRect = svg.getBoundingClientRect();
          const btnCs = getComputedStyle(btn);
          const barCs = getComputedStyle(bar);
          const boxCs = getComputedStyle(box);

          btn.focus();
          const focused = document.activeElement === btn;
          const tabIndex = btn.tabIndex;

          return {
            boxBg: boxCs.backgroundColor,
            chevronColor: btnCs.color,
            btnWidth: Number(btnRect.width.toFixed(2)),
            btnHeight: Number(btnRect.height.toFixed(2)),
            svgWidth: Number(svgRect.width.toFixed(2)),
            svgHeight: Number(svgRect.height.toFixed(2)),
            strokeWidth: pathEl ? pathEl.getAttribute('stroke-width') : null,
            touchAction: btnCs.touchAction,
            userSelect: btnCs.userSelect || btnCs.webkitUserSelect,
            barUserSelect: barCs.userSelect || barCs.webkitUserSelect,
            focused,
            tabIndex
          };
        };

        const darkInfo = inspectTheme('dark-box', 'dark-pre');
        const lightInfo = inspectTheme('light-box', 'light-pre');

        const darkPre = document.getElementById('dark-pre');
        const darkBar = darkPre.nextElementSibling;
        const darkBtn = darkBar.querySelector('button[data-ag-cc-action="toggle"]');
        const darkBtnRect = darkBtn.getBoundingClientRect();

        window.getSelection().removeAllRanges();
        const dblDownEv = new MouseEvent('mousedown', { bubbles: true, cancelable: true, detail: 2, button: 0 });
        darkBtn.dispatchEvent(dblDownEv);
        const dblDownPrevented = dblDownEv.defaultPrevented;
        const selEvent = new Event('selectstart', { bubbles: true, cancelable: true });
        darkBtn.dispatchEvent(selEvent);
        const selectStartPrevented = selEvent.defaultPrevented;
        const selectionAfterDblClick = String(window.getSelection().toString() || '');

        const cx = Math.round(darkBtnRect.left + darkBtnRect.width / 2);
        const cy = Math.round(darkBtnRect.top + darkBtnRect.height / 2);
        darkBtn.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerId: 55, button: 0, buttons: 1, clientX: cx, clientY: cy }));
        window.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, cancelable: true, pointerId: 55, button: 0, buttons: 1, clientX: cx, clientY: cy + 12 }));
        window.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, cancelable: true, pointerId: 55, button: 0, buttons: 1, clientX: cx, clientY: cy + 120 }));
        const htmlUserSelectWhileDragging = getComputedStyle(document.documentElement).userSelect || getComputedStyle(document.documentElement).webkitUserSelect;
        window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, pointerId: 55, button: 0, buttons: 0, clientX: cx, clientY: cy + 120 }));
        const selectionAfterDrag = String(window.getSelection().toString() || '');

        await fetch('/__report__', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            result: {
              darkInfo,
              lightInfo,
              dblDownPrevented,
              selectStartPrevented,
              selectionAfterDblClick,
              htmlUserSelectWhileDragging,
              selectionAfterDrag
            }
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
    '/code-block-collapse.js': {
      body: ccSrc,
      contentType: 'application/javascript; charset=utf-8'
    }
  });
  if (out.skipped) {
    t.skip('No local Chromium/Edge binary found');
    return;
  }

  const r = out.result;
  const darkContrast = computeContrastRatio(r.darkInfo.chevronColor, r.darkInfo.boxBg);
  const lightContrast = computeContrastRatio(r.lightInfo.chevronColor, r.lightInfo.boxBg);

  assert.ok(darkContrast >= 7.0, `Dark theme chevron contrast must be >= 7.0, got ${darkContrast.toFixed(2)} (${r.darkInfo.chevronColor} on ${r.darkInfo.boxBg})`);
  assert.ok(lightContrast >= 7.0, `Light theme chevron contrast must be >= 7.0, got ${lightContrast.toFixed(2)} (${r.lightInfo.chevronColor} on ${r.lightInfo.boxBg})`);
  assert.notEqual(r.darkInfo.chevronColor, r.lightInfo.chevronColor, 'Dark and light themes must use distinct calibrated chevron colors');

  for (const [label, info] of [['dark', r.darkInfo], ['light', r.lightInfo]]) {
    assert.ok(info.btnWidth >= 36 && info.btnHeight >= 24, `${label} chevron hit area too small: ${info.btnWidth}x${info.btnHeight}`);
    assert.ok(info.svgWidth >= 14 && info.svgHeight >= 14, `${label} chevron SVG too small: ${info.svgWidth}x${info.svgHeight}`);
    assert.equal(info.strokeWidth, '2');
    assert.equal(info.touchAction, 'none');
    assert.equal(info.userSelect, 'none');
    assert.equal(info.barUserSelect, 'none');
    assert.equal(info.focused, true);
    assert.equal(info.tabIndex, 0);
  }

  assert.equal(r.dblDownPrevented, true);
  assert.equal(r.selectStartPrevented, true);
  assert.equal(r.selectionAfterDblClick, '');
  assert.equal(r.htmlUserSelectWhileDragging, 'none');
  assert.equal(r.selectionAfterDrag, '');
});
