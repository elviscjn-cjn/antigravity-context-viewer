'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const tls = require('node:tls');
const crypto = require('node:crypto');
const cp = require('node:child_process');
const { EventEmitter } = require('node:events');

const cliMod = require('../cli');
const modulesConfig = require('../lib/modules-config');
const cliUi = require('../lib/meter-cli-ui');

const CLI_SCRIPT_PATH = path.resolve(__dirname, '..', 'cli.js');

function makeTempDir(prefix = 'acv-r20-pro2-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function createSelfSignedHostCert(hostname) {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const spkiDer = publicKey.export({ type: 'spki', format: 'der' });
  const derLen = (len) => {
    if (len < 0x80) return Buffer.from([len]);
    const bytes = [];
    let n = len;
    while (n > 0) {
      bytes.unshift(n & 0xff);
      n >>= 8;
    }
    return Buffer.from([0x80 | bytes.length, ...bytes]);
  };
  const tlv = (tag, body) => Buffer.concat([Buffer.from([tag]), derLen(body.length), body]);
  const seq = (...items) => tlv(0x30, Buffer.concat(items));
  const set = (...items) => tlv(0x31, Buffer.concat(items));
  const intBuf = (val) => {
    let b = Buffer.isBuffer(val) ? val : Buffer.from([val]);
    if (b[0] & 0x80) b = Buffer.concat([Buffer.from([0x00]), b]);
    return tlv(0x02, b);
  };
  const bitStr = (buf) => tlv(0x03, Buffer.concat([Buffer.from([0x00]), buf]));
  const oid = (nums) => {
    const out = [nums[0] * 40 + nums[1]];
    for (let i = 2; i < nums.length; i++) {
      let v = nums[i];
      const enc = [v & 0x7f];
      v >>= 7;
      while (v > 0) {
        enc.unshift((v & 0x7f) | 0x80);
        v >>= 7;
      }
      out.push(...enc);
    }
    return tlv(0x06, Buffer.from(out));
  };
  const utc = (d) => {
    const pad = (n) => String(n).padStart(2, '0');
    const str = String(d.getUTCFullYear()).slice(-2)
      + pad(d.getUTCMonth() + 1) + pad(d.getUTCDate())
      + pad(d.getUTCHours()) + pad(d.getUTCMinutes()) + pad(d.getUTCSeconds()) + 'Z';
    return tlv(0x17, Buffer.from(str, 'ascii'));
  };

  const sha256WithRsaAlg = seq(oid([1, 2, 840, 113549, 1, 1, 11]), Buffer.from([0x05, 0x00]));
  const name = seq(set(seq(oid([2, 5, 4, 3]), tlv(0x0c, Buffer.from(hostname, 'utf8')))));
  const now = new Date(Date.now() - 60000);
  const later = new Date(Date.now() + 7 * 86400 * 1000);
  const sanVal = seq(tlv(0x82, Buffer.from(hostname, 'ascii')));
  const sanExt = seq(oid([2, 5, 29, 17]), tlv(0x04, sanVal));
  const exts = tlv(0xa3, seq(sanExt));
  const serial = crypto.randomBytes(8);
  serial[0] = (serial[0] & 0x7f) || 0x01;

  const tbs = seq(
    tlv(0xa0, intBuf(2)),
    intBuf(serial),
    sha256WithRsaAlg,
    name,
    seq(utc(now), utc(later)),
    name,
    spkiDer,
    exts
  );
  const sig = crypto.sign('sha256', tbs, privateKey);
  const certDer = seq(tbs, sha256WithRsaAlg, bitStr(sig));
  const b64 = certDer.toString('base64').match(/.{1,64}/g).join('\n');
  return {
    key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
    cert: `-----BEGIN CERTIFICATE-----\n${b64}\n-----END CERTIFICATE-----\n`
  };
}

function runCliSubprocess(args, extraEnv = {}) {
  return cp.spawnSync(process.execPath, [CLI_SCRIPT_PATH, ...args], {
    encoding: 'utf8',
    timeout: 15000,
    windowsHide: true,
    env: {
      ...process.env,
      AG_METER_TEST_MODE: '1',
      AG_NO_BROWSER_OPEN: '1',
      ...extraEnv
    }
  });
}

test('R20-03: writePrivateJsonAtomicSync writes 0o600 temp file with random suffix, retries transient rename, and never truncates target on failure', (t) => {
  const tmpDir = makeTempDir('acv-r20-atomic-');
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const targetFile = path.join(tmpDir, '.live-session.json');
  const writeRecords = [];
  const chmodRecords = [];
  const renameRecords = [];
  let transientFailures = 2;

  const wrappedFs = {
    ...fs,
    writeFileSync(p, data, opts) {
      writeRecords.push({ path: p, opts });
      return fs.writeFileSync(p, data, opts);
    },
    chmodSync(p, mode) {
      chmodRecords.push({ path: p, mode });
      return fs.chmodSync(p, mode);
    },
    renameSync(src, dest) {
      renameRecords.push({ src, dest });
      if (transientFailures > 0) {
        transientFailures -= 1;
        const err = new Error('transient EPERM');
        err.code = 'EPERM';
        throw err;
      }
      return fs.renameSync(src, dest);
    }
  };

  const res = cliMod.writePrivateJsonAtomicSync(
    targetFile,
    { pid: process.pid, token: 'tok_secret_123' },
    { fs: wrappedFs, renameRetryDelaysMs: [1, 1, 1] }
  );
  assert.equal(res.ok, true);
  assert.equal(writeRecords.length, 1);
  assert.notEqual(writeRecords[0].path, targetFile);
  assert.equal(path.dirname(writeRecords[0].path), tmpDir);
  assert.match(path.basename(writeRecords[0].path), /^\.\.live-session\.json\.\d+\.\d+\.[0-9a-f]{12}\.tmp$/);
  assert.equal(writeRecords[0].opts.mode, 0o600);
  assert.equal(chmodRecords.length, 1);
  assert.equal(chmodRecords[0].mode, 0o600);
  assert.equal(renameRecords.length, 3);
  assert.deepEqual(JSON.parse(fs.readFileSync(targetFile, 'utf8')), { pid: process.pid, token: 'tok_secret_123' });

  const originalContent = fs.readFileSync(targetFile, 'utf8');
  const failingWrites = [];
  const alwaysFailFs = {
    ...fs,
    writeFileSync(p, data, opts) {
      failingWrites.push(p);
      return fs.writeFileSync(p, data, opts);
    },
    renameSync() {
      const err = new Error('persistent EBUSY');
      err.code = 'EBUSY';
      throw err;
    }
  };

  assert.throws(
    () => cliMod.writePrivateJsonAtomicSync(
      targetFile,
      { pid: 999999, token: 'should_not_overwrite' },
      { fs: alwaysFailFs, renameRetryDelaysMs: [1, 1] }
    ),
    /persistent EBUSY/
  );
  assert.equal(failingWrites.includes(targetFile), false);
  assert.equal(fs.readFileSync(targetFile, 'utf8'), originalContent);
  const leftoverTemps = fs.readdirSync(tmpDir).filter((name) => name.endsWith('.tmp'));
  assert.deepEqual(leftoverTemps, []);
});

test('R20-03: runWatchDaemon persists watch-meta.json and watch.pid atomically with 0o600 mode', async (t) => {
  const tmpDir = makeTempDir('acv-r20-watch-');
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const writeCalls = [];
  const renameCalls = [];
  const wrappedFs = {
    ...fs,
    writeFileSync(p, data, opts) {
      writeCalls.push({ path: p, mode: opts && typeof opts === 'object' ? opts.mode : null });
      return fs.writeFileSync(p, data, opts);
    },
    renameSync(src, dest) {
      renameCalls.push({ src, dest });
      return fs.renameSync(src, dest);
    }
  };

  const watchRes = await cliMod.runWatchDaemon({
    stateDir: tmpDir,
    silent: true,
    noLaunch: true,
    liveOnly: true,
    maxTicks: 1,
    startupTimeoutMs: 50,
    startupPollMs: 10,
    pollIntervalMs: 10,
    _fs: wrappedFs,
    _discoverWindow: async () => ({ running: false, pageFound: false, cdpEnabled: false }),
    _hotInject: async () => ({ ok: false })
  });
  assert.equal(watchRes.ok, true);

  const metaDest = cliMod.getWatchMetaPath(tmpDir);
  const pidDest = cliMod.getWatchPidPath(tmpDir);
  const metaRename = renameCalls.find((r) => path.resolve(r.dest) === path.resolve(metaDest));
  const pidRename = renameCalls.find((r) => path.resolve(r.dest) === path.resolve(pidDest));
  assert.ok(metaRename);
  assert.ok(pidRename);
  assert.notEqual(metaRename.src, metaDest);
  assert.notEqual(pidRename.src, pidDest);
  assert.equal(writeCalls.some((w) => path.resolve(w.path) === path.resolve(metaDest)), false);
  assert.equal(writeCalls.some((w) => path.resolve(w.path) === path.resolve(pidDest)), false);
  for (const w of writeCalls) {
    assert.equal(w.mode, 0o600);
  }
});

test('R20-03: enhance, modules, and proxy:* subcommands honor --state-dir without escaping to env AG_METER_STATE_DIR', (t) => {
  const tmpRoot = makeTempDir('acv-r20-statedir-');
  t.after(() => fs.rmSync(tmpRoot, { recursive: true, force: true }));

  const decoyDir = path.join(tmpRoot, 'decoy-global');
  const isolatedDir = path.join(tmpRoot, 'isolated-state');
  fs.mkdirSync(decoyDir, { recursive: true });
  fs.mkdirSync(isolatedDir, { recursive: true });

  const decoyCfg = modulesConfig.loadModulesConfig({ stateDir: decoyDir, allowLegacyMigration: false });
  decoyCfg.modules.chinese.language = 'en';
  decoyCfg.modules.chinese.enabled = false;
  decoyCfg.modules.chinese.brandTitle = 'english';
  decoyCfg.modules.proxy.enabled = false;
  decoyCfg.modules.proxy.proxyUrl = 'http://127.0.0.1:19999';
  modulesConfig.saveModulesConfig(decoyCfg, { stateDir: decoyDir });
  const decoySnapshotBefore = fs.readFileSync(path.join(decoyDir, 'modules.json'), 'utf8');

  const envWithDecoy = { AG_METER_STATE_DIR: decoyDir };

  const enhanceRun = runCliSubprocess(
    ['enhance', '--lang', 'zh-CN', '--brand', 'translated', '--state-dir', isolatedDir],
    envWithDecoy
  );
  assert.equal(enhanceRun.status, 0, `stderr=${enhanceRun.stderr} stdout=${enhanceRun.stdout}`);
  const isolatedAfterEnhance = modulesConfig.loadModulesConfig({ stateDir: isolatedDir, allowLegacyMigration: false });
  assert.equal(isolatedAfterEnhance.modules.chinese.language, 'zh-CN');
  assert.equal(isolatedAfterEnhance.modules.chinese.brandTitle, 'translated');
  assert.equal(fs.readFileSync(path.join(decoyDir, 'modules.json'), 'utf8'), decoySnapshotBefore);

  const proxySetRun = runCliSubprocess(
    ['proxy:set', 'http://127.0.0.1:17891', '--state-dir', isolatedDir],
    envWithDecoy
  );
  assert.equal(proxySetRun.status, 0, `stderr=${proxySetRun.stderr} stdout=${proxySetRun.stdout}`);
  const isolatedAfterProxySet = modulesConfig.loadModulesConfig({ stateDir: isolatedDir, allowLegacyMigration: false });
  assert.equal(isolatedAfterProxySet.modules.proxy.proxyUrl, 'http://127.0.0.1:17891');
  assert.equal(fs.readFileSync(path.join(decoyDir, 'modules.json'), 'utf8'), decoySnapshotBefore);

  const modulesRun = runCliSubprocess(
    ['modules', '--state-dir', isolatedDir],
    envWithDecoy
  );
  assert.equal(modulesRun.status, 0, `stderr=${modulesRun.stderr} stdout=${modulesRun.stdout}`);
  assert.match(modulesRun.stdout, /http:\/\/127\.0\.0\.1:17891/);
  assert.equal(modulesRun.stdout.includes('19999'), false);

  const proxyTestRun = runCliSubprocess(
    ['proxy:test', '--state-dir', isolatedDir],
    envWithDecoy
  );
  assert.equal(proxyTestRun.status, 0, `stderr=${proxyTestRun.stderr} stdout=${proxyTestRun.stdout}`);
  assert.match(proxyTestRun.stdout, /127\.0\.0\.1:17891/);
  assert.equal(proxyTestRun.stdout.includes('19999'), false);

  const proxyEnableFailRun = runCliSubprocess(
    ['proxy:enable', '--state-dir', isolatedDir],
    envWithDecoy
  );
  assert.notEqual(proxyEnableFailRun.status, 0);
  const enableCombined = `${proxyEnableFailRun.stdout}\n${proxyEnableFailRun.stderr}`;
  assert.match(enableCombined, /127\.0\.0\.1:17891/);
  assert.equal(enableCombined.includes('19999'), false);
  assert.equal(fs.readFileSync(path.join(decoyDir, 'modules.json'), 'utf8'), decoySnapshotBefore);

  const cliSrc = fs.readFileSync(CLI_SCRIPT_PATH, 'utf8');
  const subcommandSlice = cliSrc.slice(
    cliSrc.indexOf("} else if (cmd === 'enhance') {"),
    cliSrc.indexOf("} else if (cmd === 'usage') {")
  );
  assert.ok(subcommandSlice.length > 500);
  assert.equal(/\bloadModulesConfig\s*\(\s*\)/.test(subcommandSlice), false);
  assert.equal(/\bsaveModulesConfig\s*\(\s*cfg\s*\)/.test(subcommandSlice), false);
  assert.equal(/\bclearLaunchProxyStatus\s*\(\s*\)/.test(subcommandSlice), false);
  assert.equal(cliSrc.includes('fs.writeFileSync(statePath, JSON.stringify(newInfo'), false);
});

test('R20-04: probeHttpLikeProxyPort validates TLS certs by default, allows opt-in allowInsecure, and caps response at 4096 bytes', async (t) => {
  const certPair = createSelfSignedHostCert('127.0.0.1');

  const okTlsServer = tls.createServer({ key: certPair.key, cert: certPair.cert }, (sock) => {
    sock.once('data', () => {
      sock.write('HTTP/1.1 200 Connection Established\r\n\r\n');
    });
  });
  await new Promise((resolve) => okTlsServer.listen(0, '127.0.0.1', resolve));
  t.after(() => okTlsServer.close());
  const okPort = okTlsServer.address().port;

  const strictProbe = await modulesConfig.probeHttpLikeProxyPort('127.0.0.1', okPort, {
    useTls: true,
    timeoutMs: 2000
  });
  assert.equal(strictProbe.proxyReachable, false);
  assert.equal(strictProbe.tlsFailed, true);
  assert.equal(strictProbe.errorCode, 'proxy_tls_failed');

  const insecureProbe = await modulesConfig.probeHttpLikeProxyPort('127.0.0.1', okPort, {
    useTls: true,
    allowInsecure: true,
    timeoutMs: 2000
  });
  assert.equal(insecureProbe.proxyReachable, true);
  assert.equal(insecureProbe.tlsEstablished, true);

  let destroyedEarly = false;
  const floodTlsServer = tls.createServer({ key: certPair.key, cert: certPair.cert }, (sock) => {
    sock.on('error', () => { destroyedEarly = true; });
    sock.on('close', () => { destroyedEarly = true; });
    sock.once('data', () => {
      const chunk = Buffer.alloc(1024, 0x41);
      for (let i = 0; i < 64; i++) {
        if (sock.destroyed) break;
        sock.write(chunk);
      }
    });
  });
  await new Promise((resolve) => floodTlsServer.listen(0, '127.0.0.1', resolve));
  t.after(() => floodTlsServer.close());
  const floodPort = floodTlsServer.address().port;

  const floodProbe = await modulesConfig.probeHttpLikeProxyPort('127.0.0.1', floodPort, {
    useTls: true,
    allowInsecure: true,
    timeoutMs: 2000
  });
  assert.equal(modulesConfig.MAX_PROXY_PROBE_RESPONSE_BYTES, 4096);
  assert.equal(floodProbe.ok, false);
  assert.equal(floodProbe.proxyReachable, false);
  assert.equal(floodProbe.protocolInvalid, true);
  assert.equal(floodProbe.errorCode, 'proxy_protocol_invalid');
  assert.equal(floodProbe.error, 'proxy_probe_response_too_large');
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(destroyedEarly, true);
});

test('R20-04: cleanupStaleBundleLockFile preserves lock on EPERM and createFileLock uses isSameLockFileIdentity on release', (t) => {
  const tmpDir = makeTempDir('acv-r20-lock-');
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const bundleAsar = path.join(tmpDir, 'Antigravity.app', 'Contents', 'Resources', 'app.asar');
  fs.mkdirSync(path.dirname(bundleAsar), { recursive: true });
  fs.writeFileSync(bundleAsar, 'stub', 'utf8');
  const legacyLock = bundleAsar + '.lock';
  fs.writeFileSync(legacyLock, '999998', 'utf8');

  const keptOnEperm = modulesConfig.cleanupStaleBundleLockFile(bundleAsar, {
    _kill: () => {
      const err = new Error('operation not permitted');
      err.code = 'EPERM';
      throw err;
    }
  });
  assert.equal(keptOnEperm, false);
  assert.equal(fs.existsSync(legacyLock), true);

  const removedOnEsrch = modulesConfig.cleanupStaleBundleLockFile(bundleAsar, {
    _kill: () => {
      const err = new Error('no such process');
      err.code = 'ESRCH';
      throw err;
    }
  });
  assert.equal(removedOnEsrch, true);
  assert.equal(fs.existsSync(legacyLock), false);

  const normalLockPath = path.join(tmpDir, 'normal.lock');
  const lockA = modulesConfig.createFileLock(normalLockPath);
  assert.equal(fs.existsSync(normalLockPath), true);
  lockA.release();
  assert.equal(fs.existsSync(normalLockPath), false);

  const replacedLockPath = path.join(tmpDir, 'replaced.lock');
  const lockB = modulesConfig.createFileLock(replacedLockPath);
  fs.unlinkSync(replacedLockPath);
  fs.writeFileSync(replacedLockPath, 'other-owner-pid-longer', 'utf8');
  lockB.release();
  assert.equal(fs.existsSync(replacedLockPath), true);
  assert.equal(fs.readFileSync(replacedLockPath, 'utf8'), 'other-owner-pid-longer');
});

test('R20-05: openUrlInDefaultBrowser enforces loopback URLs, blocks real spawn in test mode, and uses rundll32.exe on win32 without cmd.exe', (t) => {
  const realSpawnSpy = t.mock.method(cp, 'spawn', () => {
    throw new Error('real browser spawn must never execute');
  });

  for (const badUrl of [
    'https://evil.example/path',
    'http://192.168.1.10:56780/',
    'file:///C:/Windows/win.ini',
    'javascript:alert(1)',
    'http://user:pass@127.0.0.1:56780/',
    'http://127.0.0.1:56780/\r\ncalc'
  ]) {
    assert.equal(
      cliUi.openUrlInDefaultBrowser(badUrl, {
        platform: 'win32',
        env: { AG_NO_BROWSER_OPEN: '' },
        spawn: () => { throw new Error(`disallowed URL reached spawn: ${badUrl}`); }
      }),
      false
    );
  }

  assert.equal(
    cliUi.openUrlInDefaultBrowser('http://127.0.0.1:56780/', {
      platform: 'win32',
      env: {}
    }),
    false
  );
  assert.equal(realSpawnSpy.mock.callCount(), 0);

  const calls = [];
  const mockSpawn = (cmd, args, opts) => {
    calls.push({ cmd, args, opts });
    const child = new EventEmitter();
    child.unref = () => {};
    return child;
  };

  const trickyLoopbackUrl = 'http://127.0.0.1:56780/?sessionId=abc&foo=bar|baz^qux';
  const openedWin = cliUi.openUrlInDefaultBrowser(trickyLoopbackUrl, {
    platform: 'win32',
    env: { AG_NO_BROWSER_OPEN: '', AG_METER_TEST_MODE: '1' },
    spawn: mockSpawn
  });
  assert.equal(openedWin, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].cmd, 'rundll32.exe');
  assert.deepEqual(calls[0].args, ['url.dll,FileProtocolHandler', new URL(trickyLoopbackUrl).href]);
  assert.equal(calls[0].opts.shell, undefined);

  const openedIpv6 = cliUi.openUrlInDefaultBrowser('http://[::1]:56780/?s=1', {
    platform: 'win32',
    env: { AG_NO_BROWSER_OPEN: '', AG_METER_TEST_MODE: '1' },
    spawn: mockSpawn
  });
  assert.equal(openedIpv6, true);
  assert.equal(calls[1].cmd, 'rundll32.exe');
  assert.equal(realSpawnSpy.mock.callCount(), 0);
});

test('R20-05: startCliUiServer verifies /api/status ok and pid before reusing and writeRunningUiServer writes atomically with 0o600', async (t) => {
  const tmpDir = makeTempDir('acv-r20-ui-');
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const stateDir = path.join(tmpDir, 'state');
  const agCliDir = path.join(tmpDir, 'cli');
  const agDir = path.join(tmpDir, 'ag');

  const writeModes = [];
  const renamed = [];
  const wrappedFs = {
    ...fs,
    writeFileSync(p, data, opts) {
      writeModes.push({ path: p, mode: opts && typeof opts === 'object' ? opts.mode : null });
      return fs.writeFileSync(p, data, opts);
    },
    renameSync(src, dest) {
      renamed.push({ src, dest });
      return fs.renameSync(src, dest);
    }
  };
  cliUi.writeRunningUiServer({ port: 59001, pid: process.pid, url: 'http://127.0.0.1:59001' }, stateDir, { fs: wrappedFs });
  assert.equal(writeModes.length, 1);
  assert.equal(writeModes[0].mode, 0o600);
  assert.equal(renamed.length, 1);
  assert.notEqual(renamed[0].src, renamed[0].dest);

  const imposterServer = http.createServer((req, res) => {
    if (req.url === '/api/status') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, pid: process.pid + 12345 }));
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise((resolve) => imposterServer.listen(0, '127.0.0.1', resolve));
  t.after(() => imposterServer.close());
  const imposterPort = imposterServer.address().port;

  cliUi.writeRunningUiServer({ port: imposterPort, pid: process.pid, url: `http://127.0.0.1:${imposterPort}` }, stateDir);

  const freshSrv = await cliUi.startCliUiServer({
    port: imposterPort,
    noOpen: true,
    stateDir,
    agCliDir,
    agDir
  });
  t.after(() => freshSrv.close());
  assert.equal(freshSrv.ok, true);
  assert.equal(freshSrv.reused, false);
  assert.notEqual(freshSrv.port, imposterPort);

  const reusedSrv = await cliUi.startCliUiServer({
    port: freshSrv.port,
    noOpen: true,
    stateDir,
    agCliDir,
    agDir
  });
  assert.equal(reusedSrv.ok, true);
  assert.equal(reusedSrv.reused, true);
  assert.equal(reusedSrv.port, freshSrv.port);
  assert.equal(reusedSrv.pid, process.pid);
});
