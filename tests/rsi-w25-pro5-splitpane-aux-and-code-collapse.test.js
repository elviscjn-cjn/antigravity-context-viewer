'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const compactMod = require('../src/renderer/compact-right-pane');
const auxFileTabs = require('../src/renderer/aux-file-tabs');
const codeCollapseMod = require('../src/renderer/code-block-collapse');

function splitTopLevelSelectors(raw) {
  const out = [];
  let cur = '';
  let depthBracket = 0;
  let depthParen = 0;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (ch === '[') depthBracket += 1;
    else if (ch === ']') depthBracket = Math.max(0, depthBracket - 1);
    else if (ch === '(') depthParen += 1;
    else if (ch === ')') depthParen = Math.max(0, depthParen - 1);
    if (ch === ',' && depthBracket === 0 && depthParen === 0) {
      if (cur.trim()) out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

function parseSimpleSelector(sel) {
  let rest = String(sel || '').trim();
  const negations = [];
  rest = rest.replace(/:not\(([^)]+)\)/g, (_, inner) => {
    negations.push(parseSimpleSelector(inner));
    return '';
  });
  let tagName = '';
  const tagMatch = rest.match(/^[a-zA-Z][a-zA-Z0-9_-]*/);
  if (tagMatch) {
    tagName = tagMatch[0].toUpperCase();
    rest = rest.slice(tagMatch[0].length);
  }
  let idReq = '';
  const idMatch = rest.match(/#([a-zA-Z0-9_-]+)/);
  if (idMatch) {
    idReq = idMatch[1];
    rest = rest.replace(idMatch[0], '');
  }
  const classes = [];
  rest = rest.replace(/\.([a-zA-Z0-9_-]+)/g, (_, cls) => {
    classes.push(cls);
    return '';
  });
  const attrs = [];
  rest = rest.replace(/\[([^\]]+)\]/g, (_, inner) => {
    const m = inner.match(/^([^=^~|*$]+)(?:(\*=|\^=|=)["']?([^"']*)["']?)?$/);
    if (m) {
      attrs.push({ name: m[1].trim(), op: m[2] || '', val: m[3] !== undefined ? m[3] : null });
    }
    return '';
  });

  return (node) => {
    if (!node || node.nodeType !== 1) return false;
    if (tagName && node.tagName !== tagName) return false;
    if (idReq && node.id !== idReq) return false;
    for (const cls of classes) {
      if (!node.classList.contains(cls)) return false;
    }
    for (const attr of attrs) {
      const cur = node.getAttribute(attr.name);
      if (attr.op === '=') {
        if (cur !== attr.val) return false;
      } else if (attr.op === '^=') {
        if (cur == null || !String(cur).startsWith(attr.val)) return false;
      } else if (attr.op === '*=') {
        if (cur == null || !String(cur).includes(attr.val)) return false;
      } else if (cur === null) {
        return false;
      }
    }
    for (const negFn of negations) {
      if (negFn(node)) return false;
    }
    return true;
  };
}

function compileSelector(selector) {
  const parts = splitTopLevelSelectors(String(selector || ''));
  const matchers = parts.map((part) => {
    const tokens = part.trim().split(/\s+/).filter(Boolean);
    const fns = tokens.map((tok) => parseSimpleSelector(tok));
    return (node) => {
      if (fns.length === 0) return false;
      if (!fns[fns.length - 1](node)) return false;
      let cur = node.parentNode;
      for (let i = fns.length - 2; i >= 0; i -= 1) {
        let matched = false;
        while (cur) {
          if (fns[i](cur)) {
            matched = true;
            cur = cur.parentNode;
            break;
          }
          cur = cur.parentNode;
        }
        if (!matched) return false;
      }
      return true;
    };
  });
  return (node) => matchers.some((fn) => fn(node));
}

function createSplitTestDom(initialHref = 'https://antigravity.local/c/left-conv+right-conv?focused=right-conv') {
  class MockNode {
    constructor(tagName, ownerDocument) {
      this.tagName = String(tagName || 'div').toUpperCase();
      this.ownerDocument = ownerDocument;
      this.nodeType = 1;
      this.parentNode = null;
      this.children = [];
      this.attributes = new Map();
      this.style = { cssText: '' };
      this.listeners = new Map();
      this.hidden = false;
      this.disabled = false;
      this.title = '';
      this.type = '';
      this.value = '';
      this.readOnly = false;
      this.scrollTop = 0;
      this.scrollLeft = 0;
      this.shadowRoot = null;
      this._textContent = '';
      this._rect = { left: 320, top: 10, width: 120, height: 28, right: 440, bottom: 38 };
      this.className = '';
      this.classList = {
        add: (...cls) => {
          const set = new Set(String(this.className || '').split(/\s+/).filter(Boolean));
          for (const c of cls) if (c) set.add(c);
          this.className = Array.from(set).join(' ');
        },
        remove: (...cls) => {
          const set = new Set(String(this.className || '').split(/\s+/).filter(Boolean));
          for (const c of cls) set.delete(c);
          this.className = Array.from(set).join(' ');
        },
        contains: (c) => String(this.className || '').split(/\s+/).includes(c)
      };
    }

    get parentElement() {
      return this.parentNode && this.parentNode.nodeType === 1 ? this.parentNode : null;
    }

    get childElementCount() {
      return this.children.length;
    }

    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === this.ownerDocument.body || cur === this.ownerDocument.head || cur === this.ownerDocument.documentElement) {
          return true;
        }
        cur = cur.parentNode;
      }
      return false;
    }

    get nextSibling() {
      if (!this.parentNode) return null;
      const idx = this.parentNode.children.indexOf(this);
      return idx >= 0 && idx + 1 < this.parentNode.children.length ? this.parentNode.children[idx + 1] : null;
    }

    get nextElementSibling() {
      return this.nextSibling;
    }

    get firstChild() {
      return this.children[0] || null;
    }

    get id() {
      return this.attributes.get('id') || '';
    }

    set id(v) {
      this.attributes.set('id', String(v || ''));
    }

    get textContent() {
      if (this.children.length === 0) return this._textContent;
      return this._textContent + this.children.map((c) => c.textContent).join('');
    }

    set textContent(v) {
      this._textContent = String(v ?? '');
      this.children = [];
    }

    set innerHTML(v) {
      if (String(v || '') === '') {
        this.children = [];
        this._textContent = '';
      }
    }

    setAttribute(k, v) {
      const key = String(k);
      const val = String(v);
      this.attributes.set(key, val);
      if (key === 'class') this.className = val;
    }

    getAttribute(k) {
      const key = String(k);
      if (key === 'class') return this.className;
      return this.attributes.has(key) ? this.attributes.get(key) : null;
    }

    hasAttribute(k) {
      return this.attributes.has(String(k));
    }

    removeAttribute(k) {
      const key = String(k);
      this.attributes.delete(key);
      if (key === 'class') this.className = '';
    }

    appendChild(child) {
      if (!child) return child;
      if (child.parentNode) child.parentNode.removeChild(child);
      child.parentNode = this;
      this.children.push(child);
      return child;
    }

    append(...nodes) {
      for (const n of nodes) this.appendChild(n);
    }

    insertBefore(newNode, refNode) {
      if (!refNode) return this.appendChild(newNode);
      if (newNode.parentNode) newNode.parentNode.removeChild(newNode);
      const idx = this.children.indexOf(refNode);
      if (idx < 0) return this.appendChild(newNode);
      newNode.parentNode = this;
      this.children.splice(idx, 0, newNode);
      return newNode;
    }

    removeChild(child) {
      const idx = this.children.indexOf(child);
      if (idx >= 0) {
        this.children.splice(idx, 1);
        child.parentNode = null;
      }
      return child;
    }

    remove() {
      if (this.parentNode) this.parentNode.removeChild(this);
    }

    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode || cur.host || null;
      }
      return false;
    }

    matches(sel) {
      return compileSelector(sel)(this);
    }

    closest(sel) {
      const fn = compileSelector(sel);
      let cur = this;
      while (cur && cur.nodeType === 1) {
        if (fn(cur)) return cur;
        cur = cur.parentNode;
      }
      return null;
    }

    querySelectorAll(sel) {
      const fn = compileSelector(sel);
      const out = [];
      const walk = (node) => {
        for (const ch of node.children) {
          if (fn(ch)) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    }

    querySelector(sel) {
      return this.querySelectorAll(sel)[0] || null;
    }

    getBoundingClientRect() {
      return this._rect;
    }

    attachShadow() {
      const sr = new MockNode('shadow-root', this.ownerDocument);
      sr.host = this;
      this.shadowRoot = sr;
      return sr;
    }

    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, []);
      this.listeners.get(type).push(fn);
    }

    removeEventListener(type, fn) {
      const arr = this.listeners.get(type);
      if (!arr) return;
      const idx = arr.indexOf(fn);
      if (idx >= 0) arr.splice(idx, 1);
    }

    click() {
      const fns = (this.listeners.get('click') || []).slice();
      for (const fn of fns) {
        fn({
          target: this,
          preventDefault() {},
          stopPropagation() {}
        });
      }
    }
  }

  function makeLocation(hrefStr) {
    const loc = {
      _href: hrefStr,
      get href() { return this._href; },
      set href(v) { this._href = String(v || ''); },
      get pathname() {
        try { return new URL(this._href, 'https://antigravity.local').pathname; } catch { return '/'; }
      },
      get search() {
        try { return new URL(this._href, 'https://antigravity.local').search; } catch { return ''; }
      },
      get hash() {
        try { return new URL(this._href, 'https://antigravity.local').hash; } catch { return ''; }
      }
    };
    return loc;
  }

  const win = {
    location: makeLocation(initialHref),
    getComputedStyle: () => ({ display: 'flex', visibility: 'visible', opacity: '1', position: 'relative' }),
    requestAnimationFrame: null,
    cancelAnimationFrame: null
  };

  const doc = {
    defaultView: win,
    activeElement: null,
    hidden: false,
    visibilityState: 'visible',
    documentElement: null,
    head: null,
    body: null,
    createElement(tag) {
      return new MockNode(tag, doc);
    },
    getElementById(id) {
      const find = (node) => {
        if (!node) return null;
        if (node.id === id) return node;
        for (const ch of node.children) {
          const hit = find(ch);
          if (hit) return hit;
        }
        return null;
      };
      return find(doc.head) || find(doc.body);
    },
    querySelectorAll(sel) {
      return doc.body ? doc.body.querySelectorAll(sel) : [];
    },
    querySelector(sel) {
      return doc.body ? doc.body.querySelector(sel) : null;
    },
    addEventListener() {},
    removeEventListener() {}
  };

  doc.documentElement = new MockNode('html', doc);
  doc.head = new MockNode('head', doc);
  doc.body = new MockNode('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  return { doc, win };
}

function makeLongCodeBlock(doc, parent, lineCount = 18) {
  const pre = doc.createElement('pre');
  const code = doc.createElement('code');
  code.textContent = Array.from({ length: lineCount }, (_, idx) => `const value_${idx} = ${idx};`).join('\n') + '\n';
  pre.appendChild(code);
  parent.appendChild(pre);
  return pre;
}

test('R25-09A: findFallbackToolbarAnchor selects focused split pane toolbar in /c/<left>+_new?focused=_new and /c/<left>+<right>?focused=...', () => {
  const { doc, win } = createSplitTestDom('https://antigravity.local/c/conv-left+_new?focused=_new');

  const splitRoot = doc.createElement('div');
  splitRoot.className = 'split-root';

  const leftPane = doc.createElement('div');
  leftPane.className = 'pane-left';
  const leftHeader = doc.createElement('header');
  const leftToolbar = doc.createElement('div');
  leftToolbar.setAttribute('data-testid', 'pane-titlebar-toolbar');
  leftToolbar._rect = { left: 460, top: 8, width: 160, height: 28, right: 620, bottom: 36 };
  leftHeader.appendChild(leftToolbar);
  const leftConv = doc.createElement('div');
  leftConv.setAttribute('data-testid', 'conversation-view');
  leftConv.setAttribute('data-focused', 'false');
  leftPane.append(leftHeader, leftConv);

  const rightPane = doc.createElement('div');
  rightPane.className = 'pane-right';
  const rightHeader = doc.createElement('header');
  const rightToolbar = doc.createElement('div');
  rightToolbar.setAttribute('data-testid', 'pane-titlebar-toolbar');
  rightToolbar._rect = { left: 1080, top: 8, width: 160, height: 28, right: 1240, bottom: 36 };
  rightHeader.appendChild(rightToolbar);
  const rightHome = doc.createElement('div');
  rightHome.className = 'agy-home';
  rightPane.append(rightHeader, rightHome);

  splitRoot.append(leftPane, rightPane);
  doc.body.appendChild(splitRoot);

  const anchorNew = compactMod.findFallbackToolbarAnchor(doc);
  assert.ok(anchorNew);
  assert.equal(anchorNew.parent, rightToolbar);
  assert.equal(anchorNew.kind, 'pane-titlebar-toolbar');

  rightHome.remove();
  const rightConv = doc.createElement('div');
  rightConv.setAttribute('data-testid', 'conversation-view');
  rightConv.setAttribute('data-focused', 'true');
  rightPane.appendChild(rightConv);
  win.location.href = 'https://antigravity.local/c/conv-left+conv-right?focused=conv-right';

  const anchorRight = compactMod.findFallbackToolbarAnchor(doc);
  assert.ok(anchorRight);
  assert.equal(anchorRight.parent, rightToolbar);

  leftConv.setAttribute('data-focused', 'true');
  rightConv.setAttribute('data-focused', 'false');
  win.location.href = 'https://antigravity.local/c/conv-left+conv-right?focused=conv-left';

  const anchorLeft = compactMod.findFallbackToolbarAnchor(doc);
  assert.ok(anchorLeft);
  assert.equal(anchorLeft.parent, leftToolbar);

  leftConv.setAttribute('data-focused', 'false');
  rightConv.setAttribute('data-focused', 'false');
  win.location.href = 'https://antigravity.local/c/conv-left+conv-right?focused=conv-right';
  const anchorBySlotRight = compactMod.findFallbackToolbarAnchor(doc);
  assert.ok(anchorBySlotRight);
  assert.equal(anchorBySlotRight.parent, rightToolbar);

  win.location.href = 'https://antigravity.local/c/conv-left+conv-right?focused=conv-left';
  const anchorBySlotLeft = compactMod.findFallbackToolbarAnchor(doc);
  assert.ok(anchorBySlotLeft);
  assert.equal(anchorBySlotLeft.parent, leftToolbar);

  const ctrl = compactMod.createOverviewModeToggleController({ document: doc });
  const r1 = ctrl.sync({ displayMode: 'full', lang: 'zh-CN', theme: 'dark', force: true });
  assert.equal(r1.mounted, true);
  assert.equal(ctrl.getButtonEl().parentElement, leftToolbar);

  win.location.href = 'https://antigravity.local/c/conv-left+conv-right?focused=conv-right';
  rightConv.setAttribute('data-focused', 'true');
  const r2 = ctrl.sync({ displayMode: 'full', lang: 'zh-CN', theme: 'dark' });
  assert.equal(r2.mounted, true);
  assert.equal(ctrl.getButtonEl().parentElement, rightToolbar);
  ctrl.dispose();
});

test('R25-09A: findFallbackToolbarAnchor header fallback honors focused split pane instead of blindly picking rightmost header', () => {
  const { doc, win } = createSplitTestDom('https://antigravity.local/c/conv-left+conv-right?focused=conv-left');

  const splitRoot = doc.createElement('div');

  const leftPane = doc.createElement('div');
  const leftHeader = doc.createElement('header');
  const leftCluster = doc.createElement('div');
  const leftBtn = doc.createElement('button');
  leftBtn.setAttribute('aria-label', 'More Actions');
  leftBtn._rect = { left: 520, top: 10, width: 28, height: 24, right: 548, bottom: 34 };
  leftCluster._rect = { left: 480, top: 10, width: 80, height: 24, right: 560, bottom: 34 };
  leftCluster.appendChild(leftBtn);
  leftHeader.appendChild(leftCluster);
  const leftConv = doc.createElement('div');
  leftConv.setAttribute('data-testid', 'conversation-view');
  leftConv.setAttribute('data-focused', 'true');
  leftPane.append(leftHeader, leftConv);

  const rightPane = doc.createElement('div');
  const rightHeader = doc.createElement('header');
  const rightCluster = doc.createElement('div');
  const rightBtn = doc.createElement('button');
  rightBtn.setAttribute('aria-label', 'More Actions');
  rightBtn._rect = { left: 1180, top: 10, width: 28, height: 24, right: 1208, bottom: 34 };
  rightCluster._rect = { left: 1140, top: 10, width: 80, height: 24, right: 1220, bottom: 34 };
  rightCluster.appendChild(rightBtn);
  rightHeader.appendChild(rightCluster);
  const rightConv = doc.createElement('div');
  rightConv.setAttribute('data-testid', 'conversation-view');
  rightConv.setAttribute('data-focused', 'false');
  rightPane.append(rightHeader, rightConv);

  splitRoot.append(leftPane, rightPane);
  doc.body.appendChild(splitRoot);

  const leftAnchor = compactMod.findFallbackToolbarAnchor(doc);
  assert.ok(leftAnchor);
  assert.equal(leftAnchor.kind, 'header-right-cluster');
  assert.equal(leftAnchor.parent, leftCluster);

  leftConv.setAttribute('data-focused', 'false');
  rightConv.setAttribute('data-focused', 'true');
  win.location.href = 'https://antigravity.local/c/conv-left+conv-right?focused=conv-right';

  const rightAnchor = compactMod.findFallbackToolbarAnchor(doc);
  assert.ok(rightAnchor);
  assert.equal(rightAnchor.kind, 'header-right-cluster');
  assert.equal(rightAnchor.parent, rightCluster);
});

test('R25-09B: aux-file-tabs pairs stripEl + bodyEl and expand trigger strictly inside the focused split pane', async () => {
  const { doc, win } = createSplitTestDom('https://antigravity.local/c/conv-left+conv-right?focused=conv-right');

  const splitRoot = doc.createElement('div');
  let leftToggleClicks = 0;
  let rightToggleClicks = 0;

  function buildPane(paneId, leftOffset, initiallyOpen) {
    const pane = doc.createElement('div');
    pane.className = `pane-${paneId}`;
    pane._rect = { left: leftOffset, top: 0, width: 600, height: 800, right: leftOffset + 600, bottom: 800 };

    const header = doc.createElement('header');
    const toolbar = doc.createElement('div');
    toolbar.setAttribute('data-testid', 'pane-titlebar-toolbar');
    toolbar._rect = { left: leftOffset + 400, top: 8, width: 180, height: 28, right: leftOffset + 580, bottom: 36 };
    const toggleBtn = doc.createElement('button');
    toggleBtn.setAttribute('data-testid', 'toggle-aux-sidebar');
    toggleBtn._rect = { left: leftOffset + 520, top: 10, width: 24, height: 24, right: leftOffset + 544, bottom: 34 };
    toolbar.appendChild(toggleBtn);
    header.appendChild(toolbar);

    const conv = doc.createElement('div');
    conv.setAttribute('data-testid', 'conversation-view');
    conv.setAttribute('data-pane-id', paneId);
    conv.setAttribute('data-focused', paneId === 'conv-right' ? 'true' : 'false');
    conv._rect = { left: leftOffset, top: 40, width: 400, height: 760, right: leftOffset + 400, bottom: 800 };
    const composer = doc.createElement('div');
    composer.setAttribute('contenteditable', 'true');
    conv.appendChild(composer);

    const panelWrap = doc.createElement('div');
    panelWrap.setAttribute('data-side-panel-open', initiallyOpen ? 'true' : 'false');
    panelWrap._rect = { left: leftOffset + 400, top: 40, width: 200, height: 760, right: leftOffset + 600, bottom: 800 };
    const focusScope = doc.createElement('div');
    focusScope.setAttribute('data-side-panel-focus-scope', 'true');
    const strip = doc.createElement('div');
    strip.setAttribute('data-side-panel-strip', 'true');
    strip._rect = { left: leftOffset + 400, top: 40, width: 200, height: 32, right: leftOffset + 600, bottom: 72 };
    const body = doc.createElement('div');
    body.setAttribute('data-side-panel-body', 'true');
    const nativeView = doc.createElement('div');
    nativeView.id = `native-${paneId}`;
    body.appendChild(nativeView);
    focusScope.append(strip, body);
    panelWrap.appendChild(focusScope);

    toggleBtn.addEventListener('click', () => {
      if (paneId === 'conv-left') leftToggleClicks += 1;
      else rightToggleClicks += 1;
      panelWrap.setAttribute('data-side-panel-open', 'true');
    });

    pane.append(header, conv, panelWrap);
    return { pane, conv, composer, toggleBtn, panelWrap, strip, body, nativeView };
  }

  const left = buildPane('conv-left', 240, true);
  const right = buildPane('conv-right', 860, false);
  splitRoot.append(left.pane, right.pane);
  doc.body.appendChild(splitRoot);

  const ctrl = auxFileTabs.createAuxFileTabsController({
    document: doc,
    window: win,
    lang: 'zh-CN',
    onReadFile: async ({ path: p }) => ({
      ok: true,
      realPath: p,
      name: p.split('/').pop(),
      ext: '.txt',
      content: 'hello split pane',
      mtimeMs: 1234,
      sizeBytes: 16,
      isBinary: false,
      editable: true
    })
  });

  assert.equal(ctrl.detectHostAux(), null);
  assert.equal(ctrl.findHostSidePanelExpandTrigger(), right.toggleBtn);

  const resRight = await ctrl.openFile('D:/ws/right-file.txt', { conversationKey: 'conv-right' });
  assert.equal(resRight.ok, true);
  assert.equal(leftToggleClicks, 0);
  assert.equal(rightToggleClicks, 1);
  assert.equal(right.panelWrap.getAttribute('data-side-panel-open'), 'true');
  assert.equal(right.strip.querySelectorAll('[data-ag-aux-file-tab-wrap="true"]').length, 1);
  assert.equal(left.strip.querySelectorAll('[data-ag-aux-file-tab-wrap="true"]').length, 0);
  assert.equal(ctrl.getBodyHost().parentElement, right.body);
  assert.equal(right.nativeView.getAttribute('data-ag-aux-native-occluded'), 'true');
  assert.equal(left.nativeView.getAttribute('data-ag-aux-native-occluded'), null);

  left.conv.setAttribute('data-focused', 'true');
  right.conv.setAttribute('data-focused', 'false');
  win.location.href = 'https://antigravity.local/c/conv-left+conv-right?focused=conv-left';
  const detectedLeft = ctrl.detectHostAux();
  assert.ok(detectedLeft);
  assert.equal(detectedLeft.stripEl, left.strip);
  assert.equal(detectedLeft.bodyEl, left.body);

  const resLeft = await ctrl.openFile('D:/ws/left-file.txt', { conversationKey: 'conv-left' });
  assert.equal(resLeft.ok, true);
  assert.equal(left.strip.querySelectorAll('[data-ag-aux-file-tab-wrap="true"]').length, 1);
  assert.equal(ctrl.getBodyHost().parentElement, left.body);
  assert.equal(left.nativeView.getAttribute('data-ag-aux-native-occluded'), 'true');
  assert.equal(right.nativeView.getAttribute('data-ag-aux-native-occluded'), null);

  left.conv.setAttribute('data-focused', 'false');
  right.conv.setAttribute('data-focused', 'false');
  doc.activeElement = right.composer;
  const detectedByActive = ctrl.detectHostAux();
  assert.ok(detectedByActive);
  assert.equal(detectedByActive.stripEl, right.strip);
  assert.equal(detectedByActive.bodyEl, right.body);

  ctrl.dispose();
});

test('R25-09B: when focused right pane has unrendered aux panel and left pane aux is open, detectHostAux refuses cross-pane fallback and trigger opens right pane', () => {
  const { doc, win } = createSplitTestDom('https://antigravity.local/c/conv-left+conv-right?focused=conv-right');

  const splitRoot = doc.createElement('div');

  const leftPane = doc.createElement('div');
  const leftConv = doc.createElement('div');
  leftConv.setAttribute('data-testid', 'conversation-view');
  leftConv.setAttribute('data-focused', 'false');
  leftConv._rect = { left: 240, top: 40, width: 400, height: 700, right: 640, bottom: 740 };
  const leftPanel = doc.createElement('div');
  leftPanel.setAttribute('data-side-panel-open', 'true');
  const leftStrip = doc.createElement('div');
  leftStrip.setAttribute('data-side-panel-strip', 'true');
  const leftBody = doc.createElement('div');
  leftBody.setAttribute('data-side-panel-body', 'true');
  leftPanel.append(leftStrip, leftBody);
  const leftBtn = doc.createElement('button');
  leftBtn.setAttribute('aria-label', 'Toggle right panel');
  leftBtn._rect = { left: 580, top: 10, width: 24, height: 24, right: 604, bottom: 34 };
  leftPane.append(leftBtn, leftConv, leftPanel);

  const rightPane = doc.createElement('div');
  const rightConv = doc.createElement('div');
  rightConv.setAttribute('data-testid', 'conversation-view');
  rightConv.setAttribute('data-focused', 'true');
  rightConv._rect = { left: 860, top: 40, width: 400, height: 700, right: 1260, bottom: 740 };
  const rightBtn = doc.createElement('button');
  rightBtn.setAttribute('aria-label', 'Toggle right panel');
  rightBtn._rect = { left: 1200, top: 10, width: 24, height: 24, right: 1224, bottom: 34 };
  rightPane.append(rightBtn, rightConv);

  splitRoot.append(leftPane, rightPane);
  doc.body.appendChild(splitRoot);

  const ctrl = auxFileTabs.createAuxFileTabsController({ document: doc, window: win });
  assert.equal(ctrl.detectHostAux(), null);
  assert.equal(ctrl.findHostSidePanelExpandTrigger(), rightBtn);
  ctrl.dispose();
});

test('R25-10: code-block-collapse mounts lightweight childList-only split-slot observer for /c/<left>+_new, ignores streaming inside bound left pane, and auto-binds + collapses newly mounted right conversation-view', async () => {
  const { doc, win } = createSplitTestDom('https://antigravity.local/c/left-conv+_new?focused=_new');

  assert.equal(codeCollapseMod.getExpectedSplitSlotCount(win), 2);
  assert.equal(codeCollapseMod.getExpectedSplitSlotCount({ location: { href: 'https://antigravity.local/c/single-conv' } }), 1);
  assert.equal(codeCollapseMod.getExpectedSplitSlotCount({ location: { href: 'https://antigravity.local/#/c/a+b' } }), 2);

  const mainEl = doc.createElement('main');
  const splitRoot = doc.createElement('div');
  splitRoot.className = 'split-root';

  const leftPane = doc.createElement('div');
  const leftConv = doc.createElement('div');
  leftConv.setAttribute('data-testid', 'conversation-view');
  leftPane.appendChild(leftConv);

  const rightPane = doc.createElement('div');
  const rightHome = doc.createElement('div');
  rightHome.className = 'agy-home';
  rightPane.appendChild(rightHome);

  splitRoot.append(leftPane, rightPane);
  mainEl.appendChild(splitRoot);
  doc.body.appendChild(mainEl);

  const observerRecords = [];
  class TrackingMutationObserver {
    constructor(cb) {
      this.cb = cb;
      this.calls = [];
      this.disconnected = false;
      observerRecords.push(this);
    }
    observe(target, opts) {
      this.calls.push({ target, opts });
    }
    disconnect() {
      this.disconnected = true;
    }
  }
  win.MutationObserver = TrackingMutationObserver;

  const ctrl = codeCollapseMod.createCodeBlockCollapseController({
    document: doc,
    window: win,
    lang: 'zh-CN',
    prefs: { enabled: true }
  });
  ctrl.start();

  assert.equal(ctrl.getStats().observedTargetCount, 1);
  assert.equal(ctrl.getStats().splitMountObserverActive, true);
  assert.equal(observerRecords.length, 2);

  const splitObs = observerRecords[0];
  const mainObs = observerRecords[1];

  assert.equal(splitObs.calls.length, 1);
  assert.equal(splitObs.calls[0].target, splitRoot);
  assert.deepEqual(splitObs.calls[0].opts, { childList: true, subtree: true });
  assert.equal(Object.prototype.hasOwnProperty.call(splitObs.calls[0].opts, 'characterData'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(splitObs.calls[0].opts, 'attributes'), false);
  assert.equal(mainObs.calls[0].target, leftConv);
  assert.equal(mainObs.calls[0].opts.characterData, true);

  const streamChunk = doc.createElement('span');
  leftConv.appendChild(streamChunk);
  const origQueryAll = doc.querySelectorAll.bind(doc);
  let docQueryCountDuringLeftStream = 0;
  doc.querySelectorAll = (sel) => {
    docQueryCountDuringLeftStream += 1;
    return origQueryAll(sel);
  };
  for (let i = 0; i < 60; i += 1) {
    splitObs.cb([{ type: 'childList', target: leftConv, addedNodes: [streamChunk], removedNodes: [] }]);
  }
  doc.querySelectorAll = origQueryAll;
  assert.equal(docQueryCountDuringLeftStream, 0);
  assert.equal(splitObs.disconnected, false);

  rightHome.remove();
  const rightConv = doc.createElement('div');
  rightConv.setAttribute('data-testid', 'conversation-view');
  const rightPre = makeLongCodeBlock(doc, rightConv, 20);
  rightPane.appendChild(rightConv);

  splitObs.cb([{ type: 'childList', target: rightPane, addedNodes: [rightConv], removedNodes: [] }]);

  assert.equal(ctrl.getStats().observedTargetCount, 2);
  assert.equal(ctrl.getStats().splitMountObserverActive, false);
  assert.equal(splitObs.disconnected, true);

  await new Promise((r) => setTimeout(r, 260));
  assert.equal(rightPre.getAttribute(codeCollapseMod.CODE_COLLAPSE_STATE_ATTR), 'true');
  assert.equal(rightPre.getAttribute(codeCollapseMod.CODE_COLLAPSE_ENHANCED_ATTR), 'true');

  ctrl.dispose();
});

test('R25-10: notifyRouteChange on ?focused= switch with under-bound split roots rechecks without clearing queued work and binds late second conversation-view', async () => {
  const { doc, win } = createSplitTestDom('https://antigravity.local/c/left-conv+_new?focused=left-conv');

  const splitRoot = doc.createElement('div');
  const leftPane = doc.createElement('div');
  const leftConv = doc.createElement('div');
  leftConv.setAttribute('data-testid', 'conversation-view');
  leftPane.appendChild(leftConv);
  const rightPane = doc.createElement('div');
  const rightHome = doc.createElement('div');
  rightHome.className = 'agy-home';
  rightPane.appendChild(rightHome);
  splitRoot.append(leftPane, rightPane);
  doc.body.appendChild(splitRoot);

  const observerRecords = [];
  class TrackingMutationObserver {
    constructor(cb) {
      this.cb = cb;
      this.calls = [];
      this.disconnected = false;
      observerRecords.push(this);
    }
    observe(target, opts) {
      this.calls.push({ target, opts });
    }
    disconnect() {
      this.disconnected = true;
    }
  }
  win.MutationObserver = TrackingMutationObserver;

  const ctrl = codeCollapseMod.createCodeBlockCollapseController({
    document: doc,
    window: win,
    lang: 'zh-CN',
    prefs: { enabled: true }
  });
  ctrl.start();

  const initialEpoch = ctrl.getStats().routeEpoch;
  const leftPre = makeLongCodeBlock(doc, leftConv, 16);
  const mainObs = observerRecords[observerRecords.length - 1];
  mainObs.cb([{ type: 'childList', target: leftConv, addedNodes: [leftPre], removedNodes: [] }]);
  assert.equal(ctrl.getStats().pendingAddedCount, 1);

  win.location.href = 'https://antigravity.local/c/left-conv+_new?focused=_new';
  ctrl.notifyRouteChange();
  assert.equal(ctrl.getStats().routeEpoch, initialEpoch);
  assert.equal(ctrl.getStats().pendingAddedCount, 1);
  assert.equal(ctrl.getStats().splitMountObserverActive, true);

  rightHome.remove();
  const rightConv = doc.createElement('div');
  rightConv.setAttribute('data-testid', 'conversation-view');
  const rightPre = makeLongCodeBlock(doc, rightConv, 19);
  rightPane.appendChild(rightConv);

  await new Promise((r) => setTimeout(r, 700));
  assert.equal(ctrl.getStats().observedTargetCount, 2);
  assert.equal(ctrl.getStats().splitMountObserverActive, false);
  assert.equal(leftPre.getAttribute(codeCollapseMod.CODE_COLLAPSE_STATE_ATTR), 'true');
  assert.equal(rightPre.getAttribute(codeCollapseMod.CODE_COLLAPSE_STATE_ATTR), 'true');

  ctrl.dispose();
  assert.equal(ctrl.getStats().splitMountObserverActive, false);
});
