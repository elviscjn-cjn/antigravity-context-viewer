'use strict';
process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT_DIR = path.resolve(__dirname, '..');
const { createI18nEngine } = require('../i18n/i18n-runtime');

function makeDomNode(tag, opts = {}) {
  const attrs = new Map(Object.entries(opts.attrs || {}));
  const el = {
    nodeType: 1,
    tagName: tag.toUpperCase(),
    id: opts.id || '',
    className: opts.className || '',
    isContentEditable: Boolean(opts.isContentEditable),
    parentElement: null,
    parentNode: null,
    firstChild: null,
    lastChild: null,
    nextSibling: null,
    previousSibling: null,
    childNodes: [],
    children: [],
    style: {},
    hasAttribute: (k) => attrs.has(k),
    getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
    setAttribute: (k, v) => attrs.set(k, String(v)),
    querySelector: (sel) => {
      const mTid = String(sel || '').match(/^\[data-testid="([^"]+)"\]$/);
      const stack = [...el.children];
      while (stack.length) {
        const c = stack.shift();
        if (mTid && c.getAttribute('data-testid') === mTid[1]) return c;
        stack.push(...c.children);
      }
      return null;
    },
    querySelectorAll: () => [],
    get textContent() {
      return this.childNodes.map((n) => (n.nodeType === 3 ? n.nodeValue : n.textContent)).join('');
    },
    closest(selList) {
      const sels = String(selList || '').split(',').map((s) => s.trim()).filter(Boolean);
      let cur = this;
      while (cur && cur.nodeType === 1) {
        for (const s of sels) {
          if (s.startsWith('#') && cur.id === s.slice(1)) return cur;
          if (s.startsWith('.') && (cur.className || '').split(/\s+/).includes(s.slice(1))) return cur;
          const mPref = s.match(/^\[([^=\]]+)\^="([^"]*)"\]$/);
          if (mPref) {
            const v = cur.getAttribute(mPref[1]);
            if (v && v.startsWith(mPref[2])) return cur;
            continue;
          }
          const mAttr = s.match(/^([a-z]+)?\[([^=\]]+)(?:="([^"]*)")?\]$/i);
          if (mAttr) {
            const [, tg, at, vl] = mAttr;
            if ((!tg || cur.tagName === tg.toUpperCase()) && cur.hasAttribute(at)) {
              if (vl === undefined || cur.getAttribute(at) === vl) return cur;
            }
            continue;
          }
          if (/^[a-z]+$/i.test(s) && cur.tagName === s.toUpperCase()) return cur;
        }
        cur = cur.parentElement;
      }
      return null;
    }
  };
  return el;
}

function appendChild(parent, child) {
  child.parentElement = parent;
  child.parentNode = parent;
  child.previousSibling = parent.lastChild;
  child.nextSibling = null;
  if (parent.lastChild) parent.lastChild.nextSibling = child;
  else parent.firstChild = child;
  parent.lastChild = child;
  parent.childNodes.push(child);
  if (child.nodeType === 1) parent.children.push(child);
  return child;
}

function makeText(val) {
  return {
    nodeType: 3,
    nodeValue: val,
    parentElement: null,
    parentNode: null,
    previousSibling: null,
    nextSibling: null,
    get textContent() { return this.nodeValue; }
  };
}

test('2.39 汉化 1: 上游 v2.39.0 增量合并、保留定制与 2.38 词条、保留署名与 MIT、双份文件一致', () => {
  const rootDictRaw = fs.readFileSync(path.join(ROOT_DIR, 'i18n', 'zh-CN.json'), 'utf8');
  const srcDictRaw = fs.readFileSync(path.join(ROOT_DIR, 'src', 'i18n', 'zh-CN.json'), 'utf8');
  assert.equal(rootDictRaw, srcDictRaw, 'i18n/zh-CN.json 与 src/i18n/zh-CN.json 必须逐字节一致');

  const rootRtRaw = fs.readFileSync(path.join(ROOT_DIR, 'i18n', 'i18n-runtime.js'), 'utf8');
  const srcRtRaw = fs.readFileSync(path.join(ROOT_DIR, 'src', 'i18n', 'i18n-runtime.js'), 'utf8');
  assert.equal(rootRtRaw, srcRtRaw, 'i18n/i18n-runtime.js 与 src/i18n/i18n-runtime.js 必须逐字节一致');

  const dict = JSON.parse(rootDictRaw);
  assert.equal(dict.meta.upstreamReleaseVersion, '2.39.0');
  assert.equal(dict.meta.license, 'MIT');
  assert.ok(Array.isArray(dict.meta.copyright) && dict.meta.copyright.some((c) => c.includes('aabbWei')));
  assert.ok(Object.keys(dict.exact).length >= 8000, '增量合并后应同时保留原词条与合入 2.39.0 新增词条');

  const engine = createI18nEngine(dict);
  // 2.39.0 新增静态词条
  assert.equal(engine.translate('Fork in Current Folder'), '在当前文件夹中派生');
  assert.equal(engine.translate('Fork in New Git Worktree'), '在新的 Git 工作树中派生');
  assert.equal(engine.translate('API Keys'), 'API 密钥');
  assert.equal(engine.translate('5-hour usage limit reached'), '已达到 5 小时用量上限');
  assert.equal(engine.translate('Gemini 5-hour and 7-day limits'), 'Gemini 5 小时与 7 天限额');
  assert.equal(engine.translate('Locked while grouped by Status'), '按状态分组时已锁定');

  // 2.39.0 新增动态规则
  assert.equal(
    engine.translate('Your 5-hour usage limit has been reached. It will refresh on Dec 9, 2026.'),
    '您的 5 小时用量上限已达，将于 Dec 9, 2026 刷新。'
  );
  assert.equal(engine.translate('No settings match “proxy”'), '未找到与“proxy”匹配的设置。');
  assert.equal(engine.translate('12 results'), '12 条结果');
  assert.equal(engine.translate('Show in Sidebar (3/5)'), '在侧边栏中显示 (3/5)');

  // 保留既有定制译法与 2.38.0 词条
  assert.equal(engine.translate('Customizations'), '自定义扩展');
  assert.equal(engine.translate('Marketplace'), '插件市场');
  assert.equal(engine.translate('Request Review'), '请求审查');
  assert.equal(engine.translate('Customize Sidebar'), '自定义侧边栏');
});

test('2.39 汉化 2: fastpick 搜索高亮、文件名、CSS 变量、会话标题、分支名及插件元素绝不被误译', () => {
  const dict = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'i18n', 'zh-CN.json'), 'utf8'));
  const rtSrc = fs.readFileSync(path.join(ROOT_DIR, 'i18n', 'i18n-runtime.js'), 'utf8');

  const body = makeDomNode('body');
  const fakeDoc = {
    body,
    documentElement: body,
    readyState: 'complete',
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: () => {}
  };
  const sb = {
    window: null,
    document: fakeDoc,
    NodeFilter: { SHOW_TEXT: 4, SHOW_ELEMENT: 1 },
    MutationObserver: class { observe() {} disconnect() {} },
    setTimeout: () => 0,
    clearTimeout: () => {},
    console
  };
  sb.window = sb;
  sb.globalThis = sb;
  sb.__AGY_I18N_CONFIG__ = { enabled: true, language: 'zh-CN', brandTitle: 'english' };
  sb.__AGY_I18N_DATA__ = dict;
  vm.runInNewContext(rtSrc, sb);

  // 1) fastpick 搜索结果中的高亮切片: context-settings-ui.js 与 --ag-settings-angle
  const fpRoot = appendChild(body, makeDomNode('div', { attrs: { 'data-testid': 'fastpick' } }));
  const fpConvItem = appendChild(fpRoot, makeDomNode('div', { attrs: { 'data-testid': 'fastpick-item-afedfbcd-ca86-4126-9e0d-4c02203edf77' } }));
  appendChild(fpConvItem, makeDomNode('span', { attrs: { 'data-testid': 'palette-conversation-icon' } }));
  const fpSnippet = appendChild(fpConvItem, makeDomNode('div'));
  appendChild(fpSnippet, makeText('context-'));
  const hlFile = appendChild(fpSnippet, makeDomNode('span', { attrs: { 'data-testid': 'fuzzy-match-highlight' } }));
  appendChild(hlFile, makeText('settings'));
  appendChild(fpSnippet, makeText('-ui.js & --ag-'));
  const hlCss = appendChild(fpSnippet, makeDomNode('span', { attrs: { 'data-testid': 'fuzzy-match-highlight' } }));
  appendChild(hlCss, makeText('settings'));
  appendChild(fpSnippet, makeText('-angle & '));
  const hlIdent = appendChild(fpSnippet, makeDomNode('span', { attrs: { 'data-testid': 'fuzzy-match-highlight' } }));
  appendChild(hlIdent, makeText('settings'));
  appendChild(fpSnippet, makeText('Res'));

  // 2) 非 fastpick 场景下的独立内联标识符切片也不可被误译
  const inlineHolder = appendChild(body, makeDomNode('div'));
  appendChild(inlineHolder, makeText('--ag-'));
  const inlineSeg = appendChild(inlineHolder, makeDomNode('span'));
  appendChild(inlineSeg, makeText('settings'));
  appendChild(inlineHolder, makeText('-angle'));

  // 3) 2.39.0 新增受保护用户内容 testid: 分组标题、分支名、终端 cwd
  const grpHeader = appendChild(body, makeDomNode('div', { attrs: { 'data-testid': 'conversation-group-header' } }));
  appendChild(grpHeader, makeText('Settings'));
  const branchOpt = appendChild(body, makeDomNode('div', { attrs: { 'data-testid': 'branch-option' } }));
  appendChild(branchOpt, makeText('Settings'));
  const termCwd = appendChild(body, makeDomNode('div', { attrs: { 'data-testid': 'terminal-cwd-1' } }));
  appendChild(termCwd, makeText('Settings'));

  // 4) 插件元素继续跳过
  const pluginBox = appendChild(body, makeDomNode('div', { id: 'ag-context-meter', attrs: { 'data-ag-plugin-i18n': 'true' } }));
  const pluginLabel = appendChild(pluginBox, makeDomNode('span'));
  appendChild(pluginLabel, makeText('Settings'));

  // 5) 正常 2.39.0 宿主 UI 正常翻译
  const hostBtn = appendChild(body, makeDomNode('button', { attrs: { 'data-testid': 'permissions-preset-option-default' } }));
  appendChild(hostBtn, makeText('Request Review'));
  const hostLimit = appendChild(body, makeDomNode('div'));
  appendChild(hostLimit, makeText('5-hour usage limit reached'));

  sb.__AGY_RUN_FULL_SCAN__();

  assert.equal(fpSnippet.textContent, 'context-settings-ui.js & --ag-settings-angle & settingsRes', 'fastpick 搜索高亮文件名与代码变量绝不可被翻成中文');
  assert.equal(inlineHolder.textContent, '--ag-settings-angle', '内联 CSS 变量切片绝不可被翻成中文');
  assert.equal(grpHeader.textContent, 'Settings', '自定义分组名不可被翻译');
  assert.equal(branchOpt.textContent, 'Settings', 'Git 分支名不可被翻译');
  assert.equal(termCwd.textContent, 'Settings', '终端工作目录不可被翻译');
  assert.equal(pluginLabel.textContent, 'Settings', '插件自有元素必须跳过不翻译');
  assert.equal(hostBtn.textContent, '请求审查', '2.39.0 宿主权限菜单项必须正常翻译');
  assert.equal(hostLimit.textContent, '已达到 5 小时用量上限', '2.39.0 5 小时限额提示必须正常翻译');
});
