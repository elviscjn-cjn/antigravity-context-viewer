'use strict';

process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const batchUi = require(path.join(ROOT, 'src/renderer/session-batch-manager.js'));

function createBatchHintDomEnv(options = {}) {
  const docListeners = new Map();
  const winListeners = new Map();
  let activeElement = null;
  let pointHitTarget = null;

  function matchesSingleCompound(el, compound) {
    if (!el || el.nodeType !== 1) return false;
    const trimmed = String(compound || '').trim();
    if (!trimmed) return false;

    let stripped = trimmed;
    const attrRe = /\[([a-zA-Z0-9_:-]+)(?:(\*=|=)"([^"]*)")?\]/g;
    let m;
    while ((m = attrRe.exec(trimmed)) !== null) {
      const attrName = m[1];
      const op = m[2];
      const expected = m[3];
      const actual = el.getAttribute(attrName);
      if (!op) {
        if (actual === null) return false;
      } else if (op === '=') {
        if (actual !== expected) return false;
      } else if (op === '*=') {
        if (actual === null || !actual.includes(expected)) return false;
      }
      stripped = stripped.replace(m[0], '');
    }

    const idMatch = stripped.match(/#([a-zA-Z0-9_-]+)/);
    if (idMatch) {
      if (el.id !== idMatch[1]) return false;
      stripped = stripped.replace(idMatch[0], '');
    }

    const classMatches = stripped.match(/\.[a-zA-Z0-9_-]+/g) || [];
    for (const clsToken of classMatches) {
      if (!el.classList.contains(clsToken.slice(1))) return false;
      stripped = stripped.replace(clsToken, '');
    }

    const tagPart = stripped.trim();
    if (tagPart && tagPart !== '*') {
      if (el.tagName !== tagPart.toUpperCase()) return false;
    }
    return true;
  }

  function matchesSelectorList(el, selectorList) {
    return String(selectorList || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .some((part) => matchesSingleCompound(el, part));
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
      this.type = '';
      this.isContentEditable = false;
      this._textContent = '';
      this._innerHTML = '';
      this.style = {};
      this.listeners = new Map();
      this.classList = {
        add: (...names) => {
          const set = new Set(String(this.className || '').split(/\s+/).filter(Boolean));
          names.forEach((n) => n && set.add(n));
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

    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === doc.documentElement) return true;
        cur = cur.parentElement;
      }
      return false;
    }

    get firstChild() {
      return this.children[0] || null;
    }

    get textContent() {
      if (this.children.length === 0) return this._textContent;
      return this.children.map((c) => c.textContent).join('');
    }

    set textContent(val) {
      this._textContent = String(val ?? '');
      this.children = [];
    }

    get innerHTML() {
      if (this.children.length > 0) {
        return this.children.map((c) => c.outerHTML).join('');
      }
      return this._innerHTML;
    }

    set innerHTML(val) {
      this._innerHTML = String(val ?? '');
      this._textContent = this._innerHTML.replace(/<[^>]+>/g, '');
      this.children = [];
      const tagRe = /<(span|svg)\b([^>]*)>([\s\S]*?)<\/\1>/gi;
      let match;
      while ((match = tagRe.exec(this._innerHTML)) !== null) {
        const child = doc.createElement(match[1]);
        const attrRe = /([a-zA-Z0-9_:-]+)="([^"]*)"/g;
        let am;
        while ((am = attrRe.exec(match[2] || '')) !== null) {
          child.setAttribute(am[1], am[2]);
        }
        if (match[1].toLowerCase() === 'span') child.textContent = match[3].replace(/<[^>]+>/g, '');
        else child._innerHTML = match[3];
        child.parentElement = this;
        this.children.push(child);
      }
    }

    get outerHTML() {
      const attrs = Array.from(this.attributes.entries()).map(([k, v]) => `${k}="${v}"`).join(' ');
      const open = attrs ? `<${this.tagName.toLowerCase()} ${attrs}>` : `<${this.tagName.toLowerCase()}>`;
      return `${open}${this.innerHTML}</${this.tagName.toLowerCase()}>`;
    }

    setAttribute(k, v) {
      const key = String(k);
      const val = String(v);
      if (key === 'id') this.id = val;
      if (key === 'class') this.className = val;
      if (key === 'contenteditable') this.isContentEditable = val === 'true';
      this.attributes.set(key, val);
    }

    getAttribute(k) {
      const key = String(k);
      if (key === 'id') return this.id || null;
      if (key === 'class') return this.className || null;
      return this.attributes.has(key) ? this.attributes.get(key) : null;
    }

    hasAttribute(k) {
      return this.attributes.has(String(k));
    }

    removeAttribute(k) {
      const key = String(k);
      if (key === 'id') this.id = '';
      if (key === 'class') this.className = '';
      if (key === 'contenteditable') this.isContentEditable = false;
      this.attributes.delete(key);
    }

    appendChild(child) {
      if (!child) return child;
      if (child.parentElement) child.remove();
      child.parentElement = this;
      this.children.push(child);
      return child;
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
        if (matchesSelectorList(cur, selector)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }

    querySelectorAll(selector) {
      const out = [];
      const walk = (node) => {
        for (const ch of node.children) {
          if (matchesSelectorList(ch, selector)) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    }

    querySelector(selector) {
      return this.querySelectorAll(selector)[0] || null;
    }

    addEventListener(type, fn, capture = false) {
      const key = `${type}:${Boolean(capture)}`;
      if (!this.listeners.has(key)) this.listeners.set(key, new Set());
      this.listeners.get(key).add(fn);
    }

    removeEventListener(type, fn, capture = false) {
      const key = `${type}:${Boolean(capture)}`;
      this.listeners.get(key)?.delete(fn);
    }

    focus() {
      activeElement = this;
    }

    getBoundingClientRect() {
      return { left: 0, top: 0, right: 260, bottom: 720, width: 260, height: 720 };
    }

    dispatchEvent(rawEv) {
      return dispatchDomEvent(this, rawEv);
    }

    click(extra = {}) {
      return dispatchDomEvent(this, { type: 'click', ...extra });
    }
  }

  function dispatchDomEvent(targetEl, rawEv) {
    const evt = {
      type: 'click',
      target: targetEl,
      defaultPrevented: false,
      propagationStopped: false,
      immediateStopped: false,
      preventDefault() { this.defaultPrevented = true; },
      stopPropagation() { this.propagationStopped = true; },
      stopImmediatePropagation() {
        this.propagationStopped = true;
        this.immediateStopped = true;
      },
      ...rawEv
    };
    evt.target = evt.target || targetEl;

    const pathNodes = [];
    let cur = targetEl;
    while (cur) {
      pathNodes.push(cur);
      cur = cur.parentElement;
    }
    const captureOrder = pathNodes.slice().reverse();

    for (const fn of Array.from(docListeners.get(`${evt.type}:true`) || [])) {
      fn(evt);
      if (evt.immediateStopped) return evt;
    }
    if (evt.propagationStopped) return evt;

    for (const node of captureOrder) {
      for (const fn of Array.from(node.listeners.get(`${evt.type}:true`) || [])) {
        fn(evt);
        if (evt.immediateStopped) return evt;
      }
      if (evt.propagationStopped) return evt;
    }

    for (const node of pathNodes) {
      for (const fn of Array.from(node.listeners.get(`${evt.type}:false`) || [])) {
        fn(evt);
        if (evt.immediateStopped) return evt;
      }
      if (evt.propagationStopped) return evt;
    }

    for (const fn of Array.from(docListeners.get(`${evt.type}:false`) || [])) {
      fn(evt);
      if (evt.immediateStopped) return evt;
    }
    return evt;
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
    getElementById(id) { return doc.documentElement.querySelector(`#${id}`); },
    querySelector(sel) { return doc.documentElement.querySelector(sel); },
    querySelectorAll(sel) { return doc.documentElement.querySelectorAll(sel); },
    elementFromPoint() { return pointHitTarget; },
    addEventListener(type, fn, capture = false) {
      const key = `${type}:${Boolean(capture)}`;
      if (!docListeners.has(key)) docListeners.set(key, new Set());
      docListeners.get(key).add(fn);
    },
    removeEventListener(type, fn, capture = false) {
      const key = `${type}:${Boolean(capture)}`;
      docListeners.get(key)?.delete(fn);
    },
    dispatchEvent(rawEv) {
      return dispatchDomEvent(rawEv?.target || doc.body, rawEv);
    }
  };

  doc.documentElement = new MockElement('html');
  doc.head = new MockElement('head');
  doc.body = new MockElement('body');
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  const win = {
    innerWidth: 1280,
    innerHeight: 800,
    document: doc,
    navigator: options.navigator || {
      platform: 'Win32',
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
      clipboard: { writeText: async () => {} }
    },
    addEventListener(type, fn, capture = false) {
      const key = `${type}:${Boolean(capture)}`;
      if (!winListeners.has(key)) winListeners.set(key, new Set());
      winListeners.get(key).add(fn);
    },
    removeEventListener(type, fn, capture = false) {
      const key = `${type}:${Boolean(capture)}`;
      winListeners.get(key)?.delete(fn);
    },
    dispatchEvent(rawEv) {
      const evt = {
        type: '',
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this.propagationStopped = true; },
        ...rawEv
      };
      for (const phase of [true, false]) {
        for (const fn of Array.from(winListeners.get(`${evt.type}:${phase}`) || [])) {
          fn(evt);
        }
      }
      return evt;
    },
    setInterval,
    clearInterval
  };

  const countListeners = (map) => {
    let total = 0;
    for (const set of map.values()) total += set.size;
    return total;
  };

  return {
    doc,
    win,
    setPointHitTarget: (el) => { pointHitTarget = el; },
    getDocListenerCount: () => countListeners(docListeners),
    getWinListenerCount: () => countListeners(winListeners)
  };
}

function appendSidebarRows(doc, ids) {
  const sidebar = doc.createElement('aside');
  sidebar.setAttribute('data-testid', 'left-sidebar');
  const list = doc.createElement('div');
  list.setAttribute('data-testid', 'conversation-list-sidebar');
  const rows = [];
  for (const id of ids) {
    const row = doc.createElement('div');
    row.setAttribute('data-testid', 'conversation-row-sidebar');
    row.setAttribute('data-cascade-id', id);
    const title = doc.createElement('span');
    title.className = 'truncate';
    title.textContent = `Session ${id}`;
    row.appendChild(title);
    list.appendChild(row);
    rows.push(row);
  }
  sidebar.appendChild(list);
  doc.body.appendChild(sidebar);
  return { sidebar, list, rows };
}

function assertHintVisibility(hintEl, selectToolsEl, expectedOpen) {
  assert.ok(hintEl);
  assert.ok(selectToolsEl);
  assert.equal(hintEl.hidden, !expectedOpen);
  assert.equal(hintEl.getAttribute('data-open'), expectedOpen ? 'true' : 'false');
  assert.equal(hintEl.getAttribute('aria-hidden'), expectedOpen ? 'false' : 'true');
  assert.equal(selectToolsEl.hidden, !expectedOpen);
  assert.equal(selectToolsEl.getAttribute('data-open'), expectedOpen ? 'true' : 'false');
}

test('W35-Req1 批量管理引导提示：平时隐藏不常驻，点击批量管理进入批量态弹出，点击完成/切换按钮/Esc 退出立即收起', () => {
  const env = createBatchHintDomEnv();
  appendSidebarRows(env.doc, ['session-1', 'session-2', 'session-3']);
  const ctrl = batchUi.createSessionBatchController({
    document: env.doc,
    window: env.win,
    lang: 'zh-CN',
    invokeBatchAction: async () => ({ ok: true })
  });
  ctrl.mount();

  const toggleBtn = env.doc.querySelector('[data-testid="ag-batch-toggle-btn"]');
  const ctrlHint = env.doc.querySelector('[data-testid="ag-batch-ctrl-hint"]');
  const ctrlKeycap = env.doc.querySelector('[data-testid="ag-batch-ctrl-keycap"]');
  const ctrlHintText = env.doc.querySelector('[data-testid="ag-batch-ctrl-hint-text"]');
  const selectTools = env.doc.querySelector('[data-testid="ag-batch-select-tools"]');
  const exitBtn = env.doc.querySelector('[data-testid="ag-batch-exit-btn"]');

  assert.equal(ctrl.isSelectionMode(), false);
  assertHintVisibility(ctrlHint, selectTools, false);

  env.doc.dispatchEvent({ type: 'keydown', key: 'Control', ctrlKey: true });
  assert.equal(ctrl.isSelectionMode(), false);
  assertHintVisibility(ctrlHint, selectTools, false);
  env.doc.dispatchEvent({ type: 'keyup', key: 'Control', ctrlKey: false });
  assertHintVisibility(ctrlHint, selectTools, false);

  toggleBtn.click();
  assert.equal(ctrl.isSelectionMode(), true);
  assertHintVisibility(ctrlHint, selectTools, true);
  assert.equal(ctrlKeycap.textContent, 'Ctrl');
  assert.equal(ctrlHintText.textContent, '扫过即选');

  ctrl.setLang('zh-TW');
  assertHintVisibility(ctrlHint, selectTools, true);
  assert.equal(ctrlHintText.textContent, '掃過即選');
  ctrl.setLang('en');
  assertHintVisibility(ctrlHint, selectTools, true);
  assert.equal(ctrlHintText.textContent, 'Sweep');

  exitBtn.click();
  assert.equal(ctrl.isSelectionMode(), false);
  assertHintVisibility(ctrlHint, selectTools, false);

  toggleBtn.click();
  assert.equal(ctrl.isSelectionMode(), true);
  assertHintVisibility(ctrlHint, selectTools, true);

  env.doc.dispatchEvent({ type: 'keydown', key: 'Escape' });
  assert.equal(ctrl.isSelectionMode(), false);
  assertHintVisibility(ctrlHint, selectTools, false);

  toggleBtn.click();
  assertHintVisibility(ctrlHint, selectTools, true);
  toggleBtn.click();
  assert.equal(ctrl.isSelectionMode(), false);
  assertHintVisibility(ctrlHint, selectTools, false);

  ctrl.dispose();
  assert.equal(env.getDocListenerCount(), 0);
  assert.equal(env.getWinListenerCount(), 0);
});

test('W35-Req1 非批量态直接按住 Ctrl 扫过或 Ctrl+左键拖拽会话行自动进入批量模式并同步弹出提示，退出后立即收起', () => {
  const env = createBatchHintDomEnv();
  const { rows } = appendSidebarRows(env.doc, ['w35-s1', 'w35-s2', 'w35-s3']);
  const ctrl = batchUi.createSessionBatchController({
    document: env.doc,
    window: env.win,
    lang: 'zh-CN',
    invokeBatchAction: async () => ({ ok: true })
  });
  ctrl.mount();

  const ctrlHint = env.doc.querySelector('[data-testid="ag-batch-ctrl-hint"]');
  const selectTools = env.doc.querySelector('[data-testid="ag-batch-select-tools"]');
  const headerBar = env.doc.querySelector('[data-testid="ag-batch-header-bar"]');

  assert.equal(ctrl.isSelectionMode(), false);
  assertHintVisibility(ctrlHint, selectTools, false);

  env.doc.dispatchEvent({ type: 'keydown', key: 'Control', ctrlKey: true });
  env.setPointHitTarget(rows[0]);
  rows[0].dispatchEvent({ type: 'pointermove', ctrlKey: true, buttons: 0, clientX: 60, clientY: 20 });
  assert.equal(ctrl.isSelectionMode(), false);
  assertHintVisibility(ctrlHint, selectTools, false);

  env.setPointHitTarget(rows[1]);
  rows[1].dispatchEvent({ type: 'pointermove', ctrlKey: true, buttons: 0, clientX: 60, clientY: 58 });
  assert.equal(ctrl.isSelectionMode(), true);
  assert.deepEqual(ctrl.getSelectedIds().sort(), ['w35-s1', 'w35-s2']);
  assertHintVisibility(ctrlHint, selectTools, true);
  assert.equal(headerBar.getAttribute('data-ctrl-pressed'), 'true');

  env.doc.dispatchEvent({ type: 'keyup', key: 'Control', ctrlKey: false });
  assert.equal(headerBar.getAttribute('data-ctrl-pressed'), null);
  assert.equal(ctrl.isSelectionMode(), true);
  assertHintVisibility(ctrlHint, selectTools, true);

  ctrl.exitSelectionMode();
  assert.equal(ctrl.isSelectionMode(), false);
  assert.deepEqual(ctrl.getSelectedIds(), []);
  assertHintVisibility(ctrlHint, selectTools, false);

  env.setPointHitTarget(rows[0]);
  const downEvt = rows[0].dispatchEvent({ type: 'pointerdown', button: 0, buttons: 1, ctrlKey: true });
  assert.equal(downEvt.defaultPrevented, true);
  assert.equal(ctrl.isSelectionMode(), true);
  assertHintVisibility(ctrlHint, selectTools, true);

  env.setPointHitTarget(rows[2]);
  rows[2].dispatchEvent({ type: 'pointermove', buttons: 1, ctrlKey: true, clientX: 60, clientY: 96 });
  rows[2].dispatchEvent({ type: 'pointerup', button: 0, buttons: 0, ctrlKey: true });
  assert.deepEqual(ctrl.getSelectedIds().sort(), ['w35-s1', 'w35-s3']);
  assertHintVisibility(ctrlHint, selectTools, true);

  env.doc.dispatchEvent({ type: 'keydown', key: 'Escape' });
  assert.equal(ctrl.isSelectionMode(), false);
  assertHintVisibility(ctrlHint, selectTools, false);

  ctrl.dispose();
  assert.equal(env.getDocListenerCount(), 0);
  assert.equal(env.getWinListenerCount(), 0);
});

test('W35-Req1 macOS 平台平时隐藏，按住 Cmd (metaKey) 直接扫过会话行自动进入批量态并同步弹出 Cmd 键帽提示', () => {
  const macEnv = createBatchHintDomEnv({
    navigator: {
      platform: 'MacIntel',
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/537.36',
      clipboard: { writeText: async () => {} }
    }
  });
  const { rows } = appendSidebarRows(macEnv.doc, ['mac-1', 'mac-2']);
  const ctrl = batchUi.createSessionBatchController({
    document: macEnv.doc,
    window: macEnv.win,
    lang: 'zh-CN',
    invokeBatchAction: async () => ({ ok: true })
  });
  ctrl.start();

  const ctrlHint = macEnv.doc.querySelector('[data-testid="ag-batch-ctrl-hint"]');
  const ctrlKeycap = macEnv.doc.querySelector('[data-testid="ag-batch-ctrl-keycap"]');
  const selectTools = macEnv.doc.querySelector('[data-testid="ag-batch-select-tools"]');

  assert.equal(ctrl.getStats().isMacPlatform, true);
  assertHintVisibility(ctrlHint, selectTools, false);

  macEnv.doc.dispatchEvent({ type: 'keydown', key: 'Meta', metaKey: true, ctrlKey: false });
  macEnv.setPointHitTarget(rows[0]);
  rows[0].dispatchEvent({ type: 'pointermove', metaKey: true, ctrlKey: false, buttons: 0, clientX: 50, clientY: 24 });
  macEnv.setPointHitTarget(rows[1]);
  rows[1].dispatchEvent({ type: 'pointermove', metaKey: true, ctrlKey: false, buttons: 0, clientX: 50, clientY: 64 });

  assert.equal(ctrl.isSelectionMode(), true);
  assert.deepEqual(ctrl.getSelectedIds().sort(), ['mac-1', 'mac-2']);
  assertHintVisibility(ctrlHint, selectTools, true);
  assert.equal(ctrlKeycap.textContent, '\u2318 Cmd');
  assert.equal(/\p{Extended_Pictographic}/u.test(ctrlHint.outerHTML), false);

  macEnv.doc.dispatchEvent({ type: 'keyup', key: 'Meta', metaKey: false, ctrlKey: false });
  ctrl.exitSelectionMode();
  assertHintVisibility(ctrlHint, selectTools, false);

  ctrl.dispose();
  assert.equal(macEnv.getDocListenerCount(), 0);
  assert.equal(macEnv.getWinListenerCount(), 0);
});

test('W35-Req1 CSS 合成层过渡与展开态有限次键帽按压微动契约：零 infinite 常驻动画并兼容 prefers-reduced-motion', () => {
  const css = batchUi.buildSessionBatchCss();

  assert.doesNotMatch(css, /\binfinite\b/i);
  assert.match(css, /\.ag-sbm-ctrl-hint\[hidden\]\s*\{\s*display:\s*none\s*!important;\s*\}/);

  const hintBaseBlock = css.match(/\.ag-sbm-ctrl-hint\s*\{[\s\S]*?\}/);
  assert.ok(hintBaseBlock);
  assert.match(hintBaseBlock[0], /opacity:\s*0\s*;/);
  assert.match(hintBaseBlock[0], /transform:\s*translate3d\(-4px,\s*0,\s*0\)\s*scale\(0\.98\)\s*;/);
  assert.match(hintBaseBlock[0], /transition:\s*transform\b[^;]*,\s*opacity\b[^;]*;/);
  assert.doesNotMatch(hintBaseBlock[0], /transition:\s*all\b/i);

  const hintOpenBlock = css.match(/\.ag-sbm-ctrl-hint\[data-open="true"\]\s*\{[\s\S]*?\}/);
  assert.ok(hintOpenBlock);
  assert.match(hintOpenBlock[0], /opacity:\s*0\.84\s*;/);
  assert.match(hintOpenBlock[0], /transform:\s*translate3d\(0,\s*0,\s*0\)\s*scale\(1\)\s*;/);

  const keycapBaseBlock = css.match(/\.ag-sbm-ctrl-keycap\s*\{[\s\S]*?\}/);
  assert.ok(keycapBaseBlock);
  assert.match(keycapBaseBlock[0], /font-weight:\s*500\s*;/);
  assert.doesNotMatch(keycapBaseBlock[0], /animation-name:/);

  const keycapOpenBlock = css.match(/\.ag-sbm-ctrl-hint\[data-open="true"\]\s+\.ag-sbm-ctrl-keycap\s*\{[\s\S]*?\}/);
  assert.ok(keycapOpenBlock);
  assert.match(keycapOpenBlock[0], /animation-name:\s*agSbmCtrlKeycapPress\s*;/);
  assert.match(keycapOpenBlock[0], /animation-iteration-count:\s*2\s*;/);

  assert.match(
    css,
    /@media\s*\(prefers-reduced-motion:\s*reduce\)[\s\S]*\.ag-sbm-ctrl-hint\[data-open="true"\]\s+\.ag-sbm-ctrl-keycap[\s\S]*animation:\s*none\s*!important/
  );
});
