'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const portalMod = require('../src/renderer/quick-issue-pr-portal.js');
const compactMod = require('../src/renderer/compact-right-pane.js');
const settingsUi = require('../src/renderer/context-settings-ui.js');
const starBadgeUi = require('../src/renderer/star-founder-badge.js');
const { PANEL_LANGUAGES } = require('../scripts/check-locales.js');

const REQUIRED_QUICK_PORTAL_KEYS = [
  'quickPortal.issuePill',
  'quickPortal.issueShort',
  'quickPortal.issueTooltip',
  'quickPortal.prPill',
  'quickPortal.prShort',
  'quickPortal.prTooltip',
  'quickPortal.prCompareLink',
  'quickPortal.prCompareTooltip',
  'quickPortal.settings.title',
  'quickPortal.settings.desc',
  'quickPortal.settings.issueBtn',
  'quickPortal.settings.prBtn',
  'quickPortal.settings.guestbookBtn',
  'quickPortal.settings.guestbookTooltip',
  'quickPortal.settings.copyAiPromptBtn',
  'quickPortal.settings.copyAiPromptTooltip',
  'quickPortal.settings.copied',
  'quickPortal.settings.copyFailed',
  'quickPortal.issueBodyHeading',
  'quickPortal.aiPrPrompt'
];

function loadI18nRuntime() {
  const i18nSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'i18n.js'), 'utf8');
  const localesDir = path.join(ROOT, 'src', 'renderer', 'locales');
  const bundles = {};
  for (const lf of fs.readdirSync(localesDir).filter((f) => f.endsWith('.json')).sort()) {
    bundles[lf.slice(0, -5)] = JSON.parse(fs.readFileSync(path.join(localesDir, lf), 'utf8'));
  }
  const ctx = vm.createContext({
    console, Intl, URL, Date, Math, JSON, Object, Array, Map, Set, RegExp, String, Number, Boolean
  });
  ctx.globalThis = ctx;
  ctx.window = ctx;
  vm.runInContext(
    i18nSrc.replace('/* @INSERT_PANEL_LOCALES */ {}', () => JSON.stringify(bundles))
      + '\nglobalThis.__tForLang = tForLang;\nglobalThis.__PANEL_I18N = PANEL_I18N;',
    ctx
  );
  return {
    tForLang: (lang, key, vars) => ctx.__tForLang(lang, key, vars),
    makeT: (lang) => (key, vars) => ctx.__tForLang(lang, key, vars),
    panelI18n: ctx.__PANEL_I18N,
    bundles
  };
}

function createMiniDom() {
  const doc = {
    hidden: false,
    elementsById: new Map(),
    head: null,
    body: null,
    createElement(tag) {
      const attrs = new Map();
      const classes = new Set();
      const listeners = new Map();
      const el = {
        nodeType: 1,
        tagName: String(tag || 'DIV').toUpperCase(),
        ownerDocument: doc,
        parentElement: null,
        children: [],
        hidden: false,
        disabled: false,
        value: '',
        title: '',
        type: '',
        style: {},
        _rect: { left: 0, top: 0, width: 640, height: 480 },
        _textContent: '',
        get isConnected() {
          let cur = el;
          while (cur) {
            if (cur === doc.body || cur === doc.head) return true;
            cur = cur.parentElement;
          }
          return false;
        },
        get id() { return attrs.get('id') || ''; },
        set id(v) {
          const prev = attrs.get('id');
          if (prev && doc.elementsById.get(prev) === el) doc.elementsById.delete(prev);
          attrs.set('id', String(v || ''));
          if (v) doc.elementsById.set(String(v), el);
        },
        get className() { return Array.from(classes).join(' '); },
        set className(v) {
          classes.clear();
          String(v || '').split(/\s+/).filter(Boolean).forEach((c) => classes.add(c));
        },
        classList: {
          add(...cs) { cs.forEach((c) => classes.add(c)); },
          remove(...cs) { cs.forEach((c) => classes.delete(c)); },
          contains(c) { return classes.has(c); },
          toggle(c, force) {
            if (force === undefined) {
              if (classes.has(c)) { classes.delete(c); return false; }
              classes.add(c); return true;
            }
            if (force) classes.add(c); else classes.delete(c);
            return Boolean(force);
          }
        },
        get textContent() {
          if (!el.children.length) return el._textContent;
          return el._textContent + el.children.map((c) => c.textContent).join('');
        },
        set textContent(v) {
          el._textContent = String(v ?? '');
          el.children = [];
        },
        get innerHTML() { return el._innerHTML || ''; },
        set innerHTML(v) {
          el._innerHTML = String(v ?? '');
          el.children = [];
          el._textContent = '';
        },
        get nextSibling() {
          if (!el.parentElement) return null;
          const idx = el.parentElement.children.indexOf(el);
          return idx >= 0 ? (el.parentElement.children[idx + 1] || null) : null;
        },
        get lastElementChild() {
          return el.children.length ? el.children[el.children.length - 1] : null;
        },
        getBoundingClientRect() {
          return el.hidden ? { left: 0, top: 0, width: 0, height: 0 } : el._rect;
        },
        getClientRects() {
          return el.hidden ? [] : [el._rect];
        },
        setAttribute(k, v) {
          attrs.set(String(k), String(v));
          if (k === 'id' && v) doc.elementsById.set(String(v), el);
        },
        getAttribute(k) { return attrs.has(String(k)) ? attrs.get(String(k)) : null; },
        hasAttribute(k) { return attrs.has(String(k)); },
        removeAttribute(k) { attrs.delete(String(k)); },
        appendChild(child) {
          if (!child) return child;
          if (child._isFrag) {
            for (const c of child.children.slice()) el.appendChild(c);
            return child;
          }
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
        replaceChildren(...nodes) {
          for (const c of el.children) c.parentElement = null;
          el.children = [];
          for (const n of nodes) el.appendChild(n);
        },
        remove() {
          if (!el.parentElement) return;
          const idx = el.parentElement.children.indexOf(el);
          if (idx >= 0) el.parentElement.children.splice(idx, 1);
          el.parentElement = null;
        },
        addEventListener(ev, fn) {
          if (!listeners.has(ev)) listeners.set(ev, []);
          listeners.get(ev).push(fn);
        },
        removeEventListener(ev, fn) {
          const list = listeners.get(ev);
          if (!list) return;
          const idx = list.indexOf(fn);
          if (idx >= 0) list.splice(idx, 1);
        },
        click() {
          if (el.disabled) return;
          const fns = listeners.get('click') || [];
          fns.forEach((fn) => fn({ target: el, stopPropagation() {}, preventDefault() {} }));
        },
        querySelectorAll(sel) {
          const all = [];
          const walk = (n) => {
            for (const c of n.children || []) {
              all.push(c);
              walk(c);
            }
          };
          walk(el);
          const matchSimple = (node, s) => {
            if (!s) return false;
            if (s.startsWith('#')) return node.id === s.slice(1);
            if (s.startsWith('.')) {
              const clsList = s.split('.').filter(Boolean);
              return clsList.every((c) => node.classList.contains(c));
            }
            const attrMatch = s.match(/^\[([^=\]]+)="([^"]*)"\]$/);
            if (attrMatch) return node.getAttribute(attrMatch[1]) === attrMatch[2];
            if (/^[a-zA-Z]+$/.test(s)) return node.tagName === s.toUpperCase();
            return false;
          };
          const parts = String(sel || '').trim().split(/\s+/).filter(Boolean);
          if (!parts.length) return [];
          const leaf = parts[parts.length - 1];
          const ancestors = parts.slice(0, -1);
          return all.filter((n) => {
            if (!matchSimple(n, leaf)) return false;
            if (!ancestors.length) return true;
            let ancIdx = ancestors.length - 1;
            let cur = n.parentElement;
            while (cur && ancIdx >= 0) {
              if (matchSimple(cur, ancestors[ancIdx])) ancIdx -= 1;
              cur = cur.parentElement;
            }
            return ancIdx < 0;
          });
        },
        querySelector(sel) {
          return el.querySelectorAll(sel)[0] || null;
        }
      };
      return el;
    },
    createElementNS(_ns, tag) {
      return doc.createElement(tag);
    },
    createDocumentFragment() {
      const frag = {
        _isFrag: true,
        children: [],
        appendChild(c) {
          if (!c) return c;
          frag.children.push(c);
          return c;
        }
      };
      return frag;
    },
    getElementById(id) {
      return doc.elementsById.get(id) || null;
    },
    querySelectorAll(sel) {
      return doc.body ? doc.body.querySelectorAll(sel) : [];
    },
    querySelector(sel) {
      return doc.querySelectorAll(sel)[0] || null;
    }
  };
  doc.head = doc.createElement('head');
  doc.body = doc.createElement('body');
  return doc;
}

function buildSettingsPortalMiniTree(doc) {
  const root = doc.createElement('div');
  const bar = doc.createElement('div');
  bar.id = 'ag-ns-quick-portal-bar';
  bar.setAttribute('data-testid', 'acv-quick-portal-settings');

  const title = doc.createElement('div');
  title.id = 'acv-settings-qp-title';
  const desc = doc.createElement('div');
  desc.id = 'acv-settings-qp-desc';

  const mkBtn = (btnId, testId, lblId) => {
    const btn = doc.createElement('button');
    btn.id = btnId;
    btn.setAttribute('data-testid', testId);
    const lbl = doc.createElement('span');
    lbl.id = lblId;
    btn.appendChild(lbl);
    return { btn, lbl };
  };

  const issue = mkBtn('acv-settings-quick-issue-btn', 'acv-quick-issue-btn', 'acv-settings-quick-issue-label');
  const pr = mkBtn('acv-settings-quick-pr-btn', 'acv-quick-pr-btn', 'acv-settings-quick-pr-label');
  const prCmp = mkBtn('acv-settings-pr-compare-btn', 'acv-quick-pr-compare-btn', 'acv-settings-pr-compare-label');
  const guestbook = mkBtn('acv-settings-guestbook-btn', 'acv-quick-guestbook-btn', 'acv-settings-guestbook-label');
  const copy = mkBtn('acv-settings-copy-ai-prompt-btn', 'acv-quick-copy-ai-prompt-btn', 'acv-settings-copy-ai-prompt-label');

  bar.appendChild(title);
  bar.appendChild(desc);
  bar.appendChild(issue.btn);
  bar.appendChild(pr.btn);
  bar.appendChild(prCmp.btn);
  bar.appendChild(guestbook.btn);
  bar.appendChild(copy.btn);
  root.appendChild(bar);
  root.getElementById = (id) => doc.getElementById(id);
  return { root, bar, title, desc, issue, pr, prCmp, guestbook, copy };
}

test('1. 完整工作台顶栏、精简右栏与设置页三处均正确渲染 acv-quick-issue-btn 与 acv-quick-pr-btn 且支持窄窗精简', () => {
  const i18n = loadI18nRuntime();
  const zhT = i18n.makeT('zh-CN');

  // === 位置 A：完整工作台顶栏 ===
  const docA = createMiniDom();
  const shadowA = docA.createElement('div');
  const panel = docA.createElement('section');
  panel.id = 'panel';
  panel._rect = { left: 0, top: 0, width: 680, height: 540 };
  const hdr = docA.createElement('div');
  hdr.className = 'panel-header-bar';
  const actions = docA.createElement('div');
  actions.className = 'panel-header-actions ctx-header-actions';
  const starPill = docA.createElement('div');
  starPill.id = 'ag-star-corner-pill';
  starPill.setAttribute('data-testid', 'ag-star-corner-pill');
  const ghBtn = docA.createElement('button');
  ghBtn.id = 'btn-github-repo';
  actions.appendChild(starPill);
  actions.appendChild(ghBtn);
  hdr.appendChild(actions);
  panel.appendChild(hdr);
  shadowA.appendChild(panel);
  shadowA.getElementById = (id) => docA.getElementById(id);

  const openedUrlsA = [];
  const topCtrl = portalMod.createQuickPortalPanelController({
    document: docA,
    shadow: shadowA,
    t: zhT,
    getRuntimeMeta: () => ({ version: '1.0.97', runtimeMode: 'asar/full', platform: 'Win32' }),
    onOpenIssue: (u) => openedUrlsA.push(u),
    onOpenPr: (u) => openedUrlsA.push(u)
  });
  assert.equal(topCtrl.render(), true);

  const topGroup = panel.querySelector('[data-testid="acv-quick-portal-topbar"]');
  assert.ok(topGroup, '完整工作台顶栏应挂载快速共建微胶囊组');
  assert.equal(actions.children[0], starPill);
  assert.equal(actions.children[1], topGroup, '微胶囊应紧邻求 Star 胶囊之后');
  assert.equal(actions.children[2], ghBtn, '微胶囊应位于仓库图标按钮之前');
  assert.equal(topGroup.hasAttribute('data-qp-narrow'), false);

  const topIssueBtn = panel.querySelector('[data-testid="acv-quick-issue-btn"]');
  const topPrBtn = panel.querySelector('[data-testid="acv-quick-pr-btn"]');
  assert.ok(topIssueBtn && topPrBtn);
  assert.ok(topIssueBtn.textContent.includes('提意见 Issue'));
  assert.ok(topPrBtn.textContent.includes('加功能 PR'));

  // 窄宽度 < 420px 时自动打上 data-qp-narrow="true" 精简为图标 + Issue / PR
  panel._rect = { left: 0, top: 0, width: 380, height: 540 };
  topCtrl.render();
  const narrowTopGroup = panel.querySelector('[data-testid="acv-quick-portal-topbar"]');
  assert.equal(narrowTopGroup.getAttribute('data-qp-narrow'), 'true');
  assert.equal(narrowTopGroup.querySelector('.acv-qp-issue .acv-qp-label-short').textContent, 'Issue');
  assert.equal(narrowTopGroup.querySelector('.acv-qp-pr .acv-qp-label-short').textContent, 'PR');
  topCtrl.dispose();

  // === 位置 B：精简右栏（通过真实 compact-right-pane 控制器挂载渲染）===
  const prevGlobalPortal = globalThis.AGQuickIssuePrPortal;
  const prevGlobalStar = globalThis.AGStarFounderBadge;
  globalThis.AGQuickIssuePrPortal = portalMod;
  globalThis.AGStarFounderBadge = starBadgeUi;
  try {
    const docB = createMiniDom();
    const overviewPanel = docB.createElement('div');
    overviewPanel.setAttribute('data-testid', 'overview-panel');
    overviewPanel._rect = { left: 0, top: 0, width: 360, height: 640 };
    const scrollBox = docB.createElement('div');
    scrollBox.className = 'overflow-y-auto';
    scrollBox.style.overflowY = 'auto';
    scrollBox._rect = { left: 0, top: 0, width: 360, height: 640 };
    overviewPanel.appendChild(scrollBox);
    docB.body.appendChild(overviewPanel);

    const compactOpened = [];
    const cpCtrl = compactMod.createCompactRightPaneController({
      document: docB,
      translate: zhT,
      getStarBadgeState: () => ({ cachedStars: 3200, cachedAt: Date.now() }),
      getQuickPortalRuntimeMeta: () => ({ version: '1.0.97', runtimeMode: 'asar/compact', platform: 'MacIntel' }),
      onOpenQuickIssue: (u) => compactOpened.push(u),
      onOpenQuickPr: (u) => compactOpened.push(u)
    });
    const ctxModel = compactMod.buildCompactContextModel({
      lang: 'zh-CN',
      theme: 'dark',
      latest: { actual: 42000, budget: 200000, model: 'Gemini 4 Neon' }
    });
    const qModel = compactMod.buildCompactQuotaModel({ lang: 'zh-CN', quotaView: null });
    const renderRes = cpCtrl.render(ctxModel, qModel, { force: true });
    assert.equal(renderRes.mounted, true);

    const compactStrip = docB.querySelector('[data-testid="ag-compact-community-strip"]');
    assert.ok(compactStrip, '精简右栏应渲染社区共建胶囊条');
    assert.ok(compactStrip.querySelector('[data-testid="ag-compact-star-badge"]'), '精简右栏应与求 Star 胶囊同排展示');
    const cpGroup = compactStrip.querySelector('[data-testid="acv-quick-portal-compact"]');
    assert.ok(cpGroup);
    assert.equal(cpGroup.getAttribute('data-qp-narrow'), 'true', '360px 精简右栏应自动启用窄窗精简态');

    const cpIssueBtn = compactStrip.querySelector('[data-testid="acv-quick-issue-btn"]');
    const cpPrBtn = compactStrip.querySelector('[data-testid="acv-quick-pr-btn"]');
    assert.ok(cpIssueBtn && cpPrBtn);
    cpIssueBtn.click();
    cpPrBtn.click();
    assert.equal(compactOpened.length, 2);
    assert.ok(compactOpened[0].startsWith(`${portalMod.ISSUE_NEW_URL}?title=&body=`));
    assert.ok(decodeURIComponent(compactOpened[0]).includes('v1.0.97 | Mode: asar/compact | Platform: macOS'));
    assert.equal(compactOpened[1], portalMod.PR_CONTRIBUTING_URL);
    cpCtrl.unmount();
  } finally {
    if (prevGlobalPortal === undefined) delete globalThis.AGQuickIssuePrPortal;
    else globalThis.AGQuickIssuePrPortal = prevGlobalPortal;
    if (prevGlobalStar === undefined) delete globalThis.AGStarFounderBadge;
    else globalThis.AGStarFounderBadge = prevGlobalStar;
  }

  // === 位置 C：设置页「社区共建与意见直通车」HTML 与 CSS 挂载验证 ===
  const nsHtml = settingsUi.buildNativeSettingsPageHtml();
  const nsCss = settingsUi.buildNativeSettingsPageCss();
  assert.ok(nsHtml.includes('data-testid="acv-quick-portal-settings"'));
  assert.ok(nsHtml.includes('data-testid="acv-quick-issue-btn"'));
  assert.ok(nsHtml.includes('data-testid="acv-quick-pr-btn"'));
  assert.ok(nsHtml.includes('data-testid="acv-quick-pr-compare-btn"'));
  assert.ok(nsHtml.includes('data-testid="acv-quick-guestbook-btn"'));
  assert.ok(nsHtml.includes('data-testid="acv-quick-copy-ai-prompt-btn"'));
  assert.ok(nsCss.includes('.acv-qp-settings-bar'));
});

test('2. Issue URL 精准包含脱敏版本/运行模式/平台信息且严格过滤本机路径、邮箱与 Token 敏感信息', () => {
  const i18n = loadI18nRuntime();
  const zhT = i18n.makeT('zh-CN');

  // 正常输入
  const normalUrl = portalMod.buildQuickIssueUrl(
    { version: 'v1.0.97', runtimeMode: 'live-http/full', platform: 'Win32' },
    { t: zhT }
  );
  assert.ok(normalUrl.startsWith('https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/new?title=&body='));
  const parsed = new URL(normalUrl);
  assert.equal(parsed.searchParams.get('title'), '');
  const decodedBody = parsed.searchParams.get('body');
  assert.ok(decodedBody.includes('<!-- Environment: Antigravity Context Viewer v1.0.97 | Mode: live-http/full | Platform: Windows -->'));
  assert.ok(decodedBody.includes('### 你的意见或遇到的问题 (Your Feedback / Issue)'));

  // 污染敏感信息注入测试：路径、邮箱、Token、JWT 必须全部被彻底清除
  const dirtyMeta = {
    version: '1.0.97-C:\\Users\\secret_user\\token=ghp_1234567890abcdef',
    runtimeMode: '/Users/alice/dev/secret@corp.com|Bearer eyJhbGciOiJIUzI1NiJ9',
    platform: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) /Users/alice sk-abc123456789'
  };
  const dirtyUrl = portalMod.buildQuickIssueUrl(dirtyMeta, { t: zhT });
  const dirtyBody = new URL(dirtyUrl).searchParams.get('body');
  assert.equal(/Users|secret_user|alice|corp\.com|ghp_|Bearer|eyJ|sk-|C:\\/i.test(dirtyUrl), false, 'URL 中严禁出现任何本机路径、邮箱或凭据');
  assert.equal(/Users|secret_user|alice|corp\.com|ghp_|Bearer|eyJ|sk-|C:\\/i.test(dirtyBody), false, '解码后的 Issue 正文中严禁出现任何敏感信息');
  assert.ok(dirtyBody.includes('<!-- Environment: Antigravity Context Viewer vunknown | Mode: desktop | Platform: macOS -->'));
});

test('3. 设置页 PR 入口、compare 直达、#161 社区留言板与复制 AI 提 PR 提示词（含 1.8s 原地反馈与自动恢复）', async () => {
  const i18n = loadI18nRuntime();
  const zhT = i18n.makeT('zh-CN');
  const doc = createMiniDom();
  const tree = buildSettingsPortalMiniTree(doc);

  const opened = [];
  const copiedList = [];
  const ctrl = portalMod.initQuickPortalSettings(tree.root, {
    t: zhT,
    copiedFeedbackMs: 45,
    getRuntimeMeta: () => ({ version: '1.0.97', runtimeMode: 'asar/full', platform: 'Linux x86_64' }),
    onOpenIssue: (u) => opened.push({ kind: 'issue', url: u }),
    onOpenPr: (u) => opened.push({ kind: 'pr', url: u }),
    onOpenPrCompare: (u) => opened.push({ kind: 'compare', url: u }),
    onOpenGuestbook: (u) => opened.push({ kind: 'guestbook', url: u }),
    onCopyAiPrompt: async (txt) => {
      copiedList.push(txt);
      return true;
    }
  });
  portalMod.renderQuickPortalSettings(tree.root, { t: zhT });

  // 触发 4 个直达动作
  tree.issue.btn.click();
  tree.pr.btn.click();
  tree.prCmp.btn.click();
  tree.guestbook.btn.click();

  assert.equal(opened.length, 4);
  assert.equal(opened[0].kind, 'issue');
  assert.ok(decodeURIComponent(opened[0].url).includes('v1.0.97 | Mode: asar/full | Platform: Linux'));
  assert.equal(opened[1].url, 'https://github.com/elviscjn-cjn/antigravity-context-viewer/blob/main/CONTRIBUTING.md');
  assert.equal(opened[2].url, 'https://github.com/elviscjn-cjn/antigravity-context-viewer/compare');
  assert.equal(opened[3].url, 'https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/161');

  // 点击复制 AI 提 PR 提示词，验证剪贴板内容、原地“已复制”状态与超时自动还原
  assert.equal(tree.copy.lbl.textContent, '复制 AI 提 PR 提示词');
  tree.copy.btn.click();
  await new Promise((r) => setTimeout(r, 15));

  assert.equal(copiedList.length, 1);
  const promptTxt = copiedList[0];
  assert.ok(promptTxt.includes('AGENTS.md'));
  assert.ok(promptTxt.includes('CONTRIBUTING.md'));
  assert.ok(promptTxt.includes('npm run build:renderer'));
  assert.ok(promptTxt.includes('check-locales.js'));
  assert.ok(promptTxt.includes('check-i18n-strict.js'));
  assert.ok(promptTxt.includes('check-clean.js'));
  assert.ok(promptTxt.includes('npm test'));
  assert.ok(promptTxt.includes('- [x]'));
  assert.ok(promptTxt.includes('v1.0.97 | asar/full | Linux'));
  assert.equal(tree.copy.btn.classList.contains('is-copied'), true);
  assert.equal(tree.copy.btn.getAttribute('data-copied'), 'true');
  assert.equal(tree.copy.lbl.textContent, '已复制提示词 ✓');
  assert.equal(ctrl.isCopiedActive(), true);

  // 等待反馈周期结束后自动恢复原按钮状态
  await new Promise((r) => setTimeout(r, 70));
  assert.equal(tree.copy.btn.classList.contains('is-copied'), false);
  assert.equal(tree.copy.btn.getAttribute('data-copied'), 'false');
  assert.equal(tree.copy.lbl.textContent, '复制 AI 提 PR 提示词');
  assert.equal(ctrl.isCopiedActive(), false);
  ctrl.dispose();

  // 设置页接入内嵌工作台控制器时，点击 Issue / PR 按钮直接原地弹出对应页签
  const docInline = createMiniDom();
  const inlineTree = buildSettingsPortalMiniTree(docInline);
  const modalTabsOpened = [];
  const inlineSettingsCtrl = portalMod.initQuickPortalSettings(inlineTree.root, {
    t: zhT,
    composerController: { open: (tab) => modalTabsOpened.push(tab) }
  });
  inlineTree.issue.btn.click();
  inlineTree.pr.btn.click();
  assert.deepEqual(modalTabsOpened, ['issue', 'pr']);
  inlineSettingsCtrl.dispose();
});

test('4. 21 国语言 100% 完整覆盖，zh-CN / en / ja / ar 切换在三处入口即时生效且无禁用词', () => {
  const i18n = loadI18nRuntime();
  const forbiddenRe = /全景驾驶舱|驾驶舱|武器库/;

  // 全部 21 种语言键完整校验
  assert.equal(PANEL_LANGUAGES.length, 21);
  for (const spec of PANEL_LANGUAGES) {
    const code = spec.code;
    for (const key of REQUIRED_QUICK_PORTAL_KEYS) {
      const val = i18n.tForLang(code, key, {
        repoUrl: portalMod.REPO_BASE_URL,
        version: '1.0.97',
        runtimeMode: 'asar/full',
        platform: 'Windows'
      });
      assert.equal(typeof val, 'string', `${code}:${key} 必须为字符串`);
      assert.ok(val.trim().length > 0 && val !== key, `${code}:${key} 不能为空或回退为原始键名`);
      assert.equal(forbiddenRe.test(val), false, `${code}:${key} 不得包含禁用词: ${val}`);
    }
    const promptVal = i18n.tForLang(code, 'quickPortal.aiPrPrompt', {
      repoUrl: portalMod.REPO_BASE_URL,
      version: '1.0.97',
      runtimeMode: 'asar/full',
      platform: 'Windows'
    });
    assert.ok(promptVal.includes(portalMod.REPO_BASE_URL), `${code} 的 AI PR 提示词必须正确插值 repoUrl`);
    assert.ok(promptVal.includes('v1.0.97'), `${code} 的 AI PR 提示词必须正确插值 version`);
  }

  // 验证 zh-CN / en / ja / ar 动态切换在顶栏、精简右栏与设置页三处均实时生效
  const samples = [
    { lang: 'zh-CN', issuePill: '提意见 Issue', prPill: '加功能 PR', settingsTitle: '社区共建与意见直通车' },
    { lang: 'en', issuePill: 'Feedback · Issue', prPill: 'Add Feature · PR', settingsTitle: 'Community Feedback & PR Portal' },
    { lang: 'ja', issuePill: 'ご意見 Issue', prPill: '機能追加 PR', settingsTitle: 'コミュニティ共創・フィードバック直通バー' },
    { lang: 'ar', issuePill: 'ملاحظة · Issue', prPill: 'إضافة ميزة · PR', settingsTitle: 'بوابة المجتمع للملاحظات وطلبات الدمج' }
  ];

  const doc = createMiniDom();
  const shadow = doc.createElement('div');
  const panel = doc.createElement('section');
  panel.id = 'panel';
  const actions = doc.createElement('div');
  actions.className = 'panel-header-actions';
  panel.appendChild(actions);
  shadow.appendChild(panel);
  const topCtrl = portalMod.createQuickPortalPanelController({ document: doc, shadow });
  const settingsTree = buildSettingsPortalMiniTree(doc);
  portalMod.initQuickPortalSettings(settingsTree.root);

  for (const s of samples) {
    const tFn = i18n.makeT(s.lang);
    topCtrl.render({ t: tFn });
    assert.equal(panel.querySelector('.acv-qp-issue .acv-qp-label-full').textContent, s.issuePill);
    assert.equal(panel.querySelector('.acv-qp-pr .acv-qp-label-full').textContent, s.prPill);

    const cpEl = portalMod.buildCompactQuickPortalEl(doc, { t: tFn });
    assert.equal(cpEl.querySelector('.acv-qp-issue .acv-qp-label-full').textContent, s.issuePill);
    assert.equal(cpEl.querySelector('.acv-qp-pr .acv-qp-label-full').textContent, s.prPill);

    portalMod.renderQuickPortalSettings(settingsTree.root, { t: tFn });
    assert.equal(settingsTree.title.textContent, s.settingsTitle);
  }
  topCtrl.dispose();
});

test('5. 离线受限静默优雅降级、危险协议拦截、CSS 字重红线 (<=500) 与打包产物完整性校验', async () => {
  // 非法或危险协议被直接拦截
  const badRes = await portalMod.openExternalUrlSafe('javascript:alert(1)');
  assert.equal(badRes.ok, false);
  assert.equal(badRes.degraded, true);
  assert.equal(badRes.reason, 'invalid_url');

  // 所有外链打开通道均抛错或不可用时，静默返回 degraded 且不抛未捕获异常
  const degradedRes = await portalMod.openExternalUrlSafe(portalMod.PR_CONTRIBUTING_URL, {
    openExternal: () => { throw new Error('blocked'); },
    contextMeterAPI: {
      openExternal: () => Promise.reject(new Error('ipc_offline')),
      openExternalUrl: () => { throw new Error('ipc_url_offline'); }
    },
    liveOpenExternal: () => Promise.reject(new Error('network_offline')),
    window: { open: () => null }
  });
  assert.equal(degradedRes.ok, false);
  assert.equal(degradedRes.degraded, true);

  // 剪贴板不可用时静默返回 false 不抛错
  const copyFail = await portalMod.copyTextSafe('hello', {
    copyText: () => { throw new Error('denied'); },
    navigator: { clipboard: { writeText: () => Promise.reject(new Error('clipboard_blocked')) } },
    document: null
  });
  assert.equal(copyFail, false);

  // CSS 字重严格 <= 500，且包含 < 420px 响应式规则和浅色模式适配
  const css = portalMod.buildQuickPortalCss();
  assert.ok(css.includes('max-width: 420px'));
  assert.ok(css.includes('data-theme="light"'));
  for (const m of css.matchAll(/font-weight\s*:\s*([^;}\n]+)/gi)) {
    const rawW = m[1].trim().toLowerCase();
    assert.notEqual(rawW, 'bold');
    assert.notEqual(rawW, 'bolder');
    const numW = Number(rawW);
    assert.ok(Number.isFinite(numW) && numW <= 500, `CSS font-weight 必须 <= 500，实际发现: ${rawW}`);
  }

  // 已构建产物 lib/meter-renderer.js 包含完整新模块与测试钩子
  const builtSrc = fs.readFileSync(path.join(ROOT, 'lib', 'meter-renderer.js'), 'utf8');
  assert.ok(builtSrc.includes('AGQuickIssuePrPortal'));
  assert.ok(builtSrc.includes('acv-quick-issue-btn'));
  assert.ok(builtSrc.includes('acv-quick-pr-btn'));
  assert.ok(builtSrc.includes('acv-quick-submit-modal'));
  assert.ok(builtSrc.includes('createQuickSubmitModalController'));
  assert.ok(builtSrc.includes('acv-quick-copy-ai-prompt-btn'));
  assert.ok(builtSrc.includes('acv-quick-guestbook-btn'));
});
