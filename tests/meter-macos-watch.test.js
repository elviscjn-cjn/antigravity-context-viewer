'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const crypto = require('node:crypto');

const {
  connectCdpWebSocket,
  createCdpClient,
  discoverAntigravityCdp,
  getCandidateCdpPorts
} = require('../lib/local-api');
const cli = require('../cli');

/**
 * 构建一个符合 RFC 6455 的轻量本地 CDP Mock Server。
 * 在 Upgrade 握手阶段严格断言不含 `Origin` 头（兼容 Chromium/Electron 默认安全策略）。
 */
function createMockCdpServer(handler) {
  let pageState = handler?.initialState || {
    hasMeter: false,
    version: null,
    origin: '',
    origins: [],
    pages: [],
    csrfToken: 'mock-cdp-csrf',
    evalCount: 0,
    hadOriginHeader: false
  };

  function encodeWsTextFrame(str) {
    const payload = Buffer.from(str, 'utf8');
    if (payload.length < 126) {
      return Buffer.concat([Buffer.from([0x81, payload.length]), payload]);
    }
    if (payload.length < 65536) {
      const hdr = Buffer.alloc(4);
      hdr[0] = 0x81;
      hdr[1] = 126;
      hdr.writeUInt16BE(payload.length, 2);
      return Buffer.concat([hdr, payload]);
    }
    const hdr = Buffer.alloc(10);
    hdr[0] = 0x81;
    hdr[1] = 127;
    hdr.writeBigUInt64BE(BigInt(payload.length), 2);
    return Buffer.concat([hdr, payload]);
  }

  const activeSockets = new Set();
  const server = http.createServer((req, res) => {
    if (req.url === '/json/list') {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(pageState.pages));
      return;
    }
    if (req.url === '/') {
      res.setHeader('Content-Type', 'text/html');
      res.end(`<script>window.__APP_CONFIG__ = ${JSON.stringify({ csrfToken: pageState.csrfToken })};</script>`);
      return;
    }
    res.statusCode = 404;
    res.end('Not found');
  });

  server.on('connection', (socket) => {
    activeSockets.add(socket);
    socket.on('close', () => activeSockets.delete(socket));
  });

  server.on('upgrade', (req, socket) => {
    activeSockets.add(socket);
    socket.on('close', () => activeSockets.delete(socket));
    if (req.headers.origin !== undefined) {
      pageState.hadOriginHeader = true;
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\nRejected Origin header\r\n');
      socket.destroy();
      return;
    }
    const key = req.headers['sec-websocket-key'];
    const accept = crypto
      .createHash('sha1')
      .update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11')
      .digest('base64');
    socket.write(
      'HTTP/1.1 101 Switching Protocols\r\n' +
      'Upgrade: websocket\r\n' +
      'Connection: Upgrade\r\n' +
      `Sec-WebSocket-Accept: ${accept}\r\n\r\n`
    );

    let rxBuf = Buffer.alloc(0);
    socket.on('data', (chunk) => {
      rxBuf = Buffer.concat([rxBuf, chunk]);
      while (rxBuf.length >= 2) {
        const b0 = rxBuf[0];
        const b1 = rxBuf[1];
        const opcode = b0 & 0x0f;
        const masked = (b1 & 0x80) !== 0;
        let payloadLen = b1 & 0x7f;
        let offset = 2;
        if (payloadLen === 126) {
          if (rxBuf.length < offset + 2) break;
          payloadLen = rxBuf.readUInt16BE(offset);
          offset += 2;
        } else if (payloadLen === 127) {
          if (rxBuf.length < offset + 8) break;
          payloadLen = Number(rxBuf.readBigUInt64BE(offset));
          offset += 8;
        }
        if (masked && rxBuf.length < offset + 4) break;
        const maskKey = masked ? rxBuf.subarray(offset, offset + 4) : null;
        if (masked) offset += 4;
        if (rxBuf.length < offset + payloadLen) break;
        const payload = Buffer.from(rxBuf.subarray(offset, offset + payloadLen));
        rxBuf = rxBuf.subarray(offset + payloadLen);

        if (opcode === 0x8) {
          socket.end();
          return;
        }
        if (opcode === 0x9) {
          socket.write(Buffer.from([0x8a, 0x00]));
          continue;
        }
        if (opcode === 0x1) {
          if (masked && maskKey) {
            for (let i = 0; i < payload.length; i++) payload[i] ^= maskKey[i % 4];
          }
          const msg = JSON.parse(payload.toString('utf8'));
          if (msg.method === 'Runtime.evaluate') {
            pageState.evalCount++;
            const expr = String(msg.params?.expression || '');
            let val = null;
            if (expr.includes('window.__APP_CONFIG__')) {
              val = { hasConfig: true, csrfToken: pageState.csrfToken };
            } else if (expr.includes('window.__AGContextMeterLive=')) {
              pageState.liveAssigned = true;
              val = true;
            } else if (expr.includes('window.__AGContextMeterCore=')) {
              val = true;
            } else if (expr.includes('METER_RENDERER_VERSION') || expr.includes('__AGContextMeter?.version')) {
              val = {
                active: Boolean(pageState.hasMeter),
                version: pageState.version,
                hasQuotaIpcBridge: false
              };
            } else if (handler?.onEvaluate) {
              val = handler.onEvaluate(expr, pageState);
            }
            socket.write(encodeWsTextFrame(JSON.stringify({ id: msg.id, result: { result: { value: val } } })));
          }
        }
      }
    });
  });

  const close = () => new Promise((resolve) => {
    for (const s of activeSockets) {
      try { s.destroy(); } catch {}
    }
    activeSockets.clear();
    try { server.closeAllConnections?.(); } catch {}
    server.close(() => resolve());
  });

  return { server, state: pageState, close };
}

test('RFC6455 CDP WebSocket 不发送 Origin 头并支持 AG_CDP_PORT 与候选端口发现', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-cdp-noorigin-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const mock = createMockCdpServer();
  await new Promise(r => mock.server.listen(0, '127.0.0.1', r));
  t.after(() => mock.close());
  const port = mock.server.address().port;
  const origin = `http://127.0.0.1:${port}`;
  mock.state.pages = [
    { type: 'page', id: 'page-main', url: `${origin}/c/11111111-1111-4111-8111-111111111111`, webSocketDebuggerUrl: `ws://127.0.0.1:${port}/devtools/page/page-main` },
    { type: 'page', id: 'page-2', url: `http://127.0.0.1:${port + 1}/c/22222222-2222-4222-8222-222222222222`, webSocketDebuggerUrl: `ws://127.0.0.1:${port}/devtools/page/page-2` }
  ];

  // 1. 直接连接 WebSocket 并断言服务端未收到任何 Origin 头
  const ws = await connectCdpWebSocket(`ws://127.0.0.1:${port}/devtools/page/page-main`, { timeoutMs: 2500 });
  ws.close();
  assert.equal(mock.state.hadOriginHeader, false, 'CDP WebSocket 握手不得携带 Origin 请求头');

  // 2. 通过 createCdpClient evaluateValue 调用
  const client = await createCdpClient(`ws://127.0.0.1:${port}/devtools/page/page-main`, { timeoutMs: 2500 });
  const appCfg = await client.evaluateValue('(() => window.__APP_CONFIG__)()');
  client.close();
  assert.deepEqual(appCfg, { hasConfig: true, csrfToken: 'mock-cdp-csrf' });

  // 3. 验证显式 port 与 AG_CDP_PORT 发现及多窗口过滤
  const prevEnvPort = process.env.AG_CDP_PORT;
  process.env.AG_CDP_PORT = String(port);
  t.after(() => {
    if (prevEnvPort === undefined) delete process.env.AG_CDP_PORT;
    else process.env.AG_CDP_PORT = prevEnvPort;
  });
  const candidates = getCandidateCdpPorts({ appDataDir: path.join(tmpDir, 'AppSupport') });
  assert.equal(candidates[0], port);

  const discovered = await discoverAntigravityCdp({ appDataDir: path.join(tmpDir, 'AppSupport') });
  assert.equal(discovered.port, port);
  assert.equal(discovered.pages.length, 2);
});

test('watch 免改盘守护完整生命周期：等待窗口 -> 挂载注入 -> 刷新重注 -> 多窗口 -> 宿主关闭自动清理且 app.asar SHA256 零变动', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-watch-life-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));
  const stateDir = path.join(tmpDir, 'state');
  fs.mkdirSync(stateDir, { recursive: true });

  // 创建假的 app.asar，监控全周期前后校验哈希一字节不变（免改盘保证）
  const fakeAsarPath = path.join(tmpDir, 'app.asar');
  fs.writeFileSync(fakeAsarPath, 'mock-electron-app-asar-payload-keep-untouched');
  const asarShaBefore = crypto.createHash('sha256').update(fs.readFileSync(fakeAsarPath)).digest('hex');

  const pkgVer = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8')).version;

  // 启动一个轻量级真实子进程模拟运行中的 live-host，验证宿主退出后被真实终止且无孤儿进程
  const { spawn } = require('child_process');
  const dummyChild = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 15000)'], { stdio: 'ignore' });
  t.after(() => { try { dummyChild.kill('SIGKILL'); } catch {} });

  // 阶段机：cycle 1 未启动 -> cycle 2 就绪且含 2 个窗口 -> cycle 3 稳态不重注 -> cycle 4 页面刷新(active=false) -> cycle 5 窗口关闭消失
  let probeCall = 0;
  let injectedLog = [];
  let ensureBridgeCalls = 0;

  // 写入 live-session（含存活进程 pid），验证稳态复用且 window_closed 退出时会自动终止该后台进程
  fs.writeFileSync(path.join(stateDir, '.live-session.json'), JSON.stringify({
    pid: dummyChild.pid,
    port: 54321,
    token: 'tok-watch',
    version: pkgVer,
    origins: ['http://127.0.0.1:51001', 'https://127.0.0.1:51002']
  }));

  const res = await cli.runWatchDaemon({
    stateDir,
    silent: true,
    handleSignals: false,
    pollIntervalMs: 5,
    startupPollMs: 5,
    startupTimeoutMs: 3000,
    maxConsecutiveMisses: 1,
    maxCycles: 10,
    _isHostRunning: async () => false,
    _discoverWindow: async () => {
      probeCall++;
      if (probeCall === 1) {
        return { running: false, pageFound: false };
      }
      if (probeCall === 2) {
        return {
          running: true,
          pageFound: true,
          active: false,
          version: null,
          hasIpcBridge: false,
          origin: 'http://127.0.0.1:51001',
          origins: ['http://127.0.0.1:51001', 'https://127.0.0.1:51002'],
          liveBridgeAttached: null
        };
      }
      if (probeCall === 3) {
        // 模拟某次已注入后稳定期
        return {
          running: true,
          pageFound: true,
          active: true,
          version: pkgVer,
          hasIpcBridge: false,
          origin: 'http://127.0.0.1:51001',
          origins: ['http://127.0.0.1:51001', 'https://127.0.0.1:51002'],
          liveBridgeAttached: { backendSource: 'live-host', version: pkgVer }
        };
      }
      if (probeCall === 4) {
        // 模拟页面刷新：页面重新加载导致 window.__AGContextMeter 丢失 (active: false)
        return {
          running: true,
          pageFound: true,
          active: false,
          version: null,
          hasIpcBridge: false,
          origin: 'http://127.0.0.1:51001',
          origins: ['http://127.0.0.1:51001', 'https://127.0.0.1:51002'],
          liveBridgeAttached: null
        };
      }
      // 模拟宿主窗口关闭
      return { running: false, pageFound: false };
    },
    _ensureBridge: async (live) => {
      ensureBridgeCalls++;
      return {
        ready: true,
        reused: true,
        backendSource: 'live-host',
        backendVersion: pkgVer,
        liveInfo: {
          pid: dummyChild.pid,
          port: 54321,
          token: 'tok-watch',
          version: pkgVer,
          origins: live.origins
        }
      };
    },
    _hotInject: async (opts) => {
      injectedLog.push(opts);
      return { ok: true, injectedCount: 2, windowCount: 2, backendVersion: pkgVer, backendSource: 'live-host' };
    },
    _hotDispose: async () => true
  });

  assert.equal(res.ok, true);
  assert.equal(res.exitReason, 'window_closed');
  assert.equal(ensureBridgeCalls, 2, '初次就绪 + 刷新重载 各触发一次桥接确认与热注入');
  assert.equal(injectedLog.length, 2);
  assert.equal(res.injectedCount, 4);

  // 验证退出时已清理 watch.pid、watch-meta.json 与 .live-session.json（无残留）
  assert.equal(fs.existsSync(cli.getWatchPidPath(stateDir)), false);
  assert.equal(fs.existsSync(cli.getWatchMetaPath(stateDir)), false);
  assert.equal(fs.existsSync(path.join(stateDir, '.live-session.json')), false);

  // 验证免改盘模式 app.asar SHA256 零变动
  const asarShaAfter = crypto.createHash('sha256').update(fs.readFileSync(fakeAsarPath)).digest('hex');
  assert.equal(asarShaAfter, asarShaBefore, '免改盘 watch 守护全程绝不能改动 app.asar 字节');
});

test('stopWatchDaemon 清理锁文件并支持单实例接管信号中断', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-watch-stop-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));
  const stateDir = path.join(tmpDir, 'state');
  fs.mkdirSync(stateDir, { recursive: true });

  // 写入孤立过期 lockInfo，验证 shouldTakeOverWatchLock 准确接管并执行 stopWatchDaemon 清理
  fs.writeFileSync(cli.getWatchPidPath(stateDir), JSON.stringify({ format: 'json', pid: 999998, version: '0.8.7', buildId: 'old', script: __filename }));
  fs.writeFileSync(cli.getWatchMetaPath(stateDir), JSON.stringify({ pid: 999998, buildId: 'old' }));
  const lockInfo = cli.readWatchLockInfo(stateDir);
  assert.equal(cli.shouldTakeOverWatchLock(lockInfo, { stateDir, expectedVersion: '0.8.8', expectedBuildId: 'new' }), true);

  const ac = new AbortController();
  setTimeout(() => ac.abort(), 30);
  const res = await cli.runWatchDaemon({
    stateDir,
    silent: true,
    handleSignals: false,
    signal: ac.signal,
    pollIntervalMs: 5,
    startupPollMs: 5,
    startupTimeoutMs: 5000,
    _isHostRunning: async () => false,
    _discoverWindow: async () => ({ running: false, pageFound: false })
  });
  assert.equal(res.ok, true);
  assert.equal(res.exitReason, 'stopped');
  assert.equal(fs.existsSync(cli.getWatchPidPath(stateDir)), false);

  const stopRes = await cli.stopWatchDaemon({ stateDir });
  assert.equal(stopRes.ok, true);
  assert.equal(stopRes.watchPid, null);
});

test('Issue #42: v2.33 免 CDP 时通过 daemon hub 发现运行中 origin、不自动杀进程且仅提示手动带端口重启', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-issue42-nocdp-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));
  const daemonDir = path.join(tmpDir, 'daemon');
  const appSupportDir = path.join(tmpDir, 'AppSupport');
  const stateDir = path.join(tmpDir, 'state');
  fs.mkdirSync(daemonDir, { recursive: true });
  fs.mkdirSync(path.join(appSupportDir, 'Antigravity'), { recursive: true });
  fs.mkdirSync(stateDir, { recursive: true });

  // 1. 模拟 v2.33.0 macOS 正常启动：无 DevToolsActivePort，但 ~/.gemini/antigravity/daemon/hub_*.json 存在存活语言服务
  fs.writeFileSync(path.join(daemonDir, 'hub_1.json'), JSON.stringify({
    pid: process.pid,
    httpsPort: 54399,
    csrfToken: 'mock-daemon-csrf'
  }), 'utf8');

  const liveSnap = await cli.queryLiveWindow({
    appDataDir: appSupportDir,
    daemonDir,
    stateDir,
    includeCandidatePorts: false
  });
  assert.equal(liveSnap.running, true);
  assert.equal(liveSnap.cdpEnabled, false);
  assert.equal(liveSnap.pageFound, false);
  assert.equal(liveSnap.discoverySource, 'daemon_hub');
  assert.deepEqual(liveSnap.origins, ['https://127.0.0.1:54399']);

  // 2. runLiveCommand 在 running && cdpEnabled===false 时不自动结束进程，只抛出含手动重启命令的提示
  await assert.rejects(
    cli.runLiveCommand({
      platform: 'darwin',
      _hostTarget: { platform: 'darwin', appBundlePath: '/Applications/Antigravity.app', execPath: '/Applications/Antigravity.app/Contents/MacOS/Antigravity' },
      _queryLiveWindow: async () => liveSnap
    }),
    (err) => {
      assert.equal(err.code, 'CDP_NOT_ENABLED');
      assert.match(err.message, /不会自动结束您的客户端进程/);
      assert.match(err.message, /open -a Antigravity --args --remote-debugging-port=0(?!\d)/);
      return true;
    }
  );

  // 3. watch 在前两轮看到 running && !cdpEnabled 时仅提示手动操作，用户手动带端口重启后第三轮顺利接入注入
  let cycle = 0;
  let injected = 0;
  const watchRes = await cli.runWatchDaemon({
    stateDir,
    silent: true,
    handleSignals: false,
    pollIntervalMs: 5,
    startupPollMs: 5,
    startupTimeoutMs: 3000,
    maxConsecutiveMisses: 1,
    maxCycles: 5,
    _discoverWindow: async () => {
      cycle++;
      if (cycle <= 2) return liveSnap;
      if (cycle === 3) {
        return {
          running: true,
          cdpEnabled: true,
          pageFound: true,
          active: false,
          origin: 'https://127.0.0.1:54399',
          origins: ['https://127.0.0.1:54399'],
          hasIpcBridge: false
        };
      }
      return { running: false, pageFound: false };
    },
    _ensureBridge: async () => ({ ready: true, reused: true, backendSource: 'live-host', backendVersion: '0.8.8', liveInfo: { pid: process.pid, port: 54321, token: 't', origins: ['https://127.0.0.1:54399'] } }),
    _hotInject: async () => { injected++; return { ok: true, injectedCount: 1, windowCount: 1 }; },
    _hotDispose: async () => true
  });
  assert.equal(watchRes.ok, true);
  assert.equal(watchRes.cdpPromptCount, 1, '连续无 CDP 轮询期间仅提示一次手动重启');
  assert.equal(injected, 1, '用户手动带端口重启后 watch 自动恢复热挂载');
  assert.equal(watchRes.exitReason, 'window_closed');
});

test('discoverAntigravityCdp 与 connect 自动过滤内置浏览器打开的第三方本地预览页', async (t) => {
  const { connect } = require('../lib/local-api');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-cdp-filter-preview-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const previewSrv = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.end('<html><head><title>Preview App</title></head><body><div>Local Dev Page</div></body></html>');
  });
  await new Promise(r => previewSrv.listen(0, '127.0.0.1', r));
  t.after(() => new Promise(r => previewSrv.close(r)));
  const previewOrigin = `http://127.0.0.1:${previewSrv.address().port}`;

  const mock = createMockCdpServer();
  await new Promise(r => mock.server.listen(0, '127.0.0.1', r));
  t.after(() => mock.close());
  const port = mock.server.address().port;
  const agOrigin = `http://127.0.0.1:${port}`;

  mock.state.pages = [
    { type: 'page', id: 'preview-page', title: 'Preview App', url: `${previewOrigin}/`, webSocketDebuggerUrl: `ws://127.0.0.1:${port}/devtools/page/preview-page` },
    { type: 'page', id: 'ag-main', title: 'Antigravity', url: `${agOrigin}/c/33333333-3333-4333-8333-333333333333`, webSocketDebuggerUrl: `ws://127.0.0.1:${port}/devtools/page/ag-main` }
  ];

  const appDataDir = path.join(tmpDir, 'AppSupport');
  const discovered = await discoverAntigravityCdp({ port, strictPort: true, appDataDir });
  assert.equal(discovered.pages.length, 1);
  assert.equal(discovered.page.id, 'ag-main');

  const api = await connect({ port, strictPort: true, appDataDir });
  assert.equal(api.origin, agOrigin);
  assert.deepEqual(api.origins, [agOrigin]);
});

test('Issue #78: Win32 WMI 桥接通过 -Property 创建 HideWindow=0、识别 ReturnValue 错误并在失败时安全回退恢复', async (t) => {
  const script = cli.buildWin32DetachedBridgePowerShellScript('"C:\\Program Files\\node.exe" "D:\\a\'b\\live-host.js"', "D:\\a'b");
  assert.match(script, /New-CimInstance\s+-ClassName\s+Win32_ProcessStartup\s+-ClientOnly\s+-Property\s+@\{\s*ShowWindow\s*=\s*\[uint16\]0\s*\}/);
  assert.equal(/\$si\.ShowWindow\s*=/.test(script), false, '不得保留无法生效的后期赋值 $si.ShowWindow = 0');
  assert.match(script, /WMI_CREATE_FAILED/);
  assert.match(script, /WMI_PID:/);

  const okRes = cli.launchBridgeViaWin32Wmi('"node.exe" "live-host.js"', 'C:\\work', process.env, {
    _spawnSync: () => ({ status: 0, stdout: 'WMI_PID:43210\n', stderr: '' })
  });
  assert.deepEqual(okRes, { ok: true, pid: 43210, error: null });

  const failRes = cli.launchBridgeViaWin32Wmi('"node.exe" "live-host.js"', 'C:\\work', process.env, {
    _spawnSync: () => ({ status: 1, stdout: '', stderr: 'WMI_CREATE_FAILED:21' })
  });
  assert.equal(failRes.ok, false);
  assert.equal(failRes.pid, null);
  assert.equal(failRes.error, 'WMI_CREATE_FAILED:21');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-issue78-wmi-fallback-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));
  const stateDir = path.join(tmpDir, 'state');
  const appDataDir = path.join(tmpDir, 'appdata');
  fs.mkdirSync(stateDir, { recursive: true });
  fs.mkdirSync(appDataDir, { recursive: true });

  const wmiErrors = [];
  let spawnFallbackCalled = false;
  const bridgeRes = await cli.ensureLiveBridgeIfNeeded(
    { running: true, pageFound: true, origin: 'https://127.0.0.1:62222', origins: ['https://127.0.0.1:62222'] },
    {
      stateDir,
      appDataDir,
      _enableWin32Wmi: true,
      _wmiSpawnSync: () => ({ status: 1, stdout: '', stderr: 'WMI_CREATE_FAILED:21' }),
      onWmiFallback: (e) => wmiErrors.push(e),
      _spawn: (_exe, args, opts) => {
        spawnFallbackCalled = true;
        const stampIdx = args.indexOf('--stamp');
        const stampPath = args[stampIdx + 1];
        assert.equal(opts.windowsHide, true);
        fs.writeFileSync(stampPath, JSON.stringify({
          pid: process.pid,
          port: 61111,
          token: 'fallback-tok',
          origin: 'https://127.0.0.1:62222',
          origins: ['https://127.0.0.1:62222']
        }), 'utf8');
        return { pid: process.pid, unref() {} };
      },
      _probeLiveHost: async () => ({
        ok: true,
        backendVersion: require('../package.json').version,
        capabilities: { rehydrate: true },
        origins: ['https://127.0.0.1:62222']
      })
    }
  );
  assert.equal(wmiErrors.length, 1);
  assert.equal(wmiErrors[0], 'WMI_CREATE_FAILED:21');
  assert.equal(spawnFallbackCalled, true, 'WMI 启动失败后必须回退至 windowsHide spawn 恢复连接');
  assert.equal(bridgeRes.ready, true);
  assert.equal(bridgeRes.liveInfo.port, 61111);
});

test('PR #43: live/watch 自动启动(含特殊路径与多窗口)、已有 CDP 复用、端口占用检测、超时、重复 watch 与内部会话防杀护栏', async (t) => {
  const specialTarget = {
    platform: 'win32',
    asarPath: "D:\\测试 目录 'A [v2.34]\\resources\\app\\app.asar",
    appBundlePath: null,
    execPath: "D:\\测试 目录 'A [v2.34]\\Antigravity.exe"
  };

  // 1. 客户端未运行且含中文/空格/单引号/方括号路径：自动带空闲 CDP 端口启动并多窗口注入
  {
    let hostRunning = false;
    let launched = null;
    const res = await cli.cmdLive(null, {}, {
      silent: true,
      env: {},
      launchPollMs: 5,
      launchTimeoutMs: 500,
      _hostTarget: specialTarget,
      _isHostRunning: async () => hostRunning,
      _isPortFree: async (p) => p !== 58321, // 58321 被占用，顺延选 58322
      _launchHost: async (target, port) => {
        launched = { target, port };
        hostRunning = true;
      },
      _queryLiveWindow: async () => (
        hostRunning
          ? { running: true, pageFound: true, cdpPort: 58322, origin: 'http://127.0.0.1:61010', origins: ['http://127.0.0.1:61010', 'http://127.0.0.1:61011'] }
          : { running: false }
      ),
      _ensureBridge: async () => ({ ready: true, backendSource: 'live-host', liveInfo: { port: 59010, token: 't', origins: ['http://127.0.0.1:61010', 'http://127.0.0.1:61011'] } }),
      _hotInject: async () => ({ ok: true, injectedCount: 2, windowCount: 2 })
    });
    assert.equal(res.ok, true);
    assert.equal(res.action, 'launched');
    assert.equal(launched.port, 58322, '端口占用时必须自动跳过被占端口 58321 选择 58322');
    assert.equal(launched.target.execPath, specialTarget.execPath);
    assert.equal(res.injectedCount, 2, '应完整复用多窗口目标');
  }

  // 2. 显式指定 --port 且被非 CDP 服务占用，必须报出明确占用错因
  {
    await assert.rejects(
      () => cli.cmdLive(null, { port: 58329, strictPort: true }, {
        silent: true,
        env: {},
        _hostTarget: specialTarget,
        _isHostRunning: async () => false,
        _isPortFree: async () => false,
        _queryLiveWindow: async () => ({ running: false })
      }),
      /端口 58329 已被其他进程占用/
    );
  }

  // 3. 已有 CDP 运行时直接复用不重拉起
  {
    let launchCount = 0;
    const res = await cli.cmdLive(null, {}, {
      silent: true,
      _hostTarget: specialTarget,
      _queryLiveWindow: async () => ({ running: true, pageFound: true, cdpPort: 58321, origin: 'http://127.0.0.1:61010', origins: ['http://127.0.0.1:61010'] }),
      _launchHost: async () => { launchCount++; },
      _ensureBridge: async () => ({ ready: true, backendSource: 'live-host', liveInfo: { port: 59010, token: 't' } }),
      _hotInject: async () => ({ ok: true, injectedCount: 1, windowCount: 1 })
    });
    assert.equal(res.action, 'connected');
    assert.equal(launchCount, 0);
  }

  // 4. 启动超时场景
  {
    await assert.rejects(
      () => cli.cmdLive(null, {}, {
        silent: true,
        env: {},
        launchPollMs: 5,
        launchTimeoutMs: 25,
        _hostTarget: specialTarget,
        _isHostRunning: async () => false,
        _isPortFree: async () => true,
        _launchHost: async () => {},
        _queryLiveWindow: async () => ({ running: false })
      }),
      /等待主窗口 CDP 就绪超时/
    );
  }

  // 5. 已裸开且位于宿主内部会话（ANTIGRAVITY_AGENT=1 / ANTIGRAVITY_VSCODE_HOST=1），哪怕传 --relaunch 也严禁杀进程
  {
    let quitCalled = false;
    await assert.rejects(
      () => cli.cmdLive(null, {}, {
        silent: true,
        relaunch: true,
        env: { ANTIGRAVITY_VSCODE_HOST: '1' },
        _hostTarget: specialTarget,
        _isHostRunning: async () => true,
        _quitHost: async () => { quitCalled = true; },
        _queryLiveWindow: async () => ({ running: true, cdpEnabled: false, pageFound: false, discoverySource: 'daemon_hub' })
      }),
      /内部会话.*--relaunch/
    );
    assert.equal(quitCalled, false);
  }

  // 6. 宿主外显式 --relaunch 优雅退出后带 CDP 重开连接
  {
    let hostRunning = true;
    let cdpEnabled = false;
    const seq = [];
    const res = await cli.cmdLive(null, {}, {
      silent: true,
      relaunch: true,
      env: {},
      quitPollMs: 5,
      quitTimeoutMs: 300,
      relaunchSettleMs: 0,
      launchPollMs: 5,
      launchTimeoutMs: 300,
      _hostTarget: specialTarget,
      _isHostRunning: async () => hostRunning,
      _isPortFree: async () => true,
      _quitHost: async () => { seq.push('quit'); hostRunning = false; },
      _launchHost: async (_t, p) => { seq.push(`launch:${p}`); hostRunning = true; cdpEnabled = true; },
      _queryLiveWindow: async () => (
        hostRunning && cdpEnabled
          ? { running: true, cdpEnabled: true, pageFound: true, cdpPort: 58321, origin: 'http://127.0.0.1:61015', origins: ['http://127.0.0.1:61015'] }
          : { running: false }
      ),
      _ensureBridge: async () => ({ ready: true, backendSource: 'live-host', liveInfo: { port: 59015, token: 't' } }),
      _hotInject: async () => ({ ok: true, injectedCount: 1, windowCount: 1 })
    });
    assert.equal(res.action, 'relaunched');
    assert.deepEqual(seq, ['quit', 'launch:58321']);
    assert.equal(res.port, 58321, '最终连接端口必须与启动目标端口一致');
  }

  // 6b. 优雅退出受阻超时 (relaunch_quit_timeout)：绝不强杀运行进程，绝不启动第二实例，保留原始现场
  {
    let launchCalled = 0;
    let quitAttempts = 0;
    await assert.rejects(
      () => cli.cmdLive(null, {}, {
        silent: true,
        relaunch: true,
        env: {},
        quitPollMs: 5,
        quitTimeoutMs: 30,
        _hostTarget: specialTarget,
        _isHostRunning: async () => true,
        _isPortFree: async () => true,
        _quitHost: async () => { quitAttempts++; },
        _launchHost: async () => { launchCalled++; },
        _queryLiveWindow: async () => ({ running: true, cdpEnabled: false, pageFound: false, discoverySource: 'daemon_hub' })
      }),
      /等待 Antigravity 优雅退出超时，未强制终止进程/
    );
    assert.equal(quitAttempts, 1, '应仅发起一次优雅退出尝试');
    assert.equal(launchCalled, 0, '退出受阻超时后绝不可拉起第二份实例');
  }

  // 7. 重复 watch（同构建防重退出）、watch 启动引导及 cli 参数解析
  assert.equal(cli.parseCliArgs(['live', '--relaunch']).cmd, 'live');
  assert.equal(cli.parseCliArgs(['watch', '--no-launch']).cmd, 'watch');
  assert.equal(cli.parseCliArgs(['install', '--force-mac-asar']).cmd, 'install');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-pr43-watch-dup-'));
  const { spawn } = require('node:child_process');
  const holder = spawn(process.execPath, ['-e', 'setInterval(()=>{}, 60000)'], { stdio: 'ignore' });
  t.after(() => {
    try { holder.kill(); } catch {}
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });
  const stateDir = path.join(tmpDir, 'state');
  fs.mkdirSync(stateDir, { recursive: true });
  // 写入另一存活进程的同构建 watch.pid + watch-meta.json，验证重复 watch 自动退出且不启动第二实例
  const curBuildId = cli.getWatchBundleBuildId();
  fs.writeFileSync(cli.getWatchPidPath(stateDir), JSON.stringify({
    pid: holder.pid,
    script: path.resolve(__filename).replace('meter-macos-watch.test.js', 'cli.js'),
    version: require('../package.json').version,
    repo: require('../lib/meter-collector').OFFICIAL_REPO,
    buildId: curBuildId
  }));
  fs.writeFileSync(cli.getWatchMetaPath(stateDir), JSON.stringify({
    pid: holder.pid,
    buildId: curBuildId
  }));
  const dupRes = await cli.runWatchDaemon({
    stateDir,
    silent: true,
    handleSignals: false,
    expectedBuildId: curBuildId,
    requireWatchMeta: false,
    watchScript: path.resolve(__filename).replace('meter-macos-watch.test.js', 'cli.js')
  });
  try { holder.kill(); } catch {}
  assert.equal(dupRes.alreadyRunning, true);
  assert.equal(dupRes.pid, holder.pid);

  // 8. 同机并存 Antigravity IDE/agy 共享 daemon_hub 但目标桌面端未运行时，cmdLive 不误报运行中而是正常冷启动桌面端
  {
    let desktopRunning = false;
    let launchedTarget = null;
    const res = await cli.cmdLive(null, {}, {
      silent: true,
      env: {},
      launchPollMs: 5,
      launchTimeoutMs: 500,
      _hostTarget: specialTarget,
      _isHostRunning: async () => desktopRunning,
      _isPortFree: async () => true,
      _launchHost: async (tTarget, p) => {
        launchedTarget = { execPath: tTarget.execPath, port: p };
        desktopRunning = true;
      },
      _queryLiveWindow: async () => (
        desktopRunning
          ? { running: true, cdpEnabled: true, pageFound: true, cdpPort: 58321, origin: 'http://127.0.0.1:61018', origins: ['http://127.0.0.1:61018'] }
          : { running: true, cdpEnabled: false, pageFound: false, discoverySource: 'daemon_hub', origins: ['https://127.0.0.1:59348'] }
      ),
      _ensureBridge: async () => ({ ready: true, backendSource: 'live-host', liveInfo: { port: 59018, token: 't', origins: ['http://127.0.0.1:61018'] } }),
      _hotInject: async () => ({ ok: true, injectedCount: 1, windowCount: 1 })
    });
    assert.equal(res.action, 'launched');
    assert.equal(launchedTarget?.execPath, specialTarget.execPath);
  }
});

test('PR #129: macOS 红灯关窗驻留 Dock 场景 — 零窗口不误报 CDP 未开、watch/live-host 待命重注、唤醒激活与 Cmd+Q 清理退出', async (t) => {
  const liveHost = require('../lib/live-host');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-macos-dock-close-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const daemonDir = path.join(tmpDir, 'daemon');
  const appSupportDir = path.join(tmpDir, 'AppSupport');
  const stateDir = path.join(tmpDir, 'state');
  fs.mkdirSync(daemonDir, { recursive: true });
  fs.mkdirSync(path.join(appSupportDir, 'Antigravity'), { recursive: true });
  fs.mkdirSync(stateDir, { recursive: true });

  // 1. 模拟点击 Mac 红色关闭按钮后：CDP 端口仍存活但 pages 为空，同时语言服务 hub 仍存活
  const mock = createMockCdpServer();
  await new Promise(r => mock.server.listen(0, '127.0.0.1', r));
  t.after(() => mock.close());
  const cdpPort = mock.server.address().port;
  mock.state.pages = [];

  fs.writeFileSync(path.join(appSupportDir, 'Antigravity', 'DevToolsActivePort'), `${cdpPort}\n/devtools/browser/mock\n`, 'utf8');
  fs.writeFileSync(path.join(daemonDir, 'hub_dock.json'), JSON.stringify({
    pid: process.pid,
    httpsPort: 56991,
    csrfToken: 'mock-dock-csrf'
  }), 'utf8');

  const dockSnap = await cli.queryLiveWindow({
    appDataDir: appSupportDir,
    daemonDir,
    stateDir,
    includeCandidatePorts: false
  });
  assert.equal(dockSnap.running, true);
  assert.equal(dockSnap.cdpEnabled, true, 'Mac 零窗口驻留 Dock 时绝不能误判为 cdpEnabled: false');
  assert.equal(dockSnap.cdpPort, cdpPort);
  assert.equal(dockSnap.pageFound, false);
  assert.equal(dockSnap.windowCount, 0);
  assert.equal(dockSnap.reason, 'no_page_targets');

  // 2. watch 守护：初次挂载 -> 红灯关窗连续 5 轮零窗口(>maxConsecutiveMisses)不退出 -> Dock 重开自动重注 -> Cmd+Q 退出
  const { spawn } = require('node:child_process');
  const dummyLiveHost = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 15000)'], { stdio: 'ignore' });
  t.after(() => { try { dummyLiveHost.kill('SIGKILL'); } catch {} });

  const pkgVer = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8')).version;
  let step = 0;
  let watchInjections = 0;
  fs.writeFileSync(path.join(stateDir, '.live-session.json'), JSON.stringify({
    pid: dummyLiveHost.pid,
    port: 60037,
    token: 'tok-dock',
    version: pkgVer,
    origins: ['https://127.0.0.1:56991']
  }));

  const watchRes = await cli.runWatchDaemon({
    stateDir,
    silent: true,
    handleSignals: false,
    pollIntervalMs: 5,
    startupPollMs: 5,
    maxConsecutiveMisses: 2,
    maxCycles: 20,
    _discoverWindow: async () => {
      step++;
      if (step === 1) {
        return { running: true, cdpEnabled: true, cdpPort, pageFound: true, active: false, origin: 'https://127.0.0.1:56991', origins: ['https://127.0.0.1:56991'] };
      }
      if (step >= 2 && step <= 6) {
        return dockSnap;
      }
      if (step === 7) {
        return { running: true, cdpEnabled: true, cdpPort, pageFound: true, active: false, origin: 'https://127.0.0.1:56991', origins: ['https://127.0.0.1:56991'] };
      }
      if (step === 8) {
        return {
          running: true,
          cdpEnabled: true,
          cdpPort,
          pageFound: true,
          active: true,
          version: pkgVer,
          origin: 'https://127.0.0.1:56991',
          origins: ['https://127.0.0.1:56991'],
          liveBridgeAttached: { backendSource: 'live-host', version: pkgVer }
        };
      }
      return { running: false, cdpEnabled: false, pageFound: false, origins: [] };
    },
    _ensureBridge: async () => ({
      ready: true,
      reused: true,
      backendSource: 'live-host',
      backendVersion: pkgVer,
      liveInfo: { pid: dummyLiveHost.pid, port: 60037, token: 'tok-dock', version: pkgVer, origins: ['https://127.0.0.1:56991'] }
    }),
    _hotInject: async () => {
      watchInjections++;
      return { ok: true, injectedCount: 1, windowCount: 1, backendVersion: pkgVer, backendSource: 'live-host' };
    },
    _hotDispose: async () => true
  });

  assert.equal(watchRes.ok, true);
  assert.equal(watchRes.cdpPromptCount, 0, '零窗口驻留期间不得误报未开启 CDP');
  assert.equal(watchInjections, 2, '初次打开与从 Dock 重开新窗口均必须完成自动挂载');
  assert.equal(watchRes.exitReason, 'window_closed', 'Cmd+Q 彻底退出客户端后 watch 应正常收尾退出');

  // 3. 单次 node cli.js live 在 Mac Dock 零窗口驻留态自动唤醒主窗口并挂载（无需重启）
  {
    const macTarget = {
      platform: 'darwin',
      asarPath: '/Applications/Antigravity.app/Contents/Resources/app.asar',
      appBundlePath: '/Applications/Antigravity.app',
      execPath: '/Applications/Antigravity.app/Contents/MacOS/Antigravity'
    };
    let windowActivated = false;
    let activateCalls = 0;
    let quitCalls = 0;
    let launchCalls = 0;

    const liveRes = await cli.cmdLive(null, {}, {
      silent: true,
      platform: 'darwin',
      pageReadyTimeoutMs: 10,
      launchPollMs: 5,
      launchTimeoutMs: 300,
      _hostTarget: macTarget,
      _activateHost: async (target) => {
        assert.equal(target.appBundlePath, '/Applications/Antigravity.app');
        activateCalls++;
        windowActivated = true;
      },
      _quitHost: async () => { quitCalls++; },
      _launchHost: async () => { launchCalls++; },
      _queryLiveWindow: async () => (
        windowActivated
          ? { running: true, cdpEnabled: true, cdpPort, pageFound: true, origin: 'https://127.0.0.1:56991', origins: ['https://127.0.0.1:56991'] }
          : dockSnap
      ),
      _ensureBridge: async () => ({ ready: true, backendSource: 'live-host', liveInfo: { port: 60037, token: 'tok-dock' } }),
      _hotInject: async () => ({ ok: true, injectedCount: 1, windowCount: 1 })
    });
    assert.equal(liveRes.ok, true);
    assert.equal(liveRes.action, 'activated');
    assert.equal(activateCalls, 1, '应通过 macOS open -a 唤醒驻留 Dock 的宿主窗口');
    assert.equal(quitCalls, 0, '已有 CDP 端口驻留时绝不能退出重启宿主');
    assert.equal(launchCalls, 0, '已有 CDP 端口驻留时绝不能重复冷启动');
  }

  // 4. live-host 零窗口识别与重开自动补注，且与 watch 互斥
  {
    const cdpEmpty = await liveHost.inspectLiveCdpState({ appDataDir: appSupportDir, includeCandidatePorts: false });
    assert.equal(cdpEmpty.cdpPortAlive, true);
    assert.equal(cdpEmpty.port, cdpPort);
    assert.equal(cdpEmpty.pages.length, 0);

    const verifiedPageMap = new Map();
    const liveInfo = { port: 60037, token: 'tok-dock', version: pkgVer, backendSource: 'live-host', origins: ['https://127.0.0.1:56991'] };
    const reopenedState = {
      cdpPortAlive: true,
      port: cdpPort,
      pages: [{ id: 'reopened-win-1', type: 'page', url: 'https://127.0.0.1:56991/c/new', webSocketDebuggerUrl: `ws://127.0.0.1:${cdpPort}/devtools/page/reopened-win-1` }],
      origins: ['https://127.0.0.1:56991']
    };

    // 4a. watch 守护存活时，live-host 让出注入权
    fs.writeFileSync(cli.getWatchPidPath(stateDir), JSON.stringify({ pid: process.ppid }), 'utf8');
    const skipped = await liveHost.reinjectMissingCdpPagesIfNeeded(reopenedState, liveInfo, {
      stateDir,
      verifiedPageMap,
      _createCdpClient: async () => { throw new Error('watch 存活时不应触发 live-host 探测'); },
      _hotInject: async () => { throw new Error('watch 存活时不应触发 live-host 注入'); }
    });
    assert.equal(skipped.skippedReason, 'watch_active');
    assert.equal(skipped.reinjected, false);

    // 4b. 移除 watch.pid 后，未挂载新窗口自动补注，已挂载且在缓存窗口内不再重复注入
    fs.unlinkSync(cli.getWatchPidPath(stateDir));
    let reinjectCalls = 0;
    const reinjected = await liveHost.reinjectMissingCdpPagesIfNeeded(reopenedState, liveInfo, {
      stateDir,
      verifiedPageMap,
      _createCdpClient: async () => ({
        evaluateValue: async () => false,
        close: () => {}
      }),
      _hotInject: async (opts) => {
        reinjectCalls++;
        assert.equal(opts.source, 'live-host-reopen');
        assert.equal(opts.port, cdpPort);
        return { ok: true, injectedCount: 1, windowCount: 1 };
      }
    });
    assert.equal(reinjected.reinjected, true);
    assert.equal(reinjectCalls, 1);

    const cachedSkip = await liveHost.reinjectMissingCdpPagesIfNeeded(reopenedState, liveInfo, {
      stateDir,
      verifiedPageMap,
      _createCdpClient: async () => { throw new Error('验证缓存期内不应重复探测'); },
      _hotInject: async () => { throw new Error('已验证页面不应重复注入'); }
    });
    assert.equal(cachedSkip.checked, 0);
    assert.equal(cachedSkip.reinjected, false);
  }
});

test('Issue #161 (1): 中文 locale 下 macOS ps 同步/异步进程检测强制 LC_ALL=C、支持含空格路径并打通 live --relaunch 挂载', async (t) => {
  const Module = require('node:module');
  const childProcess = require('node:child_process');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-mac-locale-ps-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const targetAppExec = '/Applications/Antigravity IDE.app/Contents/MacOS/Antigravity IDE';
  const targetLsPath = '/Applications/Google Antigravity.app/Contents/Resources/bin/language_server';
  const fakePsScript = path.join(tmpDir, 'mock-ps.js');
  const stateFlagPath = path.join(tmpDir, 'host-alive.flag');
  fs.writeFileSync(stateFlagPath, '1', 'utf8');

  // 真实子进程脚本：校验从父进程实际传递进来的 process.env.LC_ALL
  fs.writeFileSync(fakePsScript, `
const fs = require('node:fs');
const lcAll = process.env.LC_ALL || '';
const isCLocale = lcAll === 'C' || lcAll === 'POSIX';
const hostAlive = fs.existsSync(${JSON.stringify(stateFlagPath)});
const dateText = isCLocale ? 'Fri Dec  4 14:23:44 2026' : '五 12月/ 4 14:23:44 2026';
const rows = [];
if (hostAlive) {
  rows.push(' 43210 ' + dateText + ' ' + ${JSON.stringify(targetAppExec)});
}
rows.push(' 43211 ' + dateText + ' ' + ${JSON.stringify(targetLsPath)});
rows.push(' 43212 ' + dateText + ' /Applications/Other App.app/Contents/MacOS/language_server');
process.stdout.write(rows.join('\\n') + '\\n');
`, 'utf8');

  // 1. 对照证明：在中文 locale 且未传 LC_ALL=C 时，子进程输出中文日期，现有 parsePsOutput 解析为 0 条
  const rawChineseOut = childProcess.execFileSync(process.execPath, [fakePsScript, '-ax', '-o', 'pid=,lstart=,comm='], {
    encoding: 'utf8',
    env: { ...process.env, LANG: 'zh_CN.UTF-8', LC_ALL: 'zh_CN.UTF-8', LC_TIME: 'zh_CN.UTF-8' }
  });
  assert.match(rawChineseOut, /五 12月\/ 4 14:23:44 2026/);
  const { parsePsOutput } = require('../lib/macos-binary-utils');
  assert.equal(parsePsOutput(rawChineseOut).length, 0, '未设置 LC_ALL=C 时中文 lstart 会导致解析失败');

  // 2. 通过真实子进程分别检验 listMacProcessesSync 与 listMacProcessesAsync 的实际 env（只修一处必败）
  const origPlatformDesc = Object.getOwnPropertyDescriptor(process, 'platform');
  const origEnv = {
    LANG: process.env.LANG,
    LC_ALL: process.env.LC_ALL,
    LC_TIME: process.env.LC_TIME,
    AG_METER_TEST_MODE: process.env.AG_METER_TEST_MODE,
    NODE_ENV: process.env.NODE_ENV
  };
  const origLoad = Module._load;
  const macUtilsPath = require.resolve('../lib/macos-binary-utils');
  const origMacUtilsCache = require.cache[macUtilsPath];

  const syncCaptured = [];
  const asyncCaptured = [];
  const proxiedCp = {
    ...childProcess,
    execFileSync(cmd, args, opts) {
      if (cmd === 'ps') {
        syncCaptured.push({ cmd, args: [...args], lcAll: opts?.env?.LC_ALL });
        return childProcess.execFileSync(process.execPath, [fakePsScript, ...args], opts);
      }
      return childProcess.execFileSync(cmd, args, opts);
    },
    execFile(cmd, args, opts, cb) {
      if (cmd === 'ps') {
        const callback = typeof opts === 'function' ? opts : cb;
        const execOpts = typeof opts === 'function' ? undefined : opts;
        asyncCaptured.push({ cmd, args: [...args], lcAll: execOpts?.env?.LC_ALL });
        return childProcess.execFile(process.execPath, [fakePsScript, ...args], execOpts, callback);
      }
      return childProcess.execFile(cmd, args, opts, cb);
    }
  };

  try {
    process.env.LANG = 'zh_CN.UTF-8';
    process.env.LC_ALL = 'zh_CN.UTF-8';
    process.env.LC_TIME = 'zh_CN.UTF-8';
    Object.defineProperty(process, 'platform', { value: 'darwin', configurable: true });
    delete require.cache[macUtilsPath];
    Module._load = function (request, parent, isMain) {
      if ((request === 'child_process' || request === 'node:child_process') && parent?.filename === macUtilsPath) {
        return proxiedCp;
      }
      return origLoad.apply(this, arguments);
    };

    const macUtils = require('../lib/macos-binary-utils');
    const syncProcs = macUtils.listMacProcessesSync();
    const asyncProcs = await macUtils.listMacProcessesAsync();

    assert.equal(syncCaptured.length, 1, '同步路径必须调用一次 ps');
    assert.equal(syncCaptured[0].lcAll, 'C', 'listMacProcessesSync 必须向子进程传入 LC_ALL=C');
    assert.equal(asyncCaptured.length, 1, '异步路径必须调用一次 ps');
    assert.equal(asyncCaptured[0].lcAll, 'C', 'listMacProcessesAsync 必须向子进程传入 LC_ALL=C');

    for (const [label, list] of [['sync', syncProcs], ['async', asyncProcs]]) {
      assert.equal(list.length, 3, `${label} 路径应解析出全部 3 条进程`);
      const appProc = list.find(p => p.pid === 43210);
      assert.ok(appProc, `${label} 路径必须识别目标 Antigravity PID 43210`);
      assert.equal(appProc.path, targetAppExec, `${label} 路径必须完整保留含空格可执行路径`);
      assert.equal(appProc.startTimeMs, Date.parse('Fri Dec  4 14:23:44 2026'), `${label} 路径必须保留有效启动时间戳`);

      const lsProc = list.find(p => p.pid === 43211);
      assert.ok(lsProc && macUtils.isExactMacLanguageServerProcess(lsProc.path), `${label} 路径必须精确匹配目标 language_server`);
      const otherProc = list.find(p => p.pid === 43212);
      assert.ok(otherProc && !macUtils.isExactMacLanguageServerProcess(otherProc.path), `${label} 路径不得误匹配第三方同名 language_server`);
    }

    // 3. 验证 cli.isAntigravityHostRunning 与 cmdLive --relaunch 在中文 locale + 含空格路径下完成挂载
    delete process.env.AG_METER_TEST_MODE;
    delete process.env.NODE_ENV;
    const targetObj = {
      platform: 'darwin',
      asarPath: '/Applications/Antigravity IDE.app/Contents/Resources/app.asar',
      appBundlePath: '/Applications/Antigravity IDE.app',
      execPath: targetAppExec
    };
    const runningBefore = await cli.isAntigravityHostRunning(targetObj.asarPath, { _hostTarget: targetObj });
    assert.equal(runningBefore, true, '中文 locale 下 isAntigravityHostRunning 必须准确识别正在运行且路径含空格的目标客户端');

    let quitCount = 0;
    let launchCount = 0;
    let relaunched = false;
    let launchedTarget = null;
    const liveRes = await cli.cmdLive(targetObj.asarPath, { port: 59421 }, {
      relaunch: true,
      autoRecover: false,
      silent: true,
      env: {},
      _hostTarget: targetObj,
      _isPortFree: async () => true,
      _queryLiveWindow: async () => (
        relaunched
          ? { running: true, cdpEnabled: true, cdpPort: 59421, pageFound: true, origin: 'https://127.0.0.1:56111', origins: ['https://127.0.0.1:56111'] }
          : { running: false, cdpEnabled: false, pageFound: false }
      ),
      _quitHost: async () => {
        quitCount++;
        try { fs.unlinkSync(stateFlagPath); } catch {}
      },
      _launchHost: async (target, port) => {
        launchCount++;
        launchedTarget = { target, port };
        fs.writeFileSync(stateFlagPath, '1', 'utf8');
        relaunched = true;
      },
      _ensureBridge: async () => ({ ready: true, backendSource: 'live-host', backendVersion: '0.9.9', liveInfo: { port: 60421, token: 'tok-live-mac' } }),
      _hotInject: async () => ({ ok: true, injectedCount: 1, windowCount: 1, backendSource: 'live-host', backendVersion: '0.9.9' }),
      _injectRuntimeI18n: async () => ({ ok: true, injectedCount: 0, skippedCount: 0, targetCount: 0 })
    });
    assert.equal(liveRes.ok, true);
    assert.equal(liveRes.action, 'relaunched', 'live --relaunch 应识别原进程、优雅退出并带 CDP 端口重开挂载');
    assert.equal(quitCount, 1);
    assert.equal(launchCount, 1);
    assert.equal(launchedTarget?.target?.execPath, targetAppExec);
    assert.equal(launchedTarget?.port, 59421);
  } finally {
    Module._load = origLoad;
    if (origPlatformDesc) Object.defineProperty(process, 'platform', origPlatformDesc);
    for (const [k, v] of Object.entries(origEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    if (origMacUtilsCache) require.cache[macUtilsPath] = origMacUtilsCache;
    else delete require.cache[macUtilsPath];
  }

  // 4. 在真实 macOS 环境（本地真机或 macOS CI）下再执行一次真实 /bin/ps 中文 locale 校验
  if (process.platform === 'darwin') {
    const prevLang = process.env.LANG;
    const prevLcAll = process.env.LC_ALL;
    const prevLcTime = process.env.LC_TIME;
    try {
      process.env.LANG = 'zh_CN.UTF-8';
      process.env.LC_ALL = 'zh_CN.UTF-8';
      process.env.LC_TIME = 'zh_CN.UTF-8';
      const realMacUtils = require('../lib/macos-binary-utils');
      const realSync = realMacUtils.listMacProcessesSync();
      const realAsync = await realMacUtils.listMacProcessesAsync();
      assert.ok(realSync.some(p => p.pid === process.pid && Number.isFinite(p.startTimeMs)), '真实 macOS 中文 locale 下同步 ps 必须识别当前进程 PID');
      assert.ok(realAsync.some(p => p.pid === process.pid && Number.isFinite(p.startTimeMs)), '真实 macOS 中文 locale 下异步 ps 必须识别当前进程 PID');
    } finally {
      if (prevLang === undefined) delete process.env.LANG; else process.env.LANG = prevLang;
      if (prevLcAll === undefined) delete process.env.LC_ALL; else process.env.LC_ALL = prevLcAll;
      if (prevLcTime === undefined) delete process.env.LC_TIME; else process.env.LC_TIME = prevLcTime;
    }
  }
});

test('Issue #161 (2A): live-host 动态 restartHost 能力声明、无 watcher/离线降级、自动切号守卫、失败回滚与旧版免重启路径', async (t) => {
  const liveHost = require('../lib/live-host');
  const { createAccountsManager } = require('../lib/meter-accounts');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-live-restart-cap-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const origin = 'https://127.0.0.1:56995';
  const secret = 'tok-live-restart-test';

  function invokeHandler(handler, route, body = {}) {
    return new Promise((resolve, reject) => {
      const chunks = [];
      const res = {
        statusCode: 200,
        headers: {},
        setHeader(k, v) { this.headers[k] = v; },
        writeHead(code, hdrs = {}) { this.statusCode = code; Object.assign(this.headers, hdrs); },
        end(data) {
          if (data) chunks.push(Buffer.from(String(data)));
          const raw = Buffer.concat(chunks).toString('utf8');
          let json = null;
          try { json = raw ? JSON.parse(raw) : null; } catch { }
          resolve({ statusCode: this.statusCode, raw, json });
        },
        once() {}
      };
      const req = new (require('node:events').EventEmitter)();
      req.method = 'POST';
      req.url = route;
      req.headers = { origin, 'x-ag-context-token': secret };
      req.destroy = () => {};
      Promise.resolve(handler(req, res)).catch(reject);
      process.nextTick(() => {
        req.emit('data', Buffer.from(JSON.stringify(body)));
        req.emit('end');
      });
    });
  }

  // 1. 静态 LIVE_CAPABILITIES 默认仍为 false；无重启执行方时 /runtime-info 与 /restart-host 均保持关闭
  assert.equal(liveHost.LIVE_CAPABILITIES.restartHost, false, '无外部 watcher 时默认静态能力不得声明 restartHost');
  const noWatcherHandler = liveHost.createLiveRequestHandler({
    api: { origin, origins: [origin] },
    secret,
    getAllowedOrigins: () => [origin]
  });
  const rtOff = await invokeHandler(noWatcherHandler, '/runtime-info');
  assert.equal(rtOff.json.ok, true);
  assert.equal(rtOff.json.capabilities.restartHost, false);
  const restartOff = await invokeHandler(noWatcherHandler, '/restart-host');
  assert.equal(restartOff.json.ok, true);
  assert.equal(restartOff.json.supported, false);
  assert.equal(restartOff.json.reason, 'live_mode_cannot_auto_restart');

  // 2. 绑定存活 watchControl 时动态开放 restartHost；watcher 离线后立即降级为 false
  let watchAlive = true;
  let restartPayloads = [];
  const withWatcherHandler = liveHost.createLiveRequestHandler({
    api: { origin, origins: [origin] },
    secret,
    cdpPort: 59501,
    getAllowedOrigins: () => [origin],
    isHostRestartSupported: () => watchAlive,
    requestHostRestart: async (payload) => {
      restartPayloads.push(payload);
      return { ok: true, supported: true, accepted: true, requestId: 'wr_test_1', port: 59501 };
    },
    getOpenWindowCount: () => 1,
    resolveHostVersion: () => '2.38.0'
  });

  const rtOn = await invokeHandler(withWatcherHandler, '/runtime-info');
  assert.equal(rtOn.json.capabilities.restartHost, true, '存活 watcher 绑定时 /runtime-info 应声明 restartHost: true');
  const restartOn = await invokeHandler(withWatcherHandler, '/restart-host', { trigger: 'manual_switch', reason: 'account_switch' });
  assert.equal(restartOn.json.ok, true);
  assert.equal(restartOn.json.supported, true);
  assert.equal(restartOn.json.accepted, true);
  assert.equal(restartPayloads.length, 1);
  assert.equal(restartPayloads[0].preferredCdpPort, 59501);

  // watcher 离线立即降级
  watchAlive = false;
  const rtDegraded = await invokeHandler(withWatcherHandler, '/runtime-info');
  assert.equal(rtDegraded.json.capabilities.restartHost, false, 'watcher 进程离线后 restartHost 必须立即降级为 false');
  const restartDegraded = await invokeHandler(withWatcherHandler, '/restart-host');
  assert.equal(restartDegraded.json.supported, false);
  assert.equal(restartDegraded.json.reason, 'live_mode_cannot_auto_restart');

  // 3. 验证真实 loopback watchControlClient 存活性检测与 token 鉴权
  const ctrlReceived = [];
  const ctrlSrv = await cli.startWatchRestartControlServer((payload) => {
    ctrlReceived.push(payload);
    return { ok: true, supported: true, accepted: true, requestId: 'wr_loopback_1' };
  });
  t.after(() => ctrlSrv.close());

  let fakePidAlive = true;
  const ctrlClient = liveHost.createWatchRestartClient({
    controlUrl: ctrlSrv.url,
    controlToken: ctrlSrv.token,
    watchPid: process.pid,
    watchMode: 'persistent',
    isPidAlive: () => fakePidAlive
  });
  assert.equal(ctrlClient.isAvailable(), true);
  const ctrlRes = await ctrlClient.requestRestart({ trigger: 'auto_switch', preferredCdpPort: 59501 });
  assert.equal(ctrlRes.ok, true);
  assert.equal(ctrlRes.accepted, true);
  assert.equal(ctrlReceived.length, 1);
  assert.equal(ctrlReceived[0].watchMode, 'persistent');

  fakePidAlive = false;
  assert.equal(ctrlClient.isAvailable(), false);
  const deadRes = await ctrlClient.requestRestart({ trigger: 'auto_switch' });
  assert.equal(deadRes.ok, false);
  assert.equal(deadRes.supported, false);
  assert.equal(deadRes.reason, 'live_mode_cannot_auto_restart');

  // 4. 验证自动切号在 live-host 守卫逻辑：生成中 / 草稿 / 多窗 / 无重启执行方 / 失败回滚防循环 / 旧版 <2.34.0 免重启
  const appliedHistory = [];
  let currentCred = { email: 'a@example.com', accessToken: 'tok-a', refreshToken: 'ref-a', expiresAt: Date.now() + 3600_000 };
  const mockCredStore = {
    captureSnapshot: () => ({ ...currentCred }),
    restoreSnapshot: (snap) => { currentCred = { ...snap }; return { ok: true }; },
    applyCredential: (c) => {
      currentCred = { ...c };
      appliedHistory.push(c.email);
      return { ok: true };
    },
    readCurrentActive: () => ({ ...currentCred })
  };
  let lsRestartCount = 0;
  let activeHostEmail = 'a@example.com';
  const mgr = createAccountsManager({
    stateDir: tmpDir,
    credentialStore: mockCredStore,
    restartLanguageServers: async () => {
      lsRestartCount++;
      activeHostEmail = currentCred.email;
      return { ok: true };
    },
    getHostUserStatus: async () => ({ email: activeHostEmail }),
    refreshTokenFn: async (rec) => ({
      ok: true,
      accessToken: 'fresh-' + rec.email,
      refreshToken: rec.credential.refreshToken,
      expiresAt: Date.now() + 3600_000,
      idToken: ''
    })
  });

  const buildQuotaSnap = (mainFrac) => ({
    pools: [
      {
        poolKey: 'shared_gemini_main',
        title: 'Gemini 4 Hydrogen / 3.8 Flash',
        remainingFraction: mainFrac,
        percentText: `${Number((mainFrac * 100).toFixed(1))}%`,
        primaryBucket: { windowKey: '5h', windowShort: '5h', remainingFraction: mainFrac },
        buckets: [
          { bucketId: 'b5h', windowKey: '5h', windowShort: '5h', remainingFraction: mainFrac },
          { bucketId: 'b7d', windowKey: 'weekly', windowShort: '7d', remainingFraction: 0.92 }
        ]
      }
    ]
  });
  const lowSnap = buildQuotaSnap(0.05);
  const highSnap = buildQuotaSnap(0.92);

  const storeFile = path.join(tmpDir, 'accounts_v1.json');
  fs.writeFileSync(storeFile, JSON.stringify({
    version: 3,
    activeAccountEmail: 'a@example.com',
    accounts: {
      'a@example.com': { email: 'a@example.com', name: 'A', credential: { accessToken: 'tok-a', refreshToken: 'ref-a', expiresAt: Date.now() + 3600_000 }, quotaSnapshot: lowSnap, lastQuotaUpdatedAtMs: Date.now() },
      'b@example.com': { email: 'b@example.com', name: 'B', credential: { accessToken: 'tok-b', refreshToken: 'ref-b', expiresAt: Date.now() + 3600_000 }, quotaSnapshot: highSnap, lastQuotaUpdatedAtMs: Date.now() }
    },
    autoSwitch: {
      enabled: true,
      poolKey: 'shared_gemini_main',
      windowKey: '5h',
      metricMode: 'remaining_pct',
      thresholdPct: 10,
      debounceSec: 0,
      cooldownSec: 60,
      waitUntilIdle: true,
      strategy: 'candidate_order',
      candidates: ['b@example.com']
    },
    autoSwitchStatus: { state: 'watching', lastSwitchAtMs: 0, lastResult: null }
  }, null, 2));

  // 4a. 生成中拦截
  const genBlocked = await mgr.evaluateAutoSwitch({
    activeEmail: 'a@example.com',
    activeSnapshot: lowSnap,
    syncState: 'fresh',
    isGenerating: true,
    requiresClientRestart: true,
    blockedRestartReason: 'generation_in_progress',
    skipCandidateRefresh: true,
    nowMs: Date.now()
  });
  assert.equal(genBlocked.action, 'waiting_idle');
  assert.equal(genBlocked.reason, 'generation_in_progress');
  assert.equal(appliedHistory.length, 0);

  // 4b. 未保存草稿拦截
  const draftBlocked = await mgr.evaluateAutoSwitch({
    activeEmail: 'a@example.com',
    activeSnapshot: lowSnap,
    syncState: 'fresh',
    hasUnsavedDraft: true,
    requiresClientRestart: true,
    blockedRestartReason: 'unsaved_draft_present',
    skipCandidateRefresh: true,
    nowMs: Date.now() + 100
  });
  assert.equal(draftBlocked.action, 'waiting_idle');
  assert.equal(draftBlocked.reason, 'unsaved_draft_present');
  assert.equal(appliedHistory.length, 0);

  // 4c. 无重启执行方（一次性 live 模式）保留 live_mode_cannot_auto_restart
  const noExecBlocked = await mgr.evaluateAutoSwitch({
    activeEmail: 'a@example.com',
    activeSnapshot: lowSnap,
    syncState: 'fresh',
    requiresClientRestart: true,
    blockedRestartReason: 'live_mode_cannot_auto_restart',
    skipCandidateRefresh: true,
    nowMs: Date.now() + 200
  });
  assert.equal(noExecBlocked.action, 'blocked');
  assert.equal(noExecBlocked.reason, 'live_mode_cannot_auto_restart');
  assert.equal(appliedHistory.length, 0);

  // 4d. 受控重启执行方返回失败时，自动回滚凭据并停止自动切号防循环
  const failRes = await mgr.evaluateAutoSwitch({
    activeEmail: 'a@example.com',
    activeSnapshot: lowSnap,
    syncState: 'fresh',
    requiresClientRestart: true,
    skipCandidateRefresh: true,
    nowMs: Date.now() + 300,
    restartClient: async () => ({ ok: false, supported: true, reason: 'host_not_found', error: '未找到目标 Antigravity 客户端安装路径' })
  });
  assert.equal(failRes.action, 'switch_failed_halted');
  assert.match(failRes.error, /未找到目标 Antigravity/);
  assert.equal(currentCred.email, 'a@example.com', '重启失败必须回滚至原账号凭据');
  assert.equal(mgr.getOverviewState().autoSwitch.enabled, false, '重启失败必须停止自动切号避免重启循环');

  // 4e. 旧版本（< 2.34.0）无需客户端重启：直接走语言服务切换并核验生效，零客户端重启调用
  mgr.updateAutoSwitchConfig({ enabled: true });
  let oldVerRestartCalls = 0;
  const oldVerRes = await mgr.evaluateAutoSwitch({
    activeEmail: 'a@example.com',
    activeSnapshot: lowSnap,
    syncState: 'fresh',
    requiresClientRestart: false,
    skipCandidateRefresh: true,
    nowMs: Date.now() + 400,
    restartClient: undefined
  });
  assert.equal(oldVerRes.action, 'switched');
  assert.equal(oldVerRestartCalls, 0);
  assert.equal(lsRestartCount, 1, '旧版本 <2.34.0 应走语言服务重启而非重启客户端');
  assert.equal(currentCred.email, 'b@example.com');

  // 5. 端到端核对 live-host /accounts-overview 与 /accounts-action 路由对 canAutoRestart 与 openWindowCount 的真实传递
  const origStateEnv = process.env.AG_METER_STATE_DIR;
  try {
    process.env.AG_METER_STATE_DIR = tmpDir;
    const ovMultiHandler = liveHost.createLiveRequestHandler({
      api: { origin, origins: [origin] },
      secret,
      getAllowedOrigins: () => [origin],
      isHostRestartSupported: () => true,
      requestHostRestart: async () => ({ ok: true, supported: true, accepted: true }),
      getOpenWindowCount: () => 2,
      resolveHostVersion: () => '2.38.0'
    });
    const ovMultiRes = await invokeHandler(ovMultiHandler, '/accounts-overview', {});
    assert.equal(ovMultiRes.json.openWindowCount, 2, '/accounts-overview 必须透传当前多窗数量供前端切号守卫使用');

    const Module = require('node:module');
    const origLoad = Module._load;
    const capturedDispatchOpts = [];
    const accountsModPath = require.resolve('../lib/meter-accounts');
    const realAccountsMod = require('../lib/meter-accounts');
    Module._load = function (request, parent, isMain) {
      if (request === './meter-accounts' && parent?.filename === require.resolve('../lib/live-host')) {
        return {
          ...realAccountsMod,
          getSharedAccountsManager: () => mgr,
          dispatchAccountsAction: async (_mgr, payload, opts) => {
            capturedDispatchOpts.push({ payload, opts });
            return {
              ok: true,
              restartPending: Boolean(opts.requiresClientRestart),
              canAutoRestart: Boolean(opts.canAutoRestart),
              requiresClientRestart: Boolean(opts.requiresClientRestart),
              hasRestartClientFn: typeof opts.restartClient === 'function'
            };
          }
        };
      }
      return origLoad.apply(this, arguments);
    };
    try {
      // 5a. >=2.34.0 + 有存活 watcher + deferRestart:true -> canAutoRestart:true 且由前端单次接续 /restart-host（不重复调 restartClient）
      const actWithWatch = await invokeHandler(ovMultiHandler, '/accounts-action', { action: 'switch', email: 'b@example.com', deferRestart: true });
      assert.equal(actWithWatch.json.requiresClientRestart, true);
      assert.equal(actWithWatch.json.canAutoRestart, true);
      assert.equal(actWithWatch.json.hasRestartClientFn, false);

      // 5b. >=2.34.0 + 有存活 watcher + deferRestart:false -> 后端直接持唯一 restartClient 回调
      const actDirect = await invokeHandler(ovMultiHandler, '/accounts-action', { action: 'switch', email: 'b@example.com', deferRestart: false });
      assert.equal(actDirect.json.canAutoRestart, true);
      assert.equal(actDirect.json.hasRestartClientFn, true);

      // 5c. >=2.34.0 + 无 watcher -> canAutoRestart:false, hasRestartClientFn:false
      const actNoWatch = await invokeHandler(noWatcherHandler, '/accounts-action', { action: 'switch', email: 'b@example.com', deferRestart: true });
      assert.equal(actNoWatch.json.canAutoRestart, false);
      assert.equal(actNoWatch.json.hasRestartClientFn, false);

      // 5d. 旧版本 <2.34.0 + 有 watcher -> requiresClientRestart:false, canAutoRestart:false, hasRestartClientFn:false
      const oldVerHandler = liveHost.createLiveRequestHandler({
        api: { origin, origins: [origin] },
        secret,
        getAllowedOrigins: () => [origin],
        isHostRestartSupported: () => true,
        requestHostRestart: async () => ({ ok: true, supported: true, accepted: true }),
        resolveHostVersion: () => '2.33.0'
      });
      const actOldVer = await invokeHandler(oldVerHandler, '/accounts-action', { action: 'switch', email: 'b@example.com', deferRestart: false });
      assert.equal(actOldVer.json.requiresClientRestart, false);
      assert.equal(actOldVer.json.canAutoRestart, false);
      assert.equal(actOldVer.json.hasRestartClientFn, false);
    } finally {
      Module._load = origLoad;
    }
  } finally {
    if (origStateEnv === undefined) delete process.env.AG_METER_STATE_DIR;
    else process.env.AG_METER_STATE_DIR = origStateEnv;
  }
});

test('Issue #161 (2B): persistent watch 切号受控重启唯一执行方、双击防重、CDP 重连恢复挂载、app.asar 零改动与用户主动退出隔离', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-persistent-switch-restart-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const stateDir = path.join(tmpDir, 'state');
  const fakeAppBundle = path.join(tmpDir, 'Antigravity IDE.app');
  const fakeAsar = path.join(fakeAppBundle, 'Contents', 'Resources', 'app.asar');
  const fakeExec = path.join(fakeAppBundle, 'Contents', 'MacOS', 'Antigravity IDE');
  fs.mkdirSync(path.dirname(fakeAsar), { recursive: true });
  fs.mkdirSync(path.dirname(fakeExec), { recursive: true });
  fs.writeFileSync(fakeAsar, Buffer.from('immutable-official-signed-asar-payload-v2.38.0'));
  fs.writeFileSync(fakeExec, '#!/bin/sh\n');
  const asarShaBefore = crypto.createHash('sha256').update(fs.readFileSync(fakeAsar)).digest('hex');

  const pkgVer = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8')).version;
  const targetObj = {
    platform: 'darwin',
    asarPath: fakeAsar,
    appBundlePath: fakeAppBundle,
    execPath: fakeExec
  };

  let hostPhase = 'running_v1'; // running_v1 -> quitting -> running_v2 -> brief_disconnect -> running_v2 -> user_quit
  let currentHostPid = 61001;
  let currentCdpPort = 59601;
  let quitCalls = 0;
  let launchCalls = 0;
  let stopBridgeCalls = 0;
  let injectEvents = [];
  let capturedWatchCtrl = null;
  let seenBridgeWatchCtrl = null;
  let restartReqResult1 = null;
  let restartReqResult2 = null;
  let discoverTicksAfterV2 = 0;
  let userQuitTicks = 0;
  const ac = new AbortController();

  const liveHost = require('../lib/live-host');
  let watchCtrlClient = null;
  let phaseTriggeredRestart = false;

  const watchPromise = cli.runWatchDaemon({
    stateDir,
    customPath: fakeAsar,
    platform: 'darwin',
    env: {},
    persistent: true,
    liveOnly: true,
    silent: true,
    env: {},
    port: currentCdpPort,
    pollIntervalMs: 15,
    startupPollMs: 15,
    launchPollMs: 15,
    launchTimeoutMs: 2000,
    quitPollMs: 10,
    quitTimeoutMs: 1000,
    restartDispatchDelayMs: 0,
    maxConsecutiveMisses: 2,
    maxCycles: 40,
    handleSignals: false,
    signal: ac.signal,
    _hostTarget: targetObj,
    _inspectRecovery: () => ({ state: 'healthy', asarPath: fakeAsar, hostVersion: '2.38.0' }),
    _isPortFree: async () => true,
    _getHostPids: () => (hostPhase === 'running_v1' || hostPhase === 'running_v2') ? [currentHostPid] : [],
    _isHostRunning: async () => (hostPhase === 'running_v1' || hostPhase === 'running_v2'),
    _quitHost: async () => {
      quitCalls++;
      hostPhase = 'quitting';
    },
    _stopLiveBridge: async () => {
      stopBridgeCalls++;
      return { stopped: true, pid: 70000 + stopBridgeCalls };
    },
    _launchHost: async (target, port) => {
      launchCalls++;
      assert.equal(target.execPath, fakeExec, '受控重启必须拉起同一目标客户端路径');
      currentHostPid = 61002;
      currentCdpPort = port;
      hostPhase = 'running_v2';
      return { launchMethod: 'direct_binary', execPath: target.execPath, args: [`--remote-debugging-port=${port}`], pid: currentHostPid };
    },
    onWatchControlReady: (ctrl) => {
      capturedWatchCtrl = ctrl;
      watchCtrlClient = liveHost.createWatchRestartClient({
        controlUrl: ctrl.url,
        controlToken: ctrl.token,
        watchPid: ctrl.pid,
        watchMode: ctrl.mode
      });
    },
    _discoverWindow: async () => {
      if (hostPhase === 'running_v1') {
        return {
          running: true,
          cdpEnabled: true,
          cdpPort: currentCdpPort,
          pageFound: true,
          active: injectEvents.length > 0,
          version: injectEvents.length > 0 ? pkgVer : null,
          origin: 'https://127.0.0.1:56901',
          origins: ['https://127.0.0.1:56901'],
          hasIpcBridge: false
        };
      }
      if (hostPhase === 'running_v2') {
        discoverTicksAfterV2++;
        // 重连恢复挂载后，依次模拟：1 次普通临时断连（不重启）-> 用户主动退出（释放桥接且不重启）
        if (discoverTicksAfterV2 === 3) {
          hostPhase = 'brief_disconnect';
          return { running: false, cdpEnabled: false, pageFound: false };
        }
        if (discoverTicksAfterV2 >= 5) {
          hostPhase = 'user_quit';
          return { running: false, cdpEnabled: false, pageFound: false };
        }
        return {
          running: true,
          cdpEnabled: true,
          cdpPort: currentCdpPort,
          pageFound: true,
          active: injectEvents.length >= 2,
          version: injectEvents.length >= 2 ? pkgVer : null,
          origin: 'https://127.0.0.1:56902',
          origins: ['https://127.0.0.1:56902'],
          hasIpcBridge: false
        };
      }
      if (hostPhase === 'brief_disconnect') {
        hostPhase = 'running_v2';
        return { running: false, cdpEnabled: false, pageFound: false };
      }
      if (hostPhase === 'user_quit') {
        userQuitTicks++;
        if (userQuitTicks >= 4) ac.abort();
        return { running: false, cdpEnabled: false, pageFound: false };
      }
      return { running: false, cdpEnabled: false, pageFound: false };
    },
    _ensureBridge: async (liveSnap, opts) => {
      seenBridgeWatchCtrl = opts.watchControl || null;
      return {
        ready: true,
        backendSource: 'live-host',
        backendVersion: pkgVer,
        liveInfo: {
          port: 60600 + injectEvents.length,
          token: 'tok-bridge',
          version: pkgVer,
          origins: liveSnap.origins,
          capabilities: { ...liveHost.LIVE_CAPABILITIES, restartHost: Boolean(opts.watchControl) }
        }
      };
    },
    _hotInject: async (injectOpts) => {
      injectEvents.push({
        phase: hostPhase,
        pid: currentHostPid,
        port: currentCdpPort,
        restartCap: Boolean(injectOpts.liveInfo?.capabilities?.restartHost)
      });
      // 首次挂载完成后，模拟免改盘切号连续触发 2 次 /restart-host（测试单飞锁防重复重启）
      if (!phaseTriggeredRestart && watchCtrlClient) {
        phaseTriggeredRestart = true;
        restartReqResult1 = await watchCtrlClient.requestRestart({ trigger: 'manual_switch', reason: 'account_switch', preferredCdpPort: currentCdpPort });
        restartReqResult2 = await watchCtrlClient.requestRestart({ trigger: 'manual_switch', reason: 'account_switch', preferredCdpPort: currentCdpPort });
      }
      return { ok: true, injectedCount: 1, windowCount: 1, backendSource: 'live-host', backendVersion: pkgVer };
    },
    _injectRuntimeI18n: async () => ({ ok: true, injectedCount: 1, skippedCount: 0, targetCount: 1 })
  });

  const watchRes = await watchPromise;

  assert.ok(capturedWatchCtrl && capturedWatchCtrl.mode === 'persistent', 'persistent watch 必须暴露受控重启控制通道');
  assert.ok(seenBridgeWatchCtrl && seenBridgeWatchCtrl.pid === process.pid, 'ensureBridge 必须收到当前 watcher 的 watchControl');
  assert.equal(restartReqResult1?.ok, true);
  assert.equal(restartReqResult1?.accepted, true);
  assert.equal(restartReqResult1?.duplicate, undefined);
  assert.equal(restartReqResult2?.ok, true);
  assert.equal(restartReqResult2?.duplicate, true, '并发或重复重启请求必须被单飞锁合并，不触发第二次重启');

  assert.equal(quitCalls, 1, '切号受控重启只允许执行 1 次优雅退出');
  assert.equal(launchCalls, 1, '切号受控重启只允许执行 1 次客户端重启，用户主动退出与临时断连绝不能触发重启');
  assert.equal(watchRes.controlledRestartCount, 1);
  assert.equal(watchRes.controlledRestartHistory.length, 1);
  assert.equal(watchRes.controlledRestartHistory[0].ok, true);
  assert.equal(watchRes.controlledRestartHistory[0].mode, 'persistent');
  assert.deepEqual(watchRes.controlledRestartHistory[0].preRestartPids, [61001]);
  assert.deepEqual(watchRes.controlledRestartHistory[0].postRestartPids, [61002]);
  assert.equal(watchRes.controlledRestartHistory[0].port, 59601);

  assert.ok(injectEvents.length >= 2, '受控重启前后必须分别完成挂载与重连恢复挂载');
  assert.equal(injectEvents[0].pid, 61001);
  assert.equal(injectEvents[1].pid, 61002);
  assert.equal(injectEvents[1].restartCap, true);

  assert.ok(stopBridgeCalls >= 2, '受控重启切换桥接与用户主动退出后均应释放旧 live-host 桥接');
  assert.equal(watchRes.exitReason, 'stopped', 'persistent watch 在用户主动退出客户端后必须保持存活等待，直到收到停止信号');

  const asarShaAfter = crypto.createHash('sha256').update(fs.readFileSync(fakeAsar)).digest('hex');
  assert.equal(asarShaAfter, asarShaBefore, '免改盘受控重启全程绝不能改动 .app 内 app.asar');
});

test('Issue #161 (2C): 受控重启优雅退出超时不强杀不循环、普通 watch 保持主动退出语义、渲染层 live-host 手动切号能力校验', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-watch-restart-guard-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const stateDir = path.join(tmpDir, 'state');
  const fakeAsar = path.join(tmpDir, 'Antigravity.app', 'Contents', 'Resources', 'app.asar');
  fs.mkdirSync(path.dirname(fakeAsar), { recursive: true });
  fs.writeFileSync(fakeAsar, 'asar');
  const targetObj = {
    platform: 'darwin',
    asarPath: fakeAsar,
    appBundlePath: path.join(tmpDir, 'Antigravity.app'),
    execPath: path.join(tmpDir, 'Antigravity.app', 'Contents', 'MacOS', 'Antigravity')
  };

  // 1. 优雅退出超时：记录具体原因 relaunch_quit_timeout，不拉起新进程、不陷入重启循环
  let launchCount = 0;
  let ctrlClient = null;
  let triggered = false;
  const ac = new AbortController();
  const liveHost = require('../lib/live-host');
  const failRes = await cli.runWatchDaemon({
    stateDir,
    customPath: fakeAsar,
    platform: 'darwin',
    env: {},
    persistent: true,
    silent: true,
    env: {},
    pollIntervalMs: 15,
    quitPollMs: 10,
    quitTimeoutMs: 40,
    restartDispatchDelayMs: 0,
    maxCycles: 8,
    handleSignals: false,
    signal: ac.signal,
    _hostTarget: targetObj,
    _inspectRecovery: () => ({ state: 'healthy', asarPath: fakeAsar, hostVersion: '2.38.0' }),
    _isHostRunning: async () => true,
    _quitHost: async () => {},
    _launchHost: async () => { launchCount++; },
    onWatchControlReady: (ctrl) => {
      ctrlClient = liveHost.createWatchRestartClient({
        controlUrl: ctrl.url,
        controlToken: ctrl.token,
        watchPid: ctrl.pid,
        watchMode: ctrl.mode
      });
    },
    _discoverWindow: async () => ({
      running: true,
      cdpEnabled: true,
      cdpPort: 59609,
      pageFound: true,
      active: true,
      version: JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8')).version,
      origin: 'https://127.0.0.1:56909',
      origins: ['https://127.0.0.1:56909'],
      hasIpcBridge: false
    }),
    _ensureBridge: async () => ({ ready: true, backendSource: 'live-host', liveInfo: { port: 60609, token: 'tok' } }),
    _hotInject: async () => {
      if (!triggered && ctrlClient) {
        triggered = true;
        await ctrlClient.requestRestart({ trigger: 'manual_switch', preferredCdpPort: 59609 });
      }
      return { ok: true, injectedCount: 1, windowCount: 1 };
    },
    _injectRuntimeI18n: async () => ({ ok: true, injectedCount: 0, skippedCount: 0, targetCount: 0 })
  });
  assert.equal(launchCount, 0, '优雅退出超时时绝不能重复启动第二个客户端');
  assert.equal(failRes.controlledRestartCount, 0);
  assert.equal(failRes.controlledRestartHistory.length, 1);
  assert.equal(failRes.controlledRestartHistory[0].ok, false);
  assert.equal(failRes.controlledRestartHistory[0].reason, 'relaunch_quit_timeout');

  // 2. 验证 cli.js persistent watch 参数与渲染层 triggerSmoothAccountSwitch / hasLiveRouteCapability 接线
  const cliSrc = fs.readFileSync(path.join(__dirname, '..', 'cli.js'), 'utf8');
  assert.match(cliSrc, /const watchLaunchFlags = resolveWatchLaunchFlags\(/, 'watch 命令须统一通过 resolveWatchLaunchFlags 解耦 --no-launch 与 --relaunch');
  assert.equal(cli.resolveWatchLaunchFlags({ persistent: true, noLaunch: true, relaunch: true }).relaunch, true);
  assert.equal(cli.resolveWatchLaunchFlags({ persistent: true, noLaunch: true, relaunch: true }).autoLaunch, false);

  const rendererSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'main.js'), 'utf8');
  assert.match(rendererSrc, /'\/restart-host':\s*'restartHost'/, 'hasLiveRouteCapability 必须显式映射 /restart-host -> restartHost');
  assert.match(rendererSrc, /const hasLiveRestart = !hasIpcRestart && hasLiveHttpBridge\(\) && hasLiveRouteCapability\('\/restart-host'\)/, '免改盘手动切号仅在 live-host 声明 restartHost 能力时才自动调用 /restart-host');
  assert.match(rendererSrc, /await invokeRestartHostApi\(\)/, '免改盘手动切号接续重启应统一通过 invokeRestartHostApi 触发 /restart-host');

  // 3. 验证 ensureLiveBridgeIfNeeded 不会复用无 restartHost 能力的旧 live-host，且控制令牌只放环境变量不进命令行参数
  const stateDirBridge = path.join(tmpDir, 'bridge-state');
  fs.mkdirSync(stateDirBridge, { recursive: true });
  const oldInfoPath = path.join(stateDirBridge, '.live-session.json');
  const pkgVerNow = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8')).version;
  fs.writeFileSync(oldInfoPath, JSON.stringify({
    pid: process.pid,
    port: 61901,
    token: 'old-live-tok',
    origin: 'https://127.0.0.1:56910',
    origins: ['https://127.0.0.1:56910'],
    cdpPort: 59610,
    version: pkgVerNow,
    hasQuota: true,
    capabilities: ['scan', 'quota', 'rehydrate']
  }));
  let spawnedArgs = null;
  let spawnedEnv = null;
  const bridgeRes = await cli.ensureLiveBridgeIfNeeded({
    running: true,
    pageFound: true,
    cdpPort: 59610,
    origin: 'https://127.0.0.1:56910',
    origins: ['https://127.0.0.1:56910'],
    hasIpcBridge: false
  }, {
    stateDir: stateDirBridge,
    port: 59610,
    watchControl: {
      url: 'http://127.0.0.1:59999/restart-host',
      token: 'secret-watch-ctrl-token-xyz',
      pid: process.pid,
      mode: 'persistent'
    },
    _probeLiveHost: async (cand) => ({
      ok: true,
      backendVersion: pkgVerNow,
      cdpPort: 59610,
      origins: ['https://127.0.0.1:56910'],
      capabilities: cand.token === 'old-live-tok'
        ? { scan: true, quota: true, rehydrate: true, restartHost: false }
        : { scan: true, quota: true, rehydrate: true, restartHost: true }
    }),
    _spawn: (execPath, args, opts) => {
      spawnedArgs = [...args];
      spawnedEnv = { ...(opts?.env || {}) };
      const stampIdx = args.indexOf('--stamp');
      if (stampIdx >= 0 && args[stampIdx + 1]) {
        fs.writeFileSync(args[stampIdx + 1], JSON.stringify({
          pid: process.pid,
          port: 61902,
          token: 'new-live-tok',
          origin: 'https://127.0.0.1:56910',
          origins: ['https://127.0.0.1:56910'],
          cdpPort: 59610,
          watchPid: process.pid,
          watchMode: 'persistent',
          version: pkgVerNow,
          hasQuota: true,
          capabilities: ['scan', 'quota', 'rehydrate', 'restartHost']
        }));
      }
      return { pid: process.pid, unref() {} };
    }
  });
  assert.equal(bridgeRes.ready, true);
  assert.equal(bridgeRes.reused, false, '当 watch 具备受控重启能力时，不得复用 restartHost=false 的旧 live-host');
  assert.equal(spawnedEnv.AG_LIVE_WATCH_CTRL_TOKEN, 'secret-watch-ctrl-token-xyz', 'watch 控制令牌必须经由子进程环境变量传递');
  assert.equal(spawnedArgs.some(a => String(a).includes('secret-watch-ctrl-token-xyz')), false, 'watch 控制令牌严禁出现在命令行 argv 中');
  const persistedStampRaw = fs.readFileSync(oldInfoPath, 'utf8');
  assert.equal(persistedStampRaw.includes('secret-watch-ctrl-token-xyz'), false, 'watch 控制令牌严禁写入 .live-session.json');

  // 4. 非 persistent 普通 watch：受控重启期间不误判为 window_closed；重连恢复后遇到用户主动退出才按 window_closed 清理退出
  const stateDirNormal = path.join(tmpDir, 'normal-watch-state');
  let normalPhase = 'v1'; // v1 -> quitting -> v2 -> user_quit
  let normalQuitCount = 0;
  let normalLaunchCount = 0;
  let normalCtrlClient = null;
  let normalTriggered = false;
  let normalV2Ticks = 0;
  const normalRes = await cli.runWatchDaemon({
    stateDir: stateDirNormal,
    customPath: fakeAsar,
    platform: 'darwin',
    persistent: false,
    silent: true,
    env: {},
    port: 59612,
    pollIntervalMs: 15,
    startupPollMs: 15,
    launchPollMs: 15,
    launchTimeoutMs: 2000,
    quitPollMs: 10,
    quitTimeoutMs: 1000,
    restartDispatchDelayMs: 0,
    maxConsecutiveMisses: 2,
    maxCycles: 30,
    handleSignals: false,
    _hostTarget: targetObj,
    _isPortFree: async () => true,
    _isHostRunning: async () => normalPhase === 'v1' || normalPhase === 'v2',
    _quitHost: async () => { normalQuitCount++; normalPhase = 'quitting'; },
    _stopLiveBridge: async () => ({ stopped: true, pid: 72001 }),
    _launchHost: async (target, port) => {
      normalLaunchCount++;
      normalPhase = 'v2';
      return { launchMethod: 'direct_binary', execPath: target.execPath, args: [`--remote-debugging-port=${port}`], pid: 62002 };
    },
    onWatchControlReady: (ctrl) => {
      normalCtrlClient = liveHost.createWatchRestartClient({
        controlUrl: ctrl.url,
        controlToken: ctrl.token,
        watchPid: ctrl.pid,
        watchMode: ctrl.mode
      });
    },
    _discoverWindow: async () => {
      if (normalPhase === 'v1') {
        return { running: true, cdpEnabled: true, cdpPort: 59612, pageFound: true, active: false, origin: 'https://127.0.0.1:56912', origins: ['https://127.0.0.1:56912'], hasIpcBridge: false };
      }
      if (normalPhase === 'v2') {
        normalV2Ticks++;
        if (normalV2Ticks >= 3) {
          normalPhase = 'user_quit';
          return { running: false, cdpEnabled: false, pageFound: false };
        }
        return { running: true, cdpEnabled: true, cdpPort: 59612, pageFound: true, active: normalV2Ticks > 1, version: normalV2Ticks > 1 ? pkgVerNow : null, origin: 'https://127.0.0.1:56913', origins: ['https://127.0.0.1:56913'], hasIpcBridge: false };
      }
      return { running: false, cdpEnabled: false, pageFound: false };
    },
    _ensureBridge: async () => ({ ready: true, backendSource: 'live-host', backendVersion: pkgVerNow, liveInfo: { port: 60612, token: 'tok-normal' } }),
    _hotInject: async () => {
      if (!normalTriggered && normalCtrlClient) {
        normalTriggered = true;
        await normalCtrlClient.requestRestart({ trigger: 'manual_switch', preferredCdpPort: 59612 });
      }
      return { ok: true, injectedCount: 1, windowCount: 1 };
    },
    _injectRuntimeI18n: async () => ({ ok: true, injectedCount: 0, skippedCount: 0, targetCount: 0 })
  });
  assert.equal(normalQuitCount, 1);
  assert.equal(normalLaunchCount, 1);
  assert.equal(normalRes.controlledRestartCount, 1);
  assert.equal(normalRes.exitReason, 'window_closed', '普通 watch 完成受控重启并恢复后，用户主动退出仍须遵守 window_closed 语义');
});

test('persistent watch with --no-launch --relaunch takes over per host process, isolates from update auto-restart, halts after 2 consecutive failures, and waits >=10s while conversations run', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-watch-relaunch-230-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));
  const hostGuard = require('../lib/host-guard');
  const { computeAsarTargetKey } = require('../lib/asar-engine');
  const fakeAsar = path.join(tmpDir, 'Antigravity.app', 'Contents', 'Resources', 'app.asar');
  fs.mkdirSync(path.dirname(fakeAsar), { recursive: true });
  fs.writeFileSync(fakeAsar, 'fake-asar-v239');

  const targetObj = {
    platform: 'darwin',
    asarPath: fakeAsar,
    appBundlePath: path.join(tmpDir, 'Antigravity.app'),
    execPath: path.join(tmpDir, 'Antigravity.app', 'Contents', 'MacOS', 'Antigravity')
  };

  // 1. CLI 参数解析语义保持不变：--no-launch 与 --relaunch 互相独立
  assert.equal(typeof cli.resolveWatchLaunchFlags, 'function');
  const macFlags = cli.resolveWatchLaunchFlags({ persistent: true, noLaunch: true, relaunch: true });
  assert.equal(macFlags.autoLaunch, false);
  assert.equal(macFlags.relaunch, true);
  assert.equal(macFlags.autoBootstrapHost, true);

  const winGuardFlags = cli.resolveWatchLaunchFlags({ persistent: true, noLaunch: true, relaunch: false });
  assert.equal(winGuardFlags.autoLaunch, false);
  assert.equal(winGuardFlags.relaunch, false);
  assert.equal(winGuardFlags.autoBootstrapHost, false);

  // 2. 20 种语言通知字典均包含 relaunch_stopped
  assert.equal(Array.isArray(hostGuard.SUPPORTED_NOTIFICATION_LANGS), true);
  assert.equal(hostGuard.SUPPORTED_NOTIFICATION_LANGS.length, 21);
  for (const lang of hostGuard.SUPPORTED_NOTIFICATION_LANGS) {
    const entry = hostGuard.GUARD_NOTIFICATION_LOCALES[lang]?.relaunch_stopped;
    assert.ok(entry && typeof entry.title === 'string' && entry.title.trim().length > 0, `${lang} missing relaunch_stopped.title`);
    assert.ok(entry && typeof entry.body === 'string' && entry.body.trim().length > 0, `${lang} missing relaunch_stopped.body`);
  }

  // 2b. inspectHostMainProcessIdentity 解析 macOS ps -ax -o pid=,lstart=,command=（忽略 Helper、读不到启动时间返回 ok:false）
  const macPsSample = [
    '  43101 Wed Dec  9 17:58:12 2026 /Applications/Antigravity.app/Contents/MacOS/Antigravity',
    '  43102 Wed Dec  9 17:58:13 2026 /Applications/Antigravity.app/Contents/Frameworks/Antigravity Helper.app/Contents/MacOS/Antigravity Helper --type=renderer'
  ].join('\n');
  const parsedMacProc = cli.inspectHostMainProcessIdentity('/Applications/Antigravity.app/Contents/Resources/app.asar', {
    platform: 'darwin',
    _execFileSync: () => macPsSample
  });
  assert.equal(parsedMacProc.ok, true);
  assert.equal(parsedMacProc.pid, 43101);
  assert.equal(parsedMacProc.startTime, 'Wed Dec 9 17:58:12 2026');
  assert.equal(parsedMacProc.processKey, '43101:Wed Dec 9 17:58:12 2026');

  const missingStartProc = cli.inspectHostMainProcessIdentity('/Applications/Antigravity.app/Contents/Resources/app.asar', {
    platform: 'darwin',
    _execFileSync: () => '  43101 /Applications/Antigravity.app/Contents/MacOS/Antigravity\n'
  });
  assert.equal(missingStartProc.ok, false);
  assert.equal(missingStartProc.reason, 'missing_start_time');

  // 3. 同一版本下先后两个不同进程都会被接管，同一进程不会接管两次，且不读写更新后自动重启标记
  const stateDir1 = path.join(tmpDir, 'state-two-procs');
  fs.mkdirSync(stateDir1, { recursive: true });
  const targetKey1 = computeAsarTargetKey(fakeAsar);
  // 预先写入“该版本已做过更新后自动重启”的标记 -> 接管仍须正常进行
  hostGuard.markAutoRestartedForVersion(stateDir1, targetKey1, '2.39.0', 'sha-2.39.0');
  assert.equal(hostGuard.hasAutoRestartedForVersion(stateDir1, targetKey1, '2.39.0', 'sha-2.39.0'), true);

  let phase1 = 'stopped';
  let currentProc1 = null;
  let quitPids1 = [];
  let launchCount1 = 0;
  let discoverCalls1 = 0;

  await cli.runWatchDaemon({
    stateDir: stateDir1,
    customPath: fakeAsar,
    platform: 'darwin',
    env: {},
    persistent: true,
    liveOnly: true,
    silent: true,
    autoBootstrapHost: macFlags.autoBootstrapHost,
    autoLaunch: macFlags.autoLaunch,
    relaunch: macFlags.relaunch,
    allowControlledRestart: false,
    selfReloadOnHostChange: false,
    disableFsWatch: true,
    pollIntervalMs: 5,
    startupPollMs: 5,
    launchPollMs: 5,
    launchTimeoutMs: 300,
    quitPollMs: 5,
    quitTimeoutMs: 300,
    maxCycles: 12,
    handleSignals: false,
    _hostTarget: targetObj,
    _resolveTarget: () => fakeAsar,
    _inspectRecovery: () => ({ state: 'unpatched', hostVersion: '2.39.0', asarSha256: 'sha-2.39.0' }),
    _inspectHostProcessIdentity: () => currentProc1 || { ok: false, pid: null, startTime: null, processKey: null, reason: 'not_running' },
    _isInstallerRunning: async () => ({ running: false, uncertain: false }),
    _isPortFree: async () => true,
    _isHostRunning: async () => phase1 === 'running_no_cdp' || phase1 === 'running_cdp',
    _hasActiveConversation: async () => false,
    _quitHost: async () => {
      quitPids1.push(currentProc1?.pid || null);
      phase1 = 'quitting';
    },
    _launchHost: async (_target, port) => {
      launchCount1 += 1;
      phase1 = 'running_cdp';
      currentProc1 = { ok: true, pid: 20000 + launchCount1, startTime: `2026-12-09T10:0${launchCount1}:00Z`, processKey: `${20000 + launchCount1}:2026-12-09T10:0${launchCount1}:00Z` };
      return { launchMethod: 'open_app', pid: currentProc1.pid, port };
    },
    _stopLiveBridge: async () => ({ stopped: true }),
    _ensureBridge: async () => ({ ready: true, backendSource: 'live-host', liveInfo: { port: 61001, token: 'tok' } }),
    _hotInject: async () => ({ ok: true, injectedCount: 1, windowCount: 1 }),
    _injectRuntimeI18n: async () => ({ ok: true, injectedCount: 0, skippedCount: 0, targetCount: 0 }),
    _discoverWindow: async () => {
      discoverCalls1 += 1;
      // 1-2: 客户端未开 -> 不主动启动
      if (discoverCalls1 <= 2) {
        phase1 = 'stopped';
        currentProc1 = null;
        return { running: false, cdpEnabled: false, pageFound: false };
      }
      // 3: 进程 A 无 CDP -> 接管 #1
      if (discoverCalls1 === 3) {
        phase1 = 'running_no_cdp';
        currentProc1 = { ok: true, pid: 11001, startTime: 'Wed Dec  9 10:00:01 2026', processKey: '11001:Wed Dec  9 10:00:01 2026' };
        return { running: true, cdpEnabled: false, pageFound: false };
      }
      // 4-5: 接管 #1 后带 CDP 正常就绪
      if (discoverCalls1 <= 5) {
        return { running: true, cdpEnabled: true, cdpPort: 9222, pageFound: true, active: true, origin: 'https://127.0.0.1:51001', origins: ['https://127.0.0.1:51001'] };
      }
      // 6: 用户退出后从 Dock 重新打开同版本新进程 B -> 接管 #2
      if (discoverCalls1 === 6) {
        phase1 = 'running_no_cdp';
        currentProc1 = { ok: true, pid: 11002, startTime: 'Wed Dec  9 10:05:00 2026', processKey: '11002:Wed Dec  9 10:05:00 2026' };
        return { running: true, cdpEnabled: false, pageFound: false };
      }
      // 7-8: 接管 #2 后带 CDP 正常就绪
      if (discoverCalls1 <= 8) {
        return { running: true, cdpEnabled: true, cdpPort: 9222, pageFound: true, active: true, origin: 'https://127.0.0.1:51002', origins: ['https://127.0.0.1:51002'] };
      }
      // 9+: 同一进程 A 再次出现（相同 PID + 启动时间） -> 绝不能再接管第二次
      phase1 = 'running_no_cdp';
      currentProc1 = { ok: true, pid: 11001, startTime: 'Wed Dec  9 10:00:01 2026', processKey: '11001:Wed Dec  9 10:00:01 2026' };
      return { running: true, cdpEnabled: false, pageFound: false };
    }
  });

  assert.deepEqual(quitPids1, [11001, 11002], 'must take over two distinct processes of the same version and never take over the same process twice');
  assert.equal(launchCount1, 2);

  // 反过来：在干净 stateDir 上执行接管后，不得写入 autoRestartedVersions / autoRestartedShas，更新后自动重启照常进行
  const stateDirIso = path.join(tmpDir, 'state-iso-auto-restart');
  fs.mkdirSync(stateDirIso, { recursive: true });
  const targetKeyIso = computeAsarTargetKey(fakeAsar);
  let isoPhase = 'running_no_cdp';
  let isoProc = { ok: true, pid: 12001, startTime: 'Wed Dec  9 11:00:00 2026', processKey: '12001:Wed Dec  9 11:00:00 2026' };
  let isoLaunched = 0;
  await cli.runWatchDaemon({
    stateDir: stateDirIso,
    customPath: fakeAsar,
    platform: 'darwin',
    env: {},
    persistent: true,
    liveOnly: true,
    silent: true,
    autoBootstrapHost: true,
    autoLaunch: false,
    relaunch: true,
    allowControlledRestart: false,
    selfReloadOnHostChange: false,
    disableFsWatch: true,
    pollIntervalMs: 5,
    launchPollMs: 5,
    launchTimeoutMs: 300,
    quitPollMs: 5,
    quitTimeoutMs: 300,
    maxCycles: 3,
    handleSignals: false,
    _hostTarget: targetObj,
    _resolveTarget: () => fakeAsar,
    _inspectRecovery: () => ({ state: 'unpatched', hostVersion: '2.39.0', asarSha256: 'sha-iso-239' }),
    _inspectHostProcessIdentity: () => isoProc,
    _isInstallerRunning: async () => ({ running: false, uncertain: false }),
    _isPortFree: async () => true,
    _isHostRunning: async () => isoPhase === 'running_no_cdp' || isoPhase === 'running_cdp',
    _hasActiveConversation: async () => false,
    _quitHost: async () => { isoPhase = 'quitting'; },
    _launchHost: async (_target, port) => {
      isoLaunched += 1;
      isoPhase = 'running_cdp';
      isoProc = { ok: true, pid: 12002, startTime: 'Wed Dec  9 11:00:05 2026', processKey: '12002:Wed Dec  9 11:00:05 2026' };
      return { pid: 12002, port };
    },
    _stopLiveBridge: async () => ({ stopped: true }),
    _ensureBridge: async () => ({ ready: true, backendSource: 'live-host', liveInfo: { port: 61002, token: 'tok' } }),
    _hotInject: async () => ({ ok: true, injectedCount: 1, windowCount: 1 }),
    _injectRuntimeI18n: async () => ({ ok: true, injectedCount: 0, skippedCount: 0, targetCount: 0 }),
    _discoverWindow: async () => (isoPhase === 'running_cdp'
      ? { running: true, cdpEnabled: true, cdpPort: 9222, pageFound: true, active: true, origin: 'https://127.0.0.1:51002', origins: ['https://127.0.0.1:51002'] }
      : { running: true, cdpEnabled: false, pageFound: false })
  });
  assert.equal(isoLaunched, 1);
  assert.equal(
    hostGuard.hasAutoRestartedForVersion(stateDirIso, targetKeyIso, '2.39.0', 'sha-iso-239'),
    false,
    'takeover relaunch must never write autoRestartedVersions/autoRestartedShas'
  );
  const autoRestartGate = await cli.checkSafeHostAutoRestartGate({
    stateDir: stateDirIso,
    targetKey: targetKeyIso,
    hostVer: '2.39.0',
    shaKey: 'sha-iso-239',
    autoCycledShas: new Set(),
    hostGuard,
    options: { env: {}, _hasActiveConversation: async () => false }
  });
  assert.equal(autoRestartGate.eligible, true, 'post-update auto restart must remain eligible after takeover relaunch');

  // 4. 读不到启动时间时不重拉
  const stateDirNoStart = path.join(tmpDir, 'state-no-start');
  fs.mkdirSync(stateDirNoStart, { recursive: true });
  let noStartQuits = 0;
  await cli.runWatchDaemon({
    stateDir: stateDirNoStart,
    customPath: fakeAsar,
    platform: 'darwin',
    env: {},
    persistent: true,
    liveOnly: true,
    silent: true,
    autoBootstrapHost: true,
    autoLaunch: false,
    relaunch: true,
    allowControlledRestart: false,
    selfReloadOnHostChange: false,
    disableFsWatch: true,
    pollIntervalMs: 5,
    maxCycles: 3,
    handleSignals: false,
    _hostTarget: targetObj,
    _resolveTarget: () => fakeAsar,
    _inspectRecovery: () => ({ state: 'unpatched', hostVersion: '2.39.0', asarSha256: 'sha-nostart' }),
    _inspectHostProcessIdentity: () => ({ ok: false, pid: 13001, startTime: null, processKey: null, reason: 'missing_start_time' }),
    _isInstallerRunning: async () => ({ running: false, uncertain: false }),
    _isPortFree: async () => true,
    _isHostRunning: async () => true,
    _hasActiveConversation: async () => false,
    _quitHost: async () => { noStartQuits += 1; },
    _launchHost: async () => ({ pid: 13002 }),
    _discoverWindow: async () => ({ running: true, cdpEnabled: false, pageFound: false })
  });
  assert.equal(noStartQuits, 0, 'must not relaunch when host process start time cannot be read');

  // 5. 重开后新进程仍无 CDP 不再对它重拉；连续 2 次失败后停止接管并只发一次通知；用户手动打开带 CDP 客户端后恢复
  const stateDirFail = path.join(tmpDir, 'state-fail2');
  fs.mkdirSync(stateDirFail, { recursive: true });
  let failPhase = 'running_no_cdp';
  let failProc = { ok: true, pid: 14001, startTime: 'Wed Dec  9 12:00:01 2026', processKey: '14001:Wed Dec  9 12:00:01 2026' };
  let failQuits = [];
  let failNotifications = [];
  let failStep = 0;
  let inLaunchWait = false;
  await cli.runWatchDaemon({
    stateDir: stateDirFail,
    customPath: fakeAsar,
    platform: 'darwin',
    env: {},
    persistent: true,
    liveOnly: true,
    silent: true,
    autoBootstrapHost: true,
    autoLaunch: false,
    relaunch: true,
    allowControlledRestart: false,
    selfReloadOnHostChange: false,
    disableFsWatch: true,
    pollIntervalMs: 5,
    launchPollMs: 5,
    launchTimeoutMs: 20,
    quitPollMs: 5,
    quitTimeoutMs: 100,
    maxCycles: 9,
    handleSignals: false,
    _hostTarget: targetObj,
    _resolveTarget: () => fakeAsar,
    _inspectRecovery: () => ({ state: 'unpatched', hostVersion: '2.39.0', asarSha256: 'sha-fail2' }),
    _inspectHostProcessIdentity: () => failProc,
    _isInstallerRunning: async () => ({ running: false, uncertain: false }),
    _isPortFree: async () => true,
    _isHostRunning: async () => failPhase !== 'quitting',
    _hasActiveConversation: async () => false,
    _sendNotification: (payload) => {
      failNotifications.push(payload);
      return { ok: true };
    },
    _quitHost: async () => {
      failQuits.push(failProc.pid);
      failPhase = 'quitting';
    },
    _launchHost: async (_target, port) => {
      const nextPid = failProc.pid + 100;
      failPhase = failQuits.length >= 3 ? 'manual_cdp' : 'no_cdp_after_launch';
      inLaunchWait = true;
      failProc = { ok: true, pid: nextPid, startTime: `Wed Dec  9 12:0${failQuits.length}:10 2026`, processKey: `${nextPid}:Wed Dec  9 12:0${failQuits.length}:10 2026` };
      return { pid: nextPid, port };
    },
    _stopLiveBridge: async () => ({ stopped: true }),
    _ensureBridge: async () => ({ ready: true, backendSource: 'live-host', liveInfo: { port: 61003, token: 'tok' } }),
    _hotInject: async () => ({ ok: true, injectedCount: 1, windowCount: 1 }),
    _injectRuntimeI18n: async () => ({ ok: true, injectedCount: 0, skippedCount: 0, targetCount: 0 }),
    _sleep: async () => {
      inLaunchWait = false;
      failStep += 1;
      // step 1: 刚重开出的 14101 仍无 CDP（不改 failProc） -> 必须跳过不重拉 14101
      if (failStep === 2) {
        // step 2: 用户再从 Dock 打开新无 CDP 进程 14002 -> 第 2 次连续失败 -> 停止自动接管并只发 1 次通知
        failProc = { ok: true, pid: 14002, startTime: 'Wed Dec  9 12:10:00 2026', processKey: '14002:Wed Dec  9 12:10:00 2026' };
      } else if (failStep === 3 || failStep === 4) {
        // step 3-4: 停止状态下又出现新无 CDP 进程 14003 -> 绝不再重拉，也不再重复通知
        failProc = { ok: true, pid: 14003, startTime: 'Wed Dec  9 12:20:00 2026', processKey: '14003:Wed Dec  9 12:20:00 2026' };
      } else if (failStep === 5) {
        // step 5: 用户手动打开带 CDP 客户端 14004 -> 自动恢复接管能力
        failProc = { ok: true, pid: 14004, startTime: 'Wed Dec  9 12:30:00 2026', processKey: '14004:Wed Dec  9 12:30:00 2026' };
        failPhase = 'manual_cdp';
      } else if (failStep === 6) {
        // step 6: 后续再次出现新无 CDP 进程 14005 -> 恢复后可再次接管
        failProc = { ok: true, pid: 14005, startTime: 'Wed Dec  9 12:40:00 2026', processKey: '14005:Wed Dec  9 12:40:00 2026' };
        failPhase = 'running_no_cdp';
      }
    },
    _discoverWindow: async () => {
      if (inLaunchWait) {
        // 前两次重拉故意不返回 CDP；第 3 次（恢复后 14005）成功拿到 CDP
        if (failQuits.length >= 3) {
          return { running: true, cdpEnabled: true, cdpPort: 9222, pageFound: true, active: true, origin: 'https://127.0.0.1:51005', origins: ['https://127.0.0.1:51005'] };
        }
        return { running: true, cdpEnabled: false, pageFound: false };
      }
      if (failPhase === 'manual_cdp') {
        return { running: true, cdpEnabled: true, cdpPort: 9222, pageFound: true, active: true, origin: 'https://127.0.0.1:51004', origins: ['https://127.0.0.1:51004'] };
      }
      return { running: true, cdpEnabled: false, pageFound: false };
    }
  });
  assert.deepEqual(failQuits, [14001, 14002, 14005], 'must skip post-relaunch no-CDP child, halt after 2 failures (skipping 14003), and recover after manual CDP window (taking over 14005)');
  assert.equal(failNotifications.length, 1, 'must send exactly one system notification when halting after 2 consecutive takeover failures');

  // 6. 有对话在运行时等待，等待期间至少隔 10 秒查一次，结束后再接管
  const stateDirWait = path.join(tmpDir, 'state-wait-conv');
  fs.mkdirSync(stateDirWait, { recursive: true });
  let fakeNow = 100000;
  const checkTimestamps = [];
  let waitPhase = 'running_no_cdp';
  let waitQuits = 0;
  let waitLaunches = 0;
  await cli.runWatchDaemon({
    stateDir: stateDirWait,
    customPath: fakeAsar,
    platform: 'darwin',
    env: {},
    persistent: true,
    liveOnly: true,
    silent: true,
    autoBootstrapHost: true,
    autoLaunch: false,
    relaunch: true,
    allowControlledRestart: false,
    selfReloadOnHostChange: false,
    disableFsWatch: true,
    pollIntervalMs: 5,
    launchPollMs: 5,
    launchTimeoutMs: 300,
    quitPollMs: 5,
    quitTimeoutMs: 300,
    maxCycles: 10,
    handleSignals: false,
    _now: () => fakeNow,
    _sleep: async () => { fakeNow += 4000; },
    _hostTarget: targetObj,
    _resolveTarget: () => fakeAsar,
    _inspectRecovery: () => ({ state: 'unpatched', hostVersion: '2.39.0', asarSha256: 'sha-wait' }),
    _inspectHostProcessIdentity: () => ({ ok: true, pid: 15001, startTime: 'Wed Dec  9 13:00:00 2026', processKey: '15001:Wed Dec  9 13:00:00 2026' }),
    _isInstallerRunning: async () => ({ running: false, uncertain: false }),
    _isPortFree: async () => true,
    _isHostRunning: async () => waitPhase !== 'quitting',
    _hasActiveConversation: async () => {
      checkTimestamps.push(fakeNow);
      // 1st check (t=100000) & 2nd check (t>=110000): running; 3rd check (t>=120000): idle
      return checkTimestamps.length < 3;
    },
    _quitHost: async () => { waitQuits += 1; waitPhase = 'quitting'; },
    _launchHost: async (_target, port) => { waitLaunches += 1; waitPhase = 'running_cdp'; return { pid: 15002, port }; },
    _stopLiveBridge: async () => ({ stopped: true }),
    _ensureBridge: async () => ({ ready: true, backendSource: 'live-host', liveInfo: { port: 61004, token: 'tok' } }),
    _hotInject: async () => ({ ok: true, injectedCount: 1, windowCount: 1 }),
    _injectRuntimeI18n: async () => ({ ok: true, injectedCount: 0, skippedCount: 0, targetCount: 0 }),
    _discoverWindow: async () => (waitPhase === 'running_cdp'
      ? { running: true, cdpEnabled: true, cdpPort: 9222, pageFound: true, active: true, origin: 'https://127.0.0.1:51006', origins: ['https://127.0.0.1:51006'] }
      : { running: true, cdpEnabled: false, pageFound: false })
  });
  assert.equal(waitQuits, 1, 'must take over once active conversation finishes');
  assert.equal(waitLaunches, 1);
  assert.equal(checkTimestamps.length, 3, `expected 3 throttled conversation checks, got ${checkTimestamps.length}`);
  assert.ok(checkTimestamps[1] - checkTimestamps[0] >= 10000, `expected >=10s between conversation checks, got ${checkTimestamps[1] - checkTimestamps[0]}ms`);
  assert.ok(checkTimestamps[2] - checkTimestamps[1] >= 10000, `expected >=10s between conversation checks, got ${checkTimestamps[2] - checkTimestamps[1]}ms`);

  // 7. 优雅退出超时时不强杀、不启动第二个客户端，且安装器运行时不动
  const stateDirTimeout = path.join(tmpDir, 'state-timeout');
  fs.mkdirSync(stateDirTimeout, { recursive: true });
  let timeoutQuits = 0;
  let timeoutLaunches = 0;
  await cli.runWatchDaemon({
    stateDir: stateDirTimeout,
    customPath: fakeAsar,
    platform: 'darwin',
    env: {},
    persistent: true,
    liveOnly: true,
    silent: true,
    autoBootstrapHost: false,
    autoLaunch: false,
    relaunch: true,
    allowControlledRestart: false,
    selfReloadOnHostChange: false,
    disableFsWatch: true,
    pollIntervalMs: 5,
    quitPollMs: 5,
    quitTimeoutMs: 30,
    maxCycles: 3,
    handleSignals: false,
    _hostTarget: targetObj,
    _resolveTarget: () => fakeAsar,
    _inspectRecovery: () => ({ state: 'unpatched', hostVersion: '2.39.0', asarSha256: 'sha-2.39.0-timeout' }),
    _inspectHostProcessIdentity: () => ({ ok: true, pid: 16001, startTime: 'Wed Dec  9 14:00:00 2026', processKey: '16001:Wed Dec  9 14:00:00 2026' }),
    _isInstallerRunning: async () => ({ running: false, uncertain: false }),
    _isPortFree: async () => true,
    _isHostRunning: async () => true,
    _hasActiveConversation: async () => false,
    _quitHost: async () => { timeoutQuits += 1; },
    _launchHost: async () => { timeoutLaunches += 1; return { pid: 99999 }; },
    _discoverWindow: async () => ({ running: true, cdpEnabled: false, pageFound: false })
  });
  assert.equal(timeoutQuits, 1, 'must only attempt graceful quit once for the same process');
  assert.equal(timeoutLaunches, 0, 'must never spawn a second host when graceful quit times out');

  // 安装器运行或处于客户端内部会话时均不动
  let guardQuits = 0;
  await cli.runWatchDaemon({
    stateDir: path.join(tmpDir, 'state-installer'),
    customPath: fakeAsar,
    platform: 'darwin',
    env: {},
    persistent: true,
    liveOnly: true,
    silent: true,
    autoBootstrapHost: false,
    autoLaunch: false,
    relaunch: true,
    allowControlledRestart: false,
    selfReloadOnHostChange: false,
    disableFsWatch: true,
    pollIntervalMs: 5,
    maxCycles: 2,
    handleSignals: false,
    _hostTarget: targetObj,
    _resolveTarget: () => fakeAsar,
    _inspectHostProcessIdentity: () => ({ ok: true, pid: 17001, startTime: 'Wed Dec  9 15:00:00 2026', processKey: '17001:Wed Dec  9 15:00:00 2026' }),
    _isInstallerRunning: async () => ({ running: true, uncertain: false }),
    _isHostRunning: async () => true,
    _quitHost: async () => { guardQuits += 1; },
    _discoverWindow: async () => ({ running: true, cdpEnabled: false, pageFound: false })
  });
  await cli.runWatchDaemon({
    stateDir: path.join(tmpDir, 'state-inside-host'),
    customPath: fakeAsar,
    platform: 'darwin',
    env: { ANTIGRAVITY_AGENT: '1' },
    persistent: true,
    liveOnly: true,
    silent: true,
    autoBootstrapHost: false,
    autoLaunch: false,
    relaunch: true,
    allowControlledRestart: false,
    selfReloadOnHostChange: false,
    disableFsWatch: true,
    pollIntervalMs: 5,
    maxCycles: 2,
    handleSignals: false,
    _hostTarget: targetObj,
    _resolveTarget: () => fakeAsar,
    _inspectHostProcessIdentity: () => ({ ok: true, pid: 17002, startTime: 'Wed Dec  9 15:01:00 2026', processKey: '17002:Wed Dec  9 15:01:00 2026' }),
    _isInstallerRunning: async () => ({ running: false, uncertain: false }),
    _isHostRunning: async () => true,
    _quitHost: async () => { guardQuits += 1; },
    _discoverWindow: async () => ({ running: true, cdpEnabled: false, pageFound: false })
  });
  assert.equal(guardQuits, 0, 'must not relaunch while installer is running or inside host session');
});
