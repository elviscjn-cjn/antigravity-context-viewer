'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const liveHost = require(path.join(ROOT, 'lib', 'live-host.js'));
const wslUtils = require(path.join(ROOT, 'lib', 'wsl-bridge-utils.js'));

function makeSandboxDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function createFakeCdpClient({ probeBlocked = false, initialBridgeId = null, onEval = null } = {}) {
  let closed = false;
  let storedBridgeId = initialBridgeId;
  const closeListeners = new Set();
  const eventListeners = new Set();
  const calls = [];
  const evals = [];

  return {
    calls,
    evals,
    isClosed: () => closed,
    setStoredBridgeId: (nextId) => { storedBridgeId = nextId; },
    emitClose: () => {
      if (closed) return;
      closed = true;
      for (const fn of Array.from(closeListeners)) fn();
    },
    async call(method, params) {
      if (closed) throw new Error('CDP closed');
      calls.push({ method, params });
      return {};
    },
    async evaluateValue(expr) {
      if (closed) throw new Error('CDP closed');
      evals.push(expr);
      if (typeof onEval === 'function') {
        const custom = await onEval(expr);
        if (custom !== undefined) return custom;
      }
      if (expr.includes('__AGContextMeterNeedCdpBridge')) {
        return probeBlocked;
      }
      if (expr.includes('window.__agMeterCdpBridgeId || ""')) {
        return storedBridgeId || '';
      }
      const match = expr.match(/const bridgeId = ("[^"]*")/);
      if (match) {
        storedBridgeId = JSON.parse(match[1]);
        return true;
      }
      if (expr.includes('cdp_session_fetch_failed')) {
        return { ok: true, status: 200, text: JSON.stringify({ ok: true, bridgeId: storedBridgeId }) };
      }
      return true;
    },
    async evaluate() {
      if (closed) throw new Error('CDP closed');
      return {};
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
}

test('R7-03: syncPages caches direct probe by origin + remote flag across SPA conversation switches', async () => {
  const createdClients = [];
  const mgr = liveHost.createCdpBridgeManager({
    secret: 'test-secret',
    getPort: () => 45123,
    createCdpClientFn: async (wsUrl) => {
      const client = createFakeCdpClient({ probeBlocked: false });
      createdClients.push({ wsUrl, client });
      return client;
    }
  });

  try {
    const wsUrl = 'ws://127.0.0.1:9222/devtools/page/spa-1';
    await mgr.syncPages([
      { id: 'spa-1', url: 'http://127.0.0.1:41001/c/11111111-1111-1111-1111-111111111111', title: 'Antigravity', webSocketDebuggerUrl: wsUrl }
    ]);
    assert.equal(createdClients.length, 1);
    assert.equal(createdClients[0].client.isClosed(), true);

    await mgr.syncPages([
      { id: 'spa-1', url: 'http://127.0.0.1:41001/c/22222222-2222-2222-2222-222222222222', title: 'Antigravity', webSocketDebuggerUrl: wsUrl }
    ]);
    await mgr.syncPages([
      { id: 'spa-1', url: 'http://127.0.0.1:41001/c/33333333-3333-3333-3333-333333333333?tab=diff#bottom', title: 'Antigravity - Chat', webSocketDebuggerUrl: wsUrl }
    ]);
    assert.equal(createdClients.length, 1);

    await mgr.syncPages([
      { id: 'spa-1', url: 'http://127.0.0.1:41002/c/44444444-4444-4444-4444-444444444444', title: 'Antigravity', webSocketDebuggerUrl: wsUrl }
    ]);
    assert.equal(createdClients.length, 2);

    await mgr.syncPages([
      { id: 'spa-1', url: 'http://127.0.0.1:41002/c/55555555-5555-5555-5555-555555555555', title: 'Repo (SSH: prod-box)', webSocketDebuggerUrl: wsUrl }
    ]);
    assert.equal(createdClients.length, 3);
    assert.equal(mgr.hasBridgeForOrigin('http://127.0.0.1:41002'), true);
    assert.equal(mgr.isRemoteOrigin('http://127.0.0.1:41002'), true);

    await mgr.syncPages([]);
    assert.equal(mgr.hasBridgeForOrigin('http://127.0.0.1:41002'), false);
    assert.equal(mgr.getActiveCount(), 0);
  } finally {
    mgr.closeAll();
  }
});

test('R7-03: attachPage cleans stale bridgesByOrigin on origin change, backfills sibling, and checks !closed', async () => {
  const clientsByWs = new Map();
  const mgr = liveHost.createCdpBridgeManager({
    secret: 'test-secret',
    getPort: () => 45124,
    createCdpClientFn: async (wsUrl) => {
      const client = createFakeCdpClient({ probeBlocked: true });
      clientsByWs.set(wsUrl, client);
      return client;
    }
  });

  try {
    const originA = 'http://127.0.0.1:42001';
    const originB = 'http://127.0.0.1:42002';
    const originC = 'http://127.0.0.1:42003';
    const ws1 = 'ws://127.0.0.1:9222/devtools/page/p1';
    const ws2 = 'ws://127.0.0.1:9222/devtools/page/p2';

    const attach1 = await mgr.attachPage({ id: 'p1', url: `${originA}/c/1`, webSocketDebuggerUrl: ws1 });
    assert.equal(attach1.ok, true);
    assert.equal(mgr.hasBridgeForOrigin(originA), true);

    const reuseMove = await mgr.attachPage({ id: 'p1', url: `${originB}/c/2`, webSocketDebuggerUrl: ws1 });
    assert.equal(reuseMove.ok, true);
    assert.equal(reuseMove.reused, true);
    assert.equal(mgr.hasBridgeForOrigin(originB), true);
    assert.equal(mgr.hasBridgeForOrigin(originA), false);

    const reboundMove = await mgr.attachPage({ id: 'p1', url: `${originC}/c/3`, webSocketDebuggerUrl: ws1 }, { force: true });
    assert.equal(reboundMove.ok, true);
    assert.equal(reboundMove.rebound, true);
    assert.equal(mgr.hasBridgeForOrigin(originC), true);
    assert.equal(mgr.hasBridgeForOrigin(originB), false);

    const p2Attach = await mgr.attachPage({ id: 'p2', url: `${originC}/c/4`, webSocketDebuggerUrl: ws2 });
    assert.equal(p2Attach.ok, true);
    const p1BackToA = await mgr.attachPage({ id: 'p1', url: `${originA}/c/5`, webSocketDebuggerUrl: ws1 });
    assert.equal(p1BackToA.ok, true);
    assert.equal(mgr.hasBridgeForOrigin(originA), true);
    assert.equal(mgr.hasBridgeForOrigin(originC), true);

    const fetchC = mgr.getCdpSessionFetch(originC);
    assert.equal(typeof fetchC, 'function');
    const respC = await fetchC(`${originC}/`);
    const bodyC = await respC.json();
    assert.equal(bodyC.bridgeId, p2Attach.bridgeId);

    clientsByWs.get(ws2).emitClose();
    assert.equal(mgr.hasBridgeForOrigin(originC), false);
    assert.equal(mgr.getRendererRpcFetcher(originC), undefined);
    assert.equal(mgr.getCdpSessionFetch(originC), undefined);

    const ws1New = 'ws://127.0.0.1:9222/devtools/page/p1-v2';
    const oldClient1 = clientsByWs.get(ws1);
    const replaceRes = await mgr.attachPage({ id: 'p1', url: `${originB}/c/6`, webSocketDebuggerUrl: ws1New });
    assert.equal(replaceRes.ok, true);
    assert.equal(oldClient1.isClosed(), true);
    assert.equal(mgr.hasBridgeForOrigin(originA), false);
    assert.equal(mgr.hasBridgeForOrigin(originB), true);
  } finally {
    mgr.closeAll();
  }
});

test('R7-03: convergeLiveOrigins bounds currentOrigins to active and initial origins', () => {
  const initial = ['http://127.0.0.1:43000/'];
  const round1 = liveHost.convergeLiveOrigins(
    ['http://127.0.0.1:43001/c/a', 'http://127.0.0.1:43002'],
    initial
  );
  assert.deepEqual(round1, [
    'http://127.0.0.1:43001',
    'http://127.0.0.1:43002',
    'http://127.0.0.1:43000'
  ]);

  const round2 = liveHost.convergeLiveOrigins(
    ['http://127.0.0.1:43003', 'https://evil.example.com', 'http://127.0.0.1:43000'],
    initial
  );
  assert.deepEqual(round2, [
    'http://127.0.0.1:43003',
    'http://127.0.0.1:43000'
  ]);

  const src = fs.readFileSync(path.join(ROOT, 'lib', 'live-host.js'), 'utf8');
  assert.ok(src.includes('const nextOrigins = convergeLiveOrigins(cdpState.origins, envOrigins);'));
  assert.equal(src.includes('[...cdpState.origins, ...currentOrigins, ...envOrigins]'), false);
});

test('R7-04: quotePosixShellSingle and WSL export snippets eliminate shell expansion and control chars', () => {
  const payload = "/mnt/c/Users/O'Brien$(id)`uname`\nrm -rf /\r\0\x1b[31m$HOME";
  const quoted = wslUtils.quotePosixShellSingle(payload);
  assert.equal(quoted.startsWith("'"), true);
  assert.equal(quoted.endsWith("'"), true);
  assert.equal(/[\u0000-\u001f\u007f-\u009f]/.test(quoted), false);
  assert.equal(quoted, "'/mnt/c/Users/O'\\''Brien$(id)`uname`rm -rf /[31m$HOME'");

  const evilUser = "Alice$(touch /tmp/pwn)`id`'x'";
  const probe = {
    runtime: { platform: 'linux', isWsl: true, wslVersion: 2, distroName: 'Ubuntu-24.04', hasInterop: true, hostKind: 'wsl2' },
    mountPrefix: '/mnt',
    discoverySource: 'mnt_users_scored',
    winUserProfileWsl: `/mnt/c/Users/${evilUser}`,
    winStateDir: `/mnt/c/Users/${evilUser}/AppData/Local/AntigravityContextMeter`,
    exists: { winStateDir: true, winHostAppData: true, winPlugin: true, wslPlugin: false }
  };
  const plan = wslUtils.buildWslPluginSyncPlan(probe, {
    platform: 'linux',
    env: { WSL_DISTRO_NAME: 'Ubuntu-24.04', WSL_INTEROP: '/run/WSL/1_interop' }
  });
  const expectedQuoted = wslUtils.quotePosixShellSingle(probe.winStateDir);
  assert.equal(plan.envSnippet, `export AG_METER_STATE_DIR=${expectedQuoted}`);
  assert.equal(plan.envSnippet.includes('export AG_METER_STATE_DIR="'), false);
  assert.ok(plan.steps.some((step) => step.includes(`AG_METER_STATE_DIR=${expectedQuoted}`)));

  const unconfiguredPlan = wslUtils.buildWslPluginSyncPlan({
    ...probe,
    winUserProfileWsl: null,
    winStateDir: null,
    exists: { winStateDir: false, winHostAppData: false, winPlugin: false, wslPlugin: false }
  }, {
    platform: 'linux',
    env: { WSL_DISTRO_NAME: 'Ubuntu-24.04', WSL_INTEROP: '/run/WSL/1_interop' }
  });
  assert.equal(unconfiguredPlan.envSnippet, "export AG_METER_WIN_USERPROFILE='/mnt/c/Users/<YourWindowsUser>'");
});

test('R7-04: resolveWslSharedStateDir returns normalized Linux absolute path on WSL', () => {
  wslUtils.clearWslPathCaches();
  const sandbox = makeSandboxDir('ag-r7-04-state-');
  try {
    const physicalMnt = path.join(sandbox, 'mnt');
    const winStatePhysical = path.join(physicalMnt, 'c', 'Users', 'Alice', 'AppData', 'Local', 'AntigravityContextMeter');
    fs.mkdirSync(winStatePhysical, { recursive: true });
    const mapVirt = (p) => {
      const s = String(p || '').replace(/\\/g, '/');
      if (s === '/mnt' || s.startsWith('/mnt/')) return path.join(physicalMnt, s.slice('/mnt'.length));
      return p;
    };
    const fakeFs = {
      existsSync: (p) => fs.existsSync(mapVirt(p)),
      statSync: (p) => fs.statSync(mapVirt(p)),
      readdirSync: (p) => fs.readdirSync(mapVirt(p))
    };

    const resWinPath = wslUtils.resolveWslSharedStateDir({
      platform: 'linux',
      env: {
        WSL_DISTRO_NAME: 'Ubuntu-24.04',
        WSL_INTEROP: '/run/WSL/9_interop',
        AG_METER_STATE_DIR: 'C:\\Users\\Alice\\AppData\\Local\\AntigravityContextMeter'
      },
      procVersion: 'Linux version 6.6.36-microsoft-standard-WSL2',
      homeDir: '/home/alice',
      fs: fakeFs
    });
    assert.equal(resWinPath.source, 'env_explicit');
    assert.equal(resWinPath.bridgedToWindows, true);
    assert.equal(resWinPath.stateDir, '/mnt/c/Users/Alice/AppData/Local/AntigravityContextMeter');
    assert.equal(path.posix.isAbsolute(resWinPath.stateDir), true);

    const resCustomMount = wslUtils.resolveWslSharedStateDir({
      platform: 'linux',
      mountPrefix: '/',
      env: {
        WSL_DISTRO_NAME: 'Ubuntu-24.04',
        WSL_INTEROP: '/run/WSL/9_interop',
        AG_METER_STATE_DIR: 'D:\\Work\\StateDir\\'
      },
      procVersion: 'Linux version 6.6.36-microsoft-standard-WSL2',
      homeDir: '/home/alice',
      fs: fakeFs
    });
    assert.equal(resCustomMount.stateDir, '/d/Work/StateDir');

    const resSameDistroUnc = wslUtils.resolveWslSharedStateDir({
      platform: 'linux',
      env: {
        WSL_DISTRO_NAME: 'Ubuntu-24.04',
        WSL_INTEROP: '/run/WSL/9_interop',
        AG_METER_STATE_DIR: '\\\\wsl.localhost\\Ubuntu-24.04\\home\\alice\\.acv-state'
      },
      procVersion: 'Linux version 6.6.36-microsoft-standard-WSL2',
      homeDir: '/home/alice',
      fs: fakeFs
    });
    assert.equal(resSameDistroUnc.stateDir, '/home/alice/.acv-state');
  } finally {
    wslUtils.clearWslPathCaches();
    fs.rmSync(sandbox, { recursive: true, force: true });
  }
});

test('R7-04: windowsPathToWslPath blocks cross-distro UNC and toWslCandidate requires posix absolute path', () => {
  wslUtils.clearWslPathCaches();
  try {
    assert.equal(
      wslUtils.windowsPathToWslPath('\\\\wsl.localhost\\OtherDistro\\home\\bob\\repo'),
      '/home/bob/repo'
    );
    assert.equal(
      wslUtils.windowsPathToWslPath('\\\\wsl.localhost\\OtherDistro\\home\\bob\\repo', { distroName: 'Ubuntu-24.04' }),
      null
    );
    assert.equal(
      wslUtils.windowsPathToWslPath('\\\\wsl$\\Debian\\etc\\hosts', { env: { WSL_DISTRO_NAME: 'Ubuntu-24.04' } }),
      null
    );
    assert.equal(
      wslUtils.windowsPathToWslPath('\\\\?\\UNC\\wsl.localhost\\Kali\\tmp\\demo', { distroName: 'Ubuntu-24.04' }),
      null
    );
    assert.equal(
      wslUtils.windowsPathToWslPath('\\\\wsl.localhost\\ubuntu-24.04\\home\\alice\\.gemini', { distroName: 'Ubuntu-24.04' }),
      '/home/alice/.gemini'
    );

    const existingDirs = new Set([
      '/home/bob',
      'relative/user',
      '../escape/local',
      '//wsl.localhost/OtherDistro/Users/Bob'
    ]);
    const fakeFs = {
      existsSync: (p) => existingDirs.has(String(p)),
      statSync: (p) => {
        if (!existingDirs.has(String(p))) throw new Error('ENOENT');
        return { isDirectory: () => true, isFile: () => false, mtimeMs: 1 };
      },
      readdirSync: () => []
    };

    const probeRelative = wslUtils.probeWindowsHostPathsFromWsl({
      platform: 'linux',
      env: {
        WSL_DISTRO_NAME: 'Ubuntu-24.04',
        WSL_INTEROP: '/run/WSL/2_interop',
        AG_METER_WIN_USERPROFILE: 'relative/user',
        AG_METER_WIN_LOCALAPPDATA: '../escape/local',
        AG_METER_WIN_APPDATA: '.\\relative\\roaming'
      },
      procVersion: 'Linux version 6.6.36-microsoft-standard-WSL2',
      homeDir: '/home/alice',
      fs: fakeFs
    });
    assert.equal(probeRelative.winUserProfileWsl, null);
    assert.equal(probeRelative.winStateDir, null);
    assert.equal(probeRelative.winHostAppDataDir, null);
    assert.equal(probeRelative.discoverySource, 'none');

    const probeOtherDistro = wslUtils.probeWindowsHostPathsFromWsl({
      platform: 'linux',
      env: {
        WSL_DISTRO_NAME: 'Ubuntu-24.04',
        WSL_INTEROP: '/run/WSL/2_interop',
        AG_METER_WIN_USERPROFILE: '\\\\wsl.localhost\\OtherDistro\\home\\bob',
        AG_METER_WIN_LOCALAPPDATA: '\\\\wsl.localhost\\OtherDistro\\home\\bob\\local'
      },
      procVersion: 'Linux version 6.6.36-microsoft-standard-WSL2',
      homeDir: '/home/alice',
      fs: fakeFs
    });
    assert.equal(probeOtherDistro.winUserProfileWsl, null);
    assert.equal(probeOtherDistro.winStateDir, null);
    assert.equal(probeOtherDistro.discoverySource, 'none');
  } finally {
    wslUtils.clearWslPathCaches();
  }
});
