'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const auxFileTabs = require('../src/renderer/aux-file-tabs');
const AGContextMenuHub = require('../src/renderer/context-menu-hub');

function createAuxMockDom() {
  let activeEl = null;

  function matchesSel(el, sel) {
    const s = String(sel || '').trim();
    if (!s || !el || el.nodeType !== 1) return false;
    if (s.includes(',')) return s.split(',').some((p) => matchesSel(el, p));
    if (s.startsWith('.')) return String(el.className || '').split(/\s+/).includes(s.slice(1));
    const combo = s.match(/^([a-z0-9_-]+)?((?:\[[^\]]+\])+)$/i);
    if (combo) {
      const [, tag, attrPart] = combo;
      if (tag && el.tagName !== tag.toUpperCase()) return false;
      const attrRe = /\[([^=\]]+)(?:="([^"]*)")?\]/g;
      let m;
      while ((m = attrRe.exec(attrPart)) !== null) {
        const val = el.getAttribute(m[1]);
        if (m[2] === undefined) {
          if (val === null) return false;
        } else if (val !== m[2]) {
          return false;
        }
      }
      return true;
    }
    return el.tagName === s.toUpperCase();
  }

  function makeEl(tag = 'div') {
    const attrs = new Map();
    const listeners = new Map();
    let _innerHtml = '';
    const el = {
      tagName: String(tag).toUpperCase(),
      nodeType: 1,
      id: '',
      className: '',
      tabIndex: -1,
      children: [],
      parentElement: null,
      style: { cssText: '' },
      hidden: false,
      disabled: false,
      value: '',
      textContent: '',
      src: '',
      srcdoc: '',
      isConnected: true,
      focusCount: 0,
      get innerHTML() { return _innerHtml; },
      set innerHTML(v) {
        _innerHtml = String(v || '');
        if (!_innerHtml) el.children = [];
      },
      focus() {
        el.focusCount += 1;
        activeEl = el;
      },
      setAttribute(k, v) {
        attrs.set(k, String(v));
        if (k === 'id') el.id = String(v);
        if (k === 'class') el.className = String(v);
      },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      hasAttribute(k) { return attrs.has(k); },
      removeAttribute(k) { attrs.delete(k); },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      removeEventListener(type, fn) {
        if (!listeners.has(type)) return;
        listeners.set(type, listeners.get(type).filter((f) => f !== fn));
      },
      dispatch(type, ev = {}) {
        const payload = {
          target: el,
          preventDefault() { this.defaultPrevented = true; },
          stopPropagation() { this.propagationStopped = true; },
          ...ev
        };
        for (const fn of [...(listeners.get(type) || [])]) fn(payload);
        return payload;
      },
      appendChild(c) {
        c.parentElement = el;
        el.children.push(c);
        return c;
      },
      append(...nodes) {
        for (const n of nodes) el.appendChild(n);
      },
      insertBefore(c, ref) {
        c.parentElement = el;
        const idx = el.children.indexOf(ref);
        if (idx >= 0) el.children.splice(idx, 0, c);
        else el.children.push(c);
        return c;
      },
      remove() {
        if (el.parentElement) {
          el.parentElement.children = el.parentElement.children.filter((x) => x !== el);
          el.parentElement = null;
        }
      },
      attachShadow() {
        el.shadowRoot = makeEl('#shadow');
        return el.shadowRoot;
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = (root) => {
          for (const c of root.children) {
            if (matchesSel(c, sel)) out.push(c);
            walk(c);
          }
        };
        walk(el);
        return out;
      },
      querySelector(sel) { return el.querySelectorAll(sel)[0] || null; },
      closest(sel) {
        let cur = el;
        while (cur) {
          if (matchesSel(cur, sel)) return cur;
          cur = cur.parentElement;
        }
        return null;
      }
    };
    return el;
  }

  const head = makeEl('head');
  const stripEl = makeEl('div');
  stripEl.setAttribute('data-side-panel-strip', 'true');
  const bodyEl = makeEl('div');
  bodyEl.setAttribute('data-side-panel-body', 'true');

  const doc = {
    head,
    get activeElement() { return activeEl; },
    createElement: makeEl,
    getElementById(id) {
      return [...head.children, ...stripEl.children, ...bodyEl.children].find((n) => n.id === id) || null;
    },
    querySelector(sel) {
      if (sel.includes('data-side-panel-strip')) return stripEl;
      if (sel.includes('data-side-panel-body')) return bodyEl;
      return stripEl.querySelector(sel) || bodyEl.querySelector(sel);
    },
    querySelectorAll(sel) {
      return [...stripEl.querySelectorAll(sel), ...bodyEl.querySelectorAll(sel)];
    }
  };
  const win = { getComputedStyle: () => ({ position: 'relative' }) };

  return { doc, win, stripEl, bodyEl };
}

function createMenuMockDom() {
  const docListeners = new Map();
  const winListeners = new Map();
  const observers = [];
  let docActiveElement = null;
  let previewHeaderQueryCount = 0;

  function matchesSimpleSelector(el, sel) {
    const s = String(sel || '').trim();
    if (!s || !el || el.nodeType !== 1) return false;
    if (s.includes(',')) return s.split(',').some((part) => matchesSimpleSelector(el, part));
    if (s.startsWith('#')) return el.id === s.slice(1);
    if (s.startsWith('.')) return String(el.className || '').split(/\s+/).includes(s.slice(1));
    const attrOnly = s.match(/^\[([^=\]^$*]+)(?:([*^$]?=)"([^"]*)")?\]$/);
    if (attrOnly) {
      const val = el.getAttribute(attrOnly[1]);
      if (attrOnly[2] === undefined) return val !== null;
      if (val === null) return false;
      if (attrOnly[2] === '=') return val === attrOnly[3];
      if (attrOnly[2] === '^=') return val.startsWith(attrOnly[3]);
      if (attrOnly[2] === '*=') return val.includes(attrOnly[3]);
      if (attrOnly[2] === '$=') return val.endsWith(attrOnly[3]);
      return false;
    }
    const tagAttr = s.match(/^([a-zA-Z0-9_-]+)\[([^=\]^$*]+)(?:([*^$]?=)"([^"]*)")?\]$/);
    if (tagAttr) {
      if (el.tagName !== tagAttr[1].toUpperCase()) return false;
      const val = el.getAttribute(tagAttr[2]);
      if (tagAttr[3] === undefined) return val !== null;
      if (val === null) return false;
      if (tagAttr[3] === '=') return val === tagAttr[4];
      if (tagAttr[3] === '^=') return val.startsWith(tagAttr[4]);
      if (tagAttr[3] === '*=') return val.includes(tagAttr[4]);
      if (tagAttr[3] === '$=') return val.endsWith(tagAttr[4]);
      return false;
    }
    if (/^[a-zA-Z0-9_-]+$/.test(s)) return el.tagName === s.toUpperCase();
    return false;
  }

  function makeEl(tag, initialAttrs = {}) {
    const attrs = {};
    const listeners = new Map();
    const children = [];
    const el = {
      nodeType: 1,
      tagName: String(tag || 'div').toUpperCase(),
      id: '',
      className: '',
      style: {
        setProperty(k, v) { this[k] = String(v); },
        removeProperty(k) { delete this[k]; }
      },
      textContent: '',
      value: '',
      disabled: false,
      hidden: false,
      parentNode: null,
      get parentElement() { return this.parentNode && this.parentNode.nodeType === 1 ? this.parentNode : null; },
      children,
      childNodes: children,
      get childElementCount() { return children.filter((c) => c && c.nodeType === 1).length; },
      shadowRoot: null,
      host: null,
      activeElement: null,
      focusCount: 0,
      get isConnected() {
        let cur = this;
        let guard = 0;
        while (cur && guard < 64) {
          if (cur === doc.body || cur === doc.head || cur === doc.documentElement) return true;
          cur = cur.parentNode || cur.host || null;
          guard += 1;
        }
        return false;
      },
      getRootNode() {
        let cur = this;
        while (cur.parentNode) cur = cur.parentNode;
        return cur;
      },
      contains(target) {
        let cur = target;
        let guard = 0;
        while (cur && guard < 64) {
          if (cur === this) return true;
          cur = cur.parentNode || cur.host || null;
          guard += 1;
        }
        return false;
      },
      focus() {
        this.focusCount += 1;
        const root = this.getRootNode();
        if (root && root.host) {
          root.activeElement = this;
          docActiveElement = root.host;
        } else {
          docActiveElement = this;
        }
      },
      set innerHTML(val) {
        this._innerHTML = String(val || '');
        children.length = 0;
        if (this._innerHTML.includes('ag-cm-item-label')) {
          const lbl = makeEl('span');
          lbl.className = 'ag-cm-item-label';
          lbl.parentNode = this;
          children.push(lbl);
        }
      },
      get innerHTML() { return this._innerHTML || ''; },
      setAttribute(k, v) {
        attrs[String(k)] = String(v);
        if (k === 'id') this.id = String(v);
        if (k === 'class') this.className = String(v);
      },
      getAttribute(k) {
        return Object.prototype.hasOwnProperty.call(attrs, String(k)) ? attrs[String(k)] : null;
      },
      hasAttribute(k) {
        return Object.prototype.hasOwnProperty.call(attrs, String(k));
      },
      removeAttribute(k) {
        delete attrs[String(k)];
      },
      appendChild(child) {
        if (!child) return child;
        if (child.parentNode && child.parentNode.children) {
          const prevIdx = child.parentNode.children.indexOf(child);
          if (prevIdx >= 0) child.parentNode.children.splice(prevIdx, 1);
        }
        child.parentNode = this;
        children.push(child);
        return child;
      },
      remove() {
        if (this.parentNode && this.parentNode.children) {
          const idx = this.parentNode.children.indexOf(this);
          if (idx >= 0) this.parentNode.children.splice(idx, 1);
        }
        this.parentNode = null;
      },
      attachShadow() {
        const sr = makeEl('shadow-root');
        sr.nodeType = 11;
        sr.host = this;
        sr.parentNode = null;
        this.shadowRoot = sr;
        return sr;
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
      dispatchEvent(type, ev = {}) {
        const payload = {
          target: ev.target || this,
          key: ev.key,
          defaultPrevented: false,
          preventDefault() { this.defaultPrevented = true; },
          stopPropagation() { this.propagationStopped = true; },
          composedPath() {
            const pathArr = [];
            let cur = payload.target;
            let guard = 0;
            while (cur && guard < 64) {
              pathArr.push(cur);
              cur = cur.parentNode || cur.host || null;
              guard += 1;
            }
            return pathArr;
          },
          ...ev
        };
        for (const fn of [...(listeners.get(type) || [])]) fn(payload);
        return payload;
      },
      click() { return this.dispatchEvent('click', { target: this }); },
      getBoundingClientRect() { return { left: 100, right: 320, top: 80, bottom: 260, width: 220, height: 180 }; },
      matches(sel) { return matchesSimpleSelector(this, sel); },
      closest(sel) {
        let cur = this;
        let guard = 0;
        while (cur && guard < 64) {
          if (matchesSimpleSelector(cur, sel)) return cur;
          cur = cur.parentElement;
          guard += 1;
        }
        return null;
      },
      querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
      querySelectorAll(sel) {
        const out = [];
        const walk = (node) => {
          for (const ch of (node.children || [])) {
            if (matchesSimpleSelector(ch, sel)) out.push(ch);
            walk(ch);
          }
        };
        walk(this);
        return out;
      }
    };
    for (const [k, v] of Object.entries(initialAttrs)) el.setAttribute(k, v);
    return el;
  }

  class FakeMutationObserver {
    constructor(cb) {
      this.cb = cb;
      this.active = false;
      observers.push(this);
    }
    observe() { this.active = true; }
    disconnect() { this.active = false; }
    trigger(records) {
      if (this.active) this.cb(records);
    }
  }

  const documentElement = makeEl('html');
  const head = makeEl('head');
  const body = makeEl('body');
  documentElement.appendChild(head);
  documentElement.appendChild(body);
  docActiveElement = body;

  const doc = {
    documentElement,
    head,
    body,
    hidden: false,
    get activeElement() { return docActiveElement; },
    createElement: (tag) => makeEl(tag),
    getElementById(id) {
      const walk = (node) => {
        if (!node) return null;
        if (node.id === id) return node;
        for (const ch of (node.children || [])) {
          const hit = walk(ch);
          if (hit) return hit;
        }
        return null;
      };
      return walk(documentElement);
    },
    querySelector(sel) { return documentElement.querySelector(sel); },
    querySelectorAll(sel) {
      if (String(sel || '').includes('file-preview-header')) previewHeaderQueryCount += 1;
      return documentElement.querySelectorAll(sel);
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
    dispatchEvent(type, ev = {}) {
      const payload = {
        target: ev.target || docActiveElement || body,
        key: ev.key,
        button: ev.button || 0,
        clientX: ev.clientX || 0,
        clientY: ev.clientY || 0,
        defaultPrevented: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this.propagationStopped = true; },
        composedPath() {
          const pathArr = [];
          let cur = payload.target;
          let guard = 0;
          while (cur && guard < 64) {
            pathArr.push(cur);
            cur = cur.parentNode || cur.host || null;
            guard += 1;
          }
          return pathArr;
        },
        ...ev
      };
      for (const fn of [...(docListeners.get(type) || [])]) fn(payload);
      return payload;
    }
  };

  const clipboardCopies = [];
  const win = {
    innerWidth: 1280,
    innerHeight: 800,
    MutationObserver: FakeMutationObserver,
    navigator: {
      platform: 'Win32',
      clipboard: {
        async writeText(txt) { clipboardCopies.push(txt); }
      }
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
    }
  };

  return {
    doc,
    win,
    makeEl,
    observers,
    clipboardCopies,
    getPreviewHeaderQueryCount: () => previewHeaderQueryCount,
    resetPreviewHeaderQueryCount: () => { previewHeaderQueryCount = 0; }
  };
}

test('R17-07.1: HTML preview ticket iframe strips allow-same-origin and safely appends scripts query parameter', async () => {
  const auxSrc = fs.readFileSync(path.join(__dirname, '../src/renderer/aux-file-tabs.js'), 'utf8');
  assert.equal(auxSrc.includes('allow-scripts allow-same-origin'), false);

  assert.equal(
    auxFileTabs.appendPreviewTicketScriptsParam('http://127.0.0.1:19000/preview/abc/index.html', false),
    'http://127.0.0.1:19000/preview/abc/index.html?scripts=0'
  );
  assert.equal(
    auxFileTabs.appendPreviewTicketScriptsParam('http://127.0.0.1:19000/preview/abc/index.html?v=2', true),
    'http://127.0.0.1:19000/preview/abc/index.html?v=2&scripts=1'
  );
  assert.equal(
    auxFileTabs.appendPreviewTicketScriptsParam('http://127.0.0.1:19000/preview/abc/index.html?v=2&scripts=0#app', true),
    'http://127.0.0.1:19000/preview/abc/index.html?v=2&scripts=1#app'
  );

  const { doc, win } = createAuxMockDom();
  let ticketSeq = 0;
  const ctrl = auxFileTabs.createAuxFileTabsController({
    document: doc,
    window: win,
    lang: 'en',
    onReadFile: async ({ path: p }) => ({
      ok: true,
      realPath: p,
      workspaceRoot: 'D:\\ws',
      name: 'demo.html',
      ext: '.html',
      content: '<!doctype html><html><head><title>Demo</title></head><body><h1>OK</h1></body></html>',
      mtimeMs: 1000,
      sizeBytes: 82,
      editable: true,
      isBinary: false
    }),
    onWorkspaceFs: async (req) => {
      if (req.action === 'createHtmlPreviewTicket') {
        const id = ++ticketSeq;
        return {
          ok: true,
          token: `tok-${id}`,
          url: `http://127.0.0.1:19000/preview/tok-${id}/demo.html?cache=1`,
          allowScripts: Boolean(req.allowScripts)
        };
      }
      return { ok: true };
    }
  });

  const opened = await ctrl.openFile('D:\\ws\\demo.html', { workspaceRoot: 'D:\\ws' });
  assert.equal(opened.ok, true);
  const iframeStatic = ctrl.getBodyHost().shadowRoot.querySelector('[data-testid="ag-aux-html-sandbox-iframe"]');
  assert.ok(iframeStatic);
  assert.equal(iframeStatic.getAttribute('sandbox'), '');
  assert.equal(iframeStatic.src, 'http://127.0.0.1:19000/preview/tok-1/demo.html?cache=1&scripts=0');

  const toggleBtn = ctrl.getBodyHost().shadowRoot.querySelector('[data-testid="ag-aux-html-toggle-scripts"]');
  toggleBtn.dispatch('click');
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));

  const iframeScripts = ctrl.getBodyHost().shadowRoot.querySelector('[data-testid="ag-aux-html-sandbox-iframe"]');
  assert.ok(iframeScripts);
  assert.equal(iframeScripts.getAttribute('sandbox'), 'allow-scripts');
  assert.equal(iframeScripts.getAttribute('sandbox').includes('allow-same-origin'), false);
  assert.equal(iframeScripts.src, 'http://127.0.0.1:19000/preview/tok-2/demo.html?cache=1&scripts=1');

  ctrl.dispose();
});

test('R17-07.2: buildSafeHtmlSandboxSrcdoc injects CSP meta inside head while blocking comment spoofing', () => {
  const fullHtml = '<!doctype html>\n<html lang="en">\n  <head data-x="1">\n    <title>Test</title>\n  </head>\n  <body><p>Hi</p></body>\n</html>';
  const outFull = auxFileTabs.buildSafeHtmlSandboxSrcdoc(fullHtml, false);
  const headOpenEnd = outFull.indexOf('<head data-x="1">') + '<head data-x="1">'.length;
  const metaIdx = outFull.indexOf('<meta http-equiv="Content-Security-Policy"');
  const titleIdx = outFull.indexOf('<title>Test</title>');
  const headCloseIdx = outFull.indexOf('</head>');
  assert.equal(metaIdx, headOpenEnd);
  assert.ok(metaIdx < titleIdx && titleIdx < headCloseIdx);

  const noHeadHtml = '<!doctype html><html><body><h1>BodyOnly</h1></body></html>';
  const outNoHead = auxFileTabs.buildSafeHtmlSandboxSrcdoc(noHeadHtml, true);
  assert.match(outNoHead, /^<!doctype html><html><head><meta http-equiv="Content-Security-Policy"[^>]+><\/head><body><h1>BodyOnly<\/h1><\/body><\/html>$/i);

  const spoofed = '<!doctype html><!-- <head> --><script>fetch("http://127.0.0.1:9022/")</script>';
  const outSpoofed = auxFileTabs.buildSafeHtmlSandboxSrcdoc(spoofed, true);
  assert.match(outSpoofed, /^<!doctype html><head><meta http-equiv="Content-Security-Policy"[^>]+><\/head><!-- <head> -->/i);

  const fragment = '<div>fragment</div>';
  const outFrag = auxFileTabs.buildSafeHtmlSandboxSrcdoc(fragment, false);
  assert.match(outFrag, /^<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy"[^>]+><\/head><body><div>fragment<\/div><\/body><\/html>$/i);
});

test('R17-07.3: applyPathRelocation and handleWorkspaceFileMutated automatically renew HTML preview tickets and rerender', async () => {
  const { doc, win } = createAuxMockDom();
  let seq = 0;
  const ticketReqs = [];
  const releasedTokens = [];

  const ctrl = auxFileTabs.createAuxFileTabsController({
    document: doc,
    window: win,
    lang: 'en',
    onReadFile: async ({ path: p }) => ({
      ok: true,
      realPath: p,
      workspaceRoot: 'D:\\ws',
      name: path.win32.basename(p),
      ext: '.html',
      content: '<!doctype html><html><head></head><body><h1>Page</h1></body></html>',
      mtimeMs: 1000,
      sizeBytes: 64,
      editable: true,
      isBinary: false
    }),
    onWorkspaceFs: async (req) => {
      if (req.action === 'createHtmlPreviewTicket') {
        ticketReqs.push({ path: req.path, allowScripts: req.allowScripts });
        const n = ++seq;
        return {
          ok: true,
          token: `tok-${n}`,
          url: `http://127.0.0.1:19001/preview/tok-${n}/${encodeURIComponent(path.win32.basename(req.path))}`,
          allowScripts: Boolean(req.allowScripts)
        };
      }
      if (req.action === 'releaseHtmlPreviewTicket') {
        releasedTokens.push(req.token);
        return { ok: true, released: true };
      }
      return { ok: true };
    }
  });

  await ctrl.openFile('D:\\ws\\dir1\\page.html', { workspaceRoot: 'D:\\ws' });
  assert.equal(ticketReqs.length, 1);
  assert.match(ctrl.getBodyHost().shadowRoot.querySelector('[data-testid="ag-aux-html-sandbox-iframe"]').src, /tok-1\/page\.html\?scripts=0$/);

  ctrl.handleWorkspaceFileMutated({
    ok: true,
    action: 'rename',
    oldPath: 'D:\\ws\\dir1\\page.html',
    realPath: 'D:\\ws\\dir1\\renamed.html',
    name: 'renamed.html'
  });
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
  assert.ok(releasedTokens.includes('tok-1'));
  assert.equal(ticketReqs.length, 2);
  assert.equal(ticketReqs[1].path, 'D:\\ws\\dir1\\renamed.html');
  const iframeAfterRename = ctrl.getBodyHost().shadowRoot.querySelector('[data-testid="ag-aux-html-sandbox-iframe"]');
  assert.match(iframeAfterRename.src, /tok-2\/renamed\.html\?scripts=0$/);
  assert.equal(iframeAfterRename.getAttribute('sandbox'), '');

  ctrl.handleWorkspaceFileMutated({
    ok: true,
    action: 'move',
    items: [{ oldPath: 'D:\\ws\\dir1', realPath: 'D:\\ws\\dir2', name: 'dir2' }]
  });
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
  assert.ok(releasedTokens.includes('tok-2'));
  assert.equal(ticketReqs.length, 3);
  assert.equal(ticketReqs[2].path, 'D:\\ws\\dir2\\renamed.html');
  assert.match(ctrl.getBodyHost().shadowRoot.querySelector('[data-testid="ag-aux-html-sandbox-iframe"]').src, /tok-3\/renamed\.html\?scripts=0$/);

  ctrl.handleWorkspaceFileMutated({
    ok: true,
    action: 'modify',
    realPath: 'D:\\ws\\dir2\\renamed.html'
  });
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
  assert.ok(releasedTokens.includes('tok-3'));
  assert.equal(ticketReqs.length, 4);
  assert.equal(ticketReqs[3].path, 'D:\\ws\\dir2\\renamed.html');
  assert.match(ctrl.getBodyHost().shadowRoot.querySelector('[data-testid="ag-aux-html-sandbox-iframe"]').src, /tok-4\/renamed\.html\?scripts=0$/);

  ctrl.dispose();
});

test('R17-07.4: file tab strip implements roving tabIndex and ArrowLeft/ArrowRight/Home/End keyboard navigation', async () => {
  const { doc, win, stripEl } = createAuxMockDom();
  const ctrl = auxFileTabs.createAuxFileTabsController({
    document: doc,
    window: win,
    lang: 'en',
    onReadFile: async ({ path: p }) => ({
      ok: true,
      realPath: p,
      workspaceRoot: 'D:\\ws',
      name: path.win32.basename(p),
      ext: '.txt',
      content: `content of ${p}`,
      mtimeMs: 1000,
      sizeBytes: 20,
      editable: true,
      isBinary: false
    })
  });

  await ctrl.openFile('D:\\ws\\a.txt', { workspaceRoot: 'D:\\ws' });
  await ctrl.openFile('D:\\ws\\b.txt', { workspaceRoot: 'D:\\ws' });
  await ctrl.openFile('D:\\ws\\c.txt', { workspaceRoot: 'D:\\ws' });

  const getTabButtons = () => stripEl.querySelectorAll('button[role="tab"]');
  let btns = getTabButtons();
  assert.equal(btns.length, 3);
  assert.deepEqual(btns.map((b) => b.tabIndex), [-1, -1, 0]);
  assert.deepEqual(btns.map((b) => b.getAttribute('aria-selected')), ['false', 'false', 'true']);

  btns[2].dispatch('keydown', { key: 'ArrowRight' });
  btns = getTabButtons();
  assert.equal(ctrl.getActiveTabId(), btns[0].getAttribute('data-tab-id'));
  assert.deepEqual(btns.map((b) => b.tabIndex), [0, -1, -1]);
  assert.equal(doc.activeElement, btns[0]);

  btns[0].dispatch('keydown', { key: 'ArrowLeft' });
  btns = getTabButtons();
  assert.equal(ctrl.getActiveTabId(), btns[2].getAttribute('data-tab-id'));
  assert.deepEqual(btns.map((b) => b.tabIndex), [-1, -1, 0]);
  assert.equal(doc.activeElement, btns[2]);

  btns[2].dispatch('keydown', { key: 'Home' });
  btns = getTabButtons();
  assert.equal(ctrl.getActiveTabId(), btns[0].getAttribute('data-tab-id'));
  assert.deepEqual(btns.map((b) => b.tabIndex), [0, -1, -1]);
  assert.equal(doc.activeElement, btns[0]);

  btns[0].dispatch('keydown', { key: 'End' });
  btns = getTabButtons();
  assert.equal(ctrl.getActiveTabId(), btns[2].getAttribute('data-tab-id'));
  assert.deepEqual(btns.map((b) => b.tabIndex), [-1, -1, 0]);
  assert.equal(doc.activeElement, btns[2]);

  ctrl.deactivateFileTabs();
  btns = getTabButtons();
  assert.deepEqual(btns.map((b) => b.tabIndex), [0, -1, -1]);

  ctrl.dispose();
});

test('R17-08.1: decodeLocalPathForCopy and client policy strip :L42/:L10-L20/#L10-L20/:12:5/(12, 4) to block HTML guard and exe bypass', async () => {
  const cases = [
    ['D:\\ws\\huge.html:L12', 'D:\\ws\\huge.html', '.html', true, 'normal'],
    ['D:\\ws\\huge.html:L10-L20', 'D:\\ws\\huge.html', '.html', true, 'normal'],
    ['D:\\ws\\huge.html#L10-L20', 'D:\\ws\\huge.html', '.html', true, 'normal'],
    ['file:///D:/ws/huge.html%23L10-L20', 'D:\\ws\\huge.html', '.html', true, 'normal'],
    ['D:\\ws\\huge.html:12:5', 'D:\\ws\\huge.html', '.html', true, 'normal'],
    ['D:\\ws\\huge.html(12, 4)', 'D:\\ws\\huge.html', '.html', true, 'normal'],
    ['D:\\ws\\payload.exe:L10', 'D:\\ws\\payload.exe', '.exe', false, 'blocked_binary'],
    ['D:\\ws\\payload.exe:L10-L20', 'D:\\ws\\payload.exe', '.exe', false, 'blocked_binary'],
    ['D:\\ws\\payload.exe#L10-L20', 'D:\\ws\\payload.exe', '.exe', false, 'blocked_binary'],
    ['D:\\ws\\payload.exe:12:5', 'D:\\ws\\payload.exe', '.exe', false, 'blocked_binary'],
    ['D:\\ws\\payload.exe(12, 4)', 'D:\\ws\\payload.exe', '.exe', false, 'blocked_binary'],
    ['D:\\ws\\payload.exe (12, 4)', 'D:\\ws\\payload.exe', '.exe', false, 'blocked_binary'],
    ['D:\\ws\\deploy.ps1:L1-L5', 'D:\\ws\\deploy.ps1', '.ps1', false, 'script_as_text'],
    ['D:\\ws\\report (1).pdf', 'D:\\ws\\report (1).pdf', '.pdf', false, 'normal']
  ];

  for (const [input, expectedPath, expectedExt, expectedIsHtml, expectedTier] of cases) {
    assert.equal(AGContextMenuHub.decodeLocalPathForCopy(input, 'win32'), expectedPath, `decode failed for ${input}`);
    const policy = AGContextMenuHub.classifyLocalFilePathClient(input);
    assert.equal(policy.ext, expectedExt, `ext failed for ${input}`);
    assert.equal(policy.isHtml, expectedIsHtml, `isHtml failed for ${input}`);
    assert.equal(policy.tier, expectedTier, `tier failed for ${input}`);
  }

  const { doc, win, makeEl, clipboardCopies } = createMenuMockDom();
  const agentResp = makeEl('div', { 'data-testid': 'agent-response' });
  const htmlCode = makeEl('code');
  htmlCode.textContent = 'D:\\ws\\huge.html:L12';
  const exeCode = makeEl('code');
  exeCode.textContent = 'D:\\ws\\payload.exe:L10';
  const exeParenCode = makeEl('code');
  exeParenCode.textContent = 'D:\\ws\\payload.exe(12, 4)';
  agentResp.appendChild(htmlCode);
  agentResp.appendChild(exeCode);
  agentResp.appendChild(exeParenCode);
  doc.body.appendChild(agentResp);

  const probedUris = [];
  const hub = AGContextMenuHub.createContextMenuHub({
    document: doc,
    window: win,
    lang: 'en',
    localHtmlGuardEnabled: true,
    onProbeLocalHtml: async (uri) => {
      probedUris.push(uri);
      return { ok: true, isHtml: true, risky: true, sizeBytes: 1024 * 1024 };
    },
    onOpenLocalFile: async () => ({ ok: true }),
    onRevealLocalFile: async () => ({ ok: true })
  });
  hub.start();

  const clickEv = doc.dispatchEvent('click', { target: htmlCode, button: 0 });
  assert.equal(clickEv.defaultPrevented, true);
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(probedUris, ['D:\\ws\\huge.html:L12']);
  assert.ok(hub.getHtmlGuardHost()?.shadowRoot?.querySelector('[data-testid="ag-html-guard-banner"]'));
  hub.closeHtmlGuardBanner({ restoreFocus: false });

  doc.dispatchEvent('contextmenu', { target: exeCode, clientX: 100, clientY: 100 });
  assert.equal(hub.isMenuOpen(), true);
  const exeBlockedItem = hub.getMenuHost().shadowRoot.querySelector('[data-testid="ag-cm-open-blocked"]');
  const exeDefaultItem = hub.getMenuHost().shadowRoot.querySelector('[data-testid="ag-cm-open-default"]');
  assert.ok(exeBlockedItem && exeBlockedItem.disabled === true);
  assert.equal(exeDefaultItem, null);
  hub.getMenuHost().shadowRoot.querySelector('[data-testid="ag-cm-copy-path"]').click();
  await new Promise((r) => setImmediate(r));
  assert.equal(clipboardCopies[0], 'D:\\ws\\payload.exe');

  doc.dispatchEvent('contextmenu', { target: exeParenCode, clientX: 120, clientY: 120 });
  const exeParenBlocked = hub.getMenuHost().shadowRoot.querySelector('[data-testid="ag-cm-open-blocked"]');
  assert.ok(exeParenBlocked && exeParenBlocked.disabled === true);
  hub.getMenuHost().shadowRoot.querySelector('[data-testid="ag-cm-copy-path"]').click();
  await new Promise((r) => setImmediate(r));
  assert.equal(clipboardCopies[1], 'D:\\ws\\payload.exe');

  hub.dispose();
});

test('R17-08.2: showWorkspaceTreeMenu invalidates stale verifyPath callbacks and syncs hover active index on mouseenter', async () => {
  const { doc, win, makeEl } = createMenuMockDom();
  const sidebar = makeEl('div', { 'data-testid': 'tab-file-tree-sidebar', 'data-workspace-root': 'D:\\ws' });
  const rowA = makeEl('div', { role: 'treeitem', 'data-file-path': 'D:\\ws\\a.js' });
  rowA.textContent = 'a.js';
  const rowB = makeEl('div', { role: 'treeitem', 'data-file-path': 'D:\\ws\\b.html' });
  rowB.textContent = 'b.html';
  const rowC = makeEl('div', { role: 'treeitem', 'data-file-path': 'D:\\ws\\c.txt' });
  rowC.textContent = 'c.txt';
  sidebar.appendChild(rowA);
  sidebar.appendChild(rowB);
  sidebar.appendChild(rowC);
  doc.body.appendChild(sidebar);

  const resolvers = new Map();
  const hub = AGContextMenuHub.createContextMenuHub({
    document: doc,
    window: win,
    lang: 'en',
    workspaceFileTreeContextMenuEnabled: true,
    onOpenLocalFile: async () => ({ ok: true }),
    onRevealLocalFile: async () => ({ ok: true }),
    onWorkspaceFs: (req) => {
      if (req.action === 'verifyPath') {
        return new Promise((resolve) => {
          resolvers.set(req.path, resolve);
        });
      }
      return Promise.resolve({ ok: true });
    }
  });
  hub.start();

  doc.dispatchEvent('contextmenu', { target: rowA, clientX: 100, clientY: 100 });
  doc.dispatchEvent('contextmenu', { target: rowB, clientX: 140, clientY: 140 });
  assert.equal(resolvers.has('D:\\ws\\a.js'), true);
  assert.equal(resolvers.has('D:\\ws\\b.html'), true);

  resolvers.get('D:\\ws\\b.html')({
    ok: true,
    realPath: 'D:\\ws\\b.html',
    isDirectory: false,
    relativePath: 'b.html',
    workspaceRoot: 'D:\\ws',
    protected: false
  });
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));

  assert.equal(hub.isMenuOpen(), true);
  assert.ok(hub.getMenuHost().shadowRoot.querySelector('[data-testid="ag-cm-tree-open-browser"]'));

  resolvers.get('D:\\ws\\a.js')({
    ok: true,
    realPath: 'D:\\ws\\a.js',
    isDirectory: false,
    relativePath: 'a.js',
    workspaceRoot: 'D:\\ws',
    protected: false
  });
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));

  assert.ok(hub.getMenuHost().shadowRoot.querySelector('[data-testid="ag-cm-tree-open-browser"]'));

  const menuItems = hub.getMenuHost().shadowRoot.querySelectorAll('.ag-cm-item').filter((it) => !it.disabled);
  assert.ok(menuItems.length >= 3);
  menuItems[1].dispatchEvent('mouseenter', { target: menuItems[1] });
  assert.equal(String(menuItems[1].className).includes('is-active'), true);
  assert.equal(menuItems[1].getAttribute('tabindex'), '0');
  assert.equal(menuItems[0].getAttribute('tabindex'), '-1');

  doc.dispatchEvent('keydown', { key: 'ArrowDown' });
  assert.equal(String(menuItems[2].className).includes('is-active'), true);
  assert.equal(menuItems[2].getAttribute('tabindex'), '0');
  assert.equal(String(menuItems[1].className).includes('is-active'), false);

  hub.closeMenu();
  doc.dispatchEvent('contextmenu', { target: rowC, clientX: 160, clientY: 160 });
  assert.equal(resolvers.has('D:\\ws\\c.txt'), true);
  hub.closeMenu();
  resolvers.get('D:\\ws\\c.txt')({
    ok: true,
    realPath: 'D:\\ws\\c.txt',
    isDirectory: false,
    relativePath: 'c.txt',
    workspaceRoot: 'D:\\ws',
    protected: false
  });
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
  assert.equal(hub.isMenuOpen(), false);

  hub.dispose();
});

test('R17-08.3: previewObserver short-circuits streaming mutations inside connected conversation-view while syncing external preview headers', async () => {
  const { doc, win, makeEl, observers, getPreviewHeaderQueryCount, resetPreviewHeaderQueryCount } = createMenuMockDom();
  const convView = makeEl('div', { 'data-testid': 'conversation-view' });
  const agentResp = makeEl('div', { 'data-testid': 'agent-response' });
  const para = makeEl('p');
  agentResp.appendChild(para);
  convView.appendChild(agentResp);
  doc.body.appendChild(convView);

  const hub = AGContextMenuHub.createContextMenuHub({
    document: doc,
    window: win,
    lang: 'en',
    fileLinkContextMenuEnabled: true,
    onOpenLocalFile: async () => ({ ok: true }),
    onRevealLocalFile: async () => ({ ok: true })
  });
  hub.start();

  assert.equal(observers.length, 1);
  resetPreviewHeaderQueryCount();

  for (let i = 0; i < 20; i += 1) {
    const tokenSpan = makeEl('span');
    tokenSpan.textContent = `tok${i}`;
    para.appendChild(tokenSpan);
    observers[0].trigger([{ target: para, addedNodes: [tokenSpan], type: 'childList' }]);
  }
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(getPreviewHeaderQueryCount(), 0);

  const previewHdr = makeEl('div', {
    'data-testid': 'file-preview-header',
    'data-file-path': 'D:\\ws\\demo.txt'
  });
  doc.body.appendChild(previewHdr);
  observers[0].trigger([{ target: doc.body, addedNodes: [previewHdr], type: 'childList' }]);
  await new Promise((r) => setTimeout(r, 200));

  assert.ok(getPreviewHeaderQueryCount() >= 1);
  assert.ok(previewHdr.querySelector('[data-ag-file-preview-actions="true"]'));

  hub.dispose();
});
