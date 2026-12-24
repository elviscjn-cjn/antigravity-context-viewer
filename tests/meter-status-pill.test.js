'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const AGStatusPill = require('../src/renderer/status-pill.js');
const core = require('../lib/meter-core.js');

function readUtf8(rel) {
  const root = path.resolve(__dirname, '..');
  const direct = path.join(root, rel);
  if (fs.existsSync(direct)) return fs.readFileSync(direct, 'utf8');
  return fs.readFileSync(path.join(root, 'lib', rel), 'utf8');
}

function createDomHarness() {
  class MockClassList {
    constructor(el) {
      this._el = el;
      this._set = new Set();
    }
    _syncFromString(str) {
      this._set = new Set(String(str || '').split(/\s+/).filter(Boolean));
    }
    _syncToString() {
      this._el._className = Array.from(this._set).join(' ');
    }
    add(...cls) { cls.forEach((c) => c && this._set.add(c)); this._syncToString(); }
    remove(...cls) { cls.forEach((c) => this._set.delete(c)); this._syncToString(); }
    toggle(c, force) {
      const next = force === undefined ? !this._set.has(c) : Boolean(force);
      if (next) this._set.add(c);
      else this._set.delete(c);
      this._syncToString();
      return next;
    }
    contains(c) { return this._set.has(c); }
  }

  class MockElement {
    constructor(tagName, ownerDocument) {
      this.tagName = String(tagName || 'div').toUpperCase();
      this.ownerDocument = ownerDocument;
      this.children = [];
      this.parentNode = null;
      this.parentElement = null;
      this.attributes = new Map();
      this.classList = new MockClassList(this);
      this._className = '';
      this._id = '';
      this._textContent = '';
      this._innerHTML = '';
      this.hidden = false;
      this.disabled = false;
      this.shadowRoot = null;
      this.listeners = new Map();
      this._rect = { left: 120, top: 36, width: 104, height: 26, right: 224, bottom: 62 };
      const styleMap = new Map();
      this.style = new Proxy(styleMap, {
        get(target, prop) {
          if (prop === 'setProperty') return (k, v) => target.set(String(k), String(v));
          if (prop === 'getPropertyValue') return (k) => target.get(String(k)) || '';
          if (prop === 'removeProperty') return (k) => target.delete(String(k));
          return target.get(String(prop)) || '';
        },
        set(target, prop, val) {
          target.set(String(prop), val == null ? '' : String(val));
          return true;
        }
      });
    }
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === this.ownerDocument.documentElement || cur === this.ownerDocument.body) return true;
        cur = cur.parentNode || cur.host || null;
      }
      return false;
    }
    get id() { return this._id; }
    set id(v) { this._id = String(v || ''); this.setAttribute('id', this._id); }
    get className() { return this._className; }
    set className(v) { this._className = String(v || ''); this.classList._syncFromString(this._className); this.attributes.set('class', this._className); }
    get textContent() {
      if (this.children.length === 0) return this._textContent;
      return this._textContent + this.children.map((c) => c.textContent).join('');
    }
    set textContent(v) {
      this.children = [];
      this._textContent = String(v ?? '');
    }
    get innerHTML() { return this._innerHTML; }
    set innerHTML(v) {
      this._innerHTML = String(v ?? '');
      this.children = [];
      this._textContent = '';
    }
    get nextElementSibling() {
      const p = this.parentNode;
      if (!p || !Array.isArray(p.children)) return null;
      const idx = p.children.indexOf(this);
      return idx >= 0 && idx + 1 < p.children.length ? p.children[idx + 1] : null;
    }
    attachShadow() {
      const sr = new MockElement('#shadow-root', this.ownerDocument);
      sr.host = this;
      this.shadowRoot = sr;
      return sr;
    }
    setAttribute(k, v) {
      const key = String(k);
      const val = String(v ?? '');
      this.attributes.set(key, val);
      if (key === 'id') this._id = val;
      if (key === 'class') this.classList._syncFromString(val);
    }
    getAttribute(k) {
      const key = String(k);
      return this.attributes.has(key) ? this.attributes.get(key) : null;
    }
    hasAttribute(k) { return this.attributes.has(String(k)); }
    removeAttribute(k) { this.attributes.delete(String(k)); }
    appendChild(child) {
      if (!child) return child;
      child.remove();
      this.children.push(child);
      child.parentNode = this;
      child.parentElement = this.tagName === '#SHADOW-ROOT' ? null : this;
      return child;
    }
    insertAdjacentElement(pos, child) {
      if (pos === 'afterend' && this.parentNode) {
        child.remove();
        const idx = this.parentNode.children.indexOf(this);
        this.parentNode.children.splice(idx + 1, 0, child);
        child.parentNode = this.parentNode;
        child.parentElement = this.parentNode;
        return child;
      }
      return this.appendChild(child);
    }
    remove() {
      if (this.parentNode && Array.isArray(this.parentNode.children)) {
        const idx = this.parentNode.children.indexOf(this);
        if (idx >= 0) this.parentNode.children.splice(idx, 1);
      }
      this.parentNode = null;
      this.parentElement = null;
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) {
      this.listeners.get(type)?.delete(fn);
    }
    dispatchEvent(ev) {
      const evt = {
        type: ev.type,
        key: ev.key || '',
        target: ev.target || this,
        composedPath: () => [this],
        preventDefault() {},
        stopPropagation() {}
      };
      for (const fn of Array.from(this.listeners.get(ev.type) || [])) {
        fn(evt);
      }
      return true;
    }
    click() {
      this.dispatchEvent({ type: 'click', target: this });
    }
    focus() {}
    getBoundingClientRect() {
      return { ...this._rect };
    }
    _matchesSimple(sel) {
      const s = String(sel || '').trim();
      if (!s) return false;
      if (s.startsWith('#')) return this._id === s.slice(1);
      if (s.startsWith('.')) return this.classList.contains(s.slice(1));
      const m = s.match(/^\[([^\]=]+)(?:="([^"]*)")?\]$/);
      if (m) {
        if (!this.hasAttribute(m[1])) return false;
        return m[2] === undefined ? true : this.getAttribute(m[1]) === m[2];
      }
      return this.tagName.toLowerCase() === s.toLowerCase();
    }
    querySelectorAll(sel) {
      const parts = String(sel || '').split(',').map((p) => p.trim()).filter(Boolean);
      const out = [];
      const visit = (node) => {
        for (const ch of node.children || []) {
          if (parts.some((p) => ch._matchesSimple(p))) out.push(ch);
          visit(ch);
          if (ch.shadowRoot) visit(ch.shadowRoot);
        }
      };
      visit(this);
      return out;
    }
    querySelector(sel) {
      return this.querySelectorAll(sel)[0] || null;
    }
  }

  const winListeners = new Map();
  const doc = {
    documentElement: null,
    body: null,
    listeners: new Map(),
    createElement(tag) { return new MockElement(tag, doc); },
    addEventListener(type, fn) {
      if (!doc.listeners.has(type)) doc.listeners.set(type, new Set());
      doc.listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      doc.listeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      for (const fn of Array.from(doc.listeners.get(ev.type) || [])) fn(ev);
    },
    querySelectorAll(sel) { return doc.documentElement.querySelectorAll(sel); },
    querySelector(sel) { return doc.documentElement.querySelector(sel); }
  };
  doc.documentElement = new MockElement('html', doc);
  doc.body = new MockElement('body', doc);
  doc.documentElement.appendChild(doc.body);

  const win = {
    innerWidth: 1400,
    innerHeight: 900,
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      winListeners.get(type)?.delete(fn);
    }
  };
  return { doc, win };
}

test('状态胶囊支持全部 9 态切换、变形动画类、深浅主题与中英双语切换', () => {
  const { doc, win } = createDomHarness();
  const changes = [];
  const ctrl = AGStatusPill.createSessionStatusPillController({
    document: doc,
    window: win,
    theme: 'dark',
    langPref: 'auto',
    pluginLang: 'zh-CN',
    onStatusChange: (status, sid, src) => changes.push({ status, sid, src })
  });
  doc.body.appendChild(ctrl.host);

  assert.equal(AGStatusPill.STATUS_ORDER.length, 9);
  ctrl.sync({ sessionId: 'sess-alpha', status: 'draft', theme: 'dark', langPref: 'zh', pluginLang: 'en' });
  assert.equal(ctrl.getState().label, '草稿');

  for (const st of AGStatusPill.STATUS_ORDER) {
    ctrl.selectStatus(st, 'test');
    const s = ctrl.getState();
    assert.equal(s.status, st);
    assert.equal(s.label, AGStatusPill.STATUS_LABELS['zh-CN'][st]);
  }
  const rootEl = ctrl.host.shadowRoot.querySelector('#ag-status-pill-root');
  assert.ok(rootEl.classList.contains('ag-status-pill-is-morphing'), '切换状态时应触发平滑形变动画类名');

  ctrl.sync({ sessionId: 'sess-alpha', status: 'in_review', theme: 'light', langPref: 'en', pluginLang: 'zh-CN' });
  assert.equal(ctrl.getState().theme, 'light');
  assert.equal(ctrl.getState().lang, 'en');
  assert.equal(ctrl.getState().label, 'In review');
  assert.equal(rootEl.getAttribute('data-theme'), 'light');

  ctrl.sync({ langPref: 'auto', pluginLang: 'zh-TW' });
  assert.equal(ctrl.getState().lang, 'zh-TW');
  assert.equal(ctrl.getState().label, '待確認');
  assert.ok(changes.length >= 8);

  ctrl.destroy();
});

test('状态胶囊顶层菜单包含 9 项状态及直接归档动作并反馈执行结果', async () => {
  const { doc, win } = createDomHarness();
  let archivedSid = '';
  const ctrl = AGStatusPill.createSessionStatusPillController({
    document: doc,
    window: win,
    theme: 'dark',
    langPref: 'zh',
    pluginLang: 'zh-CN',
    onStatusChange: () => {},
    onArchive: async (sid) => {
      archivedSid = sid;
      return { ok: true };
    }
  });
  doc.body.appendChild(ctrl.host);
  ctrl.sync({ sessionId: 'sess-archive-1', status: 'in_progress' });

  ctrl.openMenu();
  assert.equal(ctrl.getState().menuOpen, true);
  const menuHost = ctrl.getMenuHost();
  assert.ok(menuHost && menuHost.parentNode === doc.body, '下拉菜单必须挂载至顶层 body 防止被顶栏 overflow 裁切');

  const opts = menuHost.shadowRoot.querySelectorAll('.ag-sp-item');
  assert.equal(opts.length, 9);
  const archBtn = menuHost.shadowRoot.querySelector('#ag-sp-archive-btn');
  assert.ok(archBtn);
  archBtn.click();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(archivedSid, 'sess-archive-1');
  const fb = menuHost.shadowRoot.querySelector('#ag-sp-feedback');
  assert.equal(fb.getAttribute('data-tone'), 'ok');
  assert.equal(fb.textContent, '已归档当前会话');

  ctrl.destroy();
});

test('状态胶囊支持单击主区顺序切换下一状态、右侧箭头展开下拉栏且高频 sync 零重建零频闪', () => {
  const { doc, win } = createDomHarness();
  const events = [];
  const ctrl = AGStatusPill.createSessionStatusPillController({
    document: doc,
    window: win,
    theme: 'dark',
    langPref: 'zh',
    pluginLang: 'zh-CN',
    onStatusChange: (status, sid, src) => events.push({ status, sid, src })
  });
  doc.body.appendChild(ctrl.host);
  ctrl.sync({ sessionId: 'sess-cycle-1', status: 'draft', theme: 'dark', langPref: 'zh', pluginLang: 'zh-CN' });

  const mainBtn = ctrl.host.shadowRoot.querySelector('#ag-status-pill-button');
  const caretBtn = ctrl.host.shadowRoot.querySelector('#ag-status-pill-caret-btn');
  assert.ok(mainBtn && caretBtn, '必须同时存在主切态按钮与下拉菜单箭头按钮');

  for (let i = 1; i <= AGStatusPill.STATUS_ORDER.length; i++) {
    mainBtn.click();
    const expected = AGStatusPill.STATUS_ORDER[i % AGStatusPill.STATUS_ORDER.length];
    assert.equal(ctrl.getState().status, expected);
    assert.equal(ctrl.getState().menuOpen, false, '单击主区切换状态不应强行弹出下拉栏');
  }
  assert.equal(events.length, AGStatusPill.STATUS_ORDER.length);
  assert.equal(events[0].src, 'click');

  caretBtn.click();
  assert.equal(ctrl.getState().menuOpen, true);
  const menuHost = ctrl.getMenuHost();
  const firstOptsBefore = menuHost.shadowRoot.querySelectorAll('.ag-sp-item');
  assert.equal(firstOptsBefore.length, 9);

  for (let k = 0; k < 20; k++) {
    ctrl.sync({ sessionId: 'sess-cycle-1', status: 'draft', theme: 'dark', langPref: 'zh', pluginLang: 'zh-CN' });
  }
  const firstOptsAfterSync = menuHost.shadowRoot.querySelectorAll('.ag-sp-item');
  assert.strictEqual(firstOptsAfterSync[0], firstOptsBefore[0], '重复 sync 不得销毁重建菜单 DOM');

  mainBtn.click();
  assert.equal(ctrl.getState().status, 'todo');
  const firstOptsAfterClick = menuHost.shadowRoot.querySelectorAll('.ag-sp-item');
  assert.strictEqual(firstOptsAfterClick[1], firstOptsBefore[1], '主区切态应原地同步菜单选中项，避免整菜单闪烁');
  assert.equal(firstOptsAfterClick[1].getAttribute('aria-selected'), 'true');

  caretBtn.click();
  assert.equal(ctrl.getState().menuOpen, false);

  ctrl.destroy();
});

test('main.js、双设置页与构建配置已完整接线状态胶囊（含每会话持久化、非会话页隐退与安全归档过滤）', () => {
  const mainSrc = readUtf8('src/renderer/main.js');
  const tplSrc = readUtf8('src/renderer/template.html');
  const nsSrc = readUtf8('src/renderer/context-settings-ui.js');
  const buildSrc = readUtf8('scripts/build-renderer.js');

  assert.match(buildSrc, /STATUS_PILL_MODULE/);
  assert.match(mainSrc, /\/\* @INSERT_STATUS_PILL_MODULE \*\//);
  assert.match(mainSrc, /ag_session_status_map_v1/);
  assert.match(mainSrc, /ag_session_status_pill_enabled/);
  assert.match(mainSrc, /ag_session_status_pill_lang/);
  assert.match(mainSrc, /function isConversationViewForStatusPill\(\)/);
  assert.match(mainSrc, /isHostMarketplaceActive\(\) \|\| sessionViewsFullPageActive\(\)/);
  assert.doesNotMatch(
    mainSrc,
    /function isConversationViewForStatusPill\(\)\s*\{[\s\S]{0,260}hostSettingsModalOpen/,
    '打开设置弹窗期间状态胶囊应常驻显示，不得被 hostSettingsModalOpen 隐藏'
  );
  assert.match(mainSrc, /const dangerRe = \/.*删除.*Delete.*Remove/);
  assert.match(mainSrc, /archiveRe\.test\(txt\)/);
  assert.match(tplSrc, /id="chk-session-status-pill"/);
  assert.match(tplSrc, /id="status-pill-lang-segmented"/);
  assert.match(nsSrc, /data-ag-ns-switch="sessionStatusPillEnabled"/);
  assert.match(nsSrc, /data-ag-ns-seg="sessionStatusPillLang"/);
});

test('状态胶囊外层焦点环仅响应键盘 :focus-visible（不残留鼠标点击外框且不调用 blur）', () => {
  const pillSrc = readUtf8('src/renderer/status-pill.js');
  const stylesSrc = readUtf8('src/renderer/styles.css');
  assert.doesNotMatch(pillSrc, /\.ag-status-pill-shell:focus-within\b/, '不得使用 :focus-within 导致鼠标点击后残留外框');
  assert.match(pillSrc, /\.ag-status-pill-shell:has\(:focus-visible\)\s*\{\s*box-shadow:\s*0 0 0 2px var\(--ag-status-pill-focus-ring\);/, '外层容器应改用 :has(:focus-visible) 仅在键盘聚焦时显示焦点环');
  assert.match(pillSrc, /\.ag-status-pill-btn:active\s*\{\s*transform:\s*scale\(0\.965\);/, '须保留鼠标按下时的即时缩放反馈');
  assert.doesNotMatch(pillSrc, /\.blur\(\)/, '不得用 blur() 强行移走焦点');
  assert.doesNotMatch(stylesSrc, /\.cp-row:focus-within\b/, '同类复用容器 .cp-row 也应改为 :has(:focus-visible)');
  assert.match(stylesSrc, /\.cp-row:has\(:focus-visible\)/);
});

test('状态胶囊支持无状态态、清除状态选项、自动监测开关及 main.js 自动状态流转接线', () => {
  const { doc, win } = createDomHarness();
  const cleared = [];
  const autoToggled = [];
  const ctrl = AGStatusPill.createSessionStatusPillController({
    document: doc,
    window: win,
    theme: 'dark',
    langPref: 'zh',
    pluginLang: 'zh-CN',
    onClearStatus: (sid) => cleared.push(sid),
    onAutoToggle: (enabled) => autoToggled.push(enabled)
  });
  doc.body.appendChild(ctrl.host);

  ctrl.sync({
    sessionId: 'sess-auto-1',
    status: 'in_progress',
    autoEnabled: true,
    theme: 'dark',
    langPref: 'zh',
    pluginLang: 'zh-CN'
  });

  assert.equal(ctrl.getState().status, 'in_progress');
  assert.equal(ctrl.getState().autoEnabled, true);

  const caretBtn = ctrl.host.shadowRoot.querySelector('#ag-status-pill-caret-btn');
  caretBtn.click();
  const menuShadow = ctrl.getMenuHost().shadowRoot;
  assert.equal(menuShadow.querySelectorAll('.ag-sp-item').length, 9, '标准状态列表须严格保持 9 项');

  const autoBtn = menuShadow.querySelector('#ag-sp-auto-btn');
  const clearBtn = menuShadow.querySelector('#ag-sp-clear-btn');
  assert.ok(autoBtn, '下拉菜单应包含自动监测状态开关按钮');
  assert.ok(clearBtn, '下拉菜单应包含清除状态按钮');
  assert.equal(clearBtn.disabled, false);

  autoBtn.click();
  assert.deepEqual(autoToggled, [false]);
  assert.equal(ctrl.getState().autoEnabled, false);

  clearBtn.click();
  assert.deepEqual(cleared, ['sess-auto-1']);
  assert.equal(ctrl.getState().status, 'none');

  caretBtn.click();
  assert.equal(ctrl.getMenuHost().shadowRoot.querySelector('#ag-sp-clear-btn').disabled, true);
  ctrl.destroy();

  const bracketRe = /[()（）]/;
  for (const lang of ['zh-CN', 'zh-TW', 'en']) {
    for (const [k, v] of Object.entries(AGStatusPill.UI_COPY[lang])) {
      assert.equal(bracketRe.test(String(v)), false, `statusPill UI_COPY.${lang}.${k} 不得含括号: ${v}`);
    }
  }
  const mainSrc = readUtf8('src/renderer/main.js');
  assert.match(mainSrc, /ag_session_auto_status_v1/);
  assert.match(mainSrc, /function readExplicitSessionStatusForId\(/);
  assert.match(mainSrc, /function evaluateSessionRunningTruth\(/);
  assert.match(mainSrc, /function readHostLiveTrajectoryState\(/);
  assert.match(mainSrc, /function syncAutoSessionStatusForCurrentRoute\(/);
  assert.doesNotMatch(mainSrc, /syncAutoSessionStatusForCurrentRoute\([^)]*liveSig/, '悬浮球或动态背景派生信号不得再传入自动会话状态机造成闪烁');
  assert.doesNotMatch(mainSrc, /getLiveHostSignalForDynamicBg/, '不得残留不存在的函数名 getLiveHostSignalForDynamicBg');
  assert.match(mainSrc, /dynamicBgConfig\?\.dynamicBgKeepInSettings !== false/, '打开设置时应按 dynamicBgKeepInSettings 开关决定是否保持动态背景');
  assert.match(mainSrc, /function detectHostSessionPausedDom\(/);
  assert.match(mainSrc, /onClearStatus:/);
  assert.match(mainSrc, /onAutoToggle:/);
  assert.match(mainSrc, /syncAutoSessionStatusForTest/);
});

function createIssue212RendererSandbox(initialPathname) {
  const rendererSrc = readUtf8('meter-renderer.js');

  function matchSingleSelector(el, selRaw) {
    let s = String(selRaw || '').trim();
    if (!s || !el || el.tagName === '#SHADOW-ROOT') return false;
    if (s.startsWith(':scope > ')) s = s.slice(9).trim();
    if (s === '*') return true;
    let rest = s;
    const tagMatch = rest.match(/^[a-zA-Z][a-zA-Z0-9-]*/);
    if (tagMatch) {
      if (el.tagName.toLowerCase() !== tagMatch[0].toLowerCase()) return false;
      rest = rest.slice(tagMatch[0].length);
    }
    while (rest.length > 0) {
      if (rest.startsWith('#')) {
        const m = rest.match(/^#([a-zA-Z0-9_-]+)/);
        if (!m || el.id !== m[1]) return false;
        rest = rest.slice(m[0].length);
      } else if (rest.startsWith('.')) {
        const m = rest.match(/^\.([a-zA-Z0-9_-]+)/);
        if (!m || !el.classList.contains(m[1])) return false;
        rest = rest.slice(m[0].length);
      } else if (rest.startsWith('[')) {
        const m = rest.match(/^\[([^=\]^$*]+)(?:([*^$]?=)"([^"]*)")?(?:\s+i)?\]/);
        if (!m) return false;
        const attrName = m[1];
        const op = m[2] || '';
        const expected = m[3];
        const caseInsensitive = /\s+i\]$/.test(m[0]);
        if (!el.hasAttribute(attrName)) return false;
        const actual = String(el.getAttribute(attrName) || '');
        if (op) {
          const a = caseInsensitive ? actual.toLowerCase() : actual;
          const b = caseInsensitive ? expected.toLowerCase() : expected;
          if (op === '=' && a !== b) return false;
          if (op === '*=' && !a.includes(b)) return false;
          if (op === '^=' && !a.startsWith(b)) return false;
          if (op === '$=' && !a.endsWith(b)) return false;
        }
        rest = rest.slice(m[0].length);
      } else if (rest.startsWith(':not(')) {
        const closeIdx = rest.indexOf(')');
        if (closeIdx < 0) return false;
        const inner = rest.slice(5, closeIdx).trim();
        if (matchSingleSelector(el, inner)) return false;
        rest = rest.slice(closeIdx + 1);
      } else {
        return false;
      }
    }
    return true;
  }

  function matchComplexSelector(el, rawSelector) {
    const groups = String(rawSelector || '').split(',').map((g) => g.trim()).filter(Boolean);
    return groups.some((group) => {
      const normalized = group.replace(/^:scope\s*>\s*/, '');
      const parts = normalized.split(/\s+/).filter(Boolean);
      if (!parts.length) return false;
      if (!matchSingleSelector(el, parts[parts.length - 1])) return false;
      let cur = el.parentElement;
      for (let i = parts.length - 2; i >= 0; i--) {
        if (parts[i] === '>') {
          const parentSel = parts[i - 1];
          if (!cur || !matchSingleSelector(cur, parentSel)) return false;
          cur = cur.parentElement;
          i -= 1;
          continue;
        }
        let found = false;
        while (cur) {
          if (matchSingleSelector(cur, parts[i])) {
            found = true;
            cur = cur.parentElement;
            break;
          }
          cur = cur.parentElement;
        }
        if (!found) return false;
      }
      return true;
    });
  }

  class SandboxClassList {
    constructor(el) { this._el = el; this._set = new Set(); }
    _syncFrom(s) { this._set = new Set(String(s || '').split(/\s+/).filter(Boolean)); }
    _syncTo() { this._el._className = Array.from(this._set).join(' '); this._el._attrs.set('class', this._el._className); }
    add(...cs) { cs.forEach((c) => c && this._set.add(c)); this._syncTo(); }
    remove(...cs) { cs.forEach((c) => this._set.delete(c)); this._syncTo(); }
    toggle(c, f) {
      const next = f === undefined ? !this._set.has(c) : Boolean(f);
      if (next) this._set.add(c); else this._set.delete(c);
      this._syncTo();
      return next;
    }
    contains(c) { return this._set.has(c); }
  }

  const shadowElements = new Map();
  class SandboxElement {
    constructor(tagName, ownerDoc) {
      this.tagName = String(tagName || 'div').toUpperCase();
      this.nodeType = 1;
      this.ownerDocument = ownerDoc;
      this.children = [];
      this.parentNode = null;
      this.parentElement = null;
      this._attrs = new Map();
      this._className = '';
      this._id = '';
      this._textContent = '';
      this._innerHTML = '';
      this.hidden = false;
      this.disabled = false;
      this.checked = false;
      this.value = '';
      this.shadowRoot = null;
      this.classList = new SandboxClassList(this);
      this.listeners = new Map();
      this._rect = { left: 100, top: 40, width: 520, height: 420, right: 620, bottom: 460 };
      const styleMap = new Map();
      this.style = new Proxy(styleMap, {
        get(t, p) {
          if (p === 'setProperty') return (k, v) => t.set(String(k), String(v));
          if (p === 'getPropertyValue') return (k) => t.get(String(k)) || '';
          if (p === 'removeProperty') return (k) => t.delete(String(k));
          return t.get(String(p)) || '';
        },
        set(t, p, v) { t.set(String(p), v == null ? '' : String(v)); return true; }
      });
    }
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === this.ownerDocument.documentElement || cur === this.ownerDocument.body || cur === this.ownerDocument.head) return true;
        cur = cur.parentNode || cur.host || null;
      }
      return false;
    }
    get id() { return this._id; }
    set id(v) { this._id = String(v || ''); this.setAttribute('id', this._id); }
    get className() { return this._className; }
    set className(v) { this._className = String(v || ''); this.classList._syncFrom(this._className); this._attrs.set('class', this._className); }
    get textContent() {
      if (this.children.length === 0) return this._textContent;
      return this._textContent + this.children.map((c) => c.textContent).join('');
    }
    set textContent(v) { this.children = []; this._textContent = String(v ?? ''); }
    get innerHTML() { return this._innerHTML; }
    set innerHTML(v) { this._innerHTML = String(v ?? ''); this.children = []; this._textContent = ''; }
    get firstChild() { return this.children[0] || null; }
    get firstElementChild() { return this.children[0] || null; }
    get nextElementSibling() {
      const p = this.parentNode;
      if (!p || !Array.isArray(p.children)) return null;
      const idx = p.children.indexOf(this);
      return idx >= 0 && idx + 1 < p.children.length ? p.children[idx + 1] : null;
    }
    get previousElementSibling() {
      const p = this.parentNode;
      if (!p || !Array.isArray(p.children)) return null;
      const idx = p.children.indexOf(this);
      return idx > 0 ? p.children[idx - 1] : null;
    }
    setAttribute(k, v) {
      const key = String(k);
      const val = String(v ?? '');
      this._attrs.set(key, val);
      if (key === 'id') this._id = val;
      if (key === 'class') this.classList._syncFrom(val);
    }
    getAttribute(k) { const key = String(k); return this._attrs.has(key) ? this._attrs.get(key) : null; }
    hasAttribute(k) { return this._attrs.has(String(k)); }
    removeAttribute(k) { this._attrs.delete(String(k)); }
    appendChild(child) {
      if (!child) return child;
      child.remove();
      this.children.push(child);
      child.parentNode = this;
      child.parentElement = this.tagName === '#SHADOW-ROOT' ? null : this;
      return child;
    }
    insertBefore(child, ref) {
      if (!ref) return this.appendChild(child);
      child.remove();
      const idx = this.children.indexOf(ref);
      if (idx < 0) this.children.push(child);
      else this.children.splice(idx, 0, child);
      child.parentNode = this;
      child.parentElement = this.tagName === '#SHADOW-ROOT' ? null : this;
      return child;
    }
    insertAdjacentElement(pos, child) {
      if (pos === 'afterend' && this.parentNode) {
        child.remove();
        const idx = this.parentNode.children.indexOf(this);
        this.parentNode.children.splice(idx + 1, 0, child);
        child.parentNode = this.parentNode;
        child.parentElement = this.parentNode;
        return child;
      }
      return this.appendChild(child);
    }
    replaceChildren(...nodes) {
      for (const c of this.children) { c.parentNode = null; c.parentElement = null; }
      this.children = [];
      for (const n of nodes) this.appendChild(n);
    }
    remove() {
      if (this.parentNode && Array.isArray(this.parentNode.children)) {
        const idx = this.parentNode.children.indexOf(this);
        if (idx >= 0) this.parentNode.children.splice(idx, 1);
      }
      this.parentNode = null;
      this.parentElement = null;
    }
    contains(target) {
      if (!target) return false;
      if (target === this) return true;
      let cur = target.parentNode;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode;
      }
      return false;
    }
    matches(sel) { return matchComplexSelector(this, sel); }
    closest(sel) {
      let cur = this;
      while (cur) {
        if (cur.matches && cur.matches(sel)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
    querySelectorAll(sel) {
      const out = [];
      const walk = (n) => {
        for (const ch of n.children || []) {
          if (ch.matches && ch.matches(sel)) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    attachShadow() {
      const sr = new SandboxElement('#shadow-root', this.ownerDocument);
      sr.host = this;
      sr.getElementById = (id) => {
        const found = sr.querySelector(`#${id}`);
        if (found) return found;
        if (!shadowElements.has(id)) {
          const fake = new SandboxElement('div', this.ownerDocument);
          fake.id = id;
          shadowElements.set(id, fake);
        }
        return shadowElements.get(id);
      };
      this.shadowRoot = sr;
      return sr;
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) { this.listeners.get(type)?.delete(fn); }
    dispatchEvent(ev) {
      const evt = { type: ev.type, target: ev.target || this, preventDefault() {}, stopPropagation() {}, composedPath: () => [this] };
      for (const fn of Array.from(this.listeners.get(ev.type) || [])) fn(evt);
      return true;
    }
    click() { this.dispatchEvent({ type: 'click', target: this }); }
    focus() {}
    getBoundingClientRect() { return { ...this._rect }; }
  }

  const doc = {
    hidden: false,
    documentElement: null,
    head: null,
    body: null,
    activeElement: null,
    listeners: new Map(),
    createElement(tag) { return new SandboxElement(tag, doc); },
    getElementById(id) {
      return doc.documentElement.querySelector(`#${id}`);
    },
    querySelectorAll(sel) { return doc.documentElement.querySelectorAll(sel); },
    querySelector(sel) { return doc.documentElement.querySelector(sel); },
    addEventListener(type, fn) {
      if (!doc.listeners.has(type)) doc.listeners.set(type, new Set());
      doc.listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { doc.listeners.get(type)?.delete(fn); },
    dispatchEvent(ev) {
      for (const fn of Array.from(doc.listeners.get(ev.type) || [])) fn(ev);
      return true;
    }
  };
  doc.documentElement = new SandboxElement('html', doc);
  doc.head = new SandboxElement('head', doc);
  doc.body = new SandboxElement('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  const storageMap = new Map([
    ['ag_session_status_pill_enabled', 'true'],
    ['ag_session_auto_status_v1', 'true']
  ]);
  const localStorage = {
    getItem: (k) => (storageMap.has(String(k)) ? storageMap.get(String(k)) : null),
    setItem: (k, v) => { storageMap.set(String(k), String(v)); },
    removeItem: (k) => { storageMap.delete(String(k)); }
  };

  let tickFn = null;
  let fakeNowMs = 1_750_000_000_000;
  const FakeDate = class extends Date {
    constructor(...args) {
      if (args.length === 0) super(fakeNowMs);
      else super(...args);
    }
    static now() { return fakeNowMs; }
  };

  const loc = {
    protocol: 'https:',
    hostname: '127.0.0.1',
    pathname: initialPathname || '/',
    search: '',
    hash: '',
    origin: 'https://127.0.0.1',
    href: `https://127.0.0.1${initialPathname || '/'}`
  };
  const winListeners = new Map();
  const sandbox = {
    window: null,
    globalThis: null,
    self: null,
    document: doc,
    localStorage,
    location: loc,
    history: { pushState() {}, replaceState() {} },
    navigator: { userAgent: 'Mozilla/5.0', language: 'zh-CN', clipboard: { writeText: async () => {} } },
    Date: FakeDate,
    console: { log() {}, warn() {}, error() {}, info() {}, debug() {} },
    getComputedStyle: () => ({ display: 'flex', visibility: 'visible', opacity: '1', flexDirection: 'column', color: 'rgb(255,255,255)', backgroundColor: 'rgb(24,24,27)', fontFamily: 'sans-serif', position: 'relative' }),
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    setInterval(fn, ms) {
      if (ms === 500 && !tickFn) tickFn = fn;
      return 1;
    },
    clearInterval() {},
    setTimeout() { return 1; },
    clearTimeout() {},
    requestAnimationFrame() { return 1; },
    cancelAnimationFrame() {},
    MutationObserver: class { observe() {} disconnect() {} },
    ResizeObserver: class { observe() {} disconnect() {} },
    IntersectionObserver: class { observe() {} disconnect() {} },
    CustomEvent: class { constructor(type, init = {}) { this.type = type; this.detail = init.detail; } },
    Event: class { constructor(type) { this.type = type; } },
    KeyboardEvent: class { constructor(type, init = {}) { this.type = type; this.key = init.key || ''; } },
    AbortController: globalThis.AbortController,
    URL: globalThis.URL,
    URLSearchParams: globalThis.URLSearchParams,
    Intl: globalThis.Intl,
    Map, Set, WeakMap, WeakSet, Promise, Array, Object, Number, String, Boolean, RegExp, Math, JSON, Error, TypeError,
    innerWidth: 1440,
    innerHeight: 900,
    screenX: 0,
    screenY: 0,
    __AGContextMeterCore: core,
    contextMeterCore: core,
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { winListeners.get(type)?.delete(fn); },
    dispatchEvent(ev) {
      for (const fn of Array.from(winListeners.get(ev.type) || [])) fn(ev);
      return true;
    }
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;

  const appShell = doc.createElement('div');
  const titlebar = doc.createElement('header');
  titlebar.setAttribute('data-testid', 'conversation-header');
  titlebar._rect = { left: 220, top: 0, width: 1200, height: 40, right: 1420, bottom: 40 };
  const breadcrumb = doc.createElement('span');
  breadcrumb.setAttribute('data-testid', 'breadcrumb-segment');
  breadcrumb.textContent = 'Session A';
  titlebar.appendChild(breadcrumb);
  appShell.appendChild(titlebar);
  doc.body.appendChild(appShell);

  function buildConversationPane({ sid, focused = true, running = false, paused = false, resumePaused = false, omitCascadeAttr = false, left = 240 }) {
    const view = doc.createElement('div');
    view.setAttribute('data-testid', 'conversation-view');
    if (!omitCascadeAttr && sid) view.setAttribute('data-cascade-id', sid);
    if (focused) view.setAttribute('data-focused', 'true');
    view._rect = { left, top: 48, width: 540, height: 760, right: left + 540, bottom: 808 };

    const msg = doc.createElement('div');
    msg.setAttribute('data-testid', 'user-message');
    msg.textContent = `Message in ${sid}`;
    view.appendChild(msg);

    if (running) {
      const stopBtn = doc.createElement('button');
      stopBtn.setAttribute('data-testid', 'input-cancel-button');
      stopBtn.textContent = 'Stop';
      stopBtn._rect = { left: left + 460, top: 760, width: 32, height: 32, right: left + 492, bottom: 792 };
      view.appendChild(stopBtn);
    }
    if (paused) {
      const approveBtn = doc.createElement('button');
      approveBtn.setAttribute('data-testid', 'permission-allow-once');
      approveBtn.textContent = 'Approve';
      approveBtn._rect = { left: left + 20, top: 300, width: 88, height: 30, right: left + 108, bottom: 330 };
      view.appendChild(approveBtn);
    }
    if (resumePaused) {
      const resumeBtn = doc.createElement('button');
      resumeBtn.setAttribute('data-testid', 'resume-generation');
      resumeBtn.textContent = 'Continue generation';
      resumeBtn._rect = { left: left + 20, top: 340, width: 132, height: 30, right: left + 152, bottom: 370 };
      view.appendChild(resumeBtn);
    }

    const composer = doc.createElement('form');
    composer.className = 'surface-composer';
    composer._rect = { left: left + 12, top: 720, width: 516, height: 76, right: left + 528, bottom: 796 };
    const ta = doc.createElement('textarea');
    ta._rect = { left: left + 16, top: 730, width: 460, height: 48, right: left + 476, bottom: 778 };
    composer.appendChild(ta);
    const sendBtn = doc.createElement('button');
    sendBtn.setAttribute('type', 'submit');
    composer.appendChild(sendBtn);
    view.appendChild(composer);
    return view;
  }

  return {
    doc,
    appShell,
    titlebar,
    breadcrumb,
    loc,
    localStorage,
    buildConversationPane,
    boot() {
      vm.runInNewContext(rendererSrc, sandbox, { filename: 'meter-renderer.js' });
      return sandbox.window.__AGContextMeter;
    },
    tick() { if (tickFn) tickFn(); },
    advanceTime(ms) { fakeNowMs += ms; },
    getStoredStatus(sid) {
      try {
        const raw = JSON.parse(localStorage.getItem('ag_session_status_map_v1') || '{}');
        return raw?.[sid]?.status || null;
      } catch {
        return null;
      }
    },
    getStoredEntry(sid) {
      try {
        const raw = JSON.parse(localStorage.getItem('ag_session_status_map_v1') || '{}');
        return raw?.[sid] || null;
      } catch {
        return null;
      }
    }
  };
}

test('Issue #212 回归：跨会话切换、回首页、分屏审批、后台结束与快照恢复均不发生状态串改', () => {
  const SID_A = '11111111-1111-4111-8111-111111111111';
  const SID_B = '22222222-2222-4222-8222-222222222222';
  const h = createIssue212RendererSandbox(`/c/${SID_A}`);
  h.localStorage.setItem('ag_session_status_pill_enabled', 'true');
  h.localStorage.setItem('ag_auto_session_status_enabled', 'true');
  let paneA = h.buildConversationPane({ sid: SID_A, focused: true, running: true });
  h.appShell.appendChild(paneA);

  const api = h.boot();
  try {
    h.tick();
    assert.equal(h.getStoredStatus(SID_A), 'in_progress', '前台运行中的会话 A 应自动标为 in_progress');
    assert.equal(api.getSessionStatusPillStateForTest().state?.sessionId, SID_A);

    paneA.remove();
    let paneB = h.buildConversationPane({ sid: SID_B, focused: true, running: false });
    h.appShell.appendChild(paneB);
    h.breadcrumb.textContent = 'Session B';
    api.syncSessionStatusPillForTest();

    assert.equal(h.getStoredStatus(SID_A), 'in_progress', 'DOM 先切到空闲会话 B 时，旧运行中会话 A 不得被误改为 in_review');
    assert.equal(h.getStoredStatus(SID_B), null, '路由过渡期不得对新会话 B 执行错误自动写回');
    assert.equal(api.getSessionStatusPillStateForTest().state?.sessionId, SID_B, '快速路径退出后状态胶囊须立即重绑至新会话 B');

    paneB.remove();
    const homeEl = h.doc.createElement('div');
    homeEl.className = 'agy-home';
    homeEl._rect = { left: 220, top: 40, width: 1000, height: 800, right: 1220, bottom: 840 };
    h.appShell.appendChild(homeEl);
    h.loc.pathname = '/';
    api.syncSessionStatusPillForTest();
    assert.equal(api.getSessionStatusPillStateForTest().mounted, false, '切回首页时状态胶囊须立即卸载');
    assert.equal(h.getStoredStatus(SID_A), 'in_progress', '切回首页时运行中会话 A 不得被空 DOM 提前改为 in_review');
    h.tick();
    assert.equal(h.getStoredStatus(SID_A), 'in_progress', '首页执行 tick() 后会话 A 仍须保持 in_progress');

    homeEl.remove();
    paneA = h.buildConversationPane({ sid: SID_A, focused: true, running: true, paused: true });
    h.appShell.appendChild(paneA);
    h.loc.pathname = `/c/${SID_B}`;
    h.tick();
    assert.equal(h.getStoredStatus(SID_B), null, '旧会话 A 的停止/审批 DOM 未卸载前，新会话 B 不得被误标为 in_progress 或 paused');

    paneA.remove();
    const unlabeledStalePane = h.buildConversationPane({ sid: '', focused: true, running: true, omitCascadeAttr: true });
    h.appShell.appendChild(unlabeledStalePane);
    api.syncSessionStatusPillForTest();
    assert.equal(h.getStoredStatus(SID_B), null, '无 data-cascade-id 的残留 DOM 在路由切换过渡窗口内不得误写新会话 B');

    unlabeledStalePane.remove();
    paneB = h.buildConversationPane({ sid: SID_B, focused: true, running: true });
    h.appShell.appendChild(paneB);
    h.advanceTime(500);
    h.tick();
    assert.equal(h.getStoredStatus(SID_B), 'in_progress', 'DOM 确实切换到会话 B 后应正常识别其运行态');

    // 5. 自动终态迁移：权限审批按钮触发 in_review (awaiting_user_action) 而非误标 paused；审批控件消失后自动转入 completed；后台结束的 A 转为 in_review (bg_completed_unread) 且不影响前台 B
    paneB.remove();
    paneB = h.buildConversationPane({ sid: SID_B, focused: true, running: false, paused: true });
    h.appShell.appendChild(paneB);
    api.syncSessionStatusPillForTest();
    assert.equal(h.getStoredStatus(SID_B), 'in_review', '存在权限审批按钮时应标为待确认 in_review 而非 paused');
    assert.equal(h.getStoredEntry(SID_B)?.reason, 'awaiting_user_action');
    assert.equal(api.getSessionStatusPillStateForTest().state?.sessionId, SID_B);
    assert.equal(api.getSessionStatusPillStateForTest().state?.status, 'in_review');

    // 审批控件消失且进入空闲 -> 自动流转为 completed
    paneB.remove();
    paneB = h.buildConversationPane({ sid: SID_B, focused: true, running: false, paused: false });
    h.appShell.appendChild(paneB);
    api.syncSessionStatusPillForTest();
    assert.equal(h.getStoredStatus(SID_B), 'completed', '审批控件消失后前景会话 B 应自动流转为 completed');
    assert.equal(h.getStoredEntry(SID_B)?.reason, 'completed');

    // 手动为 B 选择待确认 -> 后台结束的 A 自动流转为 in_review (bg_completed_unread)，且不得影响 B 的手动状态与胶囊绑定
    api.setSessionStatusForTest('in_review', SID_B, { source: 'manual' });
    assert.equal(h.getStoredStatus(SID_B), 'in_review');

    const bgRes = api.syncAutoSessionStatusForTest(SID_A, {
      route: SID_A,
      phase: 'idle',
      isGenerating: false,
      isBackground: true,
      foregroundRoute: SID_B
    });
    assert.equal(bgRes.stored, 'in_review', '后台结束的会话 A 应自动流转为待确认(后台未读)等待用户回访验收');
    assert.equal(h.getStoredEntry(SID_A)?.reason, 'bg_completed_unread');
    assert.equal(api.getSessionStatusPillStateForTest().state?.sessionId, SID_B, '后台会话更新不得劫持前台状态胶囊绑定的会话 ID');
    assert.equal(api.getSessionStatusPillStateForTest().state?.status, 'in_review', '后台会话更新不得篡改前台已手动选定的状态');

    // 6. 单会话唯一状态与自动状态全量巡检：大小写不同 UUID 写入自动合并唯一；非运行态自动终态保留不丢失，自动 in_progress 迁移至后台待确认
    const SID_A_UPPER = SID_A.toUpperCase();
    api.setSessionStatusForTest('in_progress', SID_A, { source: 'auto' });
    api.setSessionStatusForTest('completed', SID_A_UPPER, { source: 'manual' });
    const mapAfterSwitch = api.getSessionStatusPillStateForTest().storedMap;
    const keysForA = Object.keys(mapAfterSwitch).filter((k) => k.toLowerCase() === SID_A.toLowerCase());
    assert.equal(keysForA.length, 1, '同一会话切换状态后必须取消先前状态，存储中仅保留 1 个键');
    assert.equal(mapAfterSwitch[keysForA[0]].status, 'completed');
    assert.equal(mapAfterSwitch[keysForA[0]].source, 'manual');

    // 模拟巡检：后台自动终态 in_review(bg_completed_unread) 应保留不删；已离场的自动 in_progress 应优雅迁移为后台未读 in_review 而非直接消失
    const SID_C = '33333333-3333-4333-8333-333333333333';
    const SID_D = '44444444-4444-4444-8444-444444444444';
    api.setSessionStatusForTest('in_review', SID_C, { source: 'auto', reason: 'bg_completed_unread' });
    api.setSessionStatusForTest('in_progress', SID_D, { source: 'auto', reason: 'running' });
    const recRes = api.reconcileAutoSessionStatusesForTest({ force: true });
    assert.equal(recRes.changed, true);
    assert.equal(h.getStoredStatus(SID_C), 'in_review', '已落地的自动终态 in_review 巡检时应持久保留');
    assert.equal(h.getStoredStatus(SID_D), 'in_review', '后台结束的自动 in_progress 应迁移为待确认(后台未读)而非清空消失');
    assert.equal(h.getStoredEntry(SID_D)?.reason, 'bg_completed_unread');
    assert.equal(h.getStoredStatus(SID_A), 'completed', '用户手动选定的 completed 状态须保留');
    assert.equal(h.getStoredStatus(SID_B), 'in_review', '用户手动选定的 in_review 状态须保留');

    paneB.remove();
    const splitLeftA = h.buildConversationPane({ sid: SID_A, focused: false, running: false, paused: true, left: 240 });
    const splitRightB = h.buildConversationPane({ sid: SID_B, focused: true, running: false, paused: false, left: 820 });
    h.appShell.appendChild(splitLeftA);
    h.appShell.appendChild(splitRightB);
    h.loc.pathname = `/c/${SID_A}+${SID_B}`;
    h.loc.search = `?focused=${SID_B}`;
    h.advanceTime(500);
    h.tick();
    api.setComposerStateForTest({
      allTurns: [1],
      sessionCalls: [{ callId: 'c1', inputTokens: 100, outputTokens: 50 }],
      lastSpeedEval: { phase: 'streaming', tps: 188, streamingTps: 188 }
    });
    splitRightB.removeAttribute('data-focused');
    splitLeftA.setAttribute('data-focused', 'true');
    h.loc.search = `?focused=${SID_A}`;
    h.advanceTime(500);
    h.tick();
    api.setSessionStatusForTest('completed', SID_B, { source: 'manual' });
    splitLeftA.removeAttribute('data-focused');
    splitRightB.setAttribute('data-focused', 'true');
    h.loc.search = `?focused=${SID_B}`;
    h.advanceTime(500);
    h.tick();
    assert.equal(h.getStoredStatus(SID_B), 'completed', '同屏切回恢复缓存快照时，过期的 streaming 阶段不得把手动已完成会话 B 改回 in_progress');
  } finally {
    api.dispose();
  }
});

test('防乒乓闪变与升级兼容回归：已完成短回复带假阳性速度信号不跳变、升级保留历史手动状态、关闭自动监测不误删', () => {
  const SID_OK = 'e9410511-1111-4111-8111-111111111111';
  const SID_BG = 'e9410522-2222-4222-8222-222222222222';
  const SID_LEGACY_REVIEW = 'e9410533-3333-4333-8333-333333333333';
  const SID_LEGACY_INPROG = 'e9410544-4444-4444-8444-444444444444';
  const h = createIssue212RendererSandbox(`/c/${SID_OK}`);
  h.localStorage.setItem('ag_session_status_pill_enabled', 'true');
  h.localStorage.setItem('ag_auto_session_status_enabled', 'true');
  const paneOk = h.buildConversationPane({ sid: SID_OK, focused: true, running: false });
  h.appShell.appendChild(paneOk);

  let mockStoreState = {
    trajectorySummaries: {
      summaries: {
        [SID_OK]: { summary: 'Replying With Ok', status: 1 },
        [SID_BG]: { summary: 'Background Task', status: 1 },
        [SID_LEGACY_REVIEW]: { summary: 'Legacy Manual Review', status: 1 },
        [SID_LEGACY_INPROG]: { summary: 'Legacy Stale InProgress', status: 1 }
      },
      indexes: { active: {} }
    }
  };
  const mockStore = { getState: () => mockStoreState };
  let deepFiber = { memoizedProps: { value: { store: mockStore } }, return: null };
  for (let i = 0; i < 140; i++) {
    deepFiber = { memoizedProps: {}, return: deepFiber };
  }
  paneOk.__reactFiber$mock = deepFiber;

  h.localStorage.setItem('ag_session_status_map_v1', JSON.stringify({
    [SID_LEGACY_REVIEW]: { status: 'in_review', updatedAt: 1000 },
    [SID_LEGACY_INPROG]: { status: 'in_progress', updatedAt: 1000 }
  }));

  const api = h.boot();
  try {
    api.reconcileAutoSessionStatusesForTest({ force: true });
    assert.equal(h.getStoredStatus(SID_LEGACY_REVIEW), 'in_review', '老版本无 source 的待确认状态升级后应保留');
    assert.equal(h.getStoredStatus(SID_LEGACY_INPROG), null, '老版本无 source 的非运行态进行中残留应自动清理');

    api.setComposerStateForTest({
      allTurns: [1],
      sessionCalls: [{ callId: 'ok-1', inputTokens: 80, outputTokens: 2, status: 'streaming' }],
      lastSpeedEval: { phase: 'streaming', tps: 45, streamingTps: 45 }
    });
    const observed = [];
    for (let i = 0; i < 12; i++) {
      h.advanceTime(500);
      h.tick();
      observed.push({
        stored: h.getStoredStatus(SID_OK),
        pill: api.getSessionStatusPillStateForTest().state?.status || null
      });
    }
    assert.equal(observed.every((o) => o.stored === null && o.pill === 'none'), true, `已完成会话不得因假阳性速度信号闪烁进行中: ${JSON.stringify(observed)}`);

    mockStoreState = {
      trajectorySummaries: {
        summaries: {
          [SID_OK]: { summary: 'Replying With Ok', status: 2 },
          [SID_BG]: { summary: 'Background Task', status: 2 }
        },
        indexes: { active: { [SID_OK]: true, [SID_BG]: true } }
      }
    };
    for (let i = 0; i < 6; i++) {
      h.advanceTime(500);
      h.tick();
      assert.equal(h.getStoredStatus(SID_OK), 'in_progress');
      assert.equal(api.getSessionStatusPillStateForTest().state?.status, 'in_progress');
    }
    assert.equal(h.getStoredStatus(SID_BG), 'in_progress', '后台运行中会话应自动同步为进行中');

    // 3. 两个会话任务全部结束（status=1, active={}）-> 前景自动落为 completed，后台自动落为 in_review(bg_completed_unread)，均持久保留不消失
    mockStoreState = {
      trajectorySummaries: {
        summaries: {
          [SID_OK]: { summary: 'Replying With Ok', status: 1 },
          [SID_BG]: { summary: 'Background Task', status: 1 }
        },
        indexes: { active: {} }
      }
    };
    for (let i = 0; i < 6; i++) {
      h.advanceTime(500);
      h.tick();
    }
    assert.equal(h.getStoredStatus(SID_OK), 'completed', '前景任务正常结束后应自动转为已完成 completed 并保留');
    assert.equal(h.getStoredEntry(SID_OK)?.reason, 'completed');
    assert.equal(h.getStoredStatus(SID_BG), 'in_review', '后台任务正常结束后应自动转为待确认 in_review(后台未读) 等待查看');
    assert.equal(h.getStoredEntry(SID_BG)?.reason, 'bg_completed_unread');
    assert.equal(api.getSessionStatusPillStateForTest().state?.status, 'completed');

    api.setSessionStatusForTest('in_review', SID_OK, { source: 'manual' });
    for (let i = 0; i < 6; i++) {
      h.advanceTime(500);
      h.tick();
      assert.equal(h.getStoredStatus(SID_OK), 'in_review');
    }
    api.setSessionStatusForTest('completed', SID_OK.toUpperCase(), { source: 'manual' });
    assert.equal(h.getStoredStatus(SID_OK), 'completed');
    const keysForOk = Object.keys(api.getSessionStatusPillStateForTest().storedMap).filter((k) => k.toLowerCase() === SID_OK);
    assert.equal(keysForOk.length, 1, '手动切换状态后单会话仅保留唯一状态键');

    api.setSessionStatusForTest('in_progress', SID_BG, { source: 'auto' });
    api.setAutoSessionStatusEnabledForTest(false);
    const disabledRec = api.reconcileAutoSessionStatusesForTest({ force: true });
    assert.equal(disabledRec.changed, false, '关闭自动监测时巡检不应擅自修改状态表');
    assert.equal(h.getStoredStatus(SID_BG), 'in_progress');
  } finally {
    api.dispose();
  }
});

test('PR2 自动状态机完整门卫矩阵：waitingSteps/审批(in_review) vs 续跑(paused) vs 取消(canceled) vs 报错(blocked)、后台回访消解与手动保护(G3/G4/G5)', () => {
  const collector = require('../lib/meter-collector.js');
  const sanitized = collector.sanitizeSessionStatusMap({
    'aaaa1111-1111-4111-8111-111111111111': { status: 'in_review', updatedAt: 1000, source: 'auto', reason: 'bg_completed_unread' },
    'bbbb2222-2222-4222-8222-222222222222': { status: 'in_review', updatedAt: 1000, source: 'manual', reason: 'bg_completed_unread' },
    'cccc3333-3333-4333-8333-333333333333': { status: 'completed', updatedAt: 1000, source: 'auto', reason: 'bogus_reason' }
  });
  assert.equal(sanitized['aaaa1111-1111-4111-8111-111111111111'].reason, 'bg_completed_unread', '合法 auto reason 须持久化透传');
  assert.equal(sanitized['bbbb2222-2222-4222-8222-222222222222'].reason, undefined, 'manual 状态不得保留 auto reason');
  assert.equal(sanitized['cccc3333-3333-4333-8333-333333333333'].reason, undefined, '非法 reason 须被白名单过滤');

  const SID_FG = 'f1111111-1111-4111-8111-111111111111';
  const SID_BG = 'f2222222-2222-4222-8222-222222222222';
  const SID_SHIP = 'f3333333-3333-4333-8333-333333333333';
  const h = createIssue212RendererSandbox(`/c/${SID_FG}`);
  h.localStorage.setItem('ag_session_status_pill_enabled', 'true');
  h.localStorage.setItem('ag_session_auto_status_v1', 'true');
  let paneFg = h.buildConversationPane({ sid: SID_FG, focused: true, running: false });
  h.appShell.appendChild(paneFg);

  let mockStoreState = {
    trajectorySummaries: {
      summaries: {
        [SID_FG]: { summary: 'FG Task', status: 1, waitingSteps: [] },
        [SID_BG]: { summary: 'BG Task', status: 1, waitingSteps: [] },
        [SID_SHIP]: { summary: 'Shipped Task', status: 1, waitingSteps: [] }
      },
      indexes: { active: {} }
    }
  };
  const mockStore = { getState: () => mockStoreState };
  paneFg.__reactFiber$mock = { memoizedProps: { value: { store: mockStore } }, return: null };

  const api = h.boot();
  try {
    h.tick();
    // 1. G7: Redux status=2 (RUNNING) 同时存在 waitingSteps -> 优先标为 in_review(awaiting_user_action) 而非 in_progress
    mockStoreState = {
      trajectorySummaries: {
        summaries: {
          [SID_FG]: { summary: 'FG Task', status: 2, waitingSteps: [{ stepIndex: 4, step: { status: 9 } }] },
          [SID_BG]: { summary: 'BG Task', status: 2, waitingSteps: [] },
          [SID_SHIP]: { summary: 'Shipped Task', status: 1, waitingSteps: [] }
        },
        indexes: { active: { [SID_FG]: true, [SID_BG]: true } }
      }
    };
    h.advanceTime(1200);
    h.tick();
    assert.equal(h.getStoredStatus(SID_FG), 'in_review', 'waitingSteps 非空时即使 status=2 也应优先标为待确认');
    assert.equal(h.getStoredEntry(SID_FG)?.reason, 'awaiting_user_action');
    assert.equal(h.getStoredStatus(SID_BG), 'in_progress', '后台运行会话应自动标为进行中');

    // 用户批准后 waitingSteps 清空 -> 无缝切回 in_progress
    mockStoreState = {
      trajectorySummaries: {
        summaries: {
          [SID_FG]: { summary: 'FG Task', status: 2, waitingSteps: [] },
          [SID_BG]: { summary: 'BG Task', status: 1, waitingSteps: [] },
          [SID_SHIP]: { summary: 'Shipped Task', status: 1, waitingSteps: [] }
        },
        indexes: { active: { [SID_FG]: true } }
      }
    };
    h.advanceTime(1200);
    h.tick();
    assert.equal(h.getStoredStatus(SID_FG), 'in_progress', '审批通过后应无缝切回进行中');
    assert.equal(h.getStoredStatus(SID_BG), 'in_review', '后台会话完成后应标为待确认(后台未读)');
    assert.equal(h.getStoredEntry(SID_BG)?.reason, 'bg_completed_unread');

    // 2. G6 + G8: Redux status=3 (CANCELING) -> status=1 (IDLE) 精准落入 canceled，不误标 completed
    mockStoreState = {
      trajectorySummaries: {
        summaries: {
          [SID_FG]: { summary: 'FG Task', status: 3, waitingSteps: [] },
          [SID_BG]: { summary: 'BG Task', status: 1, waitingSteps: [] },
          [SID_SHIP]: { summary: 'Shipped Task', status: 1, waitingSteps: [] }
        },
        indexes: { active: {} }
      }
    };
    h.advanceTime(1200);
    h.tick();
    assert.equal(h.getStoredStatus(SID_FG), 'in_progress', '正在取消中暂维持 in_progress 避免中途闪跳');
    mockStoreState = {
      trajectorySummaries: {
        summaries: {
          [SID_FG]: { summary: 'FG Task', status: 1, waitingSteps: [] },
          [SID_BG]: { summary: 'BG Task', status: 1, waitingSteps: [] },
          [SID_SHIP]: { summary: 'Shipped Task', status: 1, waitingSteps: [] }
        },
        indexes: { active: {} }
      }
    };
    h.advanceTime(1200);
    h.tick();
    assert.equal(h.getStoredStatus(SID_FG), 'canceled', '经历 CANCELING(3) 后落入 IDLE 应精准标为已取消 canceled');
    assert.equal(h.getStoredEntry(SID_FG)?.reason, 'user_canceled');

    // 3. paused(Continue generation) 与 in_review(Approve) 语义分离验证
    paneFg.remove();
    paneFg = h.buildConversationPane({ sid: SID_FG, focused: true, running: false, resumePaused: true });
    paneFg.__reactFiber$mock = { memoizedProps: { value: { store: mockStore } }, return: null };
    h.appShell.appendChild(paneFg);
    // 重新跑一轮并在 Continue generation 处停下
    mockStoreState = {
      trajectorySummaries: {
        summaries: {
          [SID_FG]: { summary: 'FG Task', status: 2, waitingSteps: [] },
          [SID_BG]: { summary: 'BG Task', status: 1, waitingSteps: [] },
          [SID_SHIP]: { summary: 'Shipped Task', status: 1, waitingSteps: [] }
        },
        indexes: { active: { [SID_FG]: true } }
      }
    };
    h.advanceTime(1200);
    h.tick();
    assert.equal(h.getStoredStatus(SID_FG), 'in_progress');
    mockStoreState = {
      trajectorySummaries: {
        summaries: {
          [SID_FG]: { summary: 'FG Task', status: 1, waitingSteps: [] },
          [SID_BG]: { summary: 'BG Task', status: 1, waitingSteps: [] },
          [SID_SHIP]: { summary: 'Shipped Task', status: 1, waitingSteps: [] }
        },
        indexes: { active: {} }
      }
    };
    h.advanceTime(1200);
    h.tick();
    assert.equal(h.getStoredStatus(SID_FG), 'paused', '纯 Continue generation 续跑控件应精准标为已暂停 paused 而非 in_review');
    assert.equal(h.getStoredEntry(SID_FG)?.reason, 'paused_resume');

    // 4. G9: 正常结束后短窗内收到权威报错 -> 自动纠偏为 blocked(error_blocked)
    paneFg.remove();
    paneFg = h.buildConversationPane({ sid: SID_FG, focused: true, running: false });
    paneFg.__reactFiber$mock = { memoizedProps: { value: { store: mockStore } }, return: null };
    h.appShell.appendChild(paneFg);
    api.syncAutoSessionStatusForTest(SID_FG, { route: SID_FG, phase: 'streaming', isGenerating: true });
    assert.equal(h.getStoredStatus(SID_FG), 'in_progress');
    api.syncAutoSessionStatusForTest(SID_FG, { route: SID_FG, phase: 'idle', isGenerating: false });
    assert.equal(h.getStoredStatus(SID_FG), 'completed');
    h.advanceTime(600);
    api.syncAutoSessionStatusForTest(SID_FG, { route: SID_FG, phase: 'failed', isGenerating: false, failed: true });
    assert.equal(h.getStoredStatus(SID_FG), 'blocked', '3s 短纠偏窗内后到报错应将 completed 修正为 blocked');
    assert.equal(h.getStoredEntry(SID_FG)?.reason, 'error_blocked');

    // 5. G10: 后台未读 in_review(bg_completed_unread) 切回前台防路过(<1.5s 保持) -> 满 1.5s 自动消解为 completed
    paneFg.remove();
    const paneBg = h.buildConversationPane({ sid: SID_BG, focused: true, running: false });
    paneBg.__reactFiber$mock = { memoizedProps: { value: { store: mockStore } }, return: null };
    h.appShell.appendChild(paneBg);
    h.loc.pathname = `/c/${SID_BG}`;
    h.advanceTime(500);
    h.tick();
    assert.equal(h.getStoredStatus(SID_BG), 'in_review', '刚切回不足 1.5s 防路过，暂维持待确认');
    h.advanceTime(1600);
    h.tick();
    assert.equal(h.getStoredStatus(SID_BG), 'completed', '前台停留满 1.5s 后后台未读待确认应自动消解为已完成');
    assert.equal(h.getStoredEntry(SID_BG)?.reason, 'completed');

    // 6. G3 / G4 / G5 手动标注与自动监测门卫矩阵
    // 6a. 空闲手动标 todo -> 多次巡检不变；新一轮真正启动运行 -> 解锁自动接管为 in_progress
    api.setSessionStatusForTest('todo', SID_BG, { source: 'manual' });
    h.advanceTime(1200);
    h.tick();
    assert.equal(h.getStoredStatus(SID_BG), 'todo', '空闲手动标注 todo 巡检不得覆盖');

    // 6b. 手动标 shipped (G3 强锁) -> 即使开启新一轮 RUNNING 也绝不自动覆盖
    api.setSessionStatusForTest('shipped', SID_SHIP, { source: 'manual' });
    mockStoreState = {
      trajectorySummaries: {
        summaries: {
          [SID_FG]: { summary: 'FG Task', status: 1, waitingSteps: [] },
          [SID_BG]: { summary: 'BG Task', status: 2, waitingSteps: [] },
          [SID_SHIP]: { summary: 'Shipped Task', status: 2, waitingSteps: [] }
        },
        indexes: { active: { [SID_BG]: true, [SID_SHIP]: true } }
      }
    };
    h.advanceTime(1200);
    h.tick();
    assert.equal(h.getStoredStatus(SID_BG), 'in_progress', '非 shipped 手动状态(todo)在新一轮真实启动时应自动转回进行中');
    assert.equal(h.getStoredStatus(SID_SHIP), 'shipped', '手动已交付 shipped 享受 G3 强保护，新运行不得自动降级');

    // 6c. 运行中手动改态 / 手动清除 (G4 同轮锁定) -> 本轮运行与本轮结束均不抢回，直到下一轮全新运行才解锁
    api.setSessionStatusForTest('paused', SID_BG, { source: 'manual' });
    h.advanceTime(1200);
    h.tick();
    assert.equal(h.getStoredStatus(SID_BG), 'paused', '同一轮运行中手动改态为 paused 后不得立刻弹回 in_progress');
    // 本轮结束 -> 仍尊重用户本轮手动状态 paused
    mockStoreState = {
      trajectorySummaries: {
        summaries: {
          [SID_FG]: { summary: 'FG Task', status: 1, waitingSteps: [] },
          [SID_BG]: { summary: 'BG Task', status: 1, waitingSteps: [] },
          [SID_SHIP]: { summary: 'Shipped Task', status: 1, waitingSteps: [] }
        },
        indexes: { active: {} }
      }
    };
    h.advanceTime(1200);
    h.tick();
    assert.equal(h.getStoredStatus(SID_BG), 'paused', '同一轮运行结束时也不得覆写用户在该轮内手动选定的 paused');

    // 用户空闲手动点「清除状态」-> 保持无状态；下一轮重新运行 -> 正常恢复自动追踪
    api.clearSessionStatusForTest(SID_BG);
    assert.equal(h.getStoredStatus(SID_BG), null);
    h.advanceTime(1200);
    h.tick();
    assert.equal(h.getStoredStatus(SID_BG), null, '空闲手动清除后不得自动反弹');
    mockStoreState = {
      trajectorySummaries: {
        summaries: {
          [SID_FG]: { summary: 'FG Task', status: 1, waitingSteps: [] },
          [SID_BG]: { summary: 'BG Task', status: 2, waitingSteps: [] },
          [SID_SHIP]: { summary: 'Shipped Task', status: 1, waitingSteps: [] }
        },
        indexes: { active: { [SID_BG]: true } }
      }
    };
    h.advanceTime(1200);
    h.tick();
    assert.equal(h.getStoredStatus(SID_BG), 'in_progress', '下一轮全新运行启动后应重新解锁并自动标为进行中');

    // 7. 点击宿主停止按钮捕获取消意图 -> 宿主卸载停止按钮且落入 IDLE 时精准落入 canceled，不误落 completed
    const stopBtn = h.doc.createElement('button');
    stopBtn.setAttribute('data-testid', 'input-cancel-button');
    paneBg.appendChild(stopBtn);
    h.doc.dispatchEvent({ type: 'click', target: stopBtn });
    stopBtn.remove();
    mockStoreState = {
      trajectorySummaries: {
        summaries: {
          [SID_FG]: { summary: 'FG Task', status: 1, waitingSteps: [] },
          [SID_BG]: { summary: 'BG Task', status: 1, waitingSteps: [] },
          [SID_SHIP]: { summary: 'Shipped Task', status: 1, waitingSteps: [] }
        },
        indexes: { active: {} }
      }
    };
    h.advanceTime(1200);
    h.tick();
    assert.equal(h.getStoredStatus(SID_BG), 'canceled', '点击宿主停止按钮后落入 IDLE 应标为 canceled');
    assert.equal(h.getStoredEntry(SID_BG)?.reason, 'user_canceled');

    // 8. 后台未读 in_review(bg_completed_unread) 在切回前台发生 pointerdown 交互时立即消解为 completed（无需干等 1.5s）
    api.setSessionStatusForTest('in_review', SID_BG, { source: 'auto', reason: 'bg_completed_unread' });
    h.doc.dispatchEvent({ type: 'pointerdown', target: paneBg });
    assert.equal(h.getStoredStatus(SID_BG), 'completed', '前台会话区交互应立即消解后台未读待确认');
    assert.equal(h.getStoredEntry(SID_BG)?.reason, 'completed');
  } finally {
    api.dispose();
  }
});
