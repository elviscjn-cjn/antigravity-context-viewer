'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const Module = require('node:module');
const { EventEmitter } = require('node:events');

const ROOT = path.resolve(__dirname, '..');

/**
 * 解析诊断日志中全部 `[STAGE:...]` JSON 行
 */
function parseDiagnosticLines(logText) {
  const rows = [];
  for (const rawLine of String(logText || '').split(/\r?\n/)) {
    const m = rawLine.match(/^\[([^\]]+)\]\s+\[STAGE:([^\]]+)\]\s+(\{.*\})$/);
    if (!m) continue;
    try {
      rows.push({
        time: m[1],
        stage: m[2],
        details: JSON.parse(m[3])
      });
    } catch { }
  }
  return rows;
}

/**
 * 在隔离 Electron + utils 环境下加载 lib/meter-main.js，便于真实触发 app.on('activate') 与 second-instance
 */
function loadMeterMainWithMocks({ mockApp, mockIpcMain, hubWindowsRef }) {
  const meterMainPath = require.resolve('../lib/meter-main');
  delete require.cache[meterMainPath];

  const origLoad = Module._load;
  Module._load = function (request, parent, isMain) {
    if (request === 'electron') {
      return {
        app: mockApp,
        ipcMain: mockIpcMain,
        Menu: { buildFromTemplate: (tpl) => tpl },
        nativeTheme: { themeSource: 'system', shouldUseDarkColors: true },
        shell: null
      };
    }
    if (request === './utils' && parent && path.resolve(parent.filename) === path.resolve(meterMainPath)) {
      return {
        getHubWindows: () => hubWindowsRef.list.slice()
      };
    }
    return origLoad.call(this, request, parent, isMain);
  };

  let mod;
  try {
    mod = require(meterMainPath);
  } catch (err) {
    Module._load = origLoad;
    throw err;
  }
  return {
    mod,
    meterMainPath,
    restoreMocks() {
      Module._load = origLoad;
    }
  };
}

test('Issue #516 主进程导航与冷却装甲：macOS 连续切 10 次会话 60s 内 0 IPC、跨文档重注入与超时 O(1) 轻量探针', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-issue516-nav-armor-'));
  const prevStateDir = process.env.AG_METER_STATE_DIR;
  process.env.AG_METER_STATE_DIR = tmpDir;

  const mockApp = new EventEmitter();
  mockApp.getVersion = () => '2.40.0';
  mockApp.getPath = () => tmpDir;
  mockApp.whenReady = () => Promise.resolve();

  const mockIpcMain = new EventEmitter();
  mockIpcMain._handles = new Map();
  mockIpcMain.handle = function (ch, fn) { this._handles.set(ch, fn); };
  mockIpcMain.removeHandler = function (ch) { this._handles.delete(ch); };

  const hubWindowsRef = { list: [] };
  const { mod: meterMain, meterMainPath, restoreMocks } = loadMeterMainWithMocks({
    mockApp,
    mockIpcMain,
    hubWindowsRef
  });

  try {
    assert.equal(meterMain.IN_PAGE_NAV_ALIVE_COOLDOWN_MS, 60000, '统一冷却期常量必须为 60000ms');
    assert.equal(meterMain.IN_PAGE_SKIP_PROBE_COOLDOWN_MS, 60000, '历史别名常量必须与 60000ms 保持一致');
    assert.equal(meterMain.SOFT_EVENT_ALIVE_COOLDOWN_MS, 60000, '软事件冷却期必须统一收口为 60000ms');

    // 构建带真实轻量 DOM 与 ensureAlive 间谍的模拟渲染上下文
    let currentUrl = 'http://127.0.0.1:54321/c/session-0?secret=abc#top';
    let isMainFrameLoadingFlag = true;
    let rendererAlive = false;
    let hostElementPresent = false;
    let ensureAliveCalls = 0;
    let simulatedIpcDelayMs = 0;
    const execRecords = [];

    const evalInMockRenderer = (code) => {
      const sandbox = {
        window: {},
        document: {
          getElementById(id) {
            return (id === 'ag-context-meter' && hostElementPresent) ? { id } : null;
          }
        }
      };
      if (rendererAlive) {
        sandbox.window.__AGContextMeter = {
          alive: true,
          isPluginSuspended: () => false,
          ensureAlive: () => {
            ensureAliveCalls += 1;
            hostElementPresent = true;
            return true;
          }
        };
      }
      sandbox.globalThis = sandbox.window;
      return vm.runInNewContext(code, sandbox);
    };

    const mockWc = new EventEmitter();
    mockWc.id = 51609;
    mockWc.isDestroyed = () => false;
    mockWc.getURL = () => currentUrl;
    mockWc.isLoadingMainFrame = () => isMainFrameLoadingFlag;
    mockWc.executeJavaScript = async (code, userGesture) => {
      const str = String(code || '');
      const isProbe = str.includes('window.__AGContextMeter && document.getElementById');
      const isHeal = str.includes('typeof window.__AGContextMeter.ensureAlive === "function"');
      const callsEnsureAliveInProbe = isProbe && str.includes('ensureAlive');
      if (simulatedIpcDelayMs > 0) {
        await new Promise((r) => setTimeout(r, simulatedIpcDelayMs));
      }
      let result;
      if (isProbe || isHeal) {
        result = evalInMockRenderer(str);
      } else {
        rendererAlive = true;
        hostElementPresent = true;
        result = true;
      }
      execRecords.push({
        isProbe,
        isHeal,
        callsEnsureAliveInProbe,
        userGesture,
        result,
        at: Date.now()
      });
      return result;
    };

    const mockWin = new EventEmitter();
    mockWin.id = 5160;
    mockWin.isDestroyed = () => false;
    mockWin.webContents = mockWc;
    hubWindowsRef.list.push(mockWin);

    meterMain.installContextMeter(mockWin);

    // 1. 首次加载执行 1 次探活 + 1 次全量注入，确认存活状态建立
    const bootOk = await meterMain.ensureMeterInjected(mockWin, { force: false, trigger: 'dom-ready' });
    assert.equal(bootOk, true);
    assert.equal(rendererAlive, true);
    assert.equal(mockWc.__agDocumentAliveConfirmed, true);
    assert.ok(mockWc.__agLastAliveConfirmedAt > 0);
    const baselineExecCount = execRecords.length;

    // 2. 模拟 macOS 连续切换 10 次会话（夹杂 did-start-loading、子 frame 导航、主 frame 导航、win.focus/show/restore、app.activate、focus-hook）
    for (let i = 1; i <= 10; i += 1) {
      currentUrl = `http://127.0.0.1:54321/c/session-${i}?tab=chat#m${i}`;

      // 根因 A：即使 isLoadingMainFrame() 瞬时为 true，did-start-loading 也绝不得复位存活标记
      isMainFrameLoadingFlag = i % 2 === 1;
      mockWc.emit('did-start-loading');
      assert.equal(mockWc.__agDocumentAliveConfirmed, true, `第 ${i} 次 did-start-loading 后存活标记必须保持 true`);
      assert.ok(mockWc.__agLastAliveConfirmedAt > 0, `第 ${i} 次 did-start-loading 后存活时间戳必须保持 > 0`);

      // 根因 B：子 iframe / webview 的 did-navigate-in-page(ev, url, false) 必须直接忽略
      mockWc.emit('did-navigate-in-page', {}, `http://127.0.0.1:54321/iframe/sub-${i}`, false);

      // 主 frame 的 did-navigate-in-page(ev, url, true) 在 60s 冷却期内 0 IPC
      mockWc.emit('did-navigate-in-page', {}, currentUrl, true);

      // 高频窗口焦点/显示/恢复与 macOS app.activate
      mockWin.emit('focus');
      mockWin.emit('show');
      mockWin.emit('restore');
      mockApp.emit('activate');

      // 显式验证冷却期快路直接返回 false 且 0 IPC
      const focusHookRet = await meterMain.ensureMeterInjected(mockWin, {
        force: false,
        softEvent: true,
        trigger: 'focus-hook'
      });
      assert.equal(focusHookRet, false, '60 秒冷却期内 focus-hook 必须直接返回 false');
    }

    // 额外验证 second-instance 在 60 秒冷却期内也 0 IPC
    mockApp.emit('second-instance');
    await new Promise((r) => setTimeout(r, 170));

    assert.equal(
      execRecords.length,
      baselineExecCount,
      `首次存活确认后 60 秒内连续 10 次会话切换 + did-start-loading + 子 frame + focus/show/restore + activate + second-instance + focus-hook，wc.executeJavaScript 新增调用必须严格为 0（实际新增 ${execRecords.length - baselineExecCount}）`
    );
    assert.equal(ensureAliveCalls, 0, '60 秒冷却期内严禁触发任何 ensureAlive()');

    // 验证诊断日志中主/子 frame 过滤与 did-start-loading 节流
    await meterMain.flushDiagnosticLogsForTest();
    const diagPath = path.join(tmpDir, 'meter-stage-diagnostics.log');
    const stageRowsAfterSwitch = parseDiagnosticLines(fs.readFileSync(diagPath, 'utf8'));
    const inPageRows = stageRowsAfterSwitch.filter((r) => r.stage === 'event:did-navigate-in-page');
    assert.equal(inPageRows.length, 10, '10 次主 frame 与 10 次子 frame 导航后，仅应记录 10 条主 frame event:did-navigate-in-page');
    for (const row of inPageRows) {
      assert.equal(row.details.wcId, mockWc.id);
      assert.equal(row.details.isMainFrame, true, '记录的页内导航必须标明 isMainFrame: true');
    }
    const startLoadingRows = stageRowsAfterSwitch.filter((r) => r.stage === 'event:did-start-loading');
    assert.equal(startLoadingRows.length, 1, 'did-start-loading 轻量诊断日志必须节流防刷屏（5s 内仅记 1 条）');

    // 3. 超过 60 秒冷却后的轻量探针：验证 trigger、ipcMs、脱敏 url、userGesture=true，且严禁调用 ensureAlive()
    simulatedIpcDelayMs = 20;
    mockWc.__agLastAliveConfirmedAt = Date.now() - (meterMain.IN_PAGE_NAV_ALIVE_COOLDOWN_MS + 3000);
    const countBeforeFocusProbe = execRecords.length;
    mockWin.emit('focus');
    await new Promise((r) => setTimeout(r, 60));

    assert.equal(execRecords.length, countBeforeFocusProbe + 1, '超过 60 秒冷却后 win.focus 应仅执行 1 次 O(1) 轻量探针');
    const focusProbeRec = execRecords[execRecords.length - 1];
    assert.equal(focusProbeRec.isProbe, true);
    assert.equal(focusProbeRec.callsEnsureAliveInProbe, false, '非 force 轻量探针严禁包含或调用 ensureAlive()');
    assert.equal(focusProbeRec.userGesture, false, '探针调用必须传 userGesture=false，严禁伪造宿主用户手势激活态');
    assert.equal(focusProbeRec.result, true);
    assert.equal(ensureAliveCalls, 0, '宿主节点正常存活时绝不得调用重型 ensureAlive()');

    // 再次超过 60 秒冷却，测试 app.on('activate') 记录 trigger='app-activate'
    mockWc.__agLastAliveConfirmedAt = Date.now() - (meterMain.IN_PAGE_NAV_ALIVE_COOLDOWN_MS + 3000);
    const countBeforeActivateProbe = execRecords.length;
    mockApp.emit('activate');
    await new Promise((r) => setTimeout(r, 60));
    assert.equal(execRecords.length, countBeforeActivateProbe + 1, '超过 60 秒冷却后 app.activate 应执行 1 次 O(1) 轻量探针');
    assert.equal(ensureAliveCalls, 0, 'app.activate 轻量探针存活时严禁调用 ensureAlive()');

    // 再次超过 60 秒冷却，测试 second-instance 记录 trigger='second-instance'
    mockWc.__agLastAliveConfirmedAt = Date.now() - (meterMain.IN_PAGE_NAV_ALIVE_COOLDOWN_MS + 3000);
    const countBeforeSecondInstProbe = execRecords.length;
    mockApp.emit('second-instance');
    await new Promise((r) => setTimeout(r, 180));
    assert.equal(execRecords.length, countBeforeSecondInstProbe + 1, '超过 60 秒冷却后 app.second-instance 应执行 1 次 O(1) 轻量探针');
    assert.equal(ensureAliveCalls, 0, 'app.second-instance 轻量探针存活时严禁调用 ensureAlive()');

    // 再次超过 60 秒冷却，测试页内导航空闲轻量探针记录 trigger='did-navigate-in-page'
    mockWc.__agLastAliveConfirmedAt = Date.now() - (meterMain.IN_PAGE_NAV_ALIVE_COOLDOWN_MS + 3000);
    const countBeforeInPageExpired = execRecords.length;
    const deferRet = await meterMain.ensureMeterInjected(mockWin, {
      force: false,
      softEvent: true,
      inPageNavigation: true,
      trigger: 'did-navigate-in-page',
      idleProbeDelayMs: 50
    });
    assert.equal(deferRet, true);
    assert.equal(execRecords.length, countBeforeInPageExpired, '超冷却期页内导航同步帧必须保持 0 IPC');
    await new Promise((r) => setTimeout(r, 120));
    assert.equal(execRecords.length, countBeforeInPageExpired + 1, '空闲窗口后应执行 1 次 O(1) 轻量探针');
    assert.equal(ensureAliveCalls, 0, '页内空闲轻量探针存活时严禁调用 ensureAlive()');

    await meterMain.flushDiagnosticLogsForTest();
    const aliveRows = parseDiagnosticLines(fs.readFileSync(diagPath, 'utf8'))
      .filter((r) => r.stage === 'inject:alive_already');
    assert.ok(aliveRows.length >= 4, `应至少记录 4 条 inject:alive_already 诊断，实际 ${aliveRows.length}`);
    const lastFour = aliveRows.slice(-4);
    assert.deepEqual(
      lastFour.map((r) => r.details.trigger),
      ['win-focus', 'app-activate', 'second-instance', 'did-navigate-in-page'],
      'inject:alive_already 必须准确记录对应唤醒入口的 trigger 标识'
    );
    for (const row of lastFour) {
      assert.equal(row.details.wcId, mockWc.id);
      assert.equal(typeof row.details.ipcMs, 'number', '必须记录数字型 ipcMs');
      assert.ok(row.details.ipcMs >= 10, `ipcMs 应真实反映 executeJavaScript 耗时，实际 ${row.details.ipcMs}`);
      assert.equal(row.details.url, 'http://127.0.0.1:54321/c/session-10', 'url 必须经 safeDiagnosticUrl 剔除 query/hash');
    }

    // 4. 宿主节点真正丢失场景（__AGContextMeter 仍在，但 #ag-context-meter 从 DOM 脱离）：O(1) 探针返回 'detached' -> 仅此时按需调用 ensureAlive() 自愈
    simulatedIpcDelayMs = 0;
    hostElementPresent = false;
    mockWc.__agLastAliveConfirmedAt = Date.now() - (meterMain.IN_PAGE_NAV_ALIVE_COOLDOWN_MS + 3000);
    const countBeforeDetached = execRecords.length;
    const healedOk = await meterMain.ensureMeterInjected(mockWin, {
      force: false,
      softEvent: true,
      trigger: 'win-focus'
    });
    assert.equal(healedOk, true);
    assert.equal(ensureAliveCalls, 1, '仅当宿主节点真正丢失返回 detached 时才按需调用 1 次 ensureAlive() 自愈');
    assert.equal(hostElementPresent, true, 'ensureAlive() 应成功自愈恢复宿主节点');
    assert.equal(execRecords.length, countBeforeDetached + 2, 'detached 自愈应仅包含 1 次轻量探针 + 1 次 ensureAlive 自愈，无需整包重注');
    assert.equal(execRecords[execRecords.length - 2].result, 'detached');
    assert.equal(execRecords[execRecords.length - 1].isHeal, true);

    // 5. 跨文档 did-navigate：即使仍在 60 秒冷却期内，必须立刻复位存活状态并重新完整注入
    rendererAlive = false;
    hostElementPresent = false;
    currentUrl = 'http://127.0.0.1:54321/c/fresh-doc-after-nav';
    const countBeforeCrossDoc = execRecords.length;
    mockWc.emit('did-navigate');
    await new Promise((r) => setTimeout(r, 40));
    assert.equal(rendererAlive, true, '跨文档 did-navigate 后必须立刻复位存活缓存并重新完整注入');
    assert.equal(hostElementPresent, true);
    assert.ok(execRecords.length >= countBeforeCrossDoc + 2, '跨文档 did-navigate 应执行探活并重新注入');

    // 6. 渲染进程崩溃重建（render-process-gone + dom-ready）与整页加载完成（did-finish-load）：100% 重注入
    rendererAlive = false;
    hostElementPresent = false;
    mockWc.emit('render-process-gone');
    assert.equal(mockWc.__agDocumentAliveConfirmed, false);
    assert.equal(mockWc.__agLastAliveConfirmedAt, 0);
    mockWc.emit('dom-ready');
    await new Promise((r) => setTimeout(r, 40));
    assert.equal(rendererAlive, true, 'render-process-gone 后 dom-ready 必须 100% 恢复注入');

    rendererAlive = false;
    hostElementPresent = false;
    mockWc.emit('did-finish-load');
    await new Promise((r) => setTimeout(r, 40));
    assert.equal(rendererAlive, true, 'did-finish-load 必须 force 强制重注入');

    // 6.5 挂起态（isPluginSuspended() === true 且 #ag-context-meter 已卸载）超过 60s 后执行 O(1) 轻量探针：必须直接判定存活，0 次 ensureAlive、0 次重注
    let suspendedMode = false;
    const origExec = mockWc.executeJavaScript;
    mockWc.executeJavaScript = async (code, userGesture) => {
      if (suspendedMode && String(code || '').includes('window.__AGContextMeter && document.getElementById')) {
        const sandbox = {
          window: {
            __AGContextMeter: {
              alive: true,
              isPluginSuspended: () => true,
              ensureAlive: () => {
                ensureAliveCalls += 1;
                return true;
              }
            }
          },
          document: { getElementById: () => null }
        };
        sandbox.globalThis = sandbox.window;
        const result = vm.runInNewContext(String(code), sandbox);
        execRecords.push({ isProbe: true, isHeal: false, callsEnsureAliveInProbe: false, userGesture, result, at: Date.now() });
        return result;
      }
      return origExec(code, userGesture);
    };
    suspendedMode = true;
    const ensureBeforeSuspend = ensureAliveCalls;
    const countBeforeSuspend = execRecords.length;
    mockWc.__agLastAliveConfirmedAt = Date.now() - (meterMain.IN_PAGE_NAV_ALIVE_COOLDOWN_MS + 3000);
    const suspendRet = await meterMain.ensureMeterInjected(mockWin, {
      force: false,
      softEvent: true,
      trigger: 'win-focus'
    });
    suspendedMode = false;
    assert.equal(suspendRet, true, '挂起态下 O(1) 轻量探针必须直接返回存活 true');
    assert.equal(execRecords.length, countBeforeSuspend + 1, '挂起态下仅应执行 1 次轻量探针，绝不得触发全量重注');
    assert.equal(ensureAliveCalls, ensureBeforeSuspend, '挂起态下轻量探针严禁调用 ensureAlive()');

    // 6.6 跨 origin 端口变更（未触发 did-navigate 时）：即使仍在 60s 内也不得误用旧 origin 冷却
    rendererAlive = false;
    hostElementPresent = false;
    currentUrl = 'http://127.0.0.1:54322/c/new-origin-port';
    const countBeforeOriginSwap = execRecords.length;
    const originSwapRet = await meterMain.ensureMeterInjected(mockWin, {
      force: false,
      softEvent: true,
      trigger: 'win-focus'
    });
    assert.equal(originSwapRet, true, '跨 origin 后必须穿透冷却完成重注入');
    assert.equal(rendererAlive, true);
    assert.ok(execRecords.length >= countBeforeOriginSwap + 2, '跨 origin 后应执行探针并重注入');

    // 6.7 safeDiagnosticUrl 脱敏与容错检查
    assert.equal(
      meterMain.safeDiagnosticUrl('http://127.0.0.1:54321/c/abc-123?token=secret#hash'),
      'http://127.0.0.1:54321/c/abc-123'
    );
    assert.equal(meterMain.safeDiagnosticUrl({ getURL() { throw new Error('destroyed'); } }), '');
    assert.equal(meterMain.safeDiagnosticUrl(''), '');

    // 7. 卸载清理：窗口与 webContents 全部监听器归零
    meterMain.disposeMeterMain({ ipcMain: mockIpcMain, unbindApp: true });
    for (const ev of ['show', 'restore', 'focus', 'unmaximize', 'close', 'closed']) {
      assert.equal(mockWin.listenerCount(ev), 0, `dispose 后 win.${ev} 监听器必须归零`);
    }
    for (const ev of ['did-start-loading', 'render-process-gone', 'did-finish-load', 'dom-ready', 'did-navigate', 'did-navigate-in-page', 'zoom-changed', 'console-message', 'destroyed']) {
      assert.equal(mockWc.listenerCount(ev), 0, `dispose 后 wc.${ev} 监听器必须归零`);
    }
  } finally {
    try { meterMain.disposeMeterMain({ ipcMain: mockIpcMain, unbindApp: true }); } catch { }
    restoreMocks();
    delete require.cache[meterMainPath];
    if (prevStateDir === undefined) delete process.env.AG_METER_STATE_DIR;
    else process.env.AG_METER_STATE_DIR = prevStateDir;
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { }
  }
});

test('Issue #516 静态与安装器契约：modular-installer focusHook 统一携带 trigger 且可被 cleanUtilsSource 干净卸载', () => {
  const { generateMeterUtilsCode, cleanUtilsSource } = require('../lib/modular-installer');
  const meterUtils = generateMeterUtilsCode();

  assert.ok(meterUtils.focusHook.includes('force: false'), 'focusHook 必须保持 force: false');
  assert.ok(meterUtils.focusHook.includes('softEvent: true'), 'focusHook 必须启用 softEvent: true');
  assert.ok(meterUtils.focusHook.includes("trigger: 'focus-hook'"), 'focusHook 必须传入明确 trigger: focus-hook');
  assert.ok(meterUtils.createHook.includes('force: true'), 'createHook 应保持 force: true');
  assert.ok(meterUtils.createHook.includes("trigger: 'create-hook'"), 'createHook 应传入 trigger: create-hook');

  const rawHostUtils = [
    '"use strict";',
    'function focusExisting(wins) {',
    '  if (wins.length > 0) {',
    '    wins[0].focus();',
    '  }',
    '}',
    'function openDefault(port) {',
    '  createWindow(`${constants_1.WINDOW_ORIGIN}:${port}/`);',
    '}'
  ].join('\n');

  const patched = rawHostUtils
    .replace('wins[0].focus();', 'wins[0].focus();' + meterUtils.focusHook)
    .replace(
      'createWindow(`${constants_1.WINDOW_ORIGIN}:${port}/`);',
      'const _mWin = createWindow(`${constants_1.WINDOW_ORIGIN}:${port}/`);' + meterUtils.createHook
    );
  assert.ok(patched.includes("trigger: 'focus-hook'"));

  const cleaned = cleanUtilsSource(patched);
  assert.equal(cleaned, rawHostUtils, 'cleanUtilsSource 必须 100% 干净剥离升级后的 focusHook 与 createHook');

  // 静态核对 meter-main.js 不再在 onDidStartLoading 调用 resetWebContentsAliveState
  const meterMainSrc = fs.readFileSync(path.join(ROOT, 'lib', 'meter-main.js'), 'utf8');
  const startLoadingBlock = meterMainSrc.match(/const onDidStartLoading = \(\) => \{[\s\S]*?\n    \};/);
  assert.ok(startLoadingBlock, 'meter-main.js 应存在 onDidStartLoading 定义');
  assert.equal(
    startLoadingBlock[0].includes('resetWebContentsAliveState'),
    false,
    'onDidStartLoading 中严禁调用 resetWebContentsAliveState(wc)'
  );
  assert.ok(meterMainSrc.includes("trigger: 'did-navigate-in-page'"));
  assert.ok(meterMainSrc.includes("trigger: 'app-activate'"));
  assert.ok(meterMainSrc.includes("trigger: 'second-instance'"));
  assert.ok(meterMainSrc.includes("createWinVisibleOrActiveHandler('win-focus')"));
  assert.ok(meterMainSrc.includes("createWinVisibleOrActiveHandler('win-show')"));
  assert.ok(meterMainSrc.includes("createWinVisibleOrActiveHandler('win-restore')"));
});
