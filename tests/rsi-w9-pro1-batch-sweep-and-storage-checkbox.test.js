'use strict';

process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const batchUi = require(path.join(ROOT, 'src/renderer/session-batch-manager.js'));
const storageUi = require(path.join(ROOT, 'src/renderer/session-storage-ui.js'));

function createSweepDomEnv() {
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
      this.checked = false;
      this.value = '';
      this.type = '';
      this.placeholder = '';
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

    get nextElementSibling() {
      if (!this.parentElement) return null;
      const idx = this.parentElement.children.indexOf(this);
      return idx >= 0 ? (this.parentElement.children[idx + 1] || null) : null;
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
      return { left: 0, top: 0, right: 320, bottom: 40, width: 320, height: 40 };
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

    const docCaptureList = Array.from(docListeners.get(`${evt.type}:true`) || []);
    for (const fn of docCaptureList) {
      fn(evt);
      if (evt.immediateStopped) return evt;
    }
    if (evt.propagationStopped) return evt;

    for (const node of captureOrder) {
      const list = Array.from(node.listeners.get(`${evt.type}:true`) || []);
      for (const fn of list) {
        fn(evt);
        if (evt.immediateStopped) return evt;
      }
      if (evt.propagationStopped) return evt;
    }

    for (const node of pathNodes) {
      const list = Array.from(node.listeners.get(`${evt.type}:false`) || []);
      for (const fn of list) {
        fn(evt);
        if (evt.immediateStopped) return evt;
      }
      if (evt.propagationStopped) return evt;
    }

    const docBubbleList = Array.from(docListeners.get(`${evt.type}:false`) || []);
    for (const fn of docBubbleList) {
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
    navigator: { clipboard: { writeText: async () => {} } },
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
        const list = Array.from(winListeners.get(`${evt.type}:${phase}`) || []);
        for (const fn of list) fn(evt);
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

function createSidebarFixture(doc, ids) {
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
    const actions = doc.createElement('div');
    actions.className = 'agy-row-actions';
    const actionBtn = doc.createElement('button');
    actionBtn.type = 'button';
    actionBtn.className = 'agy-row-pin-btn';
    actionBtn.textContent = 'Pin';
    actions.appendChild(actionBtn);
    row.appendChild(title);
    row.appendChild(actions);
    list.appendChild(row);
    rows.push({ id, row, title, actions, actionBtn });
  }
  doc.body.appendChild(list);
  return { list, rows };
}

test('W9-Pro1 模式(a)：按住 Ctrl 免按左键扫过常规行与筛选结果行连续勾选/反选，保护 Ctrl+1..9 快捷键与输入框焦点', () => {
  const env = createSweepDomEnv();
  const { rows } = createSidebarFixture(env.doc, ['s1', 's2', 's3', 's4']);
  const ctrl = batchUi.createSessionBatchController({
    document: env.doc,
    window: env.win,
    lang: 'zh-CN',
    invokeBatchAction: async () => ({ ok: true })
  });
  ctrl.mount();

  assert.equal(ctrl.isSelectionMode(), false);

  env.doc.dispatchEvent({ type: 'keydown', key: 'Control', ctrlKey: true });
  env.doc.dispatchEvent({ type: 'keydown', key: '1', ctrlKey: true });
  env.setPointHitTarget(rows[0].row);
  rows[0].row.dispatchEvent({ type: 'pointermove', ctrlKey: true, buttons: 0, clientX: 60, clientY: 20 });
  rows[0].row.dispatchEvent({ type: 'pointermove', ctrlKey: true, buttons: 0, clientX: 60, clientY: 36 });
  env.doc.dispatchEvent({ type: 'keyup', key: '1', ctrlKey: true });
  env.doc.dispatchEvent({ type: 'keyup', key: 'Control', ctrlKey: false });
  assert.equal(ctrl.isSelectionMode(), false);
  assert.deepEqual(ctrl.getSelectedIds(), []);

  const textInput = env.doc.createElement('input');
  textInput.type = 'text';
  env.doc.body.appendChild(textInput);
  textInput.focus();
  env.doc.dispatchEvent({ type: 'keydown', key: 'Control', ctrlKey: true });
  rows[0].row.dispatchEvent({ type: 'pointermove', ctrlKey: true, buttons: 0, clientX: 60, clientY: 20 });
  env.setPointHitTarget(rows[1].row);
  rows[1].row.dispatchEvent({ type: 'pointermove', ctrlKey: true, buttons: 0, clientX: 60, clientY: 60 });
  env.doc.dispatchEvent({ type: 'keyup', key: 'Control', ctrlKey: false });
  assert.equal(ctrl.isSelectionMode(), false);
  assert.deepEqual(ctrl.getSelectedIds(), []);

  env.doc.body.focus();
  env.doc.dispatchEvent({ type: 'keydown', key: 'Control', ctrlKey: true, shiftKey: true });
  env.setPointHitTarget(rows[0].row);
  rows[0].row.dispatchEvent({ type: 'pointermove', ctrlKey: true, shiftKey: true, buttons: 0, clientX: 60, clientY: 20 });
  env.setPointHitTarget(rows[1].row);
  rows[1].row.dispatchEvent({ type: 'pointermove', ctrlKey: true, shiftKey: true, buttons: 0, clientX: 60, clientY: 60 });
  env.doc.dispatchEvent({ type: 'keyup', key: 'Control', ctrlKey: false });
  assert.equal(ctrl.isSelectionMode(), false);

  env.doc.dispatchEvent({ type: 'keydown', key: 'Control', ctrlKey: true });
  env.setPointHitTarget(rows[0].row);
  rows[0].row.dispatchEvent({ type: 'pointermove', ctrlKey: true, buttons: 0, clientX: 60, clientY: 20 });
  assert.equal(ctrl.isSelectionMode(), false);

  env.setPointHitTarget(rows[1].row);
  rows[1].row.dispatchEvent({ type: 'pointermove', ctrlKey: true, buttons: 0, clientX: 60, clientY: 60 });
  assert.equal(ctrl.isSelectionMode(), true);
  assert.equal(env.doc.body.getAttribute('data-ag-batch-sweeping'), 'true');
  assert.deepEqual(ctrl.getSelectedIds().sort(), ['s1', 's2']);

  env.setPointHitTarget(rows[2].row);
  rows[2].row.dispatchEvent({ type: 'pointermove', ctrlKey: true, buttons: 0, clientX: 60, clientY: 100 });
  assert.deepEqual(ctrl.getSelectedIds().sort(), ['s1', 's2', 's3']);

  env.doc.dispatchEvent({ type: 'keyup', key: 'Control', ctrlKey: false });
  assert.equal(ctrl.getStats().sweepActive, false);
  assert.equal(env.doc.body.getAttribute('data-ag-batch-sweeping'), null);
  assert.equal(ctrl.isSelectionMode(), true);

  env.doc.dispatchEvent({ type: 'keydown', key: 'Control', ctrlKey: true });
  env.setPointHitTarget(rows[0].row);
  rows[0].row.dispatchEvent({ type: 'pointermove', ctrlKey: true, buttons: 0, clientX: 60, clientY: 20 });
  rows[0].row.dispatchEvent({ type: 'pointermove', ctrlKey: true, buttons: 0, clientX: 60, clientY: 26 });
  env.setPointHitTarget(rows[1].row);
  rows[1].row.dispatchEvent({ type: 'pointermove', ctrlKey: true, buttons: 0, clientX: 60, clientY: 60 });
  assert.deepEqual(ctrl.getSelectedIds(), ['s3']);

  env.win.dispatchEvent({ type: 'blur' });
  assert.equal(ctrl.getStats().sweepActive, false);
  assert.equal(env.doc.body.getAttribute('data-ag-batch-sweeping'), null);

  const filterPanel = env.doc.createElement('div');
  filterPanel.setAttribute('data-testid', 'ag-sidebar-status-filter-results');
  const fr1 = env.doc.createElement('div');
  fr1.setAttribute('data-ag-sb-result-row', 'true');
  fr1.setAttribute('data-cascade-id', 'f1');
  const fr2 = env.doc.createElement('div');
  fr2.setAttribute('data-ag-sb-result-row', 'true');
  fr2.setAttribute('data-cascade-id', 'f2');
  filterPanel.appendChild(fr1);
  filterPanel.appendChild(fr2);
  env.doc.body.appendChild(filterPanel);
  ctrl.exitSelectionMode();
  ctrl.sync();

  env.doc.dispatchEvent({ type: 'keydown', key: 'Control', ctrlKey: true });
  env.setPointHitTarget(fr1);
  fr1.dispatchEvent({ type: 'pointermove', ctrlKey: true, buttons: 0, clientX: 40, clientY: 20 });
  env.setPointHitTarget(fr2);
  fr2.dispatchEvent({ type: 'pointermove', ctrlKey: true, buttons: 0, clientX: 40, clientY: 60 });
  assert.equal(ctrl.isSelectionMode(), true);
  assert.deepEqual(ctrl.getSelectedIds().sort(), ['f1', 'f2']);
  assert.equal(fr1.getAttribute('data-ag-batch-selected'), 'true');
  assert.equal(fr2.getAttribute('data-ag-batch-selected'), 'true');

  ctrl.dispose();
  assert.equal(env.getDocListenerCount(), 0);
  assert.equal(env.getWinListenerCount(), 0);
});

test('W9-Pro1 模式(b)与(c)：Ctrl+左键扫动、批量态免键左键扫动、精准吞噬 click 防二次反选与宿主跳转、普通单击零干扰', () => {
  const env = createSweepDomEnv();
  const { rows } = createSidebarFixture(env.doc, ['r1', 'r2', 'r3', 'r4']);

  const hostOpens = [];
  const rowActionClicks = [];
  for (const item of rows) {
    item.row.addEventListener('click', () => {
      hostOpens.push(item.id);
    });
    item.actionBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      rowActionClicks.push(item.id);
    });
  }

  const ctrl = batchUi.createSessionBatchController({
    document: env.doc,
    window: env.win,
    lang: 'zh-CN',
    invokeBatchAction: async () => ({ ok: true })
  });
  ctrl.mount();

  env.setPointHitTarget(rows[0].row);
  rows[0].row.dispatchEvent({ type: 'pointerdown', button: 0, buttons: 1 });
  rows[0].row.dispatchEvent({ type: 'pointerup', button: 0, buttons: 0 });
  const normalClick = rows[0].row.click();
  assert.equal(normalClick.defaultPrevented, false);
  assert.deepEqual(hostOpens, ['r1']);
  assert.equal(ctrl.isSelectionMode(), false);

  const ctrlDown = rows[0].row.dispatchEvent({ type: 'pointerdown', button: 0, buttons: 1, ctrlKey: true });
  assert.equal(ctrlDown.defaultPrevented, true);
  assert.equal(ctrl.isSelectionMode(), true);
  assert.equal(ctrl.getStats().sweepMode, 'ctrl-drag');
  assert.equal(env.doc.body.getAttribute('data-ag-batch-sweeping'), 'true');
  assert.deepEqual(ctrl.getSelectedIds(), ['r1']);

  env.setPointHitTarget(rows[1].row);
  rows[1].row.dispatchEvent({ type: 'pointermove', buttons: 1, ctrlKey: true, clientX: 50, clientY: 60 });
  env.setPointHitTarget(rows[2].row);
  rows[2].row.dispatchEvent({ type: 'pointerover', buttons: 1, ctrlKey: true, clientX: 50, clientY: 100 });
  assert.deepEqual(ctrl.getSelectedIds().sort(), ['r1', 'r2', 'r3']);

  rows[2].row.dispatchEvent({ type: 'pointerup', button: 0, buttons: 0, ctrlKey: true });
  assert.equal(ctrl.getStats().sweepActive, false);
  assert.equal(env.doc.body.getAttribute('data-ag-batch-sweeping'), null);

  const suppressedAfterCtrlDrag = rows[2].row.click({ ctrlKey: true });
  assert.equal(suppressedAfterCtrlDrag.defaultPrevented, true);
  assert.equal(suppressedAfterCtrlDrag.propagationStopped, true);
  assert.deepEqual(ctrl.getSelectedIds().sort(), ['r1', 'r2', 'r3']);
  assert.deepEqual(hostOpens, ['r1']);

  env.setPointHitTarget(rows[0].actionBtn);
  const actDown = rows[0].actionBtn.dispatchEvent({ type: 'pointerdown', button: 0, buttons: 1 });
  assert.equal(actDown.defaultPrevented, false);
  assert.equal(ctrl.getStats().sweepActive, false);
  rows[0].actionBtn.click();
  assert.deepEqual(rowActionClicks, ['r1']);

  env.setPointHitTarget(rows[1].row);
  rows[1].row.dispatchEvent({ type: 'pointerdown', button: 0, buttons: 1 });
  assert.equal(ctrl.getStats().sweepMode, 'selection-drag');
  assert.deepEqual(ctrl.getSelectedIds().sort(), ['r1', 'r3']);

  env.setPointHitTarget(rows[2].row);
  rows[2].row.dispatchEvent({ type: 'pointermove', buttons: 1, clientX: 50, clientY: 100 });
  assert.deepEqual(ctrl.getSelectedIds(), ['r1']);

  rows[2].row.dispatchEvent({ type: 'pointermove', buttons: 0, clientX: 50, clientY: 110 });
  assert.equal(ctrl.getStats().sweepActive, false);
  assert.equal(env.doc.body.getAttribute('data-ag-batch-sweeping'), null);

  const cb4 = rows[3].row.querySelector('[data-testid="ag-batch-row-checkbox"]');
  assert.ok(cb4);
  env.setPointHitTarget(cb4);
  cb4.dispatchEvent({ type: 'pointerdown', button: 0, buttons: 1 });
  assert.equal(ctrl.getStats().sweepMode, 'selection-drag');
  assert.deepEqual(ctrl.getSelectedIds().sort(), ['r1', 'r4']);
  cb4.dispatchEvent({ type: 'pointerup', button: 0, buttons: 0 });
  const suppressedCbClick = cb4.click();
  assert.equal(suppressedCbClick.defaultPrevented, true);
  assert.deepEqual(ctrl.getSelectedIds().sort(), ['r1', 'r4']);
  assert.deepEqual(hostOpens, ['r1']);

  rows[3].row.dispatchEvent({ type: 'pointerdown', button: 0, buttons: 1 });
  assert.equal(ctrl.getStats().sweepActive, true);
  rows[3].row.dispatchEvent({ type: 'pointercancel' });
  assert.equal(ctrl.getStats().sweepActive, false);

  ctrl.clearSelection();
  rows[0].row.dispatchEvent({ type: 'pointerdown', button: 0, buttons: 1 });
  rows[0].row.dispatchEvent({ type: 'pointerup', button: 0, buttons: 0 });
  rows[0].row.click();
  rows[2].row.dispatchEvent({ type: 'pointerdown', button: 0, buttons: 1, shiftKey: true });
  assert.equal(ctrl.getStats().sweepActive, false);
  rows[2].row.dispatchEvent({ type: 'pointerup', button: 0, buttons: 0, shiftKey: true });
  rows[2].row.click({ shiftKey: true });
  assert.deepEqual(ctrl.getSelectedIds().sort(), ['r1', 'r2', 'r3']);

  ctrl.dispose();
  assert.equal(env.getDocListenerCount(), 0);
  assert.equal(env.getWinListenerCount(), 0);
});

test('W9-Pro1 Windows 风格 Ctrl 键帽微动画引导：紧凑尺寸、中繁英回退与 0 infinite 静态门禁', () => {
  const env = createSweepDomEnv();
  createSidebarFixture(env.doc, ['k1']);
  const ctrl = batchUi.createSessionBatchController({
    document: env.doc,
    window: env.win,
    lang: 'zh-CN',
    invokeBatchAction: async () => ({ ok: true })
  });
  ctrl.mount();

  const headerBar = env.doc.querySelector('[data-testid="ag-batch-header-bar"]');
  const ctrlHint = env.doc.querySelector('[data-testid="ag-batch-ctrl-hint"]');
  const keycap = env.doc.querySelector('[data-testid="ag-batch-ctrl-keycap"]');
  const hintText = env.doc.querySelector('[data-testid="ag-batch-ctrl-hint-text"]');
  assert.ok(headerBar && ctrlHint && keycap && hintText);
  assert.equal(ctrlHint.hidden, true);
  assert.equal(ctrlHint.getAttribute('data-open'), 'false');
  assert.equal(ctrlHint.getAttribute('aria-hidden'), 'true');

  ctrl.enterSelectionMode();
  assert.equal(ctrlHint.hidden, false);
  assert.equal(ctrlHint.getAttribute('data-open'), 'true');
  assert.equal(ctrlHint.getAttribute('aria-hidden'), 'false');
  assert.equal(keycap.tagName, 'KBD');
  assert.equal(keycap.classList.contains('ag-sbm-ctrl-keycap'), true);
  assert.equal(keycap.textContent, 'Ctrl');
  assert.equal(hintText.textContent, '扫过即选');
  assert.equal(/\p{Extended_Pictographic}/u.test(headerBar.outerHTML), false);

  ctrl.setLang('zh-TW');
  assert.equal(hintText.textContent, '掃過即選');
  ctrl.setLang('en');
  assert.equal(hintText.textContent, 'Sweep');

  ctrl.exitSelectionMode();
  assert.equal(ctrlHint.hidden, true);
  assert.equal(ctrlHint.getAttribute('data-open'), 'false');
  assert.equal(ctrlHint.getAttribute('aria-hidden'), 'true');

  const css = batchUi.buildSessionBatchCss();
  assert.doesNotMatch(css, /\binfinite\b/i);
  assert.match(css, /\.ag-sbm-ctrl-hint\s*\{[^}]*height:\s*18px;[^}]*max-height:\s*20px;/);
  assert.match(css, /\.ag-sbm-ctrl-hint\[hidden\]\s*\{\s*display:\s*none\s*!important;\s*\}/);
  assert.match(css, /\.ag-sbm-ctrl-keycap\s*\{[^}]*height:\s*16px;/);
  assert.match(css, /\.ag-sbm-ctrl-hint\[data-open="true"\]\s+\.ag-sbm-ctrl-keycap\s*\{[^}]*animation-name:\s*agSbmCtrlKeycapPress;[^}]*animation-iteration-count:\s*2;/);
  assert.match(css, /translate3d\(0,\s*1\.5px,\s*0\)/);
  assert.match(css, /@media\s*\(prefers-reduced-motion:\s*reduce\)[\s\S]*\.ag-sbm-ctrl-keycap[\s\S]*animation:\s*none\s*!important/);

  ctrl.dispose();
  assert.equal(env.getDocListenerCount(), 0);
  assert.equal(env.getWinListenerCount(), 0);
});

test('W9-Pro1 存储清理中心：自定义复选框主题对齐、原生 checkbox 契约保真与顶部第三张 KPI 卡片防单字孤行修复', () => {
  const css = storageUi.buildSessionStorageCss();
  assert.doesNotMatch(css, /\binfinite\b/i);

  assert.match(css, /\.ag-scc-drawer\s*\{[^}]*width:\s*min\(708px,\s*100%\);/);
  assert.match(css, /\.ag-scc-kpi-card\s*\{[^}]*padding:\s*10px\s+10px;/);
  assert.match(css, /\.ag-scc-kpi-sub\s*\{[^}]*line-height:\s*1\.4;[^}]*text-wrap:\s*pretty;/);

  assert.match(css, /\.ag-scc-row-checkbox\s*\{[^}]*appearance:\s*none;[^}]*-webkit-appearance:\s*none;[^}]*width:\s*16px;[^}]*height:\s*16px;[^}]*border-radius:\s*5px;[^}]*flex-shrink:\s*0;[^}]*position:\s*relative;[^}]*cursor:\s*pointer;/);
  assert.match(css, /\.ag-scc-row-checkbox:hover:not\(:disabled\)\s*\{[^}]*border-color:\s*var\(--ag-scc-accent\);/);
  assert.match(css, /\.ag-scc-row-checkbox:checked[\s\S]*?background:\s*var\(--ag-scc-accent\);[\s\S]*?border-color:\s*var\(--ag-scc-accent\);/);
  assert.match(css, /\.ag-scc-row-checkbox::after\s*\{[^}]*transform:\s*translate\(-50%,\s*-50%\)\s*rotate\(42deg\)\s*scale\(0\.55\);/);
  assert.match(css, /\.ag-scc-row-checkbox:checked::after\s*\{[^}]*opacity:\s*1;[^}]*transform:\s*translate\(-50%,\s*-50%\)\s*rotate\(42deg\)\s*scale\(1\);/);
  assert.match(css, /\.ag-scc-row-checkbox:focus-visible\s*\{[^}]*outline:\s*2px\s+solid\s+var\(--ag-scc-accent\);/);
  assert.match(css, /\.ag-scc-row-checkbox:disabled\s*\{[^}]*cursor:\s*not-allowed;/);
  assert.match(css, /#ag-storage-cleanup-modal\[data-theme="light"\]\s+\.ag-scc-row-checkbox\b/);
  assert.match(css, /#ag-storage-cleanup-modal\[data-theme="light"\]\s+\.ag-scc-row-checkbox:disabled\b/);
  assert.match(css, /\.ag-scc-search-input:focus,\s*\.ag-scc-search-input:focus-visible\s*\{[^}]*outline:\s*none;[^}]*box-shadow:\s*none;/);

  const env = createSweepDomEnv();
  const snap = {
    totals: {
      totalBytes: 32 * 1024 * 1024,
      transcriptBytes: 18 * 1024 * 1024,
      mediaBytes: 4 * 1024 * 1024,
      tempSystemBytes: 8 * 1024 * 1024,
      artifactOtherBytes: 2 * 1024 * 1024,
      reclaimableBytes: 8 * 1024 * 1024,
      reclaimableFileCount: 3,
      fileCount: 10,
      sessionCount: 2
    },
    sessions: [
      {
        conversationId: 'st-1',
        title: 'Cleanable Session',
        totalBytes: 22 * 1024 * 1024,
        transcriptBytes: 10 * 1024 * 1024,
        mediaBytes: 2 * 1024 * 1024,
        tempSystemBytes: 8 * 1024 * 1024,
        artifactOtherBytes: 2 * 1024 * 1024,
        reclaimableBytes: 8 * 1024 * 1024,
        reclaimableFileCount: 3,
        fileCount: 6
      },
      {
        conversationId: 'st-2',
        title: 'Clean Session',
        totalBytes: 10 * 1024 * 1024,
        transcriptBytes: 8 * 1024 * 1024,
        mediaBytes: 2 * 1024 * 1024,
        tempSystemBytes: 0,
        artifactOtherBytes: 0,
        reclaimableBytes: 0,
        reclaimableFileCount: 0,
        fileCount: 4
      }
    ]
  };

  const ctrl = storageUi.createSessionStorageUiController({
    document: env.doc,
    window: env.win,
    lang: 'zh-CN',
    theme: 'light',
    initialSnapshot: snap,
    observeMutations: false
  });
  ctrl.start();
  ctrl.openCleanupCenter({ refreshOnOpen: false });

  const checkboxes = env.doc.querySelectorAll('.ag-scc-row-checkbox');
  assert.equal(checkboxes.length, 2);
  assert.equal(checkboxes[0].tagName, 'INPUT');
  assert.equal(checkboxes[0].type, 'checkbox');
  assert.equal(checkboxes[0].checked, true);
  assert.equal(checkboxes[0].disabled, false);
  assert.equal(checkboxes[1].disabled, true);

  const reclaimBtn = env.doc.getElementById('ag-scc-reclaim-btn');
  assert.equal(reclaimBtn.disabled, false);

  checkboxes[0].checked = false;
  checkboxes[0].dispatchEvent({ type: 'change' });
  assert.equal(reclaimBtn.disabled, true);

  checkboxes[0].checked = true;
  checkboxes[0].dispatchEvent({ type: 'change' });
  assert.equal(reclaimBtn.disabled, false);

  ctrl.dispose();
  assert.equal(env.getDocListenerCount(), 0);
  assert.equal(env.getWinListenerCount(), 0);
});
