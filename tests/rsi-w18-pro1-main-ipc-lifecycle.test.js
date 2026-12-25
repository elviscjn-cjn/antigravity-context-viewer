'use strict';

process.env.AG_METER_TEST_MODE = '1';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');
const { EventEmitter } = require('node:events');

function createFakeIpc() {
  const fakeIpc = new EventEmitter();
  fakeIpc._invokeHandlers = new Map();
  fakeIpc.handle = function (channel, listener) {
    this._invokeHandlers.set(channel, listener);
  };
  fakeIpc.removeHandler = function (channel) {
    this._invokeHandlers.delete(channel);
  };
  return fakeIpc;
}

function loadMeterMainIsolated({
  mockBrowserWindow,
  mockExportSessionTranscriptAsync,
  mockCustomModels,
  mockWin
} = {}) {
  const meterMainPath = require.resolve('../lib/meter-main');
  delete require.cache[meterMainPath];

  const mockApp = new EventEmitter();
  mockApp.getVersion = () => '2.43.1';
  mockApp.getPath = () => os.tmpdir();
  mockApp.whenReady = () => Promise.resolve();

  const defaultIpc = createFakeIpc();
  const origLoad = Module._load;

  Module._load = function (request, parent, isMain) {
    if (request === 'electron') {
      const BrowserWindowMock = mockBrowserWindow || class DummyBrowserWindow {
        static fromWebContents() {
          return mockWin || null;
        }
        static getAllWindows() {
          return mockWin ? [mockWin] : [];
        }
      };
      if (mockBrowserWindow && typeof mockBrowserWindow.fromWebContents !== 'function') {
        mockBrowserWindow.fromWebContents = () => mockWin || null;
      }
      if (mockBrowserWindow && typeof mockBrowserWindow.getAllWindows !== 'function') {
        mockBrowserWindow.getAllWindows = () => (mockWin ? [mockWin] : []);
      }
      return {
        app: mockApp,
        ipcMain: defaultIpc,
        BrowserWindow: BrowserWindowMock,
        BaseWindow: { getAllWindows: () => (mockWin ? [mockWin] : []) },
        Menu: { buildFromTemplate: (tpl) => tpl },
        nativeTheme: { themeSource: 'system', shouldUseDarkColors: true },
        dialog: null,
        shell: null
      };
    }
    if (mockExportSessionTranscriptAsync && request === './meter-session-export' && parent && path.resolve(parent.filename) === path.resolve(meterMainPath)) {
      return {
        exportSessionTranscriptAsync: mockExportSessionTranscriptAsync
      };
    }
    if (mockCustomModels && request === './custom-models' && parent && path.resolve(parent.filename) === path.resolve(meterMainPath)) {
      return mockCustomModels;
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
    defaultIpc,
    cleanup() {
      try { mod.disposeMeterMain({ ipcMain: defaultIpc, unbindApp: true }); } catch { }
      Module._load = origLoad;
      delete require.cache[meterMainPath];
    }
  };
}

function makeSenderEvent({ url, isSubFrame = false, frameUrl = null }) {
  const mainFrame = { url };
  const senderFrame = isSubFrame ? { url: frameUrl || url } : mainFrame;
  const sender = {
    id: isSubFrame ? 202 : 101,
    mainFrame,
    isDestroyed: () => false,
    getURL: () => url
  };
  return {
    sender,
    senderFrame,
    returnValue: Symbol('unset')
  };
}

test('R18-01 IPC guard: sync-overlay, custom-model-labels-sync, and custom-role-ids-sync reject non-main-frame and non-local callers', async () => {
  let overlayCalls = 0;
  let menuBarCalls = 0;
  let customModelReads = 0;

  const mockWin = {
    id: 1,
    isDestroyed: () => false,
    isMenuBarVisible: () => true,
    setMenuBarVisibility: () => { menuBarCalls += 1; },
    setTitleBarOverlay: () => { overlayCalls += 1; },
    webContents: { id: 101, isDestroyed: () => false, getURL: () => 'http://127.0.0.1:41234/' }
  };

  const mockCustomModels = {
    resolveCustomModelsConfigPath: () => '/virtual/r18-custom-models.json',
    readConfig: () => {
      customModelReads += 1;
      return { enabled: true };
    },
    extractCustomModelBrandMeta: () => [{ id: 'vendor-secret-model', label: 'Secret' }],
    extractCustomRoleIds: () => ({ orchestrators: ['orch-1'], executors: ['exec-1'] })
  };

  const ctx = loadMeterMainIsolated({ mockWin, mockCustomModels });
  const fakeIpc = createFakeIpc();

  try {
    ctx.mod.invalidateReadOnlyBridgeCache('all');
    ctx.mod.registerMeterIpcHandlers(fakeIpc);

    const syncOverlayHandler = fakeIpc._invokeHandlers.get('context-meter:sync-overlay');
    assert.equal(typeof syncOverlayHandler, 'function');

    const rejectedEvents = [
      makeSenderEvent({ url: 'http://127.0.0.1:41234/chat', isSubFrame: true, frameUrl: 'http://127.0.0.1:41234/iframe' }),
      makeSenderEvent({ url: 'https://evil.example.com/page', isSubFrame: false }),
      makeSenderEvent({ url: 'file:///C:/temp/webview.html', isSubFrame: false }),
      makeSenderEvent({ url: 'data:text/html,<h1>x</h1>', isSubFrame: false }),
      { sender: null, senderFrame: null, returnValue: Symbol('unset') }
    ];

    for (const evt of rejectedEvents) {
      const overlayRes = await syncOverlayHandler(evt, { color: '#ff0000', frameColor: '#ff0000', height: 30 });
      assert.deepEqual(overlayRes, { ok: false, rejected: 'non_main_frame' });

      const labelsEvent = { ...evt, returnValue: Symbol('unset') };
      fakeIpc.emit('context-meter:custom-model-labels-sync', labelsEvent);
      assert.deepEqual(labelsEvent.returnValue, []);

      const rolesEvent = { ...evt, returnValue: Symbol('unset') };
      fakeIpc.emit('context-meter:custom-role-ids-sync', rolesEvent);
      assert.equal(rolesEvent.returnValue, null);
    }

    assert.equal(overlayCalls, 0);
    assert.equal(menuBarCalls, 0);
    assert.equal(customModelReads, 0);

    const validEvent = makeSenderEvent({ url: 'http://127.0.0.1:41234/chat', isSubFrame: false });
    const okOverlay = await syncOverlayHandler(validEvent, { color: '#112233', symbolColor: '#ffffff', height: 30 });
    assert.equal(okOverlay.ok, true);
    assert.equal(overlayCalls, 1);

    const validLabelsEvent = makeSenderEvent({ url: 'http://127.0.0.1:41234/chat', isSubFrame: false });
    fakeIpc.emit('context-meter:custom-model-labels-sync', validLabelsEvent);
    assert.deepEqual(validLabelsEvent.returnValue, [{ id: 'vendor-secret-model', label: 'Secret' }]);

    const validRolesEvent = makeSenderEvent({ url: 'http://127.0.0.1:41234/chat', isSubFrame: false });
    fakeIpc.emit('context-meter:custom-role-ids-sync', validRolesEvent);
    assert.deepEqual(validRolesEvent.returnValue, { orchestrators: ['orch-1'], executors: ['exec-1'] });
    assert.equal(customModelReads, 1);
  } finally {
    ctx.mod.unregisterMeterIpcHandlers(fakeIpc);
    ctx.cleanup();
  }
});

test('R18-01 watcher lifecycle: hostConfigWatcher and hostConfigWatchTimer release idempotently on unregister, hot rebind, and dispose', async () => {
  const ctx = loadMeterMainIsolated();
  const fakeIpc = createFakeIpc();
  const createdWatchers = [];
  let changeCallbacks = 0;

  const mockWatchFs = (dir, opts, listener) => {
    const emitter = new EventEmitter();
    const record = {
      dir,
      opts,
      listener,
      closeCount: 0,
      watcher: emitter
    };
    emitter.close = () => {
      record.closeCount += 1;
    };
    createdWatchers.push(record);
    return emitter;
  };

  try {
    ctx.mod.registerMeterIpcHandlers(fakeIpc, {
      watchHostConfig: true,
      hostConfigDir: '/virtual/gemini-config',
      watchFs: mockWatchFs,
      hostConfigWatchDebounceMs: 60,
      onHostConfigChange: () => { changeCallbacks += 1; }
    });

    assert.equal(createdWatchers.length, 1);
    let stats = ctx.mod.getMeterMainLifecycleStatsForTest(fakeIpc);
    assert.equal(stats.hasHostConfigWatcher, true);
    assert.equal(stats.hasHostConfigWatchTimer, false);

    createdWatchers[0].listener('change', 'unrelated.json');
    assert.equal(ctx.mod.getMeterMainLifecycleStatsForTest(fakeIpc).hasHostConfigWatchTimer, false);

    createdWatchers[0].listener('change', 'config.json');
    assert.equal(ctx.mod.getMeterMainLifecycleStatsForTest(fakeIpc).hasHostConfigWatchTimer, true);

    const unregisteredFirst = ctx.mod.unregisterMeterIpcHandlers(fakeIpc);
    assert.equal(unregisteredFirst, true);
    assert.equal(createdWatchers[0].closeCount, 1);
    stats = ctx.mod.getMeterMainLifecycleStatsForTest(fakeIpc);
    assert.equal(stats.hasHostConfigWatcher, false);
    assert.equal(stats.hasHostConfigWatchTimer, false);

    const unregisteredSecond = ctx.mod.unregisterMeterIpcHandlers(fakeIpc);
    assert.equal(unregisteredSecond, false);
    assert.equal(createdWatchers[0].closeCount, 1);

    await new Promise((resolve) => setTimeout(resolve, 90));
    assert.equal(changeCallbacks, 0);

    ctx.mod.registerMeterIpcHandlers(fakeIpc, {
      watchHostConfig: true,
      hostConfigDir: '/virtual/gemini-config',
      watchFs: mockWatchFs,
      hostConfigWatchDebounceMs: 60,
      onHostConfigChange: () => { changeCallbacks += 1; }
    });
    assert.equal(createdWatchers.length, 2);
    createdWatchers[1].listener('change', 'config.json');
    assert.equal(ctx.mod.getMeterMainLifecycleStatsForTest(fakeIpc).hasHostConfigWatchTimer, true);

    ctx.mod.registerMeterIpcHandlers(fakeIpc, {
      watchHostConfig: true,
      hostConfigDir: '/virtual/gemini-config',
      watchFs: mockWatchFs,
      hostConfigWatchDebounceMs: 60,
      onHostConfigChange: () => { changeCallbacks += 1; }
    });
    assert.equal(createdWatchers.length, 3);
    assert.equal(createdWatchers[1].closeCount, 1);
    assert.equal(createdWatchers[2].closeCount, 0);
    assert.equal(ctx.mod.getMeterMainLifecycleStatsForTest(fakeIpc).hasHostConfigWatcher, true);
    assert.equal(ctx.mod.getMeterMainLifecycleStatsForTest(fakeIpc).hasHostConfigWatchTimer, false);

    createdWatchers[2].listener('change', 'config.json');
    assert.equal(ctx.mod.getMeterMainLifecycleStatsForTest(fakeIpc).hasHostConfigWatchTimer, true);

    ctx.mod.disposeMeterMain({ ipcMain: fakeIpc, unbindApp: false });
    assert.equal(createdWatchers[2].closeCount, 1);
    stats = ctx.mod.getMeterMainLifecycleStatsForTest(fakeIpc);
    assert.equal(stats.hasHostConfigWatcher, false);
    assert.equal(stats.hasHostConfigWatchTimer, false);

    ctx.mod.disposeMeterMain({ ipcMain: fakeIpc, unbindApp: false });
    assert.equal(createdWatchers[2].closeCount, 1);

    await new Promise((resolve) => setTimeout(resolve, 90));
    assert.equal(changeCallbacks, 0);
  } finally {
    ctx.mod.unregisterMeterIpcHandlers(fakeIpc);
    ctx.cleanup();
  }
});

test('R18-01 watcher lifecycle: real temporary directory fs.watch closes cleanly on dispose', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-r18-host-cfg-'));
  const ctx = loadMeterMainIsolated();
  const fakeIpc = createFakeIpc();

  try {
    ctx.mod.registerMeterIpcHandlers(fakeIpc, {
      watchHostConfig: true,
      hostConfigDir: tmpDir
    });
    assert.equal(ctx.mod.getMeterMainLifecycleStatsForTest(fakeIpc).hasHostConfigWatcher, true);
    ctx.mod.disposeMeterMain({ ipcMain: fakeIpc, unbindApp: false });
    assert.equal(ctx.mod.getMeterMainLifecycleStatsForTest(fakeIpc).hasHostConfigWatcher, false);
  } finally {
    ctx.mod.unregisterMeterIpcHandlers(fakeIpc);
    ctx.cleanup();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('R18-01 PDF render timeout guard: destroys hidden BrowserWindow on loadFile and printToPDF hang and succeeds normally', async () => {
  const ctx = loadMeterMainIsolated();
  const unhandled = [];
  const onUnhandled = (reason) => unhandled.push(reason);
  process.on('unhandledRejection', onUnhandled);

  try {
    assert.equal(ctx.mod.DEFAULT_PDF_RENDER_TIMEOUT_MS, 15000);

    let loadHangDestroyCount = 0;
    let loadHangRejectLate = null;
    class HangingLoadBrowserWindow {
      constructor() {
        this._destroyed = false;
        this.webContents = {
          printToPDF: async () => Buffer.from('%PDF-should-not-run')
        };
      }
      loadFile() {
        return new Promise((_resolve, reject) => {
          loadHangRejectLate = reject;
        });
      }
      isDestroyed() {
        return this._destroyed;
      }
      destroy() {
        loadHangDestroyCount += 1;
        this._destroyed = true;
        if (typeof loadHangRejectLate === 'function') {
          const fn = loadHangRejectLate;
          loadHangRejectLate = null;
          setTimeout(() => fn(new Error('destroyed_during_load')), 5);
        }
      }
    }

    await assert.rejects(
      () => ctx.mod.renderPdfBufferWithTimeout({
        html: '<html><body>hang load</body></html>',
        BrowserWindowCtor: HangingLoadBrowserWindow,
        timeoutMs: 35,
        settleDelayMs: 0
      }),
      /loadFile timeout/i
    );
    assert.equal(loadHangDestroyCount, 1);

    let printHangDestroyCount = 0;
    let printHangRejectLate = null;
    class HangingPrintBrowserWindow {
      constructor() {
        this._destroyed = false;
        this.webContents = {
          printToPDF: () => new Promise((_resolve, reject) => {
            printHangRejectLate = reject;
          })
        };
      }
      async loadFile() {
        return true;
      }
      isDestroyed() {
        return this._destroyed;
      }
      destroy() {
        printHangDestroyCount += 1;
        this._destroyed = true;
        if (typeof printHangRejectLate === 'function') {
          const fn = printHangRejectLate;
          printHangRejectLate = null;
          setTimeout(() => fn(new Error('destroyed_during_print')), 5);
        }
      }
    }

    await assert.rejects(
      () => ctx.mod.renderPdfBufferWithTimeout({
        html: '<html><body>hang print</body></html>',
        BrowserWindowCtor: HangingPrintBrowserWindow,
        timeoutMs: 35,
        settleDelayMs: 0
      }),
      /printToPDF timeout/i
    );
    assert.equal(printHangDestroyCount, 1);

    let preDestroyedCalls = 0;
    class AlreadyDestroyedBrowserWindow {
      constructor() {
        this._destroyed = true;
        this.webContents = {
          printToPDF: async () => Buffer.from('%PDF-1.4')
        };
      }
      async loadFile() {
        return true;
      }
      isDestroyed() {
        return this._destroyed;
      }
      destroy() {
        preDestroyedCalls += 1;
      }
    }

    await assert.rejects(
      () => ctx.mod.renderPdfBufferWithTimeout({
        html: '<html><body>pre-destroyed</body></html>',
        BrowserWindowCtor: AlreadyDestroyedBrowserWindow,
        timeoutMs: 35,
        settleDelayMs: 0
      }),
      /destroyed before printToPDF/i
    );
    assert.equal(preDestroyedCalls, 0);

    let okDestroyCount = 0;
    let loadedHtmlPath = '';
    class OkPdfBrowserWindow {
      constructor() {
        this._destroyed = false;
        this.webContents = {
          printToPDF: async () => Buffer.from('%PDF-1.7\nOK')
        };
      }
      async loadFile(filePath) {
        loadedHtmlPath = filePath;
        assert.equal(fs.existsSync(filePath), true);
      }
      isDestroyed() {
        return this._destroyed;
      }
      destroy() {
        okDestroyCount += 1;
        this._destroyed = true;
      }
    }

    const pdfBuf = await ctx.mod.renderPdfBufferWithTimeout({
      html: '<html><body>ok pdf</body></html>',
      BrowserWindowCtor: OkPdfBrowserWindow,
      timeoutMs: 200,
      settleDelayMs: 5
    });
    assert.equal(Buffer.isBuffer(pdfBuf), true);
    assert.equal(pdfBuf.toString('utf8'), '%PDF-1.7\nOK');
    assert.equal(okDestroyCount, 1);
    assert.equal(fs.existsSync(loadedHtmlPath), false);

    await new Promise((resolve) => setTimeout(resolve, 30));
    assert.equal(unhandled.length, 0);
  } finally {
    process.removeListener('unhandledRejection', onUnhandled);
    ctx.cleanup();
  }
});

test('R18-01 export-session IPC passes timeout guard to renderPdfBuffer and destroys hung BrowserWindow', async () => {
  let ipcHangDestroyCount = 0;
  class IpcHungBrowserWindow {
    constructor() {
      this._destroyed = false;
      this.webContents = {
        printToPDF: () => new Promise(() => {})
      };
    }
    async loadFile() {
      return true;
    }
    isDestroyed() {
      return this._destroyed;
    }
    destroy() {
      ipcHangDestroyCount += 1;
      this._destroyed = true;
    }
  }

  const ctx = loadMeterMainIsolated({
    mockBrowserWindow: IpcHungBrowserWindow,
    mockExportSessionTranscriptAsync: async (_payload, opts) => {
      assert.equal(typeof opts.renderPdfBuffer, 'function');
      await opts.renderPdfBuffer({ html: '<html><body>ipc hang</body></html>' });
      return { ok: true };
    }
  });
  const fakeIpc = createFakeIpc();

  try {
    ctx.mod.registerMeterIpcHandlers(fakeIpc);
    const exportHandler = fakeIpc._invokeHandlers.get('context-meter:export-session');
    assert.equal(typeof exportHandler, 'function');

    const validEvent = makeSenderEvent({ url: 'http://127.0.0.1:41234/chat', isSubFrame: false });
    const result = await exportHandler(validEvent, {
      format: 'pdf',
      useSaveDialog: false,
      pdfTimeoutMs: 35
    });
    assert.equal(result.ok, false);
    assert.match(String(result.error || ''), /timeout/i);
    assert.equal(ipcHangDestroyCount, 1);
  } finally {
    ctx.mod.unregisterMeterIpcHandlers(fakeIpc);
    ctx.cleanup();
  }
});
