'use strict';

/**
 * Issue #242 手机端 Remote Control 多账号切换联动收官全链路单测：
 * 1. sidecars/panel/mcp-entry.mjs 从 settings.json 动态感知 remoteControlMcpEnabled / remoteControlAllowSwitch，
 *    保持与既有环境变量/CLI 参数 100% 兼容、测试态绝不误读真实宿主目录、关闭后立即恢复零工具保活；
 * 2. lib/meter-mcp.js 新增第 4 个受控工具 launch_account_remote_control：
 *    权限门禁、dryRun 预览、AG_METER_TEST_MODE 安全拦截、注入 launchCliFn 真实隔离启动 + Webhook 脱敏推送、
 *    三槽位 OAuth 隔离目录落盘 + detached 无弹窗参数校验、并发互斥锁与零明文隐私/Token 泄漏断言；
 * 3. ui://antigravity-context-viewer/accounts HTML 视图与 buildRemoteReconnectGuidance 双模式指引闭环。
 */

process.env.AG_METER_TEST_MODE = '1';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { PassThrough } = require('node:stream');
const { pathToFileURL } = require('node:url');

const ROOT = path.resolve(__dirname, '..');
const mcp = require(path.join(ROOT, 'lib', 'meter-mcp.js'));
const accountsMod = require(path.join(ROOT, 'lib', 'meter-accounts.js'));
const webhookMod = require(path.join(ROOT, 'lib', 'meter-webhook.js'));

const MCP_ENTRY_URL = pathToFileURL(path.join(ROOT, 'sidecars', 'panel', 'mcp-entry.mjs')).href;

function makeSandboxDir(prefix = 'ag-issue242-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function buildMockAccountsState(webhookUrl = 'http://127.0.0.1:1/unused') {
  return {
    autoSwitchEnabled: true,
    webhookEnabled: true,
    webhookNotification: {
      enabled: true,
      provider: 'generic',
      url: webhookUrl,
      events: {
        switchSucceeded: true,
        switchFailed: true,
        quotaLow: true
      }
    },
    accounts: [
      {
        email: 'primary.owner@gmail.com',
        isActive: true,
        planTier: 'Pro',
        access_token: 'ya29.primary_secret_token_99999999',
        refresh_token: '1//primary_refresh_secret_99999999',
        quota: {
          'shared_gemini_main:5h': { remainingPct: 10, resetAt: '2026-12-24T12:00:00Z' },
          'shared_gemini_main:7d': { remainingPct: 35, resetAt: '2026-12-30T00:00:00Z' },
          'shared_3p_pool:5h': { remainingPct: 15, resetAt: '2026-12-24T12:00:00Z' }
        }
      },
      {
        email: 'backup.alpha@gmail.com',
        isActive: false,
        planTier: 'Ultra',
        access_token: 'ya29.backup_alpha_secret_12345678',
        refresh_token: '1//backup_alpha_refresh_12345678',
        client_secret: 'GOCSPX-backup_secret_client_999',
        quota: {
          'shared_gemini_main:5h': { remainingPct: 96, resetAt: '2026-12-24T15:00:00Z' },
          'shared_gemini_main:7d': { remainingPct: 90, resetAt: '2026-12-31T00:00:00Z' },
          'shared_3p_pool:5h': { remainingPct: 92, resetAt: '2026-12-24T15:00:00Z' }
        }
      },
      {
        email: 'suspended.acc@gmail.com',
        isActive: false,
        suspended: true,
        planTier: 'Pro',
        quota: { 'shared_gemini_main:5h': { remainingPct: 100 } }
      },
      {
        email: 'reauth.acc@gmail.com',
        isActive: false,
        authInvalid: true,
        planTier: 'Free',
        quota: { 'shared_gemini_main:5h': { remainingPct: 100 } }
      }
    ]
  };
}

function parseContentLengthFrames(rawText) {
  const frames = [];
  const rawBuf = Buffer.from(rawText, 'utf8');
  let offset = 0;
  while (offset < rawBuf.length) {
    const sep = rawBuf.indexOf('\r\n\r\n', offset, 'ascii');
    if (sep === -1) break;
    const header = rawBuf.subarray(offset, sep).toString('ascii');
    const match = header.match(/Content-Length:\s*(\d+)/i);
    assert.ok(match, `应包含规范 Content-Length 头: ${header}`);
    const bodyLen = Number(match[1]);
    const bodyStart = sep + 4;
    const bodyEnd = bodyStart + bodyLen;
    frames.push(JSON.parse(rawBuf.subarray(bodyStart, bodyEnd).toString('utf8')));
    offset = bodyEnd;
  }
  return frames;
}

function encodeContentLengthFrame(obj) {
  const body = JSON.stringify(obj);
  return `Content-Length: ${Buffer.byteLength(body, 'utf8')}\r\n\r\n${body}`;
}

test('Issue #242-1: mcp-entry.mjs 测试态隔离防护与环境变量/CLI 优先级完全兼容', async (t) => {
  const entryMod = await import(MCP_ENTRY_URL);
  const sandbox = makeSandboxDir('ag-i242-env-');
  t.after(() => {
    entryMod.clearRemoteControlSettingsCache();
    fs.rmSync(sandbox, { recursive: true, force: true });
  });

  const settingsPath = path.join(sandbox, 'settings.json');
  fs.writeFileSync(settingsPath, JSON.stringify({
    remoteControlMcpEnabled: true,
    remoteControlAllowSwitch: true
  }), 'utf8');

  // 1) 测试态下未传 stateDir / AG_METER_STATE_DIR 时，绝不误读宿主本机真实 settings.json
  assert.equal(entryMod.resolveRemoteSettingsStateDir({}, {}), null);
  assert.equal(entryMod.isRemoteControlMcpEnabled({}, ['node', 'mcp-entry.mjs']), false);
  assert.equal(entryMod.isRemoteSwitchAllowed({}, ['node', 'mcp-entry.mjs']), false);

  // 2) 显式环境变量 AG_METER_REMOTE_MCP=0 / false 强制关闭，覆盖 settings.json 中的 true
  assert.equal(
    entryMod.isRemoteControlMcpEnabled({ AG_METER_REMOTE_MCP: '0', AG_METER_STATE_DIR: sandbox }, []),
    false
  );
  assert.equal(
    entryMod.isRemoteControlMcpEnabled({ AG_METER_REMOTE_MCP: 'false', AG_METER_STATE_DIR: sandbox }, []),
    false
  );
  assert.equal(
    entryMod.isRemoteSwitchAllowed({ AG_METER_ALLOW_REMOTE_SWITCH: 'false', AG_METER_STATE_DIR: sandbox }, []),
    false
  );

  // 3) 显式环境变量 AG_METER_REMOTE_MCP=1 / --remote-control 强制开启，覆盖 settings.json 中的 false
  fs.writeFileSync(settingsPath, JSON.stringify({
    remoteControlMcpEnabled: false,
    remoteControlAllowSwitch: false
  }), 'utf8');
  assert.equal(
    entryMod.isRemoteControlMcpEnabled({ AG_METER_REMOTE_MCP: '1', AG_METER_STATE_DIR: sandbox }, []),
    true
  );
  assert.equal(
    entryMod.isRemoteControlMcpEnabled({ AG_METER_STATE_DIR: sandbox }, ['node', 'mcp-entry.mjs', '--remote-control']),
    true
  );
  assert.equal(
    entryMod.isRemoteSwitchAllowed({ AG_METER_ALLOW_REMOTE_SWITCH: 'true', AG_METER_STATE_DIR: sandbox }, []),
    true
  );

  // 4) 兼容 uiPreferences 嵌套配置读取
  fs.writeFileSync(settingsPath, JSON.stringify({
    uiPreferences: {
      remoteControlMcpEnabled: true,
      remoteControlAllowSwitch: true
    }
  }), 'utf8');
  assert.equal(entryMod.isRemoteControlMcpEnabled({}, [], { stateDir: sandbox }), true);
  assert.equal(entryMod.isRemoteSwitchAllowed({}, [], { stateDir: sandbox }), true);
});

test('Issue #242-2: mcp-entry.mjs 动态感知 settings.json 开关实时暴露工具/资源/提示词，关闭后立即恢复零工具保活', async (t) => {
  const entryMod = await import(MCP_ENTRY_URL);
  const sandbox = makeSandboxDir('ag-i242-dynamic-');
  t.after(() => {
    entryMod.clearRemoteControlSettingsCache();
    fs.rmSync(sandbox, { recursive: true, force: true });
  });

  const settingsPath = path.join(sandbox, 'settings.json');
  const accountsState = buildMockAccountsState();
  const inStream = new PassThrough();
  const outStream = new PassThrough();
  const chunks = [];
  outStream.on('data', (c) => chunks.push(c.toString('utf8')));

  const transport = entryMod.createMcpEntryTransport({
    input: inStream,
    output: outStream,
    env: { AG_METER_STATE_DIR: sandbox },
    argv: ['node', 'mcp-entry.mjs'],
    accountsState
  });
  t.after(() => transport.destroy());

  const sendAndReadBatch = async (messages) => {
    chunks.length = 0;
    for (const msg of messages) {
      inStream.write(encodeContentLengthFrame(msg));
    }
    await transport.flush();
    return parseContentLengthFrames(chunks.join(''));
  };

  // 阶段 1：settings.json 尚未创建 -> 默认零工具保活，initialize 仅声明 tools: {}
  const phase1 = await sendAndReadBatch([
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25' } },
    { jsonrpc: '2.0', id: 2, method: 'tools/list' },
    { jsonrpc: '2.0', id: 3, method: 'resources/list' },
    { jsonrpc: '2.0', id: 4, method: 'prompts/list' }
  ]);
  assert.deepEqual(phase1[0].result.capabilities, { tools: {} });
  assert.deepEqual(phase1[1].result.tools, []);
  assert.deepEqual(phase1[2].result.resources, []);
  assert.deepEqual(phase1[3].result.prompts, []);

  // 阶段 2：在 settings.json 开启 remoteControlMcpEnabled: true（默认只读未开切号）
  fs.writeFileSync(settingsPath, JSON.stringify({
    remoteControlMcpEnabled: true,
    remoteControlAllowSwitch: false
  }), 'utf8');
  const phase2 = await sendAndReadBatch([
    { jsonrpc: '2.0', id: 11, method: 'initialize', params: { protocolVersion: '2025-11-25' } },
    { jsonrpc: '2.0', id: 12, method: 'tools/list' },
    { jsonrpc: '2.0', id: 13, method: 'resources/list' },
    { jsonrpc: '2.0', id: 14, method: 'prompts/list' }
  ]);
  assert.ok(phase2[0].result.capabilities.tools, '开启态 initialize 必须声明 tools 能力');
  assert.ok(phase2[0].result.capabilities.resources, '开启态 initialize 必须声明 resources 能力');
  assert.ok(phase2[0].result.capabilities.prompts, '开启态 initialize 必须声明 prompts 能力');
  assert.deepEqual(
    phase2[1].result.tools.map((tool) => tool.name),
    ['get_accounts_quota', 'get_remote_switch_status'],
    '仅开 MCP 未开切号时只暴露 2 个只读工具'
  );
  assert.equal(phase2[2].result.resources[0].uri, mcp.MCP_ACCOUNTS_UI_URI);
  assert.equal(phase2[3].result.prompts.length, 2);

  // 阶段 3：在 settings.json 追加开启 remoteControlAllowSwitch: true -> 立即动态暴露 5 个工具
  fs.writeFileSync(settingsPath, JSON.stringify({
    remoteControlMcpEnabled: true,
    remoteControlAllowSwitch: true
  }, null, 2), 'utf8');
  const phase3 = await sendAndReadBatch([
    { jsonrpc: '2.0', id: 21, method: 'tools/list' }
  ]);
  assert.deepEqual(
    phase3[0].result.tools.map((tool) => tool.name),
    [
      'get_accounts_quota',
      'get_remote_switch_status',
      'request_account_switch',
      'launch_account_remote_control',
      'stop_account_remote_control'
    ],
    '开启 remoteControlAllowSwitch 后必须暴露完整 5 个工具'
  );

  // 阶段 4：关闭 remoteControlMcpEnabled: false -> 立即恢复零工具保活，且清掉只读缓存
  fs.writeFileSync(settingsPath, JSON.stringify({
    remoteControlMcpEnabled: false,
    remoteControlAllowSwitch: false
  }), 'utf8');
  const phase4 = await sendAndReadBatch([
    { jsonrpc: '2.0', id: 31, method: 'initialize', params: { protocolVersion: '2025-11-25' } },
    { jsonrpc: '2.0', id: 32, method: 'tools/list' },
    { jsonrpc: '2.0', id: 33, method: 'resources/list' },
    { jsonrpc: '2.0', id: 34, method: 'prompts/list' }
  ]);
  assert.deepEqual(phase4[0].result.capabilities, { tools: {} });
  assert.deepEqual(phase4[1].result.tools, []);
  assert.deepEqual(phase4[2].result.resources, []);
  assert.deepEqual(phase4[3].result.prompts, []);
  assert.ok(transport.getReadCacheStats().invalidations >= 1, '动态切换开关时应失效只读缓存');

  // 校验直接调用 handleMcpJsonRpcMessage 开启态降级也声明 { tools: {}, resources: {}, prompts: {} }
  const fallbackInit = entryMod.handleMcpJsonRpcMessage(
    { jsonrpc: '2.0', id: 41, method: 'initialize', params: { protocolVersion: '2025-11-25' } },
    { enableRemoteControl: true }
  );
  assert.deepEqual(fallbackInit.result.capabilities, { tools: {}, resources: {}, prompts: {} });

  // 校验 settings.json mtimeMs/size + 2000ms TTL 轻量缓存：窗内零重复解析，超窗自动重读
  entryMod.clearRemoteControlSettingsCache();
  fs.writeFileSync(settingsPath, JSON.stringify({ remoteControlMcpEnabled: true, remoteControlAllowSwitch: false }), 'utf8');
  let fakeNow = 10_000;
  const cached1 = entryMod.readRemoteControlSettingsFlags({}, { stateDir: sandbox, now: () => fakeNow });
  fakeNow = 11_500;
  const cached2 = entryMod.readRemoteControlSettingsFlags({}, { stateDir: sandbox, now: () => fakeNow });
  assert.equal(cached1, cached2, '2000ms TTL 且文件未变更时应直接命中缓存对象引用，避免重复磁盘解析');
  fakeNow = 12_500;
  const cached3 = entryMod.readRemoteControlSettingsFlags({}, { stateDir: sandbox, now: () => fakeNow });
  assert.notEqual(cached1, cached3, '超过 2000ms TTL 后应刷新缓存读取');
  assert.equal(cached3.remoteControlMcpEnabled, true);
});

test('Issue #242-3: launch_account_remote_control 未授权拦截、测试态防真实拉起与非法入参防护', async () => {
  const accountsState = buildMockAccountsState();

  // 1) 未开启 allowRemoteSwitch 时工具不可见且直接调用被拒绝
  const roTools = mcp.getMcpToolDefinitions({ allowRemoteSwitch: false });
  assert.equal(roTools.some((tool) => tool.name === 'launch_account_remote_control'), false);
  const denied = await mcp.executeLaunchAccountRemoteControl(
    { targetIndex: 2, confirm: true },
    { accountsState, allowRemoteSwitch: false }
  );
  assert.equal(denied.ok, false);
  assert.equal(denied.code, 'REMOTE_SWITCH_DISABLED');

  // 2) 开启 allowRemoteSwitch 后校验第 4 个工具 Schema 契约
  const rwTools = mcp.getMcpToolDefinitions({ allowRemoteSwitch: true });
  const launchTool = rwTools.find((tool) => tool.name === 'launch_account_remote_control');
  assert.ok(launchTool, 'allowRemoteSwitch=true 时必须暴露 launch_account_remote_control');
  assert.equal(launchTool.annotations.readOnlyHint, false);
  assert.deepEqual(launchTool.inputSchema.required, ['confirm']);
  assert.equal(launchTool.inputSchema.additionalProperties, false);
  assert.deepEqual(
    Object.keys(launchTool.inputSchema.properties).sort(),
    ['confirm', 'dryRun', 'restart', 'targetIndex', 'targetMaskedEmail', 'workspacePath']
  );

  // 3) 缺少 confirm: true 必须拒绝
  const noConfirm = await mcp.executeLaunchAccountRemoteControl(
    { targetIndex: 2, confirm: false },
    { accountsState, allowRemoteSwitch: true }
  );
  assert.equal(noConfirm.ok, false);
  assert.equal(noConfirm.code, 'CONFIRMATION_REQUIRED');

  // 4) 停用账号、失效账号、非法 workspacePath 均拒绝
  const suspendedRes = await mcp.executeLaunchAccountRemoteControl(
    { targetIndex: 3, confirm: true },
    { accountsState, allowRemoteSwitch: true }
  );
  assert.equal(suspendedRes.ok, false);
  assert.equal(suspendedRes.code, 'TARGET_SUSPENDED');

  const authInvalidRes = await mcp.executeLaunchAccountRemoteControl(
    { targetIndex: 4, confirm: true },
    { accountsState, allowRemoteSwitch: true }
  );
  assert.equal(authInvalidRes.ok, false);
  assert.equal(authInvalidRes.code, 'TARGET_AUTH_INVALID');

  const badWs = await mcp.executeLaunchAccountRemoteControl(
    { targetIndex: 2, confirm: true, workspacePath: '/tmp/evil\nrm -rf' },
    { accountsState, allowRemoteSwitch: true }
  );
  assert.equal(badWs.ok, false);
  assert.equal(badWs.code, 'INVALID_WORKSPACE_PATH');

  // 5) AG_METER_TEST_MODE=1 且未注入 launchCliFn 时必须安全拦截，绝不拉起外部进程
  const blocked = await mcp.executeLaunchAccountRemoteControl(
    { targetIndex: 2, confirm: true },
    { accountsState, allowRemoteSwitch: true }
  );
  assert.equal(blocked.ok, false);
  assert.equal(blocked.code, 'BLOCKED_IN_TEST_MODE');
  assert.equal(blocked.blockedInTestMode, true);
  assert.equal(JSON.stringify(blocked).includes('backup.alpha@gmail.com'), false, '拦截响应严禁泄露明文邮箱');
});

test('Issue #242-4: launch_account_remote_control dryRun 预览、注入 launchCliFn 真实隔离启动 + 本地 Webhook 严格脱敏推送', async (t) => {
  webhookMod.resetWebhookCooldownForTest();
  const receivedWebhookBodies = [];
  const webhookServer = http.createServer((req, res) => {
    const bodyChunks = [];
    req.on('data', (c) => bodyChunks.push(c));
    req.on('end', () => {
      receivedWebhookBodies.push(Buffer.concat(bodyChunks).toString('utf8'));
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{"ok":true}');
    });
  });
  await new Promise((resolve) => webhookServer.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => webhookServer.close(resolve)));

  const webhookPort = webhookServer.address().port;
  const webhookUrl = `http://127.0.0.1:${webhookPort}/hook`;
  const accountsState = buildMockAccountsState(webhookUrl);
  const launchCalls = [];
  const switchEvents = [];

  // 1) dryRun 预览零副作用（不调 launchCliFn、不发 Webhook）
  const dryRes = await mcp.handleMcpJsonRpcMessage(
    {
      jsonrpc: '2.0',
      id: 101,
      method: 'tools/call',
      params: {
        name: 'launch_account_remote_control',
        arguments: {
          targetMaskedEmail: mcp.safeMaskEmail('backup.alpha@gmail.com'),
          confirm: true,
          dryRun: true
        }
      }
    },
    {
      accountsState,
      allowRemoteSwitch: true,
      launchCliFn: async (payload) => {
        launchCalls.push(payload);
        return { ok: true, pid: 9999 };
      }
    }
  );
  assert.equal(dryRes.result.isError, false);
  const drySc = dryRes.result.structuredContent;
  assert.equal(drySc.ok, true);
  assert.equal(drySc.dryRun, true);
  assert.equal(drySc.desktopRestartRequired, false);
  assert.equal(drySc.targetIndex, 2);
  assert.equal(drySc.targetMaskedEmail, 'ba***@gmail.com');
  assert.match(drySc.profileName, /^rc-profile-2-[a-f0-9]{8}$/);
  assert.ok(drySc.reconnectGuidance.includes('without restarting desktop'));
  assert.ok(drySc.reconnectGuidance.includes('antigravity.google.com'));
  assert.equal(launchCalls.length, 0, 'dryRun 严禁触发真实启动');
  assert.equal(receivedWebhookBodies.length, 0, 'dryRun 严禁发送 Webhook');

  // 2) 真实注入 launchCliFn 启动 + 端到端通过 meter-webhook.js 推送至本地回环 Webhook
  const sandboxWs = makeSandboxDir('ag-i242-ws-');
  t.after(() => fs.rmSync(sandboxWs, { recursive: true, force: true }));

  const execRes = await mcp.handleMcpJsonRpcMessage(
    {
      jsonrpc: '2.0',
      id: 102,
      method: 'tools/call',
      params: {
        name: 'launch_account_remote_control',
        arguments: {
          targetIndex: 2,
          confirm: true,
          workspacePath: sandboxWs
        }
      }
    },
    {
      accountsState,
      allowRemoteSwitch: true,
      onSwitchEvent: (ev) => switchEvents.push(ev),
      launchCliFn: async (payload) => {
        launchCalls.push(payload);
        return {
          ok: true,
          launched: true,
          pid: 42424,
          isolatedDir: path.join(sandboxWs, 'secret-should-not-leak')
        };
      }
    }
  );
  assert.equal(execRes.result.isError, false);
  const sc = execRes.result.structuredContent;
  const serializedResp = JSON.stringify(execRes);
  assert.equal(sc.ok, true);
  assert.equal(sc.launched, true);
  assert.equal(sc.desktopRestartRequired, false);
  assert.equal(sc.pid, 42424);
  assert.equal(sc.webhookNotified, true);
  assert.equal(sc.targetMaskedEmail, 'ba***@gmail.com');
  assert.equal(launchCalls.length, 1);
  assert.equal(launchCalls[0].email, 'backup.alpha@gmail.com');
  assert.equal(launchCalls[0].detached, true);
  assert.equal(launchCalls[0].windowsHide, true);
  assert.equal(launchCalls[0].workspacePath, path.resolve(sandboxWs));

  // 验证本地 Webhook 收到脱敏中文重连推送
  assert.equal(receivedWebhookBodies.length, 1, '启动成功后应自动发送 1 条 Webhook 推送');
  const webhookBodyRaw = receivedWebhookBodies[0];
  const webhookJson = JSON.parse(webhookBodyRaw);
  assert.equal(webhookJson.event, 'switch_succeeded');
  assert.equal(webhookJson.toAccount, 'ba***@gmail.com');
  assert.ok(
    webhookJson.reason.includes('ba***@gmail.com') && webhookJson.reason.includes('antigravity.google.com'),
    `Webhook 通知内容应告知脱敏账号与手机端重连网址，实得: ${webhookJson.reason}`
  );

  // 终极零泄漏红线断言：MCP 响应、Webhook 报文、事件回调均不得包含明文邮箱/OAuth Token/本机路径
  const combinedAudit = `${serializedResp}\n${webhookBodyRaw}\n${JSON.stringify(switchEvents)}`;
  for (const forbidden of [
    'primary.owner@gmail.com',
    'backup.alpha@gmail.com',
    'suspended.acc@gmail.com',
    'reauth.acc@gmail.com',
    'ya29.primary_secret_token_99999999',
    'ya29.backup_alpha_secret_12345678',
    '1//primary_refresh_secret_99999999',
    '1//backup_alpha_refresh_12345678',
    'GOCSPX-backup_secret_client_999',
    'secret-should-not-leak'
  ]) {
    assert.equal(combinedAudit.includes(forbidden), false, `全链路输出严禁泄漏敏感信息: ${forbidden}`);
  }

  // 3) 并发互斥锁：在途启动未结束时拦截并发二次拉起
  const sharedLock = { inFlight: false };
  let releaseFirst;
  const firstGate = new Promise((resolve) => { releaseFirst = resolve; });
  const p1 = mcp.executeLaunchAccountRemoteControl(
    { targetIndex: 2, confirm: true },
    {
      accountsState,
      allowRemoteSwitch: true,
      launchLock: sharedLock,
      sendWebhookNotification: async () => ({ ok: true }),
      launchCliFn: async () => {
        await firstGate;
        return { ok: true, pid: 50001 };
      }
    }
  );
  const p2 = mcp.executeLaunchAccountRemoteControl(
    { targetIndex: 2, confirm: true },
    {
      accountsState,
      allowRemoteSwitch: true,
      launchLock: sharedLock,
      launchCliFn: async () => ({ ok: true, pid: 50002 })
    }
  );
  const r2 = await p2;
  assert.equal(r2.ok, false);
  assert.equal(r2.code, 'LAUNCH_IN_PROGRESS');
  releaseFirst();
  const r1 = await p1;
  assert.equal(r1.ok, true);
  assert.equal(sharedLock.inFlight, false, '启动结束后必须释放并发锁');
});

test('Issue #242-5: launchIsolatedRemoteControlProcess 沙箱准备三槽位 OAuth 隔离目录并 detached 无弹窗启动 agy --app_data_dir', async (t) => {
  const sandbox = makeSandboxDir('ag-i242-iso-');
  t.after(() => fs.rmSync(sandbox, { recursive: true, force: true }));

  const fakeHome = path.join(sandbox, 'home');
  const fakeStateDir = path.join(sandbox, 'state');
  const fakeWorkspace = path.join(sandbox, 'workspace');
  const fakeCliBin = path.join(sandbox, process.platform === 'win32' ? 'agy.exe' : 'agy');
  fs.mkdirSync(fakeHome, { recursive: true });
  fs.mkdirSync(fakeStateDir, { recursive: true });
  fs.mkdirSync(fakeWorkspace, { recursive: true });
  fs.writeFileSync(fakeCliBin, 'mock-cli-binary', 'utf8');

  const mgr = accountsMod.createAccountsManager({
    stateDir: fakeStateDir,
    pluginSettingsDir: fakeStateDir,
    agDir: fakeStateDir
  });
  mgr.addAccountWithCredential({
    email: 'isolated.worker@gmail.com',
    name: 'Isolated Worker',
    accessToken: 'ya29.mock_isolated_access_token_888',
    refreshToken: '1//mock_isolated_refresh_token_888'
  });

  const spawnedCalls = [];
  let unrefCalled = false;
  const res = await mcp.launchIsolatedRemoteControlProcess('isolated.worker@gmail.com', {
    cliPath: fakeCliBin,
    workspacePath: fakeWorkspace,
    stateDir: fakeStateDir,
    homeDir: fakeHome,
    env: {
      PATH: '',
      JETSKI_OAUTH_TOKEN: 'ya29.must_be_stripped_before_spawn'
    },
    _spawn: (bin, args, opts) => {
      spawnedCalls.push({ bin, args, opts });
      return {
        pid: 61234,
        unref() { unrefCalled = true; }
      };
    }
  });

  assert.equal(res.ok, true);
  assert.equal(res.launched, true);
  assert.equal(res.isolated, true);
  assert.equal(res.pid, 61234);
  assert.equal(unrefCalled, true, 'detached 子进程必须调用 unref() 脱离宿主事件循环');
  assert.equal(spawnedCalls.length, 1);

  const call = spawnedCalls[0];
  assert.equal(call.bin, fakeCliBin);
  assert.ok(
    call.args.some((a) => a.startsWith('--app_data_dir=antigravity-cli/profiles/isolated_worker_gmail_com')),
    `应携带原生相对隔离目录参数，实得: ${JSON.stringify(call.args)}`
  );
  assert.ok(call.args.includes('remote-control'));
  assert.equal(call.opts.detached, true);
  assert.equal(call.opts.stdio, 'ignore');
  assert.equal(call.opts.windowsHide, true);
  assert.equal(call.opts.env.AGY_CLI_FORCE_FILE_TOKEN_STORAGE, '1');
  assert.equal(call.opts.env.JETSKI_OAUTH_TOKEN, undefined, '隔离启动环境变量绝不得残留明文 JETSKI_OAUTH_TOKEN');

  // 校验三槽位 OAuth 凭据文件与 keyring 禁用标记已真实落盘于隔离目录
  const isolatedDir = call.opts.env.JETSKI_APP_DATA_DIR;
  assert.ok(isolatedDir && isolatedDir.startsWith(fakeHome));
  for (const fname of [
    'antigravity-oauth-token',
    'antigravity-unified-oauth-token',
    'jetski-standalone-oauth-token',
    'keyring-marker-disabled'
  ]) {
    assert.equal(fs.existsSync(path.join(isolatedDir, fname)), true, `隔离目录应包含 ${fname}`);
  }
});

test('Issue #242-6: MCP App HTML 双模式指引、buildRemoteReconnectGuidance 与 mcp-entry Stdio 全链路闭环', async (t) => {
  const entryMod = await import(MCP_ENTRY_URL);
  const sandbox = makeSandboxDir('ag-i242-e2e-');
  t.after(() => {
    entryMod.clearRemoteControlSettingsCache();
    fs.rmSync(sandbox, { recursive: true, force: true });
  });

  fs.writeFileSync(path.join(sandbox, 'settings.json'), JSON.stringify({
    remoteControlMcpEnabled: true,
    remoteControlAllowSwitch: true
  }), 'utf8');

  const accountsState = buildMockAccountsState();
  const webhookEvents = [];

  // 1) buildRemoteReconnectGuidance 双模式文案校验
  const isoGuide = mcp.buildRemoteReconnectGuidance('ba***@gmail.com', {
    mode: 'isolated_remote_control',
    pendingRestart: false,
    runtimeEnv: mcp.detectRemoteHostRuntime({ platform: 'win32', env: {} })
  });
  assert.ok(isoGuide.includes('without restarting desktop') && isoGuide.includes('antigravity.google.com'));

  const stagedGuide = mcp.buildRemoteReconnectGuidance('ba***@gmail.com', {
    pendingRestart: true,
    runtimeEnv: mcp.detectRemoteHostRuntime({ platform: 'win32', env: {} })
  });
  assert.ok(stagedGuide.includes('launch_account_remote_control'), '待重启指引应提示可选免重启隔离模式');

  // 2) 通过 mcp-entry.mjs Stdio 端到端读取 HTML 视图并调用 launch_account_remote_control
  const inStream = new PassThrough();
  const outStream = new PassThrough();
  const outChunks = [];
  outStream.on('data', (c) => outChunks.push(c.toString('utf8')));

  const transport = entryMod.createMcpEntryTransport({
    input: inStream,
    output: outStream,
    env: { AG_METER_STATE_DIR: sandbox },
    argv: ['node', 'mcp-entry.mjs'],
    accountsState,
    launchCliFn: async () => ({ ok: true, pid: 70707 }),
    sendWebhookNotification: async (_cfg, ev) => {
      webhookEvents.push(ev);
      return { ok: true };
    }
  });
  t.after(() => transport.destroy());

  inStream.write(encodeContentLengthFrame({
    jsonrpc: '2.0',
    id: 1,
    method: 'resources/read',
    params: { uri: mcp.MCP_ACCOUNTS_UI_URI }
  }));
  inStream.write(encodeContentLengthFrame({
    jsonrpc: '2.0',
    id: 2,
    method: 'tools/call',
    params: {
      name: 'launch_account_remote_control',
      arguments: { targetIndex: 2, confirm: true }
    }
  }));
  await transport.flush();

  const rawOut = outChunks.join('');
  assert.equal(rawOut.includes('backup.alpha@gmail.com'), false, 'Stdio 全链路输出严禁泄漏明文邮箱');
  assert.equal(rawOut.includes('ya29.backup_alpha_secret'), false, 'Stdio 全链路输出严禁泄漏 OAuth 令牌');

  const frames = parseContentLengthFrames(rawOut);
  assert.equal(frames.length, 2);
  const html = frames[0].result.contents[0].text;
  assert.ok(html.includes('Mode A · Switch Desktop Primary'), 'HTML 视图应展示切桌面主号模式');
  assert.ok(html.includes('Mode B · No-Restart Isolated Backup'), 'HTML 视图应展示免重启隔离备用号模式');
  assert.ok(html.includes('launch_account_remote_control'), 'HTML 视图应提及免重启隔离工具');

  const launchSc = frames[1].result.structuredContent;
  assert.equal(launchSc.ok, true);
  assert.equal(launchSc.launched, true);
  assert.equal(launchSc.pid, 70707);
  assert.equal(launchSc.webhookNotified, true);
  assert.equal(webhookEvents.length, 1);
  assert.equal(JSON.stringify(webhookEvents).includes('backup.alpha@gmail.com'), false);
});

test('Issue #242-7: 隔离 Remote Control 按账号 PID 状态锁、幂等防叠起、restart 与 stop_account_remote_control 生命周期闭环', async (t) => {
  const sandbox = makeSandboxDir('ag-i242-pidlock-');
  t.after(() => fs.rmSync(sandbox, { recursive: true, force: true }));

  const accountsState = buildMockAccountsState();
  const alivePids = new Set();
  const launchedPids = [];
  const killedPids = [];
  let nextPid = 81001;

  const baseOpts = {
    stateDir: sandbox,
    accountsState,
    allowRemoteSwitch: true,
    isPidAliveFn: (pid) => alivePids.has(pid),
    sendWebhookNotification: async () => ({ ok: true })
  };

  const launch1 = await mcp.executeLaunchAccountRemoteControl(
    { targetIndex: 2, confirm: true },
    {
      ...baseOpts,
      launchCliFn: async () => {
        const pid = nextPid++;
        alivePids.add(pid);
        launchedPids.push(pid);
        return { ok: true, launched: true, pid };
      }
    }
  );
  assert.equal(launch1.ok, true);
  assert.equal(launch1.launched, true);
  assert.equal(launch1.alreadyRunning, false);
  assert.equal(launch1.pid, 81001);

  const stateFilePath = path.join(sandbox, mcp.REMOTE_CONTROL_INSTANCES_FILENAME);
  assert.equal(fs.existsSync(stateFilePath), true);
  const rawStateText = fs.readFileSync(stateFilePath, 'utf8');
  assert.equal(rawStateText.includes('backup.alpha@gmail.com'), false);
  assert.equal(rawStateText.includes('ya29.'), false);

  const launch2 = await mcp.executeLaunchAccountRemoteControl(
    { targetIndex: 2, confirm: true },
    {
      ...baseOpts,
      launchCliFn: async () => {
        const pid = nextPid++;
        launchedPids.push(pid);
        return { ok: true, launched: true, pid };
      }
    }
  );
  assert.equal(launch2.ok, true);
  assert.equal(launch2.launched, false);
  assert.equal(launch2.alreadyRunning, true);
  assert.equal(launch2.pid, 81001);
  assert.ok(launch2.reconnectGuidance.includes('antigravity.google.com'));
  assert.equal(launchedPids.length, 1);

  const restartBlockedNoKill = await mcp.executeLaunchAccountRemoteControl(
    { targetIndex: 2, confirm: true, restart: true },
    {
      ...baseOpts,
      launchCliFn: async () => ({ ok: true, launched: true, pid: 89999 })
    }
  );
  assert.equal(restartBlockedNoKill.ok, false);
  assert.equal(restartBlockedNoKill.code, 'BLOCKED_IN_TEST_MODE');

  const restarted = await mcp.executeLaunchAccountRemoteControl(
    { targetIndex: 2, confirm: true, restart: true },
    {
      ...baseOpts,
      killFn: async (pid) => {
        killedPids.push(pid);
        alivePids.delete(pid);
        return { ok: true };
      },
      launchCliFn: async () => {
        const pid = nextPid++;
        alivePids.add(pid);
        launchedPids.push(pid);
        return { ok: true, launched: true, pid };
      }
    }
  );
  assert.equal(restarted.ok, true);
  assert.equal(restarted.launched, true);
  assert.equal(restarted.restartedFromPid, 81001);
  assert.equal(restarted.pid, 81002);
  assert.deepEqual(killedPids, [81001]);

  const stopDisabled = await mcp.executeStopAccountRemoteControl(
    { targetIndex: 2, confirm: true },
    { ...baseOpts, allowRemoteSwitch: false }
  );
  assert.equal(stopDisabled.ok, false);
  assert.equal(stopDisabled.code, 'REMOTE_SWITCH_DISABLED');

  const stopNoConfirm = await mcp.executeStopAccountRemoteControl(
    { targetIndex: 2, confirm: false },
    baseOpts
  );
  assert.equal(stopNoConfirm.ok, false);
  assert.equal(stopNoConfirm.code, 'CONFIRMATION_REQUIRED');

  const stopBlockedInTest = await mcp.executeStopAccountRemoteControl(
    { targetIndex: 2, confirm: true },
    baseOpts
  );
  assert.equal(stopBlockedInTest.ok, false);
  assert.equal(stopBlockedInTest.code, 'BLOCKED_IN_TEST_MODE');
  assert.equal(stopBlockedInTest.blockedInTestMode, true);

  const stopViaRpc = await mcp.handleMcpJsonRpcMessage(
    {
      jsonrpc: '2.0',
      id: 901,
      method: 'tools/call',
      params: {
        name: 'stop_account_remote_control',
        arguments: { targetIndex: 2, confirm: true }
      }
    },
    {
      ...baseOpts,
      killFn: async (pid) => {
        killedPids.push(pid);
        alivePids.delete(pid);
        return { ok: true };
      }
    }
  );
  assert.equal(stopViaRpc.result.isError, false);
  const stopSc = stopViaRpc.result.structuredContent;
  assert.equal(stopSc.ok, true);
  assert.equal(stopSc.stopped, true);
  assert.equal(stopSc.clearedRecord, true);
  assert.equal(stopSc.pid, 81002);
  assert.deepEqual(killedPids, [81001, 81002]);

  const stateAfterStop = JSON.parse(fs.readFileSync(stateFilePath, 'utf8'));
  assert.deepEqual(stateAfterStop.instances, {});

  const stopAgain = await mcp.executeStopAccountRemoteControl(
    { targetIndex: 2, confirm: true },
    {
      ...baseOpts,
      killFn: async () => ({ ok: true })
    }
  );
  assert.equal(stopAgain.ok, false);
  assert.equal(stopAgain.code, 'INSTANCE_NOT_RUNNING');

  const launch3 = await mcp.executeLaunchAccountRemoteControl(
    { targetIndex: 2, confirm: true },
    {
      ...baseOpts,
      launchCliFn: async () => {
        const pid = nextPid++;
        alivePids.add(pid);
        return { ok: true, launched: true, pid };
      }
    }
  );
  assert.equal(launch3.ok, true);
  assert.equal(launch3.pid, 81003);
  alivePids.delete(81003);

  const stopStale = await mcp.executeStopAccountRemoteControl(
    { targetIndex: 2, confirm: true },
    baseOpts
  );
  assert.equal(stopStale.ok, true);
  assert.equal(stopStale.alreadyExited, true);
  assert.equal(stopStale.clearedRecord, true);
});

test('Issue #242-8: workspacePath 安全边界严格拦截系统根目录与敏感目录 (UNSAFE_WORKSPACE_PATH)', async (t) => {
  const safeWs = makeSandboxDir('ag-i242-safe-ws-');
  t.after(() => fs.rmSync(safeWs, { recursive: true, force: true }));

  const accountsState = buildMockAccountsState();
  const unsafePaths = [
    '/',
    'C:\\',
    'D:\\',
    'C:\\Windows',
    'C:\\Windows\\System32',
    'C:\\Program Files',
    'C:\\Users',
    '/etc',
    '/etc/ssh',
    '/usr',
    '/System',
    '~',
    '~/.ssh',
    '~/.ssh/keys',
    '~/.aws',
    '~/.gnupg',
    'C:\\Users\\alice\\.ssh',
    '/home/alice/.ssh'
  ];

  for (const unsafePath of unsafePaths) {
    const direct = mcp.validateRemoteControlWorkspacePath(unsafePath);
    assert.equal(direct.ok, false, `危险目录应被拒绝: ${unsafePath}`);
    assert.equal(direct.code, 'UNSAFE_WORKSPACE_PATH', `错误码应为 UNSAFE_WORKSPACE_PATH: ${unsafePath}`);

    const execRes = await mcp.executeLaunchAccountRemoteControl(
      { targetIndex: 2, confirm: true, workspacePath: unsafePath, dryRun: true },
      { accountsState, allowRemoteSwitch: true }
    );
    assert.equal(execRes.ok, false, `executeLaunchAccountRemoteControl 应拒绝: ${unsafePath}`);
    assert.equal(execRes.code, 'UNSAFE_WORKSPACE_PATH', `executeLaunchAccountRemoteControl 错误码不符: ${unsafePath}`);
  }

  const safeCheck = mcp.validateRemoteControlWorkspacePath(safeWs);
  assert.equal(safeCheck.ok, true);
  assert.equal(safeCheck.workspacePath, path.resolve(safeWs));

  const drySafe = await mcp.executeLaunchAccountRemoteControl(
    { targetIndex: 2, confirm: true, workspacePath: safeWs, dryRun: true },
    { accountsState, allowRemoteSwitch: true }
  );
  assert.equal(drySafe.ok, true);
  assert.equal(drySafe.dryRun, true);
});
