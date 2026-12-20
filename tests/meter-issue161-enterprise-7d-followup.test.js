'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const vm = require('node:vm');

const core = require('../lib/meter-core');
const { createAccountsManager } = require('../lib/meter-accounts');

const ROOT_DIR = path.resolve(__dirname, '..');

function loadSettingsUiHelper(withCore = true) {
  const src = fs.readFileSync(path.join(ROOT_DIR, 'src', 'renderer', 'context-settings-ui.js'), 'utf8');
  return vm.runInNewContext(`${src}\n;({ buildAccountQuotaBarsSpec });`, {
    globalThis: withCore ? { __AGContextMeterCore: core } : {},
    t: (k) => k,
    console
  });
}

function loadQuotaBoardHelper() {
  const src = fs.readFileSync(path.join(ROOT_DIR, 'src', 'renderer', 'quota-board.js'), 'utf8');
  const i18nMap = {
    'quota.short.shared_pool': '共享池',
    'quota.short.no_permission': '无权限',
    'quota.time.unknown': '未知',
    'quota.est.enterpriseShared': '企业席位共享配额池',
    'quota.est.enterprisePayg': '按 Token API 费率计费',
    'quota.board.geminiSub': 'Gemini',
    'quota.board.gemini7dTitle': 'Gemini 7D',
    'quota.board.gemini5hTitle': 'Gemini 5H',
    'quota.board.sharedGroupTitle': 'Claude / GPT',
    'quota.board.sharedSub': '3P',
    'quota.board.shared7dTitle': 'Claude / GPT 7D',
    'quota.board.shared5hTitle': 'Claude / GPT 5H',
    'quota.board.extraGroupTitle': 'Extra',
    'quota.board.extraSub': 'Extra',
    'quota.current.tag': '当前',
    'quota.dial.pending': '待采集'
  };
  return vm.runInNewContext(`${src}\n;({ buildQuotaBoardItemsFromView });`, {
    globalThis: { __AGContextMeterCore: core },
    __AGContextMeterCore: core,
    t: (k) => i18nMap[k] || k,
    formatCountdownMsCompact: () => '',
    formatQuotaWindowTitle: () => '7D',
    console
  });
}

function loadCompactRightPane() {
  const src = fs.readFileSync(path.join(ROOT_DIR, 'src', 'renderer', 'compact-right-pane.js'), 'utf8');
  const sandbox = {
    globalThis: { __AGContextMeterCore: core },
    window: {},
    __AGContextMeterCore: core,
    console
  };
  sandbox.window = sandbox.globalThis;
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox);
  return sandbox.globalThis.__AGCompactRightPane;
}

test('Issue #161 截图复现：企业共享池浮点舍入 1% (0.01~0.0149) 与无重置时间 7D 哨兵全数清洗，绝不误杀真实个人桶', () => {
  const nowMs = Date.parse('2026-12-20T07:00:00Z');
  const futureIso = new Date(nowMs + 5 * 24 * 3600 * 1000).toISOString();

  // 1. 浮点舍入为 1%（如 0.014 / 0.0104）且带未来重置时间、无个人用量的企业 7D 哨兵
  for (const frac of [0.009999999776482582, 0.01, 0.0104, 0.014, 0.0149]) {
    const pool = {
      poolKey: 'shared_gemini_main',
      remainingFraction: frac,
      buckets: [{
        bucketId: 'gemini-weekly',
        windowKey: 'weekly',
        windowShort: '7d',
        remainingFraction: frac,
        resetAtMs: nowMs + 5 * 24 * 3600 * 1000,
        resetTimeIso: futureIso
      }]
    };
    const norm = core.normalizeEnterprisePool(pool, true, nowMs);
    assert.equal(norm.isEnterpriseShared, true, `frac=${frac} 必须识别为企业合成哨兵并归一化为共享池`);
    assert.equal(norm.remainingFraction, null);
    assert.equal(norm.percentText, '共享池');
    assert.equal(norm.status, 'available');
    assert.equal(norm.buckets[0].windowKey, 'shared');
  }

  // 2. 无 buckets 但 pool 顶层残留旧 0.01 哨兵值也一并清洗
  const emptyBucketPool = {
    poolKey: 'shared_gemini_main',
    remainingFraction: 0.01,
    buckets: []
  };
  const normEmpty = core.normalizeEnterprisePool(emptyBucketPool, true, nowMs);
  assert.equal(normEmpty.isEnterpriseShared, true);
  assert.equal(normEmpty.remainingFraction, null);

  // 3. 负向保护：真实 0% 耗尽、真实 5H、真实 >= 2% 个人余量、真实个人用量、普通个人账号 1% 均原样保留
  const realExhausted = {
    poolKey: 'shared_gemini_main',
    buckets: [{ windowKey: 'weekly', windowShort: '7d', remainingFraction: 0, isExhausted: true, resetAtMs: nowMs + 3600000 }]
  };
  assert.equal(core.normalizeEnterprisePool(realExhausted, true, nowMs), realExhausted);

  const real5h = {
    poolKey: 'shared_gemini_main',
    buckets: [{ windowKey: '5h', windowShort: '5h', remainingFraction: 0.01, resetAtMs: nowMs + 3600000 }]
  };
  assert.equal(core.normalizeEnterprisePool(real5h, true, nowMs), real5h);

  const real2Pct = {
    poolKey: 'shared_gemini_main',
    buckets: [{ windowKey: 'weekly', windowShort: '7d', remainingFraction: 0.02, resetAtMs: nowMs + 3600000 }]
  };
  assert.equal(core.normalizeEnterprisePool(real2Pct, true, nowMs), real2Pct);

  const consumer1Pct = {
    poolKey: 'shared_gemini_main',
    buckets: [{ windowKey: 'weekly', windowShort: '7d', remainingFraction: 0.01, resetAtMs: nowMs + 3600000 }]
  };
  assert.equal(core.normalizeEnterprisePool(consumer1Pct, false, nowMs), consumer1Pct);
});

test('Issue #161 截图精确数据形态：同账号 Gemini 4 Carbon 为共享池 + Gemini 7D 残留 1%（即使顶层 tierName 缺失或来自旧缓存）在账号列表/看板/精简栏全部一致清零', () => {
  const nowMs = Date.parse('2026-12-20T07:00:00Z');
  const futureIso = new Date(nowMs + 6 * 24 * 3600 * 1000).toISOString();

  // 复现用户 @QQQtsamle 截图对应的两类真实残留形态：
  // 形态 A：历史缓存 snapshot 中 Gemini 7D 无 resetTime 且 remainingFraction=0.01，Carbon 已经是共享池，且 acc 顶层 tierName 未同步（仅 tierCode 或 Carbon 池带共享信号）
  const screenshotSnapshotA = {
    schemaVersion: 1,
    syncState: 'fresh',
    fetchedAtMs: nowMs - 30000,
    planTierName: null,
    currentModel: { productLabel: 'Gemini 4 Neon', poolKey: 'shared_gemini_main' },
    pools: [
      {
        poolKey: 'shared_gemini_main',
        title: 'Gemini',
        status: 'low',
        remainingFraction: 0.01,
        percentText: '1%',
        buckets: [
          {
            bucketId: 'gemini-weekly-sentinel',
            windowKey: 'weekly',
            windowShort: '7d',
            remainingFraction: 0.01,
            percentText: '1%',
            hasResetTime: false,
            resetTimeIso: null,
            resetAtMs: null
          }
        ]
      },
      {
        poolKey: 'shared_gemini_carbon',
        title: 'Gemini 4 Carbon',
        status: 'available',
        isEnterpriseShared: true,
        quotaModel: 'enterprise_shared',
        remainingFraction: null,
        percentText: '共享池',
        buckets: [
          {
            bucketId: 'enterprise-shared',
            windowKey: 'shared',
            windowShort: 'TEAM',
            isEnterpriseShared: true,
            quotaModel: 'enterprise_shared',
            remainingFraction: null,
            percentText: '共享池'
          }
        ]
      }
    ]
  };

  // 形态 B：服务端返回带未来重置时间但 remainingFraction=0.012（四舍五入为 1%）的 7D 合成桶
  const screenshotSnapshotB = {
    ...screenshotSnapshotA,
    planTierName: 'Team Standard',
    pools: [
      {
        ...screenshotSnapshotA.pools[0],
        remainingFraction: 0.012,
        buckets: [{
          bucketId: 'gemini-weekly-sentinel-float',
          windowKey: 'weekly',
          windowShort: '7d',
          remainingFraction: 0.012,
          percentText: '1%',
          hasResetTime: true,
          resetTimeIso: futureIso,
          resetAtMs: nowMs + 6 * 24 * 3600 * 1000
        }]
      },
      screenshotSnapshotA.pools[1]
    ]
  };

  // 1. 账号列表配额胶囊（含核心注入 + 无核心兜底两种路径）
  for (const withCore of [true, false]) {
    const helper = loadSettingsUiHelper(withCore);
    for (const snap of [screenshotSnapshotA, screenshotSnapshotB]) {
      const bars = helper.buildAccountQuotaBarsSpec(
        {
          email: 'qqq@enterprise.example.com',
          accountScopeKey: 'qqq@enterprise.example.com',
          isActive: true,
          tierCode: null,
          tierName: null,
          quotaSnapshot: snap,
          lastQuotaUpdatedAtMs: nowMs
        },
        {},
        { nowMs, lang: 'zh-CN', calIndex: { usageByScope: {}, byAccount: new Map() } }
      );
      assert.equal(bars.length, 2, `withCore=${withCore}: 应产出 Gemini 共享池 + Carbon 共享池 2 条胶囊`);
      assert.equal(bars[0].barKey, 'gemini:enterprise', '不得再残留 gemini:7d 假 1% 胶囊');
      assert.equal(bars[0].isEnterpriseShared, true);
      assert.equal(bars[0].pct, null);
      assert.equal(bars[0].tone, 'ok');
      assert.equal(bars[0].displayText, '共享池');
      assert.doesNotMatch(bars[0].tokenEst.text, /待本机消耗后倒推/);
      assert.equal(bars[0].tokenEst.text, '企业席位共享配额池');

      assert.equal(bars[1].isEnterpriseShared, true);
      assert.equal(bars[1].displayText, '共享池');
      assert.equal(bars[1].tone, 'ok');
    }
  }

  // 2. 完整面板模型额度看板 (quota-board.js)
  const qb = loadQuotaBoardHelper();
  const qbRes = qb.buildQuotaBoardItemsFromView(screenshotSnapshotB, nowMs);
  const gemRows = qbRes.items.filter(it => it.groupId === 'gemini');
  assert.equal(gemRows.length, 1, '企业共享池在完整看板中应合并为单行共享池而非假 1% 的 7D+5H');
  assert.equal(gemRows[0].isEnterpriseShared, true);
  assert.equal(gemRows[0].percentText, '共享池');
  assert.equal(gemRows[0].pct, 100);

  // 3. 精简右侧栏 (compact-right-pane.js)
  const cp = loadCompactRightPane();
  const cpModel = cp.buildCompactQuotaModel({
    lang: 'zh-CN',
    nowMs,
    planTier: 'Team Standard',
    quotaView: screenshotSnapshotB
  });
  assert.equal(cpModel.windows.length, 1, '精简右侧栏企业共享池应渲染单行共享池状态而非双行未知或 1%');
  assert.equal(cpModel.windows[0].isEnterpriseShared, true);
  assert.equal(cpModel.windows[0].pctText, '共享池');
  assert.equal(cpModel.windows[0].tone, 'ok');
  assert.equal(cpModel.windows[0].remainingPct, 100);
});

test('Issue #161 主进程账号缓存清洗：历史落盘的 1% 哨兵快照经 sanitizeAccountForView / getOverview 立即归一化，且不被降级为 incomplete', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-issue161-acct-'));
  try {
    const nowMs = Date.parse('2026-12-20T07:00:00Z');
    const storePath = path.join(tmpDir, 'accounts_v1.json');
    fs.writeFileSync(storePath, JSON.stringify({
      schemaVersion: 1,
      accounts: {
        'team@corp.example.com': {
          email: 'team@corp.example.com',
          accountScopeKey: 'team@corp.example.com',
          tierCode: 'TEAM_STANDARD',
          tierName: 'Team Standard',
          lastQuotaUpdatedAtMs: nowMs,
          quotaSnapshot: {
            schemaVersion: 1,
            syncState: 'fresh',
            fetchedAtMs: nowMs,
            planTierName: 'Team Standard',
            pools: [
              {
                poolKey: 'shared_gemini_main',
                title: 'Gemini',
                remainingFraction: 0.01,
                buckets: [{ bucketId: 'w7', windowKey: 'weekly', windowShort: '7d', remainingFraction: 0.01 }]
              },
              {
                poolKey: 'shared_3p_pool',
                title: 'Claude / GPT',
                remainingFraction: 0.014,
                buckets: [{ bucketId: 'w7-3p', windowKey: 'weekly', windowShort: '7d', remainingFraction: 0.014, resetAtMs: nowMs + 86400000 }]
              }
            ]
          }
        }
      }
    }, null, 2));

    const mgr = createAccountsManager({ stateDir: tmpDir });
    const overview = mgr.getOverviewState();
    const acc = overview.accounts.find(a => a.email === 'team@corp.example.com');
    assert.ok(acc);
    assert.equal(acc.quotaSnapshot.syncState, 'fresh');
    const gem = acc.quotaSnapshot.pools.find(p => p.poolKey === 'shared_gemini_main');
    const p3 = acc.quotaSnapshot.pools.find(p => p.poolKey === 'shared_3p_pool');
    assert.equal(gem.isEnterpriseShared, true);
    assert.equal(gem.remainingFraction, null);
    assert.equal(gem.percentText, '共享池');
    assert.equal(p3.isEnterpriseShared, true);
    assert.equal(p3.quotaModel, 'payg_usage');
    assert.equal(p3.remainingFraction, null);
    assert.equal(p3.percentText, 'PAYG');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
