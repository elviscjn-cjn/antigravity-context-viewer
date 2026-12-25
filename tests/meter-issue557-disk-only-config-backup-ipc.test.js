'use strict';

process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const Module = require('node:module');
const { EventEmitter } = require('node:events');

const { generateMeterPreloadCode, validateSyntax } = require('../lib/modular-installer');
const configSync = require('../lib/meter-config-sync');
const AGConfigBackupSyncUI = require('../src/renderer/config-backup-sync-ui');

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

function makeSenderEvent({ url = 'http://127.0.0.1:41234/', isSubFrame = false, frameUrl = null } = {}) {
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

function loadMeterMainIsolated() {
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
      class DummyBrowserWindow {
        static fromWebContents() { return null; }
        static getAllWindows() { return []; }
      }
      return {
        app: mockApp,
        ipcMain: defaultIpc,
        BrowserWindow: DummyBrowserWindow,
        BaseWindow: { getAllWindows: () => [] },
        Menu: { buildFromTemplate: (tpl) => tpl },
        nativeTheme: { themeSource: 'system', shouldUseDarkColors: true },
        dialog: null,
        shell: null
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
    defaultIpc,
    cleanup() {
      try { mod.disposeMeterMain({ ipcMain: defaultIpc, unbindApp: true }); } catch { }
      Module._load = origLoad;
      delete require.cache[meterMainPath];
    }
  };
}

function evaluatePreloadAndExposeApi(invokeImpl) {
  const code = generateMeterPreloadCode();
  assert.equal(validateSyntax(code, 'preload.js'), true);

  const exposed = {};
  const invokeCalls = [];
  const electronMock = {
    webFrame: {
      executeJavaScript: () => Promise.resolve()
    },
    contextBridge: {
      exposeInMainWorld(name, api) {
        exposed[name] = api;
      }
    },
    ipcRenderer: {
      invoke(channel, ...args) {
        invokeCalls.push({ channel, args });
        if (typeof invokeImpl === 'function') {
          return invokeImpl(channel, ...args);
        }
        return Promise.resolve({ ok: true, channel, args });
      },
      send() { },
      sendSync() { return null; },
      on() { },
      removeListener() { }
    }
  };

  const sandbox = {
    electron_1: electronMock,
    process: { isMainFrame: false },
    location: { hostname: '127.0.0.1' },
    require: () => ({}),
    console,
    Promise,
    String,
    Object,
    Array,
    Boolean,
    Number,
    JSON
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(code, sandbox, { filename: 'preload.js' });

  return { code, exposed, invokeCalls };
}

function createMinimalControllerDom(winObj) {
  const byIdMap = new Map();
  const makeEl = (id, tag = 'DIV') => {
    const attrs = new Map();
    const listeners = new Map();
    const el = {
      nodeType: 1,
      id,
      tagName: tag,
      value: '',
      checked: false,
      disabled: false,
      hidden: false,
      textContent: '',
      innerHTML: '',
      className: '',
      dataset: {},
      style: {},
      children: [],
      appendChild(child) {
        if (child) this.children.push(child);
        return child;
      },
      replaceChildren(...nodes) {
        this.children = nodes.slice();
      },
      remove() { },
      contains(target) {
        return target === this || this.children.includes(target);
      },
      classList: {
        _set: new Set(),
        add(...names) { for (const n of names) this._set.add(n); },
        remove(...names) { for (const n of names) this._set.delete(n); },
        toggle(n, force) {
          const on = force === undefined ? !this._set.has(n) : Boolean(force);
          if (on) this._set.add(n); else this._set.delete(n);
          return on;
        },
        contains(n) { return this._set.has(n); }
      },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      setAttribute(k, v) { attrs.set(k, String(v)); },
      removeAttribute(k) { attrs.delete(k); },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type).add(fn);
      },
      removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
      dispatchEvent(ev) {
        const set = listeners.get(ev.type);
        if (set) {
          for (const fn of Array.from(set)) fn(ev);
        }
        return true;
      },
      querySelectorAll() { return []; },
      querySelector() { return null; }
    };
    if (id) byIdMap.set(id, el);
    return el;
  };

  const container = makeEl('ag-ns-sec-config-sync', 'DIV');
  container.getElementById = (id) => byIdMap.get(id) || null;
  container.querySelector = (sel) => {
    if (typeof sel === 'string' && sel.startsWith('#')) {
      return byIdMap.get(sel.slice(1)) || null;
    }
    return null;
  };
  const ids = [
    'ag-cbs-chk-include-creds',
    'ag-cbs-inp-passphrase',
    'ag-cbs-btn-export-file',
    'ag-cbs-btn-copy-json',
    'ag-cbs-btn-pick-import',
    'ag-cbs-import-file',
    'ag-cbs-backup-feedback',
    'ag-cbs-preview-box',
    'ag-cbs-preview-meta',
    'ag-cbs-preview-sections',
    'ag-cbs-btn-confirm-import',
    'ag-cbs-btn-cancel-import',
    'ag-cbs-btn-reparse-preview',
    'ag-cbs-inp-folder-path',
    'ag-cbs-inp-gist-id',
    'ag-cbs-inp-gist-token',
    'ag-cbs-inp-webdav-url',
    'ag-cbs-inp-webdav-user',
    'ag-cbs-inp-webdav-pass',
    'ag-cbs-chk-auto-sync',
    'ag-cbs-btn-save-sync',
    'ag-cbs-btn-test-sync',
    'ag-cbs-btn-push-sync',
    'ag-cbs-btn-pull-sync',
    'ag-cbs-sync-feedback',
    'ag-cbs-sync-status-bar',
    'ag-cbs-snapshots-body',
    'ag-cbs-snapshots-list',
    'ag-cbs-snapshots-feedback',
    'ag-cbs-btn-toggle-snapshots',
    'ag-cbs-btn-refresh-snapshots'
  ];
  for (const id of ids) makeEl(id, 'DIV');

  const doc = {
    getElementById: (id) => byIdMap.get(id) || null,
    createElement: (tag) => makeEl('', String(tag || 'DIV').toUpperCase()),
    body: makeEl('body', 'BODY')
  };
  container.ownerDocument = doc;
  winObj.document = doc;
  return { container, doc, byIdMap };
}

test('Issue557-01 Preload exposes configBackupSync on contextMeterAPI with valid syntax and meter-main avoids live-host dependency', async () => {
  const { exposed, invokeCalls } = evaluatePreloadAndExposeApi();
  assert.ok(exposed.contextMeterAPI);
  assert.equal(typeof exposed.contextMeterAPI.configBackupSync, 'function');

  await exposed.contextMeterAPI.configBackupSync('/config-backup-export', { includeCredentials: true });
  assert.equal(invokeCalls.length, 1);
  assert.equal(invokeCalls[0].channel, 'context-meter:config-backup-sync');
  assert.deepEqual(JSON.parse(JSON.stringify(invokeCalls[0].args[0])), {
    route: '/config-backup-export',
    body: { includeCredentials: true }
  });

  await exposed.contextMeterAPI.configBackupSync({ route: '/config-sync-status', body: { probe: 1 } });
  assert.equal(invokeCalls.length, 2);
  assert.equal(invokeCalls[1].channel, 'context-meter:config-backup-sync');
  assert.deepEqual(JSON.parse(JSON.stringify(invokeCalls[1].args[0])), {
    route: '/config-sync-status',
    body: { probe: 1 }
  });

  const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'lib', 'meter-main.js'), 'utf8');
  assert.equal(/require\(\s*['"]\.\/live-host['"]\s*\)/.test(mainSrc), false);
});

test('Issue557-02 Disk-only mode runs all 8 config backup & sync routes over Electron IPC without LIVE_BRIDGE_UNAVAILABLE', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-issue557-disk-only-'));
  const stateDir = path.join(tmpRoot, 'state');
  const syncFolderDir = path.join(tmpRoot, 'sync-folder');
  fs.mkdirSync(stateDir, { recursive: true });
  fs.mkdirSync(syncFolderDir, { recursive: true });

  const settingsPath = path.join(stateDir, 'settings.json');
  const modulesPath = path.join(stateDir, 'modules.json');
  fs.writeFileSync(settingsPath, JSON.stringify({
    panelLanguage: 'zh-CN',
    compactMode: false,
    theme: 'dark',
    markerValue: 'initial-v1'
  }, null, 2), 'utf8');
  fs.writeFileSync(modulesPath, JSON.stringify({
    modules: {
      chinese: { enabled: true, language: 'zh-CN', brandTitle: 'english' },
      proxy: { enabled: false, proxyUrl: '' }
    }
  }, null, 2), 'utf8');

  const ctx = loadMeterMainIsolated();
  const fakeIpc = createFakeIpc();
  const origPostLive = globalThis.postLiveHttpEndpoint;
  let postLiveCalls = 0;

  try {
    assert.equal(ctx.mod.MAIN_CAPABILITIES.configBackupSync, true);
    ctx.mod.registerMeterIpcHandlers(fakeIpc, {
      configSyncOptions: { stateDir }
    });

    const ipcHandler = fakeIpc._invokeHandlers.get('context-meter:config-backup-sync');
    assert.equal(typeof ipcHandler, 'function');

    const { exposed } = evaluatePreloadAndExposeApi(async (channel, ...args) => {
      const fn = fakeIpc._invokeHandlers.get(channel);
      assert.equal(typeof fn, 'function', `expected IPC handler for ${channel}`);
      return await fn(makeSenderEvent(), ...args);
    });

    globalThis.postLiveHttpEndpoint = () => {
      postLiveCalls += 1;
      throw new Error('LIVE_BRIDGE_UNAVAILABLE');
    };

    const win = {
      contextMeterAPI: exposed.contextMeterAPI,
      CustomEvent: class CustomEvent {
        constructor(type, init = {}) {
          this.type = type;
          this.detail = init.detail;
        }
      },
      dispatchEvent() { return true; }
    };

    const transport = AGConfigBackupSyncUI.createConfigBackupSyncTransport({
      window: win,
      globalScope: {},
      sidecarMode: false,
      fetch: null
    });

    const statusRes = await transport.request('/config-sync-status', {});
    assert.equal(statusRes.ok, true);

    const snapsInitRes = await transport.request('/config-backup-snapshots', {});
    assert.equal(snapsInitRes.ok, true);
    assert.equal(Array.isArray(snapsInitRes.snapshots), true);

    const plainExportRes = await transport.request('/config-backup-export', {
      includeCredentials: false,
      passphrase: ''
    });
    assert.equal(plainExportRes.ok, true);
    assert.ok(plainExportRes.bundle);

    const plainPreviewRes = await transport.request('/config-backup-preview', {
      bundle: plainExportRes.bundle,
      passphrase: ''
    });
    assert.equal(plainPreviewRes.ok, true);
    assert.equal(Boolean(plainPreviewRes.requiresPassphrase), false);

    const encExportRes = await transport.request('/config-backup-export', {
      includeCredentials: false,
      passphrase: 'secret-passphrase-557'
    });
    assert.equal(encExportRes.ok, true);
    assert.equal(encExportRes.bundle?.encrypted, true);

    const encLockedPreview = await transport.request('/config-backup-preview', {
      bundle: encExportRes.bundle,
      passphrase: ''
    });
    assert.equal(encLockedPreview.ok, true);
    assert.equal(encLockedPreview.requiresPassphrase, true);

    const encWrongPreview = await transport.request('/config-backup-preview', {
      bundle: encExportRes.bundle,
      passphrase: 'wrong-passphrase'
    });
    assert.equal(encWrongPreview.ok, false);

    const encUnlockedPreview = await transport.request('/config-backup-preview', {
      bundle: encExportRes.bundle,
      passphrase: 'secret-passphrase-557'
    });
    assert.equal(encUnlockedPreview.ok, true);
    assert.equal(encUnlockedPreview.requiresPassphrase, false);
    assert.equal(encUnlockedPreview.meta?.encrypted, true);

    fs.writeFileSync(settingsPath, JSON.stringify({
      panelLanguage: 'en',
      compactMode: true,
      theme: 'light',
      markerValue: 'mutated-before-import'
    }, null, 2), 'utf8');

    const importRes = await transport.request('/config-backup-import', {
      bundle: encExportRes.bundle,
      passphrase: 'secret-passphrase-557',
      includeCredentials: false
    });
    assert.equal(importRes.ok, true);
    assert.ok(importRes.snapshotId);

    const afterImportSettings = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
    assert.equal(afterImportSettings.markerValue, 'initial-v1');

    const saveSyncRes = await transport.request('/config-sync-save', {
      provider: 'folder',
      folderPath: syncFolderDir,
      autoSync: false
    });
    assert.equal(saveSyncRes.ok, true);

    const testSyncRes = await transport.request('/config-sync-run', {
      action: 'test'
    });
    assert.equal(testSyncRes.ok, true);

    const pushRes = await transport.request('/config-sync-run', {
      action: 'push'
    });
    assert.equal(pushRes.ok, true);

    fs.writeFileSync(settingsPath, JSON.stringify({
      panelLanguage: 'en',
      compactMode: true,
      markerValue: 'mutated-before-pull'
    }, null, 2), 'utf8');

    const pullRes = await transport.request('/config-sync-run', {
      action: 'pull',
      force: true
    });
    assert.equal(pullRes.ok, true);
    const afterPullSettings = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
    assert.equal(afterPullSettings.markerValue, 'initial-v1');

    const snapsAfterRes = await transport.request('/config-backup-snapshots', {});
    assert.equal(snapsAfterRes.ok, true);
    assert.ok(snapsAfterRes.snapshots.length >= 1);

    const restoreRes = await transport.request('/config-backup-restore-snapshot', {
      snapshotId: importRes.snapshotId
    });
    assert.equal(restoreRes.ok, true);
    const afterRestoreSettings = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
    assert.equal(afterRestoreSettings.markerValue, 'mutated-before-import');

    const { container } = createMinimalControllerDom(win);
    const downloaded = [];
    const controller = AGConfigBackupSyncUI.initConfigBackupSyncSettings(container, {
      window: win,
      globalScope: {},
      sidecarMode: false,
      fetch: null,
      autoLoad: false,
      t: (k) => k,
      downloadBlob: (fileName, jsonText) => downloaded.push({ fileName, jsonText })
    });
    assert.ok(controller);

    const refreshRes = await controller.refresh();
    assert.equal(refreshRes.syncRes?.ok, true);
    assert.equal(refreshRes.snapRes?.ok, true);
    const uiExportRes = await controller.handleExport('download');
    assert.equal(uiExportRes.ok, true);
    assert.equal(downloaded.length, 1);
    controller.dispose();

    assert.equal(postLiveCalls, 0);
  } finally {
    configSync.cancelPendingAutoSync(stateDir);
    if (origPostLive === undefined) {
      delete globalThis.postLiveHttpEndpoint;
    } else {
      globalThis.postLiveHttpEndpoint = origPostLive;
    }
    ctx.cleanup();
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('Issue557-03 Hybrid mode falls back to Electron IPC when HTTP live-host throws network error or returns 404', async () => {
  const ipcCalls = [];
  const win = {
    __AGContextMeterLive: { origin: 'http://127.0.0.1:46999', token: 'tok-live' },
    contextMeterAPI: {
      configBackupSync: async (route, body) => {
        ipcCalls.push({ route, body });
        return { ok: true, via: 'ipc', route };
      }
    }
  };

  const tNetworkErr = AGConfigBackupSyncUI.createConfigBackupSyncTransport({
    window: win,
    globalScope: {},
    sidecarMode: false,
    fetch: async () => {
      throw new Error('connect ECONNREFUSED 127.0.0.1:46999');
    }
  });
  const resNet = await tNetworkErr.request('/config-sync-status', {});
  assert.equal(resNet.ok, true);
  assert.equal(resNet.via, 'ipc');
  assert.equal(ipcCalls.length, 1);

  const t404 = AGConfigBackupSyncUI.createConfigBackupSyncTransport({
    window: win,
    globalScope: {},
    sidecarMode: false,
    fetch: async () => ({
      ok: false,
      status: 404,
      json: async () => ({ ok: false, error: 'NOT_FOUND' })
    })
  });
  const res404 = await t404.request('/config-backup-snapshots', {});
  assert.equal(res404.ok, true);
  assert.equal(res404.via, 'ipc');
  assert.equal(ipcCalls.length, 2);

  const t200 = AGConfigBackupSyncUI.createConfigBackupSyncTransport({
    window: win,
    globalScope: {},
    sidecarMode: false,
    fetch: async () => ({
      ok: true,
      status: 200,
      json: async () => ({ ok: true, via: 'http' })
    })
  });
  const res200 = await t200.request('/config-sync-status', {});
  assert.equal(res200.ok, true);
  assert.equal(res200.via, 'http');
  assert.equal(ipcCalls.length, 2);
});

test('Issue557-04 IPC security guard rejects non-local or sub-frame senders and supports flat payload compatibility', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-issue557-sec-'));
  const stateDir = path.join(tmpRoot, 'state');
  fs.mkdirSync(stateDir, { recursive: true });

  const ctx = loadMeterMainIsolated();
  const fakeIpc = createFakeIpc();

  try {
    ctx.mod.registerMeterIpcHandlers(fakeIpc);
    const handler = fakeIpc._invokeHandlers.get('context-meter:config-backup-sync');
    assert.equal(typeof handler, 'function');

    const rejectedEvents = [
      makeSenderEvent({ url: 'https://evil.example.com/chat' }),
      makeSenderEvent({ url: 'http://127.0.0.1:41234/chat', isSubFrame: true, frameUrl: 'http://127.0.0.1:41234/sub' }),
      makeSenderEvent({ url: 'file:///etc/passwd' }),
      {}
    ];
    for (const ev of rejectedEvents) {
      await assert.rejects(
        () => handler(ev, { route: '/config-sync-status', body: { stateDir } }),
        /仅允许本机主聊天窗口/
      );
    }

    const flatRes = await handler(makeSenderEvent(), {
      route: '/config-sync-status',
      stateDir
    });
    assert.equal(flatRes.ok, true);

    const unknownRes = await handler(makeSenderEvent(), {
      route: '/config-unknown-route',
      body: { stateDir }
    });
    assert.equal(unknownRes.ok, false);
    assert.equal(unknownRes.code, 'ERR_UNKNOWN_ROUTE');
  } finally {
    configSync.cancelPendingAutoSync(stateDir);
    ctx.cleanup();
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('Issue557-05 Disk-only save-settings write success triggers auto-sync silently without blocking IPC response', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-issue557-autosync-'));
  const stateDir = path.join(tmpRoot, 'state');
  const syncFolderDir = path.join(tmpRoot, 'sync-folder');
  fs.mkdirSync(stateDir, { recursive: true });
  fs.mkdirSync(syncFolderDir, { recursive: true });

  const prevStateEnv = process.env.AG_METER_STATE_DIR;
  process.env.AG_METER_STATE_DIR = stateDir;

  const ctx = loadMeterMainIsolated();
  const fakeIpc = createFakeIpc();
  let autoSyncDone = null;
  const autoSyncPromise = new Promise((resolve) => {
    autoSyncDone = resolve;
  });

  try {
    ctx.mod.registerMeterIpcHandlers(fakeIpc, {
      configSyncOptions: {
        stateDir,
        debounceMs: 10,
        onComplete: (res) => autoSyncDone(res)
      }
    });

    const cfgHandler = fakeIpc._invokeHandlers.get('context-meter:config-backup-sync');
    const saveSettingsHandler = fakeIpc._invokeHandlers.get('context-meter:save-settings');
    assert.equal(typeof cfgHandler, 'function');
    assert.equal(typeof saveSettingsHandler, 'function');

    const saveSyncRes = await cfgHandler(makeSenderEvent(), {
      route: '/config-sync-save',
      body: {
        provider: 'folder',
        folderPath: syncFolderDir,
        enabled: true,
        autoSync: true
      }
    });
    assert.equal(saveSyncRes.ok, true);

    const saveRes = await saveSettingsHandler(makeSenderEvent(), {
      compactMode: true
    });
    assert.equal(saveRes.ok, true);

    const syncResult = await Promise.race([
      autoSyncPromise,
      new Promise((_, reject) => setTimeout(() => reject(new Error('auto_sync_timeout')), 3000))
    ]);
    assert.equal(syncResult?.ok, true);
    assert.equal(fs.existsSync(path.join(syncFolderDir, configSync.SYNC_BACKUP_FILENAME)), true);
  } finally {
    configSync.cancelPendingAutoSync(stateDir);
    if (prevStateEnv === undefined) {
      delete process.env.AG_METER_STATE_DIR;
    } else {
      process.env.AG_METER_STATE_DIR = prevStateEnv;
    }
    ctx.cleanup();
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});
