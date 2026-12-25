'use strict';

process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');

const configSync = require('../lib/meter-config-sync');

function makeTmpDir(prefix = 'ag-w32-pro3-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function rmDirSafe(dir) {
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch { }
}

function writeJson(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2) + '\n', 'utf8');
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function seedSourceDeviceWithCredentials(stateDir) {
  writeJson(path.join(stateDir, 'custom_plan_v1.json'), {
    version: '1.1.0',
    uiPreferences: {
      themeMode: 'dark',
      panelLanguage: 'zh-CN',
      communityGithubPat: 'ghp_sourceDeviceCommunityPat123456',
      webhookNotification: {
        enabled: true,
        url: 'https://hooks.source.example.com/webhook/tok123?access_token=srcWhTok999',
        signingSecret: 'src-signing-secret-01'
      },
      typingPredictionFx: {
        enabled: true,
        predictCustomApiKey: 'sk-source-predict-secret-1234567890'
      }
    }
  });
  writeJson(path.join(stateDir, 'modules.json'), {
    schemaVersion: 2,
    modules: {
      meter: { enabled: true },
      proxy: {
        enabled: true,
        url: 'http://srcUser:srcPass@127.0.0.1:7890'
      }
    }
  });
  writeJson(path.join(stateDir, 'context-viewer-models.json'), {
    providers: [
      {
        id: 'prov-main',
        name: 'Primary Provider',
        baseUrl: 'https://api.example.com',
        apiKey: 'sk-provider-secret-key-w32-999999',
        enabled: true,
        models: [{ id: 'model-a', upstreamId: 'model-a' }]
      }
    ]
  });
  writeJson(path.join(stateDir, 'accounts_v1.json'), {
    version: 1,
    activeAccountEmail: 'alice@example.com',
    accounts: [
      {
        email: 'alice@example.com',
        refreshToken: '1//0g_source_oauth_refresh_w32_888888',
        accessToken: 'ya29.source_oauth_access_w32_777777',
        tier: 'pro'
      }
    ]
  });
}

test('R32-05 (1a): 新机默认 includeCredentials=false 通过 Folder / Gist / WebDAV 拉取加密凭据包带正确口令自动恢复账号与自定义模型凭据', async () => {
  const srcDir = makeTmpDir('ag-w32-p1-src-');
  const freshFolderDev = makeTmpDir('ag-w32-p1-folder-dst-');
  const freshGistDev = makeTmpDir('ag-w32-p1-gist-dst-');
  const freshDavDev = makeTmpDir('ag-w32-p1-dav-dst-');
  const cloudFolder = makeTmpDir('ag-w32-p1-cloud-');
  const passphrase = 'FreshMachine#Decrypt2026!';
  let davServer = null;

  try {
    seedSourceDeviceWithCredentials(srcDir);

    const encExport = await configSync.exportConfigBundleAsync({
      stateDir: srcDir,
      includeCredentials: true,
      passphrase
    });
    assert.equal(encExport.ok, true);
    assert.equal(encExport.bundle.encrypted, true);
    assert.equal(encExport.bundle.includesCredentials, true);
    const encJsonText = JSON.stringify(encExport.bundle, null, 2);

    fs.writeFileSync(path.join(cloudFolder, configSync.SYNC_BACKUP_FILENAME), encJsonText, 'utf8');
    const saveFolder = configSync.saveSyncSettings({
      provider: 'folder',
      enabled: true,
      folderPath: cloudFolder
    }, { stateDir: freshFolderDev });
    assert.equal(saveFolder.ok, true);
    assert.equal(saveFolder.config.includeCredentials, false);

    const folderPull = await configSync.runConfigSync(
      { action: 'pull', passphrase },
      { stateDir: freshFolderDev }
    );
    assert.equal(folderPull.ok, true);
    assert.equal(folderPull.detail.appliedSections.includes('credentials'), true);
    assert.equal(readJson(path.join(freshFolderDev, 'accounts_v1.json')).accounts[0].refreshToken, '1//0g_source_oauth_refresh_w32_888888');
    assert.equal(readJson(path.join(freshFolderDev, 'context-viewer-models.json')).providers[0].apiKey, 'sk-provider-secret-key-w32-999999');
    assert.equal(readJson(path.join(freshFolderDev, 'custom_plan_v1.json')).uiPreferences.communityGithubPat, 'ghp_sourceDeviceCommunityPat123456');
    assert.equal(readJson(path.join(freshFolderDev, 'modules.json')).modules.proxy.url, 'http://srcUser:srcPass@127.0.0.1:7890');

    const gistId = 'aabbccddeeff00112233';
    configSync.saveSyncSettings({
      provider: 'gist',
      enabled: true,
      gistId,
      gistToken: 'ghp_freshGistPullToken123456',
      passphrase
    }, { stateDir: freshGistDev });
    assert.equal(configSync.getSyncStatus({ stateDir: freshGistDev }).config.includeCredentials, false);

    const gistPull = await configSync.runConfigSync(
      { action: 'pull' },
      {
        stateDir: freshGistDev,
        transport: async () => ({
          status: 200,
          headers: {},
          body: JSON.stringify({
            id: gistId,
            public: false,
            updated_at: '2026-12-25T12:00:00.000Z',
            files: {
              [configSync.SYNC_BACKUP_FILENAME]: { content: encJsonText }
            }
          })
        })
      }
    );
    assert.equal(gistPull.ok, true);
    assert.equal(gistPull.detail.appliedSections.includes('credentials'), true);
    assert.equal(readJson(path.join(freshGistDev, 'accounts_v1.json')).accounts[0].accessToken, 'ya29.source_oauth_access_w32_777777');
    assert.equal(readJson(path.join(freshGistDev, 'context-viewer-models.json')).providers[0].apiKey, 'sk-provider-secret-key-w32-999999');

    davServer = http.createServer((req, res) => {
      if (req.method === 'GET') {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(encJsonText);
        return;
      }
      res.writeHead(200);
      res.end();
    });
    await new Promise((resolve) => davServer.listen(0, '127.0.0.1', resolve));
    const davUrl = `http://127.0.0.1:${davServer.address().port}/dav/acv`;

    configSync.saveSyncSettings({
      provider: 'webdav',
      enabled: true,
      webdavUrl: davUrl
    }, { stateDir: freshDavDev });
    assert.equal(configSync.getSyncStatus({ stateDir: freshDavDev }).config.includeCredentials, false);

    const davPull = await configSync.runConfigSync(
      { action: 'pull', passphrase },
      { stateDir: freshDavDev }
    );
    assert.equal(davPull.ok, true);
    assert.equal(davPull.detail.appliedSections.includes('credentials'), true);
    assert.equal(readJson(path.join(freshDavDev, 'accounts_v1.json')).activeAccountEmail, 'alice@example.com');
    assert.equal(readJson(path.join(freshDavDev, 'context-viewer-models.json')).providers[0].apiKey, 'sk-provider-secret-key-w32-999999');
  } finally {
    if (davServer) await new Promise((resolve) => davServer.close(resolve));
    rmDirSafe(srcDir);
    rmDirSafe(freshFolderDev);
    rmDirSafe(freshGistDev);
    rmDirSafe(freshDavDev);
    rmDirSafe(cloudFolder);
  }
});

test('R32-05 (1b): pull 显式 includeCredentials 优先，且未加密包或加密非凭据包保持默认安全边界不误导入凭据', async () => {
  const srcDir = makeTmpDir('ag-w32-p1b-src-');
  const devExplicitFalse = makeTmpDir('ag-w32-p1b-false-');
  const devPlainWithCreds = makeTmpDir('ag-w32-p1b-plain-');
  const devExplicitTruePlain = makeTmpDir('ag-w32-p1b-true-');
  const devEncryptedNoCreds = makeTmpDir('ag-w32-p1b-enc-nocred-');
  const cloudEnc = makeTmpDir('ag-w32-p1b-cloud-enc-');
  const cloudPlain = makeTmpDir('ag-w32-p1b-cloud-plain-');
  const cloudEncNoCreds = makeTmpDir('ag-w32-p1b-cloud-enc-nocred-');
  const passphrase = 'ExplicitFlag#Pass2026';

  try {
    seedSourceDeviceWithCredentials(srcDir);

    const encWithCreds = await configSync.exportConfigBundleAsync({
      stateDir: srcDir,
      includeCredentials: true,
      passphrase
    });
    fs.writeFileSync(path.join(cloudEnc, configSync.SYNC_BACKUP_FILENAME), JSON.stringify(encWithCreds.bundle, null, 2), 'utf8');

    writeJson(path.join(devExplicitFalse, 'custom_plan_v1.json'), {
      version: '1.1.0',
      uiPreferences: {
        themeMode: 'light',
        communityGithubPat: 'ghp_localMustSurviveExplicitFalse1234'
      }
    });
    writeJson(path.join(devExplicitFalse, 'modules.json'), {
      schemaVersion: 2,
      modules: {
        meter: { enabled: true },
        proxy: {
          enabled: true,
          url: 'http://localProxyUser:localProxyPass@127.0.0.1:7890'
        }
      }
    });
    configSync.saveSyncSettings({
      provider: 'folder',
      enabled: true,
      includeCredentials: true,
      passphrase,
      folderPath: cloudEnc
    }, { stateDir: devExplicitFalse });

    const pullExplicitFalse = await configSync.runConfigSync(
      { action: 'pull', includeCredentials: false },
      { stateDir: devExplicitFalse }
    );
    assert.equal(pullExplicitFalse.ok, true);
    assert.equal(pullExplicitFalse.detail.appliedSections.includes('credentials'), false);
    assert.equal(fs.existsSync(path.join(devExplicitFalse, 'accounts_v1.json')), false);
    assert.equal(fs.existsSync(path.join(devExplicitFalse, 'context-viewer-models.json')), false);
    assert.equal(readJson(path.join(devExplicitFalse, 'custom_plan_v1.json')).uiPreferences.communityGithubPat, 'ghp_localMustSurviveExplicitFalse1234');
    assert.equal(readJson(path.join(devExplicitFalse, 'modules.json')).modules.proxy.url, 'http://localProxyUser:localProxyPass@127.0.0.1:7890');

    const plainWithCreds = await configSync.exportConfigBundleAsync({
      stateDir: srcDir,
      includeCredentials: true,
      passphrase: ''
    });
    assert.equal(plainWithCreds.bundle.encrypted, false);
    assert.equal(plainWithCreds.bundle.includesCredentials, true);
    fs.writeFileSync(path.join(cloudPlain, configSync.SYNC_BACKUP_FILENAME), JSON.stringify(plainWithCreds.bundle, null, 2), 'utf8');

    configSync.saveSyncSettings({
      provider: 'folder',
      enabled: true,
      includeCredentials: false,
      folderPath: cloudPlain
    }, { stateDir: devPlainWithCreds });

    const pullPlainBlocked = await configSync.runConfigSync(
      { action: 'pull' },
      { stateDir: devPlainWithCreds }
    );
    assert.equal(pullPlainBlocked.ok, true);
    assert.equal(pullPlainBlocked.detail.appliedSections.includes('credentials'), false);
    assert.equal(fs.existsSync(path.join(devPlainWithCreds, 'accounts_v1.json')), false);
    assert.equal(fs.existsSync(path.join(devPlainWithCreds, 'context-viewer-models.json')), false);

    configSync.saveSyncSettings({
      provider: 'folder',
      enabled: true,
      includeCredentials: false,
      folderPath: cloudPlain
    }, { stateDir: devExplicitTruePlain });

    const pullPlainExplicitTrue = await configSync.runConfigSync(
      { action: 'pull', includeCredentials: true },
      { stateDir: devExplicitTruePlain }
    );
    assert.equal(pullPlainExplicitTrue.ok, true);
    assert.equal(pullPlainExplicitTrue.detail.appliedSections.includes('credentials'), true);
    assert.equal(readJson(path.join(devExplicitTruePlain, 'accounts_v1.json')).activeAccountEmail, 'alice@example.com');

    const encNoCreds = await configSync.exportConfigBundleAsync({
      stateDir: srcDir,
      includeCredentials: false,
      passphrase
    });
    fs.writeFileSync(path.join(cloudEncNoCreds, configSync.SYNC_BACKUP_FILENAME), JSON.stringify(encNoCreds.bundle, null, 2), 'utf8');

    writeJson(path.join(devEncryptedNoCreds, 'custom_plan_v1.json'), {
      version: '1.1.0',
      uiPreferences: {
        themeMode: 'light',
        communityGithubPat: 'ghp_localPatMustSurviveEncNoCreds1234'
      }
    });
    configSync.saveSyncSettings({
      provider: 'folder',
      enabled: true,
      includeCredentials: false,
      folderPath: cloudEncNoCreds
    }, { stateDir: devEncryptedNoCreds });

    const pullEncNoCreds = await configSync.runConfigSync(
      { action: 'pull', passphrase },
      { stateDir: devEncryptedNoCreds }
    );
    assert.equal(pullEncNoCreds.ok, true);
    assert.equal(pullEncNoCreds.detail.appliedSections.includes('credentials'), false);
    assert.equal(readJson(path.join(devEncryptedNoCreds, 'custom_plan_v1.json')).uiPreferences.themeMode, 'dark');
    assert.equal(readJson(path.join(devEncryptedNoCreds, 'custom_plan_v1.json')).uiPreferences.communityGithubPat, 'ghp_localPatMustSurviveEncNoCreds1234');
  } finally {
    rmDirSafe(srcDir);
    rmDirSafe(devExplicitFalse);
    rmDirSafe(devPlainWithCreds);
    rmDirSafe(devExplicitTruePlain);
    rmDirSafe(devEncryptedNoCreds);
    rmDirSafe(cloudEnc);
    rmDirSafe(cloudPlain);
    rmDirSafe(cloudEncNoCreds);
  }
});

test('R32-05 (2): 非凭据导入递归保留 settings 任意深层敏感键、鉴权 URL、对象数组凭据与内嵌令牌，同时更新非敏感配置', () => {
  const srcDir = makeTmpDir('ag-w32-p2-src-');
  const dstDir = makeTmpDir('ag-w32-p2-dst-');
  try {
    writeJson(path.join(srcDir, 'custom_plan_v1.json'), {
      version: '1.1.0',
      uiPreferences: {
        themeMode: 'light',
        panelLanguage: 'en-US'
      },
      integrations: {
        notion: {
          enabled: true,
          workspaceName: 'Remote-WS',
          apiKey: 'sk-remote-notion-should-strip-999999',
          nestedAuth: {
            clientSecret: 'remote-client-secret',
            refreshToken: 'remote-refresh-token',
            bearerNote: 'Bearer remoteBearerTokenValue123456'
          }
        },
        proxyRouting: {
          mode: 'rule',
          endpointUrl: 'http://remoteUser:remotePass@proxy.internal:8080/v1',
          socksProxy: 'socks5://remoteSocks:remotePw@127.0.0.1:1080',
          queryAuthEndpoint: 'https://relay.example.com/ingest?env=prod&api_key=remoteApiKey999',
          publicDocsUrl: 'https://docs.remote.example.com/guide'
        },
        alertChannels: [
          {
            id: 'chan-ops',
            label: 'Ops Updated',
            webhookUrl: 'https://hooks.slack.com/services/T1/B1/REMOTE_SECRET',
            signingSecret: 'remote-chan-secret'
          },
          {
            id: 'chan-dev',
            label: 'Dev Updated',
            webhookUrl: 'https://oapi.dingtalk.com/robot/send?access_token=remoteDingTok999',
            authHeader: 'Bearer remoteChanAuth999'
          }
        ],
        webhookUrlList: [
          'https://hooks.remote.example.com/webhooks/111/secretA',
          'https://status.remote.example.com/health'
        ]
      }
    });

    const exported = configSync.exportConfigBundle({
      stateDir: srcDir,
      includeCredentials: false
    });
    assert.equal(exported.ok, true);
    const exportedStr = JSON.stringify(exported.bundle);
    for (const leaked of [
      'sk-remote-notion-should-strip-999999',
      'remote-client-secret',
      'remote-refresh-token',
      'remoteBearerTokenValue123456',
      'remoteUser:remotePass',
      'remoteSocks:remotePw',
      'remoteApiKey999',
      'REMOTE_SECRET',
      'remote-chan-secret',
      'remoteDingTok999',
      'remoteChanAuth999',
      'secretA'
    ]) {
      assert.equal(exportedStr.includes(leaked), false, `脱敏包泄漏敏感值: ${leaked}`);
    }

    writeJson(path.join(dstDir, 'custom_plan_v1.json'), {
      version: '1.1.0',
      uiPreferences: {
        themeMode: 'dark',
        panelLanguage: 'zh-CN'
      },
      integrations: {
        notion: {
          enabled: false,
          workspaceName: 'Local-WS',
          apiKey: 'sk-local-notion-must-survive-123456',
          nestedAuth: {
            clientSecret: 'local-client-secret-keep',
            refreshToken: 'local-refresh-token-keep',
            bearerNote: 'Bearer localBearerTokenValue987654'
          }
        },
        proxyRouting: {
          mode: 'direct',
          endpointUrl: 'http://localUser:localPass@proxy.internal:8080/v1',
          socksProxy: 'socks5://localSocks:localPw@127.0.0.1:1080',
          queryAuthEndpoint: 'https://relay.example.com/ingest?env=prod&api_key=localApiKeyKeep777',
          publicDocsUrl: 'https://docs.local.example.com/old'
        },
        alertChannels: [
          {
            id: 'chan-dev',
            label: 'Dev Old',
            webhookUrl: 'https://oapi.dingtalk.com/robot/send?access_token=localDingTokKeep222',
            authHeader: 'Bearer localChanAuthKeep222'
          },
          {
            id: 'chan-ops',
            label: 'Ops Old',
            webhookUrl: 'https://hooks.slack.com/services/T9/B9/LOCAL_OPS_SECRET',
            signingSecret: 'local-chan-secret-keep'
          }
        ],
        webhookUrlList: [
          'https://hooks.local.example.com/webhooks/999/localSecretListA',
          'https://status.local.example.com/old-health'
        ]
      },
      localOnlyVault: {
        nonSensitiveFlag: true,
        deepTier: {
          privateKey: 'local-private-key-keep',
          customWebhookUrl: 'https://hooks.local.example.com/webhook/only-local-secret'
        }
      },
      localOnlyPlainBranch: {
        obsoleteSetting: 'should-not-resurrect'
      }
    });

    const imported = configSync.importConfigBundle(exported.bundle, {
      stateDir: dstDir,
      includeCredentials: false
    });
    assert.equal(imported.ok, true);

    const merged = readJson(path.join(dstDir, 'custom_plan_v1.json'));
    assert.equal(merged.uiPreferences.themeMode, 'light');
    assert.equal(merged.uiPreferences.panelLanguage, 'en-US');

    assert.equal(merged.integrations.notion.enabled, true);
    assert.equal(merged.integrations.notion.workspaceName, 'Remote-WS');
    assert.equal(merged.integrations.notion.apiKey, 'sk-local-notion-must-survive-123456');
    assert.equal(merged.integrations.notion.nestedAuth.clientSecret, 'local-client-secret-keep');
    assert.equal(merged.integrations.notion.nestedAuth.refreshToken, 'local-refresh-token-keep');
    assert.equal(merged.integrations.notion.nestedAuth.bearerNote, 'Bearer localBearerTokenValue987654');

    assert.equal(merged.integrations.proxyRouting.mode, 'rule');
    assert.equal(merged.integrations.proxyRouting.endpointUrl, 'http://localUser:localPass@proxy.internal:8080/v1');
    assert.equal(merged.integrations.proxyRouting.socksProxy, 'socks5://localSocks:localPw@127.0.0.1:1080');
    assert.equal(merged.integrations.proxyRouting.queryAuthEndpoint, 'https://relay.example.com/ingest?env=prod&api_key=localApiKeyKeep777');
    assert.equal(merged.integrations.proxyRouting.publicDocsUrl, 'https://docs.remote.example.com/guide');

    const opsChan = merged.integrations.alertChannels.find((c) => c.id === 'chan-ops');
    const devChan = merged.integrations.alertChannels.find((c) => c.id === 'chan-dev');
    assert.equal(opsChan.label, 'Ops Updated');
    assert.equal(opsChan.webhookUrl, 'https://hooks.slack.com/services/T9/B9/LOCAL_OPS_SECRET');
    assert.equal(opsChan.signingSecret, 'local-chan-secret-keep');
    assert.equal(devChan.label, 'Dev Updated');
    assert.equal(devChan.webhookUrl, 'https://oapi.dingtalk.com/robot/send?access_token=localDingTokKeep222');
    assert.equal(devChan.authHeader, 'Bearer localChanAuthKeep222');

    assert.equal(merged.integrations.webhookUrlList[0], 'https://hooks.local.example.com/webhooks/999/localSecretListA');
    assert.equal(merged.integrations.webhookUrlList[1], 'https://status.remote.example.com/health');

    assert.equal(merged.localOnlyVault.deepTier.privateKey, 'local-private-key-keep');
    assert.equal(merged.localOnlyVault.deepTier.customWebhookUrl, 'https://hooks.local.example.com/webhook/only-local-secret');
    assert.equal(merged.localOnlyVault.nonSensitiveFlag, undefined);
    assert.equal(merged.localOnlyPlainBranch, undefined);
  } finally {
    rmDirSafe(srcDir);
    rmDirSafe(dstDir);
  }
});

test('R32-05 (3a): executeHttpRequest 硬性总墙钟超时终止慢速滴流响应并销毁连接', async () => {
  const activeIntervals = new Set();
  const activeSockets = new Set();
  let serverSawClose = false;

  const trickleServer = http.createServer((req, res) => {
    activeSockets.add(req.socket);
    req.socket.on('close', () => {
      activeSockets.delete(req.socket);
    });
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.write(' ');
    const iv = setInterval(() => {
      if (res.destroyed || res.writableEnded) {
        clearInterval(iv);
        activeIntervals.delete(iv);
        return;
      }
      try {
        res.write(' ');
      } catch {
        clearInterval(iv);
        activeIntervals.delete(iv);
      }
    }, 20);
    activeIntervals.add(iv);
    res.on('close', () => {
      serverSawClose = true;
      clearInterval(iv);
      activeIntervals.delete(iv);
    });
  });

  await new Promise((resolve) => trickleServer.listen(0, '127.0.0.1', resolve));
  const port = trickleServer.address().port;

  try {
    const t0 = Date.now();
    await assert.rejects(
      () => configSync.executeHttpRequest(
        {
          method: 'GET',
          url: `http://127.0.0.1:${port}/trickle`
        },
        {
          timeoutMs: 2000,
          hardTimeoutMs: 140
        }
      ),
      (err) => Boolean(err && err.code === 'ERR_SYNC_TIMEOUT' && err.hardTimeout === true)
    );
    const elapsed = Date.now() - t0;
    assert.ok(elapsed >= 100 && elapsed < 1200, `硬超时耗时异常: ${elapsed}ms`);

    const t1 = Date.now();
    await assert.rejects(
      () => configSync.executeHttpRequest(
        {
          method: 'GET',
          url: `http://127.0.0.1:${port}/trickle-via-timeoutms`
        },
        {
          timeoutMs: 120
        }
      ),
      (err) => Boolean(err && err.code === 'ERR_SYNC_TIMEOUT' && err.hardTimeout === true)
    );
    const elapsed2 = Date.now() - t1;
    assert.ok(elapsed2 >= 90 && elapsed2 < 1200, `仅传 timeoutMs 时硬超时耗时异常: ${elapsed2}ms`);

    await new Promise((r) => setTimeout(r, 60));
    assert.equal(serverSawClose, true);

    await assert.rejects(
      () => configSync.executeHttpRequest(
        {
          method: 'GET',
          url: 'https://api.github.com/user'
        },
        {
          hardTimeoutMs: 80,
          transport: () => new Promise(() => {})
        }
      ),
      (err) => Boolean(err && err.code === 'ERR_SYNC_TIMEOUT' && err.hardTimeout === true)
    );
  } finally {
    for (const iv of activeIntervals) clearInterval(iv);
    for (const sock of activeSockets) {
      try { sock.destroy(); } catch { }
    }
    await new Promise((resolve) => trickleServer.close(resolve));
  }
});

test('R32-05 (3b): 慢速滴流触发硬超时后立即释放 autoSyncInFlight 互斥锁，后续自动同步可正常恢复', async () => {
  const stateDir = makeTmpDir('ag-w32-p3-autosync-');
  const activeIntervals = new Set();
  const activeSockets = new Set();
  const storedFiles = new Map();
  let trickleMode = true;

  const davServer = http.createServer((req, res) => {
    activeSockets.add(req.socket);
    req.socket.on('close', () => {
      activeSockets.delete(req.socket);
    });
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      if (trickleMode) {
        res.writeHead(200, { 'Content-Type': 'text/plain' });
        res.write('.');
        const iv = setInterval(() => {
          if (res.destroyed || res.writableEnded) {
            clearInterval(iv);
            activeIntervals.delete(iv);
            return;
          }
          try {
            res.write('.');
          } catch {
            clearInterval(iv);
            activeIntervals.delete(iv);
          }
        }, 20);
        activeIntervals.add(iv);
        res.on('close', () => {
          clearInterval(iv);
          activeIntervals.delete(iv);
        });
        return;
      }
      if (req.method === 'PUT') {
        storedFiles.set(req.url, Buffer.concat(chunks).toString('utf8'));
        res.writeHead(201);
        res.end('Created');
        return;
      }
      if (req.method === 'GET') {
        if (!storedFiles.has(req.url)) {
          res.writeHead(404);
          res.end('Not Found');
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(storedFiles.get(req.url));
        return;
      }
      res.writeHead(200);
      res.end();
    });
  });

  await new Promise((resolve) => davServer.listen(0, '127.0.0.1', resolve));
  const davUrl = `http://127.0.0.1:${davServer.address().port}/dav/acv`;

  try {
    writeJson(path.join(stateDir, 'custom_plan_v1.json'), {
      version: '1.1.0',
      uiPreferences: { themeMode: 'dark', seq: 1 }
    });
    const saved = configSync.saveSyncSettings({
      provider: 'webdav',
      enabled: true,
      autoSync: true,
      includeCredentials: false,
      webdavUrl: davUrl
    }, { stateDir });
    assert.equal(saved.ok, true);

    const firstRes = await new Promise((resolve, reject) => {
      const guard = setTimeout(() => reject(new Error('first_autosync_deadlocked')), 3000);
      const sched = configSync.notifyConfigChangedForAutoSync(stateDir, {
        debounceMs: 10,
        timeoutMs: 2000,
        hardTimeoutMs: 130,
        onComplete: (res) => {
          clearTimeout(guard);
          resolve(res);
        }
      });
      assert.equal(sched.scheduled, true);
    });

    assert.equal(firstRes.ok, false);
    assert.equal(firstRes.code, 'ERR_SYNC_TIMEOUT');

    await new Promise((r) => setImmediate(r));
    assert.equal(configSync.isAutoSyncInFlight(stateDir), false);

    trickleMode = false;
    writeJson(path.join(stateDir, 'custom_plan_v1.json'), {
      version: '1.1.0',
      uiPreferences: { themeMode: 'light', seq: 2 }
    });

    const secondRes = await new Promise((resolve, reject) => {
      const guard = setTimeout(() => reject(new Error('second_autosync_deadlocked')), 3000);
      const sched = configSync.notifyConfigChangedForAutoSync(stateDir, {
        debounceMs: 10,
        hardTimeoutMs: 2000,
        onComplete: (res) => {
          clearTimeout(guard);
          resolve(res);
        }
      });
      assert.equal(sched.scheduled, true);
    });

    assert.equal(secondRes.ok, true);
    assert.equal(secondRes.action, 'push');
    await new Promise((r) => setImmediate(r));
    assert.equal(configSync.isAutoSyncInFlight(stateDir), false);
    const savedPayload = storedFiles.get(`/dav/acv/${configSync.SYNC_BACKUP_FILENAME}`);
    assert.ok(savedPayload);
    assert.equal(JSON.parse(savedPayload).data.settings.uiPreferences.seq, 2);
  } finally {
    configSync.cancelPendingAutoSync(stateDir);
    for (const iv of activeIntervals) clearInterval(iv);
    for (const sock of activeSockets) {
      try { sock.destroy(); } catch { }
    }
    await new Promise((resolve) => davServer.close(resolve));
    rmDirSafe(stateDir);
  }
});
