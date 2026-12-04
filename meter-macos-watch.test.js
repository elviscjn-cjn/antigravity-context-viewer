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
} = require('./local-api');
const cli = require('./cli');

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

  const pkgVer = JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8')).version;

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
      assert.match(err.message, /open -a Antigravity --args --remote-debugging-port=58321/);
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
  const { connect } = require('./local-api');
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
        backendVersion: require('./package.json').version,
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
    version: require('./package.json').version,
    repo: require('./meter-collector').OFFICIAL_REPO,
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
  const liveHost = require('./live-host');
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

  const pkgVer = JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8')).version;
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
  const { parsePsOutput } = require('./macos-binary-utils');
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
  const macUtilsPath = require.resolve('./macos-binary-utils');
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

    const macUtils = require('./macos-binary-utils');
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
      const realMacUtils = require('./macos-binary-utils');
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
