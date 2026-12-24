'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const cbsUi = require('../src/renderer/config-backup-sync-ui.js');
const settingsUi = require('../src/renderer/context-settings-ui.js');
const { buildRenderer, IDE_EXCLUDED_RENDERER_MODULES } = require('../scripts/build-renderer.js');
const { PANEL_LANGUAGES, extractPlaceholders } = require('../scripts/check-locales.js');
const { runStrictI18nAudit } = require('../scripts/check-i18n-strict.js');

const REQUIRED_KEYS = [
  'cfgSync.secTitle',
  'cfgSync.secDesc',
  'cfgSync.blockBackupTitle',
  'cfgSync.blockBackupDesc',
  'cfgSync.includeCredsLabel',
  'cfgSync.includeCredsHint',
  'cfgSync.passphraseLabel',
  'cfgSync.passphrasePlaceholder',
  'cfgSync.passphraseSavedBadge',
  'cfgSync.togglePassphraseAria',
  'cfgSync.btnExportFile',
  'cfgSync.btnCopyJson',
  'cfgSync.btnPickImport',
  'cfgSync.exporting',
  'cfgSync.exportSuccess',
  'cfgSync.copySuccess',
  'cfgSync.copyFailed',
  'cfgSync.previewTitle',
  'cfgSync.previewMeta',
  'cfgSync.previewEncryptedTag',
  'cfgSync.previewPlainTag',
  'cfgSync.previewCredsIncluded',
  'cfgSync.previewCredsExcluded',
  'cfgSync.previewItemCount',
  'cfgSync.previewReparseBtn',
  'cfgSync.btnConfirmImport',
  'cfgSync.btnCancelImport',
  'cfgSync.previewing',
  'cfgSync.importing',
  'cfgSync.importSuccess',
  'cfgSync.importInvalidJson',
  'cfgSync.blockSyncTitle',
  'cfgSync.blockSyncDesc',
  'cfgSync.providerAria',
  'cfgSync.providerFolder',
  'cfgSync.providerGist',
  'cfgSync.providerWebdav',
  'cfgSync.folderPathLabel',
  'cfgSync.folderPathPlaceholder',
  'cfgSync.gistIdLabel',
  'cfgSync.gistIdPlaceholder',
  'cfgSync.gistTokenLabel',
  'cfgSync.gistTokenPlaceholder',
  'cfgSync.gistTokenSavedPlaceholder',
  'cfgSync.gistReuseBadge',
  'cfgSync.webdavUrlLabel',
  'cfgSync.webdavUrlPlaceholder',
  'cfgSync.webdavUserLabel',
  'cfgSync.webdavUserPlaceholder',
  'cfgSync.webdavPassLabel',
  'cfgSync.webdavPassPlaceholder',
  'cfgSync.webdavPassSavedPlaceholder',
  'cfgSync.autoSyncTitle',
  'cfgSync.autoSyncDesc',
  'cfgSync.btnSaveSync',
  'cfgSync.btnTestSync',
  'cfgSync.btnPushSync',
  'cfgSync.btnPullSync',
  'cfgSync.syncSaved',
  'cfgSync.syncTesting',
  'cfgSync.syncPushing',
  'cfgSync.syncPulling',
  'cfgSync.syncTestOk',
  'cfgSync.syncPushOk',
  'cfgSync.syncPullOk',
  'cfgSync.statusIdle',
  'cfgSync.statusLastPush',
  'cfgSync.statusLastPull',
  'cfgSync.statusRemoteUpdated',
  'cfgSync.statusError',
  'cfgSync.blockSnapTitle',
  'cfgSync.blockSnapDesc',
  'cfgSync.snapExpand',
  'cfgSync.snapCollapse',
  'cfgSync.snapRefreshBtn',
  'cfgSync.snapEmpty',
  'cfgSync.snapLoading',
  'cfgSync.snapRestoreBtn',
  'cfgSync.snapRestoring',
  'cfgSync.snapRestoredOk',
  'cfgSync.snapReasonImport',
  'cfgSync.snapReasonPull',
  'cfgSync.snapReasonManual',
  'cfgSync.snapReasonRestore',
  'cfgSync.section.settings',
  'cfgSync.section.externalModels',
  'cfgSync.section.customThemes',
  'cfgSync.section.accounts',
  'cfgSync.section.webhook',
  'cfgSync.err.bridgeUnavailable',
  'cfgSync.err.requestFailed',
  'remoteMcp.secTitle',
  'remoteMcp.secDesc',
  'remoteMcp.readToggleTitle',
  'remoteMcp.readToggleDesc',
  'remoteMcp.switchToggleTitle',
  'remoteMcp.switchToggleDesc',
  'remoteMcp.saveOk',
  'remoteMcp.saveErr'
];

const COLOR_EMOJI_RE = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
const PURPLE_COLOR_RE = /#(?:6366f1|8b5cf6|a855f7|7c3aed|9333ea|6d28d9|5b21b6|c084fc|d8b4fe|a78bfa)\b|\b(?:purple|violet|indigo|rebeccapurple|magenta)\b/i;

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

/**
 * 轻量真实 HTML 解析与 DOM 模拟器：
 * 可直接将 buildConfigBackupSyncCardHtml() 输出解析为完整可交互 DOM 树，
 * 支持 id/class/属性选择器、事件派发、replaceChildren、hidden/value/checked/files。
 */
function createHtmlMiniDom(htmlText) {
  const dispatchedEvents = [];
  const win = {
    CustomEvent: class CustomEvent {
      constructor(type, init = {}) {
        this.type = type;
        this.detail = init.detail;
      }
    },
    dispatchEvent(ev) {
      dispatchedEvents.push(ev);
      return true;
    }
  };

  const doc = {
    defaultView: win,
    elementsById: new Map(),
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
        parentNode: null,
        children: [],
        hidden: false,
        disabled: false,
        checked: false,
        value: '',
        placeholder: '',
        title: '',
        type: '',
        files: [],
        style: {},
        _textContent: '',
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
        set innerHTML(v) {
          el.children = [];
          el._textContent = String(v || '').replace(/<[^>]+>/g, '');
        },
        get innerHTML() {
          return el._textContent;
        },
        setAttribute(k, v) {
          const key = String(k);
          const val = String(v);
          attrs.set(key, val);
          if (key === 'id' && val) doc.elementsById.set(val, el);
          if (key === 'class') el.className = val;
          if (key === 'hidden') el.hidden = true;
          if (key === 'type') el.type = val;
          if (key === 'placeholder') el.placeholder = val;
          if (key === 'title') el.title = val;
          if (key === 'value') el.value = val;
        },
        getAttribute(k) {
          const key = String(k);
          if (key === 'class') return el.className;
          return attrs.has(key) ? attrs.get(key) : null;
        },
        hasAttribute(k) {
          return attrs.has(String(k));
        },
        removeAttribute(k) {
          const key = String(k);
          attrs.delete(key);
          if (key === 'hidden') el.hidden = false;
        },
        appendChild(child) {
          if (!child) return child;
          if (child.parentElement) child.remove();
          child.parentElement = el;
          child.parentNode = el;
          el.children.push(child);
          return child;
        },
        replaceChildren(...nodes) {
          for (const c of el.children) {
            c.parentElement = null;
            c.parentNode = null;
          }
          el.children = [];
          for (const n of nodes) el.appendChild(n);
        },
        remove() {
          if (!el.parentElement) return;
          const idx = el.parentElement.children.indexOf(el);
          if (idx >= 0) el.parentElement.children.splice(idx, 1);
          el.parentElement = null;
          el.parentNode = null;
        },
        addEventListener(type, fn) {
          if (!listeners.has(type)) listeners.set(type, []);
          listeners.get(type).push(fn);
        },
        dispatchEvent(ev) {
          const event = ev || { type: '' };
          if (!event.target) event.target = el;
          if (!event.stopPropagation) event.stopPropagation = () => {};
          const list = listeners.get(event.type) || [];
          for (const fn of list) fn(event);
          return true;
        },
        click() {
          if (el.disabled) return;
          el.dispatchEvent({ type: 'click', target: el, stopPropagation() {} });
        },
        querySelectorAll(selector) {
          const parts = String(selector || '').split(',').map((s) => s.trim()).filter(Boolean);
          const out = [];
          const walk = (node) => {
            for (const c of node.children) {
              if (parts.some((sel) => matchesSimpleSelector(c, sel))) out.push(c);
              walk(c);
            }
          };
          walk(el);
          return out;
        },
        querySelector(selector) {
          return el.querySelectorAll(selector)[0] || null;
        },
        getElementById(id) {
          const hit = doc.elementsById.get(String(id));
          if (!hit) return null;
          let cur = hit;
          while (cur) {
            if (cur === el) return hit;
            cur = cur.parentElement;
          }
          return null;
        }
      };
      return el;
    },
    getElementById(id) {
      return doc.elementsById.get(String(id)) || null;
    }
  };

  function matchesSimpleSelector(node, sel) {
    if (!sel) return false;
    if (sel.startsWith('#')) return node.id === sel.slice(1);
    if (sel.startsWith('.')) return node.classList.contains(sel.slice(1));
    const attrEq = sel.match(/^\[([a-zA-Z0-9_-]+)="([^"]*)"\]$/);
    if (attrEq) return node.getAttribute(attrEq[1]) === attrEq[2];
    const attrOnly = sel.match(/^\[([a-zA-Z0-9_-]+)\]$/);
    if (attrOnly) return node.hasAttribute(attrOnly[1]);
    return node.tagName === sel.toUpperCase();
  }

  function decodeEntities(s) {
    return String(s || '')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&');
  }

  doc.body = doc.createElement('body');
  const root = doc.createElement('div');
  doc.body.appendChild(root);

  const VOID_TAGS = new Set(['input', 'br', 'hr', 'img', 'meta', 'link', 'line', 'polyline', 'rect', 'path', 'circle']);
  const noComments = String(htmlText || '').replace(/<!--[\s\S]*?-->/g, '');
  const stack = [root];
  const tokenRe = /<(\/?)([a-zA-Z][a-zA-Z0-9-]*)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>|([^<]+)/g;
  let m;
  while ((m = tokenRe.exec(noComments)) !== null) {
    const parent = stack[stack.length - 1];
    if (m[5] !== undefined) {
      const txt = decodeEntities(m[5]).replace(/\s+/g, ' ');
      if (txt.trim()) parent._textContent += txt.trim();
      continue;
    }
    const isClose = m[1] === '/';
    const tag = m[2].toLowerCase();
    const rawAttrs = m[3] || '';
    const selfClose = m[4] === '/' || VOID_TAGS.has(tag);
    if (isClose) {
      for (let i = stack.length - 1; i >= 1; i--) {
        if (stack[i].tagName === tag.toUpperCase()) {
          stack.splice(i);
          break;
        }
      }
      continue;
    }
    const el = doc.createElement(tag);
    const attrRe = /([a-zA-Z0-9_:-]+)(?:\s*=\s*"([^"]*)"|\s*=\s*'([^']*)')?/g;
    let am;
    while ((am = attrRe.exec(rawAttrs)) !== null) {
      const aName = am[1];
      const aVal = am[2] !== undefined ? decodeEntities(am[2]) : (am[3] !== undefined ? decodeEntities(am[3]) : '');
      el.setAttribute(aName, aVal);
    }
    parent.appendChild(el);
    if (!selfClose) stack.push(el);
  }

  return { doc, root, win, dispatchedEvents };
}

test('视觉铁律：零紫色、零彩色 Emoji、1.6px 单色 SVG、深浅双主题与按压缩放反馈', () => {
  const css = cbsUi.buildConfigBackupSyncCss();
  const i18n = loadI18nRuntime();
  const html = cbsUi.buildConfigBackupSyncCardHtml({ t: i18n.makeT('zh-CN') });

  assert.equal(PURPLE_COLOR_RE.test(css), false, 'CSS 不得包含任何紫色色值');
  assert.equal(COLOR_EMOJI_RE.test(css), false, 'CSS 不得包含彩色 Emoji');
  assert.equal(COLOR_EMOJI_RE.test(html), false, 'HTML 模板不得包含彩色 Emoji');
  assert.match(css, /:host\(\[data-theme="light"/, 'CSS 必须包含浅色主题自适应变量');
  assert.match(css, /:active:not\(:disabled\)\s*\{\s*transform:\s*scale\(0\.97\)/, '按钮与分段胶囊必须具备按压缩放微动效');
  assert.doesNotMatch(css, /overflow(?:-y)?:\s*(?:auto|scroll)/, '卡片内部严禁引入双滚动条');

  for (const [name, svg] of Object.entries(cbsUi.SVG_ICONS)) {
    assert.match(svg, /stroke="currentColor"/, `图标 ${name} 必须为单色 currentColor 描边`);
    assert.match(svg, /stroke-width="1\.6"/, `图标 ${name} 必须使用 1.6px 精细描边`);
    assert.equal(COLOR_EMOJI_RE.test(svg), false, `图标 ${name} 不得包含 Emoji`);
  }
});

test('请求桥接器：精确兼容 HTTP baseUrl fetch 与 Sidecar /api/invoke 双通路', async () => {
  const httpCalls = [];
  const httpTransport = cbsUi.createConfigBackupSyncTransport({
    baseUrl: 'http://127.0.0.1:18421/',
    token: 'tok-http-123',
    sidecarMode: false,
    fetch: async (url, init) => {
      httpCalls.push({ url, init });
      return { ok: true, status: 200, json: async () => ({ ok: true, via: 'http' }) };
    }
  });
  const resHttp = await httpTransport.request('/config-sync-status', { ping: 1 });
  assert.equal(resHttp.ok, true);
  assert.equal(httpCalls.length, 1);
  assert.equal(httpCalls[0].url, 'http://127.0.0.1:18421/config-sync-status');
  assert.equal(httpCalls[0].init.headers['X-AG-Context-Token'], 'tok-http-123');
  assert.deepEqual(JSON.parse(httpCalls[0].init.body), { ping: 1 });

  const sidecarCalls = [];
  const sidecarTransport = cbsUi.createConfigBackupSyncTransport({
    sidecarMode: true,
    sidecarToken: 'tok-sidecar-999',
    fetch: async (url, init) => {
      sidecarCalls.push({ url, init });
      return { ok: true, status: 200, json: async () => ({ ok: true, via: 'sidecar' }) };
    }
  });
  const resSidecar = await sidecarTransport.request('/config-backup-export', { includeCredentials: true, passphrase: 'p1' });
  assert.equal(resSidecar.ok, true);
  assert.equal(sidecarCalls.length, 1);
  assert.equal(sidecarCalls[0].url, '/api/invoke');
  assert.equal(sidecarCalls[0].init.headers['x-sidecar-token'], 'tok-sidecar-999');
  assert.deepEqual(JSON.parse(sidecarCalls[0].init.body), {
    route: '/config-backup-export',
    body: { includeCredentials: true, passphrase: 'p1' }
  });
});

test('核心全链路交互：导出下载/复制、导入预览/确认、Gist/WebDAV/目录切换保存、Sync 运行、快照恢复与 Remote Control 双开关', async () => {
  const i18n = loadI18nRuntime();
  const html = cbsUi.buildConfigBackupSyncCardHtml({ t: i18n.makeT('zh-CN') });
  const { root, doc, dispatchedEvents } = createHtmlMiniDom(html);

  const apiLog = [];
  const downloaded = [];
  const copied = [];
  const savedSettingsCalls = [];
  const refreshedEvents = [];

  const mockSnapshots = Array.from({ length: 12 }, (_, idx) => ({
    id: `snap-${String(idx + 1).padStart(2, '0')}`,
    createdAt: `2026-12-24T10:${String(idx).padStart(2, '0')}:00.000Z`,
    reason: idx % 2 === 0 ? 'import' : 'pull',
    sizeBytes: 2048 + idx * 512,
    appVersion: '1.1.24'
  }));

  let mockSyncConfig = {
    provider: 'folder',
    enabled: true,
    autoSync: false,
    includeCredentials: false,
    hasEncryptionPassphrase: true,
    folderPath: 'D:/OneDrive/AntigravitySync',
    gistId: '',
    hasGistToken: true,
    maskedGistToken: 'ghp_***8899',
    canReuseCommunityGithubToken: true,
    webdavUrl: '',
    webdavUsername: '',
    hasWebdavPassword: true
  };

  const ctrl = cbsUi.initConfigBackupSyncSettings(root, {
    t: i18n.makeT('zh-CN'),
    lang: 'zh-CN',
    document: doc,
    autoLoad: false,
    downloadBlob: (fileName, content) => downloaded.push({ fileName, content }),
    copyText: async (txt) => { copied.push(txt); return true; },
    onRefreshSettings: (detail) => refreshedEvents.push(detail),
    saveSettings: async (patch) => {
      savedSettingsCalls.push(patch);
      return { ok: true };
    },
    request: async (route, body) => {
      apiLog.push({ route, body });
      if (route === '/config-sync-status') {
        return {
          ok: true,
          config: mockSyncConfig,
          state: {
            lastPushAt: '2026-12-24T09:10:00.000Z',
            lastPullAt: null,
            lastError: null,
            remoteUpdatedAt: '2026-12-24T09:10:00.000Z'
          }
        };
      }
      if (route === '/config-backup-snapshots') {
        return { ok: true, snapshots: mockSnapshots };
      }
      if (route === '/config-backup-export') {
        return {
          ok: true,
          fileName: 'acv-backup-20261224.json',
          bundle: { version: 1, encrypted: Boolean(body.passphrase), data: { panelLanguage: 'zh-CN' } },
          meta: { appVersion: '1.1.24', includeCredentials: body.includeCredentials }
        };
      }
      if (route === '/config-backup-preview') {
        return {
          ok: true,
          meta: { appVersion: '1.1.24', exportedAt: '2026-12-24T08:00:00.000Z', encrypted: true, includeCredentials: true },
          sectionsSummary: { settings: 18, externalModels: 4, customThemes: 2, accounts: 3 }
        };
      }
      if (route === '/config-backup-import') {
        return {
          ok: true,
          snapshotId: 'snap-pre-import-99',
          appliedSections: ['settings', 'externalModels', 'customThemes', 'accounts'],
          meta: { appVersion: '1.1.24' }
        };
      }
      if (route === '/config-sync-save') {
        mockSyncConfig = {
          ...mockSyncConfig,
          ...body,
          hasGistToken: Boolean(body.gistToken || mockSyncConfig.hasGistToken),
          hasWebdavPassword: Boolean(body.webdavPassword || mockSyncConfig.hasWebdavPassword)
        };
        return { ok: true, config: mockSyncConfig };
      }
      if (route === '/config-sync-run') {
        return {
          ok: true,
          state: {
            lastPushAt: body.action === 'push' ? '2026-12-24T11:20:00.000Z' : '2026-12-24T09:10:00.000Z',
            lastPullAt: body.action === 'pull' ? '2026-12-24T11:25:00.000Z' : null,
            lastError: null,
            remoteUpdatedAt: '2026-12-24T11:20:00.000Z'
          }
        };
      }
      if (route === '/config-backup-restore-snapshot') {
        return { ok: true, restoredId: body.snapshotId };
      }
      return { ok: false, error: 'UNKNOWN_ROUTE' };
    }
  });

  await ctrl.refresh();
  assert.equal(root.getElementById('ag-cbs-inp-folder-path').value, 'D:/OneDrive/AntigravitySync');
  assert.equal(root.getElementById('ag-cbs-gist-reuse-badge').hidden, false);
  assert.equal(root.getElementById('ag-cbs-passphrase-saved-badge').hidden, false);

  // 1. 导出配置文件与复制 JSON + 口令显隐切换
  const passInp = root.getElementById('ag-cbs-inp-passphrase');
  const eyeBtn = root.getElementById('ag-cbs-btn-toggle-passphrase');
  assert.equal(passInp.type, 'password');
  eyeBtn.click();
  assert.equal(passInp.type, 'text');
  eyeBtn.click();
  assert.equal(passInp.type, 'password');

  root.getElementById('ag-cbs-chk-include-creds').checked = true;
  passInp.value = 'TopSecret#2026';

  await ctrl.handleExport('file');
  assert.equal(downloaded.length, 1);
  assert.equal(downloaded[0].fileName, 'acv-backup-20261224.json');
  assert.deepEqual(apiLog.find((c) => c.route === '/config-backup-export').body, {
    includeCredentials: true,
    passphrase: 'TopSecret#2026'
  });

  await ctrl.handleExport('copy');
  assert.equal(copied.length, 1);
  assert.equal(JSON.parse(copied[0]).encrypted, true);

  // 2. 非法 JSON 拦截 + 合法备份预览与确认导入
  await ctrl.handleImportFileSelected({ text: async () => '{bad-json' });
  assert.equal(root.getElementById('ag-cbs-import-preview').hidden, true);
  assert.equal(root.getElementById('ag-cbs-backup-feedback').getAttribute('data-tone'), 'error');

  await ctrl.handleImportFileSelected({ text: async () => JSON.stringify({ version: 1, encrypted: true }) });
  const previewBox = root.getElementById('ag-cbs-import-preview');
  assert.equal(previewBox.hidden, false);
  assert.match(root.getElementById('ag-cbs-preview-sections').textContent, /外部模型与提供方/);

  await ctrl.handleConfirmImport();
  assert.equal(previewBox.hidden, true);
  assert.match(root.getElementById('ag-cbs-backup-feedback').textContent, /snap-pre-import-99/);
  assert.equal(refreshedEvents.length, 1);
  assert.equal(dispatchedEvents.some((e) => e.type === 'ag:config-backup-imported'), true);

  // 3. 三段式渠道切换：folder -> gist -> webdav 并保存 + test / push / pull
  root.getElementById('ag-cbs-tab-gist').click();
  assert.equal(root.getElementById('ag-cbs-pane-folder').hidden, true);
  assert.equal(root.getElementById('ag-cbs-pane-gist').hidden, false);
  assert.equal(root.getElementById('ag-cbs-pane-webdav').hidden, true);
  root.getElementById('ag-cbs-inp-gist-id').value = 'gist-abc-123';
  root.getElementById('ag-cbs-inp-gist-token').value = 'ghp_live_secret_token';
  await ctrl.handleSaveSyncConfig();
  const gistSaveCall = apiLog.filter((c) => c.route === '/config-sync-save').pop();
  assert.equal(gistSaveCall.body.provider, 'gist');
  assert.equal(gistSaveCall.body.gistId, 'gist-abc-123');
  assert.equal(gistSaveCall.body.gistToken, 'ghp_live_secret_token');
  assert.equal(root.getElementById('ag-cbs-inp-gist-token').value, '', '保存后应清空明文令牌输入框');

  root.getElementById('ag-cbs-tab-webdav').click();
  assert.equal(root.getElementById('ag-cbs-pane-gist').hidden, true);
  assert.equal(root.getElementById('ag-cbs-pane-webdav').hidden, false);
  root.getElementById('ag-cbs-inp-webdav-url').value = 'https://dav.example.com/acv/';
  root.getElementById('ag-cbs-inp-webdav-user').value = 'elvis';
  root.getElementById('ag-cbs-inp-webdav-pass').value = 'app-pass-456';
  await ctrl.handleSaveSyncConfig();
  const davSaveCall = apiLog.filter((c) => c.route === '/config-sync-save').pop();
  assert.equal(davSaveCall.body.provider, 'webdav');
  assert.equal(davSaveCall.body.webdavUrl, 'https://dav.example.com/acv/');
  assert.equal(davSaveCall.body.webdavUsername, 'elvis');
  assert.equal(davSaveCall.body.webdavPassword, 'app-pass-456');

  await ctrl.handleRunSyncAction('test');
  await ctrl.handleRunSyncAction('push');
  await ctrl.handleRunSyncAction('pull');
  const runActions = apiLog.filter((c) => c.route === '/config-sync-run').map((c) => c.body.action);
  assert.deepEqual(runActions, ['test', 'push', 'pull']);
  assert.equal(refreshedEvents.length, 2, 'Pull 成功后应触发设置刷新');

  // 4. 快照默认折叠、展开后仅显示最近 10 份并支持一键恢复
  const snapToggleBtn = root.getElementById('ag-cbs-btn-toggle-snapshots');
  const snapBody = root.getElementById('ag-cbs-snapshots-body');
  assert.equal(snapToggleBtn.getAttribute('aria-expanded'), 'false');
  assert.equal(snapBody.hidden, true);
  snapToggleBtn.click();
  assert.equal(snapToggleBtn.getAttribute('aria-expanded'), 'true');
  assert.equal(snapBody.hidden, false);
  const snapRows = root.getElementById('ag-cbs-snapshots-list').children;
  assert.equal(snapRows.length, 10, '最多展示最近 10 份安全快照');

  await ctrl.handleRestoreSnapshot('snap-03');
  const restoreCall = apiLog.find((c) => c.route === '/config-backup-restore-snapshot');
  assert.deepEqual(restoreCall.body, { snapshotId: 'snap-03' });
  assert.match(root.getElementById('ag-cbs-snapshots-feedback').textContent, /snap-03/);
  assert.equal(refreshedEvents.length, 3, '快照恢复成功后应触发设置刷新');

  // 5. Remote Control 多账号 MCP 双开关持久化与防回跳保护
  await ctrl.handleToggleRemoteMcp('remoteControlMcpEnabled');
  assert.equal(root.getElementById('ag-cbs-sw-remoteControlMcpEnabled').getAttribute('aria-checked'), 'true');
  await ctrl.handleToggleRemoteMcp('remoteControlAllowSwitch');
  assert.equal(root.getElementById('ag-cbs-sw-remoteControlAllowSwitch').getAttribute('aria-checked'), 'true');
  assert.deepEqual(savedSettingsCalls[savedSettingsCalls.length - 1], {
    remoteControlMcpEnabled: true,
    remoteControlAllowSwitch: true
  });

  // 模拟旧快照轮询重绘，不应把已保存的开关弹回 false
  cbsUi.renderConfigBackupSyncSettings(root, {
    t: i18n.makeT('zh-CN'),
    lang: 'zh-CN',
    settings: { remoteControlMcpEnabled: false, remoteControlAllowSwitch: false }
  });
  assert.equal(root.getElementById('ag-cbs-sw-remoteControlMcpEnabled').getAttribute('aria-checked'), 'true');
  assert.equal(root.getElementById('ag-cbs-sw-remoteControlAllowSwitch').getAttribute('aria-checked'), 'true');
});

test('21 国语言全量契约与热切换零残留验证', async () => {
  const i18n = loadI18nRuntime();
  assert.equal(PANEL_LANGUAGES.length, 21);

  for (const key of REQUIRED_KEYS) {
    assert.ok(i18n.panelI18n[key], `PANEL_I18N 缺少键 ${key}`);
    const expectedPh = extractPlaceholders(i18n.panelI18n[key].en).join(',');
    for (const langSpec of PANEL_LANGUAGES) {
      const val = i18n.tForLang(langSpec.code, key);
      assert.ok(typeof val === 'string' && val.trim().length > 0 && val !== key, `${langSpec.code} 缺少有效译文: ${key}`);
      assert.equal(extractPlaceholders(val).join(','), expectedPh, `${langSpec.code} 占位符不匹配: ${key}`);
      assert.equal(COLOR_EMOJI_RE.test(val), false, `${langSpec.code} 译文含禁止的彩色 Emoji: ${key}`);
    }
  }

  // 在完整展开态 DOM 上连续切换 6 种语言（含 RTL 阿拉伯语），确认静态/动态区域零残留
  const html = cbsUi.buildConfigBackupSyncCardHtml({ t: i18n.makeT('zh-CN') });
  const { root, doc } = createHtmlMiniDom(html);
  const ctrl = cbsUi.initConfigBackupSyncSettings(root, {
    t: i18n.makeT('zh-CN'),
    lang: 'zh-CN',
    document: doc,
    autoLoad: false,
    request: async (route) => {
      if (route === '/config-sync-status') {
        return {
          ok: true,
          config: { provider: 'gist', hasGistToken: true, maskedGistToken: 'ghp_***1234', hasWebdavPassword: true },
          state: { lastPushAt: '2026-12-24T09:10:00.000Z', lastError: null }
        };
      }
      if (route === '/config-backup-snapshots') {
        return {
          ok: true,
          snapshots: [{ id: 'snap-lang-1', createdAt: '2026-12-24T09:00:00.000Z', reason: 'import', sizeBytes: 4096, appVersion: '1.1.24' }]
        };
      }
      if (route === '/config-backup-preview') {
        return {
          ok: true,
          meta: { appVersion: '1.1.24', exportedAt: '2026-12-24T08:30:00.000Z', encrypted: false, includeCredentials: false },
          sectionsSummary: { settings: 10, webhook: 2 }
        };
      }
      return { ok: true };
    }
  });
  await ctrl.refresh();
  await ctrl.handleImportFileSelected({ text: async () => '{}' });
  root.getElementById('ag-cbs-btn-toggle-snapshots').click();

  const probeLangs = ['en', 'ja', 'ar', 'de', 'ru', 'zh-TW'];
  for (const lang of probeLangs) {
    const tFn = i18n.makeT(lang);
    cbsUi.renderConfigBackupSyncSettings(root, { t: tFn, lang, isLightTheme: lang === 'en' });
    assert.equal(root.getElementById('ag-ns-sec-config-sync').querySelector('h2').textContent, tFn('cfgSync.secTitle'));
    assert.equal(root.getElementById('ag-cbs-btn-export').textContent, tFn('cfgSync.btnExportFile'));
    assert.equal(root.getElementById('ag-cbs-inp-passphrase').placeholder, tFn('cfgSync.passphrasePlaceholder'));
    assert.equal(root.getElementById('ag-cbs-inp-gist-token').placeholder, tFn('cfgSync.gistTokenSavedPlaceholder', { masked: 'ghp_***1234' }));
    assert.equal(root.getElementById('ag-cbs-title-remoteControlMcpEnabled').textContent, tFn('remoteMcp.readToggleTitle'));
    assert.ok(root.getElementById('ag-cbs-preview-sections').textContent.includes(tFn('cfgSync.section.webhook')), `${lang} 预览分区未刷新`);
    assert.ok(root.getElementById('ag-cbs-snapshots-list').textContent.includes(tFn('cfgSync.snapReasonImport')), `${lang} 快照原因未刷新`);
    assert.ok(root.getElementById('ag-cbs-snapshots-list').textContent.includes(tFn('cfgSync.snapRestoreBtn')), `${lang} 快照恢复按钮未刷新`);
    if (lang !== 'zh-TW') {
      assert.doesNotMatch(root.getElementById('ag-ns-sec-config-sync').textContent, /配置备份与跨设备同步/, `${lang} 切换后残留中文标题`);
    }
  }
});

test('严格国际化静态审计 + 设置页集成 + 桌面/IDE 双构建与体积零增长门禁', () => {
  const strictReport = runStrictI18nAudit({ rootDir: ROOT });
  assert.equal(strictReport.ok, true, `严格 i18n 审计失败: ${JSON.stringify(strictReport)}`);
  assert.equal(strictReport.totalViolations, 0);

  // 设置页挂载与搜索索引集成核验
  const pageHtml = settingsUi.buildNativeSettingsPageHtml();
  const pageCss = settingsUi.buildNativeSettingsPageCss();
  assert.match(pageHtml, /id="ag-ns-sec-config-sync"/);
  assert.match(pageHtml, /id="ag-cbs-remote-mcp-card"/);
  assert.match(pageCss, /\.ag-cbs-seg-btn/);

  const entries = settingsUi.buildPluginSettingsSearchIndex({ lang: 'zh-CN' });
  const hitSync = settingsUi.matchPluginSettingsSearch(entries, 'WebDAV');
  const hitMcp = settingsUi.matchPluginSettingsSearch(entries, 'Remote Control');
  assert.ok(hitSync.some((e) => e.id === 'updates.configSync'), '搜索 WebDAV 应命中跨设备云同步');
  assert.ok(hitMcp.some((e) => e.id === 'updates.remoteControlMcp'), '搜索 Remote Control 应命中手机端联动卡片');

  // 构建配置隔离校验
  assert.equal(IDE_EXCLUDED_RENDERER_MODULES.has('config-backup-sync-ui.js'), true);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-pro5-build-'));
  try {
    const deskOut = path.join(tmpDir, 'desktop.js');
    const ideOut = path.join(tmpDir, 'ide.js');
    const deskRes = buildRenderer({ rootDir: ROOT, targetFile: deskOut });
    const ideRes = buildRenderer({ rootDir: ROOT, targetFile: ideOut, target: 'ide' });

    const deskCode = fs.readFileSync(deskOut, 'utf8');
    const ideCode = fs.readFileSync(ideOut, 'utf8');

    assert.ok(deskCode.includes('AGConfigBackupSyncUI'), '桌面构建产物必须包含配置同步前端模块');
    assert.equal(ideCode.includes('AGConfigBackupSyncUI'), false, 'IDE 精简包不得混入桌面专属配置同步模块');
    assert.equal(ideCode.includes('ag-ns-sec-config-sync'), false, 'IDE 精简包不得混入桌面专属配置同步 DOM');
    assert.ok(ideRes.bytes < 7.6 * 1024 * 1024, `IDE 精简包超出 7.6 MiB 上限: ${ideRes.bytes}`);
    assert.ok(deskRes.bytes > 0);

    // 校验桌面与 IDE 产物均为合法 JavaScript 语法
    assert.doesNotThrow(() => new vm.Script(deskCode, { filename: 'desktop.js' }));
    assert.doesNotThrow(() => new vm.Script(ideCode, { filename: 'ide.js' }));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
