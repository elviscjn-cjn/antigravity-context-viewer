'use strict';
process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT_DIR = path.resolve(__dirname, '..');
const mcp = require(path.join(ROOT_DIR, 'lib', 'meter-mcp'));
const accountsMod = require(path.join(ROOT_DIR, 'lib', 'meter-accounts'));
const collector = require(path.join(ROOT_DIR, 'lib', 'meter-collector'));
const storage = require(path.join(ROOT_DIR, 'lib', 'meter-storage'));

test('v1.0.29 切片 6-1: MCP 直接接入真实 AccountsManager.getOverviewState() 精准读取嵌套 pools/buckets、跳过无权限池且零明文泄漏', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v1029-mcp-live-'));
  try {
    const nowMs = Date.parse('2026-12-14T14:00:00.000Z');
    const reset5hIso = new Date(nowMs + 2 * 3600 * 1000).toISOString();
    const reset7dMs = nowMs + 4 * 86400 * 1000;

    const mgr = accountsMod.createAccountsManager({
      stateDir: tmpDir,
      pluginSettingsDir: tmpDir,
      agDir: tmpDir
    });
    mgr.addAccountWithCredential({
      email: 'active.pro@example.com',
      name: 'Active Pro',
      accessToken: 'ya29.secret_active_token_123456',
      refreshToken: '1//secret_active_refresh_123456'
    });
    mgr.addAccountWithCredential({
      email: 'backup.ultra@example.com',
      name: 'Backup Ultra',
      accessToken: 'ya29.secret_backup_token_789012',
      refreshToken: '1//secret_backup_refresh_789012'
    });

    // 同步活跃账号真实嵌套 quotaSnapshot（含 noPermission 的 3P 池）
    mgr.syncActiveHostQuotaSnapshot({
      fetchedAtMs: nowMs,
      userTier: { id: 'g1-pro-tier', name: 'Google AI Pro' },
      snapshot: {
        syncState: 'fresh',
        pools: [
          {
            poolKey: 'shared_gemini_main',
            title: 'Gemini',
            remainingFraction: 0.10,
            buckets: [
              { windowKey: 'five_hour', remainingFraction: 0.10, resetTimeIso: reset5hIso },
              { windowKey: 'weekly', remainingFraction: 0.17, resetAtMs: reset7dMs }
            ]
          },
          {
            poolKey: 'shared_3p_pool',
            title: 'Claude / GPT',
            noPermission: true,
            remainingFraction: 0,
            buckets: [
              { windowKey: '5h', remainingFraction: 0 }
            ]
          }
        ]
      }
    }, 'active.pro@example.com');

    // 同步备选 Ultra 账号真实嵌套 quotaSnapshot
    mgr.syncActiveHostQuotaSnapshot({
      fetchedAtMs: nowMs,
      userTier: { id: 'g1-ultra-5x', name: 'Google AI Ultra 5x' },
      snapshot: {
        syncState: 'fresh',
        pools: [
          {
            poolKey: 'shared_gemini_main',
            title: 'Gemini',
            remainingFraction: 0.88,
            buckets: [
              { windowKey: '5h', remainingFraction: 0.92, resetTimeIso: reset5hIso },
              { windowKey: '7d', remainingFraction: 0.88, resetAtMs: reset7dMs }
            ]
          },
          {
            poolKey: 'shared_3p_pool',
            title: 'Claude / GPT',
            remainingFraction: 0.94,
            buckets: [
              { windowKey: '5h', remainingFraction: 0.96, resetTimeIso: reset5hIso },
              { windowKey: 'weekly', remainingFraction: 0.94, resetAtMs: reset7dMs }
            ]
          }
        ]
      }
    }, 'backup.ultra@example.com');

    // 将 active.pro 保持为当前活跃账号（确保测试场景为低配额活跃号 + 高配额备选号）
    const storeFile = path.join(tmpDir, 'accounts_v1.json');
    const rawStore = JSON.parse(fs.readFileSync(storeFile, 'utf8'));
    rawStore.activeAccountEmail = 'active.pro@example.com';
    fs.writeFileSync(storeFile, JSON.stringify(rawStore, null, 2), 'utf8');

    const rpcRes = await mcp.handleMcpJsonRpcMessage({
      jsonrpc: '2.0',
      id: 42,
      method: 'tools/call',
      params: { name: 'get_accounts_quota', arguments: {} }
    }, { accountsManager: mgr, nowMs });

    assert.equal(rpcRes.result.isError, false);
    const sc = rpcRes.result.structuredContent;
    const rawText = rpcRes.result.content[0].text;

    assert.equal(sc.totalAccounts, 2);
    assert.ok(sc.activeAccount, '必须识别当前活跃账号');
    assert.match(sc.activeAccount.planTier, /Pro/i, '应从 tierName/tierCode 识别真实套餐档位');
    assert.equal(sc.activeAccount.quotas.gemini5hPct, 10, '应精准读取 five_hour 嵌套桶 10%');
    assert.equal(sc.activeAccount.quotas.gemini7dPct, 17, '应精准读取 weekly 嵌套桶 17%');
    assert.equal(sc.activeAccount.quotas.gemini5hResetAt, reset5hIso);
    assert.equal(sc.activeAccount.quotas.gemini7dResetAt, new Date(reset7dMs).toISOString());
    assert.equal(sc.activeAccount.quotas.claude5hPct, null, 'noPermission 池必须跳过而非误读为 0%');

    assert.equal(sc.switchAdvisory.level, 'critical');
    assert.equal(sc.switchAdvisory.shouldSwitch, true);
    assert.ok(sc.recommendedFallback, '应推荐高余量 Ultra 备选账号');
    assert.equal(sc.recommendedFallback.quotas.gemini5hPct, 92);
    assert.equal(sc.recommendedFallback.quotas.claude7dPct, 94);
    assert.equal(sc.recommendedFallback.compositeScore, 93);

    // 脱敏红线断言
    for (const forbidden of ['active.pro@example.com', 'backup.ultra@example.com', 'ya29.secret', '1//secret']) {
      assert.equal(rawText.includes(forbidden), false, `MCP 输出严禁包含敏感信息: ${forbidden}`);
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('v1.0.29 切片 6-2: collectTokenHistoryAsync 单遍分源成本统计兼容大写 CLI 并保持 All == Desktop + CLI 严格守恒', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v1029-src-cost-'));
  try {
    const agDir = path.join(tmpDir, 'ag');
    const agCliDir = path.join(tmpDir, 'ag-cli');
    fs.mkdirSync(agDir, { recursive: true });
    fs.mkdirSync(agCliDir, { recursive: true });

    const nowMs = Date.parse('2026-12-14T14:00:00.000Z');
    const ledgerPath = path.join(agDir, 'pricing_ledger_v1.json');

    const writeRes = storage.writeSqliteLedgerAllSync(ledgerPath, {
      version: '1.0.0',
      updatedAt: new Date(nowMs).toISOString(),
      calls: {
        desk_call_1: {
          callId: 'desk_call_1',
          cascadeId: 'cid_desk',
          source: 'desktop',
          accountScopeKey: 'acct_0123456789abcdef',
          date: '2026-12-14',
          timestampMs: nowMs - 60000,
          model: 'claude-opus-5-5',
          inputTokens: 100000,
          cacheCreationInputTokens: 50000,
          cacheReadTokens: 200000,
          outputTokens: 10000,
          status: 'final'
        },
        cli_call_upper: {
          callId: 'cli_call_upper',
          cascadeId: 'cid_cli',
          source: 'CLI',
          accountScopeKey: 'acct_0123456789abcdef',
          date: '2026-12-14',
          timestampMs: nowMs - 30000,
          model: 'claude-opus-5-5',
          inputTokens: 80000,
          cacheCreationInputTokens: 40000,
          cacheReadTokens: 100000,
          outputTokens: 5000,
          status: 'final'
        }
      }
    });
    assert.equal(writeRes.ok, true);

    const history = await collector.collectTokenHistoryAsync({
      agDir,
      agCliDir,
      ledgerPath,
      force: true,
      readOnly: true
    });

    const allCost = history.costEstimate?.pricedCostUSD || 0;
    const deskCost = history.costEstimateBySource?.desktop?.pricedCostUSD || 0;
    const cliCost = history.costEstimateBySource?.cli?.pricedCostUSD || 0;
    assert.equal(history.costEstimateBySource?.desktop?.pricedRequestsCount, 1);
    assert.equal(history.costEstimateBySource?.cli?.pricedRequestsCount, 1, '大写 CLI 必须被正确计入 costEstimateBySource.cli');
    assert.ok(cliCost > 0 && deskCost > 0);
    assert.ok(Math.abs(allCost - (deskCost + cliCost)) < 1e-6, `成本分源应严格守恒: all=${allCost}, desk+cli=${deskCost + cliCost}`);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
