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
const wsMod = require('../src/renderer/work-steps-translator.js');

const NON_CJK_28_LANGS = wsMod.SUPPORTED_WORK_STEPS_LANGS.filter(
  (code) => code !== 'zh-CN' && code !== 'zh-TW' && code !== 'ja'
);

const ZH_CN_LEAK_MARKERS = ['已思考', '已工作', '不到 1 分钟', '来自 ', '发往 ', '的消息', '已启动 '];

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
    return /@(?:ag-ide-exclude-(?:start|end)|INSERT_[A-Z0-9_]+)|MIT License|Copyright\s*\(c\)/i.test(txt);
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

function extractPanelNonEnglishLanguages() {
  const i18nSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'i18n.js'), 'utf8');
  const start = i18nSrc.indexOf('const PANEL_LANGUAGES = Object.freeze([');
  const end = i18nSrc.indexOf(']);', start);
  assert.ok(start >= 0 && end > start, 'PANEL_LANGUAGES block must exist in src/renderer/i18n.js');
  const block = i18nSrc.slice(start, end + 3);
  const codes = [];
  for (const m of block.matchAll(/code:\s*'([^']+)'/g)) {
    if (m[1] !== 'en') codes.push(m[1]);
  }
  return codes;
}

function createMultilingualDomHarness(initialHref = 'https://antigravity.local/c/w48-multilang-session') {
  const observers = [];
  const docListeners = new Map();
  const winListeners = new Map();

  function splitSelectors(sel) {
    const out = [];
    let cur = '';
    let depth = 0;
    const raw = String(sel || '');
    for (let i = 0; i < raw.length; i++) {
      const ch = raw[i];
      if (ch === '[' || ch === '(') depth++;
      else if (ch === ']' || ch === ')') depth = Math.max(0, depth - 1);
      if (ch === ',' && depth === 0) {
        if (cur.trim()) out.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    if (cur.trim()) out.push(cur.trim());
    return out;
  }

  function matchSimpleSelector(el, rawSel) {
    if (!el || el.nodeType !== 1) return false;
    const s = String(rawSel || '').trim();
    if (!s) return false;
    if (s === '*') return true;
    if (s.startsWith('#')) return el.id === s.slice(1);
    if (s.startsWith('.')) return el.className.split(/\s+/).filter(Boolean).includes(s.slice(1));
    const attrRe = /^([a-zA-Z0-9_-]+)?\[([^\]=*^$]+)(?:([*^$]?=)"([^"]*)"(?:\s+i)?)?\]$/;
    const am = s.match(attrRe);
    if (am) {
      if (am[1] && el.tagName !== am[1].toUpperCase()) return false;
      const attrName = am[2].trim();
      const op = am[3];
      const expected = am[4] || '';
      const actual = el.getAttribute(attrName);
      if (!op) return actual !== null;
      if (actual === null) return false;
      const caseInsensitive = /\s+i\]$/.test(s);
      const lhs = caseInsensitive ? actual.toLowerCase() : actual;
      const rhs = caseInsensitive ? expected.toLowerCase() : expected;
      if (op === '=') return lhs === rhs;
      if (op === '*=') return lhs.includes(rhs);
      if (op === '^=') return lhs.startsWith(rhs);
      if (op === '$=') return lhs.endsWith(rhs);
      return false;
    }
    return el.tagName === s.toUpperCase();
  }

  class MockNode {
    constructor(nodeType, tagName, nodeValue = '') {
      this.nodeType = nodeType;
      this.tagName = tagName ? String(tagName).toUpperCase() : null;
      this.nodeValue = String(nodeValue ?? '');
      this.childNodes = [];
      this.children = [];
      this.parentElement = null;
      this.parentNode = null;
      this._attrs = new Map();
      this.isContentEditable = false;
      this.className = '';
      this.id = '';
      this.ownerDocument = null;
    }

    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === doc.body || cur === doc.documentElement) return true;
        cur = cur.parentNode;
      }
      return false;
    }

    get childElementCount() {
      return this.children.length;
    }

    get attributes() {
      const arr = [];
      for (const [name, value] of this._attrs.entries()) {
        arr.push({ name, value });
      }
      return arr;
    }

    get firstElementChild() {
      return this.children[0] || null;
    }

    get previousElementSibling() {
      if (!this.parentElement) return null;
      const idx = this.parentElement.children.indexOf(this);
      return idx > 0 ? this.parentElement.children[idx - 1] : null;
    }

    get textContent() {
      if (this.nodeType === 3) return this.nodeValue;
      return this.childNodes.map((c) => c.textContent).join('');
    }

    setAttribute(k, v) {
      const key = String(k);
      const val = String(v);
      this._attrs.set(key, val);
      if (key === 'id') this.id = val;
      if (key === 'class') this.className = val;
      if (key === 'contenteditable') this.isContentEditable = val === 'true';
    }

    getAttribute(k) {
      return this._attrs.has(String(k)) ? this._attrs.get(String(k)) : null;
    }

    hasAttribute(k) {
      return this._attrs.has(String(k));
    }

    removeAttribute(k) {
      const key = String(k);
      this._attrs.delete(key);
      if (key === 'id') this.id = '';
      if (key === 'class') this.className = '';
      if (key === 'contenteditable') this.isContentEditable = false;
    }

    appendChild(child) {
      if (child.parentNode && typeof child.parentNode.removeChild === 'function') {
        child.parentNode.removeChild(child);
      }
      child.ownerDocument = this.ownerDocument;
      child.parentNode = this;
      child.parentElement = this.nodeType === 1 ? this : null;
      this.childNodes.push(child);
      if (child.nodeType === 1) this.children.push(child);
      return child;
    }

    removeChild(child) {
      const idx = this.childNodes.indexOf(child);
      if (idx >= 0) this.childNodes.splice(idx, 1);
      const eIdx = this.children.indexOf(child);
      if (eIdx >= 0) this.children.splice(eIdx, 1);
      child.parentNode = null;
      child.parentElement = null;
      return child;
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
      return splitSelectors(sel).some((part) => matchSimpleSelector(this, part));
    }

    closest(sel) {
      let cur = this.nodeType === 1 ? this : this.parentElement;
      while (cur && cur.nodeType === 1) {
        if (cur.matches(sel)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }

    querySelector(sel) {
      const parts = splitSelectors(sel);
      const stack = [];
      for (let i = this.children.length - 1; i >= 0; i--) {
        stack.push(this.children[i]);
      }
      while (stack.length > 0) {
        const cur = stack.pop();
        if (!cur || cur.nodeType !== 1) continue;
        if (parts.some((p) => matchSimpleSelector(cur, p))) return cur;
        for (let i = cur.children.length - 1; i >= 0; i--) {
          stack.push(cur.children[i]);
        }
      }
      return null;
    }
  }

  const htmlEl = new MockNode(1, 'HTML');
  const body = new MockNode(1, 'BODY');
  htmlEl.appendChild(body);

  const doc = {
    body,
    documentElement: htmlEl,
    hidden: false,
    visibilityState: 'visible',
    createElement(tag) {
      const el = new MockNode(1, tag);
      el.ownerDocument = doc;
      return el;
    },
    createTextNode(txt) {
      const t = new MockNode(3, null, txt);
      t.ownerDocument = doc;
      return t;
    },
    createTreeWalker(root, whatToShow = 0xFFFFFFFF, filter = null) {
      const stack = [];
      const rootKids = root && root.childNodes ? root.childNodes : [];
      for (let i = rootKids.length - 1; i >= 0; i--) {
        stack.push(rootKids[i]);
      }
      const invokeFilter = (node) => {
        if (!filter) return 1;
        if (typeof filter === 'function') return filter(node);
        if (typeof filter.acceptNode === 'function') return filter.acceptNode(node);
        return 1;
      };
      return {
        nextNode() {
          while (stack.length > 0) {
            const cur = stack.pop();
            if (!cur) continue;
            const bit = 1 << (cur.nodeType - 1);
            let verdict = 3;
            if ((whatToShow & bit) !== 0) verdict = invokeFilter(cur);
            if (verdict === 2) continue;
            const kids = cur.childNodes || [];
            for (let i = kids.length - 1; i >= 0; i--) stack.push(kids[i]);
            if (verdict === 1) return cur;
          }
          return null;
        }
      };
    },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      docListeners.get(type)?.delete(fn);
    }
  };
  htmlEl.ownerDocument = doc;
  body.ownerDocument = doc;

  const win = {
    location: { href: initialHref, pathname: '/c/w48-multilang-session' },
    screenX: 100,
    screenY: 100,
    outerWidth: 1440,
    outerHeight: 900,
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      winListeners.get(type)?.delete(fn);
    }
  };

  class MockMutationObserver {
    constructor(cb) {
      this.cb = cb;
      this.active = false;
      observers.push(this);
    }
    observe() {
      this.active = true;
    }
    disconnect() {
      this.active = false;
    }
  }

  function emitMutations(records) {
    for (const obs of observers) {
      if (obs.active) obs.cb(records);
    }
  }

  return { doc, htmlEl, body, win, MockMutationObserver, emitMutations };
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

async function runHeadlessBrowserAssertion(htmlContent, assets) {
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
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-w48-32lang-e2e-'));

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
    errorPayload = 'Headless Chromium E2E timed out after 20s';
    resolveDone();
  }, 20000);

  await donePromise;
  clearTimeout(timeoutId);

  try { child.kill(); } catch { }
  await new Promise((r) => setTimeout(r, 120));
  await new Promise((resolve) => server.close(resolve));
  try { fs.rmSync(profileDir, { recursive: true, force: true, maxRetries: 6, retryDelay: 80 }); } catch { }

  if (errorPayload) {
    throw new Error(errorPayload);
  }
  return { skipped: false, result: resultPayload };
}

test('W48-01: lexical zero ordinary comments gate across all 3 touched files', () => {
  const targets = [
    'src/renderer/work-steps-translator.js',
    'tests/rsi-w2-translator-lang-and-split-nav-ro.test.js',
    'tests/meter-w48-work-steps-32lang-timers-and-messages.test.js'
  ];
  for (const rel of targets) {
    const absPath = path.join(ROOT, rel);
    const src = fs.readFileSync(absPath, 'utf8');
    const hits = scanOrdinaryCommentsLexical(src);
    assert.deepEqual(hits, [], `${rel} must contain 0 ordinary comments, found: ${JSON.stringify(hits.slice(0, 5))}`);
  }
});

test('W48-02: full 31 non-English locale parity with i18n.js PANEL_LANGUAGES, BCP-47 alias resolution, and non-CJK script purity', () => {
  const canonical31 = extractPanelNonEnglishLanguages();
  assert.equal(canonical31.length, 31);
  assert.deepEqual(
    wsMod.SUPPORTED_WORK_STEPS_LANGS.slice().sort(),
    canonical31.slice().sort(),
    'SUPPORTED_WORK_STEPS_LANGS must match all 31 non-English PANEL_LANGUAGES in src/renderer/i18n.js'
  );

  const tables = [
    ['ACTION_PREFIX_MAP', wsMod.ACTION_PREFIX_MAP],
    ['FIXED_SUMMARY_CLAUSE_MAP', wsMod.FIXED_SUMMARY_CLAUSE_MAP],
    ['SUBAGENT_TYPE_MAP', wsMod.SUBAGENT_TYPE_MAP],
    ['WORK_STEPS_ZH_DICT', wsMod.WORK_STEPS_ZH_DICT]
  ];

  for (const [name, tbl] of tables) {
    assert.deepEqual(Object.keys(tbl).sort(), canonical31.slice().sort(), `${name} must cover all 31 non-English locales`);
    const baseKeys = Object.keys(tbl['zh-CN']).sort();
    for (const code of canonical31) {
      const entry = tbl[code];
      assert.ok(entry && typeof entry === 'object', `${name}[${code}] missing`);
      assert.deepEqual(Object.keys(entry).sort(), baseKeys, `${name}[${code}] keys must match zh-CN`);
      for (const [k, v] of Object.entries(entry)) {
        assert.equal(typeof v, 'string', `${name}[${code}].${k} must be string`);
        if (k !== 'durationUnitSpace' && k !== 'durationPartSep') {
          assert.ok(v.trim().length > 0, `${name}[${code}].${k} must not be empty`);
        }
        if (NON_CJK_28_LANGS.includes(code)) {
          assert.equal(/[\u4e00-\u9fff]/.test(v), false, `${name}[${code}].${k} leaked Han characters: ${v}`);
        }
      }
    }
  }

  const aliasCases = [
    ['zh-HK', 'zh-TW'],
    ['zh-MO', 'zh-TW'],
    ['zh-Hant-TW', 'zh-TW'],
    ['zh-SG', 'zh-CN'],
    ['zh-Hans', 'zh-CN'],
    ['ja-JP', 'ja'],
    ['ko-KR', 'ko'],
    ['es-ES', 'es'],
    ['es-MX', 'es-419'],
    ['es-AR', 'es-419'],
    ['es-CO', 'es-419'],
    ['fr-CA', 'fr'],
    ['de-AT', 'de'],
    ['pt', 'pt-BR'],
    ['pt-PT', 'pt-BR'],
    ['it-CH', 'it'],
    ['ru-RU', 'ru'],
    ['uk-UA', 'uk'],
    ['ar-SA', 'ar'],
    ['hi-IN', 'hi'],
    ['id-ID', 'id'],
    ['in-ID', 'id'],
    ['vi-VN', 'vi'],
    ['th-TH', 'th'],
    ['tr-TR', 'tr'],
    ['nl-BE', 'nl'],
    ['pl-PL', 'pl'],
    ['nb', 'nb-NO'],
    ['no-NO', 'nb-NO'],
    ['bn-BD', 'bn'],
    ['cs-CZ', 'cs'],
    ['cz', 'cs'],
    ['fi-FI', 'fi'],
    ['fil-PH', 'fil'],
    ['tl-PH', 'fil'],
    ['kk-KZ', 'kk'],
    ['ms-MY', 'ms'],
    ['ro-RO', 'ro'],
    ['si-LK', 'si'],
    ['sv-SE', 'sv'],
    ['uz-UZ', 'uz']
  ];
  for (const [input, expected] of aliasCases) {
    assert.equal(wsMod.resolveWorkStepsTargetLang(input), expected, `resolveWorkStepsTargetLang(${input})`);
  }

  for (const code of canonical31) {
    assert.equal(
      wsMod.isChineseClientOrPanelActive({ getPanelLanguage: () => code, getClientLanguage: () => 'en' }),
      true,
      `Panel locale ${code} should activate work-steps-translator`
    );
  }
  assert.equal(
    wsMod.isChineseClientOrPanelActive({ getPanelLanguage: () => 'en', getClientLanguage: () => 'en' }),
    false,
    'Pure English client and panel without host i18n must stay inactive'
  );
});

test('W48-03: 0ms synchronous timer rewrites, subagent messages, started lines, and natural word order across all 31 non-English languages', () => {
  const prevMO = global.MutationObserver;
  const h = createMultilingualDomHarness();
  global.MutationObserver = h.MockMutationObserver;

  try {
    const scope = h.doc.createElement('div');
    scope.setAttribute('data-testid', 'agent-response');
    h.body.appendChild(scope);

    const timerCard = h.doc.createElement('div');
    timerCard.setAttribute('data-testid', 'thought-card');
    const timerBtn = h.doc.createElement('button');
    timerBtn.setAttribute('data-testid', 'thinking-collapsible-trigger');
    timerBtn.setAttribute('aria-expanded', 'false');
    const timerText = h.doc.createTextNode('Thinking...');
    timerBtn.appendChild(timerText);
    timerCard.appendChild(timerBtn);
    scope.appendChild(timerCard);

    const stepsList = h.doc.createElement('div');
    stepsList.setAttribute('class', 'steps-list');
    scope.appendChild(stepsList);

    let activeLang = 'ja';
    const ctrl = wsMod.createWorkStepsTranslatorController({
      document: h.doc,
      window: h.win,
      enabled: true,
      getPanelLanguage: () => activeLang,
      getClientLanguage: () => 'en',
      getTargetLang: () => activeLang,
      streamDebounceMs: 240
    });
    ctrl.start();

    for (const code of wsMod.SUPPORTED_WORK_STEPS_LANGS) {
      activeLang = code;
      const resolved = ctrl.notifyLanguageChange(code);
      assert.equal(resolved, code);

      const d = wsMod.WORK_STEPS_ZH_DICT[code];
      const subMap = wsMod.SUBAGENT_TYPE_MAP[code];
      const expectedSeq = [
        ['Thinking...', `${d.thinking}...`, 'active'],
        ['Thinking for 4s', d.thinkingForTpl.replace('{dur}', wsMod.formatDurationZh('4s', code)), 'active'],
        ['Thinking for 1m 20s ›', `${d.thinkingForTpl.replace('{dur}', wsMod.formatDurationZh('1m 20s', code))} ›`, 'active'],
        ['Thought for < 1m ⌄', `${d.thoughtForTpl.replace('{dur}', wsMod.formatDurationZh('< 1m', code))} ⌄`, 'completed'],
        ['Thought for 1h 2m 3s', d.thoughtForTpl.replace('{dur}', wsMod.formatDurationZh('1h 2m 3s', code)), 'completed'],
        ['Working...', `${d.working}...`, 'working'],
        ['Worked for 15s ›', `${d.workedForTpl.replace('{dur}', wsMod.formatDurationZh('15s', code))} ›`, 'completed']
      ];

      for (const [rawInput, expectedOut, kind] of expectedSeq) {
        timerText.nodeValue = rawInput;
        h.emitMutations([{ type: 'characterData', target: timerText }]);
        assert.equal(timerText.nodeValue, expectedOut, `[${code}] 0ms characterData("${rawInput}") mismatch`);
        assert.notEqual(timerText.nodeValue, rawInput, `[${code}] "${rawInput}" must be localized`);
        if (rawInput.endsWith(' ›')) assert.equal(timerText.nodeValue.endsWith(' ›'), true, `[${code}] must preserve › arrow`);
        if (rawInput.endsWith(' ⌄')) assert.equal(timerText.nodeValue.endsWith(' ⌄'), true, `[${code}] must preserve ⌄ arrow`);
        if (NON_CJK_28_LANGS.includes(code)) {
          assert.equal(/[\u4e00-\u9fff]/.test(timerText.nodeValue), false, `[${code}] leaked Han in timer: ${timerText.nodeValue}`);
        }
        if (code !== 'zh-CN' && code !== 'zh-TW') {
          for (const leak of ZH_CN_LEAK_MARKERS) {
            assert.equal(timerText.nodeValue.includes(leak), false, `[${code}] leaked zh-CN token "${leak}" in "${timerText.nodeValue}"`);
          }
        }
        if (kind === 'active') {
          assert.equal(wsMod.ACTIVE_THOUGHT_HEADER_RE.test(timerText.nodeValue), true, `[${code}] ACTIVE regex must match "${timerText.nodeValue}"`);
          assert.equal(wsMod.COMPLETED_THOUGHT_HEADER_RE.test(timerText.nodeValue), false, `[${code}] COMPLETED regex must not match active "${timerText.nodeValue}"`);
        }
        if (kind === 'completed') {
          assert.equal(wsMod.COMPLETED_THOUGHT_HEADER_RE.test(timerText.nodeValue), true, `[${code}] COMPLETED regex must match "${timerText.nodeValue}"`);
        }
      }

      const row = h.doc.createElement('div');
      const msgNode = h.doc.createTextNode('Message from Researcher (subagent) ›');
      const msgSpan = h.doc.createElement('span');
      msgSpan.appendChild(msgNode);
      const startedNode = h.doc.createTextNode('Started ☉ Explorer ›');
      const startedSpan = h.doc.createElement('span');
      startedSpan.appendChild(startedNode);
      const summaryNode = h.doc.createTextNode('Read file, ran command ›');
      const summarySpan = h.doc.createElement('span');
      summarySpan.appendChild(summaryNode);
      const prefixRow = h.doc.createElement('div');
      const prefixSpan = h.doc.createElement('span');
      const prefixNode = h.doc.createTextNode('Message to');
      prefixSpan.appendChild(prefixNode);
      const typeSpan = h.doc.createElement('span');
      const typeNode = h.doc.createTextNode('(research)');
      typeSpan.appendChild(typeNode);
      prefixRow.appendChild(prefixSpan);
      prefixRow.appendChild(typeSpan);
      row.appendChild(msgSpan);
      row.appendChild(startedSpan);
      row.appendChild(summarySpan);
      row.appendChild(prefixRow);
      stepsList.appendChild(row);
      ctrl.scanNow(row);

      const expectedMsg = `${d.messageFromTpl.replace('{target}', `Researcher (${subMap.subagent})`)} ›`;
      const expectedStarted = `${d.startedTpl.replace('{target}', '☉ Explorer')} ›`;
      const expectedSummary = `${wsMod.FIXED_SUMMARY_CLAUSE_MAP[code]['read file']}${d.clauseJoiner}${wsMod.FIXED_SUMMARY_CLAUSE_MAP[code]['ran command']} ›`;

      assert.equal(msgNode.nodeValue, expectedMsg, `[${code}] message line mismatch`);
      assert.equal(startedNode.nodeValue, expectedStarted, `[${code}] started line mismatch`);
      assert.equal(summaryNode.nodeValue, expectedSummary, `[${code}] fixed summary mismatch`);
      assert.equal(prefixNode.nodeValue, d.messageToPrefix, `[${code}] message prefix mismatch`);
      assert.equal(typeNode.nodeValue, `(${subMap.research})`, `[${code}] subagent badge mismatch`);

      if (NON_CJK_28_LANGS.includes(code)) {
        for (const val of [msgNode.nodeValue, startedNode.nodeValue, summaryNode.nodeValue, prefixNode.nodeValue, typeNode.nodeValue]) {
          assert.equal(/[\u4e00-\u9fff]/.test(val), false, `[${code}] leaked Han in step node: ${val}`);
        }
      }

      stepsList.removeChild(row);
    }

    assert.equal(wsMod.formatDurationZh('1m 20s', 'ja'), '1分20秒');
    assert.equal(wsMod.formatDurationZh('1m 20s', 'ko'), '1분 20초');
    assert.equal(wsMod.formatDurationZh('1m 20s', 'de'), '1 Min. 20 Sek.');
    assert.equal(wsMod.formatDurationZh('1m 20s', 'fr'), '1 min 20 s');
    assert.equal(wsMod.formatDurationZh('1m 20s', 'ar'), '1 د 20 ث');
    assert.equal(wsMod.formatDurationZh('1h 2m 3s', 'zh-TW'), '1 小時 2 分 3 秒');

    ctrl.dispose();
  } finally {
    global.MutationObserver = prevMO;
  }
});

test('W48-04: localized trigger headers stay recognized by sibling thought bodies, idempotent fast-skip holds, and notifyLanguageChange / dispose cleanly restore originals', async () => {
  const prevMO = global.MutationObserver;
  const h = createMultilingualDomHarness();
  global.MutationObserver = h.MockMutationObserver;

  try {
    const conv = h.doc.createElement('div');
    conv.setAttribute('data-testid', 'agent-response');
    h.body.appendChild(conv);

    const card = h.doc.createElement('div');
    card.setAttribute('class', 'turn-step-card');
    const plainBtn = h.doc.createElement('button');
    const btnText = h.doc.createTextNode('Thinking for 4s');
    plainBtn.appendChild(btnText);
    const mdBody = h.doc.createElement('div');
    mdBody.setAttribute('class', 'markdown-body');
    const thoughtP = h.doc.createElement('p');
    const thoughtBodyText = h.doc.createTextNode('Investigating localized trigger detection carefully across languages.');
    thoughtP.appendChild(thoughtBodyText);
    mdBody.appendChild(thoughtP);
    card.appendChild(plainBtn);
    card.appendChild(mdBody);
    conv.appendChild(card);

    const messageSpan = h.doc.createElement('span');
    const messageText = h.doc.createTextNode('Message from Researcher (subagent) ›');
    messageSpan.appendChild(messageText);
    conv.appendChild(messageSpan);

    const startedSpan = h.doc.createElement('span');
    const startedText = h.doc.createTextNode('Started Explorer');
    startedSpan.appendChild(startedText);
    conv.appendChild(startedSpan);

    let activeLang = 'de';
    const translateCalls = [];
    const ctrl = wsMod.createWorkStepsTranslatorController({
      document: h.doc,
      window: h.win,
      enabled: true,
      getPanelLanguage: () => activeLang,
      getClientLanguage: () => 'en',
      getTargetLang: () => activeLang,
      microBatchDelayMs: 5,
      thoughtStreamQuietMs: 1200,
      translateBatch: async ({ texts, targetLang }) => {
        translateCalls.push({ texts: texts.slice(), targetLang });
        const translations = {};
        for (const t of texts) {
          translations[t] = `[${targetLang}] ${t}`;
        }
        return { ok: true, translations };
      }
    });

    ctrl.start();
    assert.equal(btnText.nodeValue, 'Denkt seit 4 Sek. nach');
    assert.equal(plainBtn.getAttribute('data-ag-ws-i18n'), '1');
    assert.equal(messageText.nodeValue, 'Nachricht von Researcher (Subagent) ›');
    assert.equal(startedText.nodeValue, 'Gestartet: Explorer');

    await new Promise((r) => setTimeout(r, 40));
    assert.equal(
      translateCalls.some((c) => c.texts.includes('Investigating localized trigger detection carefully across languages.')),
      false,
      'Active German thought header must keep sibling thought body buffered'
    );

    btnText.nodeValue = 'Thought for 5s';
    h.emitMutations([{ type: 'characterData', target: btnText }]);
    assert.equal(btnText.nodeValue, '5 Sek. nachgedacht');

    await new Promise((r) => setTimeout(r, 40));
    assert.equal(
      thoughtBodyText.nodeValue,
      '[de] Investigating localized trigger detection carefully across languages.',
      'Completed German header must flush sibling markdown thought body'
    );

    const fastHitsBefore = ctrl.getStats().fastSkipHits;
    ctrl.scanNow(conv);
    assert.ok(ctrl.getStats().fastSkipHits > fastHitsBefore, 'Repeated scan on already-translated Latin locale must hit fast-skip');
    assert.equal(btnText.nodeValue, '5 Sek. nachgedacht');

    const switchPlan = [
      ['ja', '5秒思考しました', 'Researcher (サブエージェント) からのメッセージ ›', 'Explorer を開始'],
      ['fr', 'A réfléchi pendant 5 s', 'Message de Researcher (sous-agent) ›', 'Démarré : Explorer'],
      ['ar', 'فكّر لمدة 5 ث', 'رسالة من Researcher (وكيل فرعي) ›', 'تم بدء Explorer'],
      ['ru', 'Размышлял 5 сек', 'Сообщение от Researcher (субагент) ›', 'Запущено: Explorer'],
      ['zh-TW', '已思考 5 秒', '來自 Researcher (子代理) 的訊息 ›', '已啟動 Explorer']
    ];
    for (const [langCode, expBtn, expMsg, expStarted] of switchPlan) {
      activeLang = langCode;
      ctrl.notifyLanguageChange(langCode);
      assert.equal(btnText.nodeValue, expBtn, `Switch to ${langCode} button mismatch`);
      assert.equal(messageText.nodeValue, expMsg, `Switch to ${langCode} message mismatch`);
      assert.equal(startedText.nodeValue, expStarted, `Switch to ${langCode} started mismatch`);
      assert.equal(plainBtn.getAttribute('data-ag-ws-i18n'), '1');
    }

    activeLang = 'en';
    ctrl.notifyLanguageChange('en');
    assert.equal(btnText.nodeValue, 'Thought for 5s');
    assert.equal(messageText.nodeValue, 'Message from Researcher (subagent) ›');
    assert.equal(startedText.nodeValue, 'Started Explorer');
    assert.equal(thoughtBodyText.nodeValue, 'Investigating localized trigger detection carefully across languages.');
    assert.equal(plainBtn.getAttribute('data-ag-ws-i18n'), null);

    activeLang = 'ko';
    ctrl.notifyLanguageChange('ko');
    assert.equal(btnText.nodeValue, '5초 동안 생각함');
    assert.equal(messageText.nodeValue, 'Researcher (서브에이전트)에서 온 메시지 ›');
    assert.equal(startedText.nodeValue, 'Explorer 시작됨');

    ctrl.dispose();
    assert.equal(btnText.nodeValue, 'Thought for 5s');
    assert.equal(messageText.nodeValue, 'Message from Researcher (subagent) ›');
    assert.equal(startedText.nodeValue, 'Started Explorer');
    assert.equal(thoughtBodyText.nodeValue, 'Investigating localized trigger detection carefully across languages.');
    assert.equal(plainBtn.getAttribute('data-ag-ws-i18n'), null);
    assert.equal(messageSpan.getAttribute('data-ag-ws-i18n'), null);
    assert.equal(startedSpan.getAttribute('data-ag-ws-i18n'), null);
  } finally {
    global.MutationObserver = prevMO;
  }
});

test('W48-05: headless Chromium E2E validates real MutationObserver 0ms timers, 31-locale switching, sibling thought headers, code protection, and dispose restoration', async (t) => {
  const wsSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'work-steps-translator.js'), 'utf8');
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>W48 31-Locale Work Steps E2E</title>
<script src="/work-steps-translator.js"></script>
</head>
<body>
  <div id="scope" data-testid="agent-response">
    <div id="thought-card" class="turn-card">
      <button id="plain-trigger"><span id="timer-label">Thinking...</span></button>
      <div class="markdown-body"><p id="thought-body-p">Checking real browser sibling thought recognition across locales.</p></div>
    </div>
    <div id="msg-row"><span id="msg-label">Message from Researcher (subagent) ›</span></div>
    <div id="start-row"><span id="start-label">Started Explorer ⌄</span></div>
    <div id="summary-row"><span id="summary-label">Read file, ran command ›</span></div>
    <pre><code id="code-guard">Thinking for 4s</code></pre>
  </div>
  <script>
    (async () => {
      try {
        const api = window.AGWorkStepsTranslator;
        const timerLabel = document.getElementById('timer-label');
        const msgLabel = document.getElementById('msg-label');
        const startLabel = document.getElementById('start-label');
        const summaryLabel = document.getElementById('summary-label');
        const thoughtBodyP = document.getElementById('thought-body-p');
        const codeGuard = document.getElementById('code-guard');
        const scope = document.getElementById('scope');

        let activeLang = 'ja';
        const batchRequests = [];
        const ctrl = api.createWorkStepsTranslatorController({
          document,
          window,
          enabled: true,
          getPanelLanguage: () => activeLang,
          getClientLanguage: () => 'en',
          getTargetLang: () => activeLang,
          microBatchDelayMs: 5,
          thoughtStreamQuietMs: 900,
          streamDebounceMs: 240,
          translateBatch: async ({ texts, targetLang }) => {
            batchRequests.push({ texts: texts.slice(), targetLang });
            const translations = {};
            for (const txt of texts) {
              if (txt.length >= 20) {
                translations[txt] = '[' + targetLang + '] ' + txt;
              }
            }
            return { ok: true, translations };
          }
        });
        ctrl.start();

        const perLocaleChecks = [];
        for (const code of api.SUPPORTED_WORK_STEPS_LANGS) {
          activeLang = code;
          ctrl.notifyLanguageChange(code);

          timerLabel.firstChild.nodeValue = 'Thinking for 4s';
          await Promise.resolve();
          await new Promise((r) => setTimeout(r, 0));
          const thinking4s = timerLabel.textContent;

          timerLabel.firstChild.nodeValue = 'Thought for 1m 12s ›';
          await Promise.resolve();
          await new Promise((r) => setTimeout(r, 0));
          const thought1m12s = timerLabel.textContent;

          timerLabel.firstChild.nodeValue = 'Worked for 15s';
          await Promise.resolve();
          await new Promise((r) => setTimeout(r, 0));
          const worked15s = timerLabel.textContent;

          const dynEl = document.createElement('span');
          dynEl.textContent = 'Working...';
          scope.appendChild(dynEl);
          await Promise.resolve();
          await new Promise((r) => setTimeout(r, 0));
          const dynWorking = dynEl.textContent;
          dynEl.remove();

          perLocaleChecks.push({
            code,
            thinking4s,
            thought1m12s,
            worked15s,
            dynWorking,
            msgText: msgLabel.textContent,
            startText: startLabel.textContent,
            summaryText: summaryLabel.textContent
          });
        }

        activeLang = 'fr';
        ctrl.notifyLanguageChange('fr');
        await new Promise((r) => setTimeout(r, 50));
        const frBodyText = thoughtBodyP.textContent;
        const codeGuardText = codeGuard.textContent;

        ctrl.dispose();
        const afterDispose = {
          timer: timerLabel.textContent,
          msg: msgLabel.textContent,
          start: startLabel.textContent,
          summary: summaryLabel.textContent,
          thoughtBody: thoughtBodyP.textContent,
          markedRemaining: document.querySelectorAll('[data-ag-ws-i18n]').length
        };

        await fetch('/__report__', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            result: {
              perLocaleChecks,
              frBodyText,
              codeGuardText,
              afterDispose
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

  const out = await runHeadlessBrowserAssertion(html, {
    '/work-steps-translator.js': {
      body: wsSrc,
      contentType: 'application/javascript; charset=utf-8'
    }
  });
  if (out.skipped) {
    t.skip('No local Chromium or Edge binary found');
    return;
  }

  const r = out.result;
  assert.equal(r.perLocaleChecks.length, 31);
  for (const row of r.perLocaleChecks) {
    const d = wsMod.WORK_STEPS_ZH_DICT[row.code];
    const s = wsMod.SUBAGENT_TYPE_MAP[row.code];
    assert.equal(row.thinking4s, d.thinkingForTpl.replace('{dur}', wsMod.formatDurationZh('4s', row.code)), `E2E [${row.code}] Thinking for 4s`);
    assert.equal(row.thought1m12s, `${d.thoughtForTpl.replace('{dur}', wsMod.formatDurationZh('1m 12s', row.code))} ›`, `E2E [${row.code}] Thought for 1m 12s ›`);
    assert.equal(row.worked15s, d.workedForTpl.replace('{dur}', wsMod.formatDurationZh('15s', row.code)), `E2E [${row.code}] Worked for 15s`);
    assert.equal(row.dynWorking, `${d.working}...`, `E2E [${row.code}] dynamic childList Working...`);
    assert.equal(row.msgText, `${d.messageFromTpl.replace('{target}', `Researcher (${s.subagent})`)} ›`, `E2E [${row.code}] Message from`);
    assert.equal(row.startText, `${d.startedTpl.replace('{target}', 'Explorer')} ⌄`, `E2E [${row.code}] Started`);
    if (NON_CJK_28_LANGS.includes(row.code)) {
      for (const val of [row.thinking4s, row.thought1m12s, row.worked15s, row.dynWorking, row.msgText, row.startText, row.summaryText]) {
        assert.equal(/[\u4e00-\u9fff]/.test(val), false, `E2E [${row.code}] leaked Han: ${val}`);
      }
    }
  }

  assert.equal(r.frBodyText, '[fr] Checking real browser sibling thought recognition across locales.');
  assert.equal(r.codeGuardText, 'Thinking for 4s');
  assert.equal(r.afterDispose.timer, 'Worked for 15s');
  assert.equal(r.afterDispose.msg, 'Message from Researcher (subagent) ›');
  assert.equal(r.afterDispose.start, 'Started Explorer ⌄');
  assert.equal(r.afterDispose.summary, 'Read file, ran command ›');
  assert.equal(r.afterDispose.thoughtBody, 'Checking real browser sibling thought recognition across locales.');
  assert.equal(r.afterDispose.markedRemaining, 0);
});
