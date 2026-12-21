'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const accountsMod = require('../lib/meter-accounts');
const collectorMod = require('../lib/meter-collector');

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function createMockStateDb(dbPath, entries = {}) {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  try {
    db.exec('CREATE TABLE IF NOT EXISTS ItemTable (key TEXT UNIQUE ON CONFLICT REPLACE, value BLOB);');
    const stmt = db.prepare('INSERT OR REPLACE INTO ItemTable (key, value) VALUES (?, ?)');
    for (const [k, v] of Object.entries(entries)) {
      stmt.run(k, String(v));
    }
  } finally {
    db.close();
  }
}

function buildSampleQuotaSnapshot(email, frac = 0.8, nowMs = Date.now(), resetOffsetMs = 3 * 3600 * 1000) {
  const resetIso = new Date(nowMs + resetOffsetMs).toISOString();
  return {
    syncState: 'fresh',
    email,
    fetchedAtMs: nowMs,
    updatedAtMs: nowMs,
    subscription_tier: 'g1-pro-tier',
    planStatus: { tierName: 'Google AI Pro' },
    pools: [
      {
        poolKey: 'shared_gemini_main',
        title: 'Gemini',
        remainingFraction: frac,
        resetTimeIso: resetIso,
        buckets: [
          {
            windowKey: '5h',
            remainingFraction: frac,
            resetTimeIso: resetIso
          },
          {
            windowKey: '7d',
            remainingFraction: Math.min(1, frac + 0.1),
            resetTimeIso: new Date(nowMs + 5 * 86400 * 1000).toISOString()
          }
        ],
        models: [
          {
            productKey: 'gemini-4-neon',
            productLabel: 'Gemini 4 Neon',
            modelIds: ['gemini-4-neon-high']
          },
          {
            productKey: 'gemini-4-helium',
            productLabel: 'Gemini 4 Helium',
            modelIds: ['gemini-4-helium-high']
          }
        ]
      },
      {
        poolKey: 'shared_3p_pool',
        title: 'Claude / GPT',
        remainingFraction: Math.max(0.1, frac - 0.1),
        resetTimeIso: resetIso,
        buckets: [
          {
            windowKey: '5h',
            remainingFraction: Math.max(0.1, frac - 0.1),
            resetTimeIso: resetIso
          }
        ],
        models: [
          {
            productKey: 'claude-4.6',
            productLabel: 'Claude 4.6',
            modelIds: ['claude-sonnet-4-6']
          }
        ]
      }
    ],
    availableModels: ['Gemini 4 Neon', 'Gemini 4 Helium', 'Orchestrator (Neon)', 'Claude 4.6']
  };
}

test('W7-B: getOverviewState 短窗连续 100 次调用缓存加速与返回对象深拷贝防污染', (t) => {
  const tmpRoot = makeTempDir('acm-w7b-overview-cache-');
  t.after(() => fs.rmSync(tmpRoot, { recursive: true, force: true }));

  let mockNow = Date.now();
  const mgr = accountsMod.createAccountsManager({
    stateDir: tmpRoot,
    disableOsKeyring: true,
    now: () => mockNow
  });

  // 预置 12 个带完整配额快照与多池多桶信息的账号
  for (let i = 1; i <= 12; i += 1) {
    const email = `member${String(i).padStart(2, '0')}@example.com`;
    mgr.addAccountWithCredential({
      email,
      name: `Member ${i}`,
      source: 'oauth',
      accessToken: `at-${i}`,
      refreshToken: `rt-${i}`,
      expiresAt: new Date(mockNow + 3600 * 1000).toISOString()
    });
  }
  const seededStore = mgr.loadStore();
  seededStore.activeAccountEmail = 'member01@example.com';
  for (let i = 1; i <= 12; i += 1) {
    const email = `member${String(i).padStart(2, '0')}@example.com`;
    seededStore.accounts[email].tierName = i % 2 === 0 ? 'Google AI Ultra 5x' : 'Google AI Pro';
    seededStore.accounts[email].quotaSnapshot = buildSampleQuotaSnapshot(email, 0.25 + (i % 7) * 0.1, mockNow);
    seededStore.accounts[email].lastQuotaUpdatedAtMs = mockNow;
  }
  mgr.saveStore(seededStore);

  // 第 1 次为冷启动 miss
  const first = mgr.getOverviewState();
  assert.equal(first.ok, true);
  assert.equal(first.accounts.length, 12);
  assert.equal(first.activeAccountEmail, 'member01@example.com');
  const statsAfterFirst = mgr.getOverviewCacheStats();
  assert.equal(statsAfterFirst.misses, 1);
  assert.equal(statsAfterFirst.hits, 0);

  // 原地篡改第 1 次（miss）返回对象的深层字段，不得污染内部缓存
  first.accounts[0].tierName = 'MUTATED_ON_MISS';
  first.accounts[0].capabilities.push('InjectedModel');
  first.accounts[0].quotaSnapshot.pools[0].remainingFraction = 0.001;
  first.autoSwitch.thresholdPct = 99;

  // 短窗内连续调用 99 次（合计 100 次），全部命中缓存
  const cachedStart = performance.now();
  let lastCached = null;
  for (let i = 0; i < 99; i += 1) {
    mockNow += 5; // 总前进 495ms < 1000ms
    const snap = mgr.getOverviewState();
    if (i === 0) {
      assert.notEqual(snap.accounts[0].tierName, 'MUTATED_ON_MISS', '首次 miss 返回对象原地修改不得污染内部缓存');
      assert.equal(snap.accounts[0].capabilities.includes('InjectedModel'), false);
      assert.notEqual(snap.accounts[0].quotaSnapshot.pools[0].remainingFraction, 0.001);
      assert.notEqual(snap.autoSwitch.thresholdPct, 99);
      // 再篡改 hit 返回的对象，验证深拷贝隔离
      snap.accounts[0].tierName = 'MUTATED_ON_HIT';
      snap.accounts[0].verifiedModels.families.push('TamperedFamily');
      snap.webhookNotification.provider = 'tampered';
    }
    lastCached = snap;
  }
  const cachedDurationMs = performance.now() - cachedStart;

  assert.notEqual(lastCached.accounts[0].tierName, 'MUTATED_ON_HIT', 'hit 返回对象原地修改不得污染内部缓存');
  assert.equal(lastCached.accounts[0].verifiedModels.families.includes('TamperedFamily'), false);
  assert.notEqual(lastCached.webhookNotification.provider, 'tampered');

  const statsAfter100 = mgr.getOverviewCacheStats();
  assert.equal(statsAfter100.misses, 1, '短窗 100 次调用仅应构建 1 次');
  assert.equal(statsAfter100.hits, 99, '后 99 次应全部命中缓存');

  // 对照 100 次 bypassCache 完整重算耗时，验证记忆化加速显著
  const uncachedStart = performance.now();
  for (let i = 0; i < 100; i += 1) {
    mgr.getOverviewState({ bypassCache: true });
  }
  const uncachedDurationMs = performance.now() - uncachedStart;
  assert.ok(
    cachedDurationMs < uncachedDurationMs,
    `100 次缓存路径 (${cachedDurationMs.toFixed(2)}ms) 应明显快于 100 次无缓存重算 (${uncachedDurationMs.toFixed(2)}ms)`
  );

  // 时间前进超过 1000ms TTL 后自动过期重算
  const missesBeforeExpire = mgr.getOverviewCacheStats().misses;
  mockNow += 1200;
  mgr.getOverviewState();
  assert.equal(mgr.getOverviewCacheStats().misses, missesBeforeExpire + 1, '超过 1000ms 短窗后应重新计算');

  // 跨过配额 resetTime 边界时即使仍在 1000ms 内也会自动穿透重算
  mgr.addAccountWithCredential({
    email: 'reset-edge@example.com',
    name: 'Reset Edge',
    accessToken: 'at-r',
    refreshToken: 'rt-r'
  });
  const resetStore = mgr.loadStore();
  resetStore.accounts['reset-edge@example.com'].quotaSnapshot = buildSampleQuotaSnapshot('reset-edge@example.com', 0.4, mockNow, 400);
  resetStore.accounts['reset-edge@example.com'].lastQuotaUpdatedAtMs = mockNow;
  mgr.saveStore(resetStore);
  mgr.getOverviewState();
  const missesBeforeReset = mgr.getOverviewCacheStats().misses;
  mockNow += 200; // 尚未跨过 400ms resetTime，命中缓存
  mgr.getOverviewState();
  assert.equal(mgr.getOverviewCacheStats().misses, missesBeforeReset);
  mockNow += 250; // 总推进 450ms < 1000ms，但跨过 400ms resetTime 边界
  mgr.getOverviewState();
  assert.equal(mgr.getOverviewCacheStats().misses, missesBeforeReset + 1, '跨过账号配额重置点应立即穿透缓存重算');
});

test('W7-B: 任意账号状态变更（导入/刷新/切号/封禁/删除/配置与外部改盘）0ms 即时失效返回新状态', async (t) => {
  const tmpRoot = makeTempDir('acm-w7b-invalidation-');
  t.after(() => fs.rmSync(tmpRoot, { recursive: true, force: true }));

  // 固定同一毫秒时间戳，验证全部变更在 0ms 间隔下即时生效
  const fixedNow = Date.now();
  let hostEmail = 'alpha@example.com';
  let activeOsCred = {
    token: { access_token: 'os-at-alpha', refresh_token: 'os-rt-alpha', expiry: new Date(fixedNow + 3600000).toISOString() },
    id_token_email: 'alpha@example.com'
  };

  const mockCredStore = {
    getPaths: () => ({ desktopDbPath: '', ideDbPath: '', googleAccountsPath: '', oauthCredsPath: '', cliTokenPath: '' }),
    readActiveCredential: () => activeOsCred,
    captureSnapshot: () => ({ osCred: activeOsCred }),
    restoreSnapshot: (snap) => { activeOsCred = snap.osCred; return { ok: true }; },
    applyCredential: ({ email, accessToken, refreshToken }) => {
      hostEmail = email;
      activeOsCred = {
        token: { access_token: accessToken, refresh_token: refreshToken, expiry: new Date(fixedNow + 3600000).toISOString() },
        id_token_email: email
      };
      return { ok: true, appliedTargets: ['mock'] };
    }
  };

  const mgr = accountsMod.createAccountsManager({
    stateDir: tmpRoot,
    disableOsKeyring: true,
    credentialStore: mockCredStore,
    now: () => fixedNow,
    restartLanguageServers: async () => ({ ok: true }),
    getHostUserStatus: async () => ({ email: hostEmail, userStatus: { email: hostEmail } })
  });

  // 初始预热缓存
  const ov0 = mgr.getOverviewState();
  assert.equal(ov0.accounts.length, 0);
  const epoch0 = mgr.getOverviewCacheStats().mutationEpoch;

  // 1. 导入当前客户端账号 -> 0ms 即时看到新账号
  const impRes = await mgr.importFromCurrentClient();
  assert.equal(impRes.ok, true);
  const ov1 = mgr.getOverviewState();
  assert.equal(ov1.accounts.length, 1);
  assert.equal(ov1.activeAccountEmail, 'alpha@example.com');
  assert.ok(mgr.getOverviewCacheStats().mutationEpoch > epoch0);

  // 2. 新增第二个账号 -> 0ms 即时可见
  mgr.addAccountWithCredential({
    email: 'beta@example.com',
    name: 'Beta User',
    accessToken: 'at-beta',
    refreshToken: 'rt-beta',
    expiresAt: new Date(fixedNow + 3600000).toISOString()
  });
  const ov2 = mgr.getOverviewState();
  assert.equal(ov2.accounts.length, 2);

  // 3. 同步配额刷新 -> 0ms 即时看到新剩余额度
  mgr.syncActiveHostQuotaSnapshot(
    {
      ok: true,
      fetchedAtMs: fixedNow,
      snapshot: buildSampleQuotaSnapshot('alpha@example.com', 0.35, fixedNow)
    },
    'alpha@example.com',
    { nowMs: fixedNow }
  );
  const ov3 = mgr.getOverviewState();
  const alphaView = ov3.accounts.find((a) => a.email === 'alpha@example.com');
  assert.equal(alphaView.quotaSnapshot.pools[0].remainingFraction, 0.35);

  // 4. 自动切号配置更新 -> 0ms 即时可见
  const asRes = mgr.updateAutoSwitchConfig({
    enabled: true,
    thresholdPct: 18,
    targets: ['shared_gemini_main:5h'],
    candidates: ['beta@example.com']
  });
  assert.equal(asRes.ok, true);
  const ov4 = mgr.getOverviewState();
  assert.equal(ov4.autoSwitch.enabled, true);
  assert.equal(ov4.autoSwitch.thresholdPct, 18);

  // 5. Webhook 配置更新 -> 0ms 即时可见
  const whRes = mgr.updateWebhookConfig({
    enabled: true,
    provider: 'generic',
    url: 'https://hooks.example.com/notify-test'
  });
  assert.equal(whRes.ok, true);
  const ov5 = mgr.getOverviewState();
  assert.equal(ov5.webhookNotification.enabled, true);
  assert.equal(ov5.webhookNotification.hasUrl, true);

  // 6. 保活配置更新 -> 0ms 即时可见
  const kaRes = mgr.updateKeepaliveConfig({ intervalSec: 300 });
  assert.equal(kaRes.ok, true);
  const ov6 = mgr.getOverviewState();
  assert.equal(ov6.keepalive.intervalSec, 300);

  // 7. 真实切号 alpha -> beta -> 0ms 即时切换活跃账号
  const swRes = await mgr.switchActiveAccount('beta@example.com', { verifyTimeoutMs: 1000 });
  assert.equal(swRes.ok, true);
  const ov7 = mgr.getOverviewState();
  assert.equal(ov7.activeAccountEmail, 'beta@example.com');

  // 8. 标记封禁 -> 0ms 即时可见
  const susRes = mgr.markAccountSuspended('alpha@example.com', 'ACCOUNT_SUSPENDED');
  assert.equal(susRes.ok, true);
  const ov8 = mgr.getOverviewState();
  assert.equal(ov8.accounts.find((a) => a.email === 'alpha@example.com').suspended, true);

  // 9. 删除账号 -> 0ms 即时移除
  const rmRes = mgr.removeAccount('alpha@example.com');
  assert.equal(rmRes.ok, true);
  const ov9 = mgr.getOverviewState();
  assert.equal(ov9.accounts.length, 1);
  assert.equal(ov9.accounts[0].email, 'beta@example.com');

  // 10. 底层 accounts_v1.json 文件被外部修改（mtimeMs/size 变动）-> 立即递增 mutationEpoch 并返回新状态
  const storePath = mgr.getPaths().storePath;
  const epochBeforeDiskEdit = mgr.getOverviewCacheStats().mutationEpoch;
  const rawStore = JSON.parse(fs.readFileSync(storePath, 'utf8'));
  rawStore.accounts['beta@example.com'].name = 'Beta Externally Updated Name';
  fs.writeFileSync(storePath, JSON.stringify(rawStore, null, 2), 'utf8');
  const bumpedMtime = new Date(Date.now() + 5000);
  fs.utimesSync(storePath, bumpedMtime, bumpedMtime);

  const ov10 = mgr.getOverviewState();
  assert.equal(ov10.accounts[0].name, 'Beta Externally Updated Name', '外部修改 accounts_v1.json 后应立即失效缓存并读取新值');
  assert.ok(mgr.getOverviewCacheStats().mutationEpoch > epochBeforeDiskEdit, '底层文件变动应立即递增 mutationEpoch');

  // 11. 外部修改 custom_plan_v1.json（套餐覆盖 / webhook）-> 立即失效缓存
  const epochBeforePlanEdit = mgr.getOverviewCacheStats().mutationEpoch;
  collectorMod.savePluginSettings({
    webhookNotification: {
      enabled: false,
      provider: 'discord',
      url: 'https://hooks.example.com/discord-updated'
    }
  }, tmpRoot);
  const customPlanPath = path.join(tmpRoot, 'custom_plan_v1.json');
  const bumpedPlanMtime = new Date(Date.now() + 10000);
  fs.utimesSync(customPlanPath, bumpedPlanMtime, bumpedPlanMtime);

  const ov11 = mgr.getOverviewState();
  assert.equal(ov11.webhookNotification.provider, 'discord');
  assert.equal(ov11.webhookNotification.enabled, false);
  assert.ok(mgr.getOverviewCacheStats().mutationEpoch > epochBeforePlanEdit);
});

test('W7-B: agentModelSorts 原生模型白名单过滤保留 Helium 与 Orchestrator，并剔除 3.8 Flash / Argon 与外接 cv-* 模型', async () => {
  const mockFetch = async (url) => {
    const u = String(url);
    if (u.includes('loadCodeAssist')) {
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          cloudaicompanionProject: 'proj-w7b-test',
          currentTier: { id: 'g1-ultra-tier', name: 'Google AI Ultra 5x' }
        })
      };
    }
    if (u.includes('fetchAvailableModels')) {
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          agentModelSorts: [
            {
              displayName: 'Recommended',
              groups: [
                {
                  modelIds: [
                    'gemini-4-neon-high',
                    'gemini-4-helium-high',
                    'gemini-4-carbon-high'
                  ]
                }
              ]
            }
          ],
          models: {
            'gemini-4-neon-high': {
              displayName: 'Gemini 4 Neon (High)',
              model: 'gemini-4-neon-high',
              quotaInfo: { remainingFraction: 0.85, resetTime: '2026-12-22T00:00:00Z' }
            },
            'gemini-4-helium-high': {
              displayName: 'Gemini 4 Helium (High)',
              model: 'gemini-4-helium-high',
              quotaInfo: { remainingFraction: 0.85, resetTime: '2026-12-22T00:00:00Z' }
            },
            'gemini-4-carbon-high': {
              displayName: 'Gemini 4 Carbon (High)',
              model: 'gemini-4-carbon-high',
              quotaInfo: { remainingFraction: 0.72, resetTime: '2026-12-22T00:00:00Z' }
            },
            'gemini-3.8-flash': {
              displayName: 'Gemini 3.8 Flash',
              model: 'gemini-3.8-flash',
              quotaInfo: { remainingFraction: 0.9, resetTime: '2026-12-22T00:00:00Z' }
            },
            'gemini-argon-preview': {
              displayName: 'Gemini Argon',
              model: 'gemini-argon-preview',
              quotaInfo: { remainingFraction: 0.5, resetTime: '2026-12-22T00:00:00Z' }
            },
            'cv-deepseek-v4-custom': {
              displayName: 'DeepSeek V4 Custom',
              model: 'MODEL_PLACEHOLDER_M1501',
              quotaInfo: { remainingFraction: 1, resetTime: '2026-12-22T00:00:00Z' }
            }
          }
        })
      };
    }
    if (u.includes('retrieveUserQuotaSummary')) {
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          groups: [
            {
              displayName: 'Gemini',
              buckets: [
                {
                  bucketId: 'five_hour',
                  remainingFraction: 0.85,
                  resetTime: '2026-12-22T00:00:00Z'
                }
              ]
            }
          ]
        })
      };
    }
    return { ok: false, status: 404, text: async () => '{}' };
  };

  const res = await accountsMod.fetchAccountQuotaViaCloudCode('test-access-token', {
    email: 'whitelist-check@example.com',
    fetch: mockFetch,
    nowMs: 1765200000000
  });

  const families = res.verifiedModels?.families || [];
  const models = res.verifiedModels?.models || [];
  const avail = res.snapshot?.availableModels || [];
  const allTexts = [...families, ...models, ...avail].join(' | ').toLowerCase();

  assert.ok(families.includes('Helium'), `verifiedModels.families 应保留 Helium，实际: ${JSON.stringify(families)}`);
  assert.ok(families.includes('Orchestrator'), `verifiedModels.families 应保留 Orchestrator，实际: ${JSON.stringify(families)}`);
  assert.ok(families.includes('Neon'), `verifiedModels.families 应保留 Neon，实际: ${JSON.stringify(families)}`);
  assert.ok(families.includes('Carbon'), `verifiedModels.families 应保留 Carbon，实际: ${JSON.stringify(families)}`);
  assert.ok(avail.some((m) => /orchestrator/i.test(m)), 'availableModels 应包含自动合成的 Orchestrator 入口');
  assert.ok(avail.some((m) => /helium/i.test(m)), 'availableModels 应包含 Gemini 4 Helium');

  assert.equal(allTexts.includes('3.8 flash'), false, `已下架 3.8 Flash 必须被剥离，实际: ${allTexts}`);
  assert.equal(allTexts.includes('argon'), false, `已下架 Argon 必须被剥离，实际: ${allTexts}`);
  assert.equal(allTexts.includes('cv-deepseek'), false, `外接 cv-* 模型必须被剥离，实际: ${allTexts}`);
  assert.equal(allTexts.includes('deepseek'), false, `外接第三方自定义模型必须被剥离，实际: ${allTexts}`);
});

test('W7-B: readStateDbItems 键序复用、writeStateDbItems 写后即时失效与有界单条 LRU 淘汰', (t) => {
  const tmpRoot = makeTempDir('acm-w7b-statedb-cache-');
  t.after(() => {
    accountsMod.resetStateDbItemsCacheForTest();
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  accountsMod.resetStateDbItemsCacheForTest();
  const mainDb = path.join(tmpRoot, 'main', 'state.vscdb');
  createMockStateDb(mainDb, {
    keyAlpha: 'VAL_0001',
    keyBeta: 'VAL_0002'
  });

  // 1. 首次读取 miss，随后不同键顺序与等价路径表示均命中同一缓存条目
  const r1 = accountsMod.readStateDbItems(mainDb, ['keyAlpha', 'keyBeta']);
  assert.equal(r1.keyAlpha, 'VAL_0001');
  assert.equal(r1.keyBeta, 'VAL_0002');
  assert.equal(accountsMod.getStateDbItemsCacheStatsForTest().misses, 1);
  assert.equal(accountsMod.getStateDbItemsCacheStatsForTest().hits, 0);

  const altPath = path.join(tmpRoot, 'main', '.', 'state.vscdb');
  const r2 = accountsMod.readStateDbItems(altPath, ['keyBeta', 'keyAlpha', 'keyBeta']);
  assert.equal(r2.keyAlpha, 'VAL_0001');
  assert.equal(r2.keyBeta, 'VAL_0002');
  assert.equal(accountsMod.getStateDbItemsCacheStatsForTest().hits, 1, '键序不同与等价路径应命中同一缓存');
  assert.equal(accountsMod.getStateDbItemsCacheSizeForTest(), 1);

  // 2. writeStateDbItems 覆写同长度值后立即精准失效（即便是同毫秒、同字节长度覆写）
  const wr = accountsMod.writeStateDbItems(altPath, { keyAlpha: 'VAL_9999' });
  assert.equal(wr.ok, true);
  assert.ok(accountsMod.getStateDbItemsCacheStatsForTest().invalidations >= 1, '写盘后应立即失效该库缓存');

  const r3 = accountsMod.readStateDbItems(mainDb, ['keyAlpha', 'keyBeta']);
  assert.equal(r3.keyAlpha, 'VAL_9999', '写盘后立刻读取必须返回最新值');
  assert.equal(accountsMod.getStateDbItemsCacheStatsForTest().misses, 2);

  // 3. 超过 MAX_STATE_DB_ITEMS_CACHE (32) 时按标准 LRU 单条淘汰，不发生整表清空抖动
  accountsMod.resetStateDbItemsCacheForTest();
  const dbPaths = [];
  for (let i = 0; i < 40; i += 1) {
    const p = path.join(tmpRoot, `pool-${i}`, 'state.vscdb');
    createMockStateDb(p, { slot: `db-${i}` });
    dbPaths.push(p);
  }

  // 先填满 32 条 [0..31]
  for (let i = 0; i < 32; i += 1) {
    const out = accountsMod.readStateDbItems(dbPaths[i], ['slot']);
    assert.equal(out.slot, `db-${i}`);
  }
  assert.equal(accountsMod.getStateDbItemsCacheSizeForTest(), 32);
  assert.equal(accountsMod.getStateDbItemsCacheStatsForTest().evictions, 0);

  // 再次访问 dbPaths[0] 使其晋升为最近使用（LRU 尾部），避免被接下来 8 条挤出
  const hotRead = accountsMod.readStateDbItems(dbPaths[0], ['slot']);
  assert.equal(hotRead.slot, 'db-0');
  const hitsAfterHot = accountsMod.getStateDbItemsCacheStatsForTest().hits;
  assert.equal(hitsAfterHot, 1);

  // 再读取 8 个新库 [32..39]，应触发精确 8 次单条淘汰，缓存大小稳定为 32
  for (let i = 32; i < 40; i += 1) {
    const out = accountsMod.readStateDbItems(dbPaths[i], ['slot']);
    assert.equal(out.slot, `db-${i}`);
    assert.equal(accountsMod.getStateDbItemsCacheSizeForTest(), 32, '超限时应单条淘汰维持上限 32，不应整表清空');
  }

  const afterOverflow = accountsMod.getStateDbItemsCacheStatsForTest();
  assert.equal(afterOverflow.evictions, 8, '超出 8 条应触发精确 8 次单条淘汰');

  // 热点 dbPaths[0] 仍在缓存中（再次读取命中 hit），而冷门 dbPaths[1] 已被淘汰（再次读取触发 miss）
  accountsMod.readStateDbItems(dbPaths[0], ['slot']);
  assert.equal(accountsMod.getStateDbItemsCacheStatsForTest().hits, afterOverflow.hits + 1, 'LRU 晋升的热点 db0 应保留在缓存中');

  const missesBeforeCold = accountsMod.getStateDbItemsCacheStatsForTest().misses;
  accountsMod.readStateDbItems(dbPaths[1], ['slot']);
  assert.equal(accountsMod.getStateDbItemsCacheStatsForTest().misses, missesBeforeCold + 1, '最旧未访问的冷门 db1 应已被单条淘汰');
});

test('W7-B: cleanupStaleAccountTempFiles 与 atomicWriteJson 临时凭据防残留加固', (t) => {
  const tmpRoot = makeTempDir('acm-w7b-tmp-hardening-');
  t.after(() => fs.rmSync(tmpRoot, { recursive: true, force: true }));

  const stateDir = path.join(tmpRoot, 'state');
  const homeDir = path.join(tmpRoot, 'home');
  const appDataDir = path.join(tmpRoot, 'appdata');
  const geminiDir = path.join(homeDir, '.gemini');
  const agAppDir = path.join(appDataDir, 'Antigravity');
  fs.mkdirSync(stateDir, { recursive: true });
  fs.mkdirSync(geminiDir, { recursive: true });
  fs.mkdirSync(agAppDir, { recursive: true });

  const nowMs = Date.now();
  const oldTime = new Date(nowMs - 20 * 60 * 1000);
  const freshTime = new Date(nowMs - 2 * 60 * 1000);
  const touch = (fp, content, mtime) => {
    fs.writeFileSync(fp, content, 'utf8');
    fs.utimesSync(fp, mtime, mtime);
  };

  const staleBakTmp = path.join(stateDir, 'accounts_v1.bak.json.999901.1700000000001.abcd1234.tmp');
  const staleOauthTmp = path.join(geminiDir, 'oauth_creds.json.999902.1700000000002.1234abcd.tmp');
  const staleGoogleAccTmp = path.join(geminiDir, 'google_accounts.json.999903.1700000000003.feedbeef.tmp');
  const staleAppStorageTmp = path.join(agAppDir, 'app_storage.json.999904.1700000000004.cafe0001.tmp');
  const freshOauthTmp = path.join(geminiDir, 'oauth_creds.json.999905.1700000000005.cafe0002.tmp');
  const aliveBakTmp = path.join(stateDir, `accounts_v1.bak.json.${process.pid}.1700000000006.cafe0003.tmp`);
  const realOauthFile = path.join(geminiDir, 'oauth_creds.json');

  touch(staleBakTmp, '{"refresh_token":"stale-bak-secret"}', oldTime);
  touch(staleOauthTmp, '{"refresh_token":"stale-oauth-secret"}', oldTime);
  touch(staleGoogleAccTmp, '{"active":"member@example.com"}', oldTime);
  touch(staleAppStorageTmp, '{"agy.onboarding.lastLoginUsername":"member@example.com"}', oldTime);
  touch(freshOauthTmp, '{"refresh_token":"fresh-oauth-secret"}', freshTime);
  touch(aliveBakTmp, '{"refresh_token":"alive-bak-secret"}', oldTime);
  touch(realOauthFile, '{"refresh_token":"active-secret"}', oldTime);

  const sweep = accountsMod.cleanupStaleAccountTempFiles(stateDir, {
    homeDir,
    appDataDir,
    nowMs,
    isPidAlive: (pid) => pid === process.pid
  });

  assert.equal(sweep.removed.length, 4, '应清理过期的 bak / oauth_creds / google_accounts / app_storage 临时文件');
  assert.equal(fs.existsSync(staleBakTmp), false);
  assert.equal(fs.existsSync(staleOauthTmp), false);
  assert.equal(fs.existsSync(staleGoogleAccTmp), false);
  assert.equal(fs.existsSync(staleAppStorageTmp), false);
  assert.equal(fs.existsSync(freshOauthTmp), true, '不足 10 分钟的凭据临时文件不得误删');
  assert.equal(fs.existsSync(aliveBakTmp), true, '存活进程对应的备份临时文件不得误删');
  assert.equal(fs.existsSync(realOauthFile), true, '正式凭据文件不得误删');

  // 故障注入：当敏感模式 atomicWriteJson 重命名失败且 unlink 也失败时，临时文件内容应已被清零截断
  let leakedTmpPath = '';
  assert.throws(() => {
    accountsMod.atomicWriteJson(path.join(stateDir, 'accounts_v1.json'), { secret: 'sensitive-token-payload' }, {
      mode: 0o600,
      maxRetries: 0,
      renameSync: (from) => {
        leakedTmpPath = from;
        const err = new Error('disk busy');
        err.code = 'EPERM';
        throw err;
      },
      unlinkSync: () => {
        const err = new Error('unlink blocked');
        err.code = 'EPERM';
        throw err;
      }
    });
  }, /disk busy/);

  assert.ok(leakedTmpPath && fs.existsSync(leakedTmpPath), '故障注入下临时文件句柄被拦截保留');
  assert.equal(fs.readFileSync(leakedTmpPath, 'utf8'), '', '即使 unlink 失败，敏感临时文件内容也必须先清零防止凭据残留');
});
