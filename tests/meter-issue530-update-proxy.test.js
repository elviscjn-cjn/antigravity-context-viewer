'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const https = require('node:https');
const net = require('node:net');
const crypto = require('node:crypto');

process.env.AG_METER_TEST_MODE = '1';

const {
  getPluginSettings,
  savePluginSettings,
  normalizeUpdateProxyMode,
  normalizeUpdateProxyUrlInput,
  requestGithubUrl,
  fetchOfficialReleasesWithFallback,
  resolveAssetsForWebRelease,
  checkUpdateAsync,
  applyUpdateAsync,
  OFFICIAL_RELEASES_API,
  OFFICIAL_RELEASES_ATOM,
  OFFICIAL_RELEASES_LATEST,
  OFFICIAL_RELEASES_WEB_BASE,
  LIVE_RUNTIME_FILES
} = require('../lib/meter-collector');
const { createLiveRequestHandler } = require('../lib/live-host');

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
    const str = String(d.getUTCFullYear()).slice(-2) +
      pad(d.getUTCMonth() + 1) + pad(d.getUTCDate()) +
      pad(d.getUTCHours()) + pad(d.getUTCMinutes()) + pad(d.getUTCSeconds()) + 'Z';
    return tlv(0x17, Buffer.from(str, 'ascii'));
  };

  const sha256WithRsaAlg = seq(oid([1, 2, 840, 113549, 1, 1, 11]), Buffer.from([0x05, 0x00]));
  const name = seq(set(seq(oid([2, 5, 4, 3]), tlv(0x0c, Buffer.from(hostname, 'utf8')))));
  const now = new Date(Date.now() - 60000);
  const later = new Date(Date.now() + 7 * 86400 * 1000);
  const sanVal = net.isIPv4(hostname)
    ? seq(tlv(0x87, Buffer.from(hostname.split('.').map(Number))))
    : seq(tlv(0x82, Buffer.from(hostname, 'ascii')));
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

function startLocalConnectProxy() {
  return new Promise((resolve) => {
    const connectTargets = [];
    const activeSockets = new Set();
    const server = net.createServer((clientSock) => {
      activeSockets.add(clientSock);
      clientSock.once('close', () => activeSockets.delete(clientSock));
      let head = Buffer.alloc(0);
      const onData = (chunk) => {
        head = Buffer.concat([head, chunk]);
        const idx = head.indexOf('\r\n\r\n');
        if (idx === -1) return;
        clientSock.removeListener('data', onData);
        const reqHead = head.slice(0, idx).toString('utf8');
        const rest = head.slice(idx + 4);
        const firstLine = reqHead.split('\r\n')[0] || '';
        const match = firstLine.match(/^CONNECT\s+([^:\s]+):(\d+)\s+HTTP\/1\.[01]/i);
        if (!match) {
          clientSock.end('HTTP/1.1 400 Bad Request\r\n\r\n');
          return;
        }
        const targetHost = match[1];
        const targetPort = Number(match[2]);
        connectTargets.push(`${targetHost}:${targetPort}`);
        const upstream = net.connect(targetPort, targetHost, () => {
          activeSockets.add(upstream);
          upstream.once('close', () => activeSockets.delete(upstream));
          clientSock.write('HTTP/1.1 200 Connection Established\r\n\r\n');
          if (rest.length > 0) upstream.write(rest);
          upstream.pipe(clientSock);
          clientSock.pipe(upstream);
        });
        upstream.on('error', () => {
          try { clientSock.destroy(); } catch { }
        });
        clientSock.on('error', () => {
          try { upstream.destroy(); } catch { }
        });
      };
      clientSock.on('data', onData);
    });
    server.listen(0, '127.0.0.1', () => {
      resolve({
        server,
        port: server.address().port,
        connectTargets,
        close: () => new Promise((r) => {
          for (const sock of activeSockets) {
            try { sock.destroy(); } catch { }
          }
          activeSockets.clear();
          server.close(r);
        })
      });
    });
  });
}

function startLocalTlsUpstream(certPair) {
  return new Promise((resolve) => {
    let requestCount = 0;
    const serverNames = [];
    const server = https.createServer({ key: certPair.key, cert: certPair.cert }, (req, res) => {
      requestCount += 1;
      serverNames.push(req.socket.servername);
      if (req.url === '/download.bin') {
        const body = Buffer.from('issue530-binary-payload-ok', 'utf8');
        res.writeHead(200, {
          'Content-Type': 'application/octet-stream',
          'Content-Length': String(body.length),
          Connection: 'close'
        });
        res.end(body);
        return;
      }
      const payload = JSON.stringify([{ tag_name: 'v9.9.9', draft: false, prerelease: false, body: 'proxy ok', assets: [] }]);
      res.writeHead(200, {
        'Content-Type': 'application/json',
        'Content-Length': String(Buffer.byteLength(payload)),
        Connection: 'close'
      });
      res.end(payload);
    });
    server.listen(0, '127.0.0.1', () => {
      resolve({
        server,
        port: server.address().port,
        serverNames,
        getRequestCount: () => requestCount,
        close: () => new Promise((r) => {
          if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
          server.close(r);
        })
      });
    });
  });
}

function getClosedLoopbackPort() {
  return new Promise((resolve) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => {
      const p = s.address().port;
      s.close(() => resolve(p));
    });
  });
}

test('Issue #530 1: 插件设置 updateProxyMode 与 updateProxyUrl 持久化、无协议头自动补 http:// 与校验', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-issue530-settings-'));
  try {
    const initial = getPluginSettings({ agDir: tmpDir });
    assert.equal(initial.updateProxyMode, 'auto');
    assert.equal(initial.updateProxyUrl, '');
    assert.equal(normalizeUpdateProxyMode('DIRECT'), 'direct');
    assert.equal(normalizeUpdateProxyMode('unknown'), 'auto');

    const bareSave = savePluginSettings(
      { updateProxyMode: 'custom', updateProxyUrl: '127.0.0.1:7890' },
      { agDir: tmpDir }
    );
    assert.equal(bareSave.ok, true);
    assert.equal(bareSave.uiPreferences.updateProxyMode, 'custom');
    assert.equal(bareSave.uiPreferences.updateProxyUrl, 'http://127.0.0.1:7890');

    const loaded1 = getPluginSettings({ agDir: tmpDir });
    assert.equal(loaded1.updateProxyMode, 'custom');
    assert.equal(loaded1.updateProxyUrl, 'http://127.0.0.1:7890');

    const socksSave = savePluginSettings(
      { updateProxyMode: 'custom', updateProxyUrl: 'socks5h://127.0.0.1:1080' },
      { agDir: tmpDir }
    );
    assert.equal(socksSave.ok, true);
    assert.equal(socksSave.uiPreferences.updateProxyUrl, 'socks5h://127.0.0.1:1080');

    const clearSave = savePluginSettings(
      { updateProxyMode: 'direct', updateProxyUrl: '' },
      { agDir: tmpDir }
    );
    assert.equal(clearSave.ok, true);
    assert.equal(clearSave.uiPreferences.updateProxyMode, 'direct');
    assert.equal(clearSave.uiPreferences.updateProxyUrl, '');

    const badProto = savePluginSettings(
      { updateProxyMode: 'custom', updateProxyUrl: 'ftp://127.0.0.1:21' },
      { agDir: tmpDir }
    );
    assert.equal(badProto.ok, false);

    const badPort = savePluginSettings(
      { updateProxyMode: 'custom', updateProxyUrl: 'http://127.0.0.1:99999' },
      { agDir: tmpDir }
    );
    assert.equal(badPort.ok, false);

    const badMode = savePluginSettings({ updateProxyMode: 'socks-only' }, { agDir: tmpDir });
    assert.equal(badMode.ok, false);

    assert.equal(normalizeUpdateProxyUrlInput('127.0.0.1:7897').value, 'http://127.0.0.1:7897');
    assert.equal(normalizeUpdateProxyUrlInput('').value, '');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Issue #530 2: requestGithubUrl 真实本地 HTTP CONNECT 隧道自定义代理、系统代理探测、单测隔离、死代理自动回退直连与直连模式', async () => {
  const certPair = createSelfSignedHostCert('127.0.0.1');
  const proxy = await startLocalConnectProxy();
  const upstream = await startLocalTlsUpstream(certPair);
  const deadPort = await getClosedLoopbackPort();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-issue530-net-'));
  const targetUrl = `https://127.0.0.1:${upstream.port}/releases`;
  const downloadUrl = `https://127.0.0.1:${upstream.port}/download.bin`;
  const emptyPluginCfg = { candidates: [path.join(tmpDir, 'nonexistent-modules.json')] };

  try {
    const customBody = await requestGithubUrl(targetUrl, {
      updateProxyMode: 'custom',
      proxyUrl: `127.0.0.1:${proxy.port}`,
      noProxy: '',
      ca: certPair.cert,
      rejectUnauthorized: true,
      proxyConfigOptions: emptyPluginCfg,
      timeout: 5000
    });
    assert.match(customBody, /v9\.9\.9/);
    assert.equal(upstream.serverNames[0] || '', '', 'IP targets must not send SNI');
    assert.equal(proxy.connectTargets.length, 1);
    assert.equal(proxy.connectTargets[0], `127.0.0.1:${upstream.port}`);

    const dlPath = path.join(tmpDir, 'downloaded.bin');
    const dlStream = fs.createWriteStream(dlPath);
    await requestGithubUrl(downloadUrl, {
      updateProxyMode: 'custom',
      proxyUrl: `http://127.0.0.1:${proxy.port}`,
      noProxy: '',
      rejectUnauthorized: false,
      proxyConfigOptions: emptyPluginCfg,
      streamTo: dlStream,
      timeout: 5000
    });
    assert.equal(fs.readFileSync(dlPath, 'utf8'), 'issue530-binary-payload-ok');
    assert.equal(proxy.connectTargets.length, 2);

    await assert.rejects(
      () => requestGithubUrl(targetUrl, {
        updateProxyMode: 'custom',
        proxyUrl: 'ftp://127.0.0.1:7890',
        noProxy: '',
        rejectUnauthorized: false,
        proxyConfigOptions: emptyPluginCfg
      }),
      /代理地址/
    );

    await assert.rejects(
      () => requestGithubUrl(targetUrl, {
        updateProxyMode: 'custom',
        proxyUrl: '',
        noProxy: '',
        rejectUnauthorized: false,
        proxyConfigOptions: emptyPluginCfg
      }),
      /不能为空/
    );

    await assert.rejects(
      () => requestGithubUrl(targetUrl, {
        updateProxyMode: 'custom',
        proxyUrl: `http://127.0.0.1:${deadPort}`,
        noProxy: '',
        rejectUnauthorized: false,
        proxyConfigOptions: emptyPluginCfg,
        timeout: 1500
      }),
      (err) => Boolean(err && err.diagnostics && err.diagnostics.timeoutPhase === 'proxy_tunnel_connect')
    );

    const mockRegExec = () => [
      'HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings',
      '    ProxyEnable    REG_DWORD    0x1',
      `    ProxyServer    REG_SZ    127.0.0.1:${proxy.port}`
    ].join('\r\n');

    const autoSysBody = await requestGithubUrl(targetUrl, {
      updateProxyMode: 'auto',
      allowSystemProxyInTests: true,
      platform: 'win32',
      env: {},
      execFileSync: mockRegExec,
      systemProxyOptions: {
        platform: 'win32',
        env: {},
        execFileSync: mockRegExec,
        bypassCache: true
      },
      noProxy: '',
      rejectUnauthorized: false,
      proxyConfigOptions: emptyPluginCfg,
      timeout: 5000
    });
    assert.match(autoSysBody, /v9\.9\.9/);
    assert.equal(proxy.connectTargets.length, 3);

    const isolatedBefore = proxy.connectTargets.length;
    const isolatedBody = await requestGithubUrl(targetUrl, {
      updateProxyMode: 'auto',
      platform: 'win32',
      env: { HTTPS_PROXY: `http://127.0.0.1:${proxy.port}` },
      execFileSync: mockRegExec,
      noProxy: '',
      rejectUnauthorized: false,
      proxyConfigOptions: emptyPluginCfg,
      timeout: 5000
    });
    assert.match(isolatedBody, /v9\.9\.9/);
    assert.equal(proxy.connectTargets.length, isolatedBefore);

    const hopTrace = [];
    const fallbackBody = await requestGithubUrl(targetUrl, {
      updateProxyMode: 'auto',
      allowSystemProxyInTests: true,
      env: { HTTPS_PROXY: `http://127.0.0.1:${deadPort}`, NO_PROXY: '' },
      noProxy: '',
      rejectUnauthorized: false,
      proxyConfigOptions: emptyPluginCfg,
      _hopTrace: hopTrace,
      timeout: 3000
    });
    assert.match(fallbackBody, /v9\.9\.9/);
    assert.ok(hopTrace.length >= 2);
    assert.equal(hopTrace[0].outcome, 'fallback_direct');
    assert.equal(hopTrace[0].timeoutPhase, 'proxy_tunnel_connect');
    assert.equal(hopTrace[1].outcome, 'ok');

    const directBefore = proxy.connectTargets.length;
    const directBody = await requestGithubUrl(targetUrl, {
      updateProxyMode: 'direct',
      allowSystemProxyInTests: true,
      env: { HTTPS_PROXY: `http://127.0.0.1:${proxy.port}`, NO_PROXY: '' },
      noProxy: '',
      rejectUnauthorized: false,
      proxyConfigOptions: emptyPluginCfg,
      timeout: 5000
    });
    assert.match(directBody, /v9\.9\.9/);
    assert.equal(proxy.connectTargets.length, directBefore);
  } finally {
    await proxy.close();
    await upstream.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Issue #530 3: fetchOfficialReleasesWithFallback、resolveAssetsForWebRelease、checkUpdateAsync 与 applyUpdateAsync 全链路透传代理参数及缓存隔离', async () => {
  const seenCalls = [];
  const rateLimitErr = new Error('GitHub HTTP 403: API rate limit exceeded');
  rateLimitErr.statusCode = 403;

  const fallbackFetcher = async (url, opts) => {
    seenCalls.push({ url, opts });
    if (url === OFFICIAL_RELEASES_API) throw rateLimitErr;
    if (url === OFFICIAL_RELEASES_ATOM) throw new Error('atom temporarily unavailable');
    if (url === OFFICIAL_RELEASES_LATEST) {
      return {
        data: '<html><title>Release v2.0.0</title></html>',
        finalUrl: `${OFFICIAL_RELEASES_WEB_BASE}/tag/v2.0.0`
      };
    }
    if (url.includes('/expanded_assets/v2.0.0')) {
      return [
        `<a href="/elviscjn-cjn/antigravity-context-viewer/releases/download/v2.0.0/checksums.txt">checksums.txt</a>`,
        `<a href="/elviscjn-cjn/antigravity-context-viewer/releases/download/v2.0.0/antigravity-context-viewer_2.0.0_win32_x64.zip">antigravity-context-viewer_2.0.0_win32_x64.zip</a>`
      ].join('\n');
    }
    throw new Error(`unexpected url: ${url}`);
  };

  const checkRes = await checkUpdateAsync({
    force: true,
    currentVersion: '1.1.28',
    updateProxyMode: 'custom',
    updateProxyUrl: '127.0.0.1:7890',
    noProxy: 'localhost',
    _requestGithubUrl: fallbackFetcher
  });
  assert.equal(checkRes.ok, true);
  assert.equal(checkRes.hasUpdate, true);
  assert.equal(checkRes.latestVersion, '2.0.0');
  assert.equal(seenCalls.length, 4);
  for (const call of seenCalls) {
    assert.equal(call.opts.updateProxyMode, 'custom', `url=${call.url}`);
    assert.equal(call.opts.useProxy, true, `url=${call.url}`);
    assert.equal(call.opts.proxyUrl, 'http://127.0.0.1:7890', `url=${call.url}`);
    assert.equal(call.opts.noProxy, 'localhost', `url=${call.url}`);
    assert.equal(call.opts.allowSystemProxyFallback, false, `url=${call.url}`);
  }

  let cacheFetchCount = 0;
  const cacheFetcher = async (_url, opts) => {
    cacheFetchCount += 1;
    return JSON.stringify([{
      tag_name: 'v2.1.0',
      draft: false,
      prerelease: false,
      body: `proxy=${opts.updateProxyMode}:${opts.proxyUrl || ''}`,
      assets: []
    }]);
  };
  const r1 = await checkUpdateAsync({
    currentVersion: '1.1.28',
    updateProxyMode: 'custom',
    updateProxyUrl: 'http://127.0.0.1:7891',
    _requestGithubUrl: cacheFetcher
  });
  const r2 = await checkUpdateAsync({
    currentVersion: '1.1.28',
    updateProxyMode: 'custom',
    updateProxyUrl: 'http://127.0.0.1:7891',
    _requestGithubUrl: cacheFetcher
  });
  const r3 = await checkUpdateAsync({
    currentVersion: '1.1.28',
    updateProxyMode: 'direct',
    _requestGithubUrl: cacheFetcher
  });
  assert.equal(r1.ok, true);
  assert.equal(r2.ok, true);
  assert.equal(r3.ok, true);
  assert.equal(cacheFetchCount, 2);

  const directFetchCalls = [];
  const fakeZipBuf = Buffer.from('fake-zip-content-issue530', 'utf8');
  const fakeZipSha = crypto.createHash('sha256').update(fakeZipBuf).digest('hex');
  const pkgName = 'antigravity-context-viewer_2.2.0_windows_amd64.zip';
  const applyFetcher = async (url, opts) => {
    directFetchCalls.push({ url, opts });
    if (url === OFFICIAL_RELEASES_API) {
      return JSON.stringify([{
        tag_name: 'v2.2.0',
        draft: false,
        prerelease: false,
        assets: [
          {
            name: 'checksums.txt',
            browser_download_url: `https://github.com/elviscjn-cjn/antigravity-context-viewer/releases/download/v2.2.0/checksums.txt`
          },
          {
            name: pkgName,
            browser_download_url: `https://github.com/elviscjn-cjn/antigravity-context-viewer/releases/download/v2.2.0/${pkgName}`
          }
        ]
      }]);
    }
    if (opts && opts.streamTo) {
      if (url.endsWith('checksums.txt')) {
        opts.streamTo.end(`${fakeZipSha}  ${pkgName}\n`);
      } else {
        opts.streamTo.end(fakeZipBuf);
      }
      await new Promise((r) => opts.streamTo.once('finish', r));
      return;
    }
    throw new Error(`unexpected apply url: ${url}`);
  };

  const stageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-issue530-apply-'));
  try {
    const applyRes = await applyUpdateAsync({
      version: '2.2.0',
      currentVersion: '1.1.28',
      platform: 'win32',
      arch: 'x64',
      liveOnly: true,
      stateDir: stageDir,
      updateProxyMode: 'custom',
      updateProxyUrl: 'socks5://127.0.0.1:1080',
      _requestGithubUrl: applyFetcher,
      _extractZip: async (_zipPath, extractDir) => {
        for (const file of LIVE_RUNTIME_FILES) {
          const target = path.join(extractDir, file);
          fs.mkdirSync(path.dirname(target), { recursive: true });
          fs.writeFileSync(
            target,
            file === 'package.json'
              ? JSON.stringify({ name: 'antigravity-context-viewer', version: '2.2.0' })
              : `fixture ${file}`,
            'utf8'
          );
        }
        return { status: 0 };
      }
    });
    assert.equal(applyRes.ok, true, applyRes.error);
    assert.equal(directFetchCalls.length, 3);
    for (const call of directFetchCalls) {
      assert.equal(call.opts.updateProxyMode, 'custom', `apply url=${call.url}`);
      assert.equal(call.opts.useProxy, true, `apply url=${call.url}`);
      assert.equal(call.opts.proxyUrl, 'socks5://127.0.0.1:1080', `apply url=${call.url}`);
    }
  } finally {
    fs.rmSync(stageDir, { recursive: true, force: true });
  }

  const resolvedWeb = await resolveAssetsForWebRelease(
    { tagName: 'v2.0.0', version: '2.0.0', assets: [] },
    async (url, opts) => {
      assert.equal(opts.updateProxyMode, 'direct');
      assert.equal(opts.useProxy, false);
      return `<a href="/elviscjn-cjn/antigravity-context-viewer/releases/download/v2.0.0/checksums.txt">checksums.txt</a>`;
    },
    8000,
    { updateProxyMode: 'direct', useProxy: false }
  );
  assert.equal(resolvedWeb.assets.length, 1);

  const fallbackDirectCalls = [];
  const fbRes = await fetchOfficialReleasesWithFallback({
    currentVersion: '1.1.28',
    updateProxyMode: 'direct',
    _requestGithubUrl: async (url, opts) => {
      fallbackDirectCalls.push({ url, opts });
      return JSON.stringify([{ tag_name: 'v2.3.0', draft: false, prerelease: false, assets: [] }]);
    }
  });
  assert.equal(fbRes.releases.length, 1);
  assert.equal(fallbackDirectCalls[0].opts.useProxy, false);
  assert.equal(fallbackDirectCalls[0].opts.updateProxyMode, 'direct');
});

test('Issue #530 4: live-host /check-update 与 /apply-update 及 sidecar 白名单完整透传 updateProxyMode 与 updateProxyUrl', async () => {
  const sidecarPath = path.join(__dirname, '..', 'sidecars', 'panel', 'main.mjs');
  const sidecarSrc = fs.readFileSync(sidecarPath, 'utf8');
  assert.match(sidecarSrc, /'\/check-update'/);
  assert.match(sidecarSrc, /'\/apply-update'/);
  assert.match(sidecarSrc, /updateProxyMode/);
  assert.match(sidecarSrc, /updateProxyUrl/);

  let receivedApplyOpts = null;
  const token = 'issue530-live-token';
  const testOrigin = 'http://127.0.0.1:41000';
  const handler = createLiveRequestHandler({
    api: { origin: testOrigin, origins: [testOrigin] },
    secret: token,
    _applyUpdateAsync: async (opts) => {
      receivedApplyOpts = opts;
      return { ok: true, targetVersion: '2.2.0', version: '2.2.0', liveStaged: true };
    }
  });

  const server = http.createServer(handler);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;

  const postRoute = (route, body) => new Promise((resolve, reject) => {
    const raw = JSON.stringify(body);
    const req = http.request({
      hostname: '127.0.0.1',
      port,
      path: route,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(raw),
        Origin: testOrigin,
        'X-AG-Context-Token': token,
        Connection: 'close'
      }
    }, (res) => {
      let data = '';
      res.on('data', c => { data += c; });
      res.on('end', () => resolve(JSON.parse(data)));
    });
    req.on('error', reject);
    req.end(raw);
  });

  try {
    const applyResp = await postRoute('/apply-update', {
      version: '2.2.0',
      updateProxyMode: 'custom',
      updateProxyUrl: 'http://127.0.0.1:7890'
    });
    assert.equal(applyResp.ok, true);
    assert.equal(receivedApplyOpts.updateProxyMode, 'custom');
    assert.equal(receivedApplyOpts.updateProxyUrl, 'http://127.0.0.1:7890');

    const badCheckResp = await postRoute('/check-update', {
      force: true,
      updateProxyMode: 'custom',
      updateProxyUrl: 'ftp://invalid-proxy'
    });
    assert.equal(badCheckResp.ok, false);
    assert.match(String(badCheckResp.error || ''), /代理地址/);
  } finally {
    if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
    await new Promise((r) => server.close(r));
  }
});

test('Issue #530 5: 双端设置页 UI 控件挂载、模式显隐、Enter/change 提交与实时传参校验', () => {
  const ctxUiMod = require('../src/renderer/context-settings-ui');
  const hostSettingsSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'host-settings.js'), 'utf8');
  const templateHtml = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'template.html'), 'utf8');
  const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'main.js'), 'utf8');

  assert.match(templateHtml, /id="update-proxy-mode-group"/);
  assert.match(templateHtml, /data-update-proxy-mode="auto"/);
  assert.match(templateHtml, /data-update-proxy-mode="custom"/);
  assert.match(templateHtml, /data-update-proxy-mode="direct"/);
  assert.match(templateHtml, /id="input-update-proxy-url"/);

  assert.match(hostSettingsSrc, /ag-ns-input-updateProxyUrl/);
  assert.match(mainSrc, /readLiveUpdateProxyConfig/);
  assert.match(mainSrc, /updateProxyMode:\s*liveProxy\.updateProxyMode/);
  assert.match(mainSrc, /updateProxyUrl:\s*liveProxy\.updateProxyUrl/);

  const html = ctxUiMod.buildNativeSettingsPageHtml();
  assert.match(html, /id="ag-ns-row-update-proxy"/);
  assert.match(html, /data-ag-ns-seg="updateProxyMode"/);
  assert.match(html, /data-update-proxy-mode="auto"/);
  assert.match(html, /data-update-proxy-mode="custom"/);
  assert.match(html, /data-update-proxy-mode="direct"/);
  assert.match(html, /id="ag-ns-input-updateProxyUrl"/);

  const listeners = new Map();
  const makeEl = (id, attrs = {}) => {
    const el = {
      id,
      value: '',
      hidden: Boolean(attrs.hidden),
      disabled: false,
      style: {},
      className: attrs.className || '',
      attrs: { ...attrs },
      classList: {
        _set: new Set(String(attrs.className || '').split(/\s+/).filter(Boolean)),
        toggle(c, on) { if (on) this._set.add(c); else this._set.delete(c); },
        contains(c) { return this._set.has(c); },
        add(c) { this._set.add(c); },
        remove(c) { this._set.delete(c); }
      },
      getAttribute(k) { return this.attrs[k] ?? null; },
      setAttribute(k, v) { this.attrs[k] = String(v); },
      removeAttribute(k) { delete this.attrs[k]; },
      addEventListener(ev, fn) {
        if (!listeners.has(id)) listeners.set(id, {});
        const map = listeners.get(id);
        if (!map[ev]) map[ev] = [];
        map[ev].push(fn);
      },
      dispatch(ev, evObj = {}) {
        const list = listeners.get(id)?.[ev] || [];
        for (const fn of list) fn(evObj);
      }
    };
    return el;
  };

  const customWrap = makeEl('ag-ns-update-proxy-custom-wrap', { hidden: true });
  const urlInp = makeEl('ag-ns-input-updateProxyUrl', { 'data-ag-ns-input': 'updateProxyUrl' });
  const fbEl = makeEl('ag-ns-update-proxy-feedback', { hidden: true });
  const byIdMap = new Map([
    ['ag-ns-update-proxy-custom-wrap', customWrap],
    ['ag-ns-input-updateProxyUrl', urlInp],
    ['ag-ns-update-proxy-feedback', fbEl]
  ]);
  const rootEl = {
    activeElement: null,
    getElementById: (id) => byIdMap.get(id) || null,
    querySelector: (sel) => {
      if (sel === '#ag-ns-root') return rootEl;
      return null;
    },
    querySelectorAll: (sel) => {
      if (sel === '[data-ag-ns-input]') return [urlInp];
      return [];
    },
    getAttribute: () => null,
    setAttribute: () => { },
    addEventListener: () => { },
    removeEventListener: () => { },
    classList: { toggle: () => { }, contains: () => false }
  };

  const emitted = [];
  ctxUiMod.initContextSettingsUI(rootEl, {
    onChange: (key, val, meta) => emitted.push({ key, val, meta })
  });

  ctxUiMod.renderContextSettingsUI(rootEl, {
    settings: { updateProxyMode: 'auto', updateProxyUrl: '' },
    status: {}
  });
  assert.equal(customWrap.hidden, true);

  ctxUiMod.renderContextSettingsUI(rootEl, {
    settings: { updateProxyMode: 'custom', updateProxyUrl: 'http://127.0.0.1:7890' },
    status: { updateProxyFeedbackText: 'saved', updateProxyFeedbackTone: 'ok' }
  });
  assert.equal(customWrap.hidden, false);
  assert.equal(urlInp.value, 'http://127.0.0.1:7890');
  assert.equal(fbEl.hidden, false);
  assert.equal(fbEl.textContent, 'saved');

  urlInp.value = '127.0.0.1:10809';
  urlInp.dispatch('input', {});
  urlInp.dispatch('keydown', { key: 'Enter', preventDefault: () => { } });
  assert.equal(emitted.some(e => e.key === 'updateProxyUrl' && e.val === '127.0.0.1:10809' && e.meta?.eventType === 'input'), true);
  assert.equal(emitted.some(e => e.key === 'updateProxyUrl' && e.val === '127.0.0.1:10809' && e.meta?.eventType === 'commit'), true);
});
