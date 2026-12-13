'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const quickPinMod = require('../src/renderer/sidebar-quick-pin.js');

function createMockElement(tagName, ownerDoc) {
  const listeners = new Map();
  const attrs = new Map();
  const classes = new Set();

  const el = {
    nodeType: 1,
    tagName: String(tagName || 'DIV').toUpperCase(),
    ownerDocument: ownerDoc,
    parentElement: null,
    children: [],
    tabIndex: -1,
    type: '',
    _innerHTML: '',
    _textContent: '',
    get id() { return attrs.get('id') || ''; },
    set id(v) { attrs.set('id', String(v || '')); },
    get className() { return Array.from(classes).join(' '); },
    set className(v) {
      classes.clear();
      String(v || '').split(/\s+/).filter(Boolean).forEach((c) => classes.add(c));
    },
    get innerHTML() { return el._innerHTML; },
    set innerHTML(v) { el._innerHTML = String(v ?? ''); },
    get textContent() { return el._textContent; },
    set textContent(v) { el._textContent = String(v ?? ''); },
    get firstElementChild() { return el.children[0] || null; },
    get nextElementSibling() {
      if (!el.parentElement) return null;
      const idx = el.parentElement.children.indexOf(el);
      return idx >= 0 ? (el.parentElement.children[idx + 1] || null) : null;
    },
    get isConnected() {
      let cur = el;
      while (cur) {
        if (cur === ownerDoc.body || cur === ownerDoc.head || cur === ownerDoc.documentElement) return true;
        cur = cur.parentElement;
      }
      return false;
    },
    setAttribute(k, v) { attrs.set(String(k), String(v)); },
    getAttribute(k) { return attrs.has(String(k)) ? attrs.get(String(k)) : null; },
    hasAttribute(k) { return attrs.has(String(k)); },
    removeAttribute(k) { attrs.delete(String(k)); },
    appendChild(child) {
      if (!child) return child;
      if (child.parentElement) child.remove();
      child.parentElement = el;
      el.children.push(child);
      return child;
    },
    insertBefore(child, ref) {
      if (!child) return child;
      if (child.parentElement) child.remove();
      child.parentElement = el;
      const idx = ref ? el.children.indexOf(ref) : -1;
      if (idx >= 0) el.children.splice(idx, 0, child);
      else el.children.push(child);
      return child;
    },
    remove() {
      if (!el.parentElement) return;
      const idx = el.parentElement.children.indexOf(el);
      if (idx >= 0) el.parentElement.children.splice(idx, 1);
      el.parentElement = null;
    },
    matches(sel) {
      return sel.split(',').some((raw) => {
        const s = raw.trim();
        if (!s) return false;
        if (s.startsWith('#')) return el.id === s.slice(1);
        if (s.startsWith('.')) return classes.has(s.slice(1));
        const tagAndRest = s.match(/^([a-zA-Z0-9_-]+)?((?:\[[^\]]+\])+)$/);
        if (tagAndRest) {
          if (tagAndRest[1] && el.tagName !== tagAndRest[1].toUpperCase()) return false;
          const attrMatches = tagAndRest[2].match(/\[[^\]]+\]/g) || [];
          return attrMatches.every((part) => {
            const inner = part.slice(1, -1);
            const eq = inner.indexOf('=');
            if (eq === -1) return attrs.has(inner);
            const k = inner.slice(0, eq).trim();
            const v = inner.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
            return attrs.get(k) === v;
          });
        }
        return el.tagName === s.toUpperCase();
      });
    },
    closest(sel) {
      let cur = el;
      while (cur) {
        if (cur.matches(sel)) return cur;
        cur = cur.parentElement;
      }
      return null;
    },
    querySelectorAll(sel) {
      const out = [];
      const walk = (n) => {
        for (const ch of n.children || []) {
          if (ch.matches(sel)) out.push(ch);
          walk(ch);
        }
      };
      walk(el);
      return out;
    },
    querySelector(sel) {
      return el.querySelectorAll(sel)[0] || null;
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      const eventObj = ev || {};
      if (!eventObj.target) eventObj.target = el;
      let stopped = false;
      const origStop = eventObj.stopPropagation;
      eventObj.stopPropagation = () => {
        stopped = true;
        if (typeof origStop === 'function') origStop();
      };
      eventObj.stopImmediatePropagation = () => {
        stopped = true;
      };
      if (typeof eventObj.preventDefault !== 'function') {
        eventObj.preventDefault = () => { eventObj.defaultPrevented = true; };
      }
      let cur = el;
      while (cur) {
        const set = cur === el ? listeners.get(eventObj.type) : cur._listeners?.get(eventObj.type);
        if (set) {
          for (const fn of Array.from(set)) fn(eventObj);
        }
        if (stopped) break;
        cur = cur.parentElement;
      }
      return true;
    },
    click() {
      el.dispatchEvent({ type: 'click', target: el });
    },
    focus() {
      ownerDoc.activeElement = el;
    },
    _listeners: listeners
  };
  return el;
}

function createMockDoc() {
  const observers = [];
  const doc = {
    activeElement: null,
    createElement(tag) { return createMockElement(tag, doc); },
    getElementById(id) { return doc.documentElement.querySelector(`#${id}`); },
    querySelector(sel) { return doc.documentElement.querySelector(sel); },
    querySelectorAll(sel) { return doc.documentElement.querySelectorAll(sel); },
    _observers: observers
  };
  doc.documentElement = createMockElement('html', doc);
  doc.head = createMockElement('head', doc);
  doc.body = createMockElement('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  class MockMutationObserver {
    constructor(cb) {
      this._cb = cb;
      observers.push(this);
    }
    observe() { }
    disconnect() { this._disconnected = true; }
    trigger(records) { if (!this._disconnected) this._cb(records); }
  }

  return { doc, win: { MutationObserver: MockMutationObserver }, observers };
}

function buildConversationRow(doc, { id, title, pinned = false, selected = false, withArchive = true, onNativePin = null, onWorkspacePin = null }) {
  const row = doc.createElement('div');
  row.setAttribute('data-testid', 'conversation-row-sidebar');
  row.setAttribute('data-cascade-id', id);
  row.setAttribute('data-pinned', pinned ? 'true' : 'false');
  row.setAttribute('data-selected', selected ? 'true' : 'false');
  row.className = 'relative w-full agy-sidebar-row group';

  const link = doc.createElement('a');
  link.setAttribute('href', `/c/${id}`);
  link.setAttribute('aria-label', title);
  row.appendChild(link);

  const titleSpan = doc.createElement('span');
  titleSpan.className = 'truncate inline-block text-left w-full';
  titleSpan.textContent = title;
  row.appendChild(titleSpan);

  const actions = doc.createElement('div');
  actions.className = 'agy-row-actions flex items-center justify-end gap-0.5';
  let archiveBtn = null;
  if (withArchive) {
    archiveBtn = doc.createElement('button');
    archiveBtn.setAttribute('data-testid', 'conversation-archive-button');
    archiveBtn.setAttribute('aria-label', '归档会话');
    archiveBtn.className = 'agy-button agy-button-icon bg-transparent text-muted-foreground hover:text-foreground hover:bg-secondary h-6 w-6 shrink-0 rounded-md';
    actions.appendChild(archiveBtn);
  }
  const kebabBtn = doc.createElement('button');
  kebabBtn.setAttribute('data-testid', 'conversation-kebab');
  kebabBtn.setAttribute('aria-label', '更多选项');
  kebabBtn.className = 'agy-button agy-button-icon bg-transparent text-muted-foreground hover:text-foreground hover:bg-secondary h-6 w-6 shrink-0 rounded-md';
  actions.appendChild(kebabBtn);
  row.appendChild(actions);

  if (typeof onNativePin === 'function') {
    row.__reactFiber$mock = {
      return: {
        return: {
          memoizedProps: {
            items: () => [
              { id: 'rename', testId: 'conversation-rename-menu-item', onClick: () => { } },
              {
                id: 'pin',
                testId: 'conversation-pin-menu-item',
                label: row.getAttribute('data-pinned') === 'true' ? 'Unpin This Conversation' : 'Pin This Conversation',
                onClick: () => {
                  const next = row.getAttribute('data-pinned') !== 'true';
                  row.setAttribute('data-pinned', next ? 'true' : 'false');
                  onNativePin(next);
                }
              },
              {
                id: 'pin-workspace',
                testId: 'conversation-pin-workspace-menu-item',
                onClick: () => { if (typeof onWorkspacePin === 'function') onWorkspacePin(); }
              }
            ]
          }
        }
      }
    };
  }

  return { row, link, actions, archiveBtn, kebabBtn };
}

test('快捷置顶图钉挂载于归档按钮左侧、沿用宿主按钮样式、图标形态与三语文案同步', () => {
  const { doc, win } = createMockDoc();
  const r1 = buildConversationRow(doc, { id: 'conv-a', title: '会话 A', pinned: false, withArchive: true, onNativePin: () => { } });
  const r2 = buildConversationRow(doc, { id: 'conv-b', title: '会话 B', pinned: true, withArchive: false, onNativePin: () => { } });
  doc.body.appendChild(r1.row);
  doc.body.appendChild(r2.row);

  const ctrl = quickPinMod.createSidebarQuickPinController({ document: doc, window: win, lang: 'zh-CN' });
  ctrl.start();

  // 有归档按钮时排在归档左侧
  const pinA = r1.actions.children[0];
  assert.equal(pinA.getAttribute('data-ag-quick-pin'), 'true');
  assert.equal(pinA.nextElementSibling, r1.archiveBtn);
  assert.ok(pinA.className.includes('h-6'));
  assert.ok(pinA.className.includes('w-6'));
  assert.equal(pinA.getAttribute('aria-label'), '置顶会话');
  assert.equal(pinA.getAttribute('title'), '置顶会话');
  assert.equal(pinA.getAttribute('aria-pressed'), 'false');
  assert.ok(pinA.innerHTML.includes('rotate(45 12 12)'));
  assert.equal(pinA.innerHTML.includes('fill="currentColor"'), false);

  // 无归档按钮时排在 kebab 左侧，已置顶态用填充图钉
  const pinB = r2.actions.children[0];
  assert.equal(pinB.getAttribute('data-ag-quick-pin'), 'true');
  assert.equal(pinB.nextElementSibling, r2.kebabBtn);
  assert.equal(pinB.getAttribute('aria-label'), '取消置顶');
  assert.equal(pinB.getAttribute('title'), '取消置顶');
  assert.equal(pinB.getAttribute('aria-pressed'), 'true');
  assert.ok(pinB.innerHTML.includes('fill="currentColor"'));

  // 三语切换实时更新（zh-TW / en / zh-CN）
  ctrl.setLang('zh-TW');
  assert.equal(pinA.getAttribute('aria-label'), '置頂會話');
  assert.equal(pinB.getAttribute('aria-label'), '取消置頂');

  ctrl.setLang('en');
  assert.equal(pinA.getAttribute('aria-label'), 'Pin conversation');
  assert.equal(pinB.getAttribute('aria-label'), 'Unpin conversation');
  assert.equal(pinA.getAttribute('title'), 'Pin conversation');
  assert.equal(pinB.getAttribute('title'), 'Unpin conversation');

  // 样式规则覆盖悬停/焦点显隐、已置顶会话非悬停隐藏图钉（仿 Codex），悬停/焦点时展示取消图钉
  const styleTag = doc.getElementById(quickPinMod.QUICK_PIN_STYLE_ID);
  assert.ok(styleTag);
  assert.ok(styleTag.textContent.includes(':focus-within .agy-row-actions'));
  assert.ok(styleTag.textContent.includes('[data-pinned="true"]:not(:hover):not(:focus-within) .agy-row-actions'));
  assert.ok(styleTag.textContent.includes('[data-pinned="true"]:hover .agy-row-actions'));
  assert.equal(styleTag.textContent.includes('[data-pinned="true"] .agy-row-actions {\n        opacity: 1'), false);

  ctrl.dispose();
  assert.equal(doc.querySelectorAll('[data-ag-quick-pin="true"]').length, 0);
  assert.equal(doc.getElementById(quickPinMod.QUICK_PIN_STYLE_ID), null);
});

test('点击及键盘 Enter/Space 仅切换置顶状态，复用宿主原生置顶且不切换当前会话、不破坏输入框草稿', () => {
  const { doc, win, observers } = createMockDoc();
  let rowNavClicks = 0;
  let workspacePinCalls = 0;
  const pinHistory = [];

  // 当前正在编辑的会话 A 输入框草稿
  const editor = doc.createElement('div');
  editor.setAttribute('data-lexical-editor', 'true');
  editor.setAttribute('contenteditable', 'true');
  editor.textContent = '保留中的未发送草稿';
  doc.body.appendChild(editor);
  editor.focus();

  // 未打开的会话 B
  const rB = buildConversationRow(doc, {
    id: 'conv-b',
    title: '未打开会话 B',
    pinned: false,
    selected: false,
    onNativePin: (next) => pinHistory.push(next),
    onWorkspacePin: () => { workspacePinCalls += 1; }
  });
  rB.row.addEventListener('click', () => { rowNavClicks += 1; });
  doc.body.appendChild(rB.row);

  const ctrl = quickPinMod.createSidebarQuickPinController({
    document: doc,
    window: win,
    lang: 'zh-CN',
    debounceMs: 0
  });
  ctrl.start();

  const pinBtn = rB.actions.querySelector('[data-ag-quick-pin="true"]');
  assert.equal(pinBtn.tabIndex, 0);

  // 点击置顶：调用宿主原生 pin，不触发行点击导航、不误触 pin-workspace、保留草稿与焦点
  pinBtn.click();
  observers[0].trigger([{ type: 'attributes', attributeName: 'data-pinned', target: rB.row }]);
  assert.deepEqual(pinHistory, [true]);
  assert.equal(workspacePinCalls, 0);
  assert.equal(rowNavClicks, 0);
  assert.equal(editor.textContent, '保留中的未发送草稿');
  assert.equal(doc.activeElement, editor);
  assert.equal(pinBtn.getAttribute('aria-pressed'), 'true');
  assert.equal(pinBtn.getAttribute('aria-label'), '取消置顶');
  assert.ok(pinBtn.innerHTML.includes('fill="currentColor"'));

  // 键盘聚焦并用 Enter 取消置顶，再用 Space 再次置顶
  pinBtn.focus();
  pinBtn.dispatchEvent({ type: 'keydown', key: 'Enter' });
  observers[0].trigger([{ type: 'attributes', attributeName: 'data-pinned', target: rB.row }]);
  assert.deepEqual(pinHistory, [true, false]);
  assert.equal(pinBtn.getAttribute('aria-pressed'), 'false');
  assert.equal(pinBtn.getAttribute('aria-label'), '置顶会话');
  assert.equal(pinBtn.innerHTML.includes('fill="currentColor"'), false);

  pinBtn.dispatchEvent({ type: 'keydown', key: ' ' });
  observers[0].trigger([{ type: 'attributes', attributeName: 'data-pinned', target: rB.row }]);
  assert.deepEqual(pinHistory, [true, false, true]);
  assert.equal(pinBtn.getAttribute('aria-pressed'), 'true');
  assert.equal(rowNavClicks, 0);
  assert.equal(editor.textContent, '保留中的未发送草稿');

  // 模拟宿主原菜单修改 data-pinned 为 false -> 快捷图钉自动双向同步
  rB.row.setAttribute('data-pinned', 'false');
  observers[0].trigger([{ type: 'attributes', attributeName: 'data-pinned', target: rB.row }]);
  assert.equal(pinBtn.getAttribute('aria-pressed'), 'false');
  assert.equal(pinBtn.getAttribute('aria-label'), '置顶会话');

  ctrl.dispose();
});

test('无 React Fiber 时降级通过宿主 kebab 菜单点击 conversation-pin-menu-item 且构建产物包含快捷置顶模块', () => {
  const { doc, win } = createMockDoc();
  const rC = buildConversationRow(doc, { id: 'conv-c', title: '兜底测试会话', pinned: false });
  doc.body.appendChild(rC.row);

  let menuClicked = false;
  rC.kebabBtn.addEventListener('click', () => {
    const item = doc.createElement('div');
    item.setAttribute('role', 'menuitem');
    item.setAttribute('data-testid', 'conversation-pin-menu-item');
    item.addEventListener('click', () => {
      menuClicked = true;
      rC.row.setAttribute('data-pinned', 'true');
      item.remove();
    });
    doc.body.appendChild(item);
  });

  const ctrl = quickPinMod.createSidebarQuickPinController({ document: doc, window: win, debounceMs: 0 });
  ctrl.start();
  const pinBtn = rC.actions.querySelector('[data-ag-quick-pin="true"]');
  pinBtn.click();
  assert.equal(menuClicked, true);
  assert.equal(rC.row.getAttribute('data-pinned'), 'true');

  const builtRenderer = fs.readFileSync(path.join(ROOT, 'lib', 'meter-renderer.js'), 'utf8');
  assert.ok(builtRenderer.includes('AGSidebarQuickPin'));
  assert.ok(builtRenderer.includes('conversation-pin-menu-item'));
  assert.ok(builtRenderer.includes('sidebarQuickPin.pin'));
  ctrl.dispose();
});
