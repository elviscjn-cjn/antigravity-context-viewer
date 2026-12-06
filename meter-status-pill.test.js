'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const AGStatusPill = require('./src/renderer/status-pill.js');

function readUtf8(rel) {
  return fs.readFileSync(path.join(__dirname, rel), 'utf8');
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

  // 验证 9 态全部可切换
  for (const st of AGStatusPill.STATUS_ORDER) {
    ctrl.selectStatus(st, 'test');
    const s = ctrl.getState();
    assert.equal(s.status, st);
    assert.equal(s.label, AGStatusPill.STATUS_LABELS['zh-CN'][st]);
  }
  const rootEl = ctrl.host.shadowRoot.querySelector('#ag-status-pill-root');
  assert.ok(rootEl.classList.contains('ag-status-pill-is-morphing'), '切换状态时应触发平滑形变动画类名');

  // 验证英文强制模式与浅色主题同步
  ctrl.sync({ sessionId: 'sess-alpha', status: 'in_review', theme: 'light', langPref: 'en', pluginLang: 'zh-CN' });
  assert.equal(ctrl.getState().theme, 'light');
  assert.equal(ctrl.getState().lang, 'en');
  assert.equal(ctrl.getState().label, 'In review');
  assert.equal(rootEl.getAttribute('data-theme'), 'light');

  // 跟随插件繁体模式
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

  // 单击主区顺序循环切到下一个状态，满 9 态回环至 draft
  for (let i = 1; i <= AGStatusPill.STATUS_ORDER.length; i++) {
    mainBtn.click();
    const expected = AGStatusPill.STATUS_ORDER[i % AGStatusPill.STATUS_ORDER.length];
    assert.equal(ctrl.getState().status, expected);
    assert.equal(ctrl.getState().menuOpen, false, '单击主区切换状态不应强行弹出下拉栏');
  }
  assert.equal(events.length, AGStatusPill.STATUS_ORDER.length);
  assert.equal(events[0].src, 'click');

  // 单击右侧箭头展开下拉栏
  caretBtn.click();
  assert.equal(ctrl.getState().menuOpen, true);
  const menuHost = ctrl.getMenuHost();
  const firstOptsBefore = menuHost.shadowRoot.querySelectorAll('.ag-sp-item');
  assert.equal(firstOptsBefore.length, 9);

  // 菜单打开期间高频重复 sync 相同状态（模拟 500ms tick），菜单 DOM 节点必须严格原引用保持，零重建频闪
  for (let k = 0; k < 20; k++) {
    ctrl.sync({ sessionId: 'sess-cycle-1', status: 'draft', theme: 'dark', langPref: 'zh', pluginLang: 'zh-CN' });
  }
  const firstOptsAfterSync = menuHost.shadowRoot.querySelectorAll('.ag-sp-item');
  assert.strictEqual(firstOptsAfterSync[0], firstOptsBefore[0], '重复 sync 不得销毁重建菜单 DOM');

  // 菜单开着时单击主区切换状态，菜单同样只原地刷新选中态，不重建 DOM
  mainBtn.click();
  assert.equal(ctrl.getState().status, 'todo');
  const firstOptsAfterClick = menuHost.shadowRoot.querySelectorAll('.ag-sp-item');
  assert.strictEqual(firstOptsAfterClick[1], firstOptsBefore[1], '主区切态应原地同步菜单选中项，避免整菜单闪烁');
  assert.equal(firstOptsAfterClick[1].getAttribute('aria-selected'), 'true');

  // 再次单击箭头收起菜单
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

  // 打开下拉菜单：9 项标准状态 + 自动监测开关 + 清除状态按钮
  const caretBtn = ctrl.host.shadowRoot.querySelector('#ag-status-pill-caret-btn');
  caretBtn.click();
  const menuShadow = ctrl.getMenuHost().shadowRoot;
  assert.equal(menuShadow.querySelectorAll('.ag-sp-item').length, 9, '标准状态列表须严格保持 9 项');

  const autoBtn = menuShadow.querySelector('#ag-sp-auto-btn');
  const clearBtn = menuShadow.querySelector('#ag-sp-clear-btn');
  assert.ok(autoBtn, '下拉菜单应包含自动监测状态开关按钮');
  assert.ok(clearBtn, '下拉菜单应包含清除状态按钮');
  assert.equal(clearBtn.disabled, false);

  // 切换自动监测状态
  autoBtn.click();
  assert.deepEqual(autoToggled, [false]);
  assert.equal(ctrl.getState().autoEnabled, false);

  // 点击清除状态
  clearBtn.click();
  assert.deepEqual(cleared, ['sess-auto-1']);
  assert.equal(ctrl.getState().status, 'none');

  // 重新打开菜单时无状态下清除按钮应置灰禁用
  caretBtn.click();
  assert.equal(ctrl.getMenuHost().shadowRoot.querySelector('#ag-sp-clear-btn').disabled, true);
  ctrl.destroy();

  // 检查全部三语内置文案无禁止括号 & main.js 自动状态机接线完整
  const bracketRe = /[()（）]/;
  for (const lang of ['zh-CN', 'zh-TW', 'en']) {
    for (const [k, v] of Object.entries(AGStatusPill.UI_COPY[lang])) {
      assert.equal(bracketRe.test(String(v)), false, `statusPill UI_COPY.${lang}.${k} 不得含括号: ${v}`);
    }
  }
  const mainSrc = readUtf8('src/renderer/main.js');
  assert.match(mainSrc, /ag_session_auto_status_v1/);
  assert.match(mainSrc, /function readExplicitSessionStatusForId\(/);
  assert.match(mainSrc, /function syncAutoSessionStatusForCurrentRoute\(/);
  assert.match(mainSrc, /buildLiveDynamicBgHostSignal\(sid\)/, '自动状态监控必须调用真实的 buildLiveDynamicBgHostSignal');
  assert.doesNotMatch(mainSrc, /getLiveHostSignalForDynamicBg/, '不得残留不存在的函数名 getLiveHostSignalForDynamicBg');
  assert.match(mainSrc, /dynamicBgConfig\?\.dynamicBgKeepInSettings !== false/, '打开设置时应按 dynamicBgKeepInSettings 开关决定是否保持动态背景');
  assert.match(mainSrc, /function detectHostSessionPausedDom\(/);
  assert.match(mainSrc, /onClearStatus:/);
  assert.match(mainSrc, /onAutoToggle:/);
  assert.match(mainSrc, /syncAutoSessionStatusForTest/);
});
