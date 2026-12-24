'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { PassThrough } = require('node:stream');
const { pathToFileURL } = require('node:url');

const ROOT = path.resolve(__dirname, '..');
const SIDECAR_MAIN_URL = pathToFileURL(path.join(ROOT, 'sidecars', 'panel', 'main.mjs')).href;
const SIDECAR_MCP_URL = pathToFileURL(path.join(ROOT, 'sidecars', 'panel', 'mcp-entry.mjs')).href;
const SINGLE_FLIGHT_CACHE_URL = pathToFileURL(path.join(ROOT, 'sidecars', 'panel', 'single-flight-cache.mjs')).href;

function makeTmpDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function createDeferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function isPortListening(port) {
  return new Promise((resolveProbe) => {
    const socket = net.createConnection({ host: '127.0.0.1', port });
    let settled = false;
    const finish = (alive) => {
      if (settled) return;
      settled = true;
      try { socket.destroy(); } catch { }
      resolveProbe(alive);
    };
    socket.setTimeout(300);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
  });
}

test('R7-05 1: writeSidecarLease 使用同目录随机临时文件原子替换并在失败时清理临时文件', async (t) => {
  const mod = await import(SIDECAR_MAIN_URL);
  assert.equal(typeof mod.writeSidecarLease, 'function');

  const tmpDir = makeTmpDir('ag-r705-lease-');
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const recordedWrites = [];
  const recordedRenames = [];
  const recordedUnlinks = [];
  const trackingFs = {
    mkdirSync: (...args) => fs.mkdirSync(...args),
    writeFileSync: (filePath, content, enc) => {
      recordedWrites.push(filePath);
      return fs.writeFileSync(filePath, content, enc);
    },
    renameSync: (src, dst) => {
      recordedRenames.push({ src, dst });
      return fs.renameSync(src, dst);
    },
    unlinkSync: (filePath) => {
      recordedUnlinks.push(filePath);
      return fs.unlinkSync(filePath);
    }
  };

  const ok1 = mod.writeSidecarLease({ instanceId: 'inst-1', webPort: 45101 }, tmpDir, trackingFs);
  const ok2 = mod.writeSidecarLease({ instanceId: 'inst-2', webPort: 45102 }, tmpDir, trackingFs);
  assert.equal(ok1, true);
  assert.equal(ok2, true);
  assert.equal(recordedWrites.length, 2);
  assert.equal(recordedRenames.length, 2);
  assert.notEqual(recordedWrites[0], recordedWrites[1]);

  const leasePath = path.join(tmpDir, '.sidecar-lease.json');
  for (let i = 0; i < 2; i += 1) {
    assert.equal(path.dirname(recordedWrites[i]), tmpDir);
    assert.notEqual(recordedWrites[i], leasePath);
    assert.ok(path.basename(recordedWrites[i]).endsWith('.tmp'));
    assert.equal(recordedRenames[i].src, recordedWrites[i]);
    assert.equal(recordedRenames[i].dst, leasePath);
  }
  assert.deepEqual(
    fs.readdirSync(tmpDir).filter((name) => name.endsWith('.tmp')),
    []
  );
  const parsedAfterOk = JSON.parse(fs.readFileSync(leasePath, 'utf8'));
  assert.equal(parsedAfterOk.instanceId, 'inst-2');
  assert.equal(parsedAfterOk.webPort, 45102);

  const failingRenameFs = {
    mkdirSync: (...args) => fs.mkdirSync(...args),
    writeFileSync: (filePath, content, enc) => fs.writeFileSync(filePath, content, enc),
    renameSync: () => {
      const err = new Error('simulated rename failure');
      err.code = 'EACCES';
      throw err;
    },
    unlinkSync: (filePath) => {
      recordedUnlinks.push(filePath);
      return fs.unlinkSync(filePath);
    }
  };

  const okFail = mod.writeSidecarLease({ instanceId: 'inst-fail', webPort: 45999 }, tmpDir, failingRenameFs);
  assert.equal(okFail, false);
  assert.equal(recordedUnlinks.length, 1);
  assert.deepEqual(
    fs.readdirSync(tmpDir).filter((name) => name.endsWith('.tmp')),
    []
  );
  const preserved = JSON.parse(fs.readFileSync(leasePath, 'utf8'));
  assert.equal(preserved.instanceId, 'inst-2');
});

test('R7-05 2: 启动半途收到退出信号等待半成品资源收敛并执行完整 shutdown 清理租约、端口与代理后再退出', async (t) => {
  const prevTestMode = process.env.AG_METER_TEST_MODE;
  process.env.AG_METER_TEST_MODE = '1';
  const mod = await import(SIDECAR_MAIN_URL);
  assert.equal(typeof mod.startDirectSidecarProcess, 'function');

  const tmpDir = makeTmpDir('ag-r705-boot-cancel-');
  t.after(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    if (prevTestMode === undefined) delete process.env.AG_METER_TEST_MODE;
    else process.env.AG_METER_TEST_MODE = prevTestMode;
  });

  {
    const timeline = [];
    const leaseGate = createDeferred();
    const exitDeferred = createDeferred();
    const fakeProc = new EventEmitter();
    const fakeStdin = new PassThrough();
    const leasePath = path.join(tmpDir, '.sidecar-lease.json');

    let embeddedServer = net.createServer((s) => s.end());
    await new Promise((r) => embeddedServer.listen(0, '127.0.0.1', r));
    const embeddedPort = embeddedServer.address().port;

    let capturedWebPort = null;
    let proxyStopArgs = null;
    let proxyRestoreCancelled = 0;
    let cdpCloseAllCalls = 0;
    let tryHotDisposeCalls = 0;

    const fakeProxy = {
      getStatus: () => ({ enabled: true, running: true }),
      startBootRestore: () => ({
        promise: new Promise(() => {}),
        cancel: () => {
          proxyRestoreCancelled += 1;
          timeline.push('bootRestore:cancel');
        }
      }),
      cancelBootRestore: () => {
        proxyRestoreCancelled += 1;
      },
      stop: async (opts) => {
        proxyStopArgs = opts;
        await new Promise((r) => setTimeout(r, 25));
        timeline.push('proxy:stop');
        return { ok: true };
      }
    };

    const fakeEmbeddedHost = {
      port: embeddedPort,
      setWindowCount() {},
      registerOrigin() {},
      getLiveInfo: () => ({ port: embeddedPort }),
      cdpBridgeMgr: {
        syncPages: async () => {},
        closeAll: () => {
          cdpCloseAllCalls += 1;
          timeline.push('cdpBridge:closeAll');
        }
      },
      invokeLocal: async () => ({ ok: true }),
      stop: async () => {
        await new Promise((r) => embeddedServer.close(() => r()));
        timeline.push('embeddedHost:stop');
      }
    };

    const procCtrl = mod.startDirectSidecarProcess({
      proc: fakeProc,
      stdin: fakeStdin,
      watchStdin: true,
      forceExitMs: 2500,
      exit: (code) => {
        timeline.push(`exit:${code}`);
        exitDeferred.resolve(code);
      },
      bootOptions: {
        testMode: true,
        forceStandalone: true,
        standalonePort: 0,
        skipAutoLauncherSync: true,
        stateDir: tmpDir,
        enableLeaseForTest: true,
        embeddedHost: fakeEmbeddedHost,
        cloudCodeProxy: fakeProxy,
        _tryHotDispose: async () => {
          tryHotDisposeCalls += 1;
          timeline.push('tryHotDispose');
        },
        _afterLeaseWritten: async ({ webPort }) => {
          capturedWebPort = webPort;
          timeline.push('lease:written');
          assert.equal(fs.existsSync(leasePath), true);
          assert.equal(await isPortListening(webPort), true);
          fakeProc.emit('SIGTERM');
          await new Promise((r) => setTimeout(r, 40));
          assert.equal(
            timeline.some((evt) => evt.startsWith('exit:')),
            false
          );
          await leaseGate.promise;
        }
      }
    });

    await new Promise((resolveWait) => {
      const check = () => {
        if (timeline.includes('lease:written')) resolveWait();
        else setTimeout(check, 10);
      };
      check();
    });

    leaseGate.resolve();
    const exitCode = await Promise.race([
      exitDeferred.promise,
      new Promise((_, rej) => setTimeout(() => rej(new Error('boot cancel exit timeout')), 2500))
    ]);
    await procCtrl.bootPromise;

    assert.equal(exitCode, 0);
    assert.equal(fs.existsSync(leasePath), false);
    assert.equal(await isPortListening(embeddedPort), false);
    assert.equal(await isPortListening(capturedWebPort), false);
    assert.equal(proxyStopArgs?.restoreUpstream, true);
    assert.ok(proxyRestoreCancelled >= 1);
    assert.ok(cdpCloseAllCalls >= 1);
    assert.equal(tryHotDisposeCalls, 1);

    const exitIdx = timeline.indexOf('exit:0');
    assert.ok(exitIdx > timeline.indexOf('proxy:stop'));
    assert.ok(exitIdx > timeline.indexOf('embeddedHost:stop'));
    assert.ok(exitIdx > timeline.indexOf('tryHotDispose'));
    assert.equal(timeline.filter((x) => x.startsWith('exit:')).length, 1);
  }

  {
    const embedStartGate = createDeferred();
    const exitDeferred = createDeferred();
    const fakeProc = new EventEmitter();
    const fakeStdin = new PassThrough();
    const leasePath = path.join(tmpDir, '.sidecar-lease.json');

    let embeddedStopped = 0;
    let proxyStopped = 0;
    let afterLeaseCalled = 0;
    let exitCodeSeen = null;

    const procCtrl = mod.startDirectSidecarProcess({
      proc: fakeProc,
      stdin: fakeStdin,
      watchStdin: true,
      forceExitMs: 2500,
      exit: (code) => {
        exitCodeSeen = code;
        exitDeferred.resolve(code);
      },
      bootOptions: {
        testMode: true,
        forceStandalone: true,
        standalonePort: 0,
        skipAutoLauncherSync: true,
        stateDir: tmpDir,
        enableLeaseForTest: true,
        cloudCodeProxy: {
          getStatus: () => ({ enabled: false, running: false }),
          cancelBootRestore: () => {},
          stop: async () => {
            proxyStopped += 1;
            return { ok: true };
          }
        },
        _startEmbeddedLiveHost: async () => {
          await embedStartGate.promise;
          return {
            port: 54321,
            setWindowCount() {},
            registerOrigin() {},
            getLiveInfo: () => ({ port: 54321 }),
            cdpBridgeMgr: { syncPages: async () => {}, closeAll: () => {} },
            invokeLocal: async () => ({ ok: true }),
            stop: async () => {
              embeddedStopped += 1;
            }
          };
        },
        _afterLeaseWritten: () => {
          afterLeaseCalled += 1;
        }
      }
    });

    await new Promise((r) => setTimeout(r, 20));
    fakeStdin.end();
    await new Promise((r) => setTimeout(r, 40));
    assert.equal(exitCodeSeen, null);

    embedStartGate.resolve();
    const code = await Promise.race([
      exitDeferred.promise,
      new Promise((_, rej) => setTimeout(() => rej(new Error('mid-boot stdin close timeout')), 2500))
    ]);
    const rt = await procCtrl.bootPromise;

    assert.equal(code, 0);
    assert.equal(rt?.aborted, true);
    assert.equal(embeddedStopped, 1);
    assert.equal(proxyStopped, 1);
    assert.equal(afterLeaseCalled, 0);
    assert.equal(fs.existsSync(leasePath), false);
  }

  {
    const exitDeferred = createDeferred();
    const fakeProc = new EventEmitter();
    const fakeStdin = new PassThrough();
    let fallbackCleaned = 0;

    mod.startDirectSidecarProcess({
      proc: fakeProc,
      stdin: fakeStdin,
      watchStdin: true,
      forceExitMs: 220,
      exit: (code) => exitDeferred.resolve(code),
      bootFn: async (opts) => {
        opts.onShutdownReady?.(async () => {
          fallbackCleaned += 1;
        });
        await new Promise(() => {});
      }
    });

    await new Promise((r) => setTimeout(r, 15));
    fakeProc.emit('SIGTERM');
    const code = await Promise.race([
      exitDeferred.promise,
      new Promise((_, rej) => setTimeout(() => rej(new Error('hung boot force exit timeout')), 1500))
    ]);
    assert.equal(code, 0);
    assert.equal(fallbackCleaned, 1);
  }
});

test('R7-05 3: setNativeMountMode(sidecar-only) 递增 mountModeEpoch、关闭 cdpBridgeMgr 并彻底阻断在途慢轮询二次重注入（含 ABA 切换）', async (t) => {
  const prevTestMode = process.env.AG_METER_TEST_MODE;
  process.env.AG_METER_TEST_MODE = '1';
  const mod = await import(SIDECAR_MAIN_URL);
  const tmpDir = makeTmpDir('ag-r705-epoch-');

  let rt = null;
  t.after(async () => {
    try { if (rt) await rt.shutdown({ disposeWindows: false }); } catch { }
    fs.rmSync(tmpDir, { recursive: true, force: true });
    if (prevTestMode === undefined) delete process.env.AG_METER_TEST_MODE;
    else process.env.AG_METER_TEST_MODE = prevTestMode;
  });

  const samplePage = {
    id: 'page-win-1',
    type: 'page',
    url: 'https://127.0.0.1:59061/c/11111111-2222-3333-4444-555555555555',
    webSocketDebuggerUrl: 'ws://127.0.0.1:59059/devtools/page/page-win-1'
  };
  const sampleSnap = {
    cdpPortAlive: true,
    port: 59059,
    pages: [samplePage],
    allTargets: [samplePage],
    origins: ['https://127.0.0.1:59061']
  };

  let inspectGate = null;
  let syncPagesGate = null;
  let reinjectGate = null;
  let i18nInjectGate = null;
  let syncPagesCalls = 0;
  let closeAllCalls = 0;
  let reinjectCalls = 0;
  let i18nInjectCalls = 0;
  let tryHotDisposeCalls = 0;

  const mockEmbeddedHost = {
    port: 49888,
    setWindowCount() {},
    registerOrigin() {},
    getLiveInfo: () => ({ port: 49888, pid: process.pid, token: 'tok', version: '1.1.31' }),
    cdpBridgeMgr: {
      syncPages: async () => {
        syncPagesCalls += 1;
        if (syncPagesGate) {
          const gate = syncPagesGate;
          syncPagesGate = null;
          await gate.promise;
        }
      },
      closeAll: () => {
        closeAllCalls += 1;
      }
    },
    invokeLocal: async () => ({ ok: true }),
    stop: async () => {}
  };

  rt = await mod.bootNativeSidecarRuntime({
    testMode: true,
    forceStandalone: true,
    standalonePort: 0,
    skipAutoLauncherSync: true,
    stateDir: tmpDir,
    lsAddress: '127.0.0.1:59061',
    embeddedHost: mockEmbeddedHost,
    _tryHotDispose: async () => {
      tryHotDisposeCalls += 1;
    },
    _inspectLiveCdpState: async () => {
      if (inspectGate) {
        const gate = inspectGate;
        inspectGate = null;
        await gate.promise;
      }
      return sampleSnap;
    },
    _reinjectMissingCdpPages: async (_snap, _liveInfo, opts) => {
      reinjectCalls += 1;
      if (reinjectGate) {
        const gate = reinjectGate;
        reinjectGate = null;
        await gate.promise;
      }
      opts?.verifiedPageMap?.set(samplePage.id, { verifiedAt: Date.now(), runtimeI18nActive: false });
      return {
        reinjected: true,
        report: { injectedCount: 1, failedCount: 0 }
      };
    },
    _injectRuntimeI18n: async () => {
      i18nInjectCalls += 1;
      if (i18nInjectGate) {
        const gate = i18nInjectGate;
        i18nInjectGate = null;
        await gate.promise;
      }
      return { ok: true, targets: [{ id: samplePage.id, url: samplePage.url, ok: true }] };
    }
  });

  const epoch0 = rt.getNativeBridgeState().mountModeEpoch;
  assert.equal(rt.getNativeBridgeState().mountMode, 'dual');

  const gInspect1 = createDeferred();
  inspectGate = gInspect1;
  const slowPoll1 = rt.runDualModePollCycle();
  await new Promise((r) => setImmediate(r));

  const switchRes1 = await rt.setNativeMountMode('sidecar-only');
  const epoch1 = rt.getNativeBridgeState().mountModeEpoch;
  assert.equal(switchRes1.mountMode, 'sidecar-only');
  assert.ok(epoch1 > epoch0);
  assert.ok(closeAllCalls >= 1);
  assert.equal(tryHotDisposeCalls, 1);

  gInspect1.resolve();
  await slowPoll1;

  assert.equal(syncPagesCalls, 0);
  assert.equal(reinjectCalls, 0);
  assert.equal(i18nInjectCalls, 0);
  assert.equal(rt.getNativeBridgeState().mountMode, 'sidecar-only');
  assert.equal(rt.getNativeBridgeState().cdpConnected, false);
  assert.equal(rt.getNativeBridgeState().injectedWindowCount, 0);

  await rt.setNativeMountMode('dual');
  const epoch2 = rt.getNativeBridgeState().mountModeEpoch;
  assert.ok(epoch2 > epoch1);

  const gSync2 = createDeferred();
  syncPagesGate = gSync2;
  const slowPoll2 = rt.runDualModePollCycle();
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(syncPagesCalls, 1);

  const closeBefore2 = closeAllCalls;
  await rt.setNativeMountMode('sidecar-only');
  const epoch3 = rt.getNativeBridgeState().mountModeEpoch;
  assert.ok(epoch3 > epoch2);
  assert.ok(closeAllCalls > closeBefore2);

  gSync2.resolve();
  await slowPoll2;

  assert.equal(reinjectCalls, 0);
  assert.equal(i18nInjectCalls, 0);
  assert.equal(rt.getNativeBridgeState().cdpConnected, false);
  assert.equal(rt.getNativeBridgeState().injectedWindowCount, 0);

  await rt.setNativeMountMode('dual');
  const epoch4 = rt.getNativeBridgeState().mountModeEpoch;
  assert.ok(epoch4 > epoch3);

  const gReinject3 = createDeferred();
  reinjectGate = gReinject3;
  const slowPoll3 = rt.runDualModePollCycle();
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(reinjectCalls, 1);

  await rt.setNativeMountMode('sidecar-only');
  gReinject3.resolve();
  await slowPoll3;

  assert.equal(i18nInjectCalls, 0);
  assert.equal(rt.getNativeBridgeState().mountMode, 'sidecar-only');
  assert.equal(rt.getNativeBridgeState().cdpConnected, false);
  assert.equal(rt.getNativeBridgeState().injectedWindowCount, 0);

  await rt.setNativeMountMode('dual');
  const epochBeforeAba = rt.getNativeBridgeState().mountModeEpoch;
  const gAba = createDeferred();
  inspectGate = gAba;
  const abaPoll = rt.runDualModePollCycle();
  await new Promise((r) => setImmediate(r));

  await rt.setNativeMountMode('sidecar-only');
  await rt.setNativeMountMode('dual');
  const epochAfterAba = rt.getNativeBridgeState().mountModeEpoch;
  assert.ok(epochAfterAba >= epochBeforeAba + 2);

  const syncBeforeAbaRelease = syncPagesCalls;
  const reinjectBeforeAbaRelease = reinjectCalls;
  gAba.resolve();
  await abaPoll;

  assert.equal(syncPagesCalls, syncBeforeAbaRelease);
  assert.equal(reinjectCalls, reinjectBeforeAbaRelease);

  await rt.runDualModePollCycle();
  assert.equal(syncPagesCalls, syncBeforeAbaRelease + 1);
  assert.equal(reinjectCalls, reinjectBeforeAbaRelease + 1);
  assert.equal(rt.getNativeBridgeState().cdpConnected, true);
  assert.equal(rt.getNativeBridgeState().injectedWindowCount, 1);
});

test('R7-05 4: createSingleFlightReadCache 默认 256 上限 LRU 淘汰与 /api/community-lounge-feed 等直达只读路由单飞流控', async (t) => {
  const prevTestMode = process.env.AG_METER_TEST_MODE;
  process.env.AG_METER_TEST_MODE = '1';
  const mod = await import(SIDECAR_MAIN_URL);

  let fakeNow = 10000;
  const defaultCache = mod.createSingleFlightReadCache({ defaultWindowMs: 60000, now: () => fakeNow });
  assert.equal(defaultCache.getStats().maxEntries, 256);

  let defaultExecs = 0;
  for (let i = 0; i < 320; i += 1) {
    const val = await defaultCache.run(`key-${i}`, () => {
      defaultExecs += 1;
      return `val-${i}`;
    });
    assert.equal(val, `val-${i}`);
  }
  const defaultStats = defaultCache.getStats();
  assert.equal(defaultStats.cacheSize, 256);
  assert.equal(defaultStats.evictions, 64);
  assert.equal(defaultExecs, 320);

  const recentHit = await defaultCache.run('key-319', () => {
    defaultExecs += 1;
    return 'should-not-run';
  });
  assert.equal(recentHit, 'val-319');
  assert.equal(defaultExecs, 320);

  const evictedReload = await defaultCache.run('key-0', () => {
    defaultExecs += 1;
    return 'reloaded-0';
  });
  assert.equal(evictedReload, 'reloaded-0');
  assert.equal(defaultExecs, 321);

  const lruCache = mod.createSingleFlightReadCache({ defaultWindowMs: 60000, maxEntries: 3, now: () => fakeNow });
  let lruExecs = 0;
  const load = (k) => lruCache.run(k, () => {
    lruExecs += 1;
    return `${k}#${lruExecs}`;
  });
  await load('a');
  await load('b');
  await load('c');
  assert.equal(lruExecs, 3);

  const aAgain = await load('a');
  assert.equal(aAgain, 'a#1');
  assert.equal(lruExecs, 3);

  await load('d');
  assert.equal(lruExecs, 4);
  assert.equal(lruCache.getStats().cacheSize, 3);
  assert.equal(lruCache.getStats().evictions, 1);

  assert.equal(await load('a'), 'a#1');
  assert.equal(await load('c'), 'c#3');
  assert.equal(await load('d'), 'd#4');
  assert.equal(lruExecs, 4);

  const bReloaded = await load('b');
  assert.equal(bReloaded, 'b#5');
  assert.equal(lruExecs, 5);

  const invokeCounts = new Map();
  let version = 1;
  let shouldFailFeedOnce = false;
  const mockEmbeddedHost = {
    port: 49777,
    setWindowCount() {},
    registerOrigin() {},
    getLiveInfo: () => ({ port: 49777 }),
    cdpBridgeMgr: { syncPages: async () => {}, closeAll: () => {} },
    stop: async () => {},
    invokeLocal: async (route, body = {}) => {
      invokeCounts.set(route, (invokeCounts.get(route) || 0) + 1);
      await new Promise((r) => setTimeout(r, 20));
      if (route === '/community-lounge-feed' && shouldFailFeedOnce) {
        shouldFailFeedOnce = false;
        return { ok: false, error: 'transient_upstream_error' };
      }
      if (
        route === '/community-lounge-comment' ||
        route === '/community-submit-issue' ||
        route === '/community-auth-poll' ||
        route === '/config-backup-import' ||
        route === '/config-sync-save'
      ) {
        version += 1;
        return { ok: true, route, version, body };
      }
      return { ok: true, route, version, body };
    }
  };

  let rt = null;
  t.after(async () => {
    try { if (rt) await rt.shutdown({ disposeWindows: false }); } catch { }
    if (prevTestMode === undefined) delete process.env.AG_METER_TEST_MODE;
    else process.env.AG_METER_TEST_MODE = prevTestMode;
  });

  rt = await mod.bootNativeSidecarRuntime({
    testMode: true,
    forceStandalone: true,
    standalonePort: 0,
    skipAutoLauncherSync: true,
    readSingleFlightWindowMs: 500,
    embeddedHost: mockEmbeddedHost
  });

  const feedBatch = await Promise.all([
    rt.dispatchPanelApi('/api/community-lounge-feed', { mode: 'index', state: 'open' }),
    rt.dispatchPanelApi('/api/community-lounge-feed', { state: 'open', mode: 'index' }),
    rt.dispatchPanelApi('/community-lounge-feed', { mode: 'index', state: 'open' }),
    rt.dispatchPanelApi('/api/invoke', { route: '/community-lounge-feed', body: { mode: 'index', state: 'open' } })
  ]);
  assert.equal(feedBatch.every((r) => r.ok === true && r.version === 1), true);
  assert.equal(invokeCounts.get('/community-lounge-feed'), 1);

  const forcedReload = await rt.dispatchPanelApi('/api/community-lounge-feed', {
    mode: 'index',
    state: 'open',
    fullReload: true
  });
  assert.equal(forcedReload.ok, true);
  assert.equal(invokeCounts.get('/community-lounge-feed'), 2);

  await rt.dispatchPanelApi('/api/community-lounge-comment', { number: 42, body: 'hi' });
  const feedAfterComment = await rt.dispatchPanelApi('/api/community-lounge-feed', { mode: 'index', state: 'open' });
  assert.equal(feedAfterComment.version, 2);
  assert.equal(invokeCounts.get('/community-lounge-feed'), 3);

  const submitStatusBatch = await Promise.all([
    rt.dispatchPanelApi('/api/community-submit-status', {}),
    rt.dispatchPanelApi('/community-submit-status', {}),
    rt.dispatchPanelApi('/api/invoke', { route: '/community-submit-status', body: {} })
  ]);
  assert.equal(submitStatusBatch.every((r) => r.ok === true && r.version === 2), true);
  assert.equal(invokeCounts.get('/community-submit-status'), 1);

  await rt.dispatchPanelApi('/api/community-auth-poll', {});
  const submitStatusAfterAuth = await rt.dispatchPanelApi('/api/community-submit-status', {});
  assert.equal(submitStatusAfterAuth.version, 3);
  assert.equal(invokeCounts.get('/community-submit-status'), 2);

  const snapshotsBatch = await Promise.all([
    rt.dispatchPanelApi('/api/config-backup-snapshots', {}),
    rt.dispatchPanelApi('/config-backup-snapshots', {}),
    rt.dispatchPanelApi('/api/invoke', { route: '/config-backup-snapshots', body: {} })
  ]);
  assert.equal(snapshotsBatch.every((r) => r.ok === true && r.version === 3), true);
  assert.equal(invokeCounts.get('/config-backup-snapshots'), 1);

  const syncStatusBatch = await Promise.all([
    rt.dispatchPanelApi('/api/config-sync-status', {}),
    rt.dispatchPanelApi('/config-sync-status', {}),
    rt.dispatchPanelApi('/api/invoke', { route: '/config-sync-status', body: {} })
  ]);
  assert.equal(syncStatusBatch.every((r) => r.ok === true && r.version === 3), true);
  assert.equal(invokeCounts.get('/config-sync-status'), 1);

  await rt.dispatchPanelApi('/api/config-sync-save', { provider: 'gist' });
  const syncAfterSave = await rt.dispatchPanelApi('/api/config-sync-status', {});
  assert.equal(syncAfterSave.version, 4);
  assert.equal(invokeCounts.get('/config-sync-status'), 2);

  shouldFailFeedOnce = true;
  const failedFeed = await rt.dispatchPanelApi('/api/community-lounge-feed', { mode: 'thread', number: 99 });
  assert.equal(failedFeed.ok, false);
  const recoveredFeed = await rt.dispatchPanelApi('/api/community-lounge-feed', { mode: 'thread', number: 99 });
  assert.equal(recoveredFeed.ok, true);
  assert.equal(recoveredFeed.version, 4);
});

test('R7-05 5: createMcpReadSingleFlightCache 共享单飞缓存默认 256 上限、自定义 maxEntries 与 LRU 淘汰统计', async () => {
  const mcpMod = await import(SIDECAR_MCP_URL);
  const sharedMod = await import(SINGLE_FLIGHT_CACHE_URL);

  assert.equal(sharedMod.READ_CACHE_DEFAULT_MAX_ENTRIES, 256);
  assert.equal(
    sharedMod.stableSerializeKey({ b: 2, a: [1, { d: 4, c: 3 }] }),
    sharedMod.stableSerializeKey({ a: [1, { c: 3, d: 4 }], b: 2 })
  );

  let fakeNow = 20000;
  const defaultCache = mcpMod.createMcpReadSingleFlightCache({ windowMs: 60000, now: () => fakeNow });
  assert.equal(defaultCache.getStats().maxEntries, 256);
  assert.equal(defaultCache.getStats().evictions, 0);

  let defaultExecs = 0;
  for (let i = 0; i < 320; i += 1) {
    const val = await defaultCache.run(`mcp-key-${i}`, () => {
      defaultExecs += 1;
      return `mcp-val-${i}`;
    });
    assert.equal(val, `mcp-val-${i}`);
  }
  const defaultStats = defaultCache.getStats();
  assert.equal(defaultStats.cacheSize, 256);
  assert.equal(defaultStats.evictions, 64);
  assert.equal(defaultStats.maxEntries, 256);
  assert.equal(defaultExecs, 320);

  const recentHit = await defaultCache.run('mcp-key-319', () => {
    defaultExecs += 1;
    return 'should-not-run';
  });
  assert.equal(recentHit, 'mcp-val-319');
  assert.equal(defaultExecs, 320);
  assert.equal(defaultCache.getStats().cacheHits, 1);

  const evictedReload = await defaultCache.run('mcp-key-0', () => {
    defaultExecs += 1;
    return 'reloaded-mcp-0';
  });
  assert.equal(evictedReload, 'reloaded-mcp-0');
  assert.equal(defaultExecs, 321);
  assert.equal(defaultCache.getStats().evictions, 65);

  const lruCache = mcpMod.createMcpReadSingleFlightCache({ windowMs: 60000, maxEntries: 3, now: () => fakeNow });
  assert.equal(lruCache.getStats().maxEntries, 3);
  let lruExecs = 0;
  const load = (k) => lruCache.run(k, () => {
    lruExecs += 1;
    return `${k}#${lruExecs}`;
  });
  await load('a');
  await load('b');
  await load('c');
  assert.equal(lruExecs, 3);

  const aHit = await load('a');
  assert.equal(aHit, 'a#1');
  assert.equal(lruExecs, 3);

  await load('d');
  assert.equal(lruExecs, 4);
  assert.equal(lruCache.getStats().cacheSize, 3);
  assert.equal(lruCache.getStats().evictions, 1);

  assert.equal(await load('a'), 'a#1');
  assert.equal(await load('c'), 'c#3');
  assert.equal(await load('d'), 'd#4');
  assert.equal(lruExecs, 4);

  const bReloaded = await load('b');
  assert.equal(bReloaded, 'b#5');
  assert.equal(lruExecs, 5);
  assert.equal(lruCache.getStats().evictions, 2);
});
