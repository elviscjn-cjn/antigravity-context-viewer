'use strict';

/**
 * Antigravity 2.41.3 全量开关交互、乐观态、微弹性动效与 Sidecar 路由回归测试
 * 覆盖全部 6 项修复点：
 * 1. enhanceChineseTitle 开关零延迟草稿切换 + 点亮应用按钮，不绕过应用按钮直接改写二进制/重启 LS
 * 2. ui-feedback.js 彻底移除开关与开关父行 filter: brightness(...) 合成层闪烁；胶囊开关微弹性伸展与热区/reduced-motion
 * 3. autoCompactEnabled / antiSilenceNudgeEnabled / proxyEnabled / hostGuardEnabled 首帧乐观态 + 450ms 延迟 busy + 失败回滚
 * 4. .ag-ns-shortcut-row.is-switch-row (#ag-ns-row-composer-glow-inline) 整行点击 + 禁用开关整行点击 Toast + directQuerySw 焦点回弹 + .ctx-ext-header 整栏点击
 * 5. Sidecar ALLOWED_SIDECAR_INVOKE_ROUTES 补齐全部安全本地路由 + 写操作清缓存 + 初始未读态不锁死开关 + 弹窗预热刷新
 */

process.env.AG_METER_TEST_MODE = '1';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const core = require('../lib/meter-core');
const uiFeedback = require('../src/renderer/ui-feedback');
const contextSettingsUi = require('../src/renderer/context-settings-ui');

const ROOT_DIR = path.resolve(__dirname, '..');
const RENDERER_PATH = path.join(ROOT_DIR, 'lib', 'meter-renderer.js');

function loadExternalModelsUiModule() {
  const src = fs.readFileSync(path.join(ROOT_DIR, 'src/renderer/external-models-ui.js'), 'utf8');
  const ctx = { console, setTimeout, clearTimeout, CustomEvent: class {} };
  vm.createContext(ctx);
  return vm.runInContext(`${src};\n({ createExternalModelsController, buildExternalModelsCenterCss });`, ctx);
}

function matchesSingleSelector(el, sel) {
  if (!el || el.nodeType !== 1 || !sel) return false;
  let rest = String(sel).trim();
  if (!rest) return false;
  if (rest.includes(' ')) {
    const parts = rest.split(/\s+/).filter(Boolean);
    const last = parts.pop();
    if (!matchesSingleSelector(el, last)) return false;
    let cur = el.parentElement;
    for (let i = parts.length - 1; i >= 0; i--) {
      while (cur && !matchesSingleSelector(cur, parts[i])) cur = cur.parentElement;
      if (!cur) return false;
      cur = cur.parentElement;
    }
    return true;
  }
  const attrRe = /\[([^\]]+)\]/g;
  const attrs = [];
  rest = rest.replace(attrRe, (_, inner) => {
    const eq = inner.indexOf('=');
    if (eq >= 0) {
      attrs.push([inner.slice(0, eq).trim(), inner.slice(eq + 1).trim().replace(/^['"]|['"]$/g, '')]);
    } else {
      attrs.push([inner.trim(), null]);
    }
    return '';
  });
  let idNeed = null;
  rest = rest.replace(/#([A-Za-z0-9_-]+)/g, (_, id) => { idNeed = id; return ''; });
  const classes = [];
  rest = rest.replace(/\.([A-Za-z0-9_-]+)/g, (_, c) => { classes.push(c); return ''; });
  const tagNeed = rest.trim().toUpperCase();
  if (tagNeed && tagNeed !== '*' && el.tagName !== tagNeed) return false;
  if (idNeed && el.id !== idNeed) return false;
  for (const c of classes) {
    if (!el.classList.contains(c)) return false;
  }
  for (const [k, v] of attrs) {
    const actual = el.getAttribute(k);
    if (actual === null) return false;
    if (v !== null && actual !== v) return false;
  }
  return true;
}

function matchesSelectorList(el, selector) {
  return String(selector || '').split(',').map(s => s.trim()).filter(Boolean).some(part => matchesSingleSelector(el, part));
}

function createDomNode(tagName = 'DIV', ownerDoc = null) {
  const attrs = new Map();
  const props = new Map();
  const listeners = new Map();
  const node = {
    nodeType: 1,
    tagName: String(tagName || 'DIV').toUpperCase(),
    ownerDocument: ownerDoc,
    parentElement: null,
    childNodes: [],
    children: [],
    hidden: false,
    disabled: false,
    checked: false,
    value: '',
    type: '',
    _ownText: '',
    focused: false,
    style: {
      display: '',
      opacity: '',
      setProperty(k, v) { props.set(k, String(v)); },
      removeProperty(k) { props.delete(k); },
      getPropertyValue(k) { return props.get(k) || ''; }
    },
    get id() { return attrs.get('id') || ''; },
    set id(v) { attrs.set('id', String(v)); },
    get className() { return attrs.get('class') || ''; },
    set className(v) { attrs.set('class', String(v || '')); },
    classList: {
      add(...cs) {
        const cur = (attrs.get('class') || '').split(/\s+/).filter(Boolean);
        for (const c of cs) if (c && !cur.includes(c)) cur.push(c);
        attrs.set('class', cur.join(' '));
      },
      remove(...cs) {
        const cur = (attrs.get('class') || '').split(/\s+/).filter(x => x && !cs.includes(x));
        attrs.set('class', cur.join(' '));
      },
      toggle(c, force) {
        const has = this.contains(c);
        const next = force === undefined ? !has : Boolean(force);
        if (next) this.add(c);
        else this.remove(c);
        return next;
      },
      contains(c) {
        return (attrs.get('class') || '').split(/\s+/).includes(c);
      }
    },
    get textContent() {
      if (node.childNodes.length > 0) {
        return node.childNodes.map(ch => (ch.nodeType === 3 ? String(ch.nodeValue || '') : String(ch.textContent || ''))).join('');
      }
      return node._ownText;
    },
    set textContent(v) {
      node._ownText = String(v ?? '');
      node.childNodes = [];
      node.children = [];
    },
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
    removeAttribute(k) { attrs.delete(k); },
    appendChild(child) {
      if (!child) return child;
      child.parentElement = node;
      if (ownerDoc && !child.ownerDocument) child.ownerDocument = ownerDoc;
      node.childNodes.push(child);
      if (child.nodeType !== 3) node.children.push(child);
      return child;
    },
    replaceChildren(...items) {
      node.childNodes = [];
      node.children = [];
      for (const item of items) node.appendChild(item);
    },
    remove() {
      if (node.parentElement) {
        const p = node.parentElement;
        p.childNodes = p.childNodes.filter(x => x !== node);
        p.children = p.children.filter(x => x !== node);
      }
      node.parentElement = null;
    },
    matches(sel) { return matchesSelectorList(node, sel); },
    closest(sel) {
      let cur = node;
      while (cur && cur.nodeType === 1) {
        if (matchesSelectorList(cur, sel)) return cur;
        cur = cur.parentElement;
      }
      return null;
    },
    querySelectorAll(sel) {
      const out = [];
      const walk = (cur) => {
        for (const ch of cur.children) {
          if (matchesSelectorList(ch, sel)) out.push(ch);
          walk(ch);
        }
      };
      walk(node);
      return out;
    },
    querySelector(sel) {
      return node.querySelectorAll(sel)[0] || null;
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      if (!listeners.has(type)) return;
      listeners.set(type, listeners.get(type).filter(x => x !== fn));
    },
    dispatchEvent(ev) {
      const e = ev || {};
      if (!e.target) e.target = node;
      let cur = node;
      let stopped = false;
      e.stopPropagation = () => { stopped = true; };
      e.preventDefault = () => {};
      while (cur && !stopped) {
        const fns = cur._listeners?.get(e.type) || [];
        for (const fn of [...fns]) fn.call(cur, e);
        cur = e.bubbles === false ? null : cur.parentElement;
      }
      return true;
    },
    click() {
      if (node.tagName === 'BUTTON' && node.disabled) return;
      node.dispatchEvent({ type: 'click', target: node, bubbles: true });
    },
    focus() {
      node.focused = true;
      if (node.ownerDocument) node.ownerDocument.activeElement = node;
    },
    _listeners: listeners
  };
  return node;
}

function createFakeRootWithContainer() {
  let selectionText = '';
  const doc = {
    activeElement: null,
    defaultView: {
      getSelection: () => ({ toString: () => selectionText })
    },
    createElement(tag) { return createDomNode(tag, doc); },
    addEventListener() {},
    removeEventListener() {}
  };
  const rootEl = createDomNode('DIV', doc);
  rootEl.id = 'ag-ns-root';
  const toastEl = createDomNode('DIV', doc);
  toastEl.id = 'ag-ns-toast';
  rootEl.appendChild(toastEl);
  const root = {
    activeElement: null,
    getElementById(id) {
      if (id === 'ag-ns-root') return rootEl;
      return rootEl.querySelector(`#${id}`);
    },
    querySelector(sel) { return rootEl.querySelector(sel); },
    querySelectorAll(sel) { return rootEl.querySelectorAll(sel); }
  };
  return {
    doc,
    root,
    rootEl,
    toastEl,
    setSelection(s) { selectionText = String(s || ''); }
  };
}

function createRendererSandbox({ contextMeterAPI = {} } = {}) {
  const source = fs.readFileSync(RENDERER_PATH, 'utf8');
  const shadowElements = new Map();
  const rootEl = createDomNode('HTML');
  const bodyEl = createDomNode('BODY');
  rootEl.appendChild(bodyEl);
  const host = createDomNode('DIV');
  host.attachShadow = () => ({
    set innerHTML(_v) {},
    querySelectorAll() { return []; },
    querySelector() { return null; },
    getElementById(id) {
      if (!shadowElements.has(id)) {
        const node = createDomNode(id.startsWith('btn-') ? 'BUTTON' : 'DIV');
        node.id = id;
        shadowElements.set(id, node);
      }
      return shadowElements.get(id);
    }
  });

  let firstCreate = true;
  const activeTimers = new Set();
  const sandbox = {
    location: { protocol: 'https:', hostname: '127.0.0.1', pathname: '/c/11111111-1111-1111-1111-111111111111' },
    document: {
      documentElement: rootEl,
      body: bodyEl,
      head: createDomNode('HEAD'),
      hidden: false,
      activeElement: bodyEl,
      createElement(tag) {
        if (firstCreate) {
          firstCreate = false;
          return host;
        }
        return createDomNode(tag);
      },
      getElementById(id) { return rootEl.querySelector(`#${id}`); },
      querySelector(sel) { return rootEl.querySelector(sel); },
      querySelectorAll(sel) { return rootEl.querySelectorAll(sel); },
      addEventListener() {},
      removeEventListener() {}
    },
    window: {
      __APP_CONFIG__: { csrfToken: 'test' },
      contextMeterAPI: {
        scan: () => new Promise(() => {}),
        getSettings: async () => ({ ok: true, panelLanguage: 'zh-CN' }),
        saveSettings: async () => ({ ok: true }),
        ...contextMeterAPI
      }
    },
    __AGContextMeterCore: core,
    AbortController,
    Date,
    setTimeout(cb, ms, ...args) {
      const id = setTimeout(() => {
        activeTimers.delete(id);
        cb(...args);
      }, Number(ms) || 0);
      id.unref?.();
      activeTimers.add(id);
      return id;
    },
    clearTimeout(id) {
      activeTimers.delete(id);
      clearTimeout(id);
    },
    setInterval() { return 1; },
    clearInterval() {},
    requestAnimationFrame(cb) { cb(); return 1; },
    cancelAnimationFrame() {},
    fetch: () => new Promise(() => {}),
    console,
    CustomEvent: class CustomEvent {
      constructor(type, init = {}) {
        this.type = type;
        this.detail = init.detail;
      }
    }
  };
  sandbox.window.location = sandbox.location;
  sandbox.window.document = sandbox.document;
  sandbox.window.dispatchEvent = () => {};
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;

  vm.createContext(sandbox);
  vm.runInContext(source, sandbox);
  return {
    sandbox,
    api: sandbox.__AGContextMeter,
    cleanup() {
      for (const id of activeTimers) clearTimeout(id);
      activeTimers.clear();
      try { sandbox.__AGContextMeter?.dispose?.(); } catch {}
    }
  };
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

test('1. 整行点击绑定：#ag-ns-row-composer-glow-inline (.ag-ns-shortcut-row.is-switch-row) 整行点击可切换 composerGlowEnabled，禁用开关整行点击弹 Toast', () => {
  const { doc, root, rootEl, toastEl } = createFakeRootWithContainer();

  // 构造 .ag-ns-shortcut-row.is-switch-row (#ag-ns-row-composer-glow-inline)
  const shortcutRow = createDomNode('DIV', doc);
  shortcutRow.id = 'ag-ns-row-composer-glow-inline';
  shortcutRow.className = 'ag-ns-shortcut-row is-switch-row';
  const titleSpan = createDomNode('SPAN', doc);
  titleSpan.className = 'ag-ns-row-title';
  titleSpan.textContent = '开启输入框流光边框';
  const glowSw = createDomNode('BUTTON', doc);
  glowSw.id = 'ag-ns-sw-composerGlowEnabled';
  glowSw.className = 'ag-ns-switch';
  glowSw.setAttribute('role', 'switch');
  glowSw.setAttribute('aria-checked', 'false');
  glowSw.setAttribute('data-ag-ns-switch', 'composerGlowEnabled');
  shortcutRow.appendChild(titleSpan);
  shortcutRow.appendChild(glowSw);
  rootEl.appendChild(shortcutRow);

  // 构造一个处于禁用态并带 data-disabled-hint 的开关行
  const disabledRow = createDomNode('DIV', doc);
  disabledRow.id = 'ag-ns-row-radial-bottombar';
  disabledRow.className = 'ag-ns-row is-switch-row';
  const disabledTitle = createDomNode('SPAN', doc);
  disabledTitle.className = 'ag-ns-row-title';
  disabledTitle.textContent = '底栏环形入口';
  const disabledSw = createDomNode('BUTTON', doc);
  disabledSw.id = 'ag-ns-sw-radialBottombar';
  disabledSw.className = 'ag-ns-switch';
  disabledSw.setAttribute('role', 'switch');
  disabledSw.setAttribute('aria-checked', 'false');
  disabledSw.setAttribute('data-ag-ns-switch', 'radialBottombar');
  disabledSw.disabled = true;
  disabledSw.setAttribute('data-disabled-hint', '请先开启底栏状态条');
  disabledRow.appendChild(disabledTitle);
  disabledRow.appendChild(disabledSw);
  rootEl.appendChild(disabledRow);

  const changes = [];
  contextSettingsUi.initContextSettingsUI(root, {
    onChange(key, val) { changes.push({ key, val }); }
  });

  // 点击 shortcutRow 标题区域必须联动切换 composerGlowEnabled
  titleSpan.dispatchEvent({ type: 'click', target: titleSpan, bubbles: true });
  assert.deepEqual(changes, [{ key: 'composerGlowEnabled', val: true }], '点击 .ag-ns-shortcut-row.is-switch-row 标题必须触发 composerGlowEnabled 切换');

  // 点击禁用态开关整行必须弹出 data-disabled-hint Toast，且不触发 onChange
  disabledTitle.dispatchEvent({ type: 'click', target: disabledTitle, bubbles: true });
  assert.equal(changes.length, 1, '禁用开关整行点击不得触发 onChange');
  assert.equal(toastEl.textContent, '请先开启底栏状态条', '禁用开关整行点击必须弹出 data-disabled-hint 提示');
});

test('1B. 账号页整行禁用提示、directQuerySw 焦点回弹与外部模型页 .ctx-ext-header 整栏点击联动', () => {
  const { doc, root, rootEl, toastEl } = createFakeRootWithContainer();
  rootEl.id = 'ag-ac-root';
  root.getElementById = (id) => (id === 'ag-ac-root' ? rootEl : rootEl.querySelector(`#${id}`));

  // 账号页禁用开关行
  const acRow = createDomNode('DIV', doc);
  acRow.id = 'ag-ns-row-autoSwitchEnabled';
  acRow.className = 'ag-ns-row is-switch-row';
  const acTitle = createDomNode('SPAN', doc);
  acTitle.textContent = '启用阈值自动切号';
  const acSw = createDomNode('BUTTON', doc);
  acSw.id = 'ag-ns-sw-autoSwitchEnabled';
  acSw.setAttribute('role', 'switch');
  acSw.setAttribute('aria-checked', 'false');
  acSw.disabled = true;
  acSw.setAttribute('data-disabled-hint', '请先开启自动查询额度');
  acRow.appendChild(acTitle);
  acRow.appendChild(acSw);
  rootEl.appendChild(acRow);

  // directQuerySw + 确认弹窗
  const dqSw = createDomNode('BUTTON', doc);
  dqSw.id = 'ag-ac-sw-directBackupAccountQuotaQueryEnabled';
  dqSw.setAttribute('role', 'switch');
  dqSw.setAttribute('aria-checked', 'false');
  const dqModal = createDomNode('DIV', doc);
  dqModal.id = 'ag-ac-direct-query-confirm';
  dqModal.hidden = true;
  const dqCancel = createDomNode('BUTTON', doc);
  dqCancel.id = 'ag-ac-dq-confirm-cancel';
  dqModal.appendChild(dqCancel);
  rootEl.appendChild(dqSw);
  rootEl.appendChild(dqModal);

  contextSettingsUi.initHostAccountsPage(root, { onChange() {} });

  acTitle.dispatchEvent({ type: 'click', target: acTitle, bubbles: true });
  assert.equal(toastEl.textContent, '请先开启自动查询额度', '账号页禁用开关整行点击必须弹出提示');

  dqSw.click();
  assert.equal(dqModal.hidden, false, '点击 directQuerySw 开启应弹出确认框');
  dqCancel.click();
  assert.equal(dqModal.hidden, true);
  assert.equal(dqSw.focused, true, '取消关闭直接请求确认框后焦点必须回到 directQuerySw');

  // 外部模型页 .ctx-ext-header 整栏点击联动
  const externalModelsUi = loadExternalModelsUiModule();
  const extContainer = createDomNode('DIV', doc);
  const ctrl = externalModelsUi.createExternalModelsController({
    getContainer: () => extContainer,
    getBridge: () => ({
      list: async () => ({ ok: true, config: { enabled: false, providers: [] }, lsAttached: false }),
      save: async () => ({ ok: true })
    })
  });
  ctrl.render();
  const header = extContainer.querySelector('.ctx-ext-header');
  const masterSw = extContainer.querySelector('#ctx-ext-master-switch');
  const titleEl = extContainer.querySelector('.ctx-ext-title');
  assert.ok(header && masterSw && titleEl, '外部模型页必须渲染 header 与 masterSw');
  assert.equal(masterSw.getAttribute('aria-checked'), 'false');

  titleEl.dispatchEvent({ type: 'click', target: titleEl, bubbles: true });
  assert.equal(masterSw.getAttribute('aria-checked'), 'true', '点击 .ctx-ext-header 标题区域必须联动切换 masterSw');
});

test('2. enhanceChineseTitle 零延迟草稿切换：只更新草稿并点亮应用按钮，绝不直接覆写二进制或重启 LS', async () => {
  let applyCalls = 0;
  let restartLsCalls = 0;

  const env = createRendererSandbox({
    contextMeterAPI: {
      getEnhanceStatus: async () => ({
        ok: true,
        data: {
          supported: true,
          summary: { promptTier: 0, detectedTier: 0, chineseTitleEnabled: false, syncState: 'client_updated_mismatch' }
        }
      }),
      applyEnhancePatch: async () => { applyCalls += 1; return { ok: true }; },
      restartLanguageServers: async () => { restartLsCalls += 1; return { ok: true }; }
    }
  });

  try {
    await env.api.refreshEnhanceStatusForTest();
    // 模拟用户在升级后草稿已选档位 4
    env.api.triggerNativeSettingChangeForTest('enhancePromptTier', '4');
    assert.equal(env.api.getEnhanceStateForTest().selectedEnhanceTier, 4);

    // 拨动 enhanceChineseTitle 开关
    env.api.triggerNativeSettingChangeForTest('enhanceChineseTitle', true);

    const st = env.api.getEnhanceStateForTest();
    const snap = env.api.getHostSettingsSnapshotForTest();
    assert.equal(st.enhanceTitleDraft, true, '草稿必须立即翻转');
    assert.equal(st.enhanceTitleDirty, true, '必须标记 enhanceTitleDirty = true');
    assert.equal(st.selectedEnhanceTier, 4, '不得用磁盘 tier=0 冲掉用户草稿里的 selectedEnhanceTier=4');
    assert.equal(snap.settings.enhanceChineseTitle, true, 't=0ms 快照开关值必须立即翻转');
    assert.equal(snap.status.enhanceDirty, true, '必须点亮应用按钮 (enhanceDirty === true)');
    assert.equal(applyCalls, 0, '点击开关不得直接调用 applyEnhance 写入二进制');
    assert.equal(restartLsCalls, 0, '点击开关不得直接强杀重启 language_server');
  } finally {
    env.cleanup();
  }
});

test('3. 零滤镜合成层闪烁与微弹性胶囊物理过渡：校验 ui-feedback.js、context-settings-ui.js、external-models-ui.js 与 styles.css', () => {
  const fbCss = uiFeedback.AG_UI_FEEDBACK_CSS;

  // 提取所有包含 filter: brightness 的规则块，剥离 :not(...) 后确认绝不命中开关或开关父行
  const ruleBlocks = fbCss.match(/[^{}]+\{[^{}]*\}/g) || [];
  const brightnessRules = ruleBlocks.filter(block => /filter:\s*brightness/i.test(block));
  for (const block of brightnessRules) {
    const selectorPart = block.slice(0, block.indexOf('{')).replace(/:not\([^)]*\)/g, '');
    assert.equal(selectorPart.includes('.ag-ns-row.is-switch-row'), false, `包含 filter: brightness 的规则不得命中开关父行: ${selectorPart}`);
    assert.equal(selectorPart.includes('.ag-ns-switch'), false, `包含 filter: brightness 的规则不得命中 .ag-ns-switch: ${selectorPart}`);
    assert.equal(selectorPart.includes('.ctx-ext-switch'), false, `包含 filter: brightness 的规则不得命中 .ctx-ext-switch: ${selectorPart}`);
    assert.equal(selectorPart.includes('[role="switch"]'), false, `包含 filter: brightness 的规则不得命中 [role="switch"]: ${selectorPart}`);
  }

  // .ag-ns-switch 微弹性过渡校验
  const csCss = contextSettingsUi.buildNativeSettingsPageCss();
  assert.match(csCss, /\.ag-ns-switch::after\s*\{[\s\S]*?transition:\s*transform 180ms cubic-bezier\(0\.2,\s*0\.8,\s*0\.2,\s*1\),\s*width 140ms cubic-bezier\(0\.2,\s*0\.8,\s*0\.2,\s*1\);/);
  assert.match(csCss, /\.ag-ns-switch:active:not\(:disabled\):not\(\[aria-disabled="true"\]\)::after\s*\{\s*width:\s*21px;\s*\}/);
  assert.match(csCss, /\.ag-ns-switch\[aria-checked="true"\]:active:not\(:disabled\):not\(\[aria-disabled="true"\]\)::after\s*\{\s*width:\s*21px;\s*transform:\s*translate3d\(15px,\s*0,\s*0\);/);

  // .ctx-ext-switch 与 .ctx-ext-switch-sm 微弹性过渡、热区扩展与 reduced-motion 校验
  const extSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/renderer/external-models-ui.js'), 'utf8');
  assert.match(extSrc, /\.ctx-ext-header\s*\{[\s\S]*?cursor:\s*pointer;/);
  assert.match(extSrc, /\.ctx-ext-switch::before\s*\{[\s\S]*?inset:\s*-3px -2px;/);
  assert.match(extSrc, /\.ctx-ext-switch::after\s*\{[\s\S]*?width 140ms cubic-bezier\(0\.2,\s*0\.8,\s*0\.2,\s*1\)/);
  assert.match(extSrc, /\.ctx-ext-switch:active:not\(:disabled\):not\(\[aria-disabled="true"\]\)::after\s*\{\s*width:\s*21px;\s*\}/);
  assert.match(extSrc, /\.ctx-ext-switch\[aria-checked="true"\]:active:not\(:disabled\):not\(\[aria-disabled="true"\]\)::after\s*\{\s*width:\s*21px;\s*transform:\s*translate3d\(15px,\s*0,\s*0\);/);
  assert.match(extSrc, /\.ctx-ext-switch-sm:active:not\(:disabled\):not\(\[aria-disabled="true"\]\)::after\s*\{\s*width:\s*17\.5px;\s*\}/);
  assert.match(extSrc, /\.ctx-ext-switch-sm\[aria-checked="true"\]:active:not\(:disabled\):not\(\[aria-disabled="true"\]\)::after\s*\{\s*width:\s*17\.5px;\s*transform:\s*translate3d\(12\.5px,\s*0,\s*0\);/);
  assert.match(extSrc, /@media \(prefers-reduced-motion: reduce\)[\s\S]*?\.ctx-ext-switch::after[\s\S]*?transition:\s*none !important;/);

  // styles.css 胶囊开关微弹性过渡校验
  const stylesSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/renderer/styles.css'), 'utf8');
  assert.match(stylesSrc, /\.ctx-toggle:active \.ctx-toggle-input:not\(:disabled\)\+\.ctx-toggle-track \.ctx-toggle-knob\s*\{\s*width:\s*21px;\s*\}/);
  assert.match(stylesSrc, /button\.ag-action-switch\):active:not\(:disabled\):not\(\[aria-disabled="true"\]\)::after\s*\{\s*inline-size:\s*17\.5px;\s*\}/);
});

test('4. 四个异步内核开关 (autoCompactEnabled / antiSilenceNudgeEnabled / proxyEnabled / hostGuardEnabled) t=0ms 乐观更新 + 前 450ms 不闪烁 busy/disabled + 失败自动回滚', async () => {
  let saveDeferred = null;
  let nudgeDeferred = null;
  let proxyDeferred = null;
  let hgDeferred = null;
  let hgStatusCalls = 0;
  let rehydrateStatusCalls = 0;

  const env = createRendererSandbox({
    contextMeterAPI: {
      saveSettings: async (payload) => {
        if (payload?.uiPreferences && 'autoCompactEnabled' in payload.uiPreferences && saveDeferred) {
          return saveDeferred.promise;
        }
        return { ok: true };
      },
      getRehydrateStatus: async () => {
        rehydrateStatusCalls += 1;
        return { ok: true, data: { supported: true, hookRegistered: true, hookEnabled: true, status: 'enabled', runtimeReady: true } };
      },
      getAntiSilenceNudgeStatus: async () => ({
        ok: true,
        data: { supported: true, enabled: false, status: 'not_installed', runtimeReady: true }
      }),
      applyAntiSilenceNudge: async () => nudgeDeferred.promise,
      disableAntiSilenceNudge: async () => nudgeDeferred.promise,
      toggleModule: async (mod) => {
        if (mod === 'proxy') return proxyDeferred.promise;
        return { ok: true };
      },
      getModulesStatus: async () => ({
        ok: true,
        data: { modules: { proxy: { enabled: false, proxyUrl: '' } } }
      }),
      getHostGuardStatus: async () => {
        hgStatusCalls += 1;
        return { ok: true, enabled: false, status: 'disabled' };
      },
      hostGuardAction: async () => hgDeferred.promise
    }
  });

  try {
    // 4.0 初始未读态（currentAntiSilenceNudgeStatus === null & currentHostGuardStatus === null）不得把开关锁死
    const initSnap = env.api.getHostSettingsSnapshotForTest();
    assert.equal(initSnap.status.switchFeedback.antiSilenceNudgeEnabled.disabled, false, '首次未读完时 antiSilenceNudgeEnabled 不得锁死');
    assert.equal(initSnap.status.switchFeedback.hostGuardEnabled.disabled, false, '首次未读完时 hostGuardEnabled 不得锁死');

    // 打开宿主设置弹窗时必须主动预热 refreshRehydrateStatus 与 refreshHostGuardStatus
    const prevHgCalls = hgStatusCalls;
    const prevRhCalls = rehydrateStatusCalls;
    env.api.triggerHostModalVisibilityForTest(true);
    await new Promise(r => setTimeout(r, 15));
    assert.ok(rehydrateStatusCalls > prevRhCalls, '打开宿主设置弹窗必须预热 refreshRehydrateStatus');
    assert.ok(hgStatusCalls > prevHgCalls, '打开宿主设置弹窗必须预热 refreshHostGuardStatus');

    // 4.1 autoCompactEnabled：t=0ms 乐观翻转且前 450ms 不置 busy/disabled，失败后自动回滚
    saveDeferred = deferred();
    env.api.triggerNativeSettingChangeForTest('autoCompactEnabled', true);
    let snap = env.api.getHostSettingsSnapshotForTest();
    assert.equal(snap.settings.autoCompactEnabled, true, 'autoCompactEnabled 必须在 t=0ms 乐观翻转为 true');
    assert.equal(snap.status.switchFeedback.autoCompactEnabled.busy, false, 'autoCompactEnabled 前 450ms 内不得立即闪烁 busy');
    assert.equal(snap.status.switchFeedback.autoCompactEnabled.disabled, false, 'autoCompactEnabled 前 450ms 内不得立即置灰 disabled');
    saveDeferred.resolve({ ok: false, error: 'disk_write_denied' });
    await new Promise(r => setTimeout(r, 15));
    snap = env.api.getHostSettingsSnapshotForTest();
    assert.equal(snap.settings.autoCompactEnabled, false, 'autoCompactEnabled 失败后必须回滚为 false');

    // 4.2 antiSilenceNudgeEnabled：t=0ms 乐观翻转且前 450ms 不置 busy/disabled，失败后自动回滚
    nudgeDeferred = deferred();
    env.api.triggerNativeSettingChangeForTest('antiSilenceNudgeEnabled', true);
    snap = env.api.getHostSettingsSnapshotForTest();
    assert.equal(snap.settings.antiSilenceNudgeEnabled, true, 'antiSilenceNudgeEnabled 必须在 t=0ms 乐观翻转为 true');
    assert.equal(snap.status.switchFeedback.antiSilenceNudgeEnabled.busy, false, 'antiSilenceNudgeEnabled 前 450ms 内不得闪烁 busy');
    assert.equal(snap.status.switchFeedback.antiSilenceNudgeEnabled.disabled, false, 'antiSilenceNudgeEnabled 前 450ms 内不得立即置灰 disabled');
    nudgeDeferred.resolve({ ok: false, error: 'hook_write_failed' });
    await new Promise(r => setTimeout(r, 15));
    snap = env.api.getHostSettingsSnapshotForTest();
    assert.equal(snap.settings.antiSilenceNudgeEnabled, false, 'antiSilenceNudgeEnabled 失败后必须回滚为 false');

    // 4.3 proxyEnabled：t=0ms 乐观翻转且前 450ms 不置 busy/disabled，失败后自动回滚
    proxyDeferred = deferred();
    env.api.triggerNativeSettingChangeForTest('proxyEnabled', true);
    snap = env.api.getHostSettingsSnapshotForTest();
    assert.equal(snap.settings.proxyEnabled, true, 'proxyEnabled 必须在 t=0ms 乐观翻转为 true');
    assert.equal(snap.status.switchFeedback.proxyEnabled.busy, false, 'proxyEnabled 前 450ms 内不得闪烁 busy');
    assert.equal(snap.status.switchFeedback.proxyEnabled.disabled, false, 'proxyEnabled 前 450ms 内不得立即置灰 disabled');
    proxyDeferred.resolve({ ok: false, error: 'invalid_proxy_url' });
    await new Promise(r => setTimeout(r, 15));
    snap = env.api.getHostSettingsSnapshotForTest();
    assert.equal(snap.settings.proxyEnabled, false, 'proxyEnabled 失败后必须回滚为 false');

    // 4.4 hostGuardEnabled：t=0ms 乐观翻转且前 450ms 不置 busy/disabled，失败后自动回滚
    hgDeferred = deferred();
    env.api.triggerNativeSettingChangeForTest('hostGuardEnabled', true);
    snap = env.api.getHostSettingsSnapshotForTest();
    assert.equal(snap.settings.hostGuardEnabled, true, 'hostGuardEnabled 必须在 t=0ms 乐观翻转为 true');
    assert.equal(snap.status.switchFeedback.hostGuardEnabled.busy, false, 'hostGuardEnabled 前 450ms 内不得闪烁 busy');
    assert.equal(snap.status.switchFeedback.hostGuardEnabled.disabled, false, 'hostGuardEnabled 前 450ms 内不得立即置灰 disabled');
    hgDeferred.resolve({ ok: false, error: 'guard_register_failed' });
    await new Promise(r => setTimeout(r, 15));
    snap = env.api.getHostSettingsSnapshotForTest();
    assert.equal(snap.settings.hostGuardEnabled, false, 'hostGuardEnabled 失败后必须回滚为 false');
  } finally {
    env.cleanup();
  }
});

test('5. Sidecar ALLOWED_SIDECAR_INVOKE_ROUTES 白名单完整放行全部本地安全路由并覆盖写操作清缓存', () => {
  const sidecarSrc = fs.readFileSync(path.join(ROOT_DIR, 'sidecars/panel/main.mjs'), 'utf8');
  const setMatch = sidecarSrc.match(/const ALLOWED_SIDECAR_INVOKE_ROUTES = new Set\(\[([\s\S]*?)\]\);/);
  assert.ok(setMatch, '必须定义 ALLOWED_SIDECAR_INVOKE_ROUTES');

  const routes = new Set();
  for (const m of setMatch[1].matchAll(/'(\/[^']+)'/g)) {
    routes.add(m[1]);
  }

  const requiredRoutes = [
    '/anti-silence-nudge-status',
    '/anti-silence-nudge-apply',
    '/anti-silence-nudge-disable',
    '/rehydrate-status',
    '/rehydrate-apply',
    '/rehydrate-disable',
    '/rehydrate-restore',
    '/rehydrate-install-python',
    '/autoguard-status',
    '/autoguard-apply',
    '/autoguard-disable',
    '/autoguard-restore',
    '/enhance-status',
    '/enhance-apply',
    '/enhance-restore',
    '/restart-language-servers',
    '/context-unlock-status',
    '/context-unlock-apply',
    '/context-unlock-restore',
    '/translate-work-steps',
    '/sync-work-steps-rule',
    '/predict-next-prompt',
    '/host-theme',
    '/host-install-path'
  ];
  for (const r of requiredRoutes) {
    assert.equal(routes.has(r), true, `Sidecar /api/invoke 白名单必须放行 ${r}`);
  }

  // 验证写操作缓存清理正则覆盖 apply / disable / sync
  const cacheClearMatch = sidecarSrc.match(/if \(\/([^/]+)\/i\.test\(route\)\)\s*\{\s*clearSnapshotSubCache\(\);/);
  assert.ok(cacheClearMatch, '必须存在 /api/invoke 写操作清理快照缓存正则');
  const clearRe = new RegExp(cacheClearMatch[1], 'i');
  assert.equal(clearRe.test('/anti-silence-nudge-apply'), true);
  assert.equal(clearRe.test('/anti-silence-nudge-disable'), true);
  assert.equal(clearRe.test('/sync-work-steps-rule'), true);
});

test('6. 主进程 spawn ENOENT 防护：spawnPersistentGuardDaemon 拒绝 .asar 虚拟路径与缺失 nodePath 且 0 uncaughtException', async (t) => {
  const os = require('node:os');
  const hostGuard = require('../lib/host-guard');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-guard-spawn-enoent-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const uncaughtErrors = [];
  const onUncaught = (err) => { uncaughtErrors.push(err); };
  process.on('uncaughtException', onUncaught);
  t.after(() => process.removeListener('uncaughtException', onUncaught));

  // 6A. cliPath 回退到 app.asar 虚拟路径 -> 直接安全中止，不触发 WMI 或 spawn
  const stateDirAsar = path.join(root, 'state-asar');
  fs.mkdirSync(stateDirAsar, { recursive: true });
  const fakeAsarDir = 'D:\\fake\\resources\\app.asar';
  const resAsar = hostGuard.spawnPersistentGuardDaemon({
    stateDir: stateDirAsar,
    sourceDir: fakeAsarDir,
    useWmi: false
  });
  assert.equal(resAsar.ok, false, 'cliPath 位于 .asar 虚拟路径时必须返回 ok: false');
  assert.equal(resAsar.pid, null);
  assert.equal(resAsar.errorCode, 'guard_runtime_cli_missing');
  assert.doesNotMatch(String(resAsar.error || ''), /guard_runtime_cli_missing/);
  assert.match(String(resAsar.error || ''), /未找到常驻守护运行组件/);
  assert.equal(resAsar.method, 'aborted_missing_cli');
  assert.match(String(resAsar.cliPath || ''), /app\.asar/i);

  // 6B. live-runtime/cli.js 真实存在，但 nodePath 指向不存在的绝对路径 -> 直接安全中止
  const stateDirMissingNode = path.join(root, 'state-missing-node');
  const liveCli = path.join(stateDirMissingNode, 'live-runtime', 'cli.js');
  fs.mkdirSync(path.dirname(liveCli), { recursive: true });
  fs.writeFileSync(liveCli, '// stub cli\n', 'utf8');
  const missingAbsNode = path.join(stateDirMissingNode, 'runtime', 'node.exe');
  const resMissingNode = hostGuard.spawnPersistentGuardDaemon({
    stateDir: stateDirMissingNode,
    nodePath: missingAbsNode,
    skipRuntimeSync: true,
    useWmi: false
  });
  assert.equal(resMissingNode.ok, false, 'nodePath 为不存在的绝对路径时必须返回 ok: false');
  assert.equal(resMissingNode.pid, null);
  assert.equal(resMissingNode.errorCode, 'guard_node_missing');
  assert.doesNotMatch(String(resMissingNode.error || ''), /guard_node_missing/);
  assert.match(String(resMissingNode.error || ''), /未找到常驻守护所需的独立 Node 运行时/);
  assert.equal(resMissingNode.method, 'aborted_missing_node');

  // 6C. 非绝对路径不存在命令触发真实 spawn -> child.on('error') 兜底，经 event-loop tick 后 0 uncaughtException
  const resFallbackEnoent = hostGuard.spawnPersistentGuardDaemon({
    stateDir: stateDirMissingNode,
    nodePath: 'ag-nonexistent-node-bin-2413-guard-test',
    skipRuntimeSync: true,
    useWmi: false
  });
  assert.equal(resFallbackEnoent.ok, false, 'spawn 不存在命令时必须返回 ok: false');
  assert.equal(resFallbackEnoent.pid, null);

  await new Promise(resolve => setTimeout(resolve, 80));
  assert.equal(uncaughtErrors.length, 0, `spawn ENOENT 不得击穿主进程 uncaughtException，实际捕获: ${uncaughtErrors.map(e => e?.message).join('; ')}`);

  // 6D. native-plugin-installer.js 延迟恢复 spawn 同样具备 try/catch 与 child.on('error') 防护
  const npiSrc = fs.readFileSync(path.join(ROOT_DIR, 'lib/native-plugin-installer.js'), 'utf8');
  assert.match(
    npiSrc,
    /try\s*\{\s*child\s*=\s*spawn\(nodeBin,[\s\S]*?child\.on\('error',\s*\(\)\s*=>\s*\{\}\);/,
    'native-plugin-installer.js 必须对 spawn(nodeBin, ...) 使用 try/catch 并绑定 child.on("error")'
  );
});

test('7. 隔离测试启动门禁：meter-main.js 启动自愈检查 !isIsolatedTestPath(getStateDir()) 且 ensureHostGuardSelfHealOnStartup 跳过隔离环境', async (t) => {
  const os = require('node:os');
  const hostGuard = require('../lib/host-guard');
  const mainSrc = fs.readFileSync(path.join(ROOT_DIR, 'lib/meter-main.js'), 'utf8');

  assert.match(
    mainSrc,
    /const\s*\{[^}]*\bgetStateDir\b[^}]*\bisIsolatedTestPath\b[^}]*\}\s*=\s*require\('\.\/asar-engine'\);/,
    'lib/meter-main.js 必须从 ./asar-engine 导入 isIsolatedTestPath'
  );
  assert.match(
    mainSrc,
    /if\s*\([\s\S]*?typeof app\.whenReady === 'function'[\s\S]*?!isIsolatedTestPath\(getStateDir\(\)\)[\s\S]*?\)\s*\{\s*Promise\.resolve\(app\.whenReady\(\)\)/,
    'lib/meter-main.js 启动自愈门禁必须校验 !isIsolatedTestPath(getStateDir())'
  );

  const isoRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-isolated-selfheal-gate-'));
  t.after(() => fs.rmSync(isoRoot, { recursive: true, force: true }));
  const isoStateDir = path.join(isoRoot, 'state');
  fs.mkdirSync(isoStateDir, { recursive: true });

  const prevStateEnv = process.env.AG_METER_STATE_DIR;
  process.env.AG_METER_STATE_DIR = isoStateDir;
  try {
    const res = await hostGuard.ensureHostGuardSelfHealOnStartup({ platform: 'win32' });
    assert.equal(res.ok, true);
    assert.equal(res.action, 'skipped_isolated_test', '通过 AG_METER_STATE_DIR 注入隔离临时目录时必须跳过启动自愈');
    assert.equal(path.resolve(res.stateDir), path.resolve(isoStateDir));
  } finally {
    if (prevStateEnv === undefined) delete process.env.AG_METER_STATE_DIR;
    else process.env.AG_METER_STATE_DIR = prevStateEnv;
  }
});

test('8. 外观模式设置同步左上角三态开关与守护错误多语种本地化回归校验', () => {
  const colorsSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/renderer/colors.js'), 'utf8');
  assert.match(
    colorsSrc,
    /function syncMenuBarThemeSwitchNow\([\s\S]*?menuBarThemeSwitch\.sync\?\.\(targetMode,\s*eff\);[\s\S]*?menuBarThemeSwitch\.refreshPalette\?\.\(true,\s*eff\);/,
    'colors.js 必须通过 syncMenuBarThemeSwitchNow 同步 menuBarThemeSwitch.sync 与 refreshPalette'
  );
  assert.match(
    colorsSrc,
    /function scheduleMenuBarThemeSwitchPostSync\([\s\S]*?requestAnimationFrame\(run\)[\s\S]*?setTimeout\(run,\s*80\)/,
    'colors.js 必须在宿主换肤后安排 rAF 与 80ms 二次校准'
  );
  assert.match(
    colorsSrc,
    /applyTheme\(\{\s*deferHeavy\s*\}\);\s*if\s*\(source !== 'menubar'\)\s*\{\s*syncMenuBarThemeSwitchNow\(\);/,
    'setPluginThemeMode 非 menubar 来源必须在 applyTheme 后同帧同步左上角三态开关'
  );
  assert.match(
    colorsSrc,
    /function applyTheme\(opts = \{\}\)[\s\S]*?menuBarThemeSwitch\.sync\?\.\(targetMode,\s*activeTheme\);[\s\S]*?menuBarThemeSwitch\.refreshPalette\?\.\(true,\s*activeTheme\);/,
    'applyTheme 必须同步调用 menuBarThemeSwitch.sync 与 refreshPalette'
  );

  const i18nSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/renderer/i18n.js'), 'utf8');
  assert.match(
    i18nSrc,
    /'未找到常驻守护运行组件，请重新执行一次插件安装':\s*\{\s*'zh-TW':\s*'[^']+',\s*en:\s*'[^']+'\s*\}/,
    'i18n.js BACKEND_EXACT_TRANSLATIONS 必须包含 guard_runtime_cli_missing 对应中文的 zh-TW 与 en 翻译'
  );
  assert.match(
    i18nSrc,
    /'未找到常驻守护所需的独立 Node 运行时':\s*\{\s*'zh-TW':\s*'[^']+',\s*en:\s*'[^']+'\s*\}/,
    'i18n.js BACKEND_EXACT_TRANSLATIONS 必须包含 guard_node_missing 对应中文的 zh-TW 与 en 翻译'
  );
});
