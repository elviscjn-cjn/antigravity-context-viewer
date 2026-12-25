'use strict';

process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';
process.env.NODE_ENV = 'test';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { pathToFileURL } = require('node:url');

const liveHost = require('../lib/live-host');

const ROOT = path.resolve(__dirname, '..');
const SIDECAR_MAIN_URL = pathToFileURL(path.join(ROOT, 'sidecars', 'panel', 'main.mjs')).href;

function createSharedPageCdpBus(origin) {
  const pageWindow = {
    location: { origin, href: `${origin}/c/test-session` },
    dispatchEvent() {}
  };
  const sandbox = vm.createContext({
    window: pageWindow,
    globalThis: pageWindow,
    CustomEvent: function CustomEvent(type, init) {
      this.type = type;
      this.detail = init?.detail;
    },
    setTimeout,
    clearTimeout
  });
  pageWindow.window = pageWindow;

  const clientRecords = [];

  const createClient = async (wsUrl) => {
    const eventListeners = new Set();
    const closeListeners = new Set();
    let closed = false;
    const record = { wsUrl, eventListeners, closeListeners, get closed() { return closed; } };
    clientRecords.push(record);

    return {
      async call(method, params) {
        if (closed) throw new Error('CDP closed');
        if (method === 'Runtime.addBinding' && params?.name === '__agMeterCdpSend') {
          pageWindow.__agMeterCdpSend = (payloadStr) => {
            // Mirror Chromium CDP: every CDP session that registered the binding
            // receives Runtime.bindingCalled for the shared window binding.
            for (const rec of clientRecords) {
              if (rec.closed) continue;
              for (const fn of Array.from(rec.eventListeners)) {
                void fn({
                  method: 'Runtime.bindingCalled',
                  params: { name: '__agMeterCdpSend', payload: payloadStr }
                });
              }
            }
          };
        }
        return {};
      },
      async evaluate(expr) {
        if (closed) throw new Error('CDP closed');
        return { result: { value: vm.runInContext(expr, sandbox) } };
      },
      async evaluateValue(expr) {
        if (closed) throw new Error('CDP closed');
        return vm.runInContext(expr, sandbox);
      },
      onEvent(fn) {
        eventListeners.add(fn);
        return () => eventListeners.delete(fn);
      },
      onClose(fn) {
        closeListeners.add(fn);
        return () => closeListeners.delete(fn);
      },
      close() {
        if (closed) return;
        closed = true;
        for (const fn of Array.from(closeListeners)) fn();
      }
    };
  };

  return { pageWindow, createClient, clientRecords };
}

test('CDP Bridge: 双后端共挂同一页面时，非目标 bridgeId 静默忽略请求而不得抢答 403 Forbidden', async () => {
  const origin = 'http://127.0.0.1:49688';
  const page = {
    id: 'shared-page-1',
    url: `${origin}/c/session-1`,
    title: 'Antigravity',
    webSocketDebuggerUrl: 'ws://127.0.0.1:63728/devtools/page/shared-page-1'
  };

  const bus = createSharedPageCdpBus(origin);
  let bridgeBForwarded = 0;
  let bridgeAForwarded = 0;

  const bridgeB = liveHost.createCdpBridgeManager({
    secret: 'secret-bridge-B',
    backendSource: 'native-sidecar',
    createCdpClientFn: bus.createClient,
    forwardLocalRequest: async (routePath) => {
      bridgeBForwarded += 1;
      return { ok: true, data: { owner: 'B', routePath } };
    }
  });
  const bridgeA = liveHost.createCdpBridgeManager({
    secret: 'secret-bridge-A',
    backendSource: 'live-host',
    createCdpClientFn: bus.createClient,
    forwardLocalRequest: async (routePath) => {
      bridgeAForwarded += 1;
      await new Promise((r) => setTimeout(r, 15));
      return { ok: true, data: { owner: 'A', routePath } };
    }
  });

  try {
    const resB = await bridgeB.attachPage(page);
    const resA = await bridgeA.attachPage(page);
    assert.equal(resB.ok, true);
    assert.equal(resA.ok, true);
    assert.notEqual(resA.bridgeId, resB.bridgeId);
    assert.equal(bus.pageWindow.__agMeterCdpBridgeId, resA.bridgeId);

    // 1. Valid invoke targeting Bridge A succeeds even though Bridge B sees the event first
    const quotaRes = await bus.pageWindow.__AGContextMeterHostTransport.invoke('/quota', {});
    assert.deepEqual(JSON.parse(JSON.stringify(quotaRes)), { owner: 'A', routePath: '/quota' });
    assert.equal(bridgeAForwarded, 1);
    assert.equal(bridgeBForwarded, 0);

    // 2. Legacy payload without explicit bridgeId (only ag_cdp_* reqId prefix) targeting Bridge A
    //    must also be ignored by Bridge B and handled cleanly by Bridge A
    const legacyResp = await new Promise((resolve, reject) => {
      const legacyReqId = `${resA.bridgeId}:999`;
      const timer = setTimeout(() => reject(new Error('legacy_timeout')), 2000);
      bus.pageWindow.__agMeterCdpPending.set(legacyReqId, {
        resolve: (val) => { clearTimeout(timer); resolve(val); },
        reject: (err) => { clearTimeout(timer); reject(err); },
        timer
      });
      bus.pageWindow.__agMeterCdpSend(JSON.stringify({
        reqId: legacyReqId,
        token: 'secret-bridge-A',
        routePath: '/autoguard-status',
        origin,
        body: {}
      }));
    });
    assert.deepEqual(JSON.parse(JSON.stringify(legacyResp)), { owner: 'A', routePath: '/autoguard-status' });
    assert.equal(bridgeAForwarded, 2);
    assert.equal(bridgeBForwarded, 0);

    // 3. Security invariant: wrong token targeting Bridge A STILL gets 403 Forbidden
    await assert.rejects(
      () => new Promise((resolve, reject) => {
        const forgedReqId = `${resA.bridgeId}:1000`;
        const timer = setTimeout(() => reject(new Error('forged_timeout')), 2000);
        bus.pageWindow.__agMeterCdpPending.set(forgedReqId, {
          resolve: (val) => { clearTimeout(timer); resolve(val); },
          reject: (err) => { clearTimeout(timer); reject(err); },
          timer
        });
        bus.pageWindow.__agMeterCdpSend(JSON.stringify({
          reqId: forgedReqId,
          bridgeId: resA.bridgeId,
          token: 'wrong-secret',
          routePath: '/quota',
          origin,
          body: {}
        }));
      }),
      (err) => err && err.httpStatus === 403 && /Forbidden/i.test(err.message)
    );

    // 4. Security invariant: unprefixed reqId with wrong token STILL gets 403 Forbidden
    await assert.rejects(
      () => new Promise((resolve, reject) => {
        const rawReqId = 'unprefixed-req-1';
        const timer = setTimeout(() => reject(new Error('raw_timeout')), 2000);
        bus.pageWindow.__agMeterCdpPending.set(rawReqId, {
          resolve: (val) => { clearTimeout(timer); resolve(val); },
          reject: (err) => { clearTimeout(timer); reject(err); },
          timer
        });
        bus.pageWindow.__agMeterCdpSend(JSON.stringify({
          reqId: rawReqId,
          token: 'wrong-secret',
          routePath: '/quota',
          origin,
          body: {}
        }));
      }),
      (err) => err && err.httpStatus === 403 && /Forbidden/i.test(err.message)
    );

    // 5. detachPage cleanly closes only the target bridge and removes origin mapping
    assert.equal(bridgeB.getActiveCount(), 1);
    assert.equal(bridgeB.detachPage(page.id), true);
    assert.equal(bridgeB.getActiveCount(), 0);
    assert.equal(bridgeB.hasBridgeForOrigin(origin), false);
    assert.equal(bridgeB.detachPage(page.id), false);
    assert.equal(bus.clientRecords[0].closed, true);
    assert.equal(bus.clientRecords[1].closed, false);
  } finally {
    bridgeA.closeAll();
    bridgeB.closeAll();
  }
});

test('CDP Bridge helpers: extractCdpTargetBridgeId 与 filterSelfOwnedCdpBridgePages 按页精确过滤', () => {
  assert.equal(liveHost.extractCdpTargetBridgeId({ bridgeId: 'ag_cdp_100_1' }, 'x:1'), 'ag_cdp_100_1');
  assert.equal(liveHost.extractCdpTargetBridgeId({}, 'ag_cdp_516_1:42'), 'ag_cdp_516_1');
  assert.equal(liveHost.extractCdpTargetBridgeId({}, 'custom-req-1'), '');
  assert.equal(liveHost.extractCdpTargetBridgeId({}, 'foo:1'), '');

  const p1 = { id: 'p1', url: 'http://127.0.0.1:49001/' };
  const p2 = { id: 'p2', url: 'http://127.0.0.1:49002/' };
  const p3 = { id: 'p3', url: 'http://127.0.0.1:49003/' };
  const verified = new Map([
    ['p1', { ownedByAnother: true }],
    ['p2', { ownedByAnother: false }]
  ]);
  const filtered = liveHost.filterSelfOwnedCdpBridgePages([p1, p2, p3], verified);
  assert.deepEqual(filtered.map((p) => p.id), ['p2', 'p3']);
});

test('sidecar runDualModePollCycle: 检测到 ownedByAnother 时主动 detachPage 并在后续轮询跳过该页，接管后当轮立即恢复挂载', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-sidecar-owned-peer-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const panelMod = await import(SIDECAR_MAIN_URL);
  const page = {
    id: 'win-1',
    type: 'page',
    url: 'http://127.0.0.1:49688/c/abc',
    title: 'Antigravity',
    webSocketDebuggerUrl: 'ws://127.0.0.1:63728/devtools/page/win-1'
  };

  const syncPagesCalls = [];
  const detachedPageIds = [];
  let peerOwnsPage = true;

  const rt = await panelMod.bootNativeSidecarRuntime({
    testMode: true,
    forceStandalone: true,
    standalonePort: 0,
    skipAutoLauncherSync: true,
    stateDir: tmpDir,
    lsAddress: '127.0.0.1:49688',
    embeddedHost: {
      port: 57593,
      setWindowCount() {},
      registerOrigin() {},
      getLiveInfo: () => ({ port: 57593, pid: process.pid, token: 'sidecar-tok', version: '1.1.62' }),
      invokeLocal: async () => ({ ok: true }),
      stop: async () => {},
      cdpBridgeMgr: {
        syncPages: async (list) => {
          syncPagesCalls.push(list.map((p) => p.id));
        },
        detachPage: (id) => {
          detachedPageIds.push(id);
          return true;
        },
        closeAll() {}
      }
    },
    _inspectLiveCdpState: async () => ({
      cdpPortAlive: true,
      port: 63728,
      pages: [page],
      allTargets: [page],
      origins: ['http://127.0.0.1:49688']
    }),
    _reinjectMissingCdpPages: async (_snap, _liveInfo, opts) => {
      if (opts && opts.verifiedPageMap) {
        opts.verifiedPageMap.set(page.id, {
          url: page.url,
          verifiedAt: Date.now(),
          ownedByAnother: peerOwnsPage,
          ownerPort: peerOwnsPage ? 57572 : 57593
        });
      }
      return {
        checked: 1,
        reinjected: !peerOwnsPage,
        ownedByAnother: peerOwnsPage
      };
    },
    _injectRuntimeI18n: async () => ({ ok: true })
  });

  try {
    // Poll 1: page not yet classified -> syncPages runs, then reinject detects ownedByAnother and detaches
    await rt.runDualModePollCycle();
    assert.deepEqual(syncPagesCalls[0], ['win-1']);
    assert.deepEqual(detachedPageIds, ['win-1']);

    // Poll 2: page is known ownedByAnother -> syncPages skips it instead of rebinding/ping-ponging
    await rt.runDualModePollCycle();
    assert.deepEqual(syncPagesCalls[1], []);

    // Peer exits -> Poll 3 takes over and immediately re-syncs the newly owned page in the same cycle
    peerOwnsPage = false;
    await rt.runDualModePollCycle();
    assert.deepEqual(syncPagesCalls[2], []);
    assert.deepEqual(syncPagesCalls[3], ['win-1']);
  } finally {
    await rt.shutdown({ disposeWindows: false });
  }
});
