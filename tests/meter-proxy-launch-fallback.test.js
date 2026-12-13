'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { spawnSync } = require('node:child_process');

const {
  ensureWindowsProxyLauncherFiles,
  installNativeMacLauncherApp,
  configureDesktopLaunchEntries,
  relaunchDesktopHost
} = require('../lib/launcher-config');
const { generateWindowsNoTunVbs, generatePosixNoTunLauncher } = require('../lib/meter-proxy');
const { generateProxyUtilsCode } = require('../lib/modular-installer');
const { probeProxyForLaunch, readLaunchProxyStatus } = require('../lib/modules-config');

async function startTcpServer(onSocket) {
  const sockets = new Set();
  const server = net.createServer((sock) => {
    sockets.add(sock);
    sock.on('close', () => sockets.delete(sock));
    onSocket(sock);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    port: server.address().port,
    close: async () => {
      for (const s of sockets) { try { s.destroy(); } catch { } }
      await new Promise((resolve) => server.close(resolve));
    }
  };
}

async function getFreeClosedPort() {
  const srv = net.createServer();
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  const port = srv.address().port;
  await new Promise((resolve) => srv.close(resolve));
  return port;
}

async function runWindowsVbsLaunchCase({ t, dirName = 'case', proxyUrl, probeScriptPath, maxWaitMs = 5000, extraEnv = {} }) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-launch-fb-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 }));
  const stateDir = path.join(root, dirName);
  fs.mkdirSync(stateDir, { recursive: true });

  // Seed modules.json to verify it is never mutated on fallback
  const modulesFile = path.join(stateDir, 'modules.json');
  const modulesInitial = JSON.stringify({
    version: 1,
    modules: { proxy: { enabled: true, proxyUrl, bypassList: 'localhost,127.0.0.1' } }
  }, null, 2);
  fs.writeFileSync(modulesFile, modulesInitial, 'utf8');

  const outFile = path.join(stateDir, 'captured.json');
  const fakeClientJs = path.join(stateDir, 'fake client.js');
  fs.writeFileSync(fakeClientJs, [
    "const fs = require('node:fs');",
    `fs.writeFileSync(${JSON.stringify(outFile)}, JSON.stringify({`,
    '  argv: process.argv.slice(2),',
    '  env: {',
    '    HTTP_PROXY: process.env.HTTP_PROXY || "",',
    '    HTTPS_PROXY: process.env.HTTPS_PROXY || "",',
    '    ALL_PROXY: process.env.ALL_PROXY || "",',
    '    NO_PROXY: process.env.NO_PROXY || "",',
    '    ELECTRON_RUN_AS_NODE: process.env.ELECTRON_RUN_AS_NODE || "",',
    '    AG_METER_NO_TUN_LAUNCH: process.env.AG_METER_NO_TUN_LAUNCH || "",',
    '    AG_METER_PROXY_BYPASSED: process.env.AG_METER_PROXY_BYPASSED || "",',
    '    AG_METER_PROXY_BYPASS_REASON: process.env.AG_METER_PROXY_BYPASS_REASON || "",',
    '    USER_CUSTOM_ENV: process.env.USER_CUSTOM_ENV || ""',
    '  }',
    '}, null, 2));'
  ].join('\n'), 'utf8');

  const assets = ensureWindowsProxyLauncherFiles({
    stateDir,
    execPath: process.execPath,
    cdpMode: 'enable',
    proxySpec: {
      enabled: true,
      proxyUrl,
      chromiumBypass: 'localhost;127.0.0.1',
      envNoProxy: 'localhost,127.0.0.1'
    },
    probeScriptPath: probeScriptPath !== undefined ? probeScriptPath : path.join(__dirname, '..', 'lib', 'launch-proxy-probe.js'),
    nodeExePath: process.execPath
  });

  if (maxWaitMs !== 5000) {
    const cfgObj = JSON.parse(fs.readFileSync(assets.configPath, 'utf8'));
    cfgObj.probeMaxWaitMs = maxWaitMs;
    fs.writeFileSync(assets.configPath, JSON.stringify(cfgObj, null, 2), 'utf8');
  }

  fs.writeFileSync(assets.recordsPath, JSON.stringify({
    'test-shortcut': {
      targetPath: process.execPath,
      arguments: `"${fakeClientJs}" --user-flag=keep`,
      workingDirectory: stateDir,
      hadManagedCdp: true
    }
  }, null, 2), 'utf8');

  const t0 = Date.now();
  const run = spawnSync('wscript.exe', ['//B', '//Nologo', assets.vbsPath, '--ag-shortcut-id=test-shortcut'], {
    encoding: 'utf8',
    timeout: 15000,
    windowsHide: true,
    env: {
      ...process.env,
      HTTP_PROXY: '',
      HTTPS_PROXY: '',
      ALL_PROXY: '',
      http_proxy: '',
      https_proxy: '',
      all_proxy: '',
      NO_PROXY: '',
      no_proxy: '',
      AG_METER_NO_TUN_LAUNCH: '',
      USER_CUSTOM_ENV: 'preserve-me',
      ...extraEnv
    }
  });
  assert.equal(run.status, 0, run.stderr || run.stdout);
  for (let i = 0; i < 160 && !fs.existsSync(outFile); i++) {
    await new Promise((r) => setTimeout(r, 50));
  }
  const elapsedMs = Date.now() - t0;
  assert.ok(fs.existsSync(outFile), `fake client did not produce output (elapsed ${elapsedMs}ms)`);
  const captured = JSON.parse(fs.readFileSync(outFile, 'utf8'));
  const statusFile = fs.existsSync(assets.statusFilePath)
    ? JSON.parse(fs.readFileSync(assets.statusFilePath, 'utf8'))
    : null;
  // Saved modules.json must remain untouched
  assert.equal(fs.readFileSync(modulesFile, 'utf8'), modulesInitial, 'modules.json must never be modified by launcher');
  return { captured, statusFile, elapsedMs, stateDir, assets };
}

test('Windows launcher VBS+runner covers healthy, closed port, https-on-http, 407, 502, slow upstream, delayed 2s startup, Chinese+space path, and missing probe', async (t) => {
  if (process.platform !== 'win32') return t.skip('Windows launcher runtime test');

  // 1. Healthy HTTP proxy: fast launch, passes proxy args/env, strips ELECTRON_RUN_AS_NODE, keeps CDP & user args
  const okProxy = await startTcpServer((sock) => {
    sock.once('data', () => {
      sock.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      sock.end();
    });
  });
  t.after(() => okProxy.close());

  const okRes = await runWindowsVbsLaunchCase({
    t,
    dirName: '测试 代理 目录',
    proxyUrl: `http://127.0.0.1:${okProxy.port}`
  });
  assert.ok(okRes.elapsedMs < 3500, `healthy proxy launch should be fast, got ${okRes.elapsedMs}ms`);
  assert.ok(okRes.captured.argv.includes(`--proxy-server=http://127.0.0.1:${okProxy.port}`));
  assert.ok(okRes.captured.argv.includes('--remote-debugging-port=0'));
  assert.ok(okRes.captured.argv.includes('--user-flag=keep'));
  assert.equal(okRes.captured.env.HTTP_PROXY, `http://127.0.0.1:${okProxy.port}`);
  assert.equal(okRes.captured.env.ELECTRON_RUN_AS_NODE, '');
  assert.equal(okRes.captured.env.USER_CUSTOM_ENV, 'preserve-me');
  assert.equal(okRes.statusFile?.bypassed, false);

  // 2. https:// configured on plain HTTP port (Issue 225 exact scenario): skips proxy fast, keeps CDP & user args
  const httpsOnHttp = await runWindowsVbsLaunchCase({
    t,
    proxyUrl: `https://127.0.0.1:${okProxy.port}`
  });
  assert.ok(httpsOnHttp.elapsedMs < 4000, `protocol mismatch should fail fast, got ${httpsOnHttp.elapsedMs}ms`);
  assert.ok(!httpsOnHttp.captured.argv.some((a) => /^--proxy-server=/i.test(a)));
  assert.ok(!httpsOnHttp.captured.argv.some((a) => /^--proxy-bypass-list=/i.test(a)));
  assert.equal(httpsOnHttp.captured.env.HTTP_PROXY, '');
  assert.equal(httpsOnHttp.captured.env.ELECTRON_RUN_AS_NODE, '');
  assert.ok(httpsOnHttp.captured.argv.includes('--remote-debugging-port=0'));
  assert.ok(httpsOnHttp.captured.argv.includes('--user-flag=keep'));
  assert.equal(httpsOnHttp.statusFile?.bypassed, true);
  assert.equal(httpsOnHttp.statusFile?.reason, 'proxy_https_to_http');

  // 3. Closed port: retries briefly up to cap then launches without proxy, preserving user's own env
  const closedPort = await getFreeClosedPort();
  const closedRes = await runWindowsVbsLaunchCase({
    t,
    proxyUrl: `http://127.0.0.1:${closedPort}`,
    maxWaitMs: 1200
  });
  assert.ok(closedRes.elapsedMs < 6500);
  assert.ok(!closedRes.captured.argv.some((a) => /^--proxy-server=/i.test(a)));
  assert.equal(closedRes.captured.env.HTTP_PROXY, '');
  assert.equal(closedRes.captured.env.USER_CUSTOM_ENV, 'preserve-me');
  assert.ok(closedRes.captured.argv.includes('--remote-debugging-port=0'));
  assert.equal(closedRes.statusFile?.bypassed, true);
  assert.equal(closedRes.statusFile?.reason, 'proxy_port_unreachable');

  // 4. 407 Proxy Authentication Required: skips proxy and never leaks username/password in status file
  const authProxy = await startTcpServer((sock) => {
    sock.once('data', () => {
      sock.write('HTTP/1.1 407 Proxy Authentication Required\r\nProxy-Authenticate: Basic realm="test"\r\n\r\n');
      sock.end();
    });
  });
  t.after(() => authProxy.close());

  const authRes = await runWindowsVbsLaunchCase({
    t,
    proxyUrl: `http://secretUser:topSecretPass@127.0.0.1:${authProxy.port}`
  });
  assert.ok(!authRes.captured.argv.some((a) => /^--proxy-server=/i.test(a)));
  assert.equal(authRes.captured.env.HTTP_PROXY, '');
  assert.equal(authRes.statusFile?.bypassed, true);
  assert.ok(['proxy_auth_required', 'proxy_auth_failed'].includes(authRes.statusFile?.reason));
  const rawStatusText = fs.readFileSync(authRes.assets.statusFilePath, 'utf8');
  assert.ok(!rawStatusText.includes('secretUser') && !rawStatusText.includes('topSecretPass'), 'credentials must never be persisted');

  // 5. Upstream 502: proxy itself is healthy -> continue using proxy
  const badGwProxy = await startTcpServer((sock) => {
    sock.once('data', () => {
      sock.write('HTTP/1.1 502 Bad Gateway\r\n\r\n');
      sock.end();
    });
  });
  t.after(() => badGwProxy.close());

  const gwRes = await runWindowsVbsLaunchCase({
    t,
    proxyUrl: `http://127.0.0.1:${badGwProxy.port}`
  });
  assert.ok(gwRes.captured.argv.includes(`--proxy-server=http://127.0.0.1:${badGwProxy.port}`), '502 upstream should still use proxy');
  assert.equal(gwRes.captured.env.HTTP_PROXY, `http://127.0.0.1:${badGwProxy.port}`);
  assert.equal(gwRes.statusFile?.bypassed, false);

  // 6. Slow upstream (TCP connects, proxy stalls beyond attempt timeout): proxy itself is healthy -> continue using proxy
  const slowProxy = await startTcpServer((sock) => {
    sock.on('data', () => {
      // Hold connection open without responding until client times out
    });
  });
  t.after(() => slowProxy.close());

  const slowRes = await runWindowsVbsLaunchCase({
    t,
    proxyUrl: `http://127.0.0.1:${slowProxy.port}`
  });
  assert.ok(slowRes.captured.argv.includes(`--proxy-server=http://127.0.0.1:${slowProxy.port}`), 'slow upstream should still use proxy');
  assert.equal(slowRes.captured.env.HTTP_PROXY, `http://127.0.0.1:${slowProxy.port}`);
  assert.equal(slowRes.statusFile?.bypassed, false);

  // 7. Delayed startup: proxy becomes ready 2 seconds after launch starts -> retries and uses proxy
  const delayedPort = await getFreeClosedPort();
  let delayedServer = null;
  const startTimer = setTimeout(() => {
    const srv = net.createServer((sock) => {
      sock.once('data', () => {
        sock.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        sock.end();
      });
    });
    srv.listen(delayedPort, '127.0.0.1');
    delayedServer = srv;
  }, 1800);
  t.after(async () => {
    clearTimeout(startTimer);
    if (delayedServer) await new Promise((r) => delayedServer.close(r));
  });

  const delayedRes = await runWindowsVbsLaunchCase({
    t,
    proxyUrl: `http://127.0.0.1:${delayedPort}`,
    maxWaitMs: 5000
  });
  assert.ok(delayedRes.captured.argv.includes(`--proxy-server=http://127.0.0.1:${delayedPort}`), 'proxy ready after ~2s should be used');
  assert.equal(delayedRes.captured.env.HTTP_PROXY, `http://127.0.0.1:${delayedPort}`);
  assert.equal(delayedRes.statusFile?.bypassed, false);

  // 8. Missing probe script: still launches client cleanly without proxy and records reason
  const missingProbeRes = await runWindowsVbsLaunchCase({
    t,
    proxyUrl: `http://127.0.0.1:${okProxy.port}`,
    probeScriptPath: path.join(os.tmpdir(), 'definitely-missing-probe-script-xyz.js')
  });
  assert.ok(!missingProbeRes.captured.argv.some((a) => /^--proxy-server=/i.test(a)));
  assert.equal(missingProbeRes.captured.env.HTTP_PROXY, '');
  assert.ok(missingProbeRes.captured.argv.includes('--remote-debugging-port=0'));
  assert.equal(missingProbeRes.statusFile?.bypassed, true);
  assert.equal(missingProbeRes.statusFile?.reason, 'proxy_probe_unavailable');
});

test('Windows standalone No-TUN VBS launcher probes before launch and strips ELECTRON_RUN_AS_NODE', async (t) => {
  if (process.platform !== 'win32') return t.skip('Windows standalone VBS test');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-standalone-vbs-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 }));

  const closedPort = await getFreeClosedPort();
  const outFile = path.join(root, 'out.json');
  const fakeJs = path.join(root, 'fake.js');
  const vbsPath = path.join(root, 'launch-antigravity-no-tun.vbs');
  const statusFilePath = path.join(root, 'launch-proxy-status.json');
  fs.writeFileSync(fakeJs, `require('node:fs').writeFileSync(${JSON.stringify(outFile)}, JSON.stringify({ argv: process.argv.slice(2), env: { HTTP_PROXY: process.env.HTTP_PROXY || '', ELECTRON_RUN_AS_NODE: process.env.ELECTRON_RUN_AS_NODE || '', AG_METER_PROXY_BYPASSED: process.env.AG_METER_PROXY_BYPASSED || '' } }));\n`);

  const vbs = generateWindowsNoTunVbs({
    exePath: process.execPath,
    probeRuntimeExe: process.execPath,
    proxyUrl: `http://127.0.0.1:${closedPort}`,
    noProxy: 'localhost,127.0.0.1',
    probeScriptPath: path.join(__dirname, '..', 'lib', 'launch-proxy-probe.js'),
    statusFilePath
  });
  fs.writeFileSync(vbsPath, vbs, 'utf8');

  const run = spawnSync('wscript.exe', ['//B', '//Nologo', vbsPath, fakeJs], {
    encoding: 'utf8',
    timeout: 15000,
    windowsHide: true,
    env: { ...process.env, HTTP_PROXY: '', HTTPS_PROXY: '', ALL_PROXY: '', http_proxy: '', https_proxy: '', all_proxy: '' }
  });
  assert.equal(run.status, 0, run.stderr || run.stdout);
  for (let i = 0; i < 160 && !fs.existsSync(outFile); i++) {
    await new Promise((r) => setTimeout(r, 50));
  }
  assert.ok(fs.existsSync(outFile), 'standalone VBS must still launch client when proxy is down');
  const cap = JSON.parse(fs.readFileSync(outFile, 'utf8'));
  assert.ok(!cap.argv.some((a) => /^--proxy-server=/i.test(a)));
  assert.equal(cap.env.HTTP_PROXY, '');
  assert.equal(cap.env.ELECTRON_RUN_AS_NODE, '');
  assert.equal(cap.env.AG_METER_PROXY_BYPASSED, '1');
});

test('standard edition main-process proxy code skips broken proxy on direct launch without modifying modules.json', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-std-main-proxy-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const okProxy = await startTcpServer((sock) => {
    sock.once('data', () => {
      sock.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      sock.end();
    });
  });
  t.after(() => okProxy.close());

  const runMainCode = (proxyUrl, extraEnv = {}) => {
    const subDir = fs.mkdtempSync(path.join(root, 'run-'));
    const cfgPath = path.join(subDir, 'modules.json');
    fs.writeFileSync(cfgPath, JSON.stringify({
      version: 1,
      modules: { proxy: { enabled: true, proxyUrl, bypassList: 'localhost,127.0.0.1' } }
    }, null, 2));
    const switches = [];
    const sessionProxies = [];
    const fakeEnv = {
      ...process.env,
      HTTP_PROXY: '',
      HTTPS_PROXY: '',
      ALL_PROXY: '',
      http_proxy: '',
      https_proxy: '',
      all_proxy: '',
      AG_METER_NO_TUN_LAUNCH: '',
      AG_METER_PROXY_BYPASSED: '',
      ...extraEnv,
      AG_METER_STATE_DIR: subDir
    };
    const fakeElectron = {
      app: {
        commandLine: { appendSwitch: (k, v) => switches.push([k, v]) },
        on: () => { },
        whenReady: () => Promise.resolve()
      },
      session: {
        defaultSession: { setProxy: async (opt) => { sessionProxies.push(opt); } }
      }
    };
    const code = generateProxyUtilsCode();
    const sandboxGlobal = {};
    const fn = new Function('require', 'process', 'globalThis', '__dirname', 'console', code);
    fn(
      (id) => (id === 'electron' ? fakeElectron : require(id)),
      { ...process, env: fakeEnv, execPath: process.execPath },
      sandboxGlobal,
      __dirname,
      console
    );
    return { switches, fakeEnv, subDir, bootInfo: sandboxGlobal.__AG_PROXY_BOOT_INFO__, cfgRaw: fs.readFileSync(cfgPath, 'utf8') };
  };

  // 1. Direct launch with https-on-http mismatch -> skips proxy, records bootInfo.bypassed without polluting process.env
  const bad = runMainCode(`https://127.0.0.1:${okProxy.port}`);
  assert.equal(bad.switches.length, 0, 'broken proxy must not append proxy-server switch');
  assert.equal(bad.fakeEnv.HTTP_PROXY, '');
  assert.equal(bad.bootInfo?.bypassed, true);
  assert.equal(bad.fakeEnv.AG_METER_PROXY_BYPASSED, '', 'must not write AG_METER_PROXY_BYPASSED=1 into process.env');
  assert.ok(bad.cfgRaw.includes(`https://127.0.0.1:${okProxy.port}`), 'modules.json must remain untouched');

  // 1b. Simulating app.relaunch() inheriting bad.fakeEnv after proxy is fixed -> must re-probe and apply proxy
  const relaunchedAfterDirectBypass = runMainCode(`http://127.0.0.1:${okProxy.port}`, bad.fakeEnv);
  assert.ok(
    relaunchedAfterDirectBypass.switches.some(([k, v]) => k === 'proxy-server' && v === `http://127.0.0.1:${okProxy.port}`),
    'app.relaunch() after direct bypass must re-probe and apply healthy proxy'
  );

  // 2. Direct launch with healthy proxy -> applies proxy
  const good = runMainCode(`http://127.0.0.1:${okProxy.port}`);
  assert.ok(good.switches.some(([k, v]) => k === 'proxy-server' && v === `http://127.0.0.1:${okProxy.port}`));
  assert.equal(good.fakeEnv.HTTP_PROXY, `http://127.0.0.1:${okProxy.port}`);

  // 3. Already bypassed by launcher -> skips proxy once, consumes env flag so subsequent app.relaunch() re-probes
  const preBypassed = runMainCode(`http://127.0.0.1:${okProxy.port}`, { AG_METER_PROXY_BYPASSED: '1', AG_METER_PROXY_BYPASS_REASON: 'proxy_port_unreachable' });
  assert.equal(preBypassed.switches.length, 0);
  assert.equal(preBypassed.fakeEnv.HTTP_PROXY, '');
  assert.equal(preBypassed.bootInfo?.bypassed, true);
  assert.equal(preBypassed.fakeEnv.AG_METER_PROXY_BYPASSED, undefined, 'one-shot launcher flag must be consumed from process.env');
  const relaunchedAfterLauncherBypass = runMainCode(`http://127.0.0.1:${okProxy.port}`, preBypassed.fakeEnv);
  assert.ok(
    relaunchedAfterLauncherBypass.switches.some(([k, v]) => k === 'proxy-server' && v === `http://127.0.0.1:${okProxy.port}`),
    'app.relaunch() after launcher bypass must re-probe and apply healthy proxy'
  );
});

test('restore.js in-place uninstall removes every install.js plugin file without deleting host files', async (t) => {
  const { restore } = require('../lib/restore');
  const { builtinAsar } = require('../lib/asar-engine');
  const installSrc = fs.readFileSync(path.join(__dirname, '..', 'lib', 'install.js'), 'utf8');
  const restoreSrc = fs.readFileSync(path.join(__dirname, '..', 'lib', 'restore.js'), 'utf8');
  const extractList = (src) => {
    const m = src.match(/const additions = \[([\s\S]*?)\];/);
    assert.ok(m, 'additions array must exist');
    return [...m[1].matchAll(/'([^']+)'/g)].map(x => x[1]);
  };
  const installAdditions = extractList(installSrc);
  const restoreAdditions = extractList(restoreSrc);
  for (const file of installAdditions) {
    assert.ok(restoreAdditions.includes(file), `restore.js in-place uninstall must include ${file}`);
  }
  assert.ok(restoreAdditions.includes('launch-proxy-probe.js'));

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-restore-inplace-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const pkgDir = path.join(tmp, 'pkg');
  const distDir = path.join(pkgDir, 'dist');
  fs.mkdirSync(distDir, { recursive: true });
  fs.writeFileSync(path.join(pkgDir, 'package.json'), JSON.stringify({ name: 'antigravity', version: '2.0.0' }), 'utf8');
  const hostUtils = [
    'function setupNodeWrapper(env) { return env; }',
    'function createWindow() {',
    '    const url = "https://example.local";',
    '    const win = { loadURL(u) { return u; } };',
    '    void win.loadURL(url);',
    '    return win;',
    '}',
    'exports.setupNodeWrapper = setupNodeWrapper;',
    'exports.createWindow = createWindow;',
    '// --- Antigravity Context Meter utils Injection Start ---',
    '// plugin',
    '// --- Antigravity Context Meter utils Injection End ---',
    ''
  ].join('\n');
  fs.writeFileSync(path.join(distDir, 'utils.js'), hostUtils, 'utf8');
  fs.writeFileSync(path.join(distDir, 'preload.js'), '"use strict";\n', 'utf8');
  fs.writeFileSync(path.join(distDir, 'host-own-file.js'), 'module.exports = { host: true };\n', 'utf8');
  for (const file of installAdditions) {
    fs.writeFileSync(path.join(distDir, file), '// plugin file\n', 'utf8');
  }
  const asarPath = path.join(tmp, 'app.asar');
  await builtinAsar.createPackageWithOptions(pkgDir, asarPath, {});

  const res = await restore({
    path: asarPath,
    inPlace: true,
    stateDir: path.join(tmp, 'state'),
    skipPluginUnregistration: true,
    skipMacResign: true
  });
  assert.equal(res.inPlaceCleaned, true);

  const entries = builtinAsar.listPackage(asarPath).map(e => e.replace(/^[/\\]/, '').replace(/\\/g, '/'));
  assert.ok(entries.includes('dist/host-own-file.js'), 'host-owned files must never be removed');
  assert.ok(entries.includes('dist/utils.js'));
  for (const file of installAdditions) {
    assert.equal(entries.includes(`dist/${file}`), false, `in-place restore must remove dist/${file}`);
  }
});

test('macOS, Linux, POSIX standalone, and relaunch scripts include pre-launch proxy probe and strip ELECTRON_RUN_AS_NODE', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-posix-scripts-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  // 1. macOS native launcher
  const macRes = installNativeMacLauncherApp({
    homeDir: root,
    stateDir: path.join(root, 'state'),
    macLauncherDir: path.join(root, 'Apps'),
    execPath: '/Applications/Antigravity.app/Contents/MacOS/Antigravity',
    cdpEnabled: true,
    proxySpec: { enabled: true, proxyUrl: 'http://127.0.0.1:7897', chromiumBypass: 'localhost', envNoProxy: 'localhost' },
    sign: false
  });
  const macScript = fs.readFileSync(macRes.scriptPath, 'utf8');
  assert.ok(macScript.includes('launch-proxy-probe.js'), 'macOS launcher must invoke probe script');
  assert.ok(macScript.includes('AG_PROXY_USE=0'), 'macOS launcher must gate proxy on probe result');
  assert.ok(macScript.includes('unset ELECTRON_RUN_AS_NODE'), 'macOS launcher must strip ELECTRON_RUN_AS_NODE');
  assert.ok(macScript.includes('--remote-debugging-port=0'), 'macOS launcher must keep CDP flag in fallback branch');

  // 2. Linux wrapper.sh
  const linuxApps = path.join(root, 'linux-home', '.local', 'share', 'applications');
  fs.mkdirSync(linuxApps, { recursive: true });
  fs.writeFileSync(path.join(linuxApps, 'antigravity.desktop'), '[Desktop Entry]\nName=Antigravity\nExec=/usr/bin/antigravity %U\n');
  const linuxRes = configureDesktopLaunchEntries({
    platform: 'linux',
    homeDir: path.join(root, 'linux-home'),
    stateDir: path.join(root, 'linux-state'),
    execPath: '/usr/bin/antigravity',
    cdpEnabled: true,
    proxySpec: { enabled: true, proxyUrl: 'http://127.0.0.1:7897', chromiumBypass: 'localhost', envNoProxy: 'localhost' },
    allowInTest: true
  });
  const linuxWrapper = fs.readFileSync(linuxRes.wrapperPath, 'utf8');
  assert.ok(linuxWrapper.includes('launch-proxy-probe.js'), 'Linux wrapper must invoke probe script');
  assert.ok(linuxWrapper.includes('AG_PROXY_USE=0'), 'Linux wrapper must gate proxy on probe result');
  assert.ok(linuxWrapper.includes('unset ELECTRON_RUN_AS_NODE'), 'Linux wrapper must strip ELECTRON_RUN_AS_NODE');

  // 3. POSIX standalone No-TUN script
  const posixNoTun = generatePosixNoTunLauncher({
    exePath: '/Applications/Antigravity.app/Contents/MacOS/Antigravity',
    proxyUrl: 'http://127.0.0.1:7897',
    noProxy: 'localhost'
  });
  assert.ok(posixNoTun.includes('launch-proxy-probe.js'));
  assert.ok(posixNoTun.includes('AG_PROXY_USE=0'));
  assert.ok(posixNoTun.includes('unset ELECTRON_RUN_AS_NODE'));

  // 4. relaunchDesktopHost across Windows/macOS/Linux
  const spawned = [];
  const fakeSpawn = (cmd, args, opts) => {
    spawned.push({ cmd, args, opts });
    return { unref() { } };
  };
  const winState = path.join(root, 'relaunch-win');
  relaunchDesktopHost({
    platform: 'win32',
    stateDir: winState,
    appDataDir: winState,
    execPath: 'D:\\Fake\\Antigravity.exe',
    cdpEnabled: true,
    proxySpec: { enabled: true, proxyUrl: 'http://127.0.0.1:7897', chromiumBypass: 'localhost', envNoProxy: 'localhost' },
    allowInTest: true,
    _spawn: fakeSpawn
  });
  const winWorker = fs.readFileSync(path.join(winState, 'launchers', 'relaunch-worker.ps1'), 'utf8');
  assert.ok(winWorker.includes('probeScriptPath') && winWorker.includes('$useProxy') && winWorker.includes('CreateNoWindow = $true'));

  relaunchDesktopHost({
    platform: 'darwin',
    stateDir: path.join(root, 'relaunch-mac'),
    appDataDir: path.join(root, 'relaunch-mac'),
    execPath: '/Applications/Antigravity.app',
    cdpEnabled: true,
    proxySpec: { enabled: true, proxyUrl: 'http://127.0.0.1:7897', chromiumBypass: 'localhost', envNoProxy: 'localhost' },
    allowInTest: true,
    _spawn: fakeSpawn
  });
  const macRelaunchCmd = spawned[spawned.length - 1].args[1];
  assert.ok(macRelaunchCmd.includes('launch-proxy-probe.js') && macRelaunchCmd.includes('AG_PROXY_USE'));

  relaunchDesktopHost({
    platform: 'linux',
    stateDir: path.join(root, 'relaunch-linux'),
    appDataDir: path.join(root, 'relaunch-linux'),
    execPath: '/usr/bin/antigravity',
    cdpEnabled: true,
    proxySpec: { enabled: true, proxyUrl: 'http://127.0.0.1:7897', chromiumBypass: 'localhost', envNoProxy: 'localhost' },
    allowInTest: true,
    _spawn: fakeSpawn
  });
  const linuxRelaunchCmd = spawned[spawned.length - 1].args[1];
  assert.ok(linuxRelaunchCmd.includes('launch-proxy-probe.js') && linuxRelaunchCmd.includes('AG_PROXY_USE'));
});

test('launch proxy bypass i18n covers all 20 locales and sidecar-i18n.json without credential leakage', () => {
  const keys = [
    'proxy.launchBypass.toast',
    'proxy.launchBypass.status',
    'proxy.launchBypass.reasonProbeMissing',
    'sidecar.proxyBypassedNotice'
  ];
  const localesDir = path.join(__dirname, '..', 'src/renderer/locales');
  for (const file of fs.readdirSync(localesDir).filter((f) => f.endsWith('.json'))) {
    const data = JSON.parse(fs.readFileSync(path.join(localesDir, file), 'utf8'));
    for (const k of keys) {
      assert.equal(typeof data[k], 'string', `${file} missing ${k}`);
      assert.ok(data[k].trim().length > 0, `${file} empty ${k}`);
    }
  }
  const sidecarI18n = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'sidecars/panel/sidecar-i18n.json'), 'utf8'));
  assert.ok(sidecarI18n['zh-CN']?.['sidecar.proxyBypassedNotice'], 'sidecar-i18n.json missing zh-CN sidecar.proxyBypassedNotice');
  assert.ok(sidecarI18n.en?.['sidecar.proxyBypassedNotice'], 'sidecar-i18n.json missing en sidecar.proxyBypassedNotice');
});
