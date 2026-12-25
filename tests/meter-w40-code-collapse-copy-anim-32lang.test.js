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

const EXPECTED_32_LOCALES = [
  'zh-CN', 'zh-TW', 'en', 'ja', 'ko', 'es', 'fr', 'de', 'pt-BR', 'it',
  'ru', 'uk', 'ar', 'hi', 'id', 'vi', 'th', 'tr', 'nl', 'pl',
  'nb-NO', 'es-419', 'bn', 'cs', 'fi', 'fil', 'kk', 'ms', 'ro', 'si',
  'sv', 'uz'
];

function loadCanonical32Dicts() {
  const i18nSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'i18n.js'), 'utf8');
  const baseKeys = ['expand', 'collapse', 'copy', 'copied', 'copyFailed', 'collapsedSummary', 'expandedSummary'];
  const dicts = { 'zh-CN': {}, 'zh-TW': {}, en: {} };
  for (const k of baseKeys) {
    const re = new RegExp(`'codeCollapse\\.${k}':\\s*(\\{[^\\r\\n]+\\})`);
    const m = i18nSrc.match(re);
    assert.ok(m, `Missing codeCollapse.${k} in src/renderer/i18n.js`);
    const objFn = new Function(`return (${m[1]});`);
    const parsed = objFn();
    dicts['zh-CN'][k] = parsed['zh-CN'];
    dicts['zh-TW'][k] = parsed['zh-TW'];
    dicts.en[k] = parsed.en;
  }
  const localesDir = path.join(ROOT, 'src', 'renderer', 'locales');
  for (const code of EXPECTED_32_LOCALES) {
    if (code === 'zh-CN' || code === 'zh-TW' || code === 'en') continue;
    const jsonPath = path.join(localesDir, `${code}.json`);
    assert.ok(fs.existsSync(jsonPath), `Missing locale file for ${code}`);
    const raw = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
    dicts[code] = {};
    for (const k of baseKeys) {
      const val = raw[`codeCollapse.${k}`];
      assert.equal(typeof val, 'string', `Missing codeCollapse.${k} in ${code}.json`);
      assert.ok(val.trim().length > 0, `Empty codeCollapse.${k} in ${code}.json`);
      dicts[code][k] = val;
    }
  }
  return dicts;
}

function createRichDom(opts = {}) {
  let reducedMotion = Boolean(opts.reducedMotion);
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
          if (prop === 'setProperty') {
            return (k, v) => { target[k] = String(v); };
          }
          if (prop === 'getPropertyValue') {
            return (k) => target[k] || '';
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
      click() {
        for (const fn of [...(listeners.get('click') || [])]) {
          fn({ stopPropagation() {} });
        }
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
    addEventListener() {},
    removeEventListener() {}
  };
  doc.documentElement = makeNode('html');
  doc.head = makeNode('head');
  doc.body = makeNode('body');

  const win = {
    screenX: 100,
    screenY: 100,
    location: { pathname: '/c/conv-copy-anim', href: 'http://127.0.0.1/c/conv-copy-anim' },
    matchMedia(q) {
      if (String(q).includes('prefers-reduced-motion')) {
        return { matches: reducedMotion };
      }
      return { matches: false };
    },
    setReducedMotion(val) {
      reducedMotion = Boolean(val);
    },
    addEventListener() {},
    removeEventListener() {}
  };
  doc.defaultView = win;
  return { doc, win };
}

function appendLongCodeBlock(doc, container, lineCount = 18) {
  const pre = doc.createElement('pre');
  const code = doc.createElement('code');
  code.textContent = Array.from({ length: lineCount }, (_, idx) => `const item_${idx + 1} = ${idx + 1};`).join('\n');
  pre.appendChild(code);
  container.appendChild(pre);
  return pre;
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
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-w40-copy-e2e-'));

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
    errorPayload = 'Browser E2E timed out after 15s';
    resolveDone();
  }, 15000);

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

test('W40-01: 32 locales full parity between CODE_COLLAPSE_I18N, i18n.js, locales/*.json, and live setLang updates across idle/copied/error states', async () => {
  const canonical = loadCanonical32Dicts();
  assert.equal(Object.keys(collapseMod.CODE_COLLAPSE_I18N).length, 32);

  for (const code of EXPECTED_32_LOCALES) {
    const modEntry = collapseMod.CODE_COLLAPSE_I18N[code];
    assert.ok(modEntry, `CODE_COLLAPSE_I18N missing locale ${code}`);
    assert.equal(collapseMod.normalizeCollapseLang(code), code);
    for (const key of ['expand', 'collapse', 'copy', 'copied', 'copyFailed', 'collapsedSummary', 'expandedSummary']) {
      assert.equal(modEntry[key], canonical[code][key], `Mismatch on ${code}.${key}`);
    }
  }

  assert.equal(collapseMod.normalizeCollapseLang('zh-HK'), 'zh-TW');
  assert.equal(collapseMod.normalizeCollapseLang('es-MX'), 'es-419');
  assert.equal(collapseMod.normalizeCollapseLang('pt-PT'), 'pt-BR');
  assert.equal(collapseMod.normalizeCollapseLang('no-NO'), 'nb-NO');
  assert.equal(collapseMod.normalizeCollapseLang('tl-PH'), 'fil');

  const { doc, win } = createRichDom();
  const chat = doc.createElement('main');
  chat.setAttribute('data-testid', 'conversation-view');
  doc.body.appendChild(chat);
  const pre = appendLongCodeBlock(doc, chat, 20);

  let copyOutcome = true;
  const ctrl = collapseMod.createCodeBlockCollapseController({
    document: doc,
    window: win,
    lang: 'en',
    prefs: { enabled: true, thresholdLines: 12, previewLines: 6 },
    copyText: () => copyOutcome
  });
  ctrl.start();

  const bar = pre.nextElementSibling;
  const toggleBtn = bar.querySelector('button[data-ag-cc-action="toggle"]');
  const copyBtn = bar.querySelector('button[data-ag-cc-action="copy"]');
  assert.ok(toggleBtn && copyBtn);
  assert.equal(copyBtn.getAttribute('title'), null);

  for (const code of EXPECTED_32_LOCALES) {
    ctrl.setLang(code);
    assert.equal(toggleBtn.textContent, canonical[code].expand, `Idle expand mismatch for ${code}`);
    assert.equal(copyBtn.textContent, canonical[code].copy, `Idle copy mismatch for ${code}`);
    assert.equal(bar.getAttribute('dir'), code === 'ar' ? 'rtl' : 'ltr');
    assert.ok(String(copyBtn.style.minWidth || '').endsWith('px'));
  }

  copyOutcome = true;
  copyBtn.click();
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(copyBtn.getAttribute('data-ag-cc-copied'), 'true');

  for (const code of EXPECTED_32_LOCALES) {
    ctrl.setLang(code);
    assert.equal(copyBtn.textContent, canonical[code].copied, `Live copied label must translate on setLang(${code})`);
    assert.equal(copyBtn.getAttribute('data-ag-cc-copied'), 'true');
  }

  copyOutcome = false;
  copyBtn.click();
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(copyBtn.getAttribute('data-ag-cc-copied'), null, 'Failed copy must never forge copied success state');
  assert.equal(copyBtn.getAttribute('data-ag-cc-copy-error'), 'true');

  for (const code of ['zh-CN', 'en', 'ja', 'ru', 'ar', 'de']) {
    ctrl.setLang(code);
    assert.equal(copyBtn.textContent, canonical[code].copyFailed);
    assert.equal(copyBtn.getAttribute('data-ag-cc-copied'), null);
  }

  ctrl.dispose();
});

test('W40-02: exact 1:1 visual CSS contract, dual-page & polyline-check SVGs, zero click-burst rays, reduced-motion, minimized suppression, and honest failure state', async () => {
  const { doc, win } = createRichDom({ reducedMotion: false });
  const chat = doc.createElement('main');
  chat.setAttribute('data-testid', 'conversation-view');
  doc.body.appendChild(chat);
  const pre = appendLongCodeBlock(doc, chat, 16);

  const realSetTimeout = global.setTimeout;
  const realClearTimeout = global.clearTimeout;
  const holdTimers = [];
  let fakeId = 7000;

  global.setTimeout = (fn, delay, ...args) => {
    if (delay === collapseMod.COPY_FEEDBACK_HOLD_MS) {
      const id = ++fakeId;
      holdTimers.push({ id, delay, cleared: false, fire: () => fn(...args) });
      return id;
    }
    return realSetTimeout(fn, delay, ...args);
  };
  global.clearTimeout = (id) => {
    const hit = holdTimers.find((t) => t.id === id);
    if (hit) {
      hit.cleared = true;
      return;
    }
    return realClearTimeout(id);
  };

  try {
    let shouldSucceed = true;
    const ctrl = collapseMod.createCodeBlockCollapseController({
      document: doc,
      window: win,
      lang: 'en',
      prefs: { enabled: true, thresholdLines: 12, previewLines: 6 },
      copyText: () => shouldSucceed
    });
    ctrl.start();

    const styleEl = doc.getElementById(collapseMod.CODE_COLLAPSE_STYLE_ID);
    assert.ok(styleEl);
    const css = styleEl.textContent;
    assert.ok(css.includes('--ag-cc-copy-fg: #D2D2D7;'));
    assert.ok(css.includes('--ag-cc-copy-ok-bg: #2E342B;'));
    assert.ok(css.includes('--ag-cc-copy-ok-fg: #7FB766;'));
    assert.ok(css.includes('border-radius: 6px;'));
    assert.ok(!css.includes('border-radius: 999px'));
    assert.ok(!css.toLowerCase().includes('#358aff'), 'Must not bake OS cursor click-effect rays into button CSS');
    assert.ok(!/\binfinite\b/i.test(css), 'Must never introduce idle infinite CSS animations');
    assert.ok(css.includes('transition: background-color 200ms ease'));
    assert.ok(css.includes('@media (prefers-reduced-motion: reduce)'));

    const bar = pre.nextElementSibling;
    const copyBtn = bar.querySelector('button[data-ag-cc-action="copy"]');
    const pill = copyBtn.querySelector('.ag-cc-copy-pill');
    const copySvg = copyBtn.querySelector('.ag-cc-svg-copy');
    const checkSvg = copyBtn.querySelector('.ag-cc-svg-check');
    assert.ok(pill && copySvg && checkSvg);
    assert.equal(copySvg.querySelectorAll('rect').length, 1);
    assert.equal(copySvg.querySelectorAll('path').length, 1);
    assert.equal(checkSvg.querySelectorAll('circle').length, 0, 'Checkmark must be pure polyline/path without outer circle');
    assert.equal(checkSvg.querySelectorAll('path').length, 1);
    assert.equal(copyBtn.textContent, 'Copy');

    copyBtn.click();
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(copyBtn.getAttribute('data-ag-cc-copied'), 'true');
    assert.equal(copyBtn.getAttribute('data-ag-cc-fade'), 'in');
    assert.equal(copyBtn.textContent, 'Copied');
    assert.equal(holdTimers.length, 1);
    assert.ok(holdTimers[0].delay >= 1500 && holdTimers[0].delay <= 2000);

    copyBtn.click();
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(holdTimers[0].cleared, true);
    assert.equal(holdTimers.length, 2);
    assert.equal(copyBtn.getAttribute('data-ag-cc-copied'), 'true');
    assert.equal(copyBtn.textContent, 'Copied');

    holdTimers[1].fire();
    assert.equal(copyBtn.getAttribute('data-ag-cc-copied'), null);
    assert.equal(copyBtn.getAttribute('data-ag-cc-fade'), null);
    assert.equal(copyBtn.textContent, 'Copy');

    win.setReducedMotion(true);
    copyBtn.click();
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(copyBtn.getAttribute('data-ag-cc-copied'), 'true');
    assert.equal(copyBtn.getAttribute('data-ag-cc-fade'), null, 'Reduced motion must suppress fade keyframe trigger');
    holdTimers[2].fire();

    win.setReducedMotion(false);
    shouldSucceed = false;
    copyBtn.click();
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(copyBtn.getAttribute('data-ag-cc-copied'), null);
    assert.equal(copyBtn.getAttribute('data-ag-cc-copy-error'), 'true');
    assert.equal(copyBtn.textContent, 'Copy failed');
    holdTimers[3].fire();
    assert.equal(copyBtn.getAttribute('data-ag-cc-copy-error'), null);
    assert.equal(copyBtn.textContent, 'Copy');

    ctrl.dispose();
  } finally {
    global.setTimeout = realSetTimeout;
    global.clearTimeout = realClearTimeout;
  }
});

test('W40-03: Chromium E2E verifies right-anchor leftward expansion, 0px neighbor button jump across long/short locales, dark #2E342B/#7FB766 & light adaptive sage colors', async (t) => {
  const ccSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'code-block-collapse.js'), 'utf8');
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<style>
  html, body { margin: 0; padding: 24px; background: #181a1f; color: #e5e7eb; font-family: system-ui, -apple-system, "Segoe UI", sans-serif; }
  main { max-width: 720px; }
  pre { margin: 0; padding: 12px; border-radius: 10px 10px 0 0; background: #20232a; }
</style>
<script src="/code-block-collapse.js"></script>
</head>
<body>
  <main data-testid="conversation-view">
    <pre id="target-pre"><code>${Array.from({ length: 18 }, (_, i) => `const sampleLine_${i + 1} = ${i + 1};`).join('\n')}</code></pre>
  </main>
  <script>
    (async () => {
      try {
        let allowCopy = true;
        const ctrl = window.AGCodeBlockCollapse.createCodeBlockCollapseController({
          document,
          window,
          lang: 'en',
          prefs: { enabled: true, thresholdLines: 12, previewLines: 6 },
          copyText: async () => allowCopy
        });
        ctrl.start();

        const pre = document.getElementById('target-pre');
        const bar = pre.nextElementSibling;
        const toggleBtn = bar.querySelector('button[data-ag-cc-action="toggle"]');
        const copyBtn = bar.querySelector('button[data-ag-cc-action="copy"]');
        const pill = copyBtn.querySelector('.ag-cc-copy-pill');

        const idlePillCs = getComputedStyle(pill);
        const darkIdle = {
          bg: idlePillCs.backgroundColor,
          fg: idlePillCs.color,
          radius: idlePillCs.borderTopLeftRadius,
          borderWidth: idlePillCs.borderTopWidth,
          boxShadow: idlePillCs.boxShadow
        };

        const geometryChecks = [];
        for (const lang of ['en', 'zh-CN', 'de', 'ru', 'vi', 'si', 'pl', 'ja']) {
          ctrl.setPrefs({ enabled: false, thresholdLines: 12, previewLines: 6 });
          ctrl.setLang(lang);
          ctrl.setPrefs({ enabled: true, thresholdLines: 12, previewLines: 6 });
          const curBar = pre.nextElementSibling;
          const curToggle = curBar.querySelector('button[data-ag-cc-action="toggle"]');
          const curCopy = curBar.querySelector('button[data-ag-cc-action="copy"]');
          const curPill = curCopy.querySelector('.ag-cc-copy-pill');

          await new Promise((r) => requestAnimationFrame(r));
          const beforeToggle = curToggle.getBoundingClientRect();
          const beforePill = curPill.getBoundingClientRect();

          allowCopy = true;
          curCopy.click();
          await new Promise((r) => setTimeout(r, 30));
          const afterToggle = curToggle.getBoundingClientRect();
          const afterPill = curPill.getBoundingClientRect();

          geometryChecks.push({
            lang,
            toggleLeftDelta: Math.abs(afterToggle.left - beforeToggle.left),
            toggleRightDelta: Math.abs(afterToggle.right - beforeToggle.right),
            pillRightDelta: Math.abs(afterPill.right - beforePill.right),
            beforePillW: beforePill.width,
            afterPillW: afterPill.width,
            noOverlap: afterToggle.right <= afterPill.left + 0.5
          });
        }

        ctrl.setPrefs({ enabled: false, thresholdLines: 12, previewLines: 6 });
        ctrl.setLang('en');
        ctrl.setPrefs({ enabled: true, thresholdLines: 12, previewLines: 6 });
        const finalBar = pre.nextElementSibling;
        const finalCopyBtn = finalBar.querySelector('button[data-ag-cc-action="copy"]');
        const finalPill = finalCopyBtn.querySelector('.ag-cc-copy-pill');

        allowCopy = true;
        finalCopyBtn.click();
        await new Promise((r) => setTimeout(r, 220));
        const copiedPillCs = getComputedStyle(finalPill);
        const darkCopied = {
          bg: copiedPillCs.backgroundColor,
          fg: copiedPillCs.color,
          radius: copiedPillCs.borderTopLeftRadius,
          transform: copiedPillCs.transform
        };

        document.documentElement.setAttribute('data-theme', 'light');
        await new Promise((r) => setTimeout(r, 220));
        const lightCopiedCs = getComputedStyle(finalPill);
        const lightCopied = {
          bg: lightCopiedCs.backgroundColor,
          fg: lightCopiedCs.color
        };

        allowCopy = false;
        finalCopyBtn.click();
        await new Promise((r) => setTimeout(r, 30));
        const failedHasCopiedAttr = finalCopyBtn.hasAttribute('data-ag-cc-copied');
        const failedHasErrAttr = finalCopyBtn.getAttribute('data-ag-cc-copy-error') === 'true';

        await fetch('/__report__', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            result: {
              darkIdle,
              darkCopied,
              lightCopied,
              geometryChecks,
              failedHasCopiedAttr,
              failedHasErrAttr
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
  assert.equal(r.darkIdle.bg, 'rgba(0, 0, 0, 0)');
  assert.equal(r.darkIdle.fg, 'rgb(210, 210, 215)');
  assert.equal(r.darkIdle.radius, '6px');
  assert.equal(r.darkIdle.borderWidth, '0px');
  assert.equal(r.darkIdle.boxShadow, 'none');

  assert.equal(r.darkCopied.bg, 'rgb(46, 52, 43)');
  assert.equal(r.darkCopied.fg, 'rgb(127, 183, 102)');
  assert.equal(r.darkCopied.radius, '6px');
  assert.equal(r.darkCopied.transform, 'none');

  assert.equal(r.lightCopied.bg, 'rgba(63, 125, 56, 0.13)');
  assert.equal(r.lightCopied.fg, 'rgb(59, 122, 54)');

  assert.equal(r.failedHasCopiedAttr, false);
  assert.equal(r.failedHasErrAttr, true);

  for (const g of r.geometryChecks) {
    assert.ok(g.toggleLeftDelta <= 0.5, `Neighbor toggleBtn jumped horizontally on ${g.lang}: delta=${g.toggleLeftDelta}`);
    assert.ok(g.toggleRightDelta <= 0.5, `Neighbor toggleBtn right edge shifted on ${g.lang}: delta=${g.toggleRightDelta}`);
    assert.ok(g.pillRightDelta <= 0.5, `Copy pill right anchor shifted on ${g.lang}: delta=${g.pillRightDelta}`);
    assert.equal(g.noOverlap, true, `Copy pill overlapped neighbor toggleBtn on ${g.lang}`);
  }
  const enCheck = r.geometryChecks.find((g) => g.lang === 'en');
  assert.ok(enCheck.afterPillW > enCheck.beforePillW, 'English Copied pill should naturally extend leftward wider than Copy');
});
