'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');

test('Issue #265: Light DOM injected stylesheets must contain zero :has() selectors to prevent Blink PDF TextLayer O(N^2) RecalcStyle freeze', () => {
  const lightDomModules = [
    'src/renderer/aux-quick-switch.js',
    'src/renderer/code-block-collapse.js',
    'src/renderer/sidebar-quick-pin.js',
    'src/renderer/sidebar-recent.js',
    'src/renderer/sidebar-status.js',
    'src/renderer/session-storage-ui.js',
    'src/renderer/session-batch-manager.js',
    'src/renderer/dynamic-bg.js',
    'src/renderer/host-settings.js',
    'src/renderer/main.js'
  ];

  for (const rel of lightDomModules) {
    const raw = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    const strippedComments = raw.replace(/\/\*[\s\S]*?\*\/|\/\/[^\r\n]*/g, '');
    assert.equal(
      strippedComments.includes(':has('),
      false,
      `${rel} injects styles into host Light DOM and must not contain :has(...) selectors (triggers quadratic style recalculation during PDF.js TextLayer canvas.measureText loop)`
    );
  }
});

test('Issue #265: src/i18n/i18n-runtime.js and i18n/i18n-runtime.js remain byte-identical and exempt PDF viewer containers', () => {
  const srcPath = path.join(ROOT, 'src', 'i18n', 'i18n-runtime.js');
  const distPath = path.join(ROOT, 'i18n', 'i18n-runtime.js');
  const srcContent = fs.readFileSync(srcPath, 'utf8');
  const distContent = fs.readFileSync(distPath, 'utf8');

  assert.equal(srcContent, distContent, 'src/i18n/i18n-runtime.js and i18n/i18n-runtime.js must stay byte-identical');
  for (const marker of ['textLayer', 'pdf-viewport', 'annotationLayer', 'pdf-text-layer', 'hiddenCanvasElement']) {
    assert.ok(srcContent.includes(marker), `i18n-runtime.js must explicitly exempt PDF marker "${marker}"`);
  }
});

test('Issue #265: i18n-runtime skips 2,500 PDF .textLayer spans in O(1) without translating paper words or concatenating gp.textContent', () => {
  const runtimeCode = fs.readFileSync(path.join(ROOT, 'i18n', 'i18n-runtime.js'), 'utf8');
  const zhDict = JSON.parse(fs.readFileSync(path.join(ROOT, 'src', 'i18n', 'zh-CN.json'), 'utf8'));

  let textContentGetterHitsOnLargeContainer = 0;

  function makeEl(tag, attrs = {}, children = []) {
    const node = {
      nodeType: 1,
      tagName: String(tag).toUpperCase(),
      id: attrs.id || '',
      className: attrs.className || '',
      isConnected: true,
      parentElement: null,
      parentNode: null,
      children: [],
      childNodes: [],
      _attrs: { ...attrs },
      hasAttribute(k) { return Object.prototype.hasOwnProperty.call(this._attrs, k); },
      getAttribute(k) { return Object.prototype.hasOwnProperty.call(this._attrs, k) ? String(this._attrs[k]) : null; },
      setAttribute(k, v) { this._attrs[k] = String(v); },
      removeAttribute(k) { delete this._attrs[k]; },
      closest(sel) {
        let cur = this;
        while (cur && cur.nodeType === 1) {
          const clsList = String(cur.className || '').split(/\s+/).filter(Boolean);
          const tid = cur.getAttribute('data-testid') || '';
          if (
            (sel.includes('.textLayer') && clsList.includes('textLayer')) ||
            (sel.includes('.pdf-viewport') && clsList.includes('pdf-viewport')) ||
            (sel.includes('pdf-text-layer') && tid === 'pdf-text-layer') ||
            (sel.includes('pdf-viewport') && tid === 'pdf-viewport')
          ) {
            return cur;
          }
          cur = cur.parentElement;
        }
        return null;
      }
    };
    Object.defineProperty(node, 'childElementCount', {
      get() { return this.children.length; }
    });
    Object.defineProperty(node, 'textContent', {
      get() {
        if (this.children.length > 50) textContentGetterHitsOnLargeContainer += 1;
        return this.childNodes.map((c) => (c.nodeType === 3 ? c.nodeValue : c.textContent)).join('');
      },
      set(v) {
        const t = { nodeType: 3, nodeValue: String(v), parentElement: node, parentNode: node, previousSibling: null, nextSibling: null };
        this.children = [];
        this.childNodes = [t];
      }
    });
    for (const ch of children) {
      appendNode(node, ch);
    }
    return node;
  }

  function makeText(val) {
    return { nodeType: 3, nodeValue: String(val), parentElement: null, parentNode: null, previousSibling: null, nextSibling: null };
  }

  function appendNode(parent, child) {
    const prev = parent.childNodes[parent.childNodes.length - 1] || null;
    if (prev) {
      prev.nextSibling = child;
      child.previousSibling = prev;
    }
    child.parentNode = parent;
    child.parentElement = parent;
    parent.childNodes.push(child);
    if (child.nodeType === 1) parent.children.push(child);
    return child;
  }

  let mutationCb = null;
  class FakeMutationObserver {
    constructor(cb) { mutationCb = cb; }
    observe() {}
    disconnect() {}
  }

  const body = makeEl('body');
  const html = makeEl('html', {}, [body]);
  const uiBtn = makeEl('button', { 'data-testid': 'settings-btn' }, [makeText('Settings')]);
  appendNode(body, uiBtn);

  const pdfViewport = makeEl('div', { className: 'pdf-viewport', 'data-testid': 'pdf-viewport' });
  const pageContainer = makeEl('div', { className: 'page-container', 'data-testid': 'page-container' });
  const textLayer = makeEl('div', { className: 'textLayer', 'data-testid': 'pdf-text-layer' });
  appendNode(pageContainer, textLayer);
  appendNode(pdfViewport, pageContainer);
  appendNode(body, pdfViewport);

  const sampleWords = ['Settings', 'Models', 'Overview', 'Search', 'History', 'Open', 'Close', 'Algorithm', 'Table', 'View'];
  const pdfSpans = [];
  for (let i = 0; i < 2500; i += 1) {
    const w = sampleWords[i % sampleWords.length];
    const sp = makeEl('span', { role: 'presentation' }, [makeText(w)]);
    appendNode(textLayer, sp);
    pdfSpans.push({ sp, expected: w });
  }

  const fakeDoc = {
    documentElement: html,
    body,
    title: 'Antigravity',
    readyState: 'complete',
    addEventListener() {},
    removeEventListener() {},
    querySelector() { return null; },
    querySelectorAll() { return []; },
    createTreeWalker(root) {
      const flat = [];
      (function walk(n) {
        flat.push(n);
        for (const c of (n.childNodes || [])) walk(c);
      })(root);
      let idx = 0;
      return {
        currentNode: root,
        nextNode() {
          idx += 1;
          if (idx >= flat.length) return null;
          this.currentNode = flat[idx];
          return this.currentNode;
        }
      };
    }
  };

  const sandbox = {
    __AGY_I18N_CONFIG__: { enabled: true, language: 'zh-CN', brandTitle: 'english' },
    __AGY_I18N_DATA__: zhDict,
    document: fakeDoc,
    MutationObserver: FakeMutationObserver,
    WeakMap,
    WeakSet,
    Set,
    Map,
    setTimeout: (fn) => { fn(); return 1; },
    clearTimeout: () => {},
    requestAnimationFrame: (fn) => { fn(); return 1; },
    performance: { now: () => Date.now() }
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;

  const t0 = performance.now();
  vm.runInNewContext(runtimeCode, sandbox);
  if (typeof mutationCb === 'function') {
    mutationCb([{ type: 'childList', target: textLayer, addedNodes: pdfSpans.map((x) => x.sp), removedNodes: [] }]);
  }
  const elapsedMs = performance.now() - t0;

  assert.ok(elapsedMs < 250, `Expected PDF 2,500-span mutation batch to short-circuit quickly, took ${elapsedMs.toFixed(1)}ms`);
  assert.equal(textContentGetterHitsOnLargeContainer, 0, 'Must never read .textContent on large .textLayer container');
  for (let i = 0; i < pdfSpans.length; i += 1) {
    assert.equal(
      pdfSpans[i].sp.childNodes[0].nodeValue,
      pdfSpans[i].expected,
      `PDF paper word at span #${i} must remain untranslated`
    );
  }
});
