'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const https = require('node:https');
const net = require('node:net');
const crypto = require('node:crypto');
const { EventEmitter } = require('node:events');

process.env.AG_METER_TEST_MODE = '1';

const {
  requestGithubUrl,
  fetchOfficialReleasesWithFallback,
  parseRawManifestRelease,
  isPreResponseTransientNetworkError,
  isAllowedDownloadRedirectUrl,
  checkUpdateAsync,
  applyUpdateAsync,
  OFFICIAL_RELEASES_API,
  OFFICIAL_RELEASES_ATOM,
  OFFICIAL_RELEASES_LATEST,
  OFFICIAL_RELEASES_WEB_BASE,
  OFFICIAL_RAW_MANIFEST_URL,
  LIVE_RUNTIME_FILES
} = require('../lib/meter-collector');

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

function startFlakyTlsDropConnectProxy(dropFirstCount = 1) {
  return new Promise((resolve) => {
    let connectAttempts = 0;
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
        connectAttempts += 1;
        if (connectAttempts <= dropFirstCount) {
          clientSock.write('HTTP/1.1 200 Connection Established\r\n\r\n', () => {
            clientSock.destroy();
          });
          return;
        }
        const targetHost = match[1];
        const targetPort = Number(match[2]);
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
        port: server.address().port,
        getConnectAttempts: () => connectAttempts,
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
    const server = https.createServer({ key: certPair.key, cert: certPair.cert }, (req, res) => {
      requestCount += 1;
      if (req.url === '/stream.bin') {
        const body = Buffer.from('issue560-stream-payload-verified', 'utf8');
        res.writeHead(200, {
          'Content-Type': 'application/octet-stream',
          'Content-Length': String(body.length),
          Connection: 'close'
        });
        res.end(body);
        return;
      }
      const payload = JSON.stringify([{ tag_name: 'v1.1.62', draft: false, prerelease: false, body: 'ok', assets: [] }]);
      res.writeHead(200, {
        'Content-Type': 'application/json',
        'Content-Length': String(Buffer.byteLength(payload)),
        Connection: 'close'
      });
      res.end(payload);
    });
    server.listen(0, '127.0.0.1', () => {
      resolve({
        port: server.address().port,
        getRequestCount: () => requestCount,
        close: () => new Promise((r) => {
          if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
          server.close(r);
        })
      });
    });
  });
}

function buildFakeLiveExtractFn(version) {
  return async (_zipPath, extractDir) => {
    for (const file of LIVE_RUNTIME_FILES) {
      const target = path.join(extractDir, file);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(
        target,
        file === 'package.json'
          ? JSON.stringify({ name: 'antigravity-context-viewer', version })
          : `fixture ${file}`,
        'utf8'
      );
    }
    return { status: 0 };
  };
}

test('Issue #560 1: 代理 CONNECT 成功但 TLS 握手断连时自动快速重试并在 auto 模式直连回退，strict custom 模式不越界直连', async () => {
  const certPair = createSelfSignedHostCert('127.0.0.1');
  const upstream = await startLocalTlsUpstream(certPair);
  const retryableProxy = await startFlakyTlsDropConnectProxy(1);
  const alwaysDropProxy = await startFlakyTlsDropConnectProxy(99);
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-issue560-tls-'));
  const emptyPluginCfg = { candidates: [path.join(tmpDir, 'nonexistent-modules.json')] };
  const targetUrl = `https://127.0.0.1:${upstream.port}/releases`;
  const streamUrl = `https://127.0.0.1:${upstream.port}/stream.bin`;

  try {
    assert.equal(
      isPreResponseTransientNetworkError(new Error('Client network socket disconnected before secure TLS connection was established')),
      true
    );
    assert.equal(
      isPreResponseTransientNetworkError(Object.assign(new Error('self-signed certificate'), { code: 'DEPTH_ZERO_SELF_SIGNED_CERT' })),
      false
    );

    const retryHops = [];
    const retryBody = await requestGithubUrl(targetUrl, {
      updateProxyMode: 'custom',
      proxyUrl: `http://127.0.0.1:${retryableProxy.port}`,
      noProxy: '',
      ca: certPair.cert,
      rejectUnauthorized: true,
      proxyConfigOptions: emptyPluginCfg,
      _hopTrace: retryHops,
      timeout: 5000
    });
    assert.match(retryBody, /v1\.1\.62/);
    assert.equal(retryableProxy.getConnectAttempts(), 2);
    assert.equal(retryHops.length, 2);
    assert.equal(retryHops[0].outcome, 'retry');
    assert.equal(retryHops[1].outcome, 'ok');

    const streamProxy = await startFlakyTlsDropConnectProxy(1);
    try {
      const outPath = path.join(tmpDir, 'stream.bin');
      const outStream = fs.createWriteStream(outPath);
      const streamHops = [];
      await requestGithubUrl(streamUrl, {
        updateProxyMode: 'custom',
        proxyUrl: `http://127.0.0.1:${streamProxy.port}`,
        noProxy: '',
        ca: certPair.cert,
        rejectUnauthorized: true,
        proxyConfigOptions: emptyPluginCfg,
        streamTo: outStream,
        _hopTrace: streamHops,
        timeout: 5000
      });
      assert.equal(fs.readFileSync(outPath, 'utf8'), 'issue560-stream-payload-verified');
      assert.equal(streamProxy.getConnectAttempts(), 2);
      assert.equal(streamHops[0].outcome, 'retry');
      assert.equal(streamHops[1].outcome, 'ok');
    } finally {
      await streamProxy.close();
    }

    const fallbackHops = [];
    const autoBody = await requestGithubUrl(targetUrl, {
      updateProxyMode: 'auto',
      allowSystemProxyInTests: true,
      env: { HTTPS_PROXY: `http://127.0.0.1:${alwaysDropProxy.port}`, NO_PROXY: '' },
      noProxy: '',
      ca: certPair.cert,
      rejectUnauthorized: true,
      proxyConfigOptions: emptyPluginCfg,
      _hopTrace: fallbackHops,
      timeout: 5000
    });
    assert.match(autoBody, /v1\.1\.62/);
    assert.equal(alwaysDropProxy.getConnectAttempts(), 2);
    assert.equal(fallbackHops.length, 3);
    assert.equal(fallbackHops[0].outcome, 'retry');
    assert.equal(fallbackHops[1].outcome, 'fallback_direct');
    assert.equal(fallbackHops[2].outcome, 'ok');
    assert.equal(fallbackHops[2].proxySource, 'disabled');

    const upstreamCountBeforeCustomFail = upstream.getRequestCount();
    const customFailHops = [];
    await assert.rejects(
      () => requestGithubUrl(targetUrl, {
        updateProxyMode: 'custom',
        proxyUrl: `http://127.0.0.1:${alwaysDropProxy.port}`,
        noProxy: '',
        ca: certPair.cert,
        rejectUnauthorized: true,
        proxyConfigOptions: emptyPluginCfg,
        _hopTrace: customFailHops,
        timeout: 5000
      }),
      /TLS|disconnected|socket|ECONNRESET|hang up/i
    );
    assert.equal(upstream.getRequestCount(), upstreamCountBeforeCustomFail);
    assert.equal(customFailHops.length, 2);
    assert.equal(customFailHops[0].outcome, 'retry');
    assert.equal(customFailHops[1].outcome, 'error');

    const certErrHops = [];
    await assert.rejects(
      () => requestGithubUrl(targetUrl, {
        updateProxyMode: 'direct',
        rejectUnauthorized: true,
        proxyConfigOptions: emptyPluginCfg,
        _hopTrace: certErrHops,
        timeout: 5000
      })
    );
    assert.equal(certErrHops.length, 1);
  } finally {
    await retryableProxy.close();
    await alwaysDropProxy.close();
    await upstream.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Issue #560 2: API 403 限流且 atom/latest 均 TLS 断连时回退 raw.githubusercontent.com 成功检查与校验升级', async () => {
  assert.equal(isAllowedDownloadRedirectUrl(OFFICIAL_RAW_MANIFEST_URL), true);
  assert.throws(() => parseRawManifestRelease(JSON.stringify({ version: 'not-a-semver' })));
  assert.throws(() => parseRawManifestRelease(JSON.stringify({ version: '1.1.62-beta.1' })));

  const stageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-issue560-raw-'));
  const pkgName = 'antigravity-context-viewer_1.1.62_windows_amd64.zip';
  const fakeZipBuf = Buffer.from('issue560-raw-manifest-release-zip', 'utf8');
  const fakeZipSha = crypto.createHash('sha256').update(fakeZipBuf).digest('hex');
  const seenUrls = [];

  const mockFetcher = async (url, opts = {}) => {
    seenUrls.push(url);
    if (url === OFFICIAL_RELEASES_API) {
      const err = new Error('GitHub HTTP 403: API rate limit exceeded');
      err.statusCode = 403;
      throw err;
    }
    if (url === OFFICIAL_RELEASES_ATOM || url === OFFICIAL_RELEASES_LATEST) {
      throw new Error('Client network socket disconnected before secure TLS connection was established');
    }
    if (url === OFFICIAL_RAW_MANIFEST_URL) {
      return JSON.stringify({ name: 'antigravity-context-viewer', version: '1.1.62' });
    }
    if (opts.streamTo && url.endsWith('/v1.1.62/checksums.txt')) {
      opts.streamTo.end(`${fakeZipSha}  ${pkgName}\n`);
      await new Promise((r) => opts.streamTo.once('finish', r));
      return;
    }
    if (opts.streamTo && url.endsWith(`/v1.1.62/${pkgName}`)) {
      opts.streamTo.end(fakeZipBuf);
      await new Promise((r) => opts.streamTo.once('finish', r));
      return;
    }
    throw new Error(`unexpected url: ${url}`);
  };

  try {
    const checkRes = await checkUpdateAsync({
      force: true,
      currentVersion: '1.1.56',
      installedVersion: '1.1.56',
      allowBetaUpdates: false,
      _requestGithubUrl: mockFetcher
    });
    assert.equal(checkRes.ok, true, checkRes.error);
    assert.equal(checkRes.hasUpdate, true);
    assert.equal(checkRes.latestVersion, '1.1.62');
    assert.equal(checkRes.tagName, 'v1.1.62');
    assert.equal(checkRes.source, 'raw_manifest');
    assert.equal(checkRes.apiRateLimited, true);
    assert.ok(Array.isArray(checkRes.assets) && checkRes.assets.some(a => a.name === 'checksums.txt'));
    assert.equal(seenUrls.some(u => u.includes('/expanded_assets/')), false);

    const applyRes = await applyUpdateAsync({
      currentVersion: '1.1.56',
      platform: 'win32',
      arch: 'x64',
      liveOnly: true,
      allowBetaUpdates: false,
      stateDir: stageDir,
      _requestGithubUrl: mockFetcher,
      _extractZip: buildFakeLiveExtractFn('1.1.62')
    });
    assert.equal(applyRes.ok, true, applyRes.error);
    assert.equal(applyRes.version, '1.1.62');
    assert.equal(applyRes.liveStaged, true);

    await assert.rejects(
      () => fetchOfficialReleasesWithFallback({
        currentVersion: '1.1.56',
        allowBetaUpdates: true,
        _requestGithubUrl: mockFetcher
      }),
      /官方网页通道回退亦失败/
    );
  } finally {
    fs.rmSync(stageDir, { recursive: true, force: true });
  }
});

test('Issue #560 3: 4 条元数据通道全挂时 applyUpdateAsync 凭已知目标版本或未过期缓存直装兜底并严格核验 SHA-256', async () => {
  const stageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-issue560-known-'));
  const pkgName62 = 'antigravity-context-viewer_1.1.62_windows_amd64.zip';
  const fakeZip62 = Buffer.from('issue560-known-version-zip-62', 'utf8');
  const fakeSha62 = crypto.createHash('sha256').update(fakeZip62).digest('hex');

  const pkgName64 = 'antigravity-context-viewer_1.1.64_windows_amd64.zip';
  const fakeZip64 = Buffer.from('issue560-cached-version-zip-64', 'utf8');
  const fakeSha64 = crypto.createHash('sha256').update(fakeZip64).digest('hex');

  const allMetadataFailFetcher = async (url, opts = {}) => {
    if (url === OFFICIAL_RELEASES_API) {
      const err = new Error('GitHub HTTP 403: API rate limit exceeded');
      err.statusCode = 403;
      throw err;
    }
    if (url === OFFICIAL_RELEASES_ATOM || url === OFFICIAL_RELEASES_LATEST || url === OFFICIAL_RAW_MANIFEST_URL) {
      throw new Error('Client network socket disconnected before secure TLS connection was established');
    }
    if (opts.streamTo && url.endsWith('/v1.1.62/checksums.txt')) {
      opts.streamTo.end(`${fakeSha62}  ${pkgName62}\n`);
      await new Promise((r) => opts.streamTo.once('finish', r));
      return;
    }
    if (opts.streamTo && url.endsWith(`/v1.1.62/${pkgName62}`)) {
      opts.streamTo.end(fakeZip62);
      await new Promise((r) => opts.streamTo.once('finish', r));
      return;
    }
    if (opts.streamTo && url.endsWith('/v1.1.64/checksums.txt')) {
      opts.streamTo.end(`${fakeSha64}  ${pkgName64}\n`);
      await new Promise((r) => opts.streamTo.once('finish', r));
      return;
    }
    if (opts.streamTo && url.endsWith(`/v1.1.64/${pkgName64}`)) {
      opts.streamTo.end(fakeZip64);
      await new Promise((r) => opts.streamTo.once('finish', r));
      return;
    }
    throw new Error(`unexpected url: ${url}`);
  };

  try {
    const directKnownRes = await applyUpdateAsync({
      version: '1.1.62',
      currentVersion: '1.1.56',
      platform: 'win32',
      arch: 'x64',
      liveOnly: true,
      stateDir: stageDir,
      _requestGithubUrl: allMetadataFailFetcher,
      _extractZip: buildFakeLiveExtractFn('1.1.62')
    });
    assert.equal(directKnownRes.ok, true, directKnownRes.error);
    assert.equal(directKnownRes.version, '1.1.62');
    assert.equal(directKnownRes.liveStaged, true);

    const seenBadShaUrls = [];
    const badShaRes = await applyUpdateAsync({
      release: {
        tagName: 'v1.1.63',
        assets: [
          { name: 'checksums.txt', browser_download_url: 'https://evil.example.com/checksums.txt' }
        ]
      },
      currentVersion: '1.1.56',
      platform: 'win32',
      arch: 'x64',
      liveOnly: true,
      stateDir: stageDir,
      _requestGithubUrl: async (url, opts = {}) => {
        seenBadShaUrls.push(url);
        if (opts.streamTo && url.endsWith('/v1.1.63/checksums.txt')) {
          opts.streamTo.end(`${'0'.repeat(64)}  antigravity-context-viewer_1.1.63_windows_amd64.zip\n`);
          await new Promise((r) => opts.streamTo.once('finish', r));
          return;
        }
        if (opts.streamTo && url.endsWith('/v1.1.63/antigravity-context-viewer_1.1.63_windows_amd64.zip')) {
          opts.streamTo.end(Buffer.from('tampered-zip-payload', 'utf8'));
          await new Promise((r) => opts.streamTo.once('finish', r));
          return;
        }
        throw new Error('Client network socket disconnected before secure TLS connection was established');
      }
    });
    assert.equal(badShaRes.ok, false);
    assert.match(badShaRes.error, /SHA-256 校验失败/);
    assert.equal(seenBadShaUrls.some(u => u.includes('evil.example.com')), false);

    const primedCheck = await checkUpdateAsync({
      force: true,
      currentVersion: '1.1.56',
      installedVersion: '1.1.56',
      _requestGithubUrl: async () => JSON.stringify([{
        tag_name: 'v1.1.64',
        draft: false,
        prerelease: false,
        assets: []
      }])
    });
    assert.equal(primedCheck.ok, true);
    assert.equal(primedCheck.latestVersion, '1.1.64');

    const cachedFallbackRes = await applyUpdateAsync({
      currentVersion: '1.1.56',
      platform: 'win32',
      arch: 'x64',
      liveOnly: true,
      stateDir: stageDir,
      _requestGithubUrl: allMetadataFailFetcher,
      _extractZip: buildFakeLiveExtractFn('1.1.64')
    });
    assert.equal(cachedFallbackRes.ok, true, cachedFallbackRes.error);
    assert.equal(cachedFallbackRes.version, '1.1.64');

    const noTargetRes = await applyUpdateAsync({
      currentVersion: '1.1.56',
      platform: 'win32',
      arch: 'x64',
      liveOnly: true,
      stateDir: stageDir,
      _requestGithubUrl: allMetadataFailFetcher
    });
    assert.equal(noTargetRes.ok, false);
    assert.match(noTargetRes.error, /查询官方发布信息失败/);
    assert.equal(noTargetRes.apiRateLimited, true);
  } finally {
    fs.rmSync(stageDir, { recursive: true, force: true });
  }
});

test('Issue #560 4: 官方发布 API 复用本机社区 GitHub OAuth Token 并在 401/403 Bad credentials 时剥离匿名重试', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-issue560-oauth-'));
  const oauthStorePath = path.join(tmpDir, 'community_github_oauth_v1.json');
  fs.writeFileSync(oauthStorePath, JSON.stringify({
    version: 1,
    token: 'gho_testCommunityOAuthToken560',
    login: 'tester'
  }), 'utf8');

  const origRequest = https.request;
  const origGhToken = process.env.GITHUB_TOKEN;
  const origGhToken2 = process.env.GH_TOKEN;
  delete process.env.GITHUB_TOKEN;
  delete process.env.GH_TOKEN;

  try {
    let scenario = 'valid';
    const seenCalls = [];
    https.request = (opts, cb) => {
      seenCalls.push({
        hostname: opts.hostname,
        path: opts.path,
        auth: opts.headers?.Authorization || null
      });
      const req = new EventEmitter();
      req.setTimeout = () => { };
      req.write = () => { };
      req.destroy = (err) => { process.nextTick(() => req.emit('error', err)); };
      req.end = () => {
        const res = new EventEmitter();
        res.resume = () => { };
        res.complete = true;
        if (scenario === 'expired401' && opts.headers?.Authorization) {
          res.statusCode = 401;
          res.headers = {};
          process.nextTick(() => {
            cb(res);
            res.emit('data', Buffer.from(JSON.stringify({ message: 'Bad credentials' })));
            res.emit('end');
          });
          return;
        }
        if (scenario === 'badCreds403' && opts.headers?.Authorization) {
          res.statusCode = 403;
          res.headers = {};
          process.nextTick(() => {
            cb(res);
            res.emit('data', Buffer.from(JSON.stringify({ message: 'Bad credentials' })));
            res.emit('end');
          });
          return;
        }
        res.statusCode = 200;
        res.headers = {};
        process.nextTick(() => {
          cb(res);
          res.emit('data', Buffer.from(JSON.stringify([{ tag_name: 'v1.1.62', draft: false, prerelease: false, assets: [] }])));
          res.emit('end');
        });
      };
      return req;
    };

    const okBody = await requestGithubUrl(OFFICIAL_RELEASES_API, {
      allowCommunityGithubTokenInTests: true,
      oauthStorePath,
      useProxy: false
    });
    assert.match(okBody, /v1\.1\.62/);
    assert.equal(seenCalls[0].auth, 'Bearer gho_testCommunityOAuthToken560');

    await requestGithubUrl(OFFICIAL_RELEASES_API, {
      oauthStorePath,
      useProxy: false
    });
    assert.equal(seenCalls[1].auth, null);

    await requestGithubUrl('https://api.github.com/repos/other-owner/other-repo/releases', {
      allowCommunityGithubTokenInTests: true,
      oauthStorePath,
      useProxy: false
    });
    assert.equal(seenCalls[2].auth, null);

    scenario = 'expired401';
    const hops401 = [];
    const recovered401 = await requestGithubUrl(OFFICIAL_RELEASES_API, {
      allowCommunityGithubTokenInTests: true,
      oauthStorePath,
      useProxy: false,
      _hopTrace: hops401
    });
    assert.match(recovered401, /v1\.1\.62/);
    assert.equal(seenCalls[3].auth, 'Bearer gho_testCommunityOAuthToken560');
    assert.equal(seenCalls[4].auth, null);
    assert.equal(hops401.length, 2);
    assert.equal(hops401[0].outcome, 'retry_anonymous');
    assert.equal(hops401[1].outcome, 'ok');

    scenario = 'badCreds403';
    const hops403 = [];
    const recovered403 = await requestGithubUrl(OFFICIAL_RELEASES_API, {
      allowCommunityGithubTokenInTests: true,
      oauthStorePath,
      useProxy: false,
      _hopTrace: hops403
    });
    assert.match(recovered403, /v1\.1\.62/);
    assert.equal(seenCalls[5].auth, 'Bearer gho_testCommunityOAuthToken560');
    assert.equal(seenCalls[6].auth, null);
    assert.equal(hops403.length, 2);
    assert.equal(hops403[0].outcome, 'retry_anonymous');
    assert.equal(hops403[1].outcome, 'ok');
  } finally {
    https.request = origRequest;
    if (origGhToken !== undefined) process.env.GITHUB_TOKEN = origGhToken;
    if (origGhToken2 !== undefined) process.env.GH_TOKEN = origGhToken2;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
