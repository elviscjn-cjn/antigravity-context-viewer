'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

/**
 * 极简 DOM 元素桩，支持 initContextSettingsUI / renderContextSettingsUI 所需的全部选择器与事件链路
 */
function createDomNode(tag, attrs = {}) {
  const listeners = new Map();
  const attrMap = new Map(Object.entries(attrs));
  const classSet = new Set(String(attrs.class || '').split(/\s+/).filter(Boolean));
  const node = {
    tagName: String(tag || 'div').toUpperCase(),
    id: attrs.id || '',
    children: [],
    parentNode: null,
    dataset: {},
    style: {
      setProperty(k, v) { this[k] = v; },
      removeProperty(k) { delete this[k]; }
    },
    textContent: '',
    value: attrs.value !== undefined ? String(attrs.value) : '',
    hidden: Object.prototype.hasOwnProperty.call(attrs, 'hidden'),
    disabled: Object.prototype.hasOwnProperty.call(attrs, 'disabled'),
    classList: {
      add(...cls) { cls.forEach((c) => classSet.add(c)); },
      remove(...cls) { cls.forEach((c) => classSet.delete(c)); },
      toggle(c, force) {
        const next = force === undefined ? !classSet.has(c) : Boolean(force);
        if (next) classSet.add(c);
        else classSet.delete(c);
        return next;
      },
      contains(c) { return classSet.has(c); }
    },
    appendChild(child) {
      child.parentNode = node;
      node.children.push(child);
      return child;
    },
    getAttribute(k) {
      if (k === 'id') return node.id || null;
      if (k === 'class') return Array.from(classSet).join(' ');
      return attrMap.has(k) ? attrMap.get(k) : null;
    },
    setAttribute(k, v) {
      const s = String(v);
      attrMap.set(k, s);
      if (k === 'id') node.id = s;
      if (k === 'class') {
        classSet.clear();
        s.split(/\s+/).filter(Boolean).forEach((c) => classSet.add(c));
      }
      if (k === 'hidden') node.hidden = true;
    },
    removeAttribute(k) {
      attrMap.delete(k);
      if (k === 'hidden') node.hidden = false;
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    dispatch(type, extra = {}) {
      let stopped = false;
      const ev = {
        type,
        target: node,
        currentTarget: node,
        stopPropagation() { stopped = true; },
        preventDefault() {},
        ...extra
      };
      let cur = node;
      while (cur) {
        const fns = cur._listeners?.get(type) || [];
        for (const fn of fns) fn(ev);
        if (stopped) break;
        cur = cur.parentNode;
      }
    },
    closest(selector) {
      let cur = node;
      while (cur) {
        if (matchesSelector(cur, selector)) return cur;
        cur = cur.parentNode;
      }
      return null;
    },
    contains(target) {
      let cur = target;
      while (cur) {
        if (cur === node) return true;
        cur = cur.parentNode;
      }
      return false;
    },
    querySelectorAll(sel) {
      const out = [];
      const walk = (cur) => {
        for (const ch of cur.children) {
          if (matchesSelector(ch, sel)) out.push(ch);
          walk(ch);
        }
      };
      walk(node);
      return out;
    },
    querySelector(sel) { return node.querySelectorAll(sel)[0] || null; },
    getElementById(id) { return node.querySelector('#' + id); },
    _listeners: listeners
  };
  return node;
}

function matchesSimple(el, part) {
  const s = part.trim();
  if (!s) return false;
  if (s.startsWith('#')) return el.id === s.slice(1);
  if (s.startsWith('.')) return el.classList.contains(s.slice(1));
  const tagAttrMatch = /^([a-zA-Z0-9_-]+)?\[([^\]=]+)(?:="([^"]*)")?\]$/.exec(s);
  if (tagAttrMatch) {
    const [, tag, attr, val] = tagAttrMatch;
    if (tag && el.tagName !== tag.toUpperCase()) return false;
    const actual = el.getAttribute(attr);
    if (val !== undefined) return actual === val;
    return actual !== null;
  }
  return el.tagName === s.toUpperCase();
}

function matchesSelector(el, selector) {
  return String(selector).split(',').some((s) => matchesSimple(el, s));
}

/**
 * 从真实 buildTypingPredictionSettingsHtml / buildDynamicBgSettingsHtml 解析出可交互 DOM 树
 */
function parseHtmlFragment(html) {
  const shadowHost = createDomNode('#shadow-root');
  const container = createDomNode('section', { id: 'ag-ns-root' });
  shadowHost.appendChild(container);
  const stack = [container];
  const voidTags = new Set(['input', 'path', 'br', 'hr', 'img']);
  const tagRe = /<\/?([a-zA-Z][a-zA-Z0-9-]*)([^>]*?)(\/?)>/g;
  let m;
  while ((m = tagRe.exec(html)) !== null) {
    const raw = m[0];
    const tag = m[1].toLowerCase();
    const attrStr = m[2] || '';
    const selfClosing = m[3] === '/' || voidTags.has(tag);
    if (raw.startsWith('</')) {
      if (stack.length > 1) stack.pop();
      continue;
    }
    const attrs = {};
    const attrRe = /([a-zA-Z0-9_:-]+)(?:\s*=\s*"([^"]*)")?/g;
    let am;
    while ((am = attrRe.exec(attrStr)) !== null) {
      attrs[am[1]] = am[2] !== undefined ? am[2] : '';
    }
    const el = createDomNode(tag, attrs);
    stack[stack.length - 1].appendChild(el);
    if (!selfClosing) stack.push(el);
  }
  return shadowHost;
}

function loadContextSettingsUiModule() {
  const tfxMod = require('../src/renderer/typing-prediction-fx.js');
  const dbgMod = require('../src/renderer/dynamic-bg.js');
  const srcPath = path.join(__dirname, '..', 'src', 'renderer', 'context-settings-ui.js');
  const code = fs.readFileSync(srcPath, 'utf8');
  const sandbox = {
    console,
    setTimeout,
    clearTimeout,
    globalThis: null,
    window: {},
    AGTypingPredictionFx: tfxMod,
    AGDynamicBg: dbgMod,
    module: { exports: {} },
    exports: {},
    require
  };
  sandbox.globalThis = sandbox;
  sandbox.window = sandbox;
  vm.runInNewContext(
    code + '\n;module.exports = { buildNativeSettingsPageCss, buildNativeSettingsPageHtml, initContextSettingsUI, renderContextSettingsUI };',
    sandbox,
    { filename: srcPath }
  );
  return { uiMod: sandbox.module.exports, tfxMod, dbgMod };
}

test('外观与语言设置页：通过 host-settings 真实 onChange/onAction 回调链路操作打字预测光效与动态光学背景不抛 ReferenceError 且状态回写完整', () => {
  const { uiMod, tfxMod, dbgMod } = loadContextSettingsUiModule();

  // 校验 CSS 显式加固 .ag-ns-collapse-body[hidden] 隐藏优先级
  const css = uiMod.buildNativeSettingsPageCss();
  assert.match(css, /\.ag-ns-collapse-body\[hidden\]\s*\{\s*display:\s*none\s*!important;\s*\}/);

  // 用真实生成的两块面板 HTML 构建设置页 DOM 树
  const html = tfxMod.buildTypingPredictionSettingsHtml() + dbgMod.buildDynamicBgSettingsHtml();
  const root = parseHtmlFragment(html);

  let tfxCfg = tfxMod.normalizeTypingPredictionFxConfig({ enabled: true, predictEnabled: true });
  let dbgCfg = dbgMod.createDefaultDynamicBgConfig();
  const changeLog = [];
  const actionLog = [];

  const rerender = () => {
    uiMod.renderContextSettingsUI(root, {
      lang: 'zh-CN',
      settings: {
        typingPredictionFx: { ...tfxCfg },
        dynamicBg: { ...dbgCfg }
      },
      colors: {},
      status: {}
    });
  };

  // 严格模拟 host-settings.js 的真实挂载回调：只传 onChange 与 onAction，不传专用 onTypingPredictionFxChange / onDynamicBgChange
  uiMod.initContextSettingsUI(root, {
    onChange(key, value) {
      changeLog.push({ key, value });
      if (key === 'typingPredictionFxPatch') {
        tfxCfg = tfxMod.normalizeTypingPredictionFxConfig({ ...tfxCfg, ...value });
        rerender();
      } else if (key === 'dynamicBgPatch') {
        dbgCfg = dbgMod.normalizeDynamicBgConfig({ ...dbgCfg, ...value });
        rerender();
      }
    },
    onAction(actionName, payload) {
      actionLog.push({ actionName, payload });
      if (actionName === 'resetTypingPredictionFx') {
        tfxCfg = { ...tfxMod.createDefaultTypingPredictionFxConfig(), enabled: tfxCfg.enabled };
        rerender();
      } else if (actionName === 'resetDynamicBg') {
        const keepEnabled = dbgCfg.dynamicBgEnabled;
        dbgCfg = { ...dbgMod.createDefaultDynamicBgConfig(), dynamicBgEnabled: keepEnabled };
        rerender();
      }
    }
  });

  rerender();

  // 1. 打字预测光效：切换触发模式、切换色板、展开/收起高级抽屉、调滑块、恢复默认、开关总开关
  root.getElementById('ag-tfx-trigger-prediction-only').dispatch('click');
  assert.equal(tfxCfg.triggerMode, 'prediction-only');
  assert.equal(root.getElementById('ag-tfx-trigger-prediction-only').getAttribute('aria-checked'), 'true');

  root.getElementById('ag-tfx-pal-google').dispatch('click');
  assert.equal(tfxCfg.palette, 'google');
  assert.equal(root.getElementById('ag-tfx-pal-google').classList.contains('is-active'), true);

  const tfxAdvBtn = root.getElementById('ag-tfx-toggle-advanced');
  const tfxAdvBody = root.getElementById('ag-tfx-advanced-body');
  assert.equal(tfxAdvBody.hidden, true);
  tfxAdvBtn.dispatch('click');
  assert.equal(tfxAdvBody.hidden, false);
  assert.equal(tfxAdvBtn.getAttribute('aria-expanded'), 'true');

  const tfxRange = root.getElementById('ag-tfx-sl-beamRange');
  tfxRange.value = '340';
  tfxRange.dispatch('input');
  assert.equal(tfxCfg.beamRange, 340);
  assert.equal(root.getElementById('ag-tfx-val-beamRange').textContent, '340px');

  root.getElementById('ag-tfx-btn-reset').dispatch('click');
  assert.equal(tfxCfg.beamRange, tfxMod.TYPING_PREDICTION_FX_DEFAULTS.beamRange);
  assert.equal(actionLog.some((a) => a.actionName === 'resetTypingPredictionFx'), true);

  root.getElementById('ag-tfx-sw-enabled').dispatch('click');
  assert.equal(tfxCfg.enabled, false);
  assert.equal(root.getElementById('ag-tfx-pal-google').disabled, true);
  root.getElementById('ag-tfx-sw-enabled').dispatch('click');
  assert.equal(tfxCfg.enabled, true);
  assert.equal(root.getElementById('ag-tfx-pal-google').disabled, false);

  // 收起抽屉
  tfxAdvBtn.dispatch('click');
  assert.equal(tfxAdvBody.hidden, true);
  assert.equal(tfxAdvBtn.getAttribute('aria-expanded'), 'false');

  // 2. 动态光学背景：默认关闭时迎接界面彩色 Logo 独立可用，从属子控件锁死；开启总开关后全部解锁可点可拖
  assert.equal(dbgCfg.dynamicBgEnabled, false);
  assert.equal(root.getElementById('ag-dbg-sw-dynamicBgColorLogo').disabled, false);
  assert.equal(root.getElementById('ag-dbg-scope-full').disabled, true);

  root.getElementById('ag-dbg-sw-dynamicBgEnabled').dispatch('click');
  assert.equal(dbgCfg.dynamicBgEnabled, true);
  assert.equal(root.getElementById('ag-dbg-sw-dynamicBgColorLogo').disabled, false);
  assert.equal(root.getElementById('ag-dbg-scope-full').disabled, false);

  root.getElementById('ag-dbg-sw-dynamicBgColorLogo').dispatch('click');
  assert.equal(dbgCfg.dynamicBgColorLogo, false);

  root.getElementById('ag-dbg-scope-full').dispatch('click');
  assert.equal(dbgCfg.dynamicBgScope, 'full');
  assert.equal(root.getElementById('ag-dbg-scope-full').classList.contains('is-active'), true);

  root.getElementById('ag-dbg-spread-wide').dispatch('click');
  assert.equal(dbgCfg.dynamicBgSpread, 'wide');

  const dbgAdvBtn = root.getElementById('ag-dbg-toggle-advanced');
  const dbgAdvBody = root.getElementById('ag-dbg-advanced-body');
  assert.equal(dbgAdvBody.hidden, true);
  dbgAdvBtn.dispatch('click');
  assert.equal(dbgAdvBody.hidden, false);
  assert.equal(dbgAdvBtn.getAttribute('aria-expanded'), 'true');

  const dbgIntensity = root.getElementById('ag-dbg-sl-dynamicBgIntensity');
  dbgIntensity.value = '1.35';
  dbgIntensity.dispatch('input');
  assert.equal(dbgCfg.dynamicBgIntensity, 1.35);
  assert.equal(root.getElementById('ag-dbg-val-dynamicBgIntensity').textContent, '1.35x');

  root.getElementById('ag-dbg-btn-reset').dispatch('click');
  assert.equal(dbgCfg.dynamicBgIntensity, dbgMod.DYNAMIC_BG_DEFAULTS.dynamicBgIntensity);
  assert.equal(dbgCfg.dynamicBgEnabled, true, '重置光学参数时应保留总开关开启状态');
  assert.equal(actionLog.some((a) => a.actionName === 'resetDynamicBg'), true);

  dbgAdvBtn.dispatch('click');
  assert.equal(dbgAdvBody.hidden, true);

  assert.ok(changeLog.some((c) => c.key === 'typingPredictionFxPatch'));
  assert.ok(changeLog.some((c) => c.key === 'dynamicBgPatch'));
});
