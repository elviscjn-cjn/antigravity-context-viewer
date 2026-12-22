'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const submitMod = require('../lib/meter-community-submit.js');
const collector = require('../lib/meter-collector.js');
const portalMod = require('../src/renderer/quick-issue-pr-portal.js');
const { PANEL_LANGUAGES } = require('../scripts/check-locales.js');

const REQUIRED_MODAL_I18N_KEYS = [
  'quickPortal.modal.title',
  'quickPortal.modal.closeAria',
  'quickPortal.modal.tabIssue',
  'quickPortal.modal.tabPr',
  'quickPortal.modal.statusChecking',
  'quickPortal.modal.statusGhReady',
  'quickPortal.modal.statusGhReadyAnon',
  'quickPortal.modal.statusTokenReady',
  'quickPortal.modal.statusFallback',
  'quickPortal.modal.refreshStatus',
  'quickPortal.modal.tokenToggle',
  'quickPortal.modal.tokenPlaceholder',
  'quickPortal.modal.tokenSaveLabel',
  'quickPortal.modal.tokenClearBtn',
  'quickPortal.modal.catFeedback',
  'quickPortal.modal.catBug',
  'quickPortal.modal.catFeature',
  'quickPortal.modal.issueTitleLabel',
  'quickPortal.modal.issueTitlePlaceholder',
  'quickPortal.modal.issueBodyLabel',
  'quickPortal.modal.issueBodyPlaceholder',
  'quickPortal.modal.envBadgeLabel',
  'quickPortal.modal.issueSubmitDirect',
  'quickPortal.modal.issueSubmitWeb',
  'quickPortal.modal.openInBrowser',
  'quickPortal.modal.submitting',
  'quickPortal.modal.issueSuccessTitle',
  'quickPortal.modal.prSuccessTitle',
  'quickPortal.modal.openCreated',
  'quickPortal.modal.submitAnother',
  'quickPortal.modal.prHeadLabel',
  'quickPortal.modal.prHeadPlaceholder',
  'quickPortal.modal.prBaseLabel',
  'quickPortal.modal.prTitleLabel',
  'quickPortal.modal.prTitlePlaceholder',
  'quickPortal.modal.prBodyLabel',
  'quickPortal.modal.prBodyPlaceholder',
  'quickPortal.modal.prChecklistHint',
  'quickPortal.modal.prSubmitDirect',
  'quickPortal.modal.prSubmitWeb',
  'quickPortal.modal.prWebCompareLink',
  'quickPortal.modal.aiHelperHeading',
  'quickPortal.modal.copyAiCodePrompt',
  'quickPortal.modal.viewContributing',
  'quickPortal.modal.errTitleRange',
  'quickPortal.modal.errBodyRange',
  'quickPortal.modal.errHeadFormat',
  'quickPortal.modal.errDirectFallback',
  'quickPortal.modal.webOpenedHint',
  'quickPortal.modal.tokenCleared'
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
      + '\nglobalThis.__tForLang = tForLang;',
    ctx
  );
  return {
    tForLang: (lang, key, vars) => ctx.__tForLang(lang, key, vars),
    makeT: (lang) => (key, vars) => ctx.__tForLang(lang, key, vars)
  };
}

function createInteractiveMiniDom() {
  const docListeners = new Map();
  const doc = {
    hidden: false,
    activeElement: null,
    elementsById: new Map(),
    documentElement: null,
    head: null,
    body: null,
    addEventListener(ev, fn) {
      if (!docListeners.has(ev)) docListeners.set(ev, []);
      docListeners.get(ev).push(fn);
    },
    removeEventListener(ev, fn) {
      const list = docListeners.get(ev);
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    },
    dispatchKeydown(key) {
      const ev = { key, code: key, preventDefault() {}, stopPropagation() {} };
      for (const fn of (docListeners.get('keydown') || []).slice()) fn(ev);
    },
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
        checked: false,
        value: '',
        placeholder: '',
        title: '',
        type: '',
        style: {},
        _rect: { left: 0, top: 0, width: 680, height: 520 },
        _textContent: '',
        focus() {
          doc.activeElement = el;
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
        get nextSibling() {
          if (!el.parentElement) return null;
          const idx = el.parentElement.children.indexOf(el);
          return idx >= 0 ? (el.parentElement.children[idx + 1] || null) : null;
        },
        getBoundingClientRect() {
          return el.hidden ? { left: 0, top: 0, width: 0, height: 0 } : el._rect;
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
          const ev = { target: el, stopPropagation() {}, preventDefault() {} };
          for (const fn of (listeners.get('click') || []).slice()) fn(ev);
        },
        setInputValue(val) {
          el.value = String(val ?? '');
          const ev = { target: el, stopPropagation() {}, preventDefault() {} };
          for (const fn of (listeners.get('input') || []).slice()) fn(ev);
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
            if (s.startsWith('.')) return s.split('.').filter(Boolean).every((c) => node.classList.contains(c));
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
            let idx = ancestors.length - 1;
            let cur = n.parentElement;
            while (cur && idx >= 0) {
              if (matchSimple(cur, ancestors[idx])) idx -= 1;
              cur = cur.parentElement;
            }
            return idx < 0;
          });
        },
        querySelector(sel) {
          return el.querySelectorAll(sel)[0] || null;
        }
      };
      return el;
    },
    createElementNS(_ns, tag) { return doc.createElement(tag); },
    getElementById(id) { return doc.elementsById.get(id) || null; },
    querySelectorAll(sel) { return doc.body ? doc.body.querySelectorAll(sel) : []; },
    querySelector(sel) { return doc.querySelectorAll(sel)[0] || null; }
  };
  doc.documentElement = doc.createElement('html');
  doc.head = doc.createElement('head');
  doc.body = doc.createElement('body');
  return doc;
}

test('1. 点击 acv-quick-issue-btn / acv-quick-pr-btn 原地弹出内嵌工作台、切换对应 Tab、聚焦输入并支持 Esc 与遮罩关闭', async () => {
  const i18n = loadI18nRuntime();
  const zhT = i18n.makeT('zh-CN');
  const doc = createInteractiveMiniDom();
  doc.documentElement.setAttribute('data-theme', 'light');

  const shadow = doc.createElement('div');
  const panel = doc.createElement('section');
  panel.id = 'panel';
  const actions = doc.createElement('div');
  actions.className = 'panel-header-actions';
  panel.appendChild(actions);
  shadow.appendChild(panel);
  shadow.getElementById = (id) => doc.getElementById(id);

  let statusChecks = 0;
  const modalCtrl = portalMod.createQuickSubmitModalController({
    document: doc,
    t: zhT,
    getRuntimeMeta: () => ({ version: '1.0.98', runtimeMode: 'asar/full', platform: 'Win32' }),
    getStatus: async () => {
      statusChecks += 1;
      return { ok: true, ghAvailable: true, ghAuthenticated: true, ghLogin: 'alice', hasSavedToken: false };
    }
  });

  const topCtrl = portalMod.createQuickPortalPanelController({
    document: doc,
    shadow,
    t: zhT,
    composerController: modalCtrl,
    getRuntimeMeta: () => ({ version: '1.0.98', runtimeMode: 'asar/full', platform: 'Win32' })
  });
  assert.equal(topCtrl.render(), true);

  // 点击顶栏「提意见 Issue」按钮 -> 原地弹出内嵌模态框并激活 Issue Tab
  panel.querySelector('[data-testid="acv-quick-issue-btn"]').click();
  await new Promise((r) => setTimeout(r, 15));

  const modalEl = doc.querySelector('[data-testid="acv-quick-submit-modal"]');
  assert.ok(modalEl, '点击 Issue 入口应挂载 acv-quick-submit-modal');
  assert.equal(modalEl.hidden, false);
  assert.equal(modalEl.getAttribute('data-theme'), 'light', '应自动跟随宿主浅色主题');
  assert.equal(modalCtrl.getActiveTab(), 'issue');
  assert.equal(modalEl.querySelector('[data-testid="acv-submit-panel-issue"]').hidden, false);
  assert.equal(modalEl.querySelector('[data-testid="acv-submit-panel-pr"]').hidden, true);
  assert.equal(doc.activeElement, modalEl.querySelector('[data-testid="acv-issue-title-input"]'));
  assert.ok(modalEl.querySelector('[data-testid="acv-submit-channel-badge"]').textContent.includes('@alice'));
  assert.ok(statusChecks >= 1);

  // 按 Esc 键关闭模态框
  doc.dispatchKeydown('Escape');
  assert.equal(modalCtrl.isOpen(), false);
  assert.equal(modalEl.hidden, true);

  // 切换宿主深色主题后，点击顶栏「加功能 PR」按钮 -> 默认切到 PR Tab 并聚焦 Fork 分支输入
  doc.documentElement.setAttribute('data-theme', 'dark');
  panel.querySelector('[data-testid="acv-quick-pr-btn"]').click();
  await new Promise((r) => setTimeout(r, 15));

  assert.equal(modalCtrl.isOpen(), true);
  assert.equal(modalEl.hidden, false);
  assert.equal(modalEl.getAttribute('data-theme'), 'dark', '应自动跟随宿主深色主题');
  assert.equal(modalCtrl.getActiveTab(), 'pr');
  assert.equal(modalEl.querySelector('[data-testid="acv-submit-panel-pr"]').hidden, false);
  assert.equal(modalEl.querySelector('[data-testid="acv-submit-panel-issue"]').hidden, true);
  assert.equal(doc.activeElement, modalEl.querySelector('[data-testid="acv-pr-head-input"]'));

  // 点击遮罩关闭
  modalEl.click();
  assert.equal(modalCtrl.isOpen(), false);
  assert.equal(modalEl.hidden, true);

  topCtrl.dispose();
  modalCtrl.dispose();
});

test('2. 后端 gh CLI 通道：状态缓存、参数数组防注入、脱敏环境签名与临时文件清理（Issue + PR）', async () => {
  submitMod.clearCommunitySubmitCapabilityCache();

  // 2a. 状态探测、gh auth status 兜底与 60s 内存缓存生效 / force 刷新
  let probeExecCount = 0;
  const mockProbeRunner = async (args) => {
    probeExecCount += 1;
    if (args[0] === 'api') return { ok: false, stdout: '', stderr: 'offline', code: 1 };
    if (args[0] === 'auth' && args[1] === 'status') {
      return { ok: true, stdout: 'github.com\n  ✓ Logged in to github.com account dev-alice (keyring)\n', stderr: '', code: 0 };
    }
    return { ok: false, code: 1 };
  };
  const capRes = await submitMod.getCommunitySubmitCapability({
    cacheKey: 'unit-test-cache',
    nowMs: 1_700_000_000_000,
    ghRunner: mockProbeRunner
  });
  assert.equal(capRes.ok, true);
  assert.equal(capRes.ghAvailable, true);
  assert.equal(capRes.ghAuthenticated, true);
  assert.equal(capRes.ghLogin, 'dev-alice');
  assert.equal(capRes.hasSavedToken, false);
  assert.equal(capRes.fromCache, false);
  const callsAfterFirst = probeExecCount;

  // 30s 后仍在 60s TTL 内，应直接命中缓存不重复 spawn
  const capCached = await submitMod.getCommunitySubmitCapability({
    cacheKey: 'unit-test-cache',
    nowMs: 1_700_000_030_000,
    ghRunner: mockProbeRunner
  });
  assert.equal(capCached.fromCache, true);
  assert.equal(capCached.ghLogin, 'dev-alice');
  assert.equal(probeExecCount, callsAfterFirst);

  // force: true 时跳过缓存重新探测
  const capForced = await submitMod.getCommunitySubmitCapability({
    cacheKey: 'unit-test-cache',
    nowMs: 1_700_000_035_000,
    force: true,
    ghRunner: mockProbeRunner
  });
  assert.equal(capForced.fromCache, false);
  assert.ok(probeExecCount > callsAfterFirst);
  submitMod.clearCommunitySubmitCapabilityCache();

  // 2b. Issue 直发：验证参数数组防 shell 注入、分类前缀、脱敏环境头与临时文件清理
  const capturedIssueCalls = [];
  let capturedIssueBody = '';
  let capturedIssueTmpPath = '';
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-community-submit-test-'));
  try {
    const issueRes = await submitMod.submitCommunityIssue(
      {
        title: 'Crash when typing $(whoami); rm -rf /',
        category: 'bug',
        body: 'Repro steps: open panel and press enter.',
        runtimeMeta: {
          version: '1.0.98',
          runtimeMode: 'asar/full',
          platform: 'Win32 C:\\Users\\secret_user\\token=ghp_1234567890abcdef'
        }
      },
      {
        tmpDir,
        ghRunner: async (args, meta) => {
          assert.equal(meta.windowsHide, true, '所有 gh 执行必须启用 windowsHide: true');
          if (args[0] === 'api' && args[1] === 'user') {
            return { ok: true, stdout: 'dev-alice\n', stderr: '', code: 0 };
          }
          capturedIssueCalls.push(args.slice());
          const bfIdx = args.indexOf('--body-file');
          assert.ok(bfIdx > 0);
          capturedIssueTmpPath = args[bfIdx + 1];
          assert.equal(fs.existsSync(capturedIssueTmpPath), true, '执行期间临时正文文件应存在');
          capturedIssueBody = fs.readFileSync(capturedIssueTmpPath, 'utf8');
          return {
            ok: true,
            stdout: 'https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/461\n',
            stderr: '',
            code: 0
          };
        }
      }
    );

    assert.equal(issueRes.ok, true);
    assert.equal(issueRes.channel, 'gh-cli');
    assert.equal(issueRes.issueNumber, 461);
    assert.equal(issueRes.issueUrl, 'https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/461');
    assert.equal(capturedIssueCalls.length, 1);
    assert.deepEqual(capturedIssueCalls[0].slice(0, 7), [
      'issue', 'create',
      '--repo', 'elviscjn-cjn/antigravity-context-viewer',
      '--title', '[Bug] Crash when typing $(whoami); rm -rf /',
      '--body-file'
    ]);
    assert.equal(fs.existsSync(capturedIssueTmpPath), false, '提交结束后临时正文文件必须立即清理');
    assert.ok(capturedIssueBody.includes('Repro steps: open panel and press enter.'));
    assert.ok(capturedIssueBody.includes('v1.0.98 | asar/full | Windows'));
    assert.equal(/secret_user|ghp_|C:\\/i.test(capturedIssueBody), false, '正文环境签名不得泄露本机路径或 Token');

    // 2c. PR 严格拦截恶意 head / base（拒绝以 - 开头、..、shell 元字符）
    const maliciousHeads = [
      '--repo=evil/repo:main',
      '-alice:feat/x',
      'alice:-bad-branch',
      'alice:feat/../../etc/passwd',
      'alice:feat/x;rm -rf /',
      'no-colon-branch'
    ];
    let ghCalledForBadPr = false;
    for (const badHead of maliciousHeads) {
      const badRes = await submitMod.submitCommunityPr(
        {
          title: 'feat(ui): test bad head',
          head: badHead,
          base: 'main',
          body: 'Test description'
        },
        {
          ghRunner: async () => {
            ghCalledForBadPr = true;
            return { ok: true, stdout: '' };
          }
        }
      );
      assert.equal(badRes.ok, false, `非法 head "${badHead}" 必须被拦截`);
      assert.equal(badRes.reason, 'invalid_head');
    }
    assert.equal(ghCalledForBadPr, false, '非法 head 拦截时绝不得调用 ghRunner');

    const badBaseRes = await submitMod.submitCommunityPr({
      title: 'feat(ui): test bad base',
      head: 'alice:feat/ok',
      base: '--evil',
      body: 'Test description'
    });
    assert.equal(badBaseRes.ok, false);
    assert.equal(badBaseRes.reason, 'invalid_base');

    // 2d. 合法 PR 直发：验证参数数组、自动补齐 - [x] 清单与临时文件清理
    const capturedPrCalls = [];
    let capturedPrBody = '';
    let capturedPrTmpPath = '';
    const prRes = await submitMod.submitCommunityPr(
      {
        title: 'feat(community): inline submission studio',
        head: 'dev-alice:feat/inline-studio',
        base: 'main',
        body: 'Added inline composer for Issue & PR submission.',
        checklistConfirmed: true,
        runtimeMeta: { version: '1.0.98', runtimeMode: 'live-http/full', platform: 'MacIntel' }
      },
      {
        tmpDir,
        ghRunner: async (args, meta) => {
          assert.equal(meta.windowsHide, true);
          if (args[0] === 'api' && args[1] === 'user') {
            return { ok: true, stdout: 'dev-alice\n', stderr: '', code: 0 };
          }
          capturedPrCalls.push(args.slice());
          const bfIdx = args.indexOf('--body-file');
          capturedPrTmpPath = args[bfIdx + 1];
          capturedPrBody = fs.readFileSync(capturedPrTmpPath, 'utf8');
          return {
            ok: true,
            stdout: 'https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/462\n',
            stderr: '',
            code: 0
          };
        }
      }
    );

    assert.equal(prRes.ok, true);
    assert.equal(prRes.channel, 'gh-cli');
    assert.equal(prRes.prNumber, 462);
    assert.equal(prRes.prUrl, 'https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/462');
    assert.deepEqual(capturedPrCalls[0].slice(0, 11), [
      'pr', 'create',
      '--repo', 'elviscjn-cjn/antigravity-context-viewer',
      '--base', 'main',
      '--head', 'dev-alice:feat/inline-studio',
      '--title', 'feat(community): inline submission studio',
      '--body-file'
    ]);
    assert.equal(fs.existsSync(capturedPrTmpPath), false, 'PR 提交后临时文件必须立即清理');
    assert.ok(capturedPrBody.includes('- [x] '), '未自带任务清单时必须自动补齐 - [x] 清单');
    assert.ok(capturedPrBody.includes('v1.0.98 | live-http/full | macOS'));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('3. 后端可选本地 Token GitHub API 双通道与设置持久化脱敏（不向前端回显明文 PAT）', async () => {
  const receivedRequests = [];
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const bodyStr = Buffer.concat(chunks).toString('utf8');
      const parsed = bodyStr ? JSON.parse(bodyStr) : {};
      receivedRequests.push({
        method: req.method,
        url: req.url,
        auth: req.headers.authorization || '',
        body: parsed
      });
      if (req.headers.authorization === 'Bearer ghp_invalid_token_value_12345') {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ message: 'Bad credentials for ghp_invalid_token_value_12345' }));
        return;
      }
      if (req.url === '/repos/elviscjn-cjn/antigravity-context-viewer/issues') {
        res.writeHead(201, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          number: 501,
          html_url: 'https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/501'
        }));
        return;
      }
      if (req.url === '/repos/elviscjn-cjn/antigravity-context-viewer/pulls') {
        res.writeHead(201, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          number: 502,
          html_url: 'https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/502'
        }));
        return;
      }
      res.writeHead(404);
      res.end();
    });
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const apiBaseUrl = `http://127.0.0.1:${port}`;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-community-pat-test-'));
  const settingsPath = path.join(tmpDir, 'settings.json');

  try {
    const secretPat = 'ghp_testSecretTokenForUnitTest987654';
    // 1) 显式传入 Token + saveToken: true 创建 Issue，验证 API 通道成功并安全落盘
    const issueApiRes = await collector.submitCommunityIssue(
      {
        title: 'Improve dark contrast on quota chart',
        category: 'feature',
        body: 'Please soften chart grid borders in dark theme.',
        githubToken: secretPat,
        saveToken: true,
        runtimeMeta: { version: '1.0.98', runtimeMode: 'asar/full', platform: 'Linux' }
      },
      { settingsPath, apiBaseUrl, useProxy: false }
    );
    assert.equal(issueApiRes.ok, true);
    assert.equal(issueApiRes.channel, 'github-api');
    assert.equal(issueApiRes.issueNumber, 501);
    assert.equal(receivedRequests[0].auth, `Bearer ${secretPat}`);
    assert.equal(receivedRequests[0].body.title, '[Feature] Improve dark contrast on quota chart');

    // 2) getPluginSettings 仅暴露 hasCommunityGithubPat: true，绝不返回明文 PAT
    const publicSettings = collector.getPluginSettings(settingsPath);
    assert.equal(publicSettings.hasCommunityGithubPat, true);
    assert.equal(publicSettings.uiPreferences.hasCommunityGithubPat, true);
    assert.equal(publicSettings.uiPreferences.communityGithubPat, undefined);

    // 3) 不再传 githubToken，直接走本地已存 PAT 提交 PR，自动附带 - [x] 清单
    const prApiRes = await collector.submitCommunityPr(
      {
        title: 'fix(ui): soften dark grid border',
        head: 'bob:fix/grid-border',
        base: 'main',
        body: 'Adjusted border alpha from 0.2 to 0.12.'
      },
      { settingsPath, apiBaseUrl, useProxy: false }
    );
    assert.equal(prApiRes.ok, true);
    assert.equal(prApiRes.channel, 'github-api');
    assert.equal(prApiRes.prNumber, 502);
    assert.equal(receivedRequests[1].auth, `Bearer ${secretPat}`);
    assert.equal(receivedRequests[1].body.head, 'bob:fix/grid-border');
    assert.ok(receivedRequests[1].body.body.includes('- [x] '));

    // 4) 失败 Token 报错必须脱敏且返回 fallbackWeb: true
    const badToken = 'ghp_invalid_token_value_12345';
    const failRes = await collector.submitCommunityIssue(
      {
        title: 'Test auth failure',
        body: 'Should degrade cleanly.',
        githubToken: badToken
      },
      { settingsPath, apiBaseUrl, useProxy: false }
    );
    assert.equal(failRes.ok, false);
    assert.equal(failRes.fallbackWeb, true);
    assert.equal(failRes.reason, 'auth_failed');
    assert.equal(failRes.message.includes(badToken), false, '错误消息严禁泄露 Token 原文');
  } finally {
    server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('4. 前端表单完整交互：直发成功原地回显 #编号、无 gh 时网页预填兜底零丢字、AI 提示词拼入功能标题', async () => {
  const i18n = loadI18nRuntime();
  const zhT = i18n.makeT('zh-CN');

  // === 场景 A：本机 gh 已登录 -> 原地直发 Issue & PR 并回显 #编号 ===
  const docA = createInteractiveMiniDom();
  const openedA = [];
  const copiedA = [];
  const submittedIssues = [];
  const submittedPrs = [];

  const ctrlA = portalMod.createQuickSubmitModalController({
    document: docA,
    t: zhT,
    copiedFeedbackMs: 30,
    getRuntimeMeta: () => ({ version: '1.0.98', runtimeMode: 'asar/full', platform: 'Win32' }),
    getStatus: async () => ({ ok: true, ghAvailable: true, ghAuthenticated: true, ghLogin: 'octocat', hasSavedToken: false }),
    submitIssue: async (p) => {
      submittedIssues.push(p);
      return { ok: true, channel: 'gh-cli', issueNumber: 888, issueUrl: 'https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/888' };
    },
    submitPr: async (p) => {
      submittedPrs.push(p);
      return { ok: true, channel: 'gh-cli', prNumber: 889, prUrl: 'https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/889' };
    },
    openExternal: (u) => { openedA.push(u); return { ok: true }; },
    copyText: (txt) => { copiedA.push(txt); return true; }
  });

  ctrlA.open('issue');
  await new Promise((r) => setTimeout(r, 15));
  const modalA = ctrlA.getModalElement();
  assert.equal(modalA.querySelector('[data-testid="acv-issue-submit-btn"]').textContent, '直接在插件内发送 Issue');

  modalA.querySelector('[data-testid="acv-issue-cat-feature"]').click();
  modalA.querySelector('[data-testid="acv-issue-title-input"]').setInputValue('支持导出 CSV 统计表');
  modalA.querySelector('[data-testid="acv-issue-body-input"]').setInputValue('希望在统计面板中一键导出 CSV 文件便于月度对账。');
  modalA.querySelector('[data-testid="acv-issue-submit-btn"]').click();
  await new Promise((r) => setTimeout(r, 15));

  assert.equal(submittedIssues.length, 1);
  assert.equal(submittedIssues[0].category, 'feature');
  assert.equal(submittedIssues[0].title, '支持导出 CSV 统计表');
  assert.equal(modalA.querySelector('[data-testid="acv-submit-success"]').hidden, false);
  assert.ok(modalA.querySelector('[data-testid="acv-submit-success-text"]').textContent.includes('#888'));
  modalA.querySelector('[data-testid="acv-submit-success-open"]').click();
  assert.equal(openedA[0], 'https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/888');

  // 切换到 PR 页签并直接发起 PR
  modalA.querySelector('[data-testid="acv-submit-tab-pr"]').click();
  modalA.querySelector('[data-testid="acv-pr-head-input"]').setInputValue('octocat:feat/csv-export');
  modalA.querySelector('[data-testid="acv-pr-title-input"]').setInputValue('feat(export): add CSV billing export');
  modalA.querySelector('[data-testid="acv-pr-body-input"]').setInputValue('Implemented CSV export and unit tests.');
  modalA.querySelector('[data-testid="acv-pr-submit-btn"]').click();
  await new Promise((r) => setTimeout(r, 15));

  assert.equal(submittedPrs.length, 1);
  assert.equal(submittedPrs[0].head, 'octocat:feat/csv-export');
  assert.equal(submittedPrs[0].checklistConfirmed, true);
  assert.ok(modalA.querySelector('[data-testid="acv-submit-success-text"]').textContent.includes('#889'));

  // 点击 PR 页签底部「复制 AI 写代码提 PR 提示词」，验证刚填写的 PR 标题已拼入提示词
  modalA.querySelector('[data-testid="acv-modal-copy-ai-prompt-btn"]').click();
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(copiedA.length, 1);
  assert.ok(copiedA[0].includes('feat(export): add CSV billing export'));
  ctrlA.dispose();

  // === 场景 B：无 gh 且无 Token -> 填好内容后走网页预填兜底，标题与正文一字不丢 ===
  const docB = createInteractiveMiniDom();
  const openedB = [];
  const ctrlB = portalMod.createQuickSubmitModalController({
    document: docB,
    t: zhT,
    getRuntimeMeta: () => ({ version: '1.0.98', runtimeMode: 'live-http/compact', platform: 'MacIntel' }),
    getStatus: async () => ({ ok: true, ghAvailable: false, ghAuthenticated: false, ghLogin: '', hasSavedToken: false }),
    openExternal: (u) => { openedB.push(u); return { ok: true }; }
  });

  ctrlB.open('issue');
  await new Promise((r) => setTimeout(r, 15));
  const modalB = ctrlB.getModalElement();
  assert.equal(modalB.querySelector('[data-testid="acv-submit-channel-badge"]').getAttribute('data-tone'), 'fallback');
  assert.equal(modalB.querySelector('[data-testid="acv-issue-submit-btn"]').textContent, '带已填内容打开 GitHub 提交');

  modalB.querySelector('[data-testid="acv-issue-cat-bug"]').click();
  modalB.querySelector('[data-testid="acv-issue-title-input"]').setInputValue('窄窗下热力图悬浮提示位置偏移');
  modalB.querySelector('[data-testid="acv-issue-body-input"]').setInputValue('当面板宽度缩到 380px 时，悬浮卡片右侧略微被裁切。');
  modalB.querySelector('[data-testid="acv-issue-submit-btn"]').click();
  await new Promise((r) => setTimeout(r, 15));

  assert.equal(openedB.length, 1);
  const issueWebUrl = new URL(openedB[0]);
  assert.equal(issueWebUrl.pathname, '/elviscjn-cjn/antigravity-context-viewer/issues/new');
  assert.equal(issueWebUrl.searchParams.get('title'), '[Bug] 窄窗下热力图悬浮提示位置偏移');
  const issueWebBody = issueWebUrl.searchParams.get('body');
  assert.ok(issueWebBody.includes('当面板宽度缩到 380px 时，悬浮卡片右侧略微被裁切。'));
  assert.ok(issueWebBody.includes('v1.0.98 | live-http/compact | macOS'));

  // 切到 PR 页签填好内容走 Compare 预填页兜底
  modalB.querySelector('[data-testid="acv-submit-tab-pr"]').click();
  modalB.querySelector('[data-testid="acv-pr-head-input"]').setInputValue('alice:fix/tooltip-clamp');
  modalB.querySelector('[data-testid="acv-pr-title-input"]').setInputValue('fix(heatmap): clamp tooltip inside narrow viewport');
  modalB.querySelector('[data-testid="acv-pr-body-input"]').setInputValue('Clamped tooltip right edge and verified under 380px width.');
  modalB.querySelector('[data-testid="acv-pr-submit-btn"]').click();
  await new Promise((r) => setTimeout(r, 15));

  assert.equal(openedB.length, 2);
  const prWebUrl = new URL(openedB[1]);
  assert.equal(prWebUrl.pathname, '/elviscjn-cjn/antigravity-context-viewer/compare/main...alice%3Afix%2Ftooltip-clamp');
  assert.equal(prWebUrl.searchParams.get('expand'), '1');
  assert.equal(prWebUrl.searchParams.get('title'), 'fix(heatmap): clamp tooltip inside narrow viewport');
  const prWebBody = prWebUrl.searchParams.get('body');
  assert.ok(prWebBody.includes('Clamped tooltip right edge and verified under 380px width.'));
  assert.ok(prWebBody.includes('- [x] '));
  ctrlB.dispose();
});

test('5. 21 国语言 100% 对齐新增内嵌工作台词条，且前后端双通道桥接与打包产物完整就位', () => {
  const i18n = loadI18nRuntime();
  const forbiddenRe = /全景驾驶舱|驾驶舱|武器库/;

  assert.equal(PANEL_LANGUAGES.length, 21);
  for (const spec of PANEL_LANGUAGES) {
    for (const key of REQUIRED_MODAL_I18N_KEYS) {
      const val = i18n.tForLang(spec.code, key, { login: 'octocat', num: 123 });
      assert.equal(typeof val, 'string', `${spec.code}:${key} 必须为字符串`);
      assert.ok(val.trim().length > 0 && val !== key, `${spec.code}:${key} 不能为空或回退为原始键名`);
      assert.equal(forbiddenRe.test(val), false, `${spec.code}:${key} 不得包含禁用词: ${val}`);
    }
    assert.ok(i18n.tForLang(spec.code, 'quickPortal.modal.statusGhReady', { login: 'octocat' }).includes('@octocat'));
    assert.ok(i18n.tForLang(spec.code, 'quickPortal.modal.issueSuccessTitle', { num: 123 }).includes('#123'));
    assert.ok(i18n.tForLang(spec.code, 'quickPortal.modal.prSuccessTitle', { num: 456 }).includes('#456'));
  }

  // 验证多语种实时切换（zh-CN / en / ja / ar）在模态框中即时生效
  const doc = createInteractiveMiniDom();
  const ctrl = portalMod.createQuickSubmitModalController({ document: doc });
  ctrl.open('issue');
  const expectedTitles = [
    ['zh-CN', '社区直通提交工作台'],
    ['en', 'Community Submission Studio'],
    ['ja', 'コミュニティ直接送信スタジオ'],
    ['ar', 'منصة الإرسال المباشر للمجتمع']
  ];
  for (const [lang, expected] of expectedTitles) {
    ctrl.setTranslator(i18n.makeT(lang));
    assert.equal(ctrl.getModalElement().querySelector('[data-testid="acv-submit-modal-title"]').textContent, expected);
  }
  ctrl.dispose();

  // 验证 IPC / Preload / Live HTTP / HostTransport / 打包产物接线齐全
  const mainSrc = fs.readFileSync(path.join(ROOT, 'lib', 'meter-main.js'), 'utf8');
  const preloadSrc = fs.readFileSync(path.join(ROOT, 'lib', 'modular-installer.js'), 'utf8');
  const liveHostSrc = fs.readFileSync(path.join(ROOT, 'lib', 'live-host.js'), 'utf8');
  const sidecarSrc = fs.readFileSync(path.join(ROOT, 'sidecars', 'panel', 'main.mjs'), 'utf8');
  const transportSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'host-transport.js'), 'utf8');
  const builtRenderer = fs.readFileSync(path.join(ROOT, 'lib', 'meter-renderer.js'), 'utf8');

  for (const ch of ['context-meter:community-submit-status', 'context-meter:community-submit-issue', 'context-meter:community-submit-pr']) {
    assert.ok(mainSrc.includes(ch), `meter-main.js 应注册 IPC 通道 ${ch}`);
    assert.ok(preloadSrc.includes(ch), `modular-installer.js preload 应暴露 IPC 通道 ${ch}`);
  }
  for (const route of ['/community-submit-status', '/community-submit-issue', '/community-submit-pr']) {
    assert.ok(liveHostSrc.includes(route), `live-host.js 应注册路由 ${route}`);
    assert.ok(sidecarSrc.includes(route), `sidecars/panel/main.mjs 应注册路由 ${route}`);
    assert.ok(transportSrc.includes(route), `host-transport.js 应注册路由 ${route}`);
    assert.ok(builtRenderer.includes(route), `lib/meter-renderer.js 应包含路由 ${route}`);
  }
  assert.ok(builtRenderer.includes('acv-quick-submit-modal'));
  assert.ok(builtRenderer.includes('createQuickSubmitModalController'));
});

test('6. live-host HTTP 桥接真实鉴权与 /community-submit-status、/community-submit-issue 校验闭环', async () => {
  const liveHost = require('../lib/live-host.js');
  const secret = 'test-community-submit-secret';
  const origin = 'http://127.0.0.1:42999';
  const handler = liveHost.createLiveRequestHandler({
    secret,
    api: { origin, origins: [origin] },
    rootDir: ROOT
  });
  const srv = http.createServer(handler);
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  const port = srv.address().port;

  const sendReq = (method, reqPath, body = null, headers = {}) => new Promise((resolve, reject) => {
    const raw = body !== null ? JSON.stringify(body) : null;
    const req = http.request({
      hostname: '127.0.0.1',
      port,
      path: reqPath,
      method,
      headers: {
        Origin: origin,
        ...(raw !== null ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(raw) } : {}),
        ...headers
      }
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try { json = text ? JSON.parse(text) : null; } catch { }
        resolve({ status: res.statusCode, json, text });
      });
    });
    req.on('error', reject);
    if (raw !== null) req.write(raw);
    req.end();
  });

  try {
    // 无鉴权 token 拒绝 403
    const unauth = await sendReq('POST', '/community-submit-status', {});
    assert.equal(unauth.status, 403);

    // 携带合法 token 查询状态
    const statusRes = await sendReq('POST', '/community-submit-status', {}, { 'X-AG-Context-Token': secret });
    assert.equal(statusRes.status, 200);
    assert.equal(statusRes.json.ok, true);
    assert.equal(typeof statusRes.json.ghAvailable, 'boolean');
    assert.equal(typeof statusRes.json.ghAuthenticated, 'boolean');
    assert.equal(typeof statusRes.json.hasSavedToken, 'boolean');

    // 提交过短标题触发服务端严格校验
    const badIssue = await sendReq('POST', '/community-submit-issue', { title: 'a', body: 'valid body text' }, { 'X-AG-Context-Token': secret });
    assert.equal(badIssue.status, 200);
    assert.equal(badIssue.json.ok, false);
    assert.equal(badIssue.json.reason, 'invalid_title');

    // 提交非法 PR head 触发服务端防选项注入校验
    const badPr = await sendReq('POST', '/community-submit-pr', { title: 'valid pr title', head: '--evil:main', body: 'valid pr body' }, { 'X-AG-Context-Token': secret });
    assert.equal(badPr.status, 200);
    assert.equal(badPr.json.ok, false);
    assert.equal(badPr.json.reason, 'invalid_head');
  } finally {
    srv.close();
  }
});
