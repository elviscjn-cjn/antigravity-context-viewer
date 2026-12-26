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

function countJsAndEmbeddedComments(src) {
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

  let count = 0;
  let i = 0;
  const len = src.length;
  let prevTokenType = 'start';
  let prevWord = '';
  const templateBraceStack = [];

  const regexPrefixWords = new Set([
    'return', 'throw', 'case', 'delete', 'void', 'typeof',
    'instanceof', 'in', 'of', 'new', 'yield', 'await', 'else', 'do'
  ]);

  const canStartRegex = () => {
    if (prevTokenType === 'start' || prevTokenType === 'punct') return true;
    if (prevTokenType === 'word' && regexPrefixWords.has(prevWord)) return true;
    return false;
  };

  const htmlOpenSeq = String.fromCharCode(60, 33, 45, 45);
  const cssOpenSeq = String.fromCharCode(47, 42);
  const cssCloseSeq = String.fromCharCode(42, 47);

  const countEmbeddedMarkupComments = (chunk) => {
    let localHits = 0;
    let pos = 0;
    while (pos < chunk.length) {
      const hIdx = chunk.indexOf(htmlOpenSeq, pos);
      if (hIdx === -1) break;
      localHits += 1;
      pos = hIdx + 4;
    }
    pos = 0;
    while (pos < chunk.length) {
      const cIdx = chunk.indexOf(cssOpenSeq, pos);
      if (cIdx === -1) break;
      const endIdx = chunk.indexOf(cssCloseSeq, cIdx + 2);
      localHits += 1;
      pos = endIdx === -1 ? chunk.length : endIdx + 2;
    }
    return localHits;
  };

  const readTemplateContent = () => {
    let chunkStart = i;
    while (i < len) {
      const code = src.charCodeAt(i);
      if (code === BACKSLASH) {
        i += 2;
        continue;
      }
      if (code === BACKTICK) {
        count += countEmbeddedMarkupComments(src.slice(chunkStart, i));
        i += 1;
        prevTokenType = 'value';
        prevWord = '';
        return;
      }
      if (code === DOLLAR && i + 1 < len && src.charCodeAt(i + 1) === LBRACE) {
        count += countEmbeddedMarkupComments(src.slice(chunkStart, i));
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

    if (c === 32 || c === 9 || c === 13 || c === NEWLINE) {
      i += 1;
      continue;
    }

    if (c === SQUOTE || c === DQUOTE) {
      const quote = c;
      i += 1;
      while (i < len) {
        const sc = src.charCodeAt(i);
        if (sc === BACKSLASH) {
          i += 2;
          continue;
        }
        i += 1;
        if (sc === quote) break;
      }
      prevTokenType = 'value';
      prevWord = '';
      continue;
    }

    if (c === BACKTICK) {
      i += 1;
      readTemplateContent();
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
        readTemplateContent();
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
        count += 1;
        i += 2;
        while (i < len && src.charCodeAt(i) !== NEWLINE) i += 1;
        continue;
      }
      if (next === STAR) {
        count += 1;
        i += 2;
        while (i + 1 < len && !(src.charCodeAt(i) === STAR && src.charCodeAt(i + 1) === SLASH)) {
          i += 1;
        }
        i += 2;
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
    if (ch === ')' || ch === ']') {
      prevTokenType = 'close';
    } else {
      prevTokenType = 'punct';
    }
    prevWord = '';
  }

  return count;
}

function createMockInteractiveDom() {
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
      scrollHeight: 0,
      clientHeight: 0,
      style: new Proxy(styleStore, {
        get(target, prop) {
          if (prop === 'setProperty') {
            return (k, v) => { target[k] = String(v); };
          }
          if (prop === 'getPropertyValue') {
            return (k) => target[k] || '';
          }
          if (prop === 'removeProperty') {
            return (k) => { delete target[k]; };
          }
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
        this._textWriteCount = (this._textWriteCount || 0) + 1;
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
        for (const fn of arr) {
          fn(ev);
        }
        return !ev.defaultPrevented;
      },
      click() {
        const ev = {
          type: 'click',
          defaultPrevented: false,
          preventDefault() { this.defaultPrevented = true; },
          stopPropagation() {}
        };
        this.dispatchEvent(ev);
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

  const docListeners = new Map();
  const winListeners = new Map();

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
    }
  };
  doc.documentElement = makeNode('html');
  doc.head = makeNode('head');
  doc.body = makeNode('body');

  const win = {
    screenX: 100,
    screenY: 100,
    PointerEvent: function MockPointerEvent() {},
    location: { pathname: '/c/conv-w43', href: 'http://127.0.0.1/c/conv-w43' },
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

function makeKeyEv(key, opts = {}) {
  return {
    type: 'keydown',
    key,
    altKey: Boolean(opts.altKey),
    shiftKey: Boolean(opts.shiftKey),
    ctrlKey: Boolean(opts.ctrlKey),
    metaKey: Boolean(opts.metaKey),
    defaultPrevented: false,
    propagationStopped: false,
    preventDefault() {
      this.defaultPrevented = true;
    },
    stopPropagation() {
      this.propagationStopped = true;
    }
  };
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

async function runBrowserAssertion(htmlContent, assets) {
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
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-w43-collapse-e2e-'));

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
    errorPayload = 'Browser E2E timed out after 18s';
    resolveDone();
  }, 18000);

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

test('W43-01: zero ordinary comments across code-block-collapse.js and W43 test file', () => {
  const collapseSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'code-block-collapse.js'), 'utf8');
  const selfSrc = fs.readFileSync(__filename, 'utf8');
  assert.equal(countJsAndEmbeddedComments(collapseSrc), 0, 'src/renderer/code-block-collapse.js must have 0 ordinary comments');
  assert.equal(countJsAndEmbeddedComments(selfSrc), 0, 'W43 test file must have 0 ordinary comments');
});

test('W43-02: keyboard progressive height stepping (ArrowDown/Up, Alt+Arrow, Shift+Arrow, Home, End), scroll prevention, and aria-expanded sync', () => {
  const { doc, win } = createMockInteractiveDom();
  const chat = doc.createElement('main');
  chat.setAttribute('data-testid', 'conversation-view');
  doc.body.appendChild(chat);

  const pre = doc.createElement('pre');
  const code = doc.createElement('code');
  code.textContent = Array.from({ length: 42 }, (_, i) => `const row_${i + 1} = ${i + 1};`).join('\n');
  pre.appendChild(code);
  chat.appendChild(pre);

  const ctrl = collapseMod.createCodeBlockCollapseController({
    document: doc,
    window: win,
    lang: 'zh-CN',
    prefs: { enabled: true, thresholdLines: 12, previewLines: 6 }
  });
  ctrl.start();

  const bar = pre.nextElementSibling;
  const meta = bar.querySelector('.ag-cc-meta');
  const toggleBtn = bar.querySelector('button[data-ag-cc-action="toggle"]');
  assert.ok(bar && meta && toggleBtn);
  assert.equal(toggleBtn.getAttribute('aria-expanded'), 'false');
  assert.equal(toggleBtn.style.getPropertyValue('--ag-cc-chevron-rot'), '0.0deg');

  const ctrlArrow = makeKeyEv('ArrowDown', { ctrlKey: true });
  toggleBtn.dispatchEvent(ctrlArrow);
  assert.equal(ctrlArrow.defaultPrevented, false, 'Ctrl+ArrowDown system shortcut must not be hijacked');
  assert.equal(pre.getAttribute('data-ag-code-partial'), null);

  const stepDown1 = makeKeyEv('ArrowDown');
  toggleBtn.dispatchEvent(stepDown1);
  assert.equal(stepDown1.defaultPrevented, true, 'Focused ArrowDown must preventDefault to avoid page scroll');
  assert.equal(pre.getAttribute('data-ag-code-collapsed'), 'true');
  assert.equal(pre.getAttribute('data-ag-code-partial'), 'true');
  assert.equal(toggleBtn.getAttribute('aria-expanded'), 'false');
  assert.equal(toggleBtn.style.getPropertyValue('--ag-cc-chevron-rot'), '0.0deg');
  const hAfterStep1 = parseFloat(pre.style.getPropertyValue('--ag-cc-dynamic-max-h'));
  assert.ok(hAfterStep1 > 150, `Expected stepped height > 150, got ${hAfterStep1}`);

  const altStepDown2 = makeKeyEv('ArrowDown', { altKey: true });
  toggleBtn.dispatchEvent(altStepDown2);
  assert.equal(altStepDown2.defaultPrevented, true);
  const hAfterStep2 = parseFloat(pre.style.getPropertyValue('--ag-cc-dynamic-max-h'));
  const singleDelta = hAfterStep2 - hAfterStep1;
  assert.ok(singleDelta >= 45, `Expected ~3 lines step delta, got ${singleDelta}`);

  const shiftStepDown = makeKeyEv('ArrowDown', { shiftKey: true });
  toggleBtn.dispatchEvent(shiftStepDown);
  assert.equal(shiftStepDown.defaultPrevented, true);
  const hAfterShift = parseFloat(pre.style.getPropertyValue('--ag-cc-dynamic-max-h'));
  const fastDelta = hAfterShift - hAfterStep2;
  assert.ok(fastDelta > singleDelta * 2, `Shift+ArrowDown (${fastDelta}px) must step roughly 8/3x faster than ArrowDown (${singleDelta}px)`);

  for (let k = 0; k < 5; k += 1) {
    toggleBtn.dispatchEvent(makeKeyEv('ArrowDown', { shiftKey: true }));
  }
  assert.equal(pre.getAttribute('data-ag-code-collapsed'), 'false', 'Stepping past snap ratio must lock into full expanded state');
  assert.equal(pre.getAttribute('data-ag-code-partial'), null);
  assert.equal(toggleBtn.getAttribute('aria-expanded'), 'true');
  assert.equal(toggleBtn.style.getPropertyValue('--ag-cc-chevron-rot'), '180.0deg');
  assert.ok(meta.textContent.includes('42') && !meta.textContent.includes('隐藏'));

  const stepUpFromFull = makeKeyEv('ArrowUp', { altKey: true });
  toggleBtn.dispatchEvent(stepUpFromFull);
  assert.equal(stepUpFromFull.defaultPrevented, true);
  assert.equal(pre.getAttribute('data-ag-code-collapsed'), 'true', 'ArrowUp from expanded state must step smoothly into partial stop without snapping back to expanded');
  assert.equal(pre.getAttribute('data-ag-code-partial'), 'true');
  assert.equal(toggleBtn.getAttribute('aria-expanded'), 'false');
  assert.equal(toggleBtn.style.getPropertyValue('--ag-cc-chevron-rot'), '0.0deg');

  const homeEv = makeKeyEv('Home');
  toggleBtn.dispatchEvent(homeEv);
  assert.equal(homeEv.defaultPrevented, true);
  assert.equal(pre.getAttribute('data-ag-code-collapsed'), 'true');
  assert.equal(pre.getAttribute('data-ag-code-partial'), null);
  assert.equal(pre.getAttribute('data-ag-code-user-state'), 'collapsed');
  assert.equal(toggleBtn.getAttribute('aria-expanded'), 'false');
  assert.equal(toggleBtn.style.getPropertyValue('--ag-cc-chevron-rot'), '0.0deg');

  const endEv = makeKeyEv('End');
  toggleBtn.dispatchEvent(endEv);
  assert.equal(endEv.defaultPrevented, true);
  assert.equal(pre.getAttribute('data-ag-code-collapsed'), 'false');
  assert.equal(pre.getAttribute('data-ag-code-partial'), null);
  assert.equal(pre.getAttribute('data-ag-code-user-state'), 'expanded');
  assert.equal(toggleBtn.getAttribute('aria-expanded'), 'true');
  assert.equal(toggleBtn.style.getPropertyValue('--ag-cc-chevron-rot'), '180.0deg');

  ctrl.dispose();
});

test('W43-03: AI streaming growth stability across threshold/copied-pill/expanded/partial/dragging states and safe pointercancel/blur/visibilitychange convergence', async () => {
  const { doc, win } = createMockInteractiveDom();
  const chat = doc.createElement('main');
  chat.setAttribute('data-testid', 'conversation-view');
  doc.body.appendChild(chat);

  const pre = doc.createElement('pre');
  const code = doc.createElement('code');
  const buildLines = (n) => Array.from({ length: n }, (_, i) => `const streamToken_${i + 1} = "${i + 1}";`).join('\n');
  code.textContent = buildLines(7);
  pre.appendChild(code);
  chat.appendChild(pre);

  let copiedPayloads = [];
  const ctrl = collapseMod.createCodeBlockCollapseController({
    document: doc,
    window: win,
    lang: 'en',
    prefs: { enabled: true, thresholdLines: 12, previewLines: 6 },
    copyText: async (txt) => {
      copiedPayloads.push(txt);
      return true;
    }
  });
  ctrl.start();

  assert.equal(pre.nextElementSibling, null, 'Below threshold (7 lines) must not attach collapse bar yet');

  code.textContent = buildLines(20);
  ctrl.scanOnce();
  const initialBar = pre.nextElementSibling;
  assert.ok(initialBar && initialBar.getAttribute('data-ag-code-collapse-bar') === 'true');
  const meta = initialBar.querySelector('.ag-cc-meta');
  const toggleBtn = initialBar.querySelector('button[data-ag-cc-action="toggle"]');
  const copyBtn = initialBar.querySelector('button[data-ag-cc-action="copy"]');
  const copyLabelEl = copyBtn.querySelector('.ag-cc-copy-label');
  assert.ok(meta.textContent.includes('20') && meta.textContent.includes('14'));

  copyBtn.click();
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(copyBtn.getAttribute('data-ag-cc-copied'), 'true');
  assert.equal(copyBtn.getAttribute('data-ag-cc-fade'), 'in');
  assert.equal(copyLabelEl.textContent, 'Copied');
  const labelWritesBeforeStream = copyLabelEl._textWriteCount;

  code.textContent = buildLines(48);
  ctrl.scanOnce();
  code.textContent = buildLines(80);
  ctrl.scanOnce();

  assert.equal(pre.nextElementSibling, initialBar, 'Collapse bar DOM must be updated in-place without recreation');
  assert.equal(copyBtn.getAttribute('data-ag-cc-copied'), 'true', 'Active Copied green pill state must never be interrupted by streaming growth');
  assert.equal(copyBtn.getAttribute('data-ag-cc-fade'), 'in');
  assert.equal(copyLabelEl.textContent, 'Copied');
  assert.equal(copyLabelEl._textWriteCount, labelWritesBeforeStream, 'Copied label node must not be redundantly rewritten during streaming updates');
  assert.ok(meta.textContent.includes('80') && meta.textContent.includes('74'));

  toggleBtn.dispatchEvent(makeKeyEv('ArrowDown', { shiftKey: true }));
  assert.equal(pre.getAttribute('data-ag-code-partial'), 'true');
  const lockedPartialMaxH = pre.style.getPropertyValue('--ag-cc-dynamic-max-h');
  const partialProgressAt80 = Number(pre.getAttribute('data-ag-code-progress'));

  code.textContent = buildLines(120);
  ctrl.scanOnce();
  assert.equal(pre.getAttribute('data-ag-code-partial'), 'true', 'Partial stop must be preserved when streaming appends lines');
  assert.equal(pre.style.getPropertyValue('--ag-cc-dynamic-max-h'), lockedPartialMaxH, 'User partial pixel height must stay locked during streaming');
  const partialProgressAt120 = Number(pre.getAttribute('data-ag-code-progress'));
  assert.ok(partialProgressAt120 < partialProgressAt80, 'Progress ratio must smoothly adjust as total lines grow behind locked viewport');
  assert.ok(meta.textContent.includes('120'));

  toggleBtn.click();
  assert.equal(pre.getAttribute('data-ag-code-collapsed'), 'false');
  assert.equal(pre.getAttribute('data-ag-code-user-state'), 'expanded');
  code.textContent = buildLines(150);
  ctrl.scanOnce();
  assert.equal(pre.getAttribute('data-ag-code-collapsed'), 'false', 'Manually expanded state must hold while streaming grows');
  assert.equal(toggleBtn.getAttribute('aria-expanded'), 'true');
  assert.ok(meta.textContent.includes('150') && !meta.textContent.includes('hidden'));

  toggleBtn.click();
  assert.equal(pre.getAttribute('data-ag-code-collapsed'), 'true');

  code.textContent = buildLines(30);
  ctrl.scanOnce();

  toggleBtn.dispatchEvent({ type: 'pointerdown', button: 0, pointerId: 11, clientY: 200 });
  win.dispatchEvent({ type: 'pointermove', pointerId: 11, clientY: 212, preventDefault() {} });
  win.dispatchEvent({ type: 'pointermove', pointerId: 11, clientY: 360, preventDefault() {} });
  assert.equal(pre.getAttribute('data-ag-code-dragging'), 'true');
  assert.ok(String(initialBar.className).includes('ag-cc-dragging'));
  assert.equal(doc.documentElement.getAttribute('data-ag-cc-global-dragging'), 'true');
  assert.equal(doc.body.style.cursor, 'ns-resize');
  const midDragMaxH = pre.style.getPropertyValue('--ag-cc-dynamic-max-h');

  code.textContent = buildLines(75);
  ctrl.scanOnce();
  assert.equal(pre.getAttribute('data-ag-code-dragging'), 'true', 'Streaming DOM update must not abort active drag gesture');
  assert.equal(pre.style.getPropertyValue('--ag-cc-dynamic-max-h'), midDragMaxH, 'Streaming DOM update must not reset active drag maxHeight');
  assert.ok(meta.textContent.includes('75'), 'Summary line count must update smoothly while dragging');

  win.dispatchEvent({ type: 'pointercancel', pointerId: 11 });
  assert.equal(pre.getAttribute('data-ag-code-dragging'), null);
  assert.ok(!String(initialBar.className).includes('ag-cc-dragging'));
  assert.equal(doc.documentElement.getAttribute('data-ag-cc-global-dragging'), null);
  assert.notEqual(doc.body.style.cursor, 'ns-resize');
  assert.equal(pre.getAttribute('data-ag-code-partial'), 'true', 'pointercancel mid-drag must safely converge to partial stop');
  assert.equal(win.listenerCount('pointermove'), 0, 'pointermove listener must be removed after pointercancel');

  const settledAfterCancelH = pre.style.getPropertyValue('--ag-cc-dynamic-max-h');
  win.dispatchEvent({ type: 'pointermove', pointerId: 11, clientY: 600, preventDefault() {} });
  assert.equal(pre.style.getPropertyValue('--ag-cc-dynamic-max-h'), settledAfterCancelH);

  toggleBtn.dispatchEvent({ type: 'pointerdown', button: 0, pointerId: 12, clientY: 300 });
  win.dispatchEvent({ type: 'pointermove', pointerId: 12, clientY: 315, preventDefault() {} });
  win.dispatchEvent({ type: 'pointermove', pointerId: 12, clientY: 2200, preventDefault() {} });
  assert.equal(pre.getAttribute('data-ag-code-dragging'), 'true');
  win.dispatchEvent({ type: 'blur' });
  assert.equal(pre.getAttribute('data-ag-code-dragging'), null);
  assert.equal(doc.documentElement.getAttribute('data-ag-cc-global-dragging'), null);
  assert.notEqual(doc.body.style.cursor, 'ns-resize');
  assert.equal(pre.getAttribute('data-ag-code-collapsed'), 'false', 'window.blur near full extension must snap cleanly to expanded');
  assert.equal(win.listenerCount('pointermove'), 0);

  toggleBtn.dispatchEvent({ type: 'pointerdown', button: 0, pointerId: 13, clientY: 600 });
  win.dispatchEvent({ type: 'pointermove', pointerId: 13, clientY: 585, preventDefault() {} });
  win.dispatchEvent({ type: 'pointermove', pointerId: 13, clientY: 420, preventDefault() {} });
  assert.equal(pre.getAttribute('data-ag-code-dragging'), 'true');
  doc.hidden = true;
  doc.visibilityState = 'hidden';
  doc.dispatchEvent({ type: 'visibilitychange' });
  assert.equal(pre.getAttribute('data-ag-code-dragging'), null);
  assert.ok(!String(initialBar.className).includes('ag-cc-dragging'));
  assert.equal(doc.documentElement.getAttribute('data-ag-cc-global-dragging'), null);
  assert.notEqual(doc.body.style.cursor, 'ns-resize');
  assert.equal(pre.getAttribute('data-ag-code-partial'), 'true', 'visibilitychange mid-drag must converge cleanly to partial stop');
  assert.equal(win.listenerCount('pointermove'), 0);

  ctrl.dispose();
});

test('W43-04: Chromium E2E verifies keyboard stepping, scroll prevention, live AI streaming stability with Copied green pill & active drag, and pointercancel/blur/visibilitychange recovery', async (t) => {
  const ccSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'code-block-collapse.js'), 'utf8');
  const lines40 = Array.from({ length: 40 }, (_, i) => `<div class="code-line"><span class="line-content">const kbdRow_${i + 1} = "val_${i + 1}";</span></div>`).join('');
  const streamInit6 = Array.from({ length: 6 }, (_, i) => `const initChunk_${i + 1} = ${i + 1};`).join('\n');

  const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<style>
  html, body { margin: 0; padding: 0; background: #181a1f; color: #e5e7eb; font-family: system-ui, -apple-system, "Segoe UI", sans-serif; font-size: 16px; }
  #scroll-stage { height: 420px; overflow-y: auto; padding: 24px; box-sizing: border-box; }
  main { width: 680px; padding-bottom: 900px; }
  pre { margin: 0; border-radius: 10px 10px 0 0; background: #20232a; }
  #stream-pre { padding: 10px 12px; font-family: Consolas, monospace; font-size: 13px; line-height: 20px; margin-top: 24px; }
  .md-code-surface { display: flex; flex-direction: column; }
  .code-hdr { padding: 8px 12px; border-bottom: 1px solid rgba(255,255,255,0.08); font-size: 12px; color: #9ca3af; }
  .code-block { padding: 8px 12px; }
  .code-line { height: 22px; line-height: 22px; font-family: Consolas, monospace; font-size: 13px; }
</style>
<script src="/code-block-collapse.js"></script>
</head>
<body>
  <div id="scroll-stage">
    <main data-testid="conversation-view">
      <pre id="kbd-pre"><div class="md-code-surface"><div class="code-hdr">ts</div><div class="code-block" id="kbd-block">${lines40}</div></div></pre>
      <pre id="stream-pre"><code id="stream-code">${streamInit6}</code></pre>
    </main>
  </div>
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
        await new Promise((r) => requestAnimationFrame(r));

        const stage = document.getElementById('scroll-stage');
        const kbdPre = document.getElementById('kbd-pre');
        const kbdBlock = document.getElementById('kbd-block');
        const kbdBar = kbdPre.nextElementSibling;
        const kbdMeta = kbdBar.querySelector('.ag-cc-meta');
        const kbdToggle = kbdBar.querySelector('button[data-ag-cc-action="toggle"]');

        const barRect = kbdBar.getBoundingClientRect();
        const btnRect = kbdToggle.getBoundingClientRect();
        const centerOffsetPx = Math.abs((barRect.left + barRect.width / 2) - (btnRect.left + btnRect.width / 2));

        stage.scrollTop = 40;
        const scrollBeforeKeys = stage.scrollTop;
        kbdToggle.focus();

        const sendKey = (key, mods = {}) => {
          const ev = new KeyboardEvent('keydown', {
            key,
            bubbles: true,
            cancelable: true,
            altKey: Boolean(mods.altKey),
            shiftKey: Boolean(mods.shiftKey)
          });
          const notCancelled = kbdToggle.dispatchEvent(ev);
          return { defaultPrevented: ev.defaultPrevented || !notCancelled };
        };

        const h0 = kbdBlock.getBoundingClientRect().height;
        const summary0 = kbdMeta.textContent;

        const k1 = sendKey('ArrowDown');
        const h1 = kbdBlock.getBoundingClientRect().height;
        const summary1 = kbdMeta.textContent;
        const rot1 = kbdToggle.style.getPropertyValue('--ag-cc-chevron-rot');
        const aria1 = kbdToggle.getAttribute('aria-expanded');

        const k2 = sendKey('ArrowDown', { altKey: true });
        const h2 = kbdBlock.getBoundingClientRect().height;

        const k3 = sendKey('ArrowDown', { shiftKey: true });
        const h3 = kbdBlock.getBoundingClientRect().height;

        for (let i = 0; i < 6; i += 1) {
          sendKey('ArrowDown', { shiftKey: true });
        }
        const hFullByKey = kbdBlock.getBoundingClientRect().height;
        const ariaFullByKey = kbdToggle.getAttribute('aria-expanded');
        const rotFullByKey = kbdToggle.style.getPropertyValue('--ag-cc-chevron-rot');
        const stateFullByKey = kbdPre.getAttribute('data-ag-code-collapsed');

        const kUp = sendKey('ArrowUp', { altKey: true });
        const hAfterUp = kbdBlock.getBoundingClientRect().height;
        const ariaAfterUp = kbdToggle.getAttribute('aria-expanded');
        const rotAfterUp = kbdToggle.style.getPropertyValue('--ag-cc-chevron-rot');
        const partialAfterUp = kbdPre.getAttribute('data-ag-code-partial');

        const kHome = sendKey('Home');
        const hAfterHome = kbdBlock.getBoundingClientRect().height;
        const ariaAfterHome = kbdToggle.getAttribute('aria-expanded');
        const partialAfterHome = kbdPre.getAttribute('data-ag-code-partial');

        const kEnd = sendKey('End');
        const hAfterEnd = kbdBlock.getBoundingClientRect().height;
        const ariaAfterEnd = kbdToggle.getAttribute('aria-expanded');
        const rotAfterEnd = kbdToggle.style.getPropertyValue('--ag-cc-chevron-rot');
        const scrollAfterKeys = stage.scrollTop;

        sendKey('Home');

        const streamPre = document.getElementById('stream-pre');
        const streamCode = document.getElementById('stream-code');
        const hadBarAt6Lines = Boolean(streamPre.nextElementSibling && streamPre.nextElementSibling.getAttribute('data-ag-code-collapse-bar') === 'true');

        const makeStreamText = (n) => Array.from({ length: n }, (_, i) => 'const liveToken_' + (i + 1) + ' = ' + (i + 1) + ';').join('\\n');
        streamCode.textContent = makeStreamText(20);
        await new Promise((r) => setTimeout(r, 640));
        await new Promise((r) => requestAnimationFrame(r));

        const streamBar = streamPre.nextElementSibling;
        const streamMeta = streamBar.querySelector('.ag-cc-meta');
        const streamToggle = streamBar.querySelector('button[data-ag-cc-action="toggle"]');
        const streamCopy = streamBar.querySelector('button[data-ag-cc-action="copy"]');
        const streamPill = streamCopy.querySelector('.ag-cc-copy-pill');

        streamToggle.focus();
        streamCopy.click();
        await new Promise((r) => setTimeout(r, 210));
        const pillBgBeforeStream = getComputedStyle(streamPill).backgroundColor;
        const pillFgBeforeStream = getComputedStyle(streamPill).color;

        streamCode.textContent = makeStreamText(52);
        await new Promise((r) => setTimeout(r, 620));
        await new Promise((r) => requestAnimationFrame(r));

        const sameBarAfterStream = streamPre.nextElementSibling === streamBar;
        const focusKeptDuringStream = document.activeElement === streamToggle;
        const copiedAttrDuringStream = streamCopy.getAttribute('data-ag-cc-copied');
        const pillBgDuringStream = getComputedStyle(streamPill).backgroundColor;
        const pillFgDuringStream = getComputedStyle(streamPill).color;
        const streamMetaAt52 = streamMeta.textContent;

        streamToggle.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', shiftKey: true, bubbles: true, cancelable: true }));
        const partialLockedRectH = streamPre.getBoundingClientRect().height;
        const metaPartialAt52 = streamMeta.textContent;

        streamCode.textContent = makeStreamText(85);
        ctrl.scanOnce();
        await new Promise((r) => requestAnimationFrame(r));
        const partialRectHAt85 = streamPre.getBoundingClientRect().height;
        const metaPartialAt85 = streamMeta.textContent;

        streamToggle.click();
        const expandedRectHAt85 = streamPre.getBoundingClientRect().height;
        streamCode.textContent = makeStreamText(100);
        ctrl.scanOnce();
        await new Promise((r) => requestAnimationFrame(r));
        const expandedRectHAt100 = streamPre.getBoundingClientRect().height;
        const expandedHeldAt100 = streamPre.getAttribute('data-ag-code-collapsed') === 'false';

        const firePtr = (target, type, clientY, pointerId = 21) => {
          const ev = new PointerEvent(type, {
            bubbles: true,
            cancelable: true,
            pointerId,
            button: 0,
            buttons: (type === 'pointerup' || type === 'pointercancel') ? 0 : 1,
            clientX: Math.round(btnRect.left + btnRect.width / 2),
            clientY: Math.round(clientY)
          });
          target.dispatchEvent(ev);
        };

        firePtr(kbdToggle, 'pointerdown', 300, 31);
        firePtr(window, 'pointermove', 310, 31);
        firePtr(window, 'pointermove', 520, 31);
        const cursorWhileDragging = getComputedStyle(document.body).cursor;
        const barHasDragClassWhileDragging = kbdBar.classList.contains('ag-cc-dragging');
        const heightMidDragBeforeStream = kbdBlock.getBoundingClientRect().height;

        for (let extra = 41; extra <= 60; extra += 1) {
          const d = document.createElement('div');
          d.className = 'code-line';
          d.innerHTML = '<span class="line-content">const appended_' + extra + ' = true;</span>';
          kbdBlock.appendChild(d);
        }
        ctrl.scanOnce();
        const heightMidDragAfterStream = kbdBlock.getBoundingClientRect().height;
        const summaryMidDragAfterStream = kbdMeta.textContent;

        firePtr(window, 'pointercancel', 520, 31);
        kbdToggle.click();
        const cursorAfterCancel = getComputedStyle(document.body).cursor;
        const barHasDragClassAfterCancel = kbdBar.classList.contains('ag-cc-dragging');
        const globalAttrAfterCancel = document.documentElement.getAttribute('data-ag-cc-global-dragging');
        const partialAfterCancel = kbdPre.getAttribute('data-ag-code-partial');
        const settledHAfterCancel = kbdBlock.getBoundingClientRect().height;

        firePtr(window, 'pointermove', 760, 31);
        const heightAfterPostCancelMove = kbdBlock.getBoundingClientRect().height;

        firePtr(kbdToggle, 'pointerdown', 400, 32);
        firePtr(window, 'pointermove', 412, 32);
        firePtr(window, 'pointermove', 540, 32);
        const cursorDuringSecondDrag = getComputedStyle(document.body).cursor;
        window.dispatchEvent(new Event('blur'));
        const cursorAfterBlur = getComputedStyle(document.body).cursor;
        const draggingAttrAfterBlur = kbdPre.getAttribute('data-ag-code-dragging');
        const partialAfterBlur = kbdPre.getAttribute('data-ag-code-partial');

        firePtr(kbdToggle, 'pointerdown', 420, 33);
        firePtr(window, 'pointermove', 432, 33);
        firePtr(window, 'pointermove', 510, 33);
        const cursorDuringThirdDrag = getComputedStyle(document.body).cursor;
        document.dispatchEvent(new Event('visibilitychange'));
        const cursorAfterVisChange = getComputedStyle(document.body).cursor;
        const draggingAttrAfterVisChange = kbdPre.getAttribute('data-ag-code-dragging');
        const barDragClassAfterVisChange = kbdBar.classList.contains('ag-cc-dragging');
        const partialAfterVisChange = kbdPre.getAttribute('data-ag-code-partial');

        await fetch('/__report__', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            result: {
              centerOffsetPx,
              scrollBeforeKeys,
              scrollAfterKeys,
              k1Prevented: k1.defaultPrevented,
              k2Prevented: k2.defaultPrevented,
              k3Prevented: k3.defaultPrevented,
              kUpPrevented: kUp.defaultPrevented,
              kHomePrevented: kHome.defaultPrevented,
              kEndPrevented: kEnd.defaultPrevented,
              h0,
              h1,
              h2,
              h3,
              summary0,
              summary1,
              rot1,
              aria1,
              hFullByKey,
              ariaFullByKey,
              rotFullByKey,
              stateFullByKey,
              hAfterUp,
              ariaAfterUp,
              rotAfterUp,
              partialAfterUp,
              hAfterHome,
              ariaAfterHome,
              partialAfterHome,
              hAfterEnd,
              ariaAfterEnd,
              rotAfterEnd,
              hadBarAt6Lines,
              sameBarAfterStream,
              focusKeptDuringStream,
              copiedAttrDuringStream,
              pillBgBeforeStream,
              pillFgBeforeStream,
              pillBgDuringStream,
              pillFgDuringStream,
              streamMetaAt52,
              partialLockedRectH,
              partialRectHAt85,
              metaPartialAt52,
              metaPartialAt85,
              expandedRectHAt85,
              expandedRectHAt100,
              expandedHeldAt100,
              cursorWhileDragging,
              barHasDragClassWhileDragging,
              heightMidDragBeforeStream,
              heightMidDragAfterStream,
              summaryMidDragAfterStream,
              cursorAfterCancel,
              barHasDragClassAfterCancel,
              globalAttrAfterCancel,
              partialAfterCancel,
              settledHAfterCancel,
              heightAfterPostCancelMove,
              cursorDuringSecondDrag,
              cursorAfterBlur,
              draggingAttrAfterBlur,
              partialAfterBlur,
              cursorDuringThirdDrag,
              cursorAfterVisChange,
              draggingAttrAfterVisChange,
              barDragClassAfterVisChange,
              partialAfterVisChange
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
  assert.ok(r.centerOffsetPx <= 1.5, `Chevron must stay horizontally centered, offset=${r.centerOffsetPx}`);
  assert.equal(r.k1Prevented, true);
  assert.equal(r.k2Prevented, true);
  assert.equal(r.k3Prevented, true);
  assert.equal(r.kUpPrevented, true);
  assert.equal(r.kHomePrevented, true);
  assert.equal(r.kEndPrevented, true);
  assert.equal(r.scrollAfterKeys, r.scrollBeforeKeys, 'Keyboard stepping on chevron must not scroll outer viewport');

  const step1Delta = r.h1 - r.h0;
  const step2Delta = r.h2 - r.h1;
  const shiftDelta = r.h3 - r.h2;
  assert.ok(Math.abs(step1Delta - 66) <= 6, `ArrowDown should step ~3 lines (66px), actual=${step1Delta}`);
  assert.ok(Math.abs(step2Delta - 66) <= 6, `Alt+ArrowDown should step ~3 lines (66px), actual=${step2Delta}`);
  assert.ok(Math.abs(shiftDelta - 176) <= 8, `Shift+ArrowDown should step ~8 lines (176px), actual=${shiftDelta}`);
  assert.notEqual(r.summary1, r.summary0);
  assert.equal(r.rot1, '0.0deg');
  assert.equal(r.aria1, 'false');

  assert.equal(r.stateFullByKey, 'false');
  assert.equal(r.ariaFullByKey, 'true');
  assert.equal(r.rotFullByKey, '180.0deg');
  assert.ok(r.hFullByKey > r.h3 + 100);

  assert.ok(Math.abs((r.hFullByKey - r.hAfterUp) - 66) <= 6, `Alt+ArrowUp from full height should shrink ~3 lines (66px), actual=${r.hFullByKey - r.hAfterUp}`);
  assert.equal(r.partialAfterUp, 'true');
  assert.equal(r.ariaAfterUp, 'false');
  assert.equal(r.rotAfterUp, '0.0deg');

  assert.ok(Math.abs(r.hAfterHome - r.h0) <= 2, 'Home key must return to default collapsed preview height');
  assert.equal(r.partialAfterHome, null);
  assert.equal(r.ariaAfterHome, 'false');

  assert.ok(Math.abs(r.hAfterEnd - r.hFullByKey) <= 2, 'End key must expand to full height');
  assert.equal(r.ariaAfterEnd, 'true');
  assert.equal(r.rotAfterEnd, '180.0deg');

  assert.equal(r.hadBarAt6Lines, false);
  assert.equal(r.sameBarAfterStream, true);
  assert.equal(r.focusKeptDuringStream, true);
  assert.equal(r.copiedAttrDuringStream, 'true');
  assert.equal(r.pillBgBeforeStream, 'rgb(46, 52, 43)');
  assert.equal(r.pillFgBeforeStream, 'rgb(127, 183, 102)');
  assert.equal(r.pillBgDuringStream, 'rgb(46, 52, 43)');
  assert.equal(r.pillFgDuringStream, 'rgb(127, 183, 102)');
  assert.ok(r.streamMetaAt52.includes('52') && r.streamMetaAt52.includes('46'));

  assert.ok(Math.abs(r.partialRectHAt85 - r.partialLockedRectH) <= 1, 'Partial stop pixel height must remain stable during streaming growth');
  assert.notEqual(r.metaPartialAt85, r.metaPartialAt52);
  assert.ok(r.metaPartialAt85.includes('85'));

  assert.equal(r.expandedHeldAt100, true);
  assert.ok(r.expandedRectHAt100 > r.expandedRectHAt85 + 200, 'Expanded block must grow naturally as streaming lines append');

  assert.equal(r.cursorWhileDragging, 'ns-resize');
  assert.equal(r.barHasDragClassWhileDragging, true);
  assert.ok(Math.abs(r.heightMidDragAfterStream - r.heightMidDragBeforeStream) <= 1, 'Active drag height must not reset or jump during streaming append');
  assert.ok(r.summaryMidDragAfterStream.includes('60'));

  assert.notEqual(r.cursorAfterCancel, 'ns-resize');
  assert.equal(r.barHasDragClassAfterCancel, false);
  assert.equal(r.globalAttrAfterCancel, null);
  assert.equal(r.partialAfterCancel, 'true');
  assert.ok(Math.abs(r.settledHAfterCancel - r.heightMidDragAfterStream) <= 2);
  assert.equal(r.heightAfterPostCancelMove, r.settledHAfterCancel);

  assert.equal(r.cursorDuringSecondDrag, 'ns-resize');
  assert.notEqual(r.cursorAfterBlur, 'ns-resize');
  assert.equal(r.draggingAttrAfterBlur, null);
  assert.equal(r.partialAfterBlur, 'true');

  assert.equal(r.cursorDuringThirdDrag, 'ns-resize');
  assert.notEqual(r.cursorAfterVisChange, 'ns-resize');
  assert.equal(r.draggingAttrAfterVisChange, null);
  assert.equal(r.barDragClassAfterVisChange, false);
  assert.equal(r.partialAfterVisChange, 'true');
});
