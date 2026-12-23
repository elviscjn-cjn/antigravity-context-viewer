'use strict';

/**
 * 测试态防真实外部唤起护栏专项单测：
 * 覆盖 lib/meter-accounts.js、lib/meter-community-submit.js、lib/meter-file-reveal.js
 * 1) 测试态且未注入 mock spawn 时，挂钩 child_process.spawn 断言真实调用次数严格为 0；
 * 2) 测试态显式注入 mock spawn / electronShell / openBrowserFn / ghWebSpawner 时，断言正常放行且跨平台参数完全正确；
 * 3) 模拟生产态环境（AG_METER_TEST_MODE='' 且 NODE_TEST_CONTEXT=''）+ fake spawn 时，断言生产链路 100% 正常。
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const cp = require('node:child_process');
const { EventEmitter } = require('node:events');

const { openExternalUrlWithOsFallback } = require('../lib/meter-accounts');
const {
  tryOpenBrowserDirect,
  startGhWebBrowserAuthEngine,
  startGithubBrowserAuth
} = require('../lib/meter-community-submit');
const {
  revealLocalFileInManager,
  openLocalFileSafe,
  publicFileResult
} = require('../lib/meter-file-reveal');

function makeProdEnv(extra = {}) {
  return {
    ...process.env,
    AG_METER_TEST_MODE: '',
    NODE_TEST_CONTEXT: '',
    ...extra
  };
}

function makeFakeChild() {
  const child = new EventEmitter();
  child.unref = () => {};
  child.kill = () => {};
  return child;
}

function makeAsyncSpawnMock(calls) {
  return (cmd, args, opts) => {
    calls.push({ cmd, args: Array.isArray(args) ? args.slice() : args, opts: opts ? { ...opts } : {} });
    const child = makeFakeChild();
    queueMicrotask(() => child.emit('spawn'));
    return child;
  };
}

function makeGhWebChildFactory(calls, codeText = '! First copy your one-time code: ABCD-EF12\nOpen https://github.com/login/device\n') {
  return (cmd, args, opts) => {
    calls.push({ cmd, args: Array.isArray(args) ? args.slice() : args, opts: opts ? { ...opts } : {} });
    const ch = makeFakeChild();
    ch.stdout = new EventEmitter();
    ch.stderr = new EventEmitter();
    ch.stdin = { write() {} };
    setTimeout(() => {
      ch.stderr.emit('data', codeText);
    }, 5);
    return ch;
  };
}

test('1. meter-accounts openExternalUrlWithOsFallback：测试态无 mock 严格零唤起，有 mock 跨平台正常，生产态正常', (t) => {
  const realSpawnMock = t.mock.method(cp, 'spawn', () => {
    throw new Error('real child_process.spawn must never be called');
  });

  const testUrl = 'https://accounts.google.com/o/oauth2/auth?client_id=demo&response_type=code&state=xyz';

  // 1a) 测试态（默认 NODE_TEST_CONTEXT）且未传任何 mock -> 拦截返回 false，真实 spawn 次数为 0
  assert.equal(openExternalUrlWithOsFallback(testUrl), false);
  assert.equal(openExternalUrlWithOsFallback(testUrl, { platform: 'win32' }), false);
  assert.equal(openExternalUrlWithOsFallback(testUrl, { platform: 'darwin' }), false);
  assert.equal(openExternalUrlWithOsFallback(testUrl, { platform: 'linux' }), false);
  // 即使将真实 cp.spawn 传给 deps.spawn 也不能绕过测试态护栏
  assert.equal(openExternalUrlWithOsFallback(testUrl, { platform: 'win32', spawn: cp.spawn }), false);
  // 传入不含 openExternal 的假 electronShell 对象且无 mock spawn 时，也不得回退到真实 spawn
  assert.equal(openExternalUrlWithOsFallback(testUrl, { platform: 'win32', electronShell: {} }), false);
  // 单独由 AG_METER_TEST_MODE=1 触发测试态拦截（即使清空 NODE_TEST_CONTEXT）
  assert.equal(
    openExternalUrlWithOsFallback(testUrl, {
      platform: 'win32',
      env: { ...process.env, AG_METER_TEST_MODE: '1', NODE_TEST_CONTEXT: '' }
    }),
    false
  );
  // 单独由 NODE_TEST_CONTEXT 触发测试态拦截（即使清空 AG_METER_TEST_MODE）
  assert.equal(
    openExternalUrlWithOsFallback(testUrl, {
      platform: 'win32',
      env: { ...process.env, AG_METER_TEST_MODE: '', NODE_TEST_CONTEXT: 'child-v8' }
    }),
    false
  );
  assert.equal(realSpawnMock.mock.callCount(), 0, '测试态未 mock 时真实 child_process.spawn 调用次数必须严格为 0');

  // 1b) 测试态显式注入 mock electronShell -> 正常放行
  const shellOpened = [];
  assert.equal(
    openExternalUrlWithOsFallback(testUrl, {
      electronShell: { openExternal: async (u) => { shellOpened.push(u); } }
    }),
    true
  );
  assert.deepEqual(shellOpened, [testUrl]);

  // 1c) 测试态显式注入 mock spawn -> 跨平台参数完全正确（win32 rundll32 / win32 powershell fallback / darwin / linux）
  const calls = [];
  const fakeSpawn = (cmd, args, opts) => {
    calls.push({ cmd, args: args.slice(), opts: { ...opts } });
    return makeFakeChild();
  };
  assert.equal(openExternalUrlWithOsFallback(testUrl, { platform: 'win32', spawn: fakeSpawn }), true);
  assert.equal(openExternalUrlWithOsFallback(testUrl, { platform: 'darwin', spawn: fakeSpawn }), true);
  assert.equal(openExternalUrlWithOsFallback(testUrl, { platform: 'linux', spawn: fakeSpawn }), true);
  assert.deepEqual(calls[0].cmd, 'rundll32.exe');
  assert.deepEqual(calls[0].args, ['url.dll,FileProtocolHandler', testUrl]);
  assert.equal(calls[0].opts.windowsHide, true);
  assert.deepEqual(calls[1].cmd, 'open');
  assert.deepEqual(calls[1].args, [testUrl]);
  assert.deepEqual(calls[2].cmd, 'xdg-open');
  assert.deepEqual(calls[2].args, [testUrl]);

  // Windows rundll32 抛错时安全降级 PowerShell env 传参
  const fbCalls = [];
  const fallbackSpawn = (cmd, args, opts) => {
    fbCalls.push({ cmd, args: args.slice(), opts: { ...opts } });
    if (cmd === 'rundll32.exe') throw new Error('ENOENT');
    return makeFakeChild();
  };
  assert.equal(openExternalUrlWithOsFallback(testUrl, { platform: 'win32', spawn: fallbackSpawn }), true);
  assert.equal(fbCalls.length, 2);
  assert.equal(fbCalls[1].cmd, 'powershell.exe');
  assert.equal(fbCalls[1].opts.env.AG_OPEN_URL, testUrl);
  assert.ok(fbCalls[1].args.includes('Start-Process -FilePath $env:AG_OPEN_URL'));

  // 1d) 模拟生产态环境（清空 AG_METER_TEST_MODE 与 NODE_TEST_CONTEXT）+ fake spawn -> 生产链路 100% 正常
  const prodCalls = [];
  const prodSpawn = (cmd, args, opts) => {
    prodCalls.push({ cmd, args: args.slice(), opts: { ...opts } });
    return makeFakeChild();
  };
  assert.equal(
    openExternalUrlWithOsFallback(testUrl, {
      platform: 'win32',
      electronShell: null,
      env: makeProdEnv(),
      spawn: prodSpawn
    }),
    true
  );
  assert.equal(prodCalls.length, 1);
  assert.equal(prodCalls[0].cmd, 'rundll32.exe');
  assert.deepEqual(prodCalls[0].args, ['url.dll,FileProtocolHandler', testUrl]);
  assert.equal(realSpawnMock.mock.callCount(), 0);
});

test('2. meter-community-submit tryOpenBrowserDirect 与 startGhWebBrowserAuthEngine：测试态拦截未 mock 唤起，mock 与生产态正常', async (t) => {
  const realSpawnMock = t.mock.method(cp, 'spawn', () => {
    throw new Error('real child_process.spawn must never be called');
  });
  const deviceUrl = 'https://github.com/login/device';

  // 2a) 测试态无 mock：tryOpenBrowserDirect 严禁真实 spawn，直接返回 false
  assert.equal(tryOpenBrowserDirect(deviceUrl, { autoOpenBrowser: true, platform: 'win32' }), false);
  assert.equal(tryOpenBrowserDirect(deviceUrl, { autoOpenBrowser: true, platform: 'darwin' }), false);
  assert.equal(tryOpenBrowserDirect(deviceUrl, { autoOpenBrowser: true, platform: 'linux' }), false);
  assert.equal(tryOpenBrowserDirect(deviceUrl, { autoOpenBrowser: true, platform: 'win32', spawn: cp.spawn }), false);
  assert.equal(
    tryOpenBrowserDirect(deviceUrl, {
      autoOpenBrowser: true,
      platform: 'win32',
      env: { ...process.env, AG_METER_TEST_MODE: '1', NODE_TEST_CONTEXT: '' }
    }),
    false
  );

  // 2b) 测试态无 mock：startGhWebBrowserAuthEngine 与 startGithubBrowserAuth(preferEngine='gh-web') 严禁真实拉起 gh auth login --web
  const blockedEngine = await startGhWebBrowserAuthEngine('gh', {});
  assert.equal(blockedEngine.ok, false);
  assert.equal(blockedEngine.reason, 'blocked_in_test_mode');
  assert.equal(blockedEngine.blockedInTestMode, true);

  const blockedWithRealSpawn = await startGhWebBrowserAuthEngine('gh', { spawn: cp.spawn });
  assert.equal(blockedWithRealSpawn.ok, false);
  assert.equal(blockedWithRealSpawn.blockedInTestMode, true);

  const blockedEntry = await startGithubBrowserAuth({
    preferEngine: 'gh-web',
    force: true,
    ghPath: 'gh',
    skipPathExistsCheck: true,
    disableOAuthFileStore: true
  });
  assert.equal(blockedEntry.ok, false);
  assert.equal(blockedEntry.reason, 'blocked_in_test_mode');
  assert.equal(blockedEntry.blockedInTestMode, true);

  assert.equal(realSpawnMock.mock.callCount(), 0, '测试态未 mock 时真实 child_process.spawn 调用次数必须严格为 0');

  // 2c) 测试态注入 openBrowserFn / mock spawn -> 正常执行且三平台参数正确
  const fnUrls = [];
  assert.equal(
    tryOpenBrowserDirect(deviceUrl, { openBrowserFn: (u) => { fnUrls.push(u); return true; } }),
    true
  );
  assert.deepEqual(fnUrls, [deviceUrl]);

  const browserSpawnCalls = [];
  const fakeBrowserSpawn = (cmd, args, opts) => {
    browserSpawnCalls.push({ cmd, args: args.slice(), opts: { ...opts } });
    return makeFakeChild();
  };
  assert.equal(tryOpenBrowserDirect(deviceUrl, { autoOpenBrowser: true, platform: 'win32', spawn: fakeBrowserSpawn }), true);
  assert.equal(tryOpenBrowserDirect(deviceUrl, { autoOpenBrowser: true, platform: 'darwin', spawn: fakeBrowserSpawn }), true);
  assert.equal(tryOpenBrowserDirect(deviceUrl, { autoOpenBrowser: true, platform: 'linux', spawn: fakeBrowserSpawn }), true);
  assert.equal(browserSpawnCalls[0].cmd, 'rundll32.exe');
  assert.deepEqual(browserSpawnCalls[0].args, ['url.dll,FileProtocolHandler', deviceUrl]);
  assert.equal(browserSpawnCalls[0].opts.windowsHide, true);
  assert.equal(browserSpawnCalls[1].cmd, 'open');
  assert.deepEqual(browserSpawnCalls[1].args, [deviceUrl]);
  assert.equal(browserSpawnCalls[2].cmd, 'xdg-open');
  assert.deepEqual(browserSpawnCalls[2].args, [deviceUrl]);

  // 2d) 测试态注入 mock spawn 到 startGhWebBrowserAuthEngine -> 正常拉起且解析验证码
  const ghSpawnCalls = [];
  const okGh = await startGhWebBrowserAuthEngine('mock-gh', {
    spawn: makeGhWebChildFactory(ghSpawnCalls)
  });
  assert.equal(okGh.ok, true);
  assert.equal(okGh.engine, 'gh-web');
  assert.equal(okGh.userCode, 'ABCD-EF12');
  assert.equal(ghSpawnCalls.length, 1);
  assert.equal(ghSpawnCalls[0].cmd, 'mock-gh');
  assert.deepEqual(ghSpawnCalls[0].args, ['auth', 'login', '--hostname', 'github.com', '--git-protocol', 'https', '--web']);
  assert.equal(ghSpawnCalls[0].opts.windowsHide, true);
  assert.equal(ghSpawnCalls[0].opts.env.GH_NO_UPDATE_NOTIFIER, '1');

  // 2e) 模拟生产态环境 + fake spawn -> tryOpenBrowserDirect 与 startGhWebBrowserAuthEngine 均 100% 正常工作
  const prodBrowserCalls = [];
  const prodBrowserSpawn = (cmd, args, opts) => {
    prodBrowserCalls.push({ cmd, args: args.slice(), opts: { ...opts } });
    return makeFakeChild();
  };
  assert.equal(
    tryOpenBrowserDirect(deviceUrl, {
      autoOpenBrowser: true,
      platform: 'win32',
      env: makeProdEnv(),
      spawn: prodBrowserSpawn
    }),
    true
  );
  assert.equal(prodBrowserCalls.length, 1);
  assert.equal(prodBrowserCalls[0].cmd, 'rundll32.exe');

  const prodGhCalls = [];
  const prodGh = await startGhWebBrowserAuthEngine('prod-gh', {
    env: makeProdEnv(),
    spawn: makeGhWebChildFactory(prodGhCalls, 'one-time code: ZYXW-9876\n')
  });
  assert.equal(prodGh.ok, true);
  assert.equal(prodGh.userCode, 'ZYXW-9876');
  assert.equal(prodGhCalls.length, 1);
  assert.equal(realSpawnMock.mock.callCount(), 0);
});

test('3. meter-file-reveal revealLocalFileInManager 与 openLocalFileSafe：测试态未 mock 返回明确拦截错误对象且零唤起，mock 与生产态正常', async (t) => {
  const realSpawnMock = t.mock.method(cp, 'spawn', () => {
    throw new Error('real child_process.spawn must never be called');
  });

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-file-reveal-guard-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const docFile = path.join(tmpDir, 'notes.md');
  const scriptFile = path.join(tmpDir, 'run.ps1');
  const htmlFile = path.join(tmpDir, 'preview.html');
  const subDir = path.join(tmpDir, 'sub');
  fs.mkdirSync(subDir, { recursive: true });
  fs.writeFileSync(docFile, '# notes\n', 'utf8');
  fs.writeFileSync(scriptFile, 'Write-Host 1\n', 'utf8');
  fs.writeFileSync(htmlFile, '<!doctype html><h1>hi</h1>', 'utf8');

  const assertBlockedObj = (res, label) => {
    assert.equal(res.ok, false, `${label}: ok 必须为 false`);
    assert.equal(res.errorCode, 'BLOCKED_IN_TEST_MODE', `${label}: errorCode 必须为 BLOCKED_IN_TEST_MODE`);
    assert.equal(res.blockedInTestMode, true, `${label}: blockedInTestMode 必须为 true`);
    assert.equal(res.status, 'blocked_in_test_mode', `${label}: status 必须为 blocked_in_test_mode`);
    assert.equal(typeof res.error, 'string', `${label}: error 必须为非空字符串`);
    assert.ok(res.error.length > 0, `${label}: error 不可为空`);
  };

  // 3a) 测试态无 mock：覆盖全部可能触发系统进程拉起的分支
  const rRevealWin = await revealLocalFileInManager(docFile, { platform: 'win32' });
  assertBlockedObj(rRevealWin, 'revealLocalFileInManager(win32)');

  const rRevealRealSpawn = await revealLocalFileInManager(docFile, { platform: 'win32', spawn: cp.spawn });
  assertBlockedObj(rRevealRealSpawn, 'revealLocalFileInManager(real cp.spawn)');

  const rRevealEnvOnly = await revealLocalFileInManager(docFile, {
    platform: 'win32',
    env: { ...process.env, AG_METER_TEST_MODE: '1', NODE_TEST_CONTEXT: '' }
  });
  assertBlockedObj(rRevealEnvOnly, 'revealLocalFileInManager(AG_METER_TEST_MODE=1)');

  const rOpenDoc = await openLocalFileSafe(docFile, { mode: 'default', platform: 'win32' });
  assertBlockedObj(rOpenDoc, 'openLocalFileSafe(default doc)');

  const rOpenDir = await openLocalFileSafe(subDir, { mode: 'default', platform: 'win32' });
  assertBlockedObj(rOpenDir, 'openLocalFileSafe(default dir)');

  const rOpenScript = await openLocalFileSafe(scriptFile, { mode: 'default', platform: 'win32' });
  assertBlockedObj(rOpenScript, 'openLocalFileSafe(default script)');

  const rOpenWithWin = await openLocalFileSafe(docFile, { mode: 'open_with', platform: 'win32' });
  assertBlockedObj(rOpenWithWin, 'openLocalFileSafe(open_with win32)');

  const rOpenBrowserUrl = await openLocalFileSafe('https://github.com/elviscjn-cjn/antigravity-context-viewer', {
    mode: 'browser_html',
    platform: 'win32'
  });
  assertBlockedObj(rOpenBrowserUrl, 'openLocalFileSafe(browser_html https)');

  const rOpenBrowserHtml = await openLocalFileSafe(htmlFile, { mode: 'browser_html', platform: 'win32' });
  assertBlockedObj(rOpenBrowserHtml, 'openLocalFileSafe(browser_html local html)');

  // publicFileResult 投影保留测试态拦截错误码且不泄露磁盘绝对路径
  const projected = publicFileResult(rOpenDoc, 'open_failed');
  assert.equal(projected.ok, false);
  assert.equal(projected.errorCode, 'BLOCKED_IN_TEST_MODE');
  assert.equal(projected.blockedInTestMode, true);
  assert.equal(projected.targetPath, undefined);

  assert.equal(realSpawnMock.mock.callCount(), 0, '测试态未 mock 时真实 child_process.spawn 调用次数必须严格为 0');

  // 3b) 测试态显式传入 mock spawn（同时验证 options.spawn 与 options.spawnProcess 两种注入方式）
  const mockCalls = [];
  const fakeSpawn = makeAsyncSpawnMock(mockCalls);

  const okRevealWin = await revealLocalFileInManager(docFile, { platform: 'win32', spawn: fakeSpawn });
  assert.equal(okRevealWin.ok, true);
  assert.equal(mockCalls[0].cmd, 'explorer.exe');
  assert.deepEqual(mockCalls[0].args, [`/select,"${docFile}"`]);
  assert.equal(mockCalls[0].opts.shell, false);
  assert.equal(mockCalls[0].opts.windowsHide, false);

  const okOpenDoc = await openLocalFileSafe(docFile, { mode: 'default', platform: 'win32', spawn: fakeSpawn });
  assert.equal(okOpenDoc.ok, true);
  assert.equal(mockCalls[1].cmd, 'rundll32.exe');
  assert.equal(mockCalls[1].args[0], 'url.dll,FileProtocolHandler');

  const okOpenScript = await openLocalFileSafe(scriptFile, { mode: 'default', platform: 'win32', spawnProcess: fakeSpawn });
  assert.equal(okOpenScript.ok, true);
  assert.equal(okOpenScript.status, 'opened_as_text');
  assert.equal(mockCalls[2].cmd, 'notepad.exe');

  const okOpenUrlMac = await openLocalFileSafe('https://github.com/elviscjn-cjn/antigravity-context-viewer', {
    mode: 'browser_html',
    platform: 'darwin',
    spawn: fakeSpawn
  });
  assert.equal(okOpenUrlMac.ok, true);
  assert.equal(mockCalls[3].cmd, 'open');
  assert.deepEqual(mockCalls[3].args, ['https://github.com/elviscjn-cjn/antigravity-context-viewer']);

  const okOpenUrlLinux = await openLocalFileSafe('https://github.com/elviscjn-cjn/antigravity-context-viewer', {
    mode: 'browser_html',
    platform: 'linux',
    spawn: fakeSpawn
  });
  assert.equal(okOpenUrlLinux.ok, true);
  assert.equal(mockCalls[4].cmd, 'xdg-open');
  assert.deepEqual(mockCalls[4].args, ['https://github.com/elviscjn-cjn/antigravity-context-viewer']);

  // 3c) 模拟生产态环境（AG_METER_TEST_MODE='' 且 NODE_TEST_CONTEXT=''）+ fake spawn -> 生产链路 100% 正常
  const prodCalls = [];
  const prodSpawn = makeAsyncSpawnMock(prodCalls);

  const prodReveal = await revealLocalFileInManager(docFile, {
    platform: 'win32',
    env: makeProdEnv(),
    spawn: prodSpawn
  });
  assert.equal(prodReveal.ok, true);
  assert.equal(prodCalls[0].cmd, 'explorer.exe');

  const prodOpenDir = await openLocalFileSafe(subDir, {
    mode: 'default',
    platform: 'win32',
    env: makeProdEnv(),
    spawn: prodSpawn
  });
  assert.equal(prodOpenDir.ok, true);
  assert.equal(prodOpenDir.status, 'directory_opened');
  assert.equal(prodCalls[1].cmd, 'explorer.exe');
  assert.deepEqual(prodCalls[1].args, [fs.realpathSync(subDir)]);

  const prodOpenUrl = await openLocalFileSafe('https://example.com/prod', {
    mode: 'browser_html',
    platform: 'win32',
    env: makeProdEnv(),
    spawn: prodSpawn
  });
  assert.equal(prodOpenUrl.ok, true);
  assert.equal(prodCalls[2].cmd, 'rundll32.exe');
  assert.deepEqual(prodCalls[2].args, ['url.dll,FileProtocolHandler', 'https://example.com/prod']);

  assert.equal(realSpawnMock.mock.callCount(), 0);
});

test('meter-cli-ui / meter-cli-launcher / ide-bridge / live-host / meter-main: Hermes 审计兜底与控制字符防护测试', async (t) => {
  const realSpawnMock = t.mock.method(cp, 'spawn', (...args) => {
    throw new Error(`测试态严禁调用真实 child_process.spawn: ${String(args[0])}`);
  });
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-extfix-pro5-guards-'));
  const fakeCli = path.join(tmpDir, process.platform === 'win32' ? 'agy.cmd' : 'agy');
  fs.writeFileSync(fakeCli, process.platform === 'win32' ? '@echo off\r\n' : '#!/bin/sh\n', 'utf8');
  t.after(() => {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { }
  });

  // 1) lib/meter-cli-ui.js: 测试态未注入 mock spawn 时硬拦截；注入 mock spawn 时正常调用；含控制字符 URL 直接拒绝
  const { openUrlInDefaultBrowser } = require('../lib/meter-cli-ui');
  assert.equal(openUrlInDefaultBrowser('http://127.0.0.1:56780/', {
    env: { ...process.env, AG_NO_BROWSER_OPEN: '', AG_METER_TEST_MODE: '1' }
  }), false);
  assert.equal(openUrlInDefaultBrowser('http://127.0.0.1:56780/\r\nfoo', {
    env: makeProdEnv({ AG_NO_BROWSER_OPEN: '' }),
    spawn: () => { throw new Error('控制字符 URL 不得进入 spawn'); }
  }), false);
  const uiMockCalls = [];
  assert.equal(openUrlInDefaultBrowser('http://127.0.0.1:56780/', {
    platform: 'win32',
    env: { ...process.env, AG_NO_BROWSER_OPEN: '', AG_METER_TEST_MODE: '1' },
    spawn: makeAsyncSpawnMock(uiMockCalls)
  }), true);
  assert.equal(uiMockCalls.length, 1);
  assert.equal(uiMockCalls[0].cmd, 'cmd.exe');

  // 2) lib/meter-cli-launcher.js: macOS 与 Windows 测试态未注入 _spawn 时均返回 BLOCKED_IN_TEST_MODE 且 0 真实 spawn
  const { launchCliSession } = require('../lib/meter-cli-launcher');
  const macBlocked = await launchCliSession({
    platform: 'darwin',
    cliPath: fakeCli,
    cwd: tmpDir,
    stateDir: tmpDir
  });
  assert.equal(macBlocked.ok, false);
  assert.equal(macBlocked.code, 'BLOCKED_IN_TEST_MODE');
  assert.equal(macBlocked.blockedInTestMode, true);

  const winBlocked = await launchCliSession({
    platform: 'win32',
    cliPath: fakeCli,
    cwd: tmpDir,
    stateDir: tmpDir,
    _resolveHelperExecutable: () => ({ ok: false, helperPath: null, helperSha256: null })
  });
  assert.equal(winBlocked.ok, false);
  assert.equal(winBlocked.code, 'BLOCKED_IN_TEST_MODE');
  assert.equal(winBlocked.blockedInTestMode, true);

  // 3) lib/ide-bridge.js: /open-external 拒绝控制字符 URL；/open-dashboard-browser 测试态强制 openedExternal: false
  const { createIdeBridge } = require('../lib/ide-bridge');
  const bridge = createIdeBridge({
    homeDir: tmpDir,
    stateDir: tmpDir,
    openExternal: () => { throw new Error('非法控制字符 URL 不得调用 openExternal'); }
  });
  t.after(() => { try { bridge.dispose?.(); } catch { } });
  const badCtrlRes = await bridge.dispatch('/open-external', { url: 'https://example.com/\r\nInject' });
  assert.equal(badCtrlRes.ok, false);

  const dashRes = await bridge.dispatch('/open-dashboard-browser', { openExternal: true });
  assert.equal(dashRes.ok, true);
  assert.equal(dashRes.openedExternal, false);

  // 4) lib/live-host.js: /open-external 拒绝控制字符 URL
  const { createLiveRequestHandler } = require('../lib/live-host');
  const http = require('node:http');
  const testOrigin = 'http://127.0.0.1:41999';
  const testSecret = 'ctrl-char-test-secret';
  const handler = createLiveRequestHandler({
    secret: testSecret,
    getAllowedOrigins: () => [testOrigin]
  });
  const srv = http.createServer(handler);
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  t.after(async () => {
    try { handler.dispose?.(); } catch { }
    try { srv.closeAllConnections?.(); await new Promise((r) => srv.close(r)); } catch { }
  });
  const liveCtrlRes = await new Promise((resolve, reject) => {
    const raw = JSON.stringify({ url: 'https://example.com/\r\nfoo' });
    const req = http.request({
      hostname: '127.0.0.1',
      port: srv.address().port,
      path: '/open-external',
      method: 'POST',
      headers: {
        Origin: testOrigin,
        'X-AG-Context-Token': testSecret,
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(raw)
      }
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')));
    });
    req.on('error', reject);
    req.end(raw);
  });
  assert.equal(liveCtrlRes.ok, false);
  assert.equal(liveCtrlRes.blockedInTestMode, undefined);

  // 5) lib/meter-main.js: 验证全部 7 处 IPC 外部打开/文件唤起处理器均接入测试态守卫
  const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'lib', 'meter-main.js'), 'utf8');
  const guardCalls = mainSrc.match(/isMainExternalOpenBlockedInTestMode\(/g) || [];
  assert.ok(guardCalls.length >= 8, `lib/meter-main.js 应包含函数定义及至少 7 处 IPC 守卫调用，当前为 ${guardCalls.length}`);

  assert.equal(realSpawnMock.mock.callCount(), 0);
});
