'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const childProcess = require('node:child_process');

const {
  ALLOWED_ROUTES,
  createLiveRequestHandler,
  fetchGeminiResetAnnouncementStatus,
  previewConfigBundleNonBlocking
} = require('../lib/live-host');
const configSync = require('../lib/meter-config-sync');
const {
  listSiblingMedia,
  readLocalMediaSlice,
  releaseMediaTicket,
  hasSvgRoot
} = require('../lib/meter-media-preview');

function makeTmpDir(prefix = 'ag-w14-pro2-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function rmDirSafe(dir) {
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch { }
}

async function startHttpServer(handler) {
  const server = http.createServer(handler);
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const addr = server.address();
  return {
    server,
    port: addr.port,
    baseUrl: `http://127.0.0.1:${addr.port}`,
    async close() {
      await new Promise((resolve) => {
        try {
          server.close(() => resolve());
          if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
        } catch {
          resolve();
        }
      });
    }
  };
}

async function invokeHandlerHttp(serverBaseUrl, { method = 'POST', routePath, token, origin, body = null }) {
  const url = `${serverBaseUrl}${routePath}`;
  const headers = {
    Origin: origin,
    'X-AG-Context-Token': token
  };
  const init = { method, headers };
  if (method !== 'GET' && body !== null) {
    headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(body);
  }
  const resp = await fetch(url, init);
  const text = await resp.text();
  let json = null;
  try { json = JSON.parse(text); } catch { }
  return {
    status: resp.status,
    headers: resp.headers,
    text,
    json
  };
}

test('Issue #551: /gemini-reset-status is whitelisted and blocks external calls by default in test mode', async () => {
  assert.ok(ALLOWED_ROUTES.includes('/gemini-reset-status'));
  const cacheStore = new Map();
  const res = await fetchGeminiResetAnnouncementStatus({
    env: { AG_METER_TEST_MODE: '1' },
    cacheStore
  });
  assert.equal(res.ok, false);
  assert.equal(res.errorCode, 'TEST_MODE_OFFLINE');
  assert.equal(res.cached, null);
});

test('Issue #551: parses payload.data.latest_reset, enforces 15min cache, 15s force throttle, 304 ETag renewal, and strict HTTPS sourceUrl', async (t) => {
  let requestCount = 0;
  let lastReqHeaders = null;
  let mode = 'data_nested';
  let currentEtag = '"etag-v1"';

  const mockUpstream = await startHttpServer((req, res) => {
    requestCount += 1;
    lastReqHeaders = req.headers;
    if (mode === 'oversize') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{"pad":"' + 'x'.repeat(70000) + '"}');
      return;
    }
    if (mode === 'slow_timeout') {
      setTimeout(() => {
        if (!res.writableEnded) {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end('{}');
        }
      }, 400).unref();
      return;
    }
    if (mode === 'error_502') {
      res.writeHead(502, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'bad_gateway' }));
      return;
    }
    if (mode === 'not_modified' && req.headers['if-none-match'] === currentEtag) {
      res.writeHead(304, { ETag: currentEtag });
      res.end();
      return;
    }
    if (mode === 'malicious_urls') {
      res.writeHead(200, { 'Content-Type': 'application/json', ETag: '"etag-mal"' });
      res.end(JSON.stringify({
        latest_reset: {
          id: 'reset-top-2',
          kind: 'quota_reset',
          reset_type: 'manual',
          scope: 'global',
          announced_at: '2026-12-25T01:00:00Z',
          text: 'Top level fallback payload',
          verification: 'verified',
          announced: true,
          source: {
            url: 'javascript:alert(1)',
            author: 'bad_actor'
          }
        },
        stats: {
          total: 12,
          last_reset_at: '2026-12-25T01:00:00Z',
          days_since_last: 0,
          avg_interval_days: 7.5
        }
      }));
      return;
    }
    if (mode === 'http_non_tls_url') {
      res.writeHead(200, { 'Content-Type': 'application/json', ETag: '"etag-http"' });
      res.end(JSON.stringify({
        data: {
          latest_reset: {
            id: 'reset-http-3',
            kind: 'quota_reset',
            reset_type: 'scheduled',
            scope: 'pro',
            announced_at: '2026-12-25T02:00:00Z',
            text: 'Non-HTTPS source url should be stripped',
            verification: 'community',
            announced: true,
            source: {
              url: 'http://insecure.example.com/post/1',
              author: 'someone'
            }
          }
        }
      }));
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json', ETag: currentEtag });
    res.end(JSON.stringify({
      data: {
        latest_reset: {
          id: 'reset-2026-12-25',
          kind: 'quota_reset',
          reset_type: 'weekly',
          scope: 'gemini_cli',
          announced_at: '2026-12-24T20:00:00Z',
          text: 'Quota reset confirmed across regions.',
          verification: 'confirmed',
          announced: true,
          source: {
            url: 'https://x.com/gemini_resets/status/1234567890',
            author: '@gemini_resets'
          }
        },
        stats: {
          total: 42,
          last_reset_at: '2026-12-24T20:00:00Z',
          days_since_last: 1,
          avg_interval_days: 6.8
        }
      }
    }));
  });
  t.after(() => mockUpstream.close());

  const upstreamUrl = `${mockUpstream.baseUrl}/api/v1/status?ref=gh-agy-context-viewer`;
  const cacheStore = new Map();
  const t0 = 1766620800000;

  const first = await fetchGeminiResetAnnouncementStatus({
    upstreamUrl,
    cacheStore,
    nowMs: t0
  });
  assert.equal(first.ok, true);
  assert.equal(first.fromCache, false);
  assert.equal(requestCount, 1);
  assert.equal(lastReqHeaders.cookie, undefined);
  assert.equal(lastReqHeaders.authorization, undefined);
  assert.deepEqual(first.latestReset, {
    id: 'reset-2026-12-25',
    kind: 'quota_reset',
    resetType: 'weekly',
    scope: 'gemini_cli',
    announcedAt: '2026-12-24T20:00:00Z',
    text: 'Quota reset confirmed across regions.',
    verification: 'confirmed',
    announced: true,
    sourceUrl: 'https://x.com/gemini_resets/status/1234567890',
    sourceAuthor: '@gemini_resets'
  });
  assert.deepEqual(first.stats, {
    total: 42,
    lastResetAt: '2026-12-24T20:00:00Z',
    daysSinceLast: 1,
    avgIntervalDays: 6.8
  });
  assert.deepEqual(first.attribution, {
    text: 'Gemini Resets',
    url: 'https://gemini-resets.com/zh-CN?ref=gh-agy-context-viewer'
  });

  const cachedHit = await fetchGeminiResetAnnouncementStatus({
    upstreamUrl,
    cacheStore,
    nowMs: t0 + 5 * 60 * 1000
  });
  assert.equal(cachedHit.ok, true);
  assert.equal(cachedHit.fromCache, true);
  assert.equal(requestCount, 1);

  const throttledForce = await fetchGeminiResetAnnouncementStatus({
    upstreamUrl,
    cacheStore,
    force: true,
    nowMs: t0 + 5000
  });
  assert.equal(throttledForce.ok, true);
  assert.equal(throttledForce.fromCache, true);
  assert.equal(throttledForce.throttled, true);
  assert.equal(requestCount, 1);

  mode = 'not_modified';
  const renewed304 = await fetchGeminiResetAnnouncementStatus({
    upstreamUrl,
    cacheStore,
    force: true,
    nowMs: t0 + 20 * 1000
  });
  assert.equal(renewed304.ok, true);
  assert.equal(renewed304.fromCache, true);
  assert.equal(renewed304.notModified, true);
  assert.equal(requestCount, 2);
  assert.equal(lastReqHeaders['if-none-match'], currentEtag);

  mode = 'error_502';
  const errWithCache = await fetchGeminiResetAnnouncementStatus({
    upstreamUrl,
    cacheStore,
    force: true,
    nowMs: t0 + 40 * 1000
  });
  assert.equal(errWithCache.ok, false);
  assert.equal(errWithCache.errorCode, 'HTTP_ERROR');
  assert.equal(errWithCache.cached?.latestReset?.id, 'reset-2026-12-25');

  mode = 'oversize';
  const tooLarge = await fetchGeminiResetAnnouncementStatus({
    upstreamUrl,
    cacheStore,
    force: true,
    nowMs: t0 + 60 * 1000
  });
  assert.equal(tooLarge.ok, false);
  assert.equal(tooLarge.errorCode, 'BODY_TOO_LARGE');
  assert.equal(tooLarge.cached?.latestReset?.id, 'reset-2026-12-25');

  mode = 'slow_timeout';
  const timedOut = await fetchGeminiResetAnnouncementStatus({
    upstreamUrl,
    cacheStore,
    force: true,
    timeoutMs: 80,
    nowMs: t0 + 80 * 1000
  });
  assert.equal(timedOut.ok, false);
  assert.equal(timedOut.errorCode, 'TIMEOUT');
  assert.equal(timedOut.cached?.latestReset?.id, 'reset-2026-12-25');

  mode = 'malicious_urls';
  const malCache = new Map();
  const malRes = await fetchGeminiResetAnnouncementStatus({
    upstreamUrl,
    cacheStore: malCache,
    nowMs: t0 + 80 * 1000
  });
  assert.equal(malRes.ok, true);
  assert.equal(malRes.latestReset.id, 'reset-top-2');
  assert.equal(malRes.latestReset.sourceUrl, '');

  mode = 'http_non_tls_url';
  const httpCache = new Map();
  const httpRes = await fetchGeminiResetAnnouncementStatus({
    upstreamUrl,
    cacheStore: httpCache,
    nowMs: t0 + 100 * 1000
  });
  assert.equal(httpRes.ok, true);
  assert.equal(httpRes.latestReset.sourceUrl, '');
});

test('Issue #551: live-host serves GET and POST /gemini-reset-status without triggering background fetches', async (t) => {
  let calledWith = [];
  const origin = 'http://127.0.0.1:41901';
  const token = 'w14-pro2-secret-token';
  const handler = createLiveRequestHandler({
    api: { origin, origins: [origin] },
    secret: token,
    _fetchGeminiResetStatus: async (opts) => {
      calledWith.push(opts);
      return {
        ok: true,
        latestReset: {
          id: 'stub-1',
          kind: 'quota_reset',
          resetType: 'weekly',
          scope: 'all',
          announcedAt: '2026-12-25T00:00:00Z',
          text: 'Stubbed announcement',
          verification: 'verified',
          announced: true,
          sourceUrl: 'https://gemini-resets.com/zh-CN',
          sourceAuthor: 'Gemini Resets'
        },
        stats: { total: 1, lastResetAt: '2026-12-25T00:00:00Z', daysSinceLast: 0, avgIntervalDays: 7 },
        attribution: { text: 'Gemini Resets', url: 'https://gemini-resets.com/zh-CN?ref=gh-agy-context-viewer' },
        fetchedAt: '2026-12-25T00:00:01Z',
        fromCache: false
      };
    }
  });
  const srv = await startHttpServer(handler);
  t.after(async () => {
    handler.dispose?.();
    await srv.close();
  });

  assert.equal(calledWith.length, 0);

  const getRes = await invokeHandlerHttp(srv.baseUrl, {
    method: 'GET',
    routePath: '/gemini-reset-status?force=1',
    token,
    origin
  });
  assert.equal(getRes.status, 200);
  assert.equal(getRes.json.ok, true);
  assert.equal(getRes.json.latestReset.id, 'stub-1');
  assert.deepEqual(calledWith[0], { force: true });

  const postRes = await invokeHandlerHttp(srv.baseUrl, {
    method: 'POST',
    routePath: '/gemini-reset-status',
    token,
    origin,
    body: { force: false }
  });
  assert.equal(postRes.status, 200);
  assert.equal(postRes.json.ok, true);
  assert.deepEqual(calledWith[1], { force: false });
});

test('R14-03 P0: encrypted backup export, preview, and import execute asynchronously without blocking the event loop', async (t) => {
  const srcStateDir = makeTmpDir('ag-w14-src-');
  const dstStateDir = makeTmpDir('ag-w14-dst-');
  t.after(() => {
    rmDirSafe(srcStateDir);
    rmDirSafe(dstStateDir);
  });

  fs.writeFileSync(path.join(srcStateDir, 'custom_plan_v1.json'), JSON.stringify({
    version: '1.0.0',
    lastAccount: 'async@example.com',
    uiPreferences: { panelLanguage: 'zh-CN', themeMode: 'dark' }
  }), 'utf8');

  const origin = 'http://127.0.0.1:41902';
  const token = 'w14-pro2-backup-token';
  const handler = createLiveRequestHandler({
    api: { origin, origins: [origin] },
    secret: token,
    _configSyncStateDir: srcStateDir
  });
  const srv = await startHttpServer(handler);
  t.after(async () => {
    handler.dispose?.();
    await srv.close();
  });

  let exportTicks = 0;
  const exportTimer = setInterval(() => { exportTicks += 1; }, 5);
  let expRes;
  try {
    expRes = await invokeHandlerHttp(srv.baseUrl, {
      method: 'POST',
      routePath: '/config-backup-export',
      token,
      origin,
      body: {
        includeCredentials: false,
        passphrase: 'strong-passphrase-w14'
      }
    });
  } finally {
    clearInterval(exportTimer);
  }
  assert.equal(expRes.status, 200);
  assert.equal(expRes.json.ok, true);
  assert.equal(expRes.json.bundle.encrypted, true);
  assert.ok(exportTicks >= 1);

  const lockedPreview = await invokeHandlerHttp(srv.baseUrl, {
    method: 'POST',
    routePath: '/config-backup-preview',
    token,
    origin,
    body: { bundle: expRes.json.bundle, passphrase: '' }
  });
  assert.equal(lockedPreview.status, 200);
  assert.equal(lockedPreview.json.ok, true);
  assert.equal(lockedPreview.json.requiresPassphrase, true);

  const badPassPreview = await previewConfigBundleNonBlocking(expRes.json.bundle, { passphrase: 'wrong-password' });
  assert.equal(badPassPreview.ok, false);
  assert.equal(badPassPreview.code, 'ERR_BAD_PASSPHRASE');

  let previewTicks = 0;
  const previewTimer = setInterval(() => { previewTicks += 1; }, 5);
  let unlockedPreview;
  try {
    unlockedPreview = await invokeHandlerHttp(srv.baseUrl, {
      method: 'POST',
      routePath: '/config-backup-preview',
      token,
      origin,
      body: { bundle: expRes.json.bundle, passphrase: 'strong-passphrase-w14' }
    });
  } finally {
    clearInterval(previewTimer);
  }
  assert.equal(unlockedPreview.status, 200);
  assert.equal(unlockedPreview.json.ok, true);
  assert.equal(unlockedPreview.json.requiresPassphrase, false);
  assert.equal(unlockedPreview.json.meta.encrypted, true);
  assert.ok(unlockedPreview.json.sectionsSummary);
  assert.ok(previewTicks >= 1);

  // A production handler uses its configured state directory, not the request body.
  const dstHandler = createLiveRequestHandler({
    api: { origin, origins: [origin] },
    secret: token,
    _configSyncStateDir: dstStateDir
  });
  const dstSrv = await startHttpServer(dstHandler);
  t.after(async () => {
    dstHandler.dispose?.();
    await dstSrv.close();
  });

  let importTicks = 0;
  const importTimer = setInterval(() => { importTicks += 1; }, 5);
  let impRes;
  try {
    impRes = await invokeHandlerHttp(dstSrv.baseUrl, {
      method: 'POST',
      routePath: '/config-backup-import',
      token,
      origin,
      body: {
        bundle: expRes.json.bundle,
        passphrase: 'strong-passphrase-w14'
      }
    });
  } finally {
    clearInterval(importTimer);
  }
  assert.equal(impRes.status, 200);
  assert.equal(impRes.json.ok, true);
  assert.ok(importTicks >= 1);

  const importedSettings = JSON.parse(fs.readFileSync(path.join(dstStateDir, 'custom_plan_v1.json'), 'utf8'));
  assert.equal(importedSettings.lastAccount, 'async@example.com');
});

test('R14-03 P0: /config-sync-run forwards force flag to allow conflict overwrite push', async (t) => {
  const devA = makeTmpDir('ag-w14-sync-a-');
  const devB = makeTmpDir('ag-w14-sync-b-');
  const sharedFolder = makeTmpDir('ag-w14-sync-folder-');
  t.after(() => {
    rmDirSafe(devA);
    rmDirSafe(devB);
    rmDirSafe(sharedFolder);
  });

  fs.writeFileSync(path.join(devA, 'custom_plan_v1.json'), JSON.stringify({ version: '1.0.0', lastAccount: 'a@example.com' }), 'utf8');
  fs.writeFileSync(path.join(devB, 'custom_plan_v1.json'), JSON.stringify({ version: '1.0.0', lastAccount: 'b@example.com' }), 'utf8');

  const saveA = configSync.saveSyncSettings({ enabled: true, provider: 'folder', folderPath: sharedFolder }, { stateDir: devA });
  const saveB = configSync.saveSyncSettings({ enabled: true, provider: 'folder', folderPath: sharedFolder }, { stateDir: devB });
  assert.equal(saveA.ok, true);
  assert.equal(saveB.ok, true);

  const initialPushA = await configSync.runConfigSync({ action: 'push' }, { stateDir: devA, nowMs: Date.now() - 120000 });
  assert.equal(initialPushA.ok, true);
  const newerPushB = await configSync.runConfigSync({ action: 'push', force: true }, { stateDir: devB, nowMs: Date.now() + 60000 });
  assert.equal(newerPushB.ok, true);

  const origin = 'http://127.0.0.1:41903';
  const token = 'w14-pro2-sync-token';
  const handler = createLiveRequestHandler({
    api: { origin, origins: [origin] },
    secret: token,
    _configSyncStateDir: devA
  });
  const srv = await startHttpServer(handler);
  t.after(async () => {
    handler.dispose?.();
    await srv.close();
  });

  const blockedPush = await invokeHandlerHttp(srv.baseUrl, {
    method: 'POST',
    routePath: '/config-sync-run',
    token,
    origin,
    body: { stateDir: devA, action: 'push', force: false }
  });
  assert.equal(blockedPush.status, 200);
  assert.equal(blockedPush.json.ok, false);
  assert.equal(blockedPush.json.code, 'ERR_REMOTE_NEWER');

  const forcedPush = await invokeHandlerHttp(srv.baseUrl, {
    method: 'POST',
    routePath: '/config-sync-run',
    token,
    origin,
    body: { stateDir: devA, action: 'push', force: true }
  });
  assert.equal(forcedPush.status, 200);
  assert.equal(forcedPush.json.ok, true);
});

test('R14-04 P1: hasSvgRoot handles DOCTYPE internal entity subsets and arbitrary XML processing instructions', async (t) => {
  const illustratorSvg = [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?>',
    '<?adobe-xap-filters esc="CRLF"?>',
    '<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd" [',
    '  <!ENTITY ns_flows "http://ns.adobe.com/Flows/1.0/">',
    '  <!ENTITY st0 "fill:#FF0000; content: \'>[quoted]>\'">',
    '  <!-- comment containing ]> inside internal subset -->',
    '  <?pi-inside-subset ]> ?>',
    ']>',
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect width="24" height="24"/></svg>'
  ].join('\n');

  assert.equal(hasSvgRoot(illustratorSvg), true);
  assert.equal(hasSvgRoot('<!doctype html>\n<svg xmlns="http://www.w3.org/2000/svg"/>'), false);
  assert.equal(hasSvgRoot('<!DOCTYPE svg [ <!ENTITY broken "1"><svg/>'), false);
  assert.equal(hasSvgRoot('<?xml-stylesheet type="text/css" href="style.css"?><svg/>'), true);

  const dir = makeTmpDir('ag-w14-svg-');
  t.after(() => rmDirSafe(dir));
  const svgFile = path.join(dir, 'illustrator-export.svg');
  fs.writeFileSync(svgFile, illustratorSvg, 'utf8');
  const slice = await readLocalMediaSlice(svgFile);
  assert.equal(slice.ok, true);
  assert.equal(slice.kind, 'image');
  assert.equal(slice.mime, 'image/svg+xml');
});

test('R14-04 P1: createVideoTicket closes superseded loopback servers for the same fileKey without leaking ports', async (t) => {
  const dir = makeTmpDir('ag-w14-video-');
  t.after(() => rmDirSafe(dir));
  const videoFile = path.join(dir, 'sample.mp4');
  const header = Buffer.from('000000206674797069736f6d00000000', 'hex');
  fs.writeFileSync(videoFile, Buffer.concat([header, Buffer.alloc(1024, 1)]));

  const origin = 'http://127.0.0.1:41904';
  const v1 = await readLocalMediaSlice(videoFile, { origin });
  assert.equal(v1.ok, true);
  assert.equal(v1.kind, 'video');
  t.after(() => releaseMediaTicket(v1.ticket));

  const res1Before = await fetch(v1.url, { headers: { Origin: origin, Range: 'bytes=0-15' } });
  assert.equal(res1Before.status, 206);
  await res1Before.arrayBuffer();

  fs.writeFileSync(videoFile, Buffer.concat([header, Buffer.alloc(2048, 2)]));
  const v2 = await readLocalMediaSlice(videoFile, { origin });
  assert.equal(v2.ok, true);
  assert.equal(v2.kind, 'video');
  assert.notEqual(v2.ticket, v1.ticket);
  t.after(() => releaseMediaTicket(v2.ticket));

  let oldServerStillReachable = true;
  try {
    const staleRes = await fetch(v1.url, { headers: { Origin: origin, Range: 'bytes=0-15' } });
    oldServerStillReachable = staleRes.status === 200 || staleRes.status === 206;
  } catch {
    oldServerStillReachable = false;
  }
  assert.equal(oldServerStillReachable, false);

  const res2 = await fetch(v2.url, { headers: { Origin: origin, Range: 'bytes=0-15' } });
  assert.equal(res2.status, 206);
  await res2.arrayBuffer();
});

test('R14-04 P1: Windows directory scan falls back to opendir when cmd.exe is unavailable and scans oversized dirs in a single pass', async (t) => {
  const smallDir = makeTmpDir('ag-w14-win-fallback-');
  t.after(() => rmDirSafe(smallDir));
  const imgA = path.join(smallDir, 'a.png');
  const imgB = path.join(smallDir, 'b.png');
  fs.writeFileSync(imgA, 'x');
  fs.writeFileSync(imgB, 'y');

  const prevSystemRoot = process.env.SystemRoot;
  const prevUpperSystemRoot = process.env.SYSTEMROOT;
  try {
    process.env.SystemRoot = 'Z:\\NonExistentWindowsRootForTest';
    process.env.SYSTEMROOT = 'Z:\\NonExistentWindowsRootForTest';
    const fallbackRes = await listSiblingMedia(imgA);
    assert.equal(fallbackRes.ok, true);
    assert.deepEqual(fallbackRes.items.map(i => i.name), ['a.png', 'b.png']);
  } finally {
    if (prevSystemRoot === undefined) delete process.env.SystemRoot;
    else process.env.SystemRoot = prevSystemRoot;
    if (prevUpperSystemRoot === undefined) delete process.env.SYSTEMROOT;
    else process.env.SYSTEMROOT = prevUpperSystemRoot;
  }

  const bigDir = makeTmpDir('ag-w14-bigdir-');
  t.after(() => rmDirSafe(bigDir));
  for (let i = 0; i < 4005; i += 1) {
    fs.writeFileSync(path.join(bigDir, `frame_${String(i).padStart(4, '0')}.png`), '');
  }
  const targetFile = path.join(bigDir, 'frame_4004.png');

  let spawnCount = 0;
  const originalSpawn = childProcess.spawn;
  childProcess.spawn = function patchedSpawn(...args) {
    spawnCount += 1;
    return originalSpawn.apply(this, args);
  };
  try {
    const bigRes = await listSiblingMedia(targetFile, { maxItems: 500 });
    assert.equal(bigRes.ok, true);
    assert.equal(bigRes.truncated, true);
    assert.equal(bigRes.items.length, 500);
    assert.equal(bigRes.items[bigRes.index].name, 'frame_4004.png');
    if (process.platform === 'win32') {
      assert.equal(spawnCount, 1);
    }
  } finally {
    childProcess.spawn = originalSpawn;
  }
});
