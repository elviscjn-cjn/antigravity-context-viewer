'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const accountsMod = require('../lib/meter-accounts');
const coreMod = require('../lib/meter-core');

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

test('R15-07: resolveSystemNodeBinary 正缓存 O(1) 命中且 mtimeMs 变更或文件删除自动失效', (t) => {
  const tmpRoot = makeTempDir('acm-r15-07-pos-cache-');
  t.after(() => {
    accountsMod.resetSystemNodeBinaryCacheForTest();
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  accountsMod.resetSystemNodeBinaryCacheForTest();
  const fakeNodeBin = path.join(tmpRoot, 'node-bin');
  fs.writeFileSync(fakeNodeBin, 'v22.14.0', 'utf8');
  const initialMtime = new Date(1766000000000);
  fs.utimesSync(fakeNodeBin, initialMtime, initialMtime);

  let probeCount = 0;
  let allowProbeSuccess = true;
  const mockSpawn = (bin) => {
    probeCount += 1;
    if (bin === fakeNodeBin && allowProbeSuccess) {
      return { status: 0, stdout: 'ok\n', stderr: '' };
    }
    return { status: 1, stdout: '', stderr: 'ERR_MODULE_NOT_FOUND' };
  };

  const candidates = ['/nonexistent/node-a', fakeNodeBin];
  const env = { PATH: tmpRoot };
  let fakeNow = 1766100000000;

  const first = accountsMod.resolveSystemNodeBinary({
    platform: 'darwin',
    env,
    candidates,
    spawnSync: mockSpawn,
    nowMs: fakeNow
  });
  assert.equal(first, fakeNodeBin);
  assert.equal(probeCount, 2);

  for (let i = 0; i < 20; i += 1) {
    fakeNow += 500;
    const hit = accountsMod.resolveSystemNodeBinary({
      platform: 'darwin',
      env,
      candidates,
      spawnSync: mockSpawn,
      nowMs: fakeNow
    });
    assert.equal(hit, fakeNodeBin);
  }
  assert.equal(probeCount, 2);

  const updatedMtime = new Date(1766000090000);
  fs.utimesSync(fakeNodeBin, updatedMtime, updatedMtime);
  const afterMtimeChange = accountsMod.resolveSystemNodeBinary({
    platform: 'darwin',
    env,
    candidates,
    spawnSync: mockSpawn,
    nowMs: fakeNow + 1000
  });
  assert.equal(afterMtimeChange, fakeNodeBin);
  assert.equal(probeCount, 4);

  const hitAfterReprobe = accountsMod.resolveSystemNodeBinary({
    platform: 'darwin',
    env,
    candidates,
    spawnSync: mockSpawn,
    nowMs: fakeNow + 2000
  });
  assert.equal(hitAfterReprobe, fakeNodeBin);
  assert.equal(probeCount, 4);

  fs.unlinkSync(fakeNodeBin);
  allowProbeSuccess = false;
  const afterUnlink = accountsMod.resolveSystemNodeBinary({
    platform: 'darwin',
    env,
    candidates,
    spawnSync: mockSpawn,
    nowMs: fakeNow + 3000
  });
  assert.equal(afterUnlink, null);
  assert.equal(probeCount, 6);

  const negativeHitAfterUnlink = accountsMod.resolveSystemNodeBinary({
    platform: 'darwin',
    env,
    candidates,
    spawnSync: mockSpawn,
    nowMs: fakeNow + 4000
  });
  assert.equal(negativeHitAfterUnlink, null);
  assert.equal(probeCount, 6);
});

test('R15-07: resolveSystemNodeBinary 120s 负缓存阻止重复派生 4 个失败进程且 TTL 到期恢复探测', (t) => {
  t.after(() => accountsMod.resetSystemNodeBinaryCacheForTest());
  accountsMod.resetSystemNodeBinaryCacheForTest();

  let probeCount = 0;
  let availableBin = null;
  const mockSpawn = (bin) => {
    probeCount += 1;
    if (availableBin && bin === availableBin) {
      return { status: 0, stdout: 'ok\n', stderr: '' };
    }
    return { status: 1, stdout: '', stderr: 'Cannot find module node:sqlite' };
  };

  let fakeNow = 1766200000000;
  const env = { PATH: '/usr/local/bin:/opt/homebrew/bin:/usr/bin' };

  const first = accountsMod.resolveSystemNodeBinary({
    platform: 'darwin',
    env,
    spawnSync: mockSpawn,
    nowMs: fakeNow
  });
  assert.equal(first, null);
  assert.equal(probeCount, 4);

  for (let i = 0; i < 50; i += 1) {
    fakeNow += 2000;
    const cachedMiss = accountsMod.resolveSystemNodeBinary({
      platform: 'darwin',
      env,
      spawnSync: mockSpawn,
      nowMs: fakeNow
    });
    assert.equal(cachedMiss, null);
  }
  assert.equal(probeCount, 4);

  availableBin = '/opt/homebrew/bin/node';
  fakeNow = 1766200000000 + 120001;
  const recovered = accountsMod.resolveSystemNodeBinary({
    platform: 'darwin',
    env,
    spawnSync: mockSpawn,
    nowMs: fakeNow
  });
  assert.equal(recovered, '/opt/homebrew/bin/node');
  assert.equal(probeCount, 6);

  const secondHit = accountsMod.resolveSystemNodeBinary({
    platform: 'darwin',
    env,
    spawnSync: mockSpawn,
    nowMs: fakeNow + 5000
  });
  assert.equal(secondHit, '/opt/homebrew/bin/node');
  assert.equal(probeCount, 6);
});

test('R15-07: 环境变量路径指纹隔离、测试桩实例隔离、execFileSync 适配与 resetSystemNodeBinaryCacheForTest', (t) => {
  t.after(() => accountsMod.resetSystemNodeBinaryCacheForTest());
  accountsMod.resetSystemNodeBinaryCacheForTest();

  let spawnCallsA = 0;
  const runnerA = (bin) => {
    spawnCallsA += 1;
    return bin === '/opt/homebrew/bin/node'
      ? { status: 0, stdout: 'ok', stderr: '' }
      : { status: 1, stdout: '', stderr: '' };
  };

  let execCallsB = 0;
  const runnerB = (bin) => {
    execCallsB += 1;
    if (bin === '/usr/bin/node') return 'ok\n';
    throw new Error('unsupported node version');
  };

  const envOne = { PATH: '/opt/a/bin:/usr/bin' };
  const envTwo = { PATH: '/opt/b/bin:/usr/bin' };

  assert.equal(
    accountsMod.resolveSystemNodeBinary({ platform: 'darwin', env: envOne, spawnSync: runnerA, nowMs: 1000 }),
    '/opt/homebrew/bin/node'
  );
  assert.equal(spawnCallsA, 2);

  assert.equal(
    accountsMod.resolveSystemNodeBinary({ platform: 'darwin', env: envOne, spawnSync: runnerA, nowMs: 2000 }),
    '/opt/homebrew/bin/node'
  );
  assert.equal(spawnCallsA, 2);

  assert.equal(
    accountsMod.resolveSystemNodeBinary({ platform: 'darwin', env: envTwo, spawnSync: runnerA, nowMs: 3000 }),
    '/opt/homebrew/bin/node'
  );
  assert.equal(spawnCallsA, 4);

  assert.equal(
    accountsMod.resolveSystemNodeBinary({ platform: 'darwin', env: envOne, execFileSync: runnerB, nowMs: 4000 }),
    '/usr/bin/node'
  );
  assert.equal(execCallsB, 3);

  assert.equal(
    accountsMod.resolveSystemNodeBinary({ platform: 'darwin', env: envOne, execFileSync: runnerB, nowMs: 5000 }),
    '/usr/bin/node'
  );
  assert.equal(execCallsB, 3);

  assert.equal(
    accountsMod.resolveSystemNodeBinary({ platform: 'darwin', env: envOne, execFileSync: runnerB, noCache: true, nowMs: 6000 }),
    '/usr/bin/node'
  );
  assert.equal(execCallsB, 6);

  accountsMod.resetSystemNodeBinaryCacheForTest();
  assert.equal(
    accountsMod.resolveSystemNodeBinary({ platform: 'darwin', env: envOne, spawnSync: runnerA, nowMs: 7000 }),
    '/opt/homebrew/bin/node'
  );
  assert.equal(spawnCallsA, 6);
});

test('R15-07: 无内置 node:sqlite 的 Electron 宿主在 state.vscdb-wal 连续跳动时不反复探测系统 Node', (t) => {
  const tmpRoot = makeTempDir('acm-r15-07-wal-loop-');
  t.after(() => {
    accountsMod.resetStateDbItemsCacheForTest();
    accountsMod.resetSystemNodeBinaryCacheForTest();
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  accountsMod.resetStateDbItemsCacheForTest();
  accountsMod.resetSystemNodeBinaryCacheForTest();

  const dbPath = path.join(tmpRoot, 'state.vscdb');
  const walPath = `${dbPath}-wal`;
  createMockStateDb(dbPath, { k1: 'v1' });

  let failProbeSpawns = 0;
  const failingRunner = () => {
    failProbeSpawns += 1;
    return { status: 1, stdout: '', stderr: 'no node:sqlite' };
  };

  let fakeNow = 1766300000000;
  for (let i = 1; i <= 10; i += 1) {
    fs.writeFileSync(walPath, `wal-frame-${i}-${'x'.repeat(i * 16)}`, 'utf8');
    const mt = new Date(fakeNow + i * 1000);
    fs.utimesSync(walPath, mt, mt);
    const out = accountsMod.readStateDbItems(dbPath, ['k1'], {
      platform: 'darwin',
      env: { PATH: '/usr/local/bin:/opt/homebrew/bin:/usr/bin' },
      getSqliteSyncCtor: () => null,
      spawnSync: failingRunner,
      nowMs: fakeNow + i * 1000
    });
    assert.deepEqual(out, {});
  }
  assert.equal(failProbeSpawns, 4);

  const fakeGoodNode = path.join(tmpRoot, 'good-node');
  fs.writeFileSync(fakeGoodNode, 'fake-node-22.14', 'utf8');
  let probeCalls = 0;
  let queryCalls = 0;
  const goodRunner = (bin, args) => {
    const code = Array.isArray(args) ? String(args[1] || '') : '';
    if (code.includes('console.log("ok")')) {
      probeCalls += 1;
      return bin === fakeGoodNode
        ? { status: 0, stdout: 'ok\n', stderr: '' }
        : { status: 1, stdout: '', stderr: '' };
    }
    queryCalls += 1;
    return { status: 0, stdout: JSON.stringify({ k1: `val-${queryCalls}` }), stderr: '' };
  };

  for (let i = 1; i <= 5; i += 1) {
    fs.writeFileSync(walPath, `wal-good-${i}-${'y'.repeat(i * 20)}`, 'utf8');
    const mt = new Date(fakeNow + 20000 + i * 1000);
    fs.utimesSync(walPath, mt, mt);
    const out = accountsMod.readStateDbItems(dbPath, ['k1'], {
      platform: 'darwin',
      env: { PATH: tmpRoot },
      candidates: ['/missing/node', fakeGoodNode],
      getSqliteSyncCtor: () => null,
      spawnSync: goodRunner,
      nowMs: fakeNow + 20000 + i * 1000
    });
    assert.equal(out.k1, `val-${i}`);
  }
  assert.equal(probeCalls, 2);
  assert.equal(queryCalls, 5);
});

test('R15-08: Antigravity 2.43.1 独立 Gemini Helium 配额池识别、排序、归组与单轮核算零冲突保护', () => {
  const nowMs = Date.parse('2026-12-25T06:00:00Z');
  const reset5h = '2026-12-25T11:00:00Z';
  const reset7d = '2026-12-31T06:00:00Z';

  const snap = coreMod.buildModelQuotaSnapshot({
    nowMs,
    fetchMeta: { fetchedAtMs: nowMs },
    currentModel: 'MODEL_PLACEHOLDER_M556',
    cascadeModelConfigs: [
      {
        modelId: 'gemini-4-neon-high',
        label: 'Gemini 4 Neon (High)',
        quotaInfo: { remainingFraction: 0.82, resetTime: reset5h }
      },
      {
        modelId: 'MODEL_PLACEHOLDER_M556',
        label: 'Gemini Helium (High)',
        modelOrAlias: { model: 'gemini-helium-high' },
        quotaInfo: { remainingFraction: 0.44, resetTime: reset5h }
      },
      {
        modelId: 'MODEL_PLACEHOLDER_M557',
        label: 'Gemini Helium (Medium)',
        modelOrAlias: { model: 'gemini-helium-medium' },
        quotaInfo: { remainingFraction: 0.44, resetTime: reset5h }
      },
      {
        modelId: 'claude-sonnet-5-5',
        label: 'Claude Sonnet 5.5',
        quotaInfo: { remainingFraction: 0.7, resetTime: reset5h }
      },
      {
        modelId: 'MODEL_PLACEHOLDER_M667',
        label: 'Gemini 4 Carbon (High)',
        quotaInfo: { remainingFraction: 0.91, resetTime: reset7d }
      }
    ],
    quotaSummaryRes: {
      groups: [
        {
          groupId: 'grp-carbon',
          displayName: 'Gemini 4 Carbon',
          buckets: [
            { bucketId: 'carbon-weekly', window: 'weekly', remainingFraction: 0.91, resetTime: reset7d }
          ]
        },
        {
          groupId: 'grp-helium',
          displayName: 'Gemini Helium',
          buckets: [
            { bucketId: 'helium-5h', window: '5h', remainingFraction: 0.44, resetTime: reset5h },
            { bucketId: 'helium-weekly', window: 'weekly', remainingFraction: 0.62, resetTime: reset7d }
          ]
        },
        {
          groupId: 'grp-3p',
          displayName: 'Claude / GPT-OSS',
          buckets: [
            { bucketId: '3p-5h', window: '5h', remainingFraction: 0.7, resetTime: reset5h }
          ]
        },
        {
          groupId: 'grp-main',
          displayName: 'Gemini Models',
          description: 'Gemini 4 Neon, Gemini 4 Hydrogen',
          buckets: [
            { bucketId: 'gemini-5h', window: '5h', remainingFraction: 0.82, resetTime: reset5h },
            { bucketId: 'gemini-weekly', window: 'weekly', remainingFraction: 0.88, resetTime: reset7d }
          ]
        }
      ]
    }
  });

  assert.deepEqual(
    snap.pools.map(p => p.poolKey),
    ['shared_gemini_main', 'shared_gemini_helium', 'shared_3p_pool', 'shared_gemini_carbon']
  );

  const mainPool = snap.pools.find(p => p.poolKey === 'shared_gemini_main');
  const heliumPool = snap.pools.find(p => p.poolKey === 'shared_gemini_helium');
  assert.ok(mainPool);
  assert.ok(heliumPool);

  assert.equal(mainPool.buckets.length, 2);
  assert.equal(heliumPool.buckets.length, 2);
  assert.equal(mainPool.percentText, '82%');
  assert.equal(heliumPool.percentText, '44%');
  assert.equal(mainPool.buckets.every(b => !b.unavailableForAccounting), true);
  assert.equal(heliumPool.buckets.every(b => !b.unavailableForAccounting), true);

  assert.equal(mainPool.models.some(m => /neon/i.test(m.productLabel)), true);
  assert.equal(mainPool.models.some(m => /helium/i.test(m.productLabel)), false);
  assert.equal(heliumPool.models.length, 1);
  assert.equal(heliumPool.models[0].productLabel, 'Gemini Helium');
  assert.deepEqual(heliumPool.models[0].efforts, ['High', 'Medium']);

  assert.equal(snap.currentModel.poolKey, 'shared_gemini_helium');
  assert.equal(snap.badge.text, '44%');
  assert.equal(snap.badge.tag, '5h');
});

test('R15-08: 独立 Helium 简短标题与无 configs 回退匹配、无权限独立池保留', () => {
  const nowMs = Date.parse('2026-12-25T06:00:00Z');
  const reset5h = '2026-12-25T11:00:00Z';

  const summaryOnlySnap = coreMod.buildModelQuotaSnapshot({
    nowMs,
    fetchMeta: { fetchedAtMs: nowMs },
    currentModel: 'gemini-helium-high',
    quotaSummaryRes: {
      groups: [
        {
          groupId: 'grp-helium-short',
          displayName: 'Helium',
          buckets: [
            { bucketId: 'five-hour', window: '5h', remainingFraction: 0.35, resetTime: reset5h }
          ]
        },
        {
          groupId: 'grp-main',
          displayName: 'Gemini Models',
          buckets: [
            { bucketId: 'five-hour', window: '5h', remainingFraction: 0.9, resetTime: reset5h }
          ]
        }
      ]
    }
  });

  assert.deepEqual(
    summaryOnlySnap.pools.map(p => p.poolKey),
    ['shared_gemini_main', 'shared_gemini_helium']
  );
  assert.equal(summaryOnlySnap.pools[0].buckets[0].unavailableForAccounting, undefined);
  assert.equal(summaryOnlySnap.pools[1].buckets[0].unavailableForAccounting, undefined);
  assert.equal(summaryOnlySnap.badge.text, '35%');

  const noPermSnap = coreMod.buildModelQuotaSnapshot({
    nowMs,
    fetchMeta: { fetchedAtMs: nowMs },
    cascadeModelConfigs: [
      {
        modelId: 'gemini-helium-high',
        label: 'Gemini Helium (High)',
        disabled: true,
        tagTitle: 'Unavailable',
        tagDescription: 'Requires higher plan'
      }
    ],
    quotaSummaryRes: {
      groups: [
        {
          groupId: 'grp-helium-empty',
          displayName: 'Gemini Helium',
          buckets: []
        }
      ]
    }
  });

  const heliumPool = noPermSnap.pools.find(p => p.poolKey === 'shared_gemini_helium');
  assert.ok(heliumPool);
  assert.equal(heliumPool.status, 'no_permission');
});

test('R15-08: 未拆分 Helium 池时 100% 向后兼容归属 shared_gemini_main，且真实同池窗口冲突仍标记不可核算', () => {
  const nowMs = Date.parse('2026-12-25T06:00:00Z');
  const reset5h = '2026-12-25T11:00:00Z';
  const reset7d = '2026-12-31T06:00:00Z';

  assert.equal(coreMod.getSharedQuotaGroupKey('gemini-helium-high'), 'shared_gemini_main');
  assert.equal(coreMod.getSharedQuotaGroupKey('MODEL_PLACEHOLDER_M556'), 'shared_gemini_main');

  const mergedSnap = coreMod.buildModelQuotaSnapshot({
    nowMs,
    fetchMeta: { fetchedAtMs: nowMs },
    currentModel: 'MODEL_PLACEHOLDER_M556',
    cascadeModelConfigs: [
      {
        modelId: 'gemini-4-neon-high',
        label: 'Gemini 4 Neon (High)',
        quotaInfo: { remainingFraction: 0.75, resetTime: reset5h }
      },
      {
        modelId: 'MODEL_PLACEHOLDER_M556',
        label: 'Gemini Helium (High)',
        modelOrAlias: { model: 'gemini-helium-high' },
        quotaInfo: { remainingFraction: 0.75, resetTime: reset5h }
      }
    ],
    quotaSummaryRes: {
      groups: [
        {
          groupId: 'grp-main',
          displayName: 'Gemini Models',
          description: 'Gemini 4 Neon, Gemini Helium, Gemini 4 Hydrogen',
          buckets: [
            { bucketId: 'gemini-5h', window: '5h', remainingFraction: 0.75, resetTime: reset5h },
            { bucketId: 'gemini-weekly', window: 'weekly', remainingFraction: 0.85, resetTime: reset7d }
          ]
        }
      ]
    }
  });

  assert.equal(mergedSnap.pools.length, 1);
  assert.equal(mergedSnap.pools[0].poolKey, 'shared_gemini_main');
  assert.equal(mergedSnap.pools[0].models.some(m => /helium/i.test(m.productLabel)), true);
  assert.equal(mergedSnap.pools[0].models.some(m => /neon/i.test(m.productLabel)), true);
  assert.equal(mergedSnap.pools[0].buckets.every(b => !b.unavailableForAccounting), true);
  assert.equal(mergedSnap.currentModel.poolKey, 'shared_gemini_main');
  assert.equal(mergedSnap.badge.text, '75%');

  const combinedTitleSnap = coreMod.buildModelQuotaSnapshot({
    nowMs,
    fetchMeta: { fetchedAtMs: nowMs },
    quotaSummaryRes: {
      groups: [
        {
          groupId: 'grp-combined',
          displayName: 'Gemini Helium / Neon / Hydrogen',
          buckets: [
            { bucketId: 'main-5h', window: '5h', remainingFraction: 0.66, resetTime: reset5h }
          ]
        }
      ]
    }
  });
  assert.equal(combinedTitleSnap.pools.length, 1);
  assert.equal(combinedTitleSnap.pools[0].poolKey, 'shared_gemini_main');

  const duplicateMainSnap = coreMod.buildModelQuotaSnapshot({
    nowMs,
    fetchMeta: { fetchedAtMs: nowMs },
    includeAllQuotaWindows: true,
    quotaSummaryRes: {
      groups: [
        {
          groupId: 'grp-main-1',
          displayName: 'Gemini Models',
          buckets: [
            { bucketId: 'main-5h-a', window: '5h', remainingFraction: 0.8, resetTime: reset5h }
          ]
        },
        {
          groupId: 'grp-main-2',
          displayName: 'Gemini Models',
          buckets: [
            { bucketId: 'main-5h-b', window: '5h', remainingFraction: 0.5, resetTime: reset5h }
          ]
        }
      ]
    }
  });

  const dupPool = duplicateMainSnap.pools.find(p => p.poolKey === 'shared_gemini_main');
  assert.ok(dupPool);
  assert.equal(dupPool.buckets.length, 2);
  assert.equal(dupPool.buckets.every(b => b.unavailableForAccounting === true), true);
});
