'use strict';

/**
 * v1.0.27 社区议题攻坚单测：
 * - Issue #242: Remote Control 多账号额度只读探针、MCP App (ui://) 与受控切号 + Webhook 通知联动
 * - Issue #230: macOS 多级独立 Node 探测 (nvm/fnm/Volta/Homebrew/pkg) 与 codesign 残余清理/xattr 自愈重签
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const mcp = require('../lib/meter-mcp');
const macUtils = require('../lib/macos-binary-utils');

function buildMockAccountsState() {
  return {
    autoSwitchEnabled: true,
    webhookEnabled: true,
    webhookNotification: {
      enabled: true,
      provider: 'bark',
      url: 'https://api.day.app/demo-token'
    },
    accounts: [
      {
        email: 'primary.user@example.com',
        isActive: true,
        planTier: 'Pro',
        access_token: 'mock-access-secret-111',
        refresh_token: 'mock-refresh-secret-111',
        quota: {
          'shared_gemini_main:5h': { remainingPct: 12, resetAt: '2026-12-14T12:00:00Z' },
          'shared_gemini_main:7d': { remainingPct: 40, resetAt: '2026-12-20T00:00:00Z' },
          'shared_3p_pool:5h': { remainingPct: 8, resetAt: '2026-12-14T12:00:00Z' },
          'shared_3p_pool:7d': { remainingPct: 30, resetAt: '2026-12-20T00:00:00Z' }
        }
      },
      {
        email: 'suspended.backup@example.com',
        isActive: false,
        suspended: true,
        planTier: 'Ultra',
        quota: {
          'shared_gemini_main:5h': { remainingPct: 100 },
          'shared_gemini_main:7d': { remainingPct: 100 }
        }
      },
      {
        email: 'healthy.backup@example.com',
        isActive: false,
        planTier: 'Pro',
        client_secret: 'mock-client-secret-333',
        quota: {
          'shared_gemini_main:5h': { remainingPct: 95, resetAt: '2026-12-14T15:00:00Z' },
          'shared_gemini_main:7d': { remainingPct: 88, resetAt: '2026-12-21T00:00:00Z' },
          'shared_3p_pool:5h': { remainingPct: 90, resetAt: '2026-12-14T15:00:00Z' },
          'shared_3p_pool:7d': { remainingPct: 85, resetAt: '2026-12-21T00:00:00Z' }
        }
      },
      {
        email: 'reauth.backup@example.com',
        isActive: false,
        authInvalid: true,
        planTier: 'Free',
        quota: {
          'shared_gemini_main:5h': { remainingPct: 100 }
        }
      }
    ]
  };
}

test('3.1 Issue #242: MCP 协议握手、默认只读工具面与全链路零明文邮箱/零凭据泄漏', async () => {
  const accountsState = buildMockAccountsState();

  const initRes = await mcp.handleMcpJsonRpcMessage({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }, { accountsState });
  assert.equal(initRes.result.protocolVersion, mcp.MCP_PROTOCOL_VERSION);
  assert.equal(initRes.result.serverInfo.name, mcp.MCP_SERVER_NAME);

  // 默认只读模式不得暴露写入切号工具
  const listDefault = await mcp.handleMcpJsonRpcMessage({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, { accountsState });
  const toolNamesDefault = listDefault.result.tools.map((t) => t.name);
  assert.deepEqual(toolNamesDefault, ['get_accounts_quota', 'get_remote_switch_status']);

  // 调用只读配额工具并校验推荐备选与脱敏红线
  const quotaRes = await mcp.handleMcpJsonRpcMessage({
    jsonrpc: '2.0',
    id: 3,
    method: 'tools/call',
    params: { name: 'get_accounts_quota', arguments: {} }
  }, { accountsState, nowMs: Date.parse('2026-12-14T10:00:00Z') });
  assert.equal(quotaRes.result.isError, false);
  const textOut = quotaRes.result.content[0].text;
  const sc = quotaRes.result.structuredContent;
  assert.equal(sc.totalAccounts, 4);
  assert.equal(sc.activeAccount.index, 1);
  assert.equal(sc.recommendedFallback.index, 3, '必须跳过当前活跃、已停用与需重登账号，精准推荐 #3 健康备选');
  assert.ok(sc.recommendedFallback.compositeScore >= 85);
  assert.equal(sc.soonestResetAt.index, 1, '应识别出最早重置的池位于 #1 账号');
  assert.equal(sc.soonestResetAt.resetAt, '2026-12-14T12:00:00Z');
  assert.match(sc.summaryMarkdown, /\| # \| Account \| Plan \|/, '必须输出紧凑 Markdown 表格摘要便于手机端直读');
  assert.equal(sc.summaryMarkdown.includes('primary.user@example.com'), false, 'Markdown 摘要严禁出现明文邮箱');

  // 红线断言：零明文邮箱、零敏感凭据字样
  for (const forbidden of [
    'primary.user@example.com',
    'suspended.backup@example.com',
    'healthy.backup@example.com',
    'reauth.backup@example.com',
    'mock-access-secret-111',
    'mock-refresh-secret-111',
    'mock-client-secret-333',
    'access_token',
    'refresh_token',
    'client_secret'
  ]) {
    assert.equal(textOut.includes(forbidden), false, `输出严禁包含敏感信息: ${forbidden}`);
  }

  // 读取 MCP App ui:// 资源
  const resList = await mcp.handleMcpJsonRpcMessage({ jsonrpc: '2.0', id: 4, method: 'resources/list' }, { accountsState });
  assert.equal(resList.result.resources[0].uri, mcp.MCP_ACCOUNTS_UI_URI);
  const resRead = await mcp.handleMcpJsonRpcMessage({
    jsonrpc: '2.0',
    id: 5,
    method: 'resources/read',
    params: { uri: mcp.MCP_ACCOUNTS_UI_URI }
  }, { accountsState });
  const html = resRead.result.contents[0].text;
  assert.match(html, /Remote Account Pool/);
  assert.equal(html.includes('primary.user@example.com'), false, 'MCP App HTML 视图严禁包含明文邮箱');
  assert.equal(html.includes('healthy.backup@example.com'), false, 'MCP App HTML 视图严禁包含备选明文邮箱');
});

test('3.2 Issue #242: 受控远程切号门禁、dryRun 预演与自动 Webhook 通知联动', async () => {
  const accountsState = buildMockAccountsState();
  const switchCalls = [];
  const webhookCalls = [];

  // 1) 未开启 allowRemoteSwitch 必须拒绝
  const denied = await mcp.executeRemoteAccountSwitch({ targetIndex: 3, confirm: true }, { accountsState });
  assert.equal(denied.ok, false);
  assert.equal(denied.code, 'REMOTE_SWITCH_DISABLED');

  // 2) 开启后未传 confirm: true 必须拒绝
  const noConfirm = await mcp.executeRemoteAccountSwitch({ targetIndex: 3 }, { accountsState, allowRemoteSwitch: true });
  assert.equal(noConfirm.ok, false);
  assert.equal(noConfirm.code, 'CONFIRMATION_REQUIRED');

  // 3) 试图切向已停用或已活跃账号必须拒绝
  const susBlocked = await mcp.executeRemoteAccountSwitch({ targetIndex: 2, confirm: true }, { accountsState, allowRemoteSwitch: true });
  assert.equal(susBlocked.ok, false);
  assert.equal(susBlocked.code, 'TARGET_SUSPENDED');
  const activeBlocked = await mcp.executeRemoteAccountSwitch({ targetIndex: 1, confirm: true }, { accountsState, allowRemoteSwitch: true });
  assert.equal(activeBlocked.ok, false);
  assert.equal(activeBlocked.code, 'ALREADY_ACTIVE');

  // 4) dryRun 预演零副作用
  const preview = await mcp.executeRemoteAccountSwitch({ targetIndex: 3, confirm: true, dryRun: true }, {
    accountsState,
    allowRemoteSwitch: true,
    switchAccount: async () => { switchCalls.push('should-not-run'); return { ok: true }; }
  });
  assert.equal(preview.ok, true);
  assert.equal(preview.dryRun, true);
  assert.equal(switchCalls.length, 0);
  assert.match(preview.reconnectGuidance, /antigravity\.google\.com/);

  // 5) 正式授权切号 + 自动 Webhook 通知联动
  const res = await mcp.handleMcpJsonRpcMessage({
    jsonrpc: '2.0',
    id: 9,
    method: 'tools/call',
    params: { name: 'request_account_switch', arguments: { targetIndex: 3, confirm: true } }
  }, {
    accountsState,
    allowRemoteSwitch: true,
    switchAccount: async (email, opts) => {
      switchCalls.push({ email, opts });
      return { ok: true, pendingRestart: true };
    },
    sendWebhookNotification: async (cfg, ev) => {
      webhookCalls.push({ cfg, ev });
      return { ok: true };
    }
  });
  assert.equal(res.result.isError, false);
  const sc = res.result.structuredContent;
  assert.equal(sc.ok, true);
  assert.equal(sc.switched, true);
  assert.equal(sc.pendingRestart, true);
  assert.equal(sc.webhookNotified, true);
  assert.equal(switchCalls.length, 1);
  assert.equal(switchCalls[0].email, 'healthy.backup@example.com');
  assert.equal(webhookCalls.length, 1);
  assert.equal(webhookCalls[0].ev.eventType, 'switch_succeeded');
  assert.equal(JSON.stringify(sc).includes('healthy.backup@example.com'), false, '切号回执必须全程掩码脱敏');
});

test('3.3 Issue #230: macOS 多级独立 Node 探测跳过损坏/旧版并精准命中 nvm/fnm 高版本', () => {
  const existing = new Set([
    '/usr/local/bin/node',
    '/opt/homebrew/bin/node',
    '/Users/tester/.nvm/versions/node',
    '/Users/tester/.nvm/versions/node/v20.11.0/bin/node',
    '/Users/tester/.nvm/versions/node/v24.14.0/bin/node'
  ]);
  const probe = macUtils.probeMacStandaloneNodePath({
    _platform: 'darwin',
    homeDir: '/Users/tester',
    execPath: '/Applications/Antigravity.app/Contents/MacOS/Antigravity',
    env: {
      PATH: '/usr/local/bin:/opt/homebrew/bin:/usr/bin'
    },
    _existsSync: (p) => existing.has(String(p).replace(/\\/g, '/')),
    _readdirSync: (dir) => {
      if (String(dir).replace(/\\/g, '/') === '/Users/tester/.nvm/versions/node') {
        return ['v20.11.0', 'v24.14.0'];
      }
      return [];
    },
    _execFileSync: (bin, args) => {
      assert.deepEqual(args, ['-v']);
      const norm = String(bin).replace(/\\/g, '/');
      if (norm === '/usr/local/bin/node') {
        const err = new Error('dyld: Library not loaded: /usr/local/opt/icu4c/lib/libicui18n.73.dylib');
        err.stderr = err.message;
        throw err;
      }
      if (norm === '/opt/homebrew/bin/node') return 'v18.19.0\n';
      if (norm === '/Users/tester/.nvm/versions/node/v24.14.0/bin/node') return 'v24.14.0\n';
      if (norm === '/Users/tester/.nvm/versions/node/v20.11.0/bin/node') return 'v20.11.0\n';
      throw new Error('ENOENT');
    }
  });

  assert.equal(probe.ok, true);
  assert.equal(probe.nodePath, '/Users/tester/.nvm/versions/node/v24.14.0/bin/node');
  assert.equal(probe.version, 'v24.14.0');
  assert.equal(probe.source, 'nvm');
  assert.equal(probe.skippedCandidates.length, 2, '应记录跳过的损坏 /usr/local/bin/node 与过旧 /opt/homebrew/bin/node');
  assert.equal(probe.skippedCandidates[0].reason, 'exec_failed');
  assert.equal(probe.skippedCandidates[1].reason, 'version_too_old');

  // 当前 execPath 本身是非 Electron 的合格 Node 时应优先直接复用
  const direct = macUtils.probeMacStandaloneNodePath({
    _platform: 'darwin',
    homeDir: '/Users/tester',
    execPath: '/Users/tester/.volta/bin/node',
    env: { PATH: '/usr/bin' },
    _existsSync: (p) => String(p).replace(/\\/g, '/') === '/Users/tester/.volta/bin/node',
    _readdirSync: () => [],
    _execFileSync: () => 'v22.14.0\n'
  });
  assert.equal(direct.ok, true);
  assert.equal(direct.source, 'current_exec');
  assert.equal(direct.nodePath, '/Users/tester/.volta/bin/node');
});

test('3.4 Issue #230: macOS codesign 清理遗留旧入口并在命中 detritus 报错时自动 xattr -cr 自愈重签', () => {
  const bundle = '/Users/tester/Applications/Antigravity (Context Meter).app';
  const staleLaunch = path.join(bundle, 'Contents', 'MacOS', 'launch');
  const activeEntry = path.join(bundle, 'Contents', 'MacOS', 'launch-antigravity-meter');
  const codeSigDir = path.join(bundle, 'Contents', '_CodeSignature');
  const files = new Set([bundle, staleLaunch, activeEntry, codeSigDir]);
  const execLog = [];
  let signAttempt = 0;

  const res = macUtils.resignMacAppBundleWithRecovery(bundle, {
    _platform: 'darwin',
    staleEntryNames: ['launch', '../evil', 'launch-antigravity-meter'],
    activeEntryName: 'launch-antigravity-meter',
    cleanCodeSignatureDir: true,
    _existsSync: (p) => files.has(p),
    _unlinkSync: (p) => { files.delete(p); },
    _rmSync: (p) => { files.delete(p); },
    _execFileSync: (bin, args) => {
      execLog.push([bin, ...args]);
      if (bin === 'codesign' && args.includes('--sign')) {
        signAttempt += 1;
        if (signAttempt === 1) {
          const err = new Error('resource fork, Finder information, or similar detritus not allowed');
          err.stderr = err.message;
          throw err;
        }
        return '';
      }
      if (bin === 'xattr') return '';
      if (bin === 'codesign' && args.includes('--verify')) return '';
      return '';
    }
  });

  assert.equal(res.ok, true);
  assert.equal(res.recovered, true);
  assert.equal(res.verified, true);
  assert.equal(files.has(staleLaunch), false, '必须安全清理遗留旧 launch 入口');
  assert.equal(files.has(activeEntry), true, '绝不得删除当前活跃入口 launch-antigravity-meter');
  assert.equal(files.has(codeSigDir), false, '必须清理旧 _CodeSignature 防止签名冲突');
  assert.ok(res.recoverySteps.includes('removed_stale_entry:launch'));
  assert.ok(res.recoverySteps.includes('removed_stale_codesignature_dir'));
  assert.ok(res.recoverySteps.includes('cleared_xattr_detritus'));
  assert.equal(signAttempt, 2, '应在 xattr -cr 清理后自动完成第二次重签并验证通过');
  assert.ok(execLog.some((cmd) => cmd[0] === 'xattr' && cmd[1] === '-cr' && cmd[2] === bundle));
});

test('3.5 Issue #242: MCP Stdio 传输层支持 Content-Length 半包/粘包、NDJSON 逐行帧、通知零回包与非法 JSON 容错', async () => {
  const { PassThrough } = require('node:stream');
  const accountsState = buildMockAccountsState();

  // 1) Content-Length 帧：故意把两条报文按半包 + 粘包拼接灌入
  const inCL = new PassThrough();
  const outCLChunks = [];
  const outCL = new PassThrough();
  outCL.on('data', (c) => outCLChunks.push(c));
  const tCL = mcp.createMcpStdioTransport({ input: inCL, output: outCL, accountsState });

  const frame = (obj) => {
    const body = JSON.stringify(obj);
    return `Content-Length: ${Buffer.byteLength(body, 'utf8')}\r\n\r\n${body}`;
  };
  const payloadCL = frame({ jsonrpc: '2.0', id: 10, method: 'ping' })
    + frame({ jsonrpc: '2.0', method: 'notifications/initialized' })
    + frame({ jsonrpc: '2.0', id: 11, method: 'resources/read', params: { uri: mcp.MCP_ACCOUNTS_UI_URI } });

  // 拆成 3 个不规则碎片模拟 TCP/pipe 半包与粘包
  inCL.write(payloadCL.slice(0, 17));
  inCL.write(payloadCL.slice(17, 69));
  inCL.write(payloadCL.slice(69));
  await tCL.flush();
  tCL.destroy();

  const rawCL = Buffer.concat(outCLChunks).toString('utf8');
  const clBodies = [];
  let cursor = 0;
  while (cursor < rawCL.length) {
    const sep = rawCL.indexOf('\r\n\r\n', cursor);
    assert.ok(sep > cursor, 'Content-Length 响应头必须规范');
    const lenM = rawCL.slice(cursor, sep).match(/Content-Length:\s*(\d+)/i);
    assert.ok(lenM);
    const len = Number(lenM[1]);
    const buf = Buffer.from(rawCL.slice(sep + 4), 'utf8');
    const bodyStr = buf.subarray(0, len).toString('utf8');
    clBodies.push(JSON.parse(bodyStr));
    cursor = sep + 4 + bodyStr.length;
  }
  assert.equal(clBodies.length, 2, 'notifications/initialized 必须零回包，其余两条各回一帧');
  assert.equal(clBodies[0].id, 10);
  assert.equal(clBodies[1].id, 11);
  assert.match(clBodies[1].result.contents[0].text, /class="qtrack"/, '升级版 MCP App 面板必须渲染可视化余量进度条');
  assert.match(clBodies[1].result.contents[0].text, /antigravity\.google\.com/, '升级版 MCP App 面板必须含 Remote Control 三步重连指引');

  // 2) NDJSON 逐行帧 + 非法 JSON 容错返回 -32700
  const inNd = new PassThrough();
  const outNdChunks = [];
  const outNd = new PassThrough();
  outNd.on('data', (c) => outNdChunks.push(c));
  const tNd = mcp.createMcpStdioTransport({ input: inNd, output: outNd, accountsState });
  inNd.write('{bad json\n{"jsonrpc":"2.0","id":21,"method":"tools/list"}\n');
  await tNd.flush();
  tNd.destroy();
  const ndLines = Buffer.concat(outNdChunks).toString('utf8').trim().split(/\r?\n/).map((l) => JSON.parse(l));
  assert.equal(ndLines.length, 2);
  assert.equal(ndLines[0].error.code, -32700, '非法 JSON 必须返回标准 -32700 解析错误');
  assert.equal(ndLines[1].id, 21);
  assert.equal(ndLines[1].result.tools.length, 2);
});

test('3.6 Issue #230: Homebrew Cellar 路径自动归一到同前缀稳定入口，版本不一致时安全保留原路径', () => {
  // 1) Apple Silicon Cellar -> /opt/homebrew/bin/node (同版本自动归一)
  const armRes = macUtils.probeMacStandaloneNodePath({
    _platform: 'darwin',
    homeDir: '/Users/tester',
    execPath: '/opt/homebrew/Cellar/node/24.14.0/bin/node',
    env: { PATH: '/usr/bin' },
    _existsSync: (p) => ['/opt/homebrew/Cellar/node/24.14.0/bin/node', '/opt/homebrew/bin/node'].includes(String(p).replace(/\\/g, '/')),
    _readdirSync: () => [],
    _execFileSync: () => 'v24.14.0\n'
  });
  assert.equal(armRes.ok, true);
  assert.equal(armRes.nodePath, '/opt/homebrew/bin/node');
  assert.equal(armRes.resolvedFromCellar, '/opt/homebrew/Cellar/node/24.14.0/bin/node');

  // 2) Intel node@22 Cellar -> /usr/local/opt/node@22/bin/node (避免命中 /usr/local/bin/node 的其他版本)
  const kegRes = macUtils.probeMacStandaloneNodePath({
    _platform: 'darwin',
    homeDir: '/Users/tester',
    execPath: '/usr/local/Cellar/node@22/22.14.0/bin/node',
    env: { PATH: '/usr/bin' },
    _existsSync: (p) => [
      '/usr/local/Cellar/node@22/22.14.0/bin/node',
      '/usr/local/opt/node@22/bin/node',
      '/usr/local/bin/node'
    ].includes(String(p).replace(/\\/g, '/')),
    _readdirSync: () => [],
    _execFileSync: (bin) => (String(bin).replace(/\\/g, '/') === '/usr/local/bin/node' ? 'v24.0.0\n' : 'v22.14.0\n')
  });
  assert.equal(kegRes.ok, true);
  assert.equal(kegRes.nodePath, '/usr/local/opt/node@22/bin/node');
  assert.equal(kegRes.resolvedFromCellar, '/usr/local/Cellar/node@22/22.14.0/bin/node');

  // 3) 稳定入口指向不同版本时绝不错误切换
  const mismatch = macUtils.preferStableMacNodeAlias('/opt/homebrew/Cellar/node/24.14.0/bin/node', 'v24.14.0', {
    _existsSync: () => true,
    _execFileSync: () => 'v22.9.0\n'
  });
  assert.equal(mismatch.nodePath, '/opt/homebrew/Cellar/node/24.14.0/bin/node');
  assert.equal(mismatch.resolvedFromCellar, null);
});

test('3.7 Issue #242: targetMaskedEmail 唯一匹配、同掩码歧义安全拦截与切号失败自动发送 switch_failed Webhook', async () => {
  // 1) 多账号共享相同掩码前缀时拒绝按 maskedEmail 模糊切换，要求改用 targetIndex
  const ambiguousState = {
    accounts: [
      { email: 'active.one@example.com', isActive: true },
      { email: 'dev.alpha@example.com', isActive: false },
      { email: 'dev.beta@example.com', isActive: false }
    ]
  };
  const sharedMask = mcp.safeMaskEmail('dev.alpha@example.com');
  assert.equal(sharedMask, mcp.safeMaskEmail('dev.beta@example.com'));
  const ambigRes = await mcp.executeRemoteAccountSwitch(
    { targetMaskedEmail: sharedMask, confirm: true },
    { accountsState: ambiguousState, allowRemoteSwitch: true }
  );
  assert.equal(ambigRes.ok, false);
  assert.equal(ambigRes.code, 'AMBIGUOUS_MASKED_TARGET');

  // 2) 唯一掩码匹配且底层切号失败时，自动推送 switch_failed 脱敏 Webhook 且不泄漏明文令牌
  const baseState = buildMockAccountsState();
  const whEvents = [];
  const failRes = await mcp.executeRemoteAccountSwitch(
    { targetMaskedEmail: mcp.safeMaskEmail('healthy.backup@example.com'), confirm: true },
    {
      accountsState: baseState,
      allowRemoteSwitch: true,
      switchAccount: async () => ({ ok: false, error: 'credential store locked ya29.mockTokenValue1234567890' }),
      sendWebhookNotification: async (_cfg, ev) => {
        whEvents.push(ev);
        return { ok: true };
      }
    }
  );
  assert.equal(failRes.ok, false);
  assert.equal(failRes.code, 'SWITCH_FAILED');
  assert.equal(failRes.webhookNotified, true);
  assert.equal(whEvents.length, 1);
  assert.equal(whEvents[0].eventType, 'switch_failed');
  assert.equal(JSON.stringify(failRes).includes('ya29.mockTokenValue'), false, '失败回执严禁泄漏 OAuth 令牌');
  assert.equal(JSON.stringify(failRes).includes('healthy.backup@example.com'), false, '失败回执严禁泄漏明文邮箱');

  // 3) get_remote_switch_status 透出脱敏 summaryMarkdown 与 soonestResetAt
  const statusRes = await mcp.handleMcpJsonRpcMessage(
    { jsonrpc: '2.0', id: 33, method: 'tools/call', params: { name: 'get_remote_switch_status', arguments: {} } },
    { accountsState: baseState, nowMs: Date.parse('2026-12-14T10:00:00Z') }
  );
  assert.equal(statusRes.result.isError, false);
  assert.ok(statusRes.result.structuredContent.soonestResetAt);
  assert.match(statusRes.result.structuredContent.summaryMarkdown, /Recommended fallback/);
});

test('3.8 Issue #230: 非可恢复 codesign 错误不盲目调用 xattr 且全失效 Node 探测安全降级', () => {
  const bundle = '/Users/tester/Applications/Antigravity (Context Meter).app';
  const calls = [];
  const failRes = macUtils.resignMacAppBundleWithRecovery(bundle, {
    _platform: 'darwin',
    _existsSync: () => true,
    _execFileSync: (bin, args) => {
      calls.push([bin, ...args]);
      const err = new Error('Permission denied');
      err.stderr = 'Permission denied';
      throw err;
    }
  });
  assert.equal(failRes.ok, false);
  assert.equal(failRes.recovered, false);
  assert.equal(failRes.verified, false);
  assert.match(failRes.error, /Permission denied/);
  assert.match(failRes.manualCmd, /xattr -cr/);
  assert.equal(calls.some((c) => c[0] === 'xattr'), false, '非 detritus 错误绝不得盲目执行 xattr 重试');

  const noNode = macUtils.probeMacStandaloneNodePath({
    _platform: 'darwin',
    homeDir: '/Users/tester',
    execPath: '/Applications/Antigravity.app/Contents/MacOS/Antigravity',
    env: { PATH: '' },
    _existsSync: (p) => String(p).replace(/\\/g, '/') === '/usr/local/bin/node',
    _readdirSync: () => { throw new Error('EACCES'); },
    _execFileSync: () => 'v16.20.2\n'
  });
  assert.equal(noNode.ok, false);
  assert.equal(noNode.nodePath, null);
  assert.equal(noNode.skippedCandidates.length, 1);
  assert.equal(noNode.skippedCandidates[0].reason, 'version_too_old');
});

test('3.9 Issue #242: MCP App HTML 面板防 XSS 转义与空账号列表稳健渲染', async () => {
  const xssState = {
    accounts: [
      {
        email: 'safe.user@example.com',
        isActive: true,
        planTier: '<script>alert("xss")</script>'
      }
    ]
  };
  const xssRead = await mcp.handleMcpJsonRpcMessage({
    jsonrpc: '2.0',
    id: 41,
    method: 'resources/read',
    params: { uri: mcp.MCP_ACCOUNTS_UI_URI }
  }, { accountsState: xssState });
  const html = xssRead.result.contents[0].text;
  assert.equal(html.includes('<script>alert("xss")</script>'), false, 'HTML 面板必须严格转义脚本标签防止 XSS');
  assert.match(html, /&lt;script&gt;alert\(&quot;xss&quot;\)&lt;\/script&gt;/);

  const emptyRead = await mcp.handleMcpJsonRpcMessage({
    jsonrpc: '2.0',
    id: 42,
    method: 'resources/read',
    params: { uri: mcp.MCP_ACCOUNTS_UI_URI }
  }, { accountsState: { accounts: [] } });
  assert.match(emptyRead.result.contents[0].text, /No registered local accounts/);
});

test('3.10 Issue #242: MCP Stdio 超大无换行帧防 OOM 拒绝与并发切号互斥拦截 (SWITCH_IN_PROGRESS)', async () => {
  const { PassThrough } = require('node:stream');
  const accountsState = buildMockAccountsState();

  // 1) NDJSON 无换行超长恶意载荷触发 maxFrameBytes 防护并清空缓冲，随后正常请求仍可继续处理
  const inStream = new PassThrough();
  const outChunks = [];
  const outStream = new PassThrough();
  outStream.on('data', (c) => outChunks.push(c));
  const transport = mcp.createMcpStdioTransport({
    input: inStream,
    output: outStream,
    accountsState,
    maxFrameBytes: 512
  });
  inStream.write('x'.repeat(700)); // 无换行且超过 512 字节
  inStream.write('\n{"jsonrpc":"2.0","id":77,"method":"ping"}\n');
  await transport.flush();
  transport.destroy();

  const lines = Buffer.concat(outChunks).toString('utf8').trim().split(/\r?\n/).map((l) => JSON.parse(l));
  assert.equal(lines.length, 2, '超限载荷应返回一条 -32600 错误，随后正常 ping 帧应恢复处理');
  assert.equal(lines[0].error.code, -32600);
  assert.match(lines[0].error.message, /maximum frame size/i);
  assert.equal(lines[1].id, 77);

  // 2) 并发切号互斥锁：第一个切号在途时，第二个并发切号必须被 SWITCH_IN_PROGRESS 拦截，结束后锁自动释放
  const sharedLock = { inFlight: false };
  let releaseFirst;
  const firstPending = new Promise((resolve) => { releaseFirst = resolve; });
  let invoked = 0;

  const p1 = mcp.executeRemoteAccountSwitch(
    { targetIndex: 3, confirm: true },
    {
      accountsState,
      allowRemoteSwitch: true,
      switchLock: sharedLock,
      switchAccount: async () => {
        invoked += 1;
        await firstPending;
        return { ok: true, pendingRestart: true };
      },
      sendWebhookNotification: async () => ({ ok: true })
    }
  );
  const p2 = mcp.executeRemoteAccountSwitch(
    { targetIndex: 3, confirm: true },
    {
      accountsState,
      allowRemoteSwitch: true,
      switchLock: sharedLock,
      switchAccount: async () => {
        invoked += 1;
        return { ok: true };
      }
    }
  );

  const r2 = await p2;
  assert.equal(r2.ok, false);
  assert.equal(r2.code, 'SWITCH_IN_PROGRESS');
  releaseFirst();
  const r1 = await p1;
  assert.equal(r1.ok, true);
  assert.equal(invoked, 1, '并发切号期间底层 switchAccount 绝不得被重复执行');
  assert.equal(sharedLock.inFlight, false, '切号结束后必须释放并发锁');
});

test('3.11 Issue #230: macOS Homebrew keg-only node@24/node@22 稳定入口自动按主版本降序探测', () => {
  const existing = new Set([
    '/opt/homebrew/opt',
    '/opt/homebrew/opt/node@20/bin/node',
    '/opt/homebrew/opt/node@22/bin/node',
    '/opt/homebrew/opt/node@24/bin/node'
  ]);
  const probe = macUtils.probeMacStandaloneNodePath({
    _platform: 'darwin',
    homeDir: '/Users/tester',
    execPath: '/Applications/Antigravity.app/Contents/MacOS/Antigravity',
    env: { PATH: '/usr/bin' },
    _existsSync: (p) => existing.has(String(p).replace(/\\/g, '/')),
    _readdirSync: (dir) => {
      if (String(dir).replace(/\\/g, '/') === '/opt/homebrew/opt') {
        return ['openssl@3', 'node@20', 'node@22', 'node@24'];
      }
      return [];
    },
    _execFileSync: (bin) => {
      const norm = String(bin).replace(/\\/g, '/');
      if (norm.includes('node@24')) return 'v24.3.0\n';
      if (norm.includes('node@22')) return 'v22.14.0\n';
      if (norm.includes('node@20')) return 'v20.18.0\n';
      throw new Error('ENOENT');
    }
  });
  assert.equal(probe.ok, true);
  assert.equal(probe.source, 'homebrew_arm64_keg');
  assert.equal(probe.nodePath, '/opt/homebrew/opt/node@24/bin/node');
  assert.equal(probe.version, 'v24.3.0');
});

test('3.12 Issue #242: MCP JSON-RPC 2.0 批量请求数组、空/超限批量拦截与空账号池 Markdown 占位行', async () => {
  const accountsState = buildMockAccountsState();

  // 1) 空批量返回 -32600
  const emptyBatch = await mcp.handleMcpJsonRpcMessage([], { accountsState });
  assert.equal(emptyBatch.error.code, -32600);

  // 2) 超过 32 条批量拒绝防放大
  const hugeBatch = Array.from({ length: 33 }, (_, i) => ({ jsonrpc: '2.0', id: i + 1, method: 'ping' }));
  const tooBig = await mcp.handleMcpJsonRpcMessage(hugeBatch, { accountsState });
  assert.equal(tooBig.error.code, -32600);

  // 3) 正常混合批量（含通知）：通知零回包，其余顺序返回
  const mixed = await mcp.handleMcpJsonRpcMessage([
    { jsonrpc: '2.0', id: 'b1', method: 'ping' },
    { jsonrpc: '2.0', method: 'notifications/initialized' },
    { jsonrpc: '2.0', id: 'b2', method: 'tools/list' }
  ], { accountsState });
  assert.ok(Array.isArray(mixed));
  assert.equal(mixed.length, 2);
  assert.equal(mixed[0].id, 'b1');
  assert.equal(mixed[1].id, 'b2');

  // 4) 全为通知的批量返回 null
  const onlyNotify = await mcp.handleMcpJsonRpcMessage([
    { jsonrpc: '2.0', method: 'notifications/initialized' }
  ], { accountsState });
  assert.equal(onlyNotify, null);

  // 5) 空账号池 summaryMarkdown 包含可读占位行
  const emptySnap = await mcp.probeAccountsQuotaReadOnly({ accountsState: { accounts: [] } });
  assert.match(emptySnap.summaryMarkdown, /No registered local accounts/);
});

test('3.13 Issue #230: macOS nvm alias/default 优先、FNM_MULTISHELL_PATH 与含空格目录稳定探测', () => {
  // 1) nvm alias/default 指向 22 时优先命中 v22.14.0（而非更高版本 v24.1.0）
  const nvmFiles = new Set([
    '/Users/tester/.nvm/alias/default',
    '/Users/tester/.nvm/versions/node',
    '/Users/tester/.nvm/versions/node/v22.14.0/bin/node',
    '/Users/tester/.nvm/versions/node/v24.1.0/bin/node'
  ]);
  const nvmPref = macUtils.probeMacStandaloneNodePath({
    _platform: 'darwin',
    homeDir: '/Users/tester',
    execPath: '/Applications/Antigravity.app/Contents/MacOS/Antigravity',
    env: { PATH: '/usr/bin' },
    _existsSync: (p) => nvmFiles.has(String(p).replace(/\\/g, '/')),
    _readdirSync: (dir) => (String(dir).replace(/\\/g, '/') === '/Users/tester/.nvm/versions/node' ? ['v22.14.0', 'v24.1.0'] : []),
    _readFileSync: () => '22\n',
    _execFileSync: (bin) => (String(bin).includes('v22.14.0') ? 'v22.14.0\n' : 'v24.1.0\n')
  });
  assert.equal(nvmPref.ok, true);
  assert.equal(nvmPref.source, 'nvm');
  assert.equal(nvmPref.nodePath, '/Users/tester/.nvm/versions/node/v22.14.0/bin/node');

  // 2) 用户主目录含空格（Application Support/fnm）与 FNM_MULTISHELL_PATH 探测
  const spacedPath = '/Users/Alice Smith/Library/Application Support/fnm/node-versions/v22.16.0/installation/bin/node';
  const fnmSpaced = macUtils.probeMacStandaloneNodePath({
    _platform: 'darwin',
    homeDir: '/Users/Alice Smith',
    execPath: '/Applications/Antigravity.app/Contents/MacOS/Antigravity',
    env: { PATH: '/usr/bin' },
    _existsSync: (p) => [
      '/Users/Alice Smith/Library/Application Support/fnm/node-versions',
      spacedPath
    ].includes(String(p).replace(/\\/g, '/')),
    _readdirSync: (dir) => (String(dir).replace(/\\/g, '/') === '/Users/Alice Smith/Library/Application Support/fnm/node-versions' ? ['v22.16.0'] : []),
    _execFileSync: (bin) => (String(bin).replace(/\\/g, '/') === spacedPath ? 'v22.16.0\n' : '')
  });
  assert.equal(fnmSpaced.ok, true);
  assert.equal(fnmSpaced.source, 'fnm');
  assert.equal(fnmSpaced.nodePath, spacedPath);

  // 3) 存在 NVM_BIN 环境变量时优先命中 nvm_env
  const nvmEnvBin = '/Users/tester/.nvm/versions/node/v22.18.0/bin/node';
  const envHit = macUtils.probeMacStandaloneNodePath({
    _platform: 'darwin',
    homeDir: '/Users/tester',
    execPath: '/Applications/Antigravity.app/Contents/MacOS/Antigravity',
    env: { PATH: '/usr/bin', NVM_BIN: '/Users/tester/.nvm/versions/node/v22.18.0/bin' },
    _existsSync: (p) => String(p).replace(/\\/g, '/') === nvmEnvBin,
    _readdirSync: () => [],
    _execFileSync: () => 'v22.18.0\n'
  });
  assert.equal(envHit.ok, true);
  assert.equal(envHit.source, 'nvm_env');
  assert.equal(envHit.nodePath, nvmEnvBin);
});

test('3.14 Issue #242: MCP 内部未捕获异常转标准脱敏 -32603 防 Stdio 挂死 + 手机端 HTML 响应式表格横滑容器', async () => {
  const { PassThrough } = require('node:stream');
  const inStream = new PassThrough();
  const outChunks = [];
  const outStream = new PassThrough();
  outStream.on('data', (c) => outChunks.push(c));

  const transport = mcp.createMcpStdioTransport({
    input: inStream,
    output: outStream,
    accountsManager: {
      async getPublicState() {
        throw new Error('backend crashed for secret.owner@example.com with ya29.secretLeakToken99999999');
      }
    }
  });
  inStream.write('{"jsonrpc":"2.0","id":91,"method":"tools/call","params":{"name":"get_accounts_quota","arguments":{}}}\n');
  inStream.write('{"jsonrpc":"2.0","id":92,"method":"ping"}\n');
  await transport.flush();
  transport.destroy();

  const lines = Buffer.concat(outChunks).toString('utf8').trim().split(/\r?\n/).map((l) => JSON.parse(l));
  assert.equal(lines.length, 2, '内部异常后必须返回标准 -32603 响应且不阻断后续帧');
  assert.equal(lines[0].id, 91);
  assert.equal(lines[0].error.code, -32603);
  assert.equal(lines[0].error.message.includes('secret.owner@example.com'), false, '-32603 错误消息严禁泄漏明文邮箱');
  assert.equal(lines[0].error.message.includes('ya29.secretLeakToken'), false, '-32603 错误消息严禁泄漏 OAuth 令牌');
  assert.equal(lines[1].id, 92);

  // 手机端窄屏 HTML 必须包含 .table-wrap 横向滚动容器
  const html = mcp.renderRemoteAccountsMcpAppHtml({ accounts: [] });
  assert.match(html, /class="table-wrap"/);
  assert.match(html, /\.table-wrap\s*\{[^}]*overflow-x:\s*auto/);
});

test('3.15 Issue #242: MCP 短邮箱脱敏零泄漏与 null/空串配额绝不误报 0%', async () => {
  const edgeState = {
    accounts: [
      {
        email: 'ab@company.org',
        isActive: true,
        planTier: 'Pro',
        quota: {
          'shared_gemini_main:5h': { remainingPct: null },
          'shared_gemini_main:7d': '',
          'shared_3p_pool:5h': null,
          'shared_3p_pool:7d': false
        }
      },
      {
        email: 'x@short.io',
        isActive: false,
        planTier: 'Ultra',
        quota: {
          'shared_gemini_main:5h': { remainingPct: 80 }
        }
      }
    ]
  };
  const snap = await mcp.probeAccountsQuotaReadOnly({ accountsState: edgeState });
  assert.equal(snap.accounts[0].quotas.gemini5hPct, null, 'null 配额绝不得被 Number(null)===0 误报为 0%');
  assert.equal(snap.accounts[0].quotas.gemini7dPct, null, '空字符串配额绝不得误报为 0%');
  assert.equal(snap.accounts[0].quotas.claude5hPct, null, 'null 池对象绝不得误报为 0%');
  assert.equal(snap.accounts[0].quotas.claude7dPct, null, 'boolean 值绝不得误报为 0%');
  assert.equal(snap.summaryMarkdown.includes('ab@company.org'), false, '2 字符短邮箱绝不得在 summaryMarkdown 明文泄漏');
  assert.equal(snap.summaryMarkdown.includes('x@short.io'), false, '1 字符短邮箱绝不得在 summaryMarkdown 明文泄漏');
  assert.equal(JSON.stringify(snap).includes('ab@company.org'), false);
  assert.equal(JSON.stringify(snap).includes('x@short.io'), false);
});

test('3.16 Issue #242 & #230: safeMaskEmail 极短/畸形输入永不返明文 + macOS manualCmd POSIX 元字符安全转义', () => {
  assert.equal(mcp.safeMaskEmail(''), '--');
  const maskedNoAt = mcp.safeMaskEmail('not-an-email');
  assert.notEqual(maskedNoAt, 'not-an-email');
  assert.ok(maskedNoAt.includes('***'));
  for (const addr of ['a@x.io', 'ab@x.io', 'a+tag@sub.example.com']) {
    const masked = mcp.safeMaskEmail(addr);
    assert.notEqual(masked, addr, `safeMaskEmail 绝不得返回明文邮箱: ${addr}`);
    assert.ok(masked.includes('*'), `safeMaskEmail 必须包含掩码星号: ${masked}`);
  }

  const trickyPath = `/Users/o'neil/$HOME/Antigravity \`v2\`.app`;
  const res = macUtils.resignMacAppBundleWithRecovery(trickyPath, {
    _platform: 'darwin',
    _existsSync: () => false
  });
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'bundle_not_found');
  assert.ok(res.manualCmd.includes(`'/Users/o'\\''neil/$HOME/Antigravity \`v2\`.app'`), `含 $/反引号/单引号的路径必须用 POSIX 单引号安全转义: ${res.manualCmd}`);
});

test('3.17 Issue #242 & #230: MCP 同分备选按高套餐档位优先排序 + macOS PATH 引号与 ~ 家目录展开', async () => {
  // 1) 同分 100% 满血备选中，优先推荐 Ultra > Pro > Free
  const tieState = {
    accounts: [
      { email: 'active.one@example.com', isActive: true, planTier: 'Pro', quota: { 'shared_gemini_main:5h': { remainingPct: 5 } } },
      { email: 'free.full@example.com', isActive: false, planTier: 'Free', quota: { 'shared_gemini_main:5h': { remainingPct: 100 } } },
      { email: 'ultra.full@example.com', isActive: false, planTier: 'Ultra 20x', quota: { 'shared_gemini_main:5h': { remainingPct: 100 } } },
      { email: 'pro.full@example.com', isActive: false, planTier: 'Pro', quota: { 'shared_gemini_main:5h': { remainingPct: 100 } } }
    ]
  };
  const snap = await mcp.probeAccountsQuotaReadOnly({ accountsState: tieState });
  assert.equal(snap.recommendedFallback.index, 3, '同分 100% 备选中必须优先推荐更高档位的 #3 Ultra 20x');

  // 1.5) get_remote_switch_status 透出活跃账号最紧缺池 lowestActivePool
  const statusRes = await mcp.getRemoteSwitchStatus({ accountsState: buildMockAccountsState(), nowMs: Date.parse('2026-12-14T10:00:00Z') });
  assert.deepEqual(statusRes.lowestActivePool, {
    pool: 'claude5h',
    remainingPct: 8,
    resetAt: '2026-12-14T12:00:00Z'
  });
  // 验证 get_remote_switch_status 支持 refresh 参数透传且 HTML 面板渲染 Lowest active pool
  let refreshObserved = false;
  const statusWithRefresh = await mcp.handleMcpJsonRpcMessage({
    jsonrpc: '2.0',
    id: 99,
    method: 'tools/call',
    params: { name: 'get_remote_switch_status', arguments: { refresh: true } }
  }, {
    accountsManager: {
      async getPublicState(opts) {
        refreshObserved = Boolean(opts?.refresh);
        return buildMockAccountsState();
      }
    }
  });
  assert.equal(refreshObserved, true, 'get_remote_switch_status 必须透传 refresh: true 参数');
  assert.equal(statusWithRefresh.result.structuredContent.lowestActivePool.pool, 'claude5h');
  const panelHtml = mcp.renderRemoteAccountsMcpAppHtml(statusWithRefresh.result.structuredContent);
  assert.match(panelHtml, /Lowest active pool: claude5h · 8%/, 'MCP App HTML 面板必须直出活跃账号最紧缺池');
  assert.match(panelHtml, /@media \(prefers-color-scheme: light\)/, 'MCP App HTML 面板必须自适应手机端浅色主题');

  // 2) macOS PATH 中包含 ~ 家目录缩写与双引号包裹目录时正确展开探测
  const voltaNode = '/Users/tester/.volta/bin/node';
  const probe = macUtils.probeMacStandaloneNodePath({
    _platform: 'darwin',
    homeDir: '/Users/tester',
    execPath: '/Applications/Antigravity.app/Contents/MacOS/Antigravity',
    env: { PATH: '"~/.volta/bin":"/usr/bin"' },
    _existsSync: (p) => String(p).replace(/\\/g, '/') === voltaNode,
    _readdirSync: () => [],
    _execFileSync: () => 'v22.15.0\n'
  });
  assert.equal(probe.ok, true);
  assert.equal(probe.source, 'env_path');
  assert.equal(probe.nodePath, voltaNode);
});

test('3.18 Issue #242: MCP Stdio 传输层遇 EPIPE 写失败或流 error 事件优雅停机不崩溃', async () => {
  const { PassThrough } = require('node:stream');
  const inStream = new PassThrough();
  const outStream = new PassThrough();
  let writeAttempts = 0;
  outStream.write = () => {
    writeAttempts += 1;
    const err = new Error('write EPIPE');
    err.code = 'EPIPE';
    throw err;
  };
  const transport = mcp.createMcpStdioTransport({
    input: inStream,
    output: outStream,
    accountsState: buildMockAccountsState()
  });
  inStream.write('{"jsonrpc":"2.0","id":1,"method":"ping"}\n{"jsonrpc":"2.0","id":2,"method":"ping"}\n');
  await transport.flush();
  assert.equal(writeAttempts, 1, '首次 EPIPE 写失败后应自动关闭传输层，不再重复写坏管道');

  // 触发 error 事件不得导致未捕获异常
  inStream.emit('error', new Error('broken input pipe'));
  outStream.emit('error', new Error('broken output pipe'));
  transport.destroy();
});

test('3.19 Issue #230: macOS Node 探测支持带 v 前缀 minVersion 与重复尾斜杠 PATH 严格去重不重复执行 -v', () => {
  const execCalls = [];
  const probe = macUtils.probeMacStandaloneNodePath({
    _platform: 'darwin',
    homeDir: '/Users/tester',
    execPath: '/Applications/Antigravity.app/Contents/MacOS/Antigravity',
    minVersion: 'v22.12.0',
    env: { PATH: '/opt/homebrew/bin/:/opt/homebrew/bin:/opt/homebrew/bin//' },
    _existsSync: (p) => String(p).replace(/\\/g, '/') === '/opt/homebrew/bin/node',
    _readdirSync: () => [],
    _execFileSync: (bin) => {
      execCalls.push(bin);
      return 'v22.10.0\n';
    }
  });
  assert.equal(probe.ok, false, 'v22.10.0 低于带 v 前缀的 minVersion v22.12.0 必须跳过');
  assert.equal(execCalls.length, 1, '重复尾斜杠 PATH 条目必须严格去重，只探测执行一次 -v');

  // 验证清理遗留入口或 _CodeSignature 遇 EACCES 时在 recoverySteps 留痕且不中断重签
  const resignRes = macUtils.resignMacAppBundleWithRecovery('/Applications/Antigravity.app', {
    _platform: 'darwin',
    staleEntryNames: ['launch'],
    cleanCodeSignatureDir: true,
    _existsSync: () => true,
    _unlinkSync: () => { throw new Error('EACCES'); },
    _rmSync: () => { throw new Error('EACCES'); },
    _execFileSync: () => ''
  });
  assert.equal(resignRes.ok, true);
  assert.ok(resignRes.recoverySteps.includes('stale_remove_failed:launch'));
  assert.ok(resignRes.recoverySteps.includes('codesignature_remove_failed'));
});

test('3.20 Issue #242: MCP Stdio 兼容 Content-Type 前置头/LF 分隔、onEnd 超限拦截与长驻会话切号状态自动闭环', async () => {
  const { PassThrough } = require('node:stream');
  const inStream = new PassThrough();
  const outStream = new PassThrough();
  const chunks = [];
  outStream.on('data', (c) => chunks.push(c.toString('utf8')));

  const transport = mcp.createMcpStdioTransport({
    input: inStream,
    output: outStream,
    maxFrameBytes: 512,
    allowRemoteSwitch: true,
    accountsState: buildMockAccountsState(),
    switchAccount: async () => ({ ok: true, pendingRestart: true }),
    sendWebhookNotification: async () => ({ ok: true })
  });

  // 1) Content-Type 前置于 Content-Length，且使用 LF (\n\n) 分隔
  const req1 = JSON.stringify({
    jsonrpc: '2.0',
    id: 101,
    method: 'tools/call',
    params: { name: 'request_account_switch', arguments: { targetIndex: 3, confirm: true } }
  });
  const frame1 = `Content-Type: application/vscode-jsonrpc; charset=utf-8\nContent-Length: ${Buffer.byteLength(req1, 'utf8')}\n\n${req1}`;
  inStream.write(frame1);

  // 2) 紧接着查询 get_remote_switch_status，应自动读到上一次脱敏切号记录
  const req2 = JSON.stringify({
    jsonrpc: '2.0',
    id: 102,
    method: 'tools/call',
    params: { name: 'get_remote_switch_status', arguments: {} }
  });
  const frame2 = `Content-Length: ${Buffer.byteLength(req2, 'utf8')}\r\n\r\n${req2}`;
  inStream.write(frame2);

  await transport.flush();
  const rawOut = chunks.join('');
  assert.ok(rawOut.includes('"id":101'), 'Content-Type 前置头 + LF 分隔帧必须被正确解析并回包');
  assert.ok(rawOut.includes('"id":102'), '后续状态查询帧必须回包');
  assert.ok(rawOut.includes('"status":"pending_restart"'), '长驻会话切号后 get_remote_switch_status 必须自动包含 lastSwitchEvent 状态闭环');
  assert.equal(rawOut.includes('healthy.backup@example.com'), false, 'lastSwitchEvent 中严禁泄漏明文邮箱');

  // 3) 尾帧无换行且超过 maxFrameBytes 时，onEnd 必须返回 -32600 拒绝而非绕过上限
  const chunks2 = [];
  const in2 = new PassThrough();
  const out2 = new PassThrough();
  out2.on('data', (c) => chunks2.push(c.toString('utf8')));
  const t2 = mcp.createMcpStdioTransport({ input: in2, output: out2, maxFrameBytes: 300 });
  in2.write(`{"jsonrpc":"2.0","id":1,"method":"ping","pad":"${'x'.repeat(360)}"}`);
  in2.end();
  await t2.flush();
  const out2Str = chunks2.join('');
  assert.ok(out2Str.includes('-32600'), 'onEnd 尾帧超过 maxFrameBytes 必须返回 -32600 防 OOM 绕过');

  transport.destroy();
  t2.destroy();
});

test('3.21 Issue #230: macOS nvm 符号别名链式解析 (default -> lts/* -> lts/jod) 防环与 sealed resource 重试自动清 _CodeSignature', () => {
  // 1) nvm alias/default -> lts/* -> lts/jod -> v22.14.0（同时有更高版本 v24.0.0，应优先命中默认别名 v22.14.0）
  const files = new Map([
    ['/Users/dev/.nvm/alias/default', 'lts/*\n'],
    ['/Users/dev/.nvm/alias/lts/*', 'lts/jod\n'],
    ['/Users/dev/.nvm/alias/lts/jod', 'v22.14.0\n']
  ]);
  const existing = new Set([
    ...files.keys(),
    '/Users/dev/.nvm/versions/node',
    '/Users/dev/.nvm/versions/node/v22.14.0/bin/node',
    '/Users/dev/.nvm/versions/node/v24.0.0/bin/node'
  ]);
  const probe = macUtils.probeMacStandaloneNodePath({
    _platform: 'darwin',
    homeDir: '/Users/dev',
    execPath: '/Applications/Antigravity.app/Contents/MacOS/Antigravity',
    env: { PATH: '' },
    _existsSync: (p) => existing.has(String(p).replace(/\\/g, '/')),
    _readdirSync: (d) => (String(d).replace(/\\/g, '/') === '/Users/dev/.nvm/versions/node' ? ['v22.14.0', 'v24.0.0'] : []),
    _readFileSync: (p) => files.get(String(p).replace(/\\/g, '/')) || '',
    _execFileSync: (bin) => (String(bin).includes('v22.14.0') ? 'v22.14.0\n' : 'v24.0.0\n')
  });
  assert.equal(probe.ok, true);
  assert.equal(probe.version, 'v22.14.0', '应通过 nvm default -> lts/* -> lts/jod 链式解析优先选中 v22.14.0');

  // 2) 首次签名命中 sealed resource 报错且未传 cleanCodeSignatureDir 时，重试前应自动清理脏 _CodeSignature 目录并留痕
  let signAttempt = 0;
  const rmCalls = [];
  const resign = macUtils.resignMacAppBundleWithRecovery('/Applications/Antigravity.app', {
    _platform: 'darwin',
    _existsSync: () => true,
    _rmSync: (p) => { rmCalls.push(String(p).replace(/\\/g, '/')); },
    _execFileSync: (bin, args) => {
      if (bin === 'codesign' && args.includes('--sign')) {
        signAttempt += 1;
        if (signAttempt === 1) {
          const e = new Error('sealed resource is missing or invalid');
          e.stderr = 'sealed resource is missing or invalid';
          throw e;
        }
      }
      return '';
    }
  });
  assert.equal(resign.ok, true);
  assert.equal(resign.recovered, true);
  assert.ok(resign.recoverySteps.includes('cleared_xattr_detritus'));
  assert.ok(resign.recoverySteps.includes('removed_stale_codesignature_dir_on_retry'));
  assert.ok(rmCalls.some((p) => p.endsWith('/Contents/_CodeSignature')), '重试路径必须自动清理脏 _CodeSignature 目录');
});

test('3.22 Issue #242: MCP switchAdvisory 告警分级、参数校验 (MISSING_TARGET/INVALID_TARGET_INDEX) 与多字节 UTF-8 字节级分帧', async () => {
  const { PassThrough } = require('node:stream');
  // 1) critical 告警：活跃账号 claude5h 仅剩 8% 且存在健康备选 #3
  const snap = await mcp.probeAccountsQuotaReadOnly({ accountsState: buildMockAccountsState() });
  assert.equal(snap.switchAdvisory.level, 'critical');
  assert.equal(snap.switchAdvisory.shouldSwitch, true);
  assert.equal(snap.switchAdvisory.recommendedTargetIndex, 3);
  const html = mcp.renderRemoteAccountsMcpAppHtml(snap);
  assert.ok(html.includes('CRITICAL'), 'MCP App HTML 面板必须渲染 critical 切号告警徽章');

  // 2) 目标参数边界校验
  const missingRes = await mcp.executeRemoteAccountSwitch(
    { confirm: true },
    { allowRemoteSwitch: true, accountsState: buildMockAccountsState() }
  );
  assert.equal(missingRes.ok, false);
  assert.equal(missingRes.code, 'MISSING_TARGET');

  const invalidIdxRes = await mcp.executeRemoteAccountSwitch(
    { targetIndex: 0, confirm: true },
    { allowRemoteSwitch: true, accountsState: buildMockAccountsState() }
  );
  assert.equal(invalidIdxRes.ok, false);
  assert.equal(invalidIdxRes.code, 'INVALID_TARGET_INDEX');

  // 3) 多字节 UTF-8（含中文与 emoji）Content-Length 严格按字节数拆粘包与半包
  const inStream = new PassThrough();
  const outStream = new PassThrough();
  const chunks = [];
  outStream.on('data', (c) => chunks.push(c.toString('utf8')));
  const transport = mcp.createMcpStdioTransport({ input: inStream, output: outStream, accountsState: buildMockAccountsState() });
  const m1 = JSON.stringify({ jsonrpc: '2.0', id: '中文-🚀-1', method: 'ping' });
  const m2 = JSON.stringify({ jsonrpc: '2.0', id: '日本語-2', method: 'ping' });
  const combined = Buffer.concat([
    Buffer.from(`Content-Length: ${Buffer.byteLength(m1, 'utf8')}\r\n\r\n`, 'ascii'),
    Buffer.from(m1, 'utf8'),
    Buffer.from(`Content-Length: ${Buffer.byteLength(m2, 'utf8')}\r\n\r\n`, 'ascii'),
    Buffer.from(m2, 'utf8')
  ]);
  // 在多字节 UTF-8 字节中间故意切开半包写入
  const splitAt = Math.floor(combined.length / 2);
  inStream.write(combined.subarray(0, splitAt));
  inStream.write(combined.subarray(splitAt));
  await transport.flush();
  const outStr = chunks.join('');
  assert.ok(outStr.includes('"id":"中文-🚀-1"'), '多字节 UTF-8 Content-Length 首帧半包重组必须精确');
  assert.ok(outStr.includes('"id":"日本語-2"'), '多字节 UTF-8 Content-Length 粘包次帧必须紧接正确解析');
  transport.destroy();
});

test('3.23 Issue #230: macOS fnm aliases/default 优先探测与 os.tmpdir 真实临时沙箱 .app 遗留清理/防越界验证', () => {
  const fs = require('node:fs');
  const os = require('node:os');

  // 1) fnm aliases/default 指向 v22.15.0，即使存在 v24.1.0 也优先命中默认别名
  const existing = new Set([
    '/Users/macdev/Library/Application Support/fnm/aliases/default',
    '/Users/macdev/Library/Application Support/fnm/node-versions',
    '/Users/macdev/Library/Application Support/fnm/node-versions/v22.15.0/installation/bin/node',
    '/Users/macdev/Library/Application Support/fnm/node-versions/v24.1.0/installation/bin/node'
  ]);
  const probe = macUtils.probeMacStandaloneNodePath({
    _platform: 'darwin',
    homeDir: '/Users/macdev',
    execPath: '/Applications/Antigravity.app/Contents/MacOS/Antigravity',
    env: { PATH: '' },
    _existsSync: (p) => existing.has(String(p).replace(/\\/g, '/')),
    _readdirSync: (d) => (String(d).replace(/\\/g, '/').endsWith('/node-versions') ? ['v22.15.0', 'v24.1.0'] : []),
    _readlinkSync: () => '/Users/macdev/Library/Application Support/fnm/node-versions/v22.15.0/installation',
    _execFileSync: (bin) => (String(bin).includes('v22.15.0') ? 'v22.15.0\n' : 'v24.1.0\n')
  });
  assert.equal(probe.ok, true);
  assert.equal(probe.version, 'v22.15.0', 'fnm aliases/default 指向的版本必须优先于更高未激活版本');

  // 2) os.tmpdir 真实临时文件系统沙箱测试（绝不触碰真实系统路径或凭据）
  const sandboxRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-macos-resign-sandbox-'));
  try {
    const appDir = path.join(sandboxRoot, 'MockAntigravity.app');
    const macOsDir = path.join(appDir, 'Contents', 'MacOS');
    const sigDir = path.join(appDir, 'Contents', '_CodeSignature');
    fs.mkdirSync(macOsDir, { recursive: true });
    fs.mkdirSync(sigDir, { recursive: true });
    const staleLaunch = path.join(macOsDir, 'launch');
    const activeElectron = path.join(macOsDir, 'Electron');
    const infoPlist = path.join(appDir, 'Contents', 'Info.plist');
    const codeRes = path.join(sigDir, 'CodeResources');
    fs.writeFileSync(staleLaunch, '#!/bin/sh\n', 'utf8');
    fs.writeFileSync(activeElectron, 'binary', 'utf8');
    fs.writeFileSync(infoPlist, '<plist></plist>', 'utf8');
    fs.writeFileSync(codeRes, '<xml/>', 'utf8');

    const res = macUtils.resignMacAppBundleWithRecovery(appDir, {
      _platform: 'darwin',
      activeEntryName: 'Electron',
      staleEntryNames: ['launch', 'Electron', '../Info.plist'],
      cleanCodeSignatureDir: true,
      _execFileSync: () => ''
    });
    assert.equal(res.ok, true);
    assert.equal(fs.existsSync(staleLaunch), false, '白名单遗留入口 launch 必须在沙箱磁盘中被真实删除');
    assert.equal(fs.existsSync(activeElectron), true, '活跃主入口 Electron 绝不可被误删');
    assert.equal(fs.existsSync(infoPlist), true, '路径穿越 ../Info.plist 必须被安全拦断不得误删');
    assert.equal(fs.existsSync(sigDir), false, '脏 _CodeSignature 目录必须在沙箱磁盘中被真实清理');
  } finally {
    fs.rmSync(sandboxRoot, { recursive: true, force: true });
  }
});

test('3.24 Issue #242: MCP 远程切号抛出异常时自动推送脱敏 switch_failed Webhook 并记录 lastSwitchEvent 状态', async () => {
  const webhookCalls = [];
  const switchEvents = [];
  const res = await mcp.executeRemoteAccountSwitch(
    { targetIndex: 3, confirm: true },
    {
      allowRemoteSwitch: true,
      accountsState: buildMockAccountsState(),
      switchAccount: async () => {
        throw new Error('EBUSY locked by primary.user@example.com with token ya29.secret_token_9876543210');
      },
      sendWebhookNotification: async (cfg, payload) => {
        webhookCalls.push(payload);
        return { ok: true };
      },
      onSwitchEvent: (ev) => switchEvents.push(ev)
    }
  );
  assert.equal(res.ok, false);
  assert.equal(res.code, 'SWITCH_EXCEPTION');
  assert.equal(res.webhookNotified, true, '切号抛出异常时必须同步推送 switch_failed Webhook 通知');
  assert.equal(webhookCalls.length, 1);
  assert.equal(webhookCalls[0].eventType, 'switch_failed');
  assert.equal(res.error.includes('ya29.secret_token_9876543210'), false, '异常错误文本严禁泄漏明文 OAuth 令牌');
  assert.equal(switchEvents.length, 1);
  assert.equal(switchEvents[0].status, 'exception');

  const status = await mcp.getRemoteSwitchStatus({
    accountsState: buildMockAccountsState(),
    lastSwitchEvent: switchEvents[0]
  });
  assert.equal(status.lastSwitchEvent.status, 'exception');
  assert.equal(status.lastSwitchEvent.webhookNotified, true);
  assert.equal(JSON.stringify(status).includes('ya29.secret_token_9876543210'), false);
});

test('3.25 Issue #230: macOS inspectMacAsarIntegrity 在 os.tmpdir 沙箱中安全拦截不可解码 bplist00 并支持 plutil XML 转码识别', () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const sandboxRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-macos-plist-sandbox-'));
  try {
    const appDir = path.join(sandboxRoot, 'BinaryPlist.app');
    const contentsDir = path.join(appDir, 'Contents');
    fs.mkdirSync(contentsDir, { recursive: true });
    const plistPath = path.join(contentsDir, 'Info.plist');
    fs.writeFileSync(plistPath, 'bplist00\x00\x01mockbinaryplist', 'utf8');

    // 1) plutil 不可用或转码失败时，即使 codesign 返回 unsigned 也绝不可误放行 safe
    const unknownRes = macUtils.inspectMacAsarIntegrity(appDir, {
      _platform: 'darwin',
      _execFileSync: (bin) => {
        if (bin === 'plutil') throw new Error('ENOENT');
        return 'code object is not signed at all';
      }
    });
    assert.equal(unknownRes.plistFormat, 'binary');
    assert.equal(unknownRes.hasAsarIntegrity, null, '无法解码的 bplist00 必须置 hasAsarIntegrity=null 防误判');
    assert.equal(unknownRes.patchRisk, 'unknown_signature', '不可解码二进制 plist 严禁误放行 safe');
    assert.equal(unknownRes.recommendedEntry, 'node cli.js watch');

    // 2) plutil 成功转为 XML 且含 ElectronAsarIntegrity 时精准识别 blocked_integrity
    const decodedRes = macUtils.inspectMacAsarIntegrity(appDir, {
      _platform: 'darwin',
      _execFileSync: (bin) => {
        if (bin === 'plutil') {
          return '<?xml version="1.0"?><plist version="1.0"><dict><key>ElectronAsarIntegrity</key><dict><key>algorithm</key><string>SHA256</string></dict></dict></plist>';
        }
        return 'TeamIdentifier=EQHXZ8M8AV\nAuthority=Developer ID Application';
      }
    });
    assert.equal(decodedRes.plistFormat, 'binary');
    assert.equal(decodedRes.hasAsarIntegrity, true);
    assert.equal(decodedRes.integrityAlgorithm, 'SHA256');
    assert.equal(decodedRes.patchRisk, 'blocked_integrity');
  } finally {
    fs.rmSync(sandboxRoot, { recursive: true, force: true });
  }
});

test('3.26 Issue #242: MCP JSON-RPC 2.0 对非法 params / arguments 严格返回 -32602 Invalid params', async () => {
  const r1 = await mcp.handleMcpJsonRpcMessage({
    jsonrpc: '2.0',
    id: 1,
    method: 'resources/read',
    params: {}
  });
  assert.equal(r1.error.code, -32602);

  const r2 = await mcp.handleMcpJsonRpcMessage({
    jsonrpc: '2.0',
    id: 2,
    method: 'tools/call',
    params: { name: 'get_accounts_quota', arguments: ['not-an-object'] }
  });
  assert.equal(r2.error.code, -32602);

  const r3 = await mcp.handleMcpJsonRpcMessage({
    jsonrpc: '2.0',
    id: 3,
    method: 'tools/call',
    params: { name: '' }
  });
  assert.equal(r3.error.code, -32602);
});

test('3.27 Issue #230: resignMacAppBundleIfNeeded 在 os.tmpdir 含 $ 沙箱目录中对 manualCmd 做 POSIX 单引号转义并完成重签校验', () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const sandboxRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-macos-ifneeded-'));
  try {
    const appDir = path.join(sandboxRoot, 'My$App.app');
    fs.mkdirSync(path.join(appDir, 'Contents'), { recursive: true });
    const mockIntegrity = {
      isMacAppBundle: true,
      appBundlePath: appDir,
      signatureStatus: 'signed',
      teamIdentifier: 'TEAM123456'
    };

    // 1) 首次校验已有效时跳过重签
    const validRes = macUtils.resignMacAppBundleIfNeeded(appDir, mockIntegrity, {
      _platform: 'darwin',
      _execFileSync: () => ''
    });
    assert.equal(validRes.ok, true);
    assert.equal(validRes.attempted, false);
    assert.equal(validRes.alreadyValid, true);

    // 2) 签名失效后执行 ad-hoc 重签与校验，且 manualCmd 必须采用单引号防 $App 被 shell 展开
    let verifyCalls = 0;
    const resignRes = macUtils.resignMacAppBundleIfNeeded(appDir, mockIntegrity, {
      _platform: 'darwin',
      _execFileSync: (bin, args) => {
        if (bin === 'codesign' && args.includes('--verify')) {
          verifyCalls += 1;
          if (verifyCalls === 1) throw new Error('a sealed resource is missing or invalid');
        }
        return '';
      }
    });
    assert.equal(resignRes.ok, true);
    assert.equal(resignRes.attempted, true);
    assert.equal(resignRes.signatureStatus, 'adhoc');
    assert.ok(resignRes.manualCmd.includes(`'${appDir}'`), '含 $ 字符的路径在 manualCmd 中必须使用 POSIX 单引号安全转义');
  } finally {
    fs.rmSync(sandboxRoot, { recursive: true, force: true });
  }
});

test('3.28 Issue #242: MCP JSON-RPC 2.0 保留 falsy 合法 id (0/"")、Content-Length:0 后自动恢复及未刷新配额标 unknown', async () => {
  const { PassThrough } = require('node:stream');
  // 1) id=0 与 id="" 均属于合法请求 ID，不可误判为通知或覆盖成 null
  const rZero = await mcp.handleMcpJsonRpcMessage({ jsonrpc: '2.0', id: 0, method: 'ping' });
  assert.equal(rZero.id, 0);
  const rEmpty = await mcp.handleMcpJsonRpcMessage({ jsonrpc: '2.0', id: '', method: 'ping' });
  assert.equal(rEmpty.id, '');

  // 2) Content-Length: 0 空体帧返回 -32700 后不得卡死后续正常帧解析
  const inStream = new PassThrough();
  const outStream = new PassThrough();
  const chunks = [];
  outStream.on('data', (c) => chunks.push(c.toString('utf8')));
  const transport = mcp.createMcpStdioTransport({ input: inStream, output: outStream });
  const okReq = JSON.stringify({ jsonrpc: '2.0', id: 77, method: 'ping' });
  inStream.write(`Content-Length: 0\r\n\r\nContent-Length: ${Buffer.byteLength(okReq, 'utf8')}\r\n\r\n${okReq}`);
  await transport.flush();
  const out = chunks.join('');
  assert.ok(out.includes('-32700'), 'Content-Length: 0 空体应返回标准 -32700 解析错误');
  assert.ok(out.includes('"id":77'), '空体帧之后紧随的正常帧必须被顺畅解析并回包');
  transport.destroy();

  // 3) 活跃账号配额尚未刷新（全 null）时 switchAdvisory.level 必须为 unknown 而非误报 healthy
  const unrefreshed = await mcp.probeAccountsQuotaReadOnly({
    accountsState: {
      accounts: [{ email: 'fresh.import@example.com', isActive: true, planTier: 'Pro', quota: {} }]
    }
  });
  assert.equal(unrefreshed.lowestActivePool, null);
  assert.equal(unrefreshed.switchAdvisory.level, 'unknown');
  assert.equal(unrefreshed.switchAdvisory.shouldSwitch, false);
});

test('3.29 Issue #230: os.tmpdir 沙箱验证 Mach-O 原子写盘防损坏零残留与 macOS language_server 精确进程识别', () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const sandboxRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-macos-macho-sandbox-'));
  try {
    const targetBin = path.join(sandboxRoot, 'language_server');
    const origContent = Buffer.from('original-safe-binary');
    fs.writeFileSync(targetBin, origContent);

    // 1) 损坏的非 Mach-O 数据必须拒绝写入且原文件不受损、不留 .tmp_* 垃圾
    assert.throws(() => {
      macUtils.atomicWriteMachOBinarySync(targetBin, Buffer.from('not-a-macho'), { skipCodesign: true });
    }, /Mach-O/);
    assert.deepEqual(fs.readFileSync(targetBin), origContent);
    assert.equal(fs.readdirSync(sandboxRoot).some((n) => n.includes('.tmp_')), false);

    // 2) 构造最小合法 64-bit Mach-O buffer (MH_MAGIC_64 + 1 个空 LC_SEGMENT_64) 执行原子替换
    const machoBuf = Buffer.alloc(32 + 72, 0);
    machoBuf.writeUInt32LE(macUtils.MH_MAGIC_64, 0);
    machoBuf.writeUInt32LE(macUtils.CPU_TYPE_ARM64, 4);
    machoBuf.writeUInt32LE(1, 16); // ncmds = 1
    machoBuf.writeUInt32LE(72, 20); // sizeofcmds = 72
    machoBuf.writeUInt32LE(macUtils.LC_SEGMENT_64, 32);
    machoBuf.writeUInt32LE(72, 36);
    machoBuf.write('__DATA', 40, 'ascii');
    const writeRes = macUtils.atomicWriteMachOBinarySync(targetBin, machoBuf, { skipCodesign: true });
    assert.equal(writeRes.signatureMode, 'unchanged');
    assert.equal(fs.readFileSync(targetBin).length, machoBuf.length);
    assert.equal(fs.readdirSync(sandboxRoot).some((n) => n.includes('.tmp_')), false, '原子替换成功后不得残留任何 .tmp_* 临时文件');

    // 3) parsePsOutput 与 isExactMacLanguageServerProcess 精准识别不误伤第三方进程
    const psOut = [
      '  412 Mon Dec 14 10:00:00 2026 /Applications/Antigravity.app/Contents/Resources/app/extensions/antigravity/bin/language_server_darwin_arm64',
      '  998 Mon Dec 14 10:01:00 2026 /usr/local/bin/other_language_server'
    ].join('\n');
    const procs = macUtils.parsePsOutput(psOut);
    assert.equal(procs.length, 2);
    assert.equal(macUtils.isExactMacLanguageServerProcess(procs[0].path), true);
    assert.equal(macUtils.isExactMacLanguageServerProcess(procs[1].path), false, '严禁按宽泛进程名误判第三方 language_server');
  } finally {
    fs.rmSync(sandboxRoot, { recursive: true, force: true });
  }
});

test('3.30 Issue #242: MCP 支持 resources/templates/list 标准握手查询且 Markdown 表格自动转义管道符 |', async () => {
  const tplRes = await mcp.handleMcpJsonRpcMessage({
    jsonrpc: '2.0',
    id: 42,
    method: 'resources/templates/list'
  });
  assert.equal(tplRes.id, 42);
  assert.deepEqual(tplRes.result, { resourceTemplates: [] });

  const snap = await mcp.probeAccountsQuotaReadOnly({
    accountsState: {
      accounts: [{
        email: 'pipe.user@example.com',
        isActive: true,
        planTier: 'Pro | Team',
        quota: { 'shared_gemini_main:5h': { remainingPct: 80 } }
      }]
    }
  });
  assert.ok(snap.summaryMarkdown.includes('Pro \\| Team'), 'Markdown 表格单元格中的竖线 | 必须转义为 \\| 防止破坏列对齐');
});

test('3.31 Issue #230: macOS 自定义 ASDF_DATA_DIR/MISE_DATA_DIR 探测与 parseMachO64 畸形头拦截及 __rodata 映射', () => {
  // 1) 自定义 MISE_DATA_DIR 支持 ~ 展开并优先命中
  const probe = macUtils.probeMacStandaloneNodePath({
    _platform: 'darwin',
    homeDir: '/Users/dev',
    execPath: '/Applications/Antigravity.app/Contents/MacOS/Antigravity',
    env: { PATH: '', MISE_DATA_DIR: '~/custom-mise' },
    _existsSync: (p) => String(p).replace(/\\/g, '/') === '/Users/dev/custom-mise/shims/node',
    _readdirSync: () => [],
    _execFileSync: () => 'v22.16.0\n'
  });
  assert.equal(probe.ok, true);
  assert.equal(probe.source, 'mise');
  assert.equal(probe.nodePath, '/Users/dev/custom-mise/shims/node');

  // 2) parseMachO64 严格拒收 Fat Universal、越界 segment 与非法 cmdsize
  const fatBuf = Buffer.alloc(64, 0);
  fatBuf.writeUInt32LE(macUtils.FAT_MAGIC, 0);
  assert.equal(macUtils.parseMachO64(fatBuf), null, 'Fat Universal 二进制必须被 parseMachO64 拒收');

  const badCmdBuf = Buffer.alloc(64, 0);
  badCmdBuf.writeUInt32LE(macUtils.MH_MAGIC_64, 0);
  badCmdBuf.writeUInt32LE(1, 16);
  badCmdBuf.writeUInt32LE(16, 20);
  badCmdBuf.writeUInt32LE(macUtils.LC_UUID, 32);
  badCmdBuf.writeUInt32LE(6, 36); // 非法 cmdsize (<8 且非 4 字节对齐)
  assert.equal(macUtils.parseMachO64(badCmdBuf), null, '畸形 cmdsize 必须返回 null');

  // 3) 合法 64-bit Mach-O 含 __rodata 节区：验证 getMachODataSearchRanges 与 VA <-> fileOffset 双向映射
  const segCmdSize = 72 + 80;
  const totalLen = 32 + segCmdSize + 64;
  const roBuf = Buffer.alloc(totalLen, 0);
  roBuf.writeUInt32LE(macUtils.MH_MAGIC_64, 0);
  roBuf.writeUInt32LE(macUtils.CPU_TYPE_ARM64, 4);
  roBuf.writeUInt32LE(1, 16);
  roBuf.writeUInt32LE(segCmdSize, 20);
  roBuf.writeUInt32LE(macUtils.LC_SEGMENT_64, 32);
  roBuf.writeUInt32LE(segCmdSize, 36);
  roBuf.write('__TEXT', 40, 'ascii');
  roBuf.writeBigUInt64LE(0x100000000n, 56); // vmaddr
  roBuf.writeBigUInt64LE(BigInt(totalLen), 64); // vmsize
  roBuf.writeBigUInt64LE(0n, 72); // fileoff
  roBuf.writeBigUInt64LE(BigInt(totalLen), 80); // filesize
  roBuf.writeUInt32LE(1, 96); // nsects = 1
  const sectStart = 32 + 72;
  const dataOff = 32 + segCmdSize;
  roBuf.write('__rodata', sectStart, 'ascii');
  roBuf.write('__TEXT', sectStart + 16, 'ascii');
  roBuf.writeBigUInt64LE(0x100000000n + BigInt(dataOff), sectStart + 32); // addr
  roBuf.writeBigUInt64LE(48n, sectStart + 40); // size
  roBuf.writeUInt32LE(dataOff, sectStart + 48); // offset
  const parsed = macUtils.parseMachO64(roBuf);
  assert.ok(parsed);
  assert.equal(parsed.arch, 'arm64');
  assert.equal(parsed.fileOffsetToVA(dataOff + 10), 0x100000000n + BigInt(dataOff + 10));
  assert.equal(parsed.vaToFileOffset(0x100000000n + BigInt(dataOff + 10)), dataOff + 10);
  const ranges = macUtils.getMachODataSearchRanges(roBuf);
  assert.deepEqual(ranges, [{ start: dataOff, end: dataOff + 48 }]);
});

test('3.32 Issue #242: os.tmpdir 沙箱文件数据源端到端驱动 MCP Stdio 握手/查询/切号/无障碍 HTML 闭环', async () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const { PassThrough } = require('node:stream');
  const sandboxDir = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-mcp-sandbox-'));
  try {
    const dbPath = path.join(sandboxDir, 'mock-accounts.json');
    fs.writeFileSync(dbPath, JSON.stringify(buildMockAccountsState(), null, 2), 'utf8');

    const sandboxManager = {
      async getPublicState() {
        return JSON.parse(fs.readFileSync(dbPath, 'utf8'));
      },
      async switchAccount(email) {
        const cur = JSON.parse(fs.readFileSync(dbPath, 'utf8'));
        for (const a of cur.accounts) {
          a.pendingRestartTarget = (a.email === email);
        }
        fs.writeFileSync(dbPath, JSON.stringify(cur, null, 2), 'utf8');
        return { ok: true, pendingRestart: true };
      }
    };

    const inStream = new PassThrough();
    const outStream = new PassThrough();
    const outLines = [];
    outStream.on('data', (c) => outLines.push(c.toString('utf8')));

    const transport = mcp.createMcpStdioTransport({
      input: inStream,
      output: outStream,
      allowRemoteSwitch: true,
      accountsManager: sandboxManager,
      sendWebhookNotification: async () => ({ ok: true })
    });

    const sendLine = (obj) => inStream.write(`${JSON.stringify(obj)}\n`);
    sendLine({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
    sendLine({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'request_account_switch', arguments: { targetIndex: 3, confirm: true } } });
    sendLine({ jsonrpc: '2.0', id: 3, method: 'resources/read', params: { uri: mcp.MCP_ACCOUNTS_UI_URI } });
    await transport.flush();
    transport.destroy();

    const fullOut = outLines.join('');
    assert.ok(fullOut.includes('"id":1') && fullOut.includes('"id":2') && fullOut.includes('"id":3'));
    assert.ok(fullOut.includes('role=\\"progressbar\\"'), 'MCP App HTML 配额条必须包含 role="progressbar" 无障碍语义');
    assert.ok(fullOut.includes('role=\\"region\\"') && fullOut.includes('tabindex=\\"0\\"'), 'MCP App HTML 表格横滑容器必须可键盘聚焦');
    assert.ok(fullOut.includes('PENDING_RESTART'), '沙箱切号后 HTML 面板必须立刻反映 PENDING_RESTART 状态');
    assert.equal(fullOut.includes('healthy.backup@example.com'), false, '全链路 Stdio 输出严禁出现明文邮箱');

    const persisted = JSON.parse(fs.readFileSync(dbPath, 'utf8'));
    assert.equal(persisted.accounts[2].pendingRestartTarget, true, '沙箱 JSON 必须完成受控切号落盘');
  } finally {
    fs.rmSync(sandboxDir, { recursive: true, force: true });
  }
});

test('3.33 Issue #230: os.tmpdir 沙箱验证 atomicWriteMachOBinaryAsync 与 resignMachOFileSync/Async 临时 plist 零残留', async () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const sandboxRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-macos-async-macho-'));
  try {
    const targetBin = path.join(sandboxRoot, 'language_server_async');
    const machoBuf = Buffer.alloc(32 + 72, 0);
    machoBuf.writeUInt32LE(macUtils.MH_MAGIC_64, 0);
    machoBuf.writeUInt32LE(macUtils.CPU_TYPE_ARM64, 4);
    machoBuf.writeUInt32LE(1, 16);
    machoBuf.writeUInt32LE(72, 20);
    machoBuf.writeUInt32LE(macUtils.LC_SEGMENT_64, 32);
    machoBuf.writeUInt32LE(72, 36);
    machoBuf.write('__DATA', 40, 'ascii');

    // 1) 异步合法写盘成功且零 .tmp_ 残留
    const wRes = await macUtils.atomicWriteMachOBinaryAsync(targetBin, machoBuf, { skipCodesign: true });
    assert.equal(wRes.signatureMode, 'unchanged');
    assert.equal(fs.existsSync(targetBin), true);
    assert.equal(fs.readdirSync(sandboxRoot).some((f) => f.includes('.tmp_')), false);

    // 2) resignMachOFileSync 保留 entitlements 并在签名失败时自动清掉临时 ag-ent-*.plist
    const capturedEntPaths = [];
    assert.throws(() => {
      macUtils.resignMachOFileSync(targetBin, targetBin, {
        _execFileSync: (bin, args) => {
          if (args.includes('-d')) {
            return '<?xml version="1.0"?><plist version="1.0"><dict><key>com.apple.security.cs.allow-jit</key><true/></dict></plist>';
          }
          const entIdx = args.indexOf('--entitlements');
          if (entIdx >= 0) capturedEntPaths.push(args[entIdx + 1]);
          throw new Error('simulated codesign failure');
        }
      });
    }, /simulated codesign failure/);
    assert.equal(capturedEntPaths.length, 1);
    assert.equal(fs.existsSync(capturedEntPaths[0]), false, 'resignMachOFileSync 失败后 finally 必须彻底删除临时 entitlements plist');

    // 3) resignMachOFileAsync 成功保留 entitlements 并清理临时 plist
    const asyncEntPaths = [];
    const asyncRes = await macUtils.resignMachOFileAsync(targetBin, targetBin, {
      _execFile: (bin, args, opts, cb) => {
        if (args.includes('-d')) {
          return cb(null, '<?xml version="1.0"?><plist version="1.0"><dict/></plist>', '');
        }
        const entIdx = args.indexOf('--entitlements');
        if (entIdx >= 0) asyncEntPaths.push(args[entIdx + 1]);
        cb(null, '', '');
      }
    });
    assert.equal(asyncRes.ok, true);
    assert.equal(asyncRes.entitlementsPreserved, true);
    assert.equal(asyncEntPaths.length, 1);
    assert.equal(fs.existsSync(asyncEntPaths[0]), false, 'resignMachOFileAsync 完成后 finally 必须彻底删除临时 entitlements plist');
  } finally {
    fs.rmSync(sandboxRoot, { recursive: true, force: true });
  }
});

test('3.34 Issue #242 & #230: MCP 同综合分优先避开局部 0% 耗尽池账号 + macOS NVM_DIR/VOLTA_HOME 引号与 ~ 展开探测', async () => {
  // 1) 两个备选均分同为 50%，#2 的 5H 池已 0% 耗尽，#3 均衡为 50%/50%，必须优先推荐 #3
  const snap = await mcp.probeAccountsQuotaReadOnly({
    accountsState: {
      accounts: [
        { email: 'active@example.com', isActive: true, planTier: 'Pro', quota: { 'shared_gemini_main:5h': { remainingPct: 5 } } },
        { email: 'depleted5h@example.com', isActive: false, planTier: 'Ultra', quota: { 'shared_gemini_main:5h': { remainingPct: 0 }, 'shared_gemini_main:7d': { remainingPct: 100 } } },
        { email: 'balanced@example.com', isActive: false, planTier: 'Pro', quota: { 'shared_gemini_main:5h': { remainingPct: 50 }, 'shared_gemini_main:7d': { remainingPct: 50 } } }
      ]
    }
  });
  assert.equal(snap.recommendedFallback.index, 3, '同综合分时必须优先推荐最低单池余量更高 (50% vs 0%) 的均衡账号，避开 5H 耗尽号');

  // 2) macOS NVM_DIR 带双引号与 ~ 前缀、VOLTA_HOME 带单引号与 ~ 前缀均正常展开探测
  const nvmProbe = macUtils.probeMacStandaloneNodePath({
    _platform: 'darwin',
    homeDir: '/Users/dev',
    execPath: '/Applications/Antigravity.app/Contents/MacOS/Antigravity',
    env: { PATH: '', NVM_DIR: '"~/custom-nvm"' },
    _existsSync: (p) => ['/Users/dev/custom-nvm/versions/node', '/Users/dev/custom-nvm/versions/node/v22.14.0/bin/node'].includes(String(p).replace(/\\/g, '/')),
    _readdirSync: () => ['v22.14.0'],
    _execFileSync: () => 'v22.14.0\n'
  });
  assert.equal(nvmProbe.ok, true);
  assert.equal(nvmProbe.source, 'nvm');
  assert.equal(nvmProbe.nodePath, '/Users/dev/custom-nvm/versions/node/v22.14.0/bin/node');

  const voltaProbe = macUtils.probeMacStandaloneNodePath({
    _platform: 'darwin',
    homeDir: '/Users/dev',
    execPath: '/Applications/Antigravity.app/Contents/MacOS/Antigravity',
    env: { PATH: '', VOLTA_HOME: "'~/.volta-alt'" },
    _existsSync: (p) => String(p).replace(/\\/g, '/') === '/Users/dev/.volta-alt/bin/node',
    _readdirSync: () => [],
    _execFileSync: () => 'v22.15.0\n'
  });
  assert.equal(voltaProbe.ok, true);
  assert.equal(voltaProbe.source, 'volta');
  assert.equal(voltaProbe.nodePath, '/Users/dev/.volta-alt/bin/node');
});

test('3.35 Issue #242 & #230: MCP initialize 版本协商与 UTF-8 BOM Stdio 兼容 + macOS resign .app 尾斜杠归一', async () => {
  const { PassThrough } = require('node:stream');
  // 1) initialize 协商支持 2025-03-26，未知版本回退 2024-11-05
  const init2025 = await mcp.handleMcpJsonRpcMessage({
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: { protocolVersion: '2025-03-26' }
  });
  assert.equal(init2025.result.protocolVersion, '2025-03-26');
  const initUnknown = await mcp.handleMcpJsonRpcMessage({
    jsonrpc: '2.0',
    id: 2,
    method: 'initialize',
    params: { protocolVersion: '2099-01-01' }
  });
  assert.equal(initUnknown.result.protocolVersion, mcp.MCP_PROTOCOL_VERSION);

  // 2) Stdio 首部携带 UTF-8 BOM (0xEF 0xBB 0xBF) 仍能无损解析 NDJSON 帧
  const inStream = new PassThrough();
  const outStream = new PassThrough();
  const chunks = [];
  outStream.on('data', (c) => chunks.push(c.toString('utf8')));
  const transport = mcp.createMcpStdioTransport({ input: inStream, output: outStream });
  inStream.write(Buffer.concat([
    Buffer.from([0xef, 0xbb, 0xbf]),
    Buffer.from('{"jsonrpc":"2.0","id":88,"method":"ping"}\n', 'utf8')
  ]));
  await transport.flush();
  transport.destroy();
  assert.ok(chunks.join('').includes('"id":88'), '带 UTF-8 BOM 前导的 Stdio 帧必须自动剥离 BOM 并正常回包');

  // 3) resignMacAppBundleWithRecovery 自动剥离 .app/ 多余尾斜杠避免 codesign 报 bundle format unrecognized
  const seenSignArgs = [];
  const res = macUtils.resignMacAppBundleWithRecovery('/Applications/Antigravity.app///', {
    _platform: 'darwin',
    _existsSync: () => true,
    _execFileSync: (bin, args) => {
      if (bin === 'codesign') seenSignArgs.push(args);
      return '';
    }
  });
  assert.equal(res.ok, true);
  assert.equal(res.appBundlePath, '/Applications/Antigravity.app');
  assert.equal(seenSignArgs[0][seenSignArgs[0].length - 1], '/Applications/Antigravity.app', '传给 codesign 的 .app 路径不得携带多余尾斜杠');
  assert.ok(res.manualCmd.includes('"/Applications/Antigravity.app"'));
});

test('3.36 Issue #242 & #230: MCP 拦截布尔 targetIndex 混淆 + soonestResetAt 优先追踪已消耗池 + macOS resignIfNeeded 尾斜杠归一', async () => {
  // 1) targetIndex: true 不得经 Number(true)===1 误放行成账号 #1
  const boolRes = await mcp.executeRemoteAccountSwitch(
    { targetIndex: true, confirm: true },
    { allowRemoteSwitch: true, accountsState: buildMockAccountsState() }
  );
  assert.equal(boolRes.ok, false);
  assert.equal(boolRes.code, 'INVALID_TARGET_INDEX');

  // 2) soonestResetAt 优先报告已消耗 (<100%) 池的最早重置时间，避免被 100% 满血池的更早重置时间遮蔽
  const baseNow = Date.parse('2026-12-14T10:00:00Z');
  const snap = await mcp.probeAccountsQuotaReadOnly({
    nowMs: baseNow,
    accountsState: {
      accounts: [
        {
          email: 'full100@example.com',
          isActive: false,
          planTier: 'Pro',
          quota: { 'shared_gemini_main:5h': { remainingPct: 100, resetAt: '2026-12-14T11:00:00Z' } }
        },
        {
          email: 'used20@example.com',
          isActive: true,
          planTier: 'Pro',
          quota: { 'shared_3p_pool:5h': { remainingPct: 20, resetAt: '2026-12-14T13:00:00Z' } }
        }
      ]
    }
  });
  assert.equal(snap.soonestResetAt.pool, 'claude5h', '应优先报告已消耗池 (20%) 的重置时间而非 100% 满血池');
  assert.equal(snap.soonestResetAt.resetAt, '2026-12-14T13:00:00Z');

  // 3) resignMacAppBundleIfNeeded 对带尾斜杠的 macIntegrity.appBundlePath 同样归一去尾斜杠
  const seenArgs = [];
  const res = macUtils.resignMacAppBundleIfNeeded('/Applications/Antigravity.app/', {
    isMacAppBundle: true,
    appBundlePath: '/Applications/Antigravity.app///',
    signatureStatus: 'adhoc'
  }, {
    _platform: 'darwin',
    _execFileSync: (bin, args) => {
      seenArgs.push(args);
      return '';
    }
  });
  assert.equal(res.ok, true);
  assert.equal(res.appBundlePath, '/Applications/Antigravity.app');
  assert.equal(seenArgs[0][seenArgs[0].length - 1], '/Applications/Antigravity.app');
});

test('3.37 Issue #242 & #230: MCP 热切直连指引与 HTML Soonest Reset 展示 + macOS nvm 循环别名防死锁与 Cellar 尾斜杠归一', async () => {
  // 1) MCP 热切 (pendingRestart: false) 返回直接重连指引而非重启提示
  const hotRes = await mcp.executeRemoteAccountSwitch(
    { targetIndex: 3, confirm: true },
    {
      allowRemoteSwitch: true,
      accountsState: buildMockAccountsState(),
      switchAccount: async () => ({ ok: true, pendingRestart: false }),
      sendWebhookNotification: async () => ({ ok: true })
    }
  );
  assert.equal(hotRes.ok, true);
  assert.equal(hotRes.pendingRestart, false);
  assert.ok(hotRes.reconnectGuidance.includes('Desktop is now using'), '热切成功应给出直接重连指引而非要求重启');

  // 2) HTML 面板顶部展示 Soonest pool reset 信息行
  const snap = await mcp.probeAccountsQuotaReadOnly({
    nowMs: Date.parse('2026-12-14T10:00:00Z'),
    accountsState: buildMockAccountsState()
  });
  const html = mcp.renderRemoteAccountsMcpAppHtml(snap);
  assert.ok(html.includes('Soonest pool reset:'), 'MCP App HTML 顶部状态卡必须展示 Soonest pool reset');

  // 3) macOS nvm 循环别名 (default -> loopA -> default) 不死循环且稳健降级命中最高版本 v24.2.0
  const loopFiles = new Map([
    ['/Users/dev/.nvm/alias/default', 'loopA\n'],
    ['/Users/dev/.nvm/alias/loopA', 'default\n']
  ]);
  const existing = new Set([
    ...loopFiles.keys(),
    '/Users/dev/.nvm/versions/node',
    '/Users/dev/.nvm/versions/node/v22.10.0/bin/node',
    '/Users/dev/.nvm/versions/node/v24.2.0/bin/node'
  ]);
  const loopProbe = macUtils.probeMacStandaloneNodePath({
    _platform: 'darwin',
    homeDir: '/Users/dev',
    execPath: '/Applications/Antigravity.app/Contents/MacOS/Antigravity',
    env: { PATH: '' },
    _existsSync: (p) => existing.has(String(p).replace(/\\/g, '/')),
    _readdirSync: (d) => (String(d).replace(/\\/g, '/').endsWith('/versions/node') ? ['v22.10.0', 'v24.2.0'] : []),
    _readFileSync: (p) => loopFiles.get(String(p).replace(/\\/g, '/')) || '',
    _execFileSync: (bin) => (String(bin).includes('v24.2.0') ? 'v24.2.0\n' : 'v22.10.0\n')
  });
  assert.equal(loopProbe.ok, true);
  assert.equal(loopProbe.version, 'v24.2.0', 'nvm 符号循环别名必须安全终止递归并降级选择最高版本');

  // 4) preferStableMacNodeAlias 自动剥离尾斜杠后仍正确归一 Cellar 路径
  const aliasRes = macUtils.preferStableMacNodeAlias('/opt/homebrew/Cellar/node@22/22.14.0/bin/node/', 'v22.14.0', {
    _existsSync: (p) => String(p).replace(/\\/g, '/') === '/opt/homebrew/opt/node@22/bin/node',
    _execFileSync: () => 'v22.14.0\n'
  });
  assert.equal(aliasRes.nodePath, '/opt/homebrew/opt/node@22/bin/node');
});
