'use strict';

process.env.AG_METER_TEST_MODE = '1';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const EventEmitter = require('node:events');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');

const {
  createIdeBridge,
  startIdeBridgeServer,
  IDE_BRIDGE_CAPABILITIES
} = require('../lib/ide-bridge');
const {
  createExtensionController,
  VIEW_TYPE_SIDEBAR,
  VIEW_TYPE_PANEL
} = require('../ide/vscode/extension');

function createDeferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function sendChunkedRawHttpPost({ port, pathname, token, chunks, delayMs = 4 }) {
  return new Promise((resolve, reject) => {
    const totalLength = chunks.reduce((acc, buf) => acc + buf.length, 0);
    const socket = net.createConnection({ host: '127.0.0.1', port });
    const responseChunks = [];
    let settled = false;

    const finish = (err, data) => {
      if (settled) return;
      settled = true;
      if (err) reject(err);
      else resolve(data);
    };

    socket.on('error', err => {
      if (responseChunks.length > 0) {
        finish(null, Buffer.concat(responseChunks).toString('utf8'));
      } else {
        finish(err);
      }
    });
    socket.on('data', chunk => responseChunks.push(chunk));
    socket.on('close', () => {
      finish(null, Buffer.concat(responseChunks).toString('utf8'));
    });

    socket.on('connect', async () => {
      try {
        const headers = [
          `POST ${pathname} HTTP/1.1`,
          `Host: 127.0.0.1:${port}`,
          `X-AG-Context-Token: ${token}`,
          'Content-Type: application/json; charset=utf-8',
          `Content-Length: ${totalLength}`,
          'Connection: close',
          '',
          ''
        ].join('\r\n');
        socket.write(headers);
        for (const piece of chunks) {
          if (socket.destroyed) break;
          socket.write(piece);
          if (delayMs > 0) {
            await new Promise(r => setTimeout(r, delayMs));
          }
        }
      } catch (err) {
        finish(err);
      }
    });
  });
}

function decodeChunkedBody(rawBody) {
  let cursor = 0;
  const parts = [];
  while (cursor < rawBody.length) {
    const lineEnd = rawBody.indexOf('\r\n', cursor);
    if (lineEnd < 0) break;
    const sizeHex = rawBody.slice(cursor, lineEnd).split(';')[0].trim();
    const size = parseInt(sizeHex, 16);
    if (!Number.isFinite(size) || size <= 0) break;
    const chunkStart = lineEnd + 2;
    const chunkBuf = Buffer.from(rawBody.slice(chunkStart), 'utf8');
    parts.push(chunkBuf.subarray(0, size));
    const consumedChars = chunkBuf.subarray(0, size).toString('utf8').length;
    cursor = chunkStart + consumedChars + 2;
  }
  return Buffer.concat(parts).toString('utf8');
}

function parseRawHttpResponse(raw) {
  const splitIdx = raw.indexOf('\r\n\r\n');
  const head = splitIdx >= 0 ? raw.slice(0, splitIdx) : raw;
  const rawBody = splitIdx >= 0 ? raw.slice(splitIdx + 4) : '';
  const statusMatch = head.match(/^HTTP\/\d\.\d\s+(\d+)/);
  const statusCode = statusMatch ? Number(statusMatch[1]) : 0;
  const isChunked = /transfer-encoding:\s*chunked/i.test(head);
  const body = isChunked ? decodeChunkedBody(rawBody) : rawBody;
  return { statusCode, head, body };
}

test('R4-12a: startIdeBridgeServer 按 Buffer 收集分片避免跨 TCP 分片截断多字节 UTF-8 中文并保持 1MB 限流', async (t) => {
  let receivedSettings = null;
  const bridge = createIdeBridge({
    discoverLiveDaemonHubs: () => [],
    savePluginSettings: async req => {
      receivedSettings = req;
      return { ok: true, saved: req };
    }
  });
  const srv = await startIdeBridgeServer({ bridge });
  t.after(async () => {
    await srv.close();
    bridge.dispose();
  });

  const payloadObj = {
    note: '中文跨分片测试：上下文看板与配额监控🚀🔥🎉',
    nested: { label: '简体中文与四字节表情符号😀👍' }
  };
  const payloadBuf = Buffer.from(JSON.stringify(payloadObj), 'utf8');

  const chineseStart = payloadBuf.indexOf(Buffer.from('中文', 'utf8'));
  const emojiStart = payloadBuf.indexOf(Buffer.from('🚀', 'utf8'));
  assert.ok(chineseStart > 0 && emojiStart > chineseStart);

  const splitPoints = [
    chineseStart + 1,
    chineseStart + 2,
    chineseStart + 4,
    emojiStart + 1,
    emojiStart + 2,
    emojiStart + 3
  ];
  const pieces = [];
  let cursor = 0;
  for (const pt of splitPoints) {
    pieces.push(payloadBuf.subarray(cursor, pt));
    cursor = pt;
  }
  pieces.push(payloadBuf.subarray(cursor));

  const rawResp = await sendChunkedRawHttpPost({
    port: srv.port,
    pathname: '/save-settings',
    token: srv.token,
    chunks: pieces,
    delayMs: 5
  });
  const parsed = parseRawHttpResponse(rawResp);
  assert.equal(parsed.statusCode, 200);
  const json = JSON.parse(parsed.body);
  assert.equal(json.ok, true);
  assert.deepEqual(receivedSettings, payloadObj);
  assert.equal(receivedSettings.note.includes('\uFFFD'), false);
  assert.equal(receivedSettings.nested.label.includes('\uFFFD'), false);

  const oversizedBuf = Buffer.from('中'.repeat(350000), 'utf8');
  const oversizedStatus = await new Promise((resolve, reject) => {
    let resolved = false;
    const req = http.request({
      host: '127.0.0.1',
      port: srv.port,
      path: '/save-settings',
      method: 'POST',
      headers: {
        'X-AG-Context-Token': srv.token,
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Length': oversizedBuf.length
      }
    }, res => {
      resolved = true;
      res.resume();
      res.on('end', () => resolve(res.statusCode));
    });
    req.on('error', err => {
      if (!resolved) reject(err);
    });
    const chunkSize = 64 * 1024;
    for (let offset = 0; offset < oversizedBuf.length; offset += chunkSize) {
      if (req.destroyed) break;
      req.write(oversizedBuf.subarray(offset, offset + chunkSize));
    }
    if (!req.destroyed) req.end();
  });
  assert.equal(oversizedStatus, 413);
});

test('R4-12b: createIdeBridge dispose 后拒绝新 dispatch 并拦截在途慢请求回填 statusSnapshotCache', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-r4-12b-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const snapFile = path.join(tmpDir, 'snap.json');
  fs.writeFileSync(snapFile, JSON.stringify({ rev: 1 }), 'utf8');

  const collectGate = createDeferred();
  const sessId = '11111111-2222-3333-4444-555555555555';
  const mockHub = {
    origin: 'https://127.0.0.1:59444',
    httpsOrigin: 'https://127.0.0.1:59444',
    httpOrigin: 'http://127.0.0.1:59445',
    httpsPort: 59444,
    httpPort: 59445,
    pid: process.pid,
    mtimeMs: Date.now()
  };

  const bridge = createIdeBridge({
    workspacePath: tmpDir,
    snapshotFiles: [snapFile],
    discoverLiveDaemonHubs: () => [mockHub],
    inspectProcessCommandLines: async () => new Map([[process.pid, `agy.exe --hub --add-dir=${tmpDir}`]]),
    connect: async () => ({
      call: async () => ({
        trajectorySummaries: {
          [sessId]: {
            summary: 'Slow Summary Session',
            workspacePath: tmpDir,
            lastModifiedTime: Date.now()
          }
        }
      })
    }),
    collect: async () => {
      await collectGate.promise;
      return {
        workspacePath: tmpDir,
        latest: { actual: 32000, budget: 200000, model: 'gemini-4-neon' }
      };
    },
    fetchQuotaSnapshotFromHost: async () => ({
      snapshot: { badgeText: '85%', pools: [] }
    }),
    getPluginSettings: () => ({})
  });

  const inFlightSummary = bridge.dispatch('/ide-status-summary', {});
  await new Promise(r => setTimeout(r, 15));

  bridge.dispose();

  const rejected = await bridge.dispatch('/runtime-info', {});
  assert.equal(rejected.ok, false);
  assert.equal(rejected.code, 'BRIDGE_DISPOSED');
  assert.equal(rejected.statusCode, 410);

  collectGate.resolve();
  await inFlightSummary;
  assert.equal(bridge.getSnapshotCacheStats().size, 0);
});

test('R4-12c: /open-dashboard-browser 复用活跃托管服务实例并在 dispose 竞态下立即关闭释放零孤儿泄漏', async (t) => {
  let startCount = 0;
  const createdServers = [];

  const createFakeCliServer = (port) => {
    const emitter = new EventEmitter();
    emitter.listening = true;
    const srv = {
      ok: true,
      port,
      pid: process.pid,
      baseUrl: `http://127.0.0.1:${port}`,
      url: `http://127.0.0.1:${port}`,
      server: emitter,
      closeCalls: 0,
      close() {
        this.closeCalls += 1;
        emitter.listening = false;
        emitter.emit('close');
      }
    };
    createdServers.push(srv);
    return srv;
  };

  const bridgeReuse = createIdeBridge({
    discoverLiveDaemonHubs: () => [],
    startCliUiServer: async () => {
      startCount += 1;
      return createFakeCliServer(57100 + startCount);
    }
  });
  t.after(() => bridgeReuse.dispose());

  const first = await bridgeReuse.dispatch('/open-dashboard-browser', { sessionId: 'sess-alpha', source: 'desktop' });
  const second = await bridgeReuse.dispatch('/open-dashboard-browser', { sessionId: 'sess-beta', source: 'cli' });

  assert.equal(first.ok, true);
  assert.equal(second.ok, true);
  assert.equal(startCount, 1);
  assert.equal(second.port, first.port);
  assert.equal(second.reused, true);
  assert.match(first.url, /sessionId=sess-alpha&source=desktop/);
  assert.match(second.url, /sessionId=sess-beta&source=cli/);

  createdServers[0].close();
  const third = await bridgeReuse.dispatch('/open-dashboard-browser', { sessionId: 'sess-gamma' });
  assert.equal(third.ok, true);
  assert.equal(startCount, 2);
  assert.notEqual(third.port, first.port);

  const slowStartGate = createDeferred();
  let orphanSrv = null;
  const bridgeDisposeRace = createIdeBridge({
    discoverLiveDaemonHubs: () => [],
    startCliUiServer: async () => {
      await slowStartGate.promise;
      orphanSrv = createFakeCliServer(57999);
      return orphanSrv;
    }
  });

  const pendingOpen = bridgeDisposeRace.dispatch('/open-dashboard-browser', { sessionId: 'sess-race' });
  await new Promise(r => setTimeout(r, 10));
  bridgeDisposeRace.dispose();
  slowStartGate.resolve();

  const raceRes = await pendingOpen;
  assert.equal(raceRes.ok, false);
  assert.equal(raceRes.code, 'BRIDGE_DISPOSED');
  assert.ok(orphanSrv);
  assert.equal(orphanSrv.closeCalls, 1);
  assert.equal(orphanSrv.server.listening, false);
});

function createMockVscodeHarness(initialConfig = {}) {
  const cfgValues = {
    refreshIntervalMs: 60000,
    showStatusBar: true,
    defaultPanel: 'context',
    lowQuotaThresholdPct: 20,
    ...initialConfig
  };
  let configChangeListener = null;
  let registeredProvider = null;
  const createdPanels = [];
  const savedDialogs = [];
  const infoMessages = [];
  const errorMessages = [];
  const statusBarItem = {
    text: '',
    tooltip: '',
    command: '',
    color: undefined,
    backgroundColor: undefined,
    shown: false,
    disposed: false,
    show() { this.shown = true; },
    hide() { this.shown = false; },
    dispose() { this.disposed = true; }
  };

  const makeMockWebview = ({ throwAfterDispose = false } = {}) => {
    const posted = [];
    let msgHandler = null;
    let isDisposed = false;
    return {
      cspSource: 'vscode-webview://r4-test',
      options: null,
      html: '',
      posted,
      markDisposed() { isDisposed = true; },
      asWebviewUri: uri => ({ toString: () => `vscode-webview://r4-test/${path.basename(uri.fsPath)}` }),
      postMessage: async msg => {
        if (isDisposed && throwAfterDispose) {
          throw new Error('Webview is disposed');
        }
        posted.push(msg);
        return true;
      },
      onDidReceiveMessage: fn => {
        msgHandler = fn;
        return { dispose() { msgHandler = null; } };
      },
      triggerMessage: async msg => {
        if (msgHandler) await msgHandler(msg);
      }
    };
  };

  const scheduledTimeouts = [];
  let timerIdSeq = 0;
  const mockTimers = {
    setInterval: () => ++timerIdSeq,
    clearInterval: () => {},
    setTimeout: (fn, ms) => {
      const id = ++timerIdSeq;
      scheduledTimeouts.push({ id, fn, ms, cleared: false, fired: false });
      return id;
    },
    clearTimeout: id => {
      const rec = scheduledTimeouts.find(t => t.id === id);
      if (rec) rec.cleared = true;
    }
  };

  const flushTimeouts = (minDelayMs = 0) => {
    for (const rec of [...scheduledTimeouts]) {
      if (!rec.cleared && !rec.fired && rec.ms >= minDelayMs) {
        rec.fired = true;
        rec.fn();
      }
    }
  };

  let quickPickResolver = async items => items[0] || null;
  let saveDialogResolver = async () => savedDialogs.shift() || null;

  const mockVscode = {
    StatusBarAlignment: { Left: 1, Right: 2 },
    ViewColumn: { Active: 1, Beside: 2 },
    ThemeColor: class ThemeColor { constructor(id) { this.id = id; } },
    Uri: {
      file: p => ({ fsPath: p, toString: () => `file://${p}` }),
      parse: u => ({ toString: () => u })
    },
    env: { language: 'en' },
    workspace: {
      workspaceFolders: [{ uri: { fsPath: 'C:\\Work\\R4Test' } }],
      getConfiguration: () => ({
        get: (k, def) => (k in cfgValues ? cfgValues[k] : def)
      }),
      onDidChangeConfiguration: fn => {
        configChangeListener = fn;
        return { dispose() { configChangeListener = null; } };
      },
      openTextDocument: async arg => ({ arg })
    },
    window: {
      createStatusBarItem: () => statusBarItem,
      registerWebviewViewProvider: (id, provider) => {
        assert.equal(id, VIEW_TYPE_SIDEBAR);
        registeredProvider = provider;
        return { dispose() {} };
      },
      createWebviewPanel: (viewType, title) => {
        assert.equal(viewType, VIEW_TYPE_PANEL);
        const wv = makeMockWebview({ throwAfterDispose: true });
        let disposeHandler = null;
        let viewStateHandler = null;
        const panel = {
          title,
          visible: true,
          webview: wv,
          reveal() { this.visible = true; },
          onDidChangeViewState: fn => {
            viewStateHandler = fn;
            return { dispose() { viewStateHandler = null; } };
          },
          onDidDispose: fn => {
            disposeHandler = fn;
            return { dispose() { disposeHandler = null; } };
          },
          emitViewState(nextVisible) {
            this.visible = nextVisible;
            if (viewStateHandler) viewStateHandler({ webviewPanel: this });
          },
          dispose() {
            wv.markDisposed();
            const h = disposeHandler;
            disposeHandler = null;
            if (h) h();
          }
        };
        createdPanels.push(panel);
        return panel;
      },
      showTextDocument: async doc => ({ doc }),
      showQuickPick: async (items, opts) => quickPickResolver(items, opts),
      showSaveDialog: async opts => saveDialogResolver(opts),
      showInformationMessage: msg => infoMessages.push(msg),
      showErrorMessage: msg => errorMessages.push(msg)
    },
    commands: {
      registerCommand: () => ({ dispose() {} })
    }
  };

  return {
    mockVscode,
    mockTimers,
    flushTimeouts,
    statusBarItem,
    cfgValues,
    createdPanels,
    savedDialogs,
    infoMessages,
    errorMessages,
    makeMockWebview,
    getRegisteredProvider: () => registeredProvider,
    triggerConfigChange: patch => {
      Object.assign(cfgValues, patch);
      if (configChangeListener) {
        configChangeListener({
          affectsConfiguration: section => section === 'antigravityContextViewer'
        });
      }
    },
    setQuickPickResolver: fn => { quickPickResolver = fn; },
    setSaveDialogResolver: fn => { saveDialogResolver = fn; }
  };
}

test('R4-11a: refreshAll 在途切会话与改配置递增 epoch，旧慢回包严禁回滚状态栏与会话缓存并自动补跑最新刷新', async () => {
  const harness = createMockVscodeHarness({ lowQuotaThresholdPct: 20 });
  const slowSessionsGateA = createDeferred();
  const slowSummaryGateB = createDeferred();
  const summaryRequests = [];
  let sessionsCallIdx = 0;

  const ctrl = createExtensionController(harness.mockVscode, {
    timers: harness.mockTimers,
    ideBridgeModule: {
      IDE_BRIDGE_CAPABILITIES,
      createIdeBridge: () => ({
        capabilities: IDE_BRIDGE_CAPABILITIES,
        async dispatch(route, body) {
          if (route === '/ide-sessions') {
            sessionsCallIdx += 1;
            const callNo = sessionsCallIdx;
            if (callNo === 1) {
              await slowSessionsGateA.promise;
              return {
                ok: true,
                connected: true,
                activeSessionId: 'sess-a',
                sessions: [{ id: 'sess-a', title: 'Session A', stepCount: 3 }]
              };
            }
            return {
              ok: true,
              connected: true,
              activeSessionId: body.sessionId || 'sess-b',
              sessions: [
                { id: 'sess-a', title: 'Session A', stepCount: 3 },
                { id: 'sess-b', title: 'Session B', stepCount: 9 }
              ]
            };
          }
          if (route === '/ide-status-summary') {
            summaryRequests.push({ sessionId: body.sessionId || null, force: Boolean(body.force) });
            if (body.sessionId === 'sess-b' && summaryRequests.length === 1) {
              await slowSummaryGateB.promise;
            }
            if (body.sessionId === 'sess-b') {
              return {
                ok: true,
                connected: true,
                activeSessionId: 'sess-b',
                sessionTitle: 'Session B',
                usedTokens: 50000,
                limitTokens: 200000,
                usagePct: 25,
                quotaSummary: '60%',
                lowestQuotaPct: 60,
                lowQuotaWarning: false
              };
            }
            return {
              ok: true,
              connected: true,
              activeSessionId: 'sess-a',
              sessionTitle: 'Session A',
              usedTokens: 190000,
              limitTokens: 200000,
              usagePct: 95,
              quotaSummary: '10%',
              lowestQuotaPct: 10,
              lowQuotaWarning: true
            };
          }
          return { ok: true };
        },
        dispose() {}
      })
    }
  });

  ctrl.register({ subscriptions: [] });
  const sidebarWv = harness.makeMockWebview();
  harness.getRegisteredProvider().resolveWebviewView({
    visible: true,
    webview: sidebarWv,
    onDidChangeVisibility: () => ({ dispose() {} }),
    onDidDispose: () => {}
  });

  await sidebarWv.triggerMessage({ type: 'select-session', sessionId: 'sess-b' });
  slowSessionsGateA.resolve();
  await new Promise(r => setTimeout(r, 20));

  assert.equal(ctrl.getStateForTest().pinnedSessionId, 'sess-b');
  assert.equal(summaryRequests.some(r => r.sessionId === 'sess-a'), false);
  assert.equal(summaryRequests.length, 1);
  assert.equal(summaryRequests[0].sessionId, 'sess-b');

  harness.triggerConfigChange({ lowQuotaThresholdPct: 75 });
  slowSummaryGateB.resolve();
  await new Promise(r => setTimeout(r, 25));

  assert.equal(summaryRequests.length, 2);
  assert.equal(summaryRequests[1].sessionId, 'sess-b');
  assert.equal(summaryRequests[1].force, false);
  assert.match(harness.statusBarItem.text, /^\$\(warning\) AGY: 50K \(25%\) · 60%$/);
  assert.equal(harness.statusBarItem.backgroundColor?.id, 'statusBarItem.warningBackground');
  assert.equal(ctrl.getStateForTest().sessionsCount, 2);

  ctrl.dispose();
});

test('R4-11b: openDashboardPanel 300ms 兜底定时器读取最新目标面板并在 webview-ready 后跳过重复推送', async () => {
  const harness = createMockVscodeHarness();
  const ctrl = createExtensionController(harness.mockVscode, {
    timers: harness.mockTimers,
    ideBridgeModule: {
      IDE_BRIDGE_CAPABILITIES,
      createIdeBridge: () => ({
        capabilities: IDE_BRIDGE_CAPABILITIES,
        dispatch: async () => ({ ok: true, connected: true, sessions: [] }),
        dispose() {}
      })
    }
  });
  ctrl.register({ subscriptions: [] });

  const panel1 = ctrl.openDashboardPanel('context');
  await panel1.webview.triggerMessage({ type: 'panel-changed', panel: 'quota' });
  panel1.webview.posted.length = 0;

  harness.flushTimeouts(300);
  const showMsgs1 = panel1.webview.posted.filter(m => m.type === 'show-panel');
  assert.equal(showMsgs1.length, 1);
  assert.equal(showMsgs1[0].panel, 'quota');

  panel1.dispose();

  const panel2 = ctrl.openDashboardPanel('context');
  await panel2.webview.triggerMessage({ type: 'webview-ready' });
  await panel2.webview.triggerMessage({ type: 'panel-changed', panel: 'tokens' });
  panel2.webview.posted.length = 0;

  harness.flushTimeouts(300);
  const showMsgs2 = panel2.webview.posted.filter(m => m.type === 'show-panel');
  assert.equal(showMsgs2.length, 0);

  ctrl.dispose();
});

test('R4-11c: wireWebviewMessages 拦截已销毁 Webview 的慢回包 postMessage 与 HTML 导出原子替换落盘', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-r4-11c-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const harness = createMockVscodeHarness();
  const slowOkGate = createDeferred();
  const slowErrGate = createDeferred();

  const ctrl = createExtensionController(harness.mockVscode, {
    timers: harness.mockTimers,
    ideBridgeModule: {
      IDE_BRIDGE_CAPABILITIES,
      createIdeBridge: () => ({
        capabilities: IDE_BRIDGE_CAPABILITIES,
        async dispatch(route, body) {
          if (route === '/scan' && body?.mode === 'slow-ok') {
            await slowOkGate.promise;
            return { ok: true, data: { stale: true } };
          }
          if (route === '/scan' && body?.mode === 'slow-err') {
            await slowErrGate.promise;
            throw new Error('slow boom');
          }
          if (route === '/export-session') {
            return {
              ok: true,
              format: body.format,
              content: '<!doctype html><html><body>原子导出测试</body></html>',
              suggestedFilename: 'session.html'
            };
          }
          return { ok: true, connected: true, sessions: [] };
        },
        dispose() {}
      })
    }
  });

  ctrl.register({
    subscriptions: [],
    workspaceState: {
      get: k => (k === 'antigravityContextViewer.pinnedSessionId' ? 'sess-export-1' : null),
      update: async () => {}
    }
  });

  const panel = ctrl.openDashboardPanel('context');
  panel.webview.posted.length = 0;

  const pSlowOk = panel.webview.triggerMessage({
    type: 'bridge-invoke',
    reqId: 'req-ok',
    route: '/scan',
    body: { mode: 'slow-ok' }
  });
  const pSlowErr = panel.webview.triggerMessage({
    type: 'bridge-invoke',
    reqId: 'req-err',
    route: '/scan',
    body: { mode: 'slow-err' }
  });

  panel.dispose();

  slowOkGate.resolve();
  slowErrGate.resolve();
  await Promise.all([pSlowOk, pSlowErr]);

  assert.equal(panel.webview.posted.length, 0);

  const targetHtml = path.join(tmpDir, 'exported-report.html');
  fs.writeFileSync(targetHtml, '<html>old-content</html>', 'utf8');

  harness.setQuickPickResolver(async items => items.find(x => x.format === 'html'));
  harness.setSaveDialogResolver(async () => ({ fsPath: targetHtml }));

  const origRenameSync = fs.renameSync;
  const renameCalls = [];
  fs.renameSync = (src, dst) => {
    renameCalls.push({ src, dst });
    return origRenameSync(src, dst);
  };
  let expRes;
  try {
    expRes = await ctrl.exportCurrentSession();
  } finally {
    fs.renameSync = origRenameSync;
  }

  assert.equal(expRes.ok, true);
  assert.equal(expRes.format, 'html');
  assert.equal(expRes.savedPath, targetHtml);
  assert.equal(renameCalls.length, 1);
  assert.equal(path.dirname(renameCalls[0].src), tmpDir);
  assert.match(path.basename(renameCalls[0].src), /^\.exported-report\.html\.\d+\.[0-9a-f]+\.tmp$/);
  assert.equal(renameCalls[0].dst, path.resolve(targetHtml));
  assert.equal(fs.readFileSync(targetHtml, 'utf8'), '<!doctype html><html><body>原子导出测试</body></html>');
  assert.deepEqual(fs.readdirSync(tmpDir), ['exported-report.html']);

  fs.renameSync = () => {
    throw new Error('simulated rename failure');
  };
  let failRes;
  try {
    failRes = await ctrl.exportCurrentSession();
  } finally {
    fs.renameSync = origRenameSync;
  }
  assert.equal(failRes.ok, false);
  assert.match(failRes.error, /simulated rename failure/);
  assert.equal(fs.readFileSync(targetHtml, 'utf8'), '<!doctype html><html><body>原子导出测试</body></html>');
  assert.deepEqual(fs.readdirSync(tmpDir), ['exported-report.html']);

  ctrl.dispose();
});
