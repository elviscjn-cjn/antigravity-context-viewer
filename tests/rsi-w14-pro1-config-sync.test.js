'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');

const configSync = require('../lib/meter-config-sync');

function makeTmpDir(prefix = 'ag-r14-pro1-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function rmDirSafe(dir) {
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch { }
}

function writeJson(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function buildValidPlainBundle(overrides = {}) {
  return {
    schema: configSync.CONFIG_BACKUP_SCHEMA,
    exportedAt: overrides.exportedAt || '2026-12-25T02:00:00.000Z',
    appVersion: '1.1.39',
    platform: process.platform,
    includesCredentials: overrides.includesCredentials === true,
    encrypted: false,
    sections: overrides.sections || ['settings', 'modulesConfig'],
    data: overrides.data || {
      settings: {
        version: '1.0.0',
        uiPreferences: {
          themeMode: 'light',
          panelLanguage: 'en'
        }
      },
      modulesConfig: {
        schemaVersion: 2,
        modules: {
          meter: { enabled: true },
          proxy: { enabled: true, url: 'http://127.0.0.1:7890/' }
        }
      }
    }
  };
}

test('R14-01: readJsonFileSafe 显式返回 readError / parseError，createRollingSnapshot 与导入遇到损坏或 EBUSY 立即中止且不写假快照', async () => {
  const workDir = makeTmpDir('ag-r14-snap-guard-');
  const cloudFolder = makeTmpDir('ag-r14-snap-cloud-');
  const origReadFileSync = fs.readFileSync;
  try {
    const missingRead = configSync.readJsonFileSafe(path.join(workDir, 'not-exists.json'));
    assert.equal(missingRead.exists, false);
    assert.equal(missingRead.ok, true);
    assert.equal(missingRead.readError, null);
    assert.equal(missingRead.parseError, null);

    const settingsPath = path.join(workDir, 'custom_plan_v1.json');
    fs.writeFileSync(settingsPath, '{broken json', 'utf8');

    const corruptRead = configSync.readJsonFileSafe(settingsPath);
    assert.equal(corruptRead.exists, true);
    assert.equal(corruptRead.ok, false);
    assert.equal(corruptRead.data, null);
    assert.equal(corruptRead.readError, null);
    assert.ok(corruptRead.parseError);
    assert.equal(corruptRead.parseError.code, 'ERR_JSON_PARSE');

    const snapCorrupt = configSync.createRollingSnapshot({ stateDir: workDir });
    assert.equal(snapCorrupt.ok, false);
    assert.equal(snapCorrupt.code, 'ERR_SNAPSHOT_SOURCE_UNREADABLE');
    assert.equal(snapCorrupt.filePath, settingsPath);
    assert.ok(snapCorrupt.parseError);
    assert.equal(configSync.listConfigSnapshots({ stateDir: workDir }).snapshots.length, 0);

    const importCorrupt = configSync.importConfigBundle(buildValidPlainBundle(), { stateDir: workDir });
    assert.equal(importCorrupt.ok, false);
    assert.equal(importCorrupt.code, 'ERR_SNAPSHOT_SOURCE_UNREADABLE');
    assert.equal(fs.readFileSync(settingsPath, 'utf8'), '{broken json');
    assert.equal(configSync.listConfigSnapshots({ stateDir: workDir }).snapshots.length, 0);

    fs.writeFileSync(settingsPath, '   \n  ', 'utf8');
    const emptyRead = configSync.readJsonFileSafe(settingsPath);
    assert.equal(emptyRead.exists, true);
    assert.equal(emptyRead.ok, false);
    assert.equal(emptyRead.parseError?.code, 'ERR_EMPTY_JSON');
    const snapEmpty = configSync.createRollingSnapshot({ stateDir: workDir });
    assert.equal(snapEmpty.ok, false);
    assert.equal(snapEmpty.code, 'ERR_SNAPSHOT_SOURCE_UNREADABLE');
    assert.equal(configSync.listConfigSnapshots({ stateDir: workDir }).snapshots.length, 0);

    writeJson(settingsPath, { uiPreferences: { themeMode: 'dark' } });
    const modulesPath = path.join(workDir, 'modules.json');
    writeJson(modulesPath, { schemaVersion: 2, modules: { meter: { enabled: true } } });

    fs.readFileSync = function patchedReadFileSync(target, ...rest) {
      if (typeof target === 'string' && path.resolve(target) === path.resolve(settingsPath)) {
        const err = new Error('EBUSY: resource busy or locked');
        err.code = 'EBUSY';
        throw err;
      }
      return origReadFileSync.call(fs, target, ...rest);
    };

    const busyRead = configSync.readJsonFileSafe(settingsPath);
    assert.equal(busyRead.exists, true);
    assert.equal(busyRead.ok, false);
    assert.equal(busyRead.data, null);
    assert.equal(busyRead.parseError, null);
    assert.equal(busyRead.readError?.code, 'EBUSY');

    const snapBusy = configSync.createRollingSnapshot({ stateDir: workDir });
    assert.equal(snapBusy.ok, false);
    assert.equal(snapBusy.code, 'ERR_SNAPSHOT_SOURCE_UNREADABLE');
    assert.equal(snapBusy.readError?.code, 'EBUSY');
    assert.equal(configSync.listConfigSnapshots({ stateDir: workDir }).snapshots.length, 0);

    configSync.saveSyncSettings({
      provider: 'folder',
      enabled: true,
      folderPath: cloudFolder
    }, { stateDir: workDir });
    writeJson(path.join(cloudFolder, configSync.SYNC_BACKUP_FILENAME), buildValidPlainBundle());

    const pullBusy = await configSync.runConfigSync({ action: 'pull' }, { stateDir: workDir });
    assert.equal(pullBusy.ok, false);
    assert.equal(pullBusy.code, 'ERR_SNAPSHOT_SOURCE_UNREADABLE');
    assert.equal(configSync.listConfigSnapshots({ stateDir: workDir }).snapshots.length, 0);

    fs.readFileSync = origReadFileSync;
    assert.equal(readJson(settingsPath).uiPreferences.themeMode, 'dark');

    const dirAsFile = path.join(workDir, 'session_bookmarks_v1.json');
    fs.mkdirSync(dirAsFile, { recursive: true });
    const dirRead = configSync.readJsonFileSafe(dirAsFile);
    assert.equal(dirRead.exists, true);
    assert.equal(dirRead.ok, false);
    assert.equal(dirRead.readError?.code, 'EISDIR');
    const snapDir = configSync.createRollingSnapshot({ stateDir: workDir });
    assert.equal(snapDir.ok, false);
    assert.equal(snapDir.code, 'ERR_SNAPSHOT_SOURCE_UNREADABLE');
    assert.equal(configSync.listConfigSnapshots({ stateDir: workDir }).snapshots.length, 0);
  } finally {
    fs.readFileSync = origReadFileSync;
    rmDirSafe(workDir);
    rmDirSafe(cloudFolder);
  }
});

test('R14-01: Gist / WebDAV / Folder 同步耗时期间并发修改配置不会被旧快照覆写', async () => {
  const gistDir = makeTmpDir('ag-r14-conc-gist-');
  const davDir = makeTmpDir('ag-r14-conc-dav-');
  const folderDir = makeTmpDir('ag-r14-conc-folder-');
  const syncFolder = makeTmpDir('ag-r14-conc-cloud-');

  let davServer = null;
  try {
    writeJson(path.join(gistDir, 'custom_plan_v1.json'), { uiPreferences: { themeMode: 'dark' } });
    configSync.saveSyncSettings({
      provider: 'gist',
      enabled: true,
      autoSync: false,
      includeCredentials: false,
      gistToken: 'ghp_concurrentTestToken123456'
    }, { stateDir: gistDir });

    const createdGistId = 'abcdef1234567890abcd';
    let storedGistContent = '';
    const slowGistTransport = async (req) => {
      if (req.method === 'POST' && req.url === 'https://api.github.com/gists') {
        const parsed = JSON.parse(req.body);
        storedGistContent = parsed.files[configSync.SYNC_BACKUP_FILENAME].content;
        configSync.saveSyncSettings({
          autoSync: true,
          webdavUsername: 'concurrent-during-gist-push'
        }, { stateDir: gistDir });
        await new Promise((r) => setTimeout(r, 25));
        return {
          status: 201,
          headers: {},
          body: JSON.stringify({
            id: createdGistId,
            public: false,
            updated_at: '2026-12-25T02:10:00.000Z',
            files: parsed.files
          })
        };
      }
      if (req.method === 'GET' && req.url === `https://api.github.com/gists/${createdGistId}`) {
        configSync.saveSyncSettings({
          autoSync: false,
          webdavUsername: 'concurrent-during-gist-pull'
        }, { stateDir: gistDir });
        await new Promise((r) => setTimeout(r, 25));
        return {
          status: 200,
          headers: {},
          body: JSON.stringify({
            id: createdGistId,
            public: false,
            updated_at: '2026-12-25T02:15:00.000Z',
            files: {
              [configSync.SYNC_BACKUP_FILENAME]: { content: storedGistContent }
            }
          })
        };
      }
      return { status: 404, headers: {}, body: '{}' };
    };

    const gistPush = await configSync.runConfigSync({ action: 'push' }, {
      stateDir: gistDir,
      transport: slowGistTransport
    });
    assert.equal(gistPush.ok, true);
    const statusAfterGistPush = configSync.getSyncStatus({ stateDir: gistDir });
    assert.equal(statusAfterGistPush.config.gistId, createdGistId);
    assert.equal(statusAfterGistPush.config.autoSync, true);
    assert.equal(statusAfterGistPush.config.webdavUsername, 'concurrent-during-gist-push');
    assert.ok(statusAfterGistPush.state.lastPushAt);
    assert.equal(statusAfterGistPush.state.lastError, null);

    const gistPull = await configSync.runConfigSync({ action: 'pull' }, {
      stateDir: gistDir,
      transport: slowGistTransport
    });
    assert.equal(gistPull.ok, true);
    const statusAfterGistPull = configSync.getSyncStatus({ stateDir: gistDir });
    assert.equal(statusAfterGistPull.config.autoSync, false);
    assert.equal(statusAfterGistPull.config.webdavUsername, 'concurrent-during-gist-pull');
    assert.ok(statusAfterGistPull.state.lastPushAt);
    assert.ok(statusAfterGistPull.state.lastPullAt);

    writeJson(path.join(davDir, 'custom_plan_v1.json'), { uiPreferences: { themeMode: 'dark' } });
    const davStorage = new Map();
    let davHookOnRequest = null;
    davServer = http.createServer((req, res) => {
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        if (typeof davHookOnRequest === 'function') {
          davHookOnRequest(req.method);
        }
        setTimeout(() => {
          if (req.method === 'PUT') {
            davStorage.set(req.url, Buffer.concat(chunks).toString('utf8'));
            res.writeHead(201);
            res.end('Created');
            return;
          }
          if (req.method === 'GET') {
            if (!davStorage.has(req.url)) {
              res.writeHead(404);
              res.end('Not Found');
              return;
            }
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(davStorage.get(req.url));
            return;
          }
          res.writeHead(200);
          res.end();
        }, 25);
      });
    });
    await new Promise((resolve) => davServer.listen(0, '127.0.0.1', resolve));
    const davUrl = `http://127.0.0.1:${davServer.address().port}/dav/acv`;

    configSync.saveSyncSettings({
      provider: 'webdav',
      enabled: true,
      autoSync: false,
      webdavUrl: davUrl,
      webdavUsername: 'initial-dav-user',
      webdavPassword: 'davSecretPassword123'
    }, { stateDir: davDir });

    davHookOnRequest = (method) => {
      if (method === 'PUT') {
        configSync.saveSyncSettings({
          autoSync: true,
          webdavUsername: 'concurrent-dav-push-user'
        }, { stateDir: davDir });
      }
      if (method === 'GET') {
        configSync.saveSyncSettings({
          autoSync: false,
          webdavUsername: 'concurrent-dav-pull-user'
        }, { stateDir: davDir });
      }
    };

    const davPush = await configSync.runConfigSync({ action: 'push' }, { stateDir: davDir });
    assert.equal(davPush.ok, true);
    const statusAfterDavPush = configSync.getSyncStatus({ stateDir: davDir });
    assert.equal(statusAfterDavPush.config.autoSync, true);
    assert.equal(statusAfterDavPush.config.webdavUsername, 'concurrent-dav-push-user');
    assert.ok(statusAfterDavPush.state.lastPushAt);

    const davPull = await configSync.runConfigSync({ action: 'pull' }, { stateDir: davDir });
    assert.equal(davPull.ok, true);
    const statusAfterDavPull = configSync.getSyncStatus({ stateDir: davDir });
    assert.equal(statusAfterDavPull.config.autoSync, false);
    assert.equal(statusAfterDavPull.config.webdavUsername, 'concurrent-dav-pull-user');
    assert.ok(statusAfterDavPull.state.lastPushAt);
    assert.ok(statusAfterDavPull.state.lastPullAt);

    writeJson(path.join(folderDir, 'custom_plan_v1.json'), { uiPreferences: { themeMode: 'dark' } });
    configSync.saveSyncSettings({
      provider: 'folder',
      enabled: true,
      autoSync: false,
      folderPath: syncFolder
    }, { stateDir: folderDir });

    const folderPush = await configSync.runConfigSync({ action: 'push' }, { stateDir: folderDir });
    assert.equal(folderPush.ok, true);
    configSync.saveSyncSettings({ autoSync: true }, { stateDir: folderDir });
    const folderPaths = configSync.resolveConfigPaths({ stateDir: folderDir });
    configSync.mergeAndPersistSyncState(folderPaths, { lastError: null, remoteUpdatedAt: '2026-12-25T03:00:00.000Z' });
    const folderStatus = configSync.getSyncStatus({ stateDir: folderDir });
    assert.equal(folderStatus.config.autoSync, true);
    assert.equal(folderStatus.state.remoteUpdatedAt, '2026-12-25T03:00:00.000Z');
  } finally {
    if (davServer) await new Promise((resolve) => davServer.close(resolve));
    rmDirSafe(gistDir);
    rmDirSafe(davDir);
    rmDirSafe(folderDir);
    rmDirSafe(syncFolder);
  }
});

test('R14-02: 无凭据导入与云端 pull 对称保留本地 proxy 账密、webhook 签名密钥/鉴权头、apiKey 与 starBadge 纪念印章', async () => {
  const srcDir = makeTmpDir('ag-r14-sec-src-');
  const dstDir = makeTmpDir('ag-r14-sec-dst-');
  try {
    writeJson(path.join(srcDir, 'custom_plan_v1.json'), {
      version: '1.0.0',
      apiKey: 'sk-src-top-secret-should-strip',
      uiPreferences: {
        themeMode: 'light',
        panelLanguage: 'en',
        apiKey: 'sk-src-ui-secret-should-strip',
        communityGithubPat: 'ghp_srcCommunityPatShouldStrip1234',
        typingPredictionFx: {
          enabled: true,
          predictCustomApiKey: 'sk-src-predict-secret-should-strip'
        },
        webhookNotification: {
          enabled: true,
          provider: 'generic',
          url: 'https://hooks.remote.example.com/webhook/secret-path?token=remoteTok999',
          secret: 'src-wh-secret',
          signingSecret: 'src-signing-secret',
          webhookSecret: 'src-webhook-secret',
          authHeader: 'Bearer src-auth-header',
          headers: { Authorization: 'Bearer src-hdr-token', 'X-Sig': 'src-sig' },
          customHeaders: { 'X-Custom-Key': 'src-custom-key' }
        },
        starBadge: {
          claimed: true,
          username: 'RemoteUser',
          badgeNumber: 9,
          tier: 'founder',
          seal: 'src-seal-must-strip',
          machineSeal: 'src-machine-seal-must-strip',
          token: 'src-badge-token-must-strip'
        }
      }
    });
    writeJson(path.join(srcDir, 'modules.json'), {
      schemaVersion: 2,
      modules: {
        meter: { enabled: true },
        chinese: { enabled: true, language: 'en' },
        proxy: {
          enabled: true,
          url: 'http://srcUser:srcPass@127.0.0.1:7890',
          proxyUrl: 'socks5://srcSocksUser:srcSocksPass@127.0.0.1:10808',
          httpProxy: 'http://srcHttpUser:srcHttpPass@127.0.0.1:7897',
          allProxy: 'socks5h://srcAllUser:srcAllPass@127.0.0.1:10809',
          username: 'srcFieldUser',
          password: 'srcFieldPass',
          auth: { user: 'srcAuthU', pass: 'srcAuthP' }
        }
      }
    });

    const exported = configSync.exportConfigBundle({
      stateDir: srcDir,
      includeCredentials: false
    });
    assert.equal(exported.ok, true);
    const exportedStr = JSON.stringify(exported.bundle);
    for (const leaked of [
      'src-wh-secret',
      'src-signing-secret',
      'src-webhook-secret',
      'src-auth-header',
      'src-hdr-token',
      'src-custom-key',
      'src-seal-must-strip',
      'src-machine-seal-must-strip',
      'src-badge-token-must-strip',
      'srcUser:srcPass',
      'srcSocksUser:srcSocksPass',
      'srcHttpUser:srcHttpPass',
      'srcAllUser:srcAllPass',
      'srcFieldPass',
      'srcAuthP'
    ]) {
      assert.equal(exportedStr.includes(leaked), false, `脱敏包泄漏敏感值: ${leaked}`);
    }

    const localStarBadge = {
      claimed: true,
      username: 'LocalFounder',
      badgeNumber: 42,
      tier: 'founder',
      starredAt: '2026-01-01T00:00:00.000Z',
      claimedAt: '2026-01-02T00:00:00.000Z',
      founderThemeActive: true,
      machineFingerprint: 'a1b2c3d4e5f6a1b2',
      seal: 'local-hmac-seal-keep-123',
      machineSeal: 'local-machine-seal-keep-456',
      token: 'local-badge-token-keep-789'
    };

    writeJson(path.join(dstDir, 'custom_plan_v1.json'), {
      version: '1.0.0',
      apiKey: 'sk-local-top-api-key-keep',
      uiPreferences: {
        themeMode: 'dark',
        panelLanguage: 'zh-CN',
        apiKey: 'sk-local-ui-api-key-keep',
        communityGithubPat: 'ghp_localCommunityPatKeep123456',
        typingPredictionFx: {
          enabled: true,
          predictCustomApiKey: 'sk-local-predict-key-keep'
        },
        webhookNotification: {
          enabled: true,
          provider: 'generic',
          url: 'https://hooks.local.example.com/notify?token=localWebhookTok999',
          secret: 'local-wh-secret-keep',
          signingSecret: 'local-signing-secret-keep',
          webhookSecret: 'local-webhook-secret-keep',
          authHeader: 'Bearer local-auth-header-keep',
          headers: {
            Authorization: 'Bearer local-hdr-bearer-keep',
            'X-Webhook-Signature': 'local-hdr-sig-keep'
          },
          customHeaders: {
            'X-Custom-Auth': 'local-custom-auth-keep'
          }
        },
        starBadge: localStarBadge
      }
    });
    writeJson(path.join(dstDir, 'modules.json'), {
      schemaVersion: 2,
      modules: {
        meter: { enabled: true },
        chinese: { enabled: true, language: 'zh-CN' },
        customExt: { enabled: true, apiKey: 'sk-local-module-api-key-keep' },
        proxy: {
          enabled: true,
          url: 'http://localAlice:localProxyPass99@127.0.0.1:7890',
          proxyUrl: 'socks5://localBob:localSocksPass88@127.0.0.1:10808',
          httpProxy: 'http://localCarol:localHttpPass77@127.0.0.1:7897',
          allProxy: 'socks5h://localDave:localAllPass66@127.0.0.1:10809',
          username: 'localProxyUser',
          password: 'localProxyPassword',
          auth: { user: 'localAuthUser', pass: 'localAuthPass' },
          token: 'localProxyToken'
        }
      }
    });

    const bundleForPull = JSON.parse(JSON.stringify(exported.bundle));
    bundleForPull.data.modulesConfig.modules.customExt = { enabled: true };
    bundleForPull.data.settings.uiPreferences.starBadge = { claimed: false, username: '' };

    configSync.saveSyncSettings({
      provider: 'gist',
      enabled: true,
      includeCredentials: false,
      gistId: '112233445566778899aa',
      gistToken: 'ghp_pullSecretsTestToken12345'
    }, { stateDir: dstDir });

    const pullRes = await configSync.runConfigSync({ action: 'pull' }, {
      stateDir: dstDir,
      transport: async () => ({
        status: 200,
        headers: {},
        body: JSON.stringify({
          id: '112233445566778899aa',
          public: false,
          updated_at: '2026-12-25T02:20:00.000Z',
          files: {
            [configSync.SYNC_BACKUP_FILENAME]: {
              content: JSON.stringify(bundleForPull)
            }
          }
        })
      })
    });
    assert.equal(pullRes.ok, true);

    const mergedSettings = readJson(path.join(dstDir, 'custom_plan_v1.json'));
    const mergedModules = readJson(path.join(dstDir, 'modules.json'));

    assert.equal(mergedSettings.uiPreferences.themeMode, 'light');
    assert.equal(mergedSettings.uiPreferences.panelLanguage, 'en');
    assert.equal(mergedSettings.apiKey, 'sk-local-top-api-key-keep');
    assert.equal(mergedSettings.uiPreferences.apiKey, 'sk-local-ui-api-key-keep');
    assert.equal(mergedSettings.uiPreferences.communityGithubPat, 'ghp_localCommunityPatKeep123456');
    assert.equal(mergedSettings.uiPreferences.typingPredictionFx.predictCustomApiKey, 'sk-local-predict-key-keep');

    const wh = mergedSettings.uiPreferences.webhookNotification;
    assert.equal(wh.url, 'https://hooks.local.example.com/notify?token=localWebhookTok999');
    assert.equal(wh.secret, 'local-wh-secret-keep');
    assert.equal(wh.signingSecret, 'local-signing-secret-keep');
    assert.equal(wh.webhookSecret, 'local-webhook-secret-keep');
    assert.equal(wh.authHeader, 'Bearer local-auth-header-keep');
    assert.deepEqual(wh.headers, {
      Authorization: 'Bearer local-hdr-bearer-keep',
      'X-Webhook-Signature': 'local-hdr-sig-keep'
    });
    assert.deepEqual(wh.customHeaders, {
      'X-Custom-Auth': 'local-custom-auth-keep'
    });

    assert.deepEqual(mergedSettings.uiPreferences.starBadge, localStarBadge);

    const proxy = mergedModules.modules.proxy;
    assert.equal(proxy.url, 'http://localAlice:localProxyPass99@127.0.0.1:7890');
    assert.equal(proxy.proxyUrl, 'socks5://localBob:localSocksPass88@127.0.0.1:10808');
    assert.equal(proxy.httpProxy, 'http://localCarol:localHttpPass77@127.0.0.1:7897');
    assert.equal(proxy.allProxy, 'socks5h://localDave:localAllPass66@127.0.0.1:10809');
    assert.equal(proxy.username, 'localProxyUser');
    assert.equal(proxy.password, 'localProxyPassword');
    assert.deepEqual(proxy.auth, { user: 'localAuthUser', pass: 'localAuthPass' });
    assert.equal(proxy.token, 'localProxyToken');
    assert.equal(mergedModules.modules.customExt.apiKey, 'sk-local-module-api-key-keep');
  } finally {
    rmDirSafe(srcDir);
    rmDirSafe(dstDir);
  }
});

test('R14-02: executeHttpRequest 公网 HTTPS 启用代理优先走代理隧道，环回自动直连，且支持 requestFn / transport 注入', async () => {
  const workDir = makeTmpDir('ag-r14-proxy-');
  let loopbackServer = null;
  try {
    writeJson(path.join(workDir, 'modules.json'), {
      schemaVersion: 2,
      modules: {
        proxy: {
          enabled: true,
          proxyUrl: 'http://127.0.0.1:7897',
          bypassList: 'localhost,127.0.0.1,::1,internal.corp.local'
        }
      }
    });

    const tunnelCalls = [];
    const mockTunnel = async (urlStr, opts) => {
      tunnelCalls.push({ urlStr, opts });
      return {
        ok: true,
        status: 200,
        headers: { 'Content-Type': 'application/json', 'X-Via-Tunnel': '1' },
        text: JSON.stringify({ id: '99887766554433221100', public: false, files: {} })
      };
    };

    const gistTunnelRes = await configSync.executeHttpRequest({
      method: 'GET',
      url: 'https://api.github.com/gists/99887766554433221100',
      headers: { Authorization: 'Bearer ghp_proxyTest123456' }
    }, {
      stateDir: workDir,
      requestWithProxyTunnel: mockTunnel
    });
    assert.equal(gistTunnelRes.status, 200);
    assert.equal(gistTunnelRes.headers['x-via-tunnel'], '1');
    assert.equal(tunnelCalls.length, 1);
    assert.equal(tunnelCalls[0].urlStr, 'https://api.github.com/gists/99887766554433221100');
    assert.equal(tunnelCalls[0].opts.proxyUrl, 'http://127.0.0.1:7897');
    assert.equal(tunnelCalls[0].opts.stage, 'config_sync');

    configSync.saveSyncSettings({
      provider: 'webdav',
      enabled: true,
      webdavUrl: 'https://dav.example.com/dav/acv',
      webdavUsername: 'davuser',
      webdavPassword: 'davpassword'
    }, { stateDir: workDir });

    const webdavTestViaTunnel = await configSync.runConfigSync({ action: 'test' }, {
      stateDir: workDir,
      requestWithProxyTunnel: mockTunnel
    });
    assert.equal(webdavTestViaTunnel.ok, true);
    assert.equal(tunnelCalls.length, 2);
    assert.equal(tunnelCalls[1].urlStr, 'https://dav.example.com/dav/acv');
    assert.equal(tunnelCalls[1].opts.method, 'OPTIONS');
    assert.equal(tunnelCalls[1].opts.proxyUrl, 'http://127.0.0.1:7897');

    let loopbackHitCount = 0;
    loopbackServer = http.createServer((req, res) => {
      loopbackHitCount += 1;
      res.writeHead(200, { 'Content-Type': 'application/json', 'DAV': '1, 2' });
      res.end(JSON.stringify({ direct: true, path: req.url }));
    });
    await new Promise((resolve) => loopbackServer.listen(0, '127.0.0.1', resolve));
    const loopbackPort = loopbackServer.address().port;

    let unexpectedTunnelForLoopback = false;
    const directRes = await configSync.executeHttpRequest({
      method: 'GET',
      url: `http://127.0.0.1:${loopbackPort}/dav/probe`
    }, {
      stateDir: workDir,
      requestWithProxyTunnel: async () => {
        unexpectedTunnelForLoopback = true;
        return { status: 500, headers: {}, text: 'should not use tunnel' };
      }
    });
    assert.equal(directRes.status, 200);
    assert.equal(JSON.parse(directRes.body).direct, true);
    assert.equal(loopbackHitCount, 1);
    assert.equal(unexpectedTunnelForLoopback, false);

    const localhostRes = await configSync.executeHttpRequest({
      method: 'GET',
      url: `http://localhost:${loopbackPort}/dav/localhost-probe`
    }, {
      stateDir: workDir,
      requestWithProxyTunnel: async () => {
        unexpectedTunnelForLoopback = true;
        return { status: 500, headers: {}, text: 'should not use tunnel' };
      }
    });
    assert.equal(localhostRes.status, 200);
    assert.equal(unexpectedTunnelForLoopback, false);

    const requestFnCalls = [];
    const customReqFnRes = await configSync.executeHttpRequest({
      method: 'POST',
      url: 'https://api.github.com/gists',
      headers: { 'Content-Type': 'application/json' },
      body: '{"public":false}'
    }, {
      stateDir: workDir,
      requestFn: async (spec) => {
        requestFnCalls.push(spec);
        return { statusCode: 201, headers: { 'X-Req-Fn': 'ok' }, text: '{"created":true}' };
      }
    });
    assert.equal(customReqFnRes.status, 201);
    assert.equal(customReqFnRes.headers['x-req-fn'], 'ok');
    assert.equal(customReqFnRes.body, '{"created":true}');
    assert.equal(requestFnCalls.length, 1);
    assert.equal(requestFnCalls[0].isLoopback, false);
    assert.equal(requestFnCalls[0].useProxyTunnel, true);
    assert.equal(requestFnCalls[0].proxyConfig.httpProxy, 'http://127.0.0.1:7897');

    await assert.rejects(
      () => configSync.executeHttpRequest({
        method: 'GET',
        url: 'https://api.github.com/user'
      }, {
        stateDir: workDir,
        env: { ...process.env, AG_METER_TEST_MODE: '1' }
      }),
      (err) => err && err.code === 'ERR_TEST_MODE_NETWORK_BLOCKED'
    );
  } finally {
    if (loopbackServer) await new Promise((resolve) => loopbackServer.close(resolve));
    rmDirSafe(workDir);
  }
});
