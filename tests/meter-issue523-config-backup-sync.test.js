'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');
const { pathToFileURL } = require('node:url');

const configSync = require('../lib/meter-config-sync');
const {
  ALLOWED_ROUTES,
  LIVE_CAPABILITIES,
  createLiveRequestHandler
} = require('../lib/live-host');

const EXPECTED_ISSUE523_ROUTES = [
  '/config-backup-export',
  '/config-backup-preview',
  '/config-backup-import',
  '/config-backup-snapshots',
  '/config-backup-restore-snapshot',
  '/config-sync-status',
  '/config-sync-save',
  '/config-sync-run'
];

function makeTmpDir(prefix = 'ag-issue523-') {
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

function seedFullStateDir(stateDir, overrides = {}) {
  const settings = overrides.settings || {
    version: '1.0.0',
    lastAccount: 'dev@example.com',
    contextScopeMode: 'unified',
    accounts: {
      'dev@example.com': {
        account: 'dev@example.com',
        planTierOverride: 'pro',
        currency: 'USD'
      }
    },
    uiPreferences: {
      panelLanguage: 'zh-CN',
      themeMode: 'dark',
      displayMode: 'full',
      topbarMode: 'full',
      panelDockMode: 'aux',
      showTurnFooterStats: true,
      showComposerQuotaSummary: true,
      hoverCardsEnabled: true,
      sidebarQuickPinEnabled: true,
      sidebarAccountWidgetEnabled: true,
      classicTopbarShowQuota: true,
      classicTopbarShowContext: true,
      classicTopbarShowSpeed: true,
      classicTopbarShowTokens: true,
      classicTopbarShowCli: true,
      topbarOverviewModeToggleEnabled: true,
      displayModePresets: { compact: { showFooter: false } },
      fullPanelLayoutV1: { leftWidth: 280, order: ['quota', 'history'] },
      communityGithubPat: 'ghp_superSecretCommunityPat9876543210',
      webhookNotification: {
        enabled: true,
        provider: 'dingtalk',
        lowQuotaThresholdPct: 15,
        url: 'https://oapi.dingtalk.com/robot/send?access_token=ding_secret_token_999999'
      },
      typingPredictionFx: {
        enabled: true,
        predictCustomApiKey: 'sk-openai-predict-secret-abcdef123456'
      },
      starBadge: {
        claimed: true,
        username: 'VeiZhang',
        seal: 'hmac-device-only-seal-secret'
      }
    }
  };
  writeJson(path.join(stateDir, 'custom_plan_v1.json'), settings);

  const modulesCfg = overrides.modulesConfig || {
    schemaVersion: 2,
    modules: {
      meter: { enabled: true },
      chinese: { enabled: true, language: 'zh-CN' },
      proxy: { enabled: true, url: 'http://alice:proxyPassSecret99@127.0.0.1:7890' }
    }
  };
  writeJson(path.join(stateDir, 'modules.json'), modulesCfg);

  writeJson(path.join(stateDir, 'session_user_tags_v1.json'), {
    version: 1,
    updatedAt: 1735000000000,
    tagsBySession: {
      'conv-001': ['architecture', 'issue-523'],
      'conv-002': ['release']
    }
  });
  writeJson(path.join(stateDir, 'session_batch_meta_v1.json'), {
    version: 1,
    pinned: ['conv-001'],
    archived: ['conv-009']
  });
  writeJson(path.join(stateDir, 'session_status_v1.json'), {
    version: '1.0.0',
    updatedAt: '2026-12-24T08:00:00.000Z',
    entries: {
      'conv-001': { status: 'in_progress', updatedAt: 1735000000000, source: 'manual' }
    }
  });
  writeJson(path.join(stateDir, 'custom_pricing.json'), {
    'custom-deepseek-v4': { inputPerMillion: 0.28, outputPerMillion: 0.42 }
  });
  writeJson(path.join(stateDir, 'composer_drafts_v1.json'), {
    version: 1,
    updatedAt: '2026-12-24T08:05:00.000Z',
    entries: {
      'conv-001': {
        text: '请帮我核对配置同步加密规范',
        updatedAt: 1735000001000,
        attachments: [{ id: 'deadbeef00112233445566778899aabb', size: 12345678, localPath: 'D:\\huge\\video.mp4' }]
      }
    }
  });
  writeJson(path.join(stateDir, 'session_bookmarks_v1.json'), {
    version: 1,
    bookmarks: {
      'conv-001': [{ floor: 3, label: '核心加密设计' }]
    }
  });

  writeJson(path.join(stateDir, 'context-viewer-models.json'), {
    providers: [
      {
        id: 'prov-deepseek',
        name: 'DeepSeek Official',
        preset: 'deepseek',
        baseUrl: 'https://api.deepseek.com',
        apiKey: 'sk-deepseek-prod-secret-xyz987654321',
        enabled: true,
        models: [{ id: 'deepseek-v4', upstreamId: 'deepseek-v4' }]
      }
    ]
  });
  writeJson(path.join(stateDir, 'accounts_v1.json'), {
    version: 1,
    activeAccountEmail: 'dev@example.com',
    accounts: [
      {
        email: 'dev@example.com',
        refreshToken: '1//0g_oauth_refresh_secret_777777',
        accessToken: 'ya29.oauth_access_secret_888888',
        tier: 'pro'
      }
    ]
  });

  fs.writeFileSync(path.join(stateDir, 'pricing-ledger.sqlite'), Buffer.alloc(384 * 1024, 0x41));
  fs.writeFileSync(path.join(stateDir, 'pricing_ledger_v1.json'), JSON.stringify({ hugeLedger: 'X'.repeat(200 * 1024) }));
  fs.writeFileSync(path.join(stateDir, 'token_usage_archive_v2.json'), JSON.stringify({ hugeArchive: 'Y'.repeat(200 * 1024) }));
}

function httpJsonRequest({ port, method = 'POST', routePath, headers = {}, body = null }) {
  return new Promise((resolve, reject) => {
    const payload = body !== null && method !== 'GET' ? JSON.stringify(body) : null;
    const req = http.request({
      hostname: '127.0.0.1',
      port,
      path: routePath,
      method,
      headers: {
        ...(payload !== null ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}),
        ...headers
      }
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try { json = JSON.parse(text); } catch { }
        resolve({ status: res.statusCode, text, json, headers: res.headers });
      });
    });
    req.on('error', reject);
    if (payload !== null) req.write(payload);
    req.end();
  });
}

test('Issue #523: 默认脱敏导出零凭据泄漏、轻量排除大账本，且导入脱敏包保护本机已有密钥', () => {
  const srcDir = makeTmpDir('ag-523-redacted-src-');
  const dstDir = makeTmpDir('ag-523-redacted-dst-');
  try {
    seedFullStateDir(srcDir);

    const exported = configSync.exportConfigBundle({
      stateDir: srcDir,
      includeCredentials: false
    });
    assert.equal(exported.ok, true);
    assert.equal(exported.bundle.schema, 'ag-config-backup/v1');
    assert.equal(exported.bundle.includesCredentials, false);
    assert.equal(exported.bundle.encrypted, false);
    assert.ok(exported.bundle.sections.includes('settings'));
    assert.ok(exported.bundle.sections.includes('modulesConfig'));
    assert.ok(exported.bundle.sections.includes('userMetadata'));
    assert.ok(!exported.bundle.sections.includes('credentials'));
    assert.equal(exported.bundle.data.credentials, undefined);

    const serialized = JSON.stringify(exported.bundle);
    assert.ok(Buffer.byteLength(serialized, 'utf8') < 32 * 1024, `脱敏备份包过大: ${serialized.length} 字节`);

    const forbiddenSecrets = [
      'ghp_superSecretCommunityPat9876543210',
      'ding_secret_token_999999',
      'sk-openai-predict-secret-abcdef123456',
      'proxyPassSecret99',
      'sk-deepseek-prod-secret-xyz987654321',
      '1//0g_oauth_refresh_secret_777777',
      'ya29.oauth_access_secret_888888',
      'hmac-device-only-seal-secret',
      'D:\\huge\\video.mp4'
    ];
    for (const secret of forbiddenSecrets) {
      assert.equal(serialized.includes(secret), false, `默认脱敏导出意外泄漏敏感信息: ${secret}`);
    }

    assert.equal(exported.bundle.data.settings.uiPreferences.themeMode, 'dark');
    assert.equal(exported.bundle.data.settings.uiPreferences.webhookNotification.lowQuotaThresholdPct, 15);
    assert.equal(exported.bundle.data.settings.uiPreferences.webhookNotification.url, '');
    assert.equal(exported.bundle.data.modulesConfig.modules.proxy.url, 'http://127.0.0.1:7890/');
    assert.deepEqual(exported.bundle.data.userMetadata.sessionTags.tagsBySession['conv-001'], ['architecture', 'issue-523']);
    assert.equal(exported.bundle.data.userMetadata.composerDrafts.entries['conv-001'].text, '请帮我核对配置同步加密规范');
    assert.equal(exported.bundle.data.userMetadata.composerDrafts.entries['conv-001'].attachments, undefined);

    writeJson(path.join(dstDir, 'custom_plan_v1.json'), {
      uiPreferences: {
        themeMode: 'light',
        communityGithubPat: 'ghp_existingLocalPatMustSurvive123456',
        webhookNotification: {
          enabled: true,
          url: 'https://hooks.slack.com/services/T000/B000/localSecretSurvive'
        },
        typingPredictionFx: {
          predictCustomApiKey: 'sk-local-predict-must-survive'
        }
      }
    });
    const imported = configSync.importConfigBundle(exported.bundle, { stateDir: dstDir });
    assert.equal(imported.ok, true);
    assert.ok(imported.snapshotId);
    assert.ok(imported.appliedSections.includes('settings'));
    assert.ok(!imported.appliedSections.includes('credentials'));

    const dstSettings = readJson(path.join(dstDir, 'custom_plan_v1.json'));
    assert.equal(dstSettings.uiPreferences.themeMode, 'dark');
    assert.equal(dstSettings.uiPreferences.communityGithubPat, 'ghp_existingLocalPatMustSurvive123456');
    assert.equal(dstSettings.uiPreferences.webhookNotification.url, 'https://hooks.slack.com/services/T000/B000/localSecretSurvive');
    assert.equal(dstSettings.uiPreferences.typingPredictionFx.predictCustomApiKey, 'sk-local-predict-must-survive');
  } finally {
    rmDirSafe(srcDir);
    rmDirSafe(dstDir);
  }
});

test('Issue #523: 含凭据 AES-256-GCM 加密导出、预览摘要、错误密码/篡改拒绝与正确密码无损导入', () => {
  const srcDir = makeTmpDir('ag-523-enc-src-');
  const dstDir = makeTmpDir('ag-523-enc-dst-');
  const passphrase = 'Issue523#StrongPass!2026';
  try {
    seedFullStateDir(srcDir);

    const exported = configSync.exportConfigBundle({
      stateDir: srcDir,
      includeCredentials: true,
      passphrase
    });
    assert.equal(exported.ok, true);
    const env = exported.bundle;
    assert.equal(env.schema, 'ag-config-backup/v1');
    assert.equal(env.encrypted, true);
    assert.equal(env.kdf, 'pbkdf2-sha256');
    assert.equal(env.iterations, 210000);
    assert.equal(env.includesCredentials, true);
    assert.equal(Buffer.from(env.salt, 'base64').length, 16);
    assert.equal(Buffer.from(env.iv, 'base64').length, 12);
    assert.equal(Buffer.from(env.authTag, 'base64').length, 16);
    assert.ok(Buffer.from(env.ciphertext, 'base64').length > 32);

    const envText = JSON.stringify(env);
    assert.equal(envText.includes('sk-deepseek-prod-secret-xyz987654321'), false);
    assert.equal(envText.includes('1//0g_oauth_refresh_secret_777777'), false);

    const lockedPreview = configSync.previewConfigBundle(env);
    assert.equal(lockedPreview.ok, true);
    assert.equal(lockedPreview.requiresPassphrase, true);
    assert.equal(lockedPreview.meta.encrypted, true);
    assert.equal(lockedPreview.meta.includesCredentials, true);

    const wrongPreview = configSync.previewConfigBundle(env, { passphrase: 'wrong-password' });
    assert.equal(wrongPreview.ok, false);
    assert.equal(wrongPreview.code, 'ERR_BAD_PASSPHRASE');

    const wrongImport = configSync.importConfigBundle(env, { stateDir: dstDir, passphrase: 'wrong-password' });
    assert.equal(wrongImport.ok, false);
    assert.equal(wrongImport.code, 'ERR_BAD_PASSPHRASE');
    assert.equal(fs.existsSync(path.join(dstDir, 'custom_plan_v1.json')), false);

    const tampered = { ...env };
    const tagBuf = Buffer.from(env.authTag, 'base64');
    tagBuf[0] ^= 0xff;
    tampered.authTag = tagBuf.toString('base64');
    const tamperedRes = configSync.importConfigBundle(tampered, { stateDir: dstDir, passphrase });
    assert.equal(tamperedRes.ok, false);
    assert.equal(tamperedRes.code, 'ERR_BAD_PASSPHRASE');

    assert.equal(configSync.importConfigBundle('{broken json', { stateDir: dstDir }).code, 'ERR_INVALID_BUNDLE');
    assert.equal(configSync.importConfigBundle({ schema: 'unknown/v9', data: {} }, { stateDir: dstDir }).code, 'ERR_INVALID_BUNDLE');
    assert.equal(configSync.importConfigBundle({ ...env, iv: Buffer.alloc(4).toString('base64') }, { stateDir: dstDir, passphrase }).code, 'ERR_INVALID_BUNDLE');

    const unlockedPreview = configSync.previewConfigBundle(env, { passphrase });
    assert.equal(unlockedPreview.ok, true);
    assert.equal(unlockedPreview.requiresPassphrase, false);
    assert.equal(unlockedPreview.sectionsSummary.credentials.included, true);
    assert.equal(unlockedPreview.sectionsSummary.credentials.customModelProvidersCount, 1);
    assert.equal(unlockedPreview.sectionsSummary.credentials.oauthAccountsCount, 1);
    assert.equal(unlockedPreview.sectionsSummary.userMetadata.sessionTagsCount, 2);

    const imported = configSync.importConfigBundle(env, { stateDir: dstDir, passphrase, includeCredentials: true });
    assert.equal(imported.ok, true);
    assert.deepEqual(imported.appliedSections.sort(), ['credentials', 'modulesConfig', 'settings', 'userMetadata']);

    const dstSettings = readJson(path.join(dstDir, 'custom_plan_v1.json'));
    const dstModels = readJson(path.join(dstDir, 'context-viewer-models.json'));
    const dstAccounts = readJson(path.join(dstDir, 'accounts_v1.json'));
    const dstTags = readJson(path.join(dstDir, 'session_user_tags_v1.json'));
    assert.equal(dstSettings.uiPreferences.communityGithubPat, 'ghp_superSecretCommunityPat9876543210');
    assert.equal(dstSettings.uiPreferences.webhookNotification.url, 'https://oapi.dingtalk.com/robot/send?access_token=ding_secret_token_999999');
    assert.equal(dstModels.providers[0].apiKey, 'sk-deepseek-prod-secret-xyz987654321');
    assert.equal(dstAccounts.accounts[0].refreshToken, '1//0g_oauth_refresh_secret_777777');
    assert.deepEqual(dstTags.tagsBySession['conv-001'], ['architecture', 'issue-523']);
  } finally {
    rmDirSafe(srcDir);
    rmDirSafe(dstDir);
  }
});

test('Issue #523: 导入前自动滚动快照生成、10 份上限淘汰与一键无损回滚', () => {
  const workDir = makeTmpDir('ag-523-snap-');
  try {
    seedFullStateDir(workDir);
    const createdSnapIds = [];

    for (let i = 1; i <= 12; i += 1) {
      const bundle = {
        schema: 'ag-config-backup/v1',
        exportedAt: new Date(1735000000000 + i * 1000).toISOString(),
        appVersion: '1.1.23',
        platform: process.platform,
        includesCredentials: false,
        encrypted: false,
        sections: ['settings', 'userMetadata'],
        data: {
          settings: {
            version: '1.0.0',
            uiPreferences: {
              panelLanguage: i % 2 === 0 ? 'en' : 'zh-CN',
              themeMode: i % 2 === 0 ? 'light' : 'dark',
              revisionTag: `rev-${i}`
            }
          },
          userMetadata: {
            panelPresets: { activePreset: `preset-${i}` }
          }
        }
      };
      const res = configSync.importConfigBundle(bundle, {
        stateDir: workDir,
        nowMs: 1735000000000 + i * 2000
      });
      assert.equal(res.ok, true);
      assert.ok(res.snapshotId);
      createdSnapIds.push(res.snapshotId);
    }

    const listed = configSync.listConfigSnapshots({ stateDir: workDir });
    assert.equal(listed.ok, true);
    assert.equal(listed.snapshots.length, 10, '滚动快照必须严格限制保留最新 10 份');

    const remainingIds = listed.snapshots.map((s) => s.id);
    assert.equal(remainingIds.includes(createdSnapIds[0]), false);
    assert.equal(remainingIds.includes(createdSnapIds[1]), false);
    assert.equal(remainingIds[0], createdSnapIds[11]);
    assert.ok(listed.snapshots[0].sizeBytes > 0);
    assert.equal(listed.snapshots[0].reason, 'pre-import');

    assert.equal(readJson(path.join(workDir, 'custom_plan_v1.json')).uiPreferences.revisionTag, 'rev-12');
    const restored = configSync.restoreConfigSnapshot(createdSnapIds[11], { stateDir: workDir });
    assert.equal(restored.ok, true);
    assert.equal(restored.restoredId, createdSnapIds[11]);
    assert.equal(readJson(path.join(workDir, 'custom_plan_v1.json')).uiPreferences.revisionTag, 'rev-11');
    assert.equal(readJson(path.join(workDir, 'panel_presets_v1.json')).activePreset, 'preset-11');

    assert.equal(configSync.restoreConfigSnapshot('../etc/passwd', { stateDir: workDir }).code, 'ERR_INVALID_SNAPSHOT_ID');
    assert.equal(configSync.restoreConfigSnapshot('snap-20260101-000000000-ffffff', { stateDir: workDir }).code, 'ERR_SNAPSHOT_NOT_FOUND');
  } finally {
    rmDirSafe(workDir);
  }
});

test('Issue #523: Folder 云盘通道安全目录护栏、加密 push/pull 闭环与自动防抖同步', async () => {
  const devA = makeTmpDir('ag-523-folder-a-');
  const devB = makeTmpDir('ag-523-folder-b-');
  const cloudFolder = makeTmpDir('ag-523-cloud-');
  try {
    seedFullStateDir(devA);

    assert.equal(configSync.validateSyncFolderPath('C:\\', 'win32').ok, false);
    assert.equal(configSync.validateSyncFolderPath('C:\\Windows\\System32', 'win32').ok, false);
    assert.equal(configSync.validateSyncFolderPath('/', 'linux').ok, false);
    assert.equal(configSync.validateSyncFolderPath('/etc', 'linux').ok, false);
    assert.equal(configSync.validateSyncFolderPath('/Users', 'darwin').ok, false);

    const saveA = configSync.saveSyncSettings({
      provider: 'folder',
      enabled: true,
      autoSync: true,
      includeCredentials: true,
      passphrase: 'CloudFolder#Key2026',
      folderPath: cloudFolder
    }, { stateDir: devA });
    assert.equal(saveA.ok, true);
    assert.equal(saveA.config.provider, 'folder');
    assert.equal(saveA.config.hasEncryptionPassphrase, true);

    const testA = await configSync.runConfigSync({ action: 'test' }, { stateDir: devA });
    assert.equal(testA.ok, true);
    assert.equal(testA.detail.writable, true);

    const pushA = await configSync.runConfigSync({ action: 'push' }, { stateDir: devA });
    assert.equal(pushA.ok, true);
    assert.equal(pushA.detail.encrypted, true);

    const syncFile = path.join(cloudFolder, configSync.SYNC_BACKUP_FILENAME);
    assert.equal(fs.existsSync(syncFile), true);
    assert.equal(readJson(syncFile).encrypted, true);

    configSync.saveSyncSettings({
      provider: 'folder',
      enabled: true,
      includeCredentials: true,
      passphrase: 'CloudFolder#Key2026',
      folderPath: cloudFolder
    }, { stateDir: devB });
    writeJson(path.join(devB, 'custom_plan_v1.json'), { uiPreferences: { themeMode: 'light' } });

    const pullB = await configSync.runConfigSync({ action: 'pull' }, { stateDir: devB });
    assert.equal(pullB.ok, true);
    assert.ok(pullB.snapshotId, 'pull 覆盖本地前必须自动创建滚动快照');
    assert.equal(readJson(path.join(devB, 'custom_plan_v1.json')).uiPreferences.themeMode, 'dark');
    assert.equal(readJson(path.join(devB, 'accounts_v1.json')).accounts[0].refreshToken, '1//0g_oauth_refresh_secret_777777');

    const updatedA = readJson(path.join(devA, 'custom_plan_v1.json'));
    updatedA.uiPreferences.themeMode = 'light';
    writeJson(path.join(devA, 'custom_plan_v1.json'), updatedA);

    let autoSyncDoneCount = 0;
    let lastAutoRes = null;
    await new Promise((resolve) => {
      const doneCb = (res) => {
        autoSyncDoneCount += 1;
        lastAutoRes = res;
        resolve();
      };
      configSync.notifyConfigChangedForAutoSync(devA, { debounceMs: 40, onComplete: doneCb });
      configSync.notifyConfigChangedForAutoSync(devA, { debounceMs: 40, onComplete: doneCb });
      const sched = configSync.notifyConfigChangedForAutoSync(devA, { debounceMs: 40, onComplete: doneCb });
      assert.equal(sched.scheduled, true);
    });
    assert.equal(autoSyncDoneCount, 1);
    assert.equal(lastAutoRes?.ok, true);
    const decryptedAfterAuto = configSync.decryptConfigBundle(readJson(syncFile), 'CloudFolder#Key2026');
    assert.equal(decryptedAfterAuto.ok, true);
    assert.equal(decryptedAfterAuto.bundle.data.settings.uiPreferences.themeMode, 'light');
  } finally {
    configSync.cancelPendingAutoSync(devA);
    rmDirSafe(devA);
    rmDirSafe(devB);
    rmDirSafe(cloudFolder);
  }
});

test('Issue #523: GitHub 私有 Gist 通道（Mock HTTPS Transport、社区 Token 复用、密钥保留与测试态公网护栏）', async () => {
  const devA = makeTmpDir('ag-523-gist-a-');
  const devB = makeTmpDir('ag-523-gist-b-');
  try {
    seedFullStateDir(devA);
    writeJson(path.join(devA, 'community_github_oauth_v1.json'), {
      version: 1,
      token: 'gho_reusedCommunityOAuthToken123456',
      login: 'VeiZhang',
      scope: 'gist'
    });

    const stBefore = configSync.getSyncStatus({ stateDir: devA });
    assert.equal(stBefore.config.canReuseCommunityGithubToken, true);
    assert.equal(stBefore.config.hasGistToken, false);

    configSync.saveSyncSettings({
      provider: 'gist',
      enabled: true,
      includeCredentials: false
    }, { stateDir: devA });

    const blockedRes = await configSync.runConfigSync({ action: 'test' }, {
      stateDir: devA,
      env: { ...process.env, AG_METER_TEST_MODE: '1' }
    });
    assert.equal(blockedRes.ok, false);
    assert.equal(blockedRes.code, 'ERR_TEST_MODE_NETWORK_BLOCKED');

    const gistStore = new Map();
    const calls = [];
    const mockTransport = async (req) => {
      calls.push({ method: req.method, url: req.url, auth: req.headers.Authorization || req.headers.authorization });
      if (req.method === 'POST' && req.url === 'https://api.github.com/gists') {
        const parsed = JSON.parse(req.body);
        assert.equal(parsed.public, false, '自动创建的 Gist 必须是私有的 (public: false)');
        const id = 'a1b2c3d4e5f6a1b2c3d4';
        gistStore.set(id, {
          id,
          public: false,
          owner: { login: 'VeiZhang' },
          updated_at: '2026-12-24T09:00:00Z',
          files: parsed.files
        });
        return { status: 201, headers: {}, body: JSON.stringify(gistStore.get(id)) };
      }
      if (req.method === 'PATCH' && req.url.startsWith('https://api.github.com/gists/')) {
        const id = req.url.split('/').pop();
        const existing = gistStore.get(id);
        if (!existing) return { status: 404, headers: {}, body: '{}' };
        const parsed = JSON.parse(req.body);
        existing.files = { ...existing.files, ...parsed.files };
        existing.updated_at = '2026-12-24T09:10:00Z';
        return { status: 200, headers: {}, body: JSON.stringify(existing) };
      }
      if (req.method === 'GET' && req.url.startsWith('https://api.github.com/gists/')) {
        const id = req.url.split('/').pop();
        const existing = gistStore.get(id);
        if (!existing) return { status: 404, headers: {}, body: '{}' };
        return { status: 200, headers: {}, body: JSON.stringify(existing) };
      }
      return { status: 404, headers: {}, body: '{}' };
    };

    const push1 = await configSync.runConfigSync({ action: 'push' }, { stateDir: devA, transport: mockTransport });
    assert.equal(push1.ok, true);
    assert.equal(push1.detail.created, true);
    assert.equal(push1.detail.isPrivate, true);
    assert.equal(push1.detail.tokenSource, 'community-reused');
    assert.equal(push1.detail.gistId, 'a1b2c3d4e5f6a1b2c3d4');
    assert.equal(calls[0].method, 'POST');
    assert.equal(calls[0].auth, 'Bearer gho_reusedCommunityOAuthToken123456');

    const push2 = await configSync.runConfigSync({ action: 'push' }, { stateDir: devA, transport: mockTransport });
    assert.equal(push2.ok, true);
    assert.equal(push2.detail.created, false);
    const patchCalls = calls.filter((c) => c.method === 'PATCH');
    assert.equal(patchCalls.length, 1);
    assert.equal(patchCalls[0].url, 'https://api.github.com/gists/a1b2c3d4e5f6a1b2c3d4');

    const savedDedicated = configSync.saveSyncSettings({
      gistToken: 'ghp_dedicatedSyncTokenSecret888888'
    }, { stateDir: devA });
    assert.equal(savedDedicated.config.hasGistToken, true);
    assert.equal(savedDedicated.config.maskedGistToken, 'ghp_***');
    assert.equal(JSON.stringify(savedDedicated).includes('ghp_dedicatedSyncTokenSecret888888'), false);

    const savedKeep = configSync.saveSyncSettings({
      autoSync: true,
      gistToken: 'ghp_***'
    }, { stateDir: devA });
    assert.equal(savedKeep.config.hasGistToken, true);
    assert.equal(savedKeep.config.autoSync, true);

    const testGist = await configSync.runConfigSync({ action: 'test' }, { stateDir: devA, transport: mockTransport });
    assert.equal(testGist.ok, true);
    assert.equal(testGist.detail.tokenSource, 'dedicated');
    assert.equal(calls[calls.length - 1].auth, 'Bearer ghp_dedicatedSyncTokenSecret888888');

    configSync.saveSyncSettings({
      provider: 'gist',
      enabled: true,
      gistId: 'a1b2c3d4e5f6a1b2c3d4',
      gistToken: 'ghp_deviceBToken123456'
    }, { stateDir: devB });
    const pullB = await configSync.runConfigSync({ action: 'pull' }, { stateDir: devB, transport: mockTransport });
    assert.equal(pullB.ok, true);
    assert.ok(pullB.snapshotId);
    assert.equal(readJson(path.join(devB, 'custom_plan_v1.json')).uiPreferences.themeMode, 'dark');
    assert.deepEqual(readJson(path.join(devB, 'session_user_tags_v1.json')).tagsBySession['conv-001'], ['architecture', 'issue-523']);
  } finally {
    rmDirSafe(devA);
    rmDirSafe(devB);
  }
});

test('Issue #523: WebDAV 通道 HTTPS/SSRF 严格拦截与真实回环 WebDAV BasicAuth test/PUT/GET 闭环', async () => {
  const blockedCases = [
    ['http://dav.jianguoyun.com/dav/', 'ERR_WEBDAV_HTTPS_REQUIRED'],
    ['https://169.254.169.254/latest/meta-data', 'ERR_WEBDAV_SSRF_BLOCKED'],
    ['https://100.100.100.200/latest/meta-data', 'ERR_WEBDAV_SSRF_BLOCKED'],
    ['https://metadata.google.internal/computeMetadata/v1/', 'ERR_WEBDAV_SSRF_BLOCKED'],
    ['https://0.0.0.0/dav', 'ERR_WEBDAV_SSRF_BLOCKED'],
    ['https://[fe80::1]/dav', 'ERR_WEBDAV_SSRF_BLOCKED'],
    ['https://2852039166/dav', 'ERR_WEBDAV_SSRF_BLOCKED'],
    ['https://user:pass@dav.jianguoyun.com/dav', 'ERR_WEBDAV_INLINE_CREDENTIALS'],
    ['file:///etc/passwd', 'ERR_INVALID_WEBDAV_PROTOCOL']
  ];
  for (const [badUrl, expectedCode] of blockedCases) {
    const res = configSync.validateWebDavUrl(badUrl);
    assert.equal(res.ok, false, `危险 WebDAV URL 未被拦截: ${badUrl}`);
    assert.equal(res.code, expectedCode, `URL ${badUrl} 错误码不符: 期望 ${expectedCode}, 实际 ${res.code}`);
  }
  assert.equal(configSync.validateWebDavUrl('https://dav.jianguoyun.com/dav/Antigravity').ok, true);
  assert.equal(configSync.validateWebDavUrl('https://192.168.1.50:5006/dav/sync').ok, true);
  assert.equal(configSync.validateWebDavUrl('http://127.0.0.1:8080/dav').ok, true);

  const storage = new Map();
  const expectedAuth = 'Basic ' + Buffer.from('elvis:webdavSecretPass!99', 'utf8').toString('base64');
  const davServer = http.createServer((req, res) => {
    if (req.headers.authorization !== expectedAuth) {
      res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="WebDAV"' });
      res.end('Unauthorized');
      return;
    }
    if (req.method === 'OPTIONS') {
      res.writeHead(200, { 'DAV': '1, 2', 'Allow': 'OPTIONS, GET, PUT, PROPFIND' });
      res.end();
      return;
    }
    if (req.method === 'PUT') {
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        storage.set(req.url, Buffer.concat(chunks).toString('utf8'));
        res.writeHead(201);
        res.end('Created');
      });
      return;
    }
    if (req.method === 'GET') {
      if (!storage.has(req.url)) {
        res.writeHead(404);
        res.end('Not Found');
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(storage.get(req.url));
      return;
    }
    res.writeHead(405);
    res.end();
  });

  await new Promise((resolve) => davServer.listen(0, '127.0.0.1', resolve));
  const davPort = davServer.address().port;
  const davBaseUrl = `http://127.0.0.1:${davPort}/dav/acv`;

  const devA = makeTmpDir('ag-523-dav-a-');
  const devB = makeTmpDir('ag-523-dav-b-');
  try {
    seedFullStateDir(devA);

    const saved = configSync.saveSyncSettings({
      provider: 'webdav',
      enabled: true,
      includeCredentials: true,
      passphrase: 'DavEnc#Pass2026',
      webdavUrl: davBaseUrl,
      webdavUsername: 'elvis',
      webdavPassword: 'webdavSecretPass!99'
    }, { stateDir: devA });
    assert.equal(saved.ok, true);
    assert.equal(saved.config.hasWebdavPassword, true);
    assert.equal(JSON.stringify(saved).includes('webdavSecretPass!99'), false);

    const savedAgain = configSync.saveSyncSettings({
      webdavUsername: 'elvis'
    }, { stateDir: devA });
    assert.equal(savedAgain.config.hasWebdavPassword, true);

    const testDav = await configSync.runConfigSync({ action: 'test' }, { stateDir: devA });
    assert.equal(testDav.ok, true);
    assert.equal(testDav.detail.davHeader, '1, 2');

    const pushDav = await configSync.runConfigSync({ action: 'push' }, { stateDir: devA });
    assert.equal(pushDav.ok, true);
    assert.equal(storage.has(`/dav/acv/${configSync.SYNC_BACKUP_FILENAME}`), true);

    configSync.saveSyncSettings({
      provider: 'webdav',
      enabled: true,
      includeCredentials: true,
      passphrase: 'DavEnc#Pass2026',
      webdavUrl: davBaseUrl,
      webdavUsername: 'elvis',
      webdavPassword: 'webdavSecretPass!99'
    }, { stateDir: devB });
    const pullDav = await configSync.runConfigSync({ action: 'pull' }, { stateDir: devB });
    assert.equal(pullDav.ok, true);
    assert.ok(pullDav.snapshotId);
    assert.equal(readJson(path.join(devB, 'context-viewer-models.json')).providers[0].apiKey, 'sk-deepseek-prod-secret-xyz987654321');
  } finally {
    await new Promise((resolve) => davServer.close(resolve));
    rmDirSafe(devA);
    rmDirSafe(devB);
  }
});

test('Issue #523: live-host.js 与 sidecars/panel/main.mjs 路由白名单及全套 HTTP / /api/invoke 往返验证', async () => {
  const sidecarModuleUrl = pathToFileURL(path.resolve(__dirname, '../sidecars/panel/main.mjs')).href;
  const sidecarMod = await import(sidecarModuleUrl);

  assert.equal(LIVE_CAPABILITIES.configBackupSync, true);
  for (const route of EXPECTED_ISSUE523_ROUTES) {
    assert.ok(ALLOWED_ROUTES.includes(route), `live-host ALLOWED_ROUTES 缺失路由: ${route}`);
    assert.ok(sidecarMod.ALLOWED_SIDECAR_INVOKE_ROUTES.has(route), `sidecar ALLOWED_SIDECAR_INVOKE_ROUTES 缺失路由: ${route}`);
  }

  const liveStateDir = makeTmpDir('ag-523-live-');
  const syncFolder = makeTmpDir('ag-523-live-cloud-');
  seedFullStateDir(liveStateDir);

  const secret = crypto.randomBytes(16).toString('hex');
  const origin = 'http://127.0.0.1:43210';
  const handler = createLiveRequestHandler({
    api: { origin, origins: [origin] },
    secret,
    _configSyncStateDir: liveStateDir
  });
  const liveServer = http.createServer(handler);
  await new Promise((resolve) => liveServer.listen(0, '127.0.0.1', resolve));
  const livePort = liveServer.address().port;
  const authHeaders = { Origin: origin, 'X-AG-Context-Token': secret };

  let sidecarRt = null;
  const sidecarStateDir = makeTmpDir('ag-523-sidecar-');
  seedFullStateDir(sidecarStateDir);

  try {
    const expRes = await httpJsonRequest({
      port: livePort,
      method: 'POST',
      routePath: '/config-backup-export',
      headers: authHeaders,
      body: { includeCredentials: true, passphrase: 'LiveHost#Pass123' }
    });
    assert.equal(expRes.status, 200);
    assert.equal(expRes.json.ok, true);
    assert.equal(expRes.json.bundle.encrypted, true);
    assert.ok(expRes.json.fileName.endsWith('.json'));

    const prevRes = await httpJsonRequest({
      port: livePort,
      method: 'POST',
      routePath: '/config-backup-preview',
      headers: authHeaders,
      body: { bundle: expRes.json.bundle, passphrase: 'LiveHost#Pass123' }
    });
    assert.equal(prevRes.status, 200);
    assert.equal(prevRes.json.ok, true);
    assert.equal(prevRes.json.sectionsSummary.credentials.included, true);

    const impRes = await httpJsonRequest({
      port: livePort,
      method: 'POST',
      routePath: '/config-backup-import',
      headers: authHeaders,
      body: { bundle: expRes.json.bundle, passphrase: 'LiveHost#Pass123', includeCredentials: true }
    });
    assert.equal(impRes.status, 200);
    assert.equal(impRes.json.ok, true);
    assert.ok(impRes.json.snapshotId);

    const snapGet = await httpJsonRequest({
      port: livePort,
      method: 'GET',
      routePath: '/config-backup-snapshots',
      headers: authHeaders
    });
    assert.equal(snapGet.status, 200);
    assert.equal(snapGet.json.ok, true);
    assert.equal(snapGet.json.snapshots.length, 1);
    assert.equal(snapGet.json.snapshots[0].id, impRes.json.snapshotId);

    const snapPost = await httpJsonRequest({
      port: livePort,
      method: 'POST',
      routePath: '/config-backup-snapshots',
      headers: authHeaders,
      body: {}
    });
    assert.equal(snapPost.status, 200);
    assert.equal(snapPost.json.snapshots.length, 1);

    const restRes = await httpJsonRequest({
      port: livePort,
      method: 'POST',
      routePath: '/config-backup-restore-snapshot',
      headers: authHeaders,
      body: { snapshotId: impRes.json.snapshotId }
    });
    assert.equal(restRes.status, 200);
    assert.equal(restRes.json.ok, true);
    assert.equal(restRes.json.restoredId, impRes.json.snapshotId);

    const stGet = await httpJsonRequest({
      port: livePort,
      method: 'GET',
      routePath: '/config-sync-status',
      headers: authHeaders
    });
    assert.equal(stGet.status, 200);
    assert.equal(stGet.json.ok, true);
    assert.equal(stGet.json.config.provider, 'none');

    const saveSync = await httpJsonRequest({
      port: livePort,
      method: 'POST',
      routePath: '/config-sync-save',
      headers: authHeaders,
      body: {
        provider: 'folder',
        enabled: true,
        autoSync: false,
        includeCredentials: false,
        folderPath: syncFolder
      }
    });
    assert.equal(saveSync.status, 200);
    assert.equal(saveSync.json.ok, true);
    assert.equal(saveSync.json.config.provider, 'folder');

    const runPush = await httpJsonRequest({
      port: livePort,
      method: 'POST',
      routePath: '/config-sync-run',
      headers: authHeaders,
      body: { action: 'push' }
    });
    assert.equal(runPush.status, 200);
    assert.equal(runPush.json.ok, true);
    assert.equal(runPush.json.action, 'push');

    sidecarRt = await sidecarMod.bootNativeSidecarRuntime({
      forceStandalone: true,
      testMode: true,
      stateDir: sidecarStateDir,
      standalonePort: 0
    });
    const scHeaders = { 'x-sidecar-token': sidecarRt.standaloneToken };

    const unauth = await httpJsonRequest({
      port: sidecarRt.webPort,
      method: 'GET',
      routePath: '/api/config-sync-status'
    });
    assert.equal(unauth.status, 401);

    const invExport = await httpJsonRequest({
      port: sidecarRt.webPort,
      method: 'POST',
      routePath: '/api/invoke',
      headers: scHeaders,
      body: { route: '/config-backup-export', body: { includeCredentials: false } }
    });
    assert.equal(invExport.status, 200);
    assert.equal(invExport.json.ok, true);
    assert.equal(invExport.json.bundle.schema, 'ag-config-backup/v1');

    const invPreview = await httpJsonRequest({
      port: sidecarRt.webPort,
      method: 'POST',
      routePath: '/api/invoke',
      headers: scHeaders,
      body: { route: '/config-backup-preview', body: { bundle: invExport.json.bundle } }
    });
    assert.equal(invPreview.status, 200);
    assert.equal(invPreview.json.ok, true);

    const invImport = await httpJsonRequest({
      port: sidecarRt.webPort,
      method: 'POST',
      routePath: '/api/invoke',
      headers: scHeaders,
      body: { route: '/config-backup-import', body: { bundle: invExport.json.bundle } }
    });
    assert.equal(invImport.status, 200);
    assert.equal(invImport.json.ok, true);
    assert.ok(invImport.json.snapshotId);

    const invSnaps = await httpJsonRequest({
      port: sidecarRt.webPort,
      method: 'POST',
      routePath: '/api/invoke',
      headers: scHeaders,
      body: { route: '/config-backup-snapshots', body: {} }
    });
    assert.equal(invSnaps.status, 200);
    assert.equal(invSnaps.json.ok, true);
    assert.equal(invSnaps.json.snapshots.length, 1);

    const directSyncGet = await httpJsonRequest({
      port: sidecarRt.webPort,
      method: 'GET',
      routePath: '/api/config-sync-status',
      headers: scHeaders
    });
    assert.equal(directSyncGet.status, 200);
    assert.equal(directSyncGet.json.ok, true);
    assert.equal(directSyncGet.json.config.provider, 'none');

    const directSnapGet = await httpJsonRequest({
      port: sidecarRt.webPort,
      method: 'GET',
      routePath: '/config-backup-snapshots',
      headers: scHeaders
    });
    assert.equal(directSnapGet.status, 200);
    assert.equal(directSnapGet.json.ok, true);
    assert.equal(directSnapGet.json.snapshots.length, 1);

    const directRestore = await httpJsonRequest({
      port: sidecarRt.webPort,
      method: 'POST',
      routePath: '/api/config-backup-restore-snapshot',
      headers: scHeaders,
      body: { snapshotId: invImport.json.snapshotId }
    });
    assert.equal(directRestore.status, 200);
    assert.equal(directRestore.json.ok, true);
    assert.equal(directRestore.json.restoredId, invImport.json.snapshotId);
  } finally {
    if (sidecarRt) await sidecarRt.shutdown({ disposeWindows: false });
    try { handler.dispose?.(); } catch { }
    await new Promise((resolve) => liveServer.close(resolve));
    rmDirSafe(liveStateDir);
    rmDirSafe(syncFolder);
    rmDirSafe(sidecarStateDir);
  }
});

test('Issue #523: 异步非阻塞 PBKDF2 导出/解密/导入闭环与 768KB 包体上限护栏', async () => {
  const srcDir = makeTmpDir('ag-523-async-src-');
  const dstDir = makeTmpDir('ag-523-async-dst-');
  const passphrase = 'AsyncPbkdf2#StrongPass2026';
  try {
    seedFullStateDir(srcDir);
    assert.equal(configSync.MAX_BUNDLE_BYTES, 768 * 1024);

    const exported = await configSync.exportConfigBundleAsync({
      stateDir: srcDir,
      includeCredentials: true,
      passphrase
    });
    assert.equal(exported.ok, true);
    assert.equal(exported.bundle.encrypted, true);
    assert.equal(exported.bundle.iterations, 210000);

    const decOk = await configSync.decryptConfigBundleAsync(exported.bundle, passphrase);
    assert.equal(decOk.ok, true);
    assert.equal(decOk.bundle.data.credentials.accounts.accounts[0].refreshToken, '1//0g_oauth_refresh_secret_777777');

    const decBad = await configSync.decryptConfigBundleAsync(exported.bundle, 'wrong-async-pass');
    assert.equal(decBad.ok, false);
    assert.equal(decBad.code, 'ERR_BAD_PASSPHRASE');

    const syncDecFromAsync = configSync.decryptConfigBundle(exported.bundle, passphrase);
    assert.equal(syncDecFromAsync.ok, true);

    const imported = await configSync.importConfigBundleAsync(exported.bundle, {
      stateDir: dstDir,
      passphrase,
      includeCredentials: true
    });
    assert.equal(imported.ok, true);
    assert.ok(imported.snapshotId);
    assert.equal(readJson(path.join(dstDir, 'context-viewer-models.json')).providers[0].apiKey, 'sk-deepseek-prod-secret-xyz987654321');

    const oversizedPayload = {
      schema: 'ag-config-backup/v1',
      exportedAt: '2026-12-24T10:00:00.000Z',
      appVersion: '1.1.25',
      platform: process.platform,
      includesCredentials: false,
      encrypted: false,
      sections: ['settings'],
      data: {
        settings: {
          uiPreferences: {
            pad: 'A'.repeat(770 * 1024)
          }
        }
      }
    };
    const oversizedStrRes = await configSync.importConfigBundleAsync(JSON.stringify(oversizedPayload), { stateDir: dstDir });
    assert.equal(oversizedStrRes.ok, false);
    assert.equal(oversizedStrRes.code, 'ERR_INVALID_BUNDLE');

    const oversizedObjRes = configSync.importConfigBundle(oversizedPayload, { stateDir: dstDir });
    assert.equal(oversizedObjRes.ok, false);
    assert.equal(oversizedObjRes.code, 'ERR_INVALID_BUNDLE');
  } finally {
    rmDirSafe(srcDir);
    rmDirSafe(dstDir);
  }
});

test('Issue #523: Folder 与 Gist 远端较新版本防误覆盖保护 (ERR_REMOTE_NEWER 与 force: true 覆盖)', async () => {
  const devA = makeTmpDir('ag-523-conflict-a-');
  const devB = makeTmpDir('ag-523-conflict-b-');
  const cloudFolder = makeTmpDir('ag-523-conflict-cloud-');
  try {
    seedFullStateDir(devA);
    seedFullStateDir(devB);

    configSync.saveSyncSettings({
      provider: 'folder',
      enabled: true,
      includeCredentials: false,
      folderPath: cloudFolder
    }, { stateDir: devA });
    configSync.saveSyncSettings({
      provider: 'folder',
      enabled: true,
      includeCredentials: false,
      folderPath: cloudFolder
    }, { stateDir: devB });

    const t1 = Date.parse('2026-12-24T08:00:00.000Z');
    const t2 = Date.parse('2026-12-24T09:00:00.000Z');
    const t3 = Date.parse('2026-12-24T10:00:00.000Z');

    const pushA1 = await configSync.runConfigSync({ action: 'push' }, { stateDir: devA, nowMs: t1 });
    assert.equal(pushA1.ok, true);

    const bSettings = readJson(path.join(devB, 'custom_plan_v1.json'));
    bSettings.uiPreferences.themeMode = 'light';
    writeJson(path.join(devB, 'custom_plan_v1.json'), bSettings);

    const pushB = await configSync.runConfigSync({ action: 'push' }, { stateDir: devB, nowMs: t2 });
    assert.equal(pushB.ok, true);

    const blockedPushA = await configSync.runConfigSync({ action: 'push' }, { stateDir: devA, nowMs: t3 });
    assert.equal(blockedPushA.ok, false);
    assert.equal(blockedPushA.code, 'ERR_REMOTE_NEWER');
    assert.equal(blockedPushA.remoteExportedAt, new Date(t2).toISOString());

    const syncFile = path.join(cloudFolder, configSync.SYNC_BACKUP_FILENAME);
    assert.equal(readJson(syncFile).data.settings.uiPreferences.themeMode, 'light');

    const forcedPushA = await configSync.runConfigSync({ action: 'push', force: true }, { stateDir: devA, nowMs: t3 });
    assert.equal(forcedPushA.ok, true);
    assert.equal(readJson(syncFile).data.settings.uiPreferences.themeMode, 'dark');

    const gistStore = new Map();
    const gistId = 'f0e1d2c3b4a5f0e1d2c3';
    const mockTransport = async (req) => {
      if (req.method === 'POST' && req.url === 'https://api.github.com/gists') {
        const body = JSON.parse(req.body);
        gistStore.set(gistId, {
          id: gistId,
          public: false,
          updated_at: '2026-12-24T08:00:00.000Z',
          files: body.files
        });
        return { status: 201, headers: {}, body: JSON.stringify(gistStore.get(gistId)) };
      }
      if (req.method === 'GET' && req.url === `https://api.github.com/gists/${gistId}`) {
        return { status: 200, headers: {}, body: JSON.stringify(gistStore.get(gistId)) };
      }
      if (req.method === 'PATCH' && req.url === `https://api.github.com/gists/${gistId}`) {
        const body = JSON.parse(req.body);
        const cur = gistStore.get(gistId);
        cur.files = { ...cur.files, ...body.files };
        return { status: 200, headers: {}, body: JSON.stringify(cur) };
      }
      return { status: 404, headers: {}, body: '{}' };
    };

    configSync.saveSyncSettings({
      provider: 'gist',
      enabled: true,
      gistId: '',
      gistToken: 'ghp_conflictDeviceAToken123456'
    }, { stateDir: devA });
    const gistPushA1 = await configSync.runConfigSync({ action: 'push' }, { stateDir: devA, transport: mockTransport, nowMs: t1 });
    assert.equal(gistPushA1.ok, true);

    configSync.saveSyncSettings({
      provider: 'gist',
      enabled: true,
      gistId,
      gistToken: 'ghp_conflictDeviceBToken123456'
    }, { stateDir: devB });
    const gistPushB = await configSync.runConfigSync({ action: 'push' }, { stateDir: devB, transport: mockTransport, nowMs: t2 });
    assert.equal(gistPushB.ok, true);

    const gistConflictA = await configSync.runConfigSync({ action: 'push' }, { stateDir: devA, transport: mockTransport, nowMs: t3 });
    assert.equal(gistConflictA.ok, false);
    assert.equal(gistConflictA.code, 'ERR_REMOTE_NEWER');
    assert.equal(gistConflictA.remoteExportedAt, new Date(t2).toISOString());

    const gistForcedA = await configSync.runConfigSync({ action: 'push', force: true }, { stateDir: devA, transport: mockTransport, nowMs: t3 });
    assert.equal(gistForcedA.ok, true);
  } finally {
    rmDirSafe(devA);
    rmDirSafe(devB);
    rmDirSafe(cloudFolder);
  }
});

test('Issue #523: 损坏或空配置文件创建快照必须 fail-closed 返回 ERR_SNAPSHOT_SOURCE_UNREADABLE 且不落盘残缺快照', () => {
  const workDir = makeTmpDir('ag-523-corrupt-snap-');
  try {
    seedFullStateDir(workDir);
    const settingsPath = path.join(workDir, 'custom_plan_v1.json');

    fs.writeFileSync(settingsPath, '{"version": "1.0.0", "uiPreferences": {', 'utf8');
    const truncatedSnap = configSync.createRollingSnapshot({ stateDir: workDir, settingsPath });
    assert.equal(truncatedSnap.ok, false);
    assert.equal(truncatedSnap.code, 'ERR_SNAPSHOT_SOURCE_UNREADABLE');
    assert.ok(truncatedSnap.error.includes('custom_plan_v1.json'));
    assert.equal(configSync.listConfigSnapshots({ stateDir: workDir }).snapshots.length, 0);

    fs.writeFileSync(settingsPath, '   \n\t  ', 'utf8');
    const emptySnap = configSync.createRollingSnapshot({ stateDir: workDir, settingsPath });
    assert.equal(emptySnap.ok, false);
    assert.equal(emptySnap.code, 'ERR_SNAPSHOT_SOURCE_UNREADABLE');
    assert.ok(emptySnap.error.includes('custom_plan_v1.json'));
    assert.equal(configSync.listConfigSnapshots({ stateDir: workDir }).snapshots.length, 0);

    const customSettingsPath = path.join(workDir, 'settings.json');
    fs.writeFileSync(customSettingsPath, '{"truncated":', 'utf8');
    const customSnap = configSync.createRollingSnapshot({ stateDir: workDir, settingsPath: customSettingsPath });
    assert.equal(customSnap.ok, false);
    assert.equal(customSnap.code, 'ERR_SNAPSHOT_SOURCE_UNREADABLE');
    assert.ok(customSnap.error.includes('settings.json'));

    const importBlocked = configSync.importConfigBundle({
      schema: 'ag-config-backup/v1',
      exportedAt: new Date().toISOString(),
      includesCredentials: false,
      encrypted: false,
      sections: ['settings'],
      data: { settings: { version: '1.0.0', uiPreferences: { themeMode: 'light' } } }
    }, { stateDir: workDir, settingsPath: customSettingsPath });
    assert.equal(importBlocked.ok, false);
    assert.equal(importBlocked.code, 'ERR_SNAPSHOT_SOURCE_UNREADABLE');
    assert.equal(fs.readFileSync(customSettingsPath, 'utf8'), '{"truncated":');

    if (process.platform !== 'win32' && typeof process.getuid === 'function' && process.getuid() !== 0) {
      const lockedPath = path.join(workDir, 'locked_settings.json');
      writeJson(lockedPath, { version: '1.0.0' });
      fs.chmodSync(lockedPath, 0o000);
      try {
        const lockedSnap = configSync.createRollingSnapshot({ stateDir: workDir, settingsPath: lockedPath });
        assert.equal(lockedSnap.ok, false);
        assert.equal(lockedSnap.code, 'ERR_SNAPSHOT_SOURCE_UNREADABLE');
        assert.ok(lockedSnap.error.includes('locked_settings.json'));
      } finally {
        fs.chmodSync(lockedPath, 0o600);
      }
    }
  } finally {
    rmDirSafe(workDir);
  }
});

test('Issue #523: restoreConfigSnapshot 拒绝历史 { existed: true, data: null } 残缺快照条目而非静默成功', () => {
  const workDir = makeTmpDir('ag-523-legacy-null-snap-');
  try {
    seedFullStateDir(workDir);
    const snapId = 'snap-20261224-120000000-abc123';
    const snapshotsDir = path.join(workDir, configSync.SNAPSHOTS_DIRNAME);
    fs.mkdirSync(snapshotsDir, { recursive: true });
    writeJson(path.join(snapshotsDir, `${snapId}.json`), {
      schema: 'ag-config-snapshot/v1',
      id: snapId,
      createdAt: '2026-12-24T12:00:00.000Z',
      reason: 'pre-import',
      appVersion: '1.1.34',
      platform: process.platform,
      files: {
        settings: { existed: true, data: null },
        modulesConfig: { existed: true, data: { schemaVersion: 2, modules: { meter: { enabled: false } } } },
        customModels: { existed: false, data: null },
        accounts: { existed: false, data: null },
        userMetadata: {
          sessionTags: { existed: true, data: null }
        }
      }
    });

    const modulesBefore = readJson(path.join(workDir, 'modules.json'));
    const restoreRes = configSync.restoreConfigSnapshot(snapId, { stateDir: workDir });
    assert.equal(restoreRes.ok, false);
    assert.equal(restoreRes.code, 'ERR_SNAPSHOT_UNRESTORABLE_ENTRIES');
    assert.ok(Array.isArray(restoreRes.skippedUnrestorableFiles));
    assert.equal(restoreRes.skippedUnrestorableFiles.length, 2);
    assert.ok(restoreRes.skippedUnrestorableFiles.some((item) => item.section === 'settings' && item.file === 'custom_plan_v1.json'));
    assert.ok(restoreRes.skippedUnrestorableFiles.some((item) => item.section === 'userMetadata.sessionTags' && item.file === 'session_user_tags_v1.json'));
    assert.deepEqual(readJson(path.join(workDir, 'modules.json')), modulesBefore, 'fail-closed 不应半途覆盖其他配置文件');
  } finally {
    rmDirSafe(workDir);
  }
});

test('Issue #523: JSON 字面量 null 与非普通文件配置路径在快照创建与导入前均 fail-closed 中止，且健康快照往返可恢复', async () => {
  const workDir = makeTmpDir('ag-523-null-roundtrip-');
  try {
    seedFullStateDir(workDir);
    const settingsPath = path.join(workDir, 'custom_plan_v1.json');
    const modulesPath = path.join(workDir, 'modules.json');
    const tagsPath = path.join(workDir, 'session_user_tags_v1.json');
    const modulesBefore = fs.readFileSync(modulesPath, 'utf8');
    const tagsBefore = fs.readFileSync(tagsPath, 'utf8');

    const incomingBundle = {
      schema: 'ag-config-backup/v1',
      exportedAt: new Date().toISOString(),
      includesCredentials: false,
      encrypted: false,
      sections: ['settings', 'modulesConfig', 'userMetadata'],
      data: {
        settings: { version: '1.0.0', uiPreferences: { themeMode: 'light' } },
        modulesConfig: { schemaVersion: 2, modules: { meter: { enabled: false } } },
        userMetadata: {
          sessionTags: { version: 1, updatedAt: 1735000009999, tagsBySession: { 'conv-999': ['imported'] } }
        }
      }
    };

    // 1. custom_plan_v1.json 为 JSON 字面量 null：创建快照必须拒绝，导入（同步与异步）必须在任何写入前中止
    fs.writeFileSync(settingsPath, 'null', 'utf8');
    const nullSnap = configSync.createRollingSnapshot({ stateDir: workDir });
    assert.equal(nullSnap.ok, false);
    assert.equal(nullSnap.code, 'ERR_SNAPSHOT_SOURCE_UNREADABLE');
    assert.ok(nullSnap.error.includes('custom_plan_v1.json'));
    assert.equal(configSync.listConfigSnapshots({ stateDir: workDir }).snapshots.length, 0);

    const nullImportSync = configSync.importConfigBundle(incomingBundle, { stateDir: workDir });
    assert.equal(nullImportSync.ok, false);
    assert.equal(nullImportSync.code, 'ERR_SNAPSHOT_SOURCE_UNREADABLE');
    assert.equal(fs.readFileSync(settingsPath, 'utf8'), 'null');
    assert.equal(fs.readFileSync(modulesPath, 'utf8'), modulesBefore);
    assert.equal(fs.readFileSync(tagsPath, 'utf8'), tagsBefore);
    assert.equal(configSync.listConfigSnapshots({ stateDir: workDir }).snapshots.length, 0);

    const nullImportAsync = await configSync.importConfigBundleAsync(incomingBundle, { stateDir: workDir });
    assert.equal(nullImportAsync.ok, false);
    assert.equal(nullImportAsync.code, 'ERR_SNAPSHOT_SOURCE_UNREADABLE');
    assert.equal(fs.readFileSync(settingsPath, 'utf8'), 'null');
    assert.equal(fs.readFileSync(modulesPath, 'utf8'), modulesBefore);
    assert.equal(fs.readFileSync(tagsPath, 'utf8'), tagsBefore);
    assert.equal(configSync.listConfigSnapshots({ stateDir: workDir }).snapshots.length, 0);

    // 2. 配置路径为目录（readJsonFileSafe 返回 exists: false, ok: false, readError: ERR_NOT_A_FILE）：同样必须 fail-closed 中止
    fs.unlinkSync(settingsPath);
    fs.mkdirSync(settingsPath);
    const dirSnap = configSync.createRollingSnapshot({ stateDir: workDir });
    assert.equal(dirSnap.ok, false);
    assert.equal(dirSnap.code, 'ERR_SNAPSHOT_SOURCE_UNREADABLE');
    assert.ok(dirSnap.error.includes('custom_plan_v1.json'));
    assert.equal(configSync.listConfigSnapshots({ stateDir: workDir }).snapshots.length, 0);

    const dirImport = configSync.importConfigBundle(incomingBundle, { stateDir: workDir });
    assert.equal(dirImport.ok, false);
    assert.equal(dirImport.code, 'ERR_SNAPSHOT_SOURCE_UNREADABLE');
    assert.equal(fs.statSync(settingsPath).isDirectory(), true);
    assert.equal(fs.readFileSync(modulesPath, 'utf8'), modulesBefore);
    assert.equal(fs.readFileSync(tagsPath, 'utf8'), tagsBefore);
    assert.equal(configSync.listConfigSnapshots({ stateDir: workDir }).snapshots.length, 0);

    // 3. 恢复为有效配置文件后，createRollingSnapshot -> restoreConfigSnapshot 往返应成功无损还原
    fs.rmdirSync(settingsPath);
    writeJson(settingsPath, { version: '1.0.0', uiPreferences: { themeMode: 'dark' } });
    const okSnap = configSync.createRollingSnapshot({ stateDir: workDir });
    assert.equal(okSnap.ok, true);
    assert.ok(okSnap.id);

    writeJson(settingsPath, { version: '1.0.0', uiPreferences: { themeMode: 'light' } });
    const roundTripRestore = configSync.restoreConfigSnapshot(okSnap.id, { stateDir: workDir });
    assert.equal(roundTripRestore.ok, true);
    assert.equal(roundTripRestore.restoredId, okSnap.id);
    assert.equal(readJson(settingsPath).uiPreferences.themeMode, 'dark');
  } finally {
    rmDirSafe(workDir);
  }
});
