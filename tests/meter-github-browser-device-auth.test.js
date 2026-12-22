'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { EventEmitter } = require('node:events');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const core = require('../lib/meter-core.js');
const submitMod = require('../lib/meter-community-submit.js');
const collector = require('../lib/meter-collector.js');
const portalMod = require('../src/renderer/quick-issue-pr-portal.js');
const { PANEL_LANGUAGES } = require('../scripts/check-locales.js');

const NEW_AUTH_AND_X_KEYS = [
  'quickPortal.modal.statusOAuthReady',
  'quickPortal.modal.statusOAuthReadyAnon',
  'quickPortal.modal.browserAuthBtn',
  'quickPortal.modal.browserAuthStarting',
  'quickPortal.modal.browserAuthTitle',
  'quickPortal.modal.browserAuthCodeCopied',
  'quickPortal.modal.browserAuthWaiting',
  'quickPortal.modal.browserAuthCopyCode',
  'quickPortal.modal.browserAuthCopied',
  'quickPortal.modal.browserAuthOpenPage',
  'quickPortal.modal.browserAuthCancel',
  'quickPortal.modal.browserAuthSuccess',
  'quickPortal.modal.browserAuthExpired',
  'quickPortal.modal.browserAuthDenied',
  'quickPortal.modal.browserAuthFailed',
  'quickPortal.modal.disconnectAuth',
  'quickPortal.modal.disconnectedHint',
  'quickPortal.modal.xChannelBtn',
  'quickPortal.modal.xOpenedHint'
];

const COLOR_EMOJI_RE = /[\u{1F300}-\u{1FAFF}\u26A1\u2705\u274C\uFE0F]/gu;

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
        _textContent: '',
        focus() { doc.activeElement = el; },
        get id() { return attrs.get('id') || ''; },
        set id(v) {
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
        setAttribute(k, v) {
          attrs.set(String(k), String(v));
          if (k === 'id' && v) doc.elementsById.set(String(v), el);
        },
        getAttribute(k) { return attrs.has(String(k)) ? attrs.get(String(k)) : null; },
        removeAttribute(k) { attrs.delete(String(k)); },
        appendChild(child) {
          if (!child) return child;
          if (child.parentElement) child.remove();
          child.parentElement = el;
          el.children.push(child);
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
          return all.filter((n) => matchSimple(n, String(sel || '').trim()));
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

test('1. 纯 Node GitHub OAuth Device Flow 完整闭环：申请验证码 -> authorization_pending -> 换取 Token -> /user 校验 -> 0o600 落盘 -> 直接在插件内发 Issue', async () => {
  submitMod.clearCommunitySubmitCapabilityCache();
  const mockOAuthToken = 'gho_mockDeviceFlowToken9988776655';
  const requests = [];
  let tokenPollAttempt = 0;

  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const rawBody = Buffer.concat(chunks).toString('utf8');
      requests.push({
        method: req.method,
        url: req.url,
        accept: req.headers.accept || '',
        auth: req.headers.authorization || '',
        body: rawBody
      });

      if (req.method === 'POST' && req.url === '/login/device/code') {
        assert.ok(rawBody.includes('scope=public_repo'), 'Device Flow 必须申请 public_repo 权限');
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          device_code: 'mock_device_code_1129',
          user_code: 'ABCD-1234',
          verification_uri: 'https://github.com/login/device',
          expires_in: 900,
          interval: 0.05
        }));
        return;
      }

      if (req.method === 'POST' && req.url === '/login/oauth/access_token') {
        tokenPollAttempt += 1;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        if (tokenPollAttempt === 1) {
          res.end(JSON.stringify({ error: 'authorization_pending' }));
          return;
        }
        if (tokenPollAttempt === 2) {
          res.end(JSON.stringify({ error: 'slow_down', interval: 0.05 }));
          return;
        }
        res.end(JSON.stringify({
          access_token: mockOAuthToken,
          token_type: 'bearer',
          scope: 'public_repo'
        }));
        return;
      }

      if (req.method === 'GET' && req.url === '/user') {
        assert.equal(req.headers.authorization, `Bearer ${mockOAuthToken}`);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ login: 'elvis-browser-user' }));
        return;
      }

      if (req.method === 'POST' && req.url === '/repos/elviscjn-cjn/antigravity-context-viewer/issues') {
        assert.equal(req.headers.authorization, `Bearer ${mockOAuthToken}`);
        const parsed = JSON.parse(rawBody);
        res.writeHead(201, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          number: 777,
          html_url: 'https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/777',
          title: parsed.title
        }));
        return;
      }

      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ message: 'not found' }));
    });
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-oauth-device-flow-'));

  try {
    // 1) 启动纯 Node Device Flow
    const startRes = await collector.startGithubBrowserAuth(
      { preferEngine: 'device-flow', force: true },
      { stateDir, oauthBaseUrl: baseUrl, apiBaseUrl: baseUrl, useProxy: false }
    );
    assert.equal(startRes.ok, true);
    assert.equal(startRes.engine, 'device-flow');
    assert.equal(startRes.status, 'pending');
    assert.equal(startRes.userCode, 'ABCD-1234');
    assert.equal(startRes.verificationUri, 'https://github.com/login/device');
    assert.ok(startRes.sessionId);

    // 2) 第 1 次轮询 -> authorization_pending
    const poll1 = await collector.pollGithubBrowserAuth({ sessionId: startRes.sessionId }, { stateDir, useProxy: false });
    assert.equal(poll1.ok, true);
    assert.equal(poll1.status, 'pending');

    // 3) 第 2 次轮询 -> slow_down
    const poll2 = await collector.pollGithubBrowserAuth({ sessionId: startRes.sessionId }, { stateDir, useProxy: false });
    assert.equal(poll2.ok, true);
    assert.equal(poll2.status, 'pending');
    assert.equal(poll2.slowDown, true);

    // 4) 第 3 次轮询 -> 拿到 access_token -> /user 校验用户名 -> 安全落盘且不向前端泄露明文 token
    const poll3 = await collector.pollGithubBrowserAuth({ sessionId: startRes.sessionId }, { stateDir, useProxy: false });
    assert.equal(poll3.ok, true);
    assert.equal(poll3.status, 'authorized');
    assert.equal(poll3.login, 'elvis-browser-user');
    assert.equal(poll3.oauthAuthenticated, true);
    assert.equal(poll3.ready, true);
    assert.equal(poll3.access_token, undefined, '轮询响应不得向前端暴露明文 access_token');
    assert.equal(poll3.token, undefined, '轮询响应不得向前端暴露明文 token');

    // 校验本地存储文件 community_github_oauth_v1.json 存在且包含登录凭据
    const storeFile = path.join(stateDir, submitMod.COMMUNITY_OAUTH_FILENAME);
    assert.equal(fs.existsSync(storeFile), true, '应在本地状态目录创建 community_github_oauth_v1.json');
    const savedJson = JSON.parse(fs.readFileSync(storeFile, 'utf8'));
    assert.equal(savedJson.token, mockOAuthToken);
    assert.equal(savedJson.login, 'elvis-browser-user');

    // 5) 探测能力接口应立即反馈浏览器 OAuth 已就绪（即使没有安装 gh）
    const cap = await collector.getCommunitySubmitCapability({
      stateDir,
      force: true,
      ghAvailable: false,
      ghRunner: async () => ({ ok: false, code: 127 })
    });
    assert.equal(cap.ok, true);
    assert.equal(cap.oauthAuthenticated, true);
    assert.equal(cap.oauthLogin, 'elvis-browser-user');
    assert.equal(cap.connectedLogin, 'elvis-browser-user');
    assert.equal(cap.authSource, 'oauth-browser');
    assert.equal(cap.ready, true);

    // 6) 直接使用刚刚浏览器一键验证保存的 OAuth Token 原地发送 Issue
    const issueRes = await collector.submitCommunityIssue(
      {
        title: 'Add passwordless GitHub browser auth',
        category: 'feature',
        body: 'Verified via local Device Flow mock server and submitted directly.',
        runtimeMeta: { version: '1.0.98', runtimeMode: 'asar/full', platform: 'Win32' }
      },
      { stateDir, apiBaseUrl: baseUrl, useProxy: false, ghAvailable: false }
    );
    assert.equal(issueRes.ok, true);
    assert.equal(issueRes.channel, 'github-api');
    assert.equal(issueRes.authSource, 'oauth-browser');
    assert.equal(issueRes.issueNumber, 777);
    assert.equal(issueRes.issueUrl, 'https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/777');

    // 7) 断开连接后凭据文件被清理，不再处于已连接态
    const discRes = collector.disconnectGithubBrowserAuth({}, { stateDir });
    assert.equal(discRes.ok, true);
    assert.equal(fs.existsSync(storeFile), false, '断开连接后应删除本地 OAuth 凭据文件');
  } finally {
    server.close();
    fs.rmSync(stateDir, { recursive: true, force: true });
  }
});

test('2. 本机 gh auth login --web 引擎 A：严格 windowsHide: true 解析一次性验证码并在退出 0 后切换已授权', async () => {
  submitMod.clearCommunitySubmitCapabilityCache();
  let capturedSpawnArgs = null;
  let capturedSpawnOpts = null;
  let stdinWritten = '';
  let childRef = null;
  let killCount = 0;

  const makeMockChild = () => {
    const ch = new EventEmitter();
    ch.stdout = new EventEmitter();
    ch.stderr = new EventEmitter();
    ch.stdin = {
      write(chunk) { stdinWritten += String(chunk || ''); }
    };
    ch.kill = () => { killCount += 1; };
    return ch;
  };

  const startRes = await submitMod.startGithubBrowserAuth({
    preferEngine: 'gh-web',
    force: true,
    ghPath: 'mock-gh',
    disableOAuthFileStore: true,
    ghWebSpawner: (_bin, args, opts) => {
      capturedSpawnArgs = args.slice();
      capturedSpawnOpts = { ...opts };
      childRef = makeMockChild();
      setTimeout(() => {
        childRef.stderr.emit('data', '! First copy your one-time code: WXYZ-5678\nPress Enter to open https://github.com/login/device in your browser...\n');
      }, 10);
      return childRef;
    },
    ghRunner: async (args) => {
      if (args[0] === 'api' && args[1] === 'user') {
        return { ok: true, stdout: 'gh-web-user\n', stderr: '', code: 0 };
      }
      return { ok: false, code: 1 };
    }
  });

  assert.equal(startRes.ok, true);
  assert.equal(startRes.engine, 'gh-web');
  assert.equal(startRes.userCode, 'WXYZ-5678');
  assert.equal(startRes.verificationUri, 'https://github.com/login/device');
  assert.deepEqual(capturedSpawnArgs, ['auth', 'login', '--hostname', 'github.com', '--git-protocol', 'https', '--web']);
  assert.equal(capturedSpawnOpts.windowsHide, true, 'gh auth login --web 必须显式启用 windowsHide: true 零黑框');
  assert.ok(stdinWritten.includes('\n'), '拿到验证码后应自动推进 gh 子进程进入轮询等待态');

  const p1 = await submitMod.pollGithubBrowserAuth({ sessionId: startRes.sessionId });
  assert.equal(p1.ok, true);
  assert.equal(p1.status, 'pending');

  // 模拟用户在浏览器点击 Authorize 后 gh 子进程正常退出
  childRef.emit('exit', 0);
  await new Promise((r) => setTimeout(r, 20));

  const p2 = await submitMod.pollGithubBrowserAuth({ sessionId: startRes.sessionId });
  assert.equal(p2.ok, true);
  assert.equal(p2.status, 'authorized');
  assert.equal(p2.engine, 'gh-web');
  assert.equal(p2.login, 'gh-web-user');

  // 测试取消进行中的会话立即 kill 子进程
  const startCancel = await submitMod.startGithubBrowserAuth({
    preferEngine: 'gh-web',
    force: true,
    ghPath: 'mock-gh',
    disableOAuthFileStore: true,
    ghWebSpawner: () => {
      const ch = makeMockChild();
      setTimeout(() => ch.stdout.emit('data', 'one-time code: QWER-9999\n'), 10);
      return ch;
    }
  });
  assert.equal(startCancel.ok, true);
  const cancelRes = submitMod.cancelGithubBrowserAuth({ sessionId: startCancel.sessionId });
  assert.equal(cancelRes.ok, true);
  assert.equal(cancelRes.cancelled, true);
  assert.equal(killCount, 1);
});

test('3. 前端内嵌撰写台完整交互：浏览器一键免密验证实时切绿 + 三渠道合一（插件内直发 / 跳网页预填 / 去 X @nan_elvis 提需求）', async () => {
  const i18n = loadI18nRuntime();
  const zhT = i18n.makeT('zh-CN');
  const doc = createInteractiveMiniDom();

  const copiedTexts = [];
  const openedUrls = [];
  const submittedIssues = [];
  let pollHits = 0;

  const ctrl = portalMod.createQuickSubmitModalController({
    document: doc,
    t: zhT,
    authPollIntervalMs: 15,
    getRuntimeMeta: () => ({ version: '1.0.98', runtimeMode: 'asar/full', platform: 'Win32' }),
    getStatus: async () => ({
      ok: true,
      ghAvailable: false,
      ghAuthenticated: false,
      ghLogin: '',
      oauthAuthenticated: false,
      oauthLogin: '',
      hasSavedToken: false
    }),
    startBrowserAuth: async () => ({
      ok: true,
      sessionId: 'sess-ui-1129',
      engine: 'device-flow',
      status: 'pending',
      userCode: 'ABCD-1234',
      verificationUri: 'https://github.com/login/device',
      intervalSec: 0.02
    }),
    pollBrowserAuth: async ({ sessionId }) => {
      assert.equal(sessionId, 'sess-ui-1129');
      pollHits += 1;
      if (pollHits < 2) {
        return { ok: true, sessionId, engine: 'device-flow', status: 'pending', intervalSec: 0.02 };
      }
      return {
        ok: true,
        sessionId,
        engine: 'device-flow',
        status: 'authorized',
        login: 'ui-verified-dev',
        oauthAuthenticated: true,
        ready: true
      };
    },
    submitIssue: async (payload) => {
      submittedIssues.push(payload);
      return {
        ok: true,
        channel: 'github-api',
        authSource: 'oauth-browser',
        issueNumber: 909,
        issueUrl: 'https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/909'
      };
    },
    copyText: (txt) => { copiedTexts.push(txt); return true; },
    openExternal: (u) => { openedUrls.push(u); return { ok: true }; }
  });

  ctrl.open('issue');
  await new Promise((r) => setTimeout(r, 20));
  const modal = ctrl.getModalElement();

  // 未连接态应展示醒目的一键浏览器验证按钮
  const authCta = modal.querySelector('[data-testid="acv-github-browser-auth-cta"]');
  const authBtn = modal.querySelector('[data-testid="acv-github-browser-auth-btn"]');
  assert.equal(authCta.hidden, false, '未连接时必须展示浏览器一键验证按钮');

  // 点击一键验证 -> 自动复制 ABCD-1234 + 自动打开 https://github.com/login/device + 显示大字验证码卡片
  authBtn.click();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(copiedTexts[0], 'ABCD-1234', '应自动复制 8 位设备验证码到剪贴板');
  assert.equal(openedUrls[0], 'https://github.com/login/device', '应自动打开 GitHub 设备验证页');
  assert.equal(modal.querySelector('[data-testid="acv-browser-auth-code-card"]').hidden, false);
  assert.equal(modal.querySelector('[data-testid="acv-browser-auth-user-code"]').textContent, 'ABCD-1234');

  // 等待后台自动轮询完成授权 -> 顶部切绿显示 @ui-verified-dev，主按钮切换为插件内直发
  await new Promise((r) => setTimeout(r, 90));
  assert.ok(pollHits >= 2, '应自动后台轮询授权状态');
  assert.equal(modal.querySelector('[data-testid="acv-browser-auth-code-card"]').hidden, true, '授权成功后应自动收起验证码卡片');
  const statusBadge = modal.querySelector('[data-testid="acv-submit-channel-badge"]');
  assert.equal(statusBadge.getAttribute('data-tone'), 'ready');
  assert.ok(statusBadge.textContent.includes('@ui-verified-dev'));
  assert.equal(modal.querySelector('[data-testid="acv-issue-submit-btn"]').textContent, '直接在插件内发送 Issue');

  // 渠道 1：插件内原地直发 Issue
  modal.querySelector('[data-testid="acv-issue-title-input"]').setInputValue('支持一键浏览器免密验证 GitHub');
  modal.querySelector('[data-testid="acv-issue-body-input"]').setInputValue('体验非常顺滑，验证一次永久原地发 Issue。');
  modal.querySelector('[data-testid="acv-issue-submit-btn"]').click();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(submittedIssues.length, 1);
  assert.equal(modal.querySelector('[data-testid="acv-submit-success"]').hidden, false);
  assert.ok(modal.querySelector('[data-testid="acv-submit-success-text"]').textContent.includes('#909'));

  // 渠道 2：保留带已写内容跳 GitHub 网页提交
  modal.querySelector('[data-testid="acv-issue-web-fallback-btn"]').click();
  await new Promise((r) => setTimeout(r, 15));
  const webUrl = new URL(openedUrls[openedUrls.length - 1]);
  assert.equal(webUrl.hostname, 'github.com');
  assert.equal(webUrl.pathname, '/elviscjn-cjn/antigravity-context-viewer/issues/new');
  assert.ok(webUrl.searchParams.get('title').includes('支持一键浏览器免密验证 GitHub'));
  assert.ok(webUrl.searchParams.get('body').includes('体验非常顺滑'));

  // 渠道 3：去 X (@nan_elvis) 提需求（有草稿时拼 intent/tweet，无草稿时直达作者主页）
  modal.querySelector('[data-testid="acv-issue-x-channel-btn"]').click();
  await new Promise((r) => setTimeout(r, 15));
  const xIntentUrl = new URL(openedUrls[openedUrls.length - 1]);
  assert.equal(xIntentUrl.hostname, 'x.com');
  assert.equal(xIntentUrl.pathname, '/intent/tweet');
  assert.ok(xIntentUrl.searchParams.get('text').startsWith('@nan_elvis '));
  assert.ok(xIntentUrl.searchParams.get('text').includes('支持一键浏览器免密验证 GitHub'));

  // 清空输入框再点 X 渠道按钮 -> 直达 https://x.com/nan_elvis
  modal.querySelector('[data-testid="acv-issue-title-input"]').setInputValue('');
  modal.querySelector('[data-testid="acv-issue-body-input"]').setInputValue('');
  modal.querySelector('[data-testid="acv-issue-x-channel-btn"]').click();
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(openedUrls[openedUrls.length - 1], 'https://x.com/nan_elvis');

  // 切换到 PR 页签同样具备三渠道按钮
  modal.querySelector('[data-testid="acv-submit-tab-pr"]').click();
  assert.ok(modal.querySelector('[data-testid="acv-pr-submit-btn"]'));
  assert.ok(modal.querySelector('[data-testid="acv-pr-web-fallback-btn"]'));
  assert.ok(modal.querySelector('[data-testid="acv-pr-x-channel-btn"]'));

  ctrl.dispose();
});

test('4. 外链白名单、21 国语言、全链路桥接与严格零 Windows 彩色 Emoji 契约校验', () => {
  // 4a. 外链白名单：精准放行 GitHub device 页与作者 X 链接，拒绝钓鱼域名/任意账号
  for (const okUrl of [
    'https://github.com/login/device',
    'https://x.com/nan_elvis',
    'https://x.com/nan_elvis/status/123456',
    'https://x.com/intent/tweet?text=%40nan_elvis%20%E6%96%B0%E5%8A%9F%E8%83%BD%E5%BB%BA%E8%AE%AE'
  ]) {
    assert.equal(core.isValidExternalUrl(okUrl), true, `meter-core 应放行官方链接: ${okUrl}`);
    assert.equal(portalMod.isSafeHttpsUrl(okUrl), true, `quick-portal 应放行官方链接: ${okUrl}`);
  }
  for (const badUrl of [
    'https://x.com/other_account',
    'https://x.com/intent/tweet?text=spam%20without%20author',
    'https://github.com/login/oauth/authorize',
    'https://evil.example.com/login/device',
    'http://x.com/nan_elvis'
  ]) {
    assert.equal(core.isValidExternalUrl(badUrl), false, `meter-core 必须拒绝非白名单链接: ${badUrl}`);
    assert.equal(portalMod.isSafeHttpsUrl(badUrl), false, `quick-portal 必须拒绝非白名单链接: ${badUrl}`);
  }

  // 4b. 严格零 Windows 彩色 Emoji 校验（源码与 21 国语言新增词条）
  const portalSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'quick-issue-pr-portal.js'), 'utf8');
  const backendSrc = fs.readFileSync(path.join(ROOT, 'lib', 'meter-community-submit.js'), 'utf8');
  assert.deepEqual(portalSrc.match(COLOR_EMOJI_RE) || [], [], 'quick-issue-pr-portal.js 严禁包含彩色 Emoji');
  assert.deepEqual(backendSrc.match(COLOR_EMOJI_RE) || [], [], 'meter-community-submit.js 严禁包含彩色 Emoji');

  const i18n = loadI18nRuntime();
  assert.equal(PANEL_LANGUAGES.length, 21);
  for (const spec of PANEL_LANGUAGES) {
    for (const key of NEW_AUTH_AND_X_KEYS) {
      const val = i18n.tForLang(spec.code, key, { login: 'octocat', num: 123 });
      assert.equal(typeof val, 'string');
      assert.ok(val.trim().length > 0 && val !== key, `${spec.code}:${key} 缺失翻译`);
      assert.deepEqual(val.match(COLOR_EMOJI_RE) || [], [], `${spec.code}:${key} 不得包含彩色 Emoji: ${val}`);
    }
    assert.ok(i18n.tForLang(spec.code, 'quickPortal.modal.statusOAuthReady', { login: 'octocat' }).includes('@octocat'));
    assert.ok(i18n.tForLang(spec.code, 'quickPortal.modal.browserAuthSuccess', { login: 'octocat' }).includes('@octocat'));
  }

  // 4c. 跨进程全链路路由与 IPC 接线齐全
  const mainSrc = fs.readFileSync(path.join(ROOT, 'lib', 'meter-main.js'), 'utf8');
  const preloadSrc = fs.readFileSync(path.join(ROOT, 'lib', 'modular-installer.js'), 'utf8');
  const liveHostSrc = fs.readFileSync(path.join(ROOT, 'lib', 'live-host.js'), 'utf8');
  const sidecarSrc = fs.readFileSync(path.join(ROOT, 'sidecars', 'panel', 'main.mjs'), 'utf8');
  const transportSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'host-transport.js'), 'utf8');

  for (const ch of [
    'context-meter:community-auth-start',
    'context-meter:community-auth-poll',
    'context-meter:community-auth-cancel',
    'context-meter:community-auth-disconnect'
  ]) {
    assert.ok(mainSrc.includes(ch), `meter-main.js 应注册 IPC ${ch}`);
    assert.ok(preloadSrc.includes(ch), `modular-installer.js preload 应暴露 IPC ${ch}`);
  }
  for (const route of [
    '/community-auth-start',
    '/community-auth-poll',
    '/community-auth-cancel',
    '/community-auth-disconnect'
  ]) {
    assert.ok(liveHostSrc.includes(route), `live-host.js 应注册路由 ${route}`);
    assert.ok(sidecarSrc.includes(route), `sidecars/panel/main.mjs 应注册路由 ${route}`);
    assert.ok(transportSrc.includes(route), `host-transport.js 应映射路由 ${route}`);
  }
});
