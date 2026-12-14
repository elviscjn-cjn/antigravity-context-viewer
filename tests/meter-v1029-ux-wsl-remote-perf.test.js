'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { PassThrough } = require('node:stream');
const { pathToFileURL } = require('node:url');

const ROOT = path.resolve(__dirname, '..');
const wslUtils = require(path.join(ROOT, 'lib', 'wsl-bridge-utils.js'));
const mcp = require(path.join(ROOT, 'lib', 'meter-mcp.js'));

function makeSandboxDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('v1.0.29 WSL2 跨端运行态探测与双向路径转换（全离线纯注入）', () => {
  const wsl2 = wslUtils.detectWslRuntime({
    platform: 'linux',
    env: { WSL_DISTRO_NAME: 'Ubuntu-24.04', WSL_INTEROP: '/run/WSL/123_interop' },
    procVersion: 'Linux version 6.6.36.3-microsoft-standard-WSL2'
  });
  assert.equal(wsl2.isWsl, true);
  assert.equal(wsl2.wslVersion, 2);
  assert.equal(wsl2.distroName, 'Ubuntu-24.04');
  assert.equal(wsl2.hostKind, 'wsl2');

  const wsl1 = wslUtils.detectWslRuntime({
    platform: 'linux',
    env: { WSL_DISTRO_NAME: 'Debian' },
    procVersion: 'Linux version 4.4.0-19041-Microsoft'
  });
  assert.equal(wsl1.isWsl, true);
  assert.equal(wsl1.wslVersion, 1);
  assert.equal(wsl1.hostKind, 'wsl1');

  const nativeLinux = wslUtils.detectWslRuntime({
    platform: 'linux',
    env: {},
    procVersion: 'Linux version 6.8.0-generic (Ubuntu)'
  });
  assert.equal(nativeLinux.isWsl, false);
  assert.equal(nativeLinux.hostKind, 'linux');

  const macRt = wslUtils.detectWslRuntime({ platform: 'darwin', env: {} });
  assert.equal(macRt.isWsl, false);
  assert.equal(macRt.hostKind, 'macos');

  // 双向路径无损互转（默认 /mnt 与自定义 /）
  assert.equal(
    wslUtils.windowsPathToWslPath('C:\\Users\\Alice\\AppData\\Local\\AntigravityContextMeter'),
    '/mnt/c/Users/Alice/AppData/Local/AntigravityContextMeter'
  );
  assert.equal(
    wslUtils.windowsPathToWslPath('D:/Projects/Repo/', { mountPrefix: '/' }),
    '/d/Projects/Repo'
  );
  assert.equal(
    wslUtils.windowsPathToWslPath('\\\\wsl.localhost\\Ubuntu-24.04\\home\\alice\\.gemini\\config'),
    '/home/alice/.gemini/config'
  );
  assert.equal(
    wslUtils.wslPathToWindowsUncPath('/mnt/c/Users/Alice/AppData/Local', 'Ubuntu-24.04'),
    'C:\\Users\\Alice\\AppData\\Local'
  );
  assert.equal(
    wslUtils.wslPathToWindowsUncPath('/home/alice/.gemini/config/plugins/context-viewer', 'Ubuntu-24.04'),
    '\\\\wsl.localhost\\Ubuntu-24.04\\home\\alice\\.gemini\\config\\plugins\\context-viewer'
  );
  assert.equal(
    wslUtils.wslPathToWindowsUncPath('/home/alice/.gemini', 'Ubuntu-24.04', { legacyWslDollar: true }),
    '\\\\wsl$\\Ubuntu-24.04\\home\\alice\\.gemini'
  );
});

test('v1.0.29 WSL2 沙箱扫描 Windows 宿主用户目录与同步建议（os.tmpdir 严格隔离）', () => {
  const sandbox = makeSandboxDir('ag-v1029-wsl-probe-');
  try {
    const fakeUsersRoot = path.join(sandbox, 'mnt', 'c', 'Users');
    const fakeWslHome = path.join(sandbox, 'home', 'alice');
    fs.mkdirSync(path.join(fakeUsersRoot, 'Public', 'Desktop'), { recursive: true });
    fs.mkdirSync(path.join(fakeUsersRoot, 'Default', 'AppData'), { recursive: true });
    fs.mkdirSync(path.join(fakeUsersRoot, 'GuestUser', 'Documents'), { recursive: true });
    // 命中完整 Antigravity 宿主痕迹的真实用户
    fs.mkdirSync(path.join(fakeUsersRoot, 'AliceWin', 'AppData', 'Local', 'AntigravityContextMeter'), { recursive: true });
    fs.mkdirSync(path.join(fakeUsersRoot, 'AliceWin', 'AppData', 'Roaming', 'Antigravity'), { recursive: true });
    fs.mkdirSync(path.join(fakeUsersRoot, 'AliceWin', '.gemini', 'config', 'plugins', 'context-viewer'), { recursive: true });
    fs.mkdirSync(fakeWslHome, { recursive: true });

    const res = wslUtils.probeWindowsHostPathsFromWsl({
      platform: 'linux',
      env: { WSL_DISTRO_NAME: 'Ubuntu-24.04', WSL_INTEROP: '/run/WSL/99_interop' },
      procVersion: 'Linux version 6.6.36-microsoft-standard-WSL2',
      homeDir: fakeWslHome,
      winUsersRoot: fakeUsersRoot
    });

    assert.equal(res.runtime.hostKind, 'wsl2');
    assert.equal(res.discoverySource, 'mnt_users_scored');
    assert.ok(res.winUserProfileWsl.endsWith('/AliceWin'));
    assert.equal(res.exists.winStateDir, true);
    assert.equal(res.exists.winHostAppData, true);
    assert.equal(res.exists.winPlugin, true);
    assert.equal(res.exists.wslPlugin, false);
    assert.ok(
      res.inspectedUsers.every((u) => u.user !== 'Public' && u.user !== 'Default'),
      '系统保留目录必须被排除'
    );
    assert.ok(
      res.syncRecommendations.some((s) => s.includes('AG_METER_STATE_DIR=')),
      '应生成分享 Windows 宿主 stateDir 的环境变量指引'
    );
    assert.ok(
      res.syncRecommendations.some((s) => s.includes('not installed yet')),
      '当 Windows 插件已存在但 WSL 插件未安装时应给出提示'
    );
  } finally {
    fs.rmSync(sandbox, { recursive: true, force: true });
  }
});

test('v1.0.29 mcp-entry.mjs 默认零工具保活 + 显式 --remote-control 桥接 meter-mcp 双帧沙箱 E2E', async () => {
  const entryMod = await import(pathToFileURL(path.join(ROOT, 'sidecars', 'panel', 'mcp-entry.mjs')).href);

  // 1. 默认保活模式：零工具、支持 resources/templates/list 与 UTF-8 BOM 剥离
  assert.equal(entryMod.isRemoteControlMcpEnabled({}, ['node', 'mcp-entry.mjs']), false);
  const keepaliveTools = await entryMod.dispatchMcpEntryMessage(
    { jsonrpc: '2.0', id: 1, method: 'tools/list' },
    { env: {}, argv: ['node', 'mcp-entry.mjs'] }
  );
  assert.deepEqual(keepaliveTools.result.tools, []);
  const keepaliveTpl = entryMod.handleMcpJsonRpcMessage({
    jsonrpc: '2.0',
    id: 2,
    method: 'resources/templates/list'
  });
  assert.deepEqual(keepaliveTpl.result.resourceTemplates, []);

  // 验证默认保活传输层剥离首部 UTF-8 BOM 不报 -32700
  const inKeep = new PassThrough();
  const outKeep = new PassThrough();
  const keepChunks = [];
  outKeep.on('data', (c) => keepChunks.push(c.toString('utf8')));
  const keepTr = entryMod.createMcpEntryTransport({
    input: inKeep,
    output: outKeep,
    enableRemoteControl: false
  });
  inKeep.write(Buffer.concat([
    Buffer.from([0xef, 0xbb, 0xbf]),
    Buffer.from(`${JSON.stringify({ jsonrpc: '2.0', id: 10, method: 'ping' })}\n`, 'utf8')
  ]));
  await keepTr.flush();
  keepTr.destroy();
  const keepParsed = JSON.parse(keepChunks.join('').trim());
  assert.equal(keepParsed.id, 10);
  assert.deepEqual(keepParsed.result, {});

  // 2. 显式开启 Remote Control MCP（仍默认严格只读禁止切号），走 Content-Length 双帧传输与沙箱账户数据
  assert.equal(entryMod.isRemoteControlMcpEnabled({ AG_METER_REMOTE_MCP: '1' }, []), true);
  assert.equal(entryMod.isRemoteControlMcpEnabled({}, ['node', 'mcp-entry.mjs', '--remote-control']), true);
  assert.equal(entryMod.isRemoteSwitchAllowed({ AG_METER_REMOTE_MCP: '1' }, []), false);

  const mockAccountsMgr = {
    async getPublicState() {
      return {
        accounts: [
          {
            id: 'acc-1',
            email: 'owner.primary@example.com',
            tier: 'PRO',
            isActive: true,
            access_token: 'ya29.secret_should_never_leak',
            quotas: {
              gemini5hPct: 12,
              gemini7dPct: 60,
              claude5hPct: 80,
              gemini5hResetAt: '2026-12-15T03:00:00.000Z'
            }
          },
          {
            id: 'acc-2',
            email: 'backup.worker@example.com',
            tier: 'PRO',
            isActive: false,
            quotas: {
              gemini5hPct: 95,
              gemini7dPct: 100,
              claude5hPct: 100
            }
          }
        ]
      };
    }
  };

  const inRem = new PassThrough();
  const outRem = new PassThrough();
  const remChunks = [];
  outRem.on('data', (c) => remChunks.push(c.toString('utf8')));
  const remTr = entryMod.createMcpEntryTransport({
    input: inRem,
    output: outRem,
    enableRemoteControl: true,
    allowRemoteSwitch: false,
    accountsManager: mockAccountsMgr,
    platform: 'linux',
    env: { WSL_DISTRO_NAME: 'Ubuntu-24.04', WSL_INTEROP: '/run/WSL/77_interop' },
    procVersion: 'Linux version 6.6.36-microsoft-standard-WSL2'
  });

  const frame = (obj) => {
    const body = JSON.stringify(obj);
    return `Content-Length: ${Buffer.byteLength(body, 'utf8')}\r\n\r\n${body}`;
  };
  inRem.write(frame({
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: { protocolVersion: '2025-11-25' }
  }));
  inRem.write(frame({
    jsonrpc: '2.0',
    id: 2,
    method: 'tools/list'
  }));
  inRem.write(frame({
    jsonrpc: '2.0',
    id: 3,
    method: 'tools/call',
    params: { name: 'get_remote_switch_status', arguments: {} }
  }));
  await remTr.flush();
  remTr.destroy();

  const rawOut = remChunks.join('');
  assert.ok(!rawOut.includes('owner.primary@example.com'), '严禁泄露原始邮箱');
  assert.ok(!rawOut.includes('ya29.secret_should_never_leak'), '严禁泄露 OAuth 令牌');

  const frames = [];
  let cursor = 0;
  while (cursor < rawOut.length) {
    const sep = rawOut.indexOf('\r\n\r\n', cursor);
    if (sep === -1) break;
    const hdr = rawOut.slice(cursor, sep);
    const m = hdr.match(/Content-Length:\s*(\d+)/i);
    assert.ok(m, 'Remote Control 应回发标准 Content-Length 帧');
    const len = Number(m[1]);
    const bodyStr = Buffer.from(rawOut.slice(sep + 4), 'utf8').subarray(0, len).toString('utf8');
    frames.push(JSON.parse(bodyStr));
    const totalBytes = Buffer.byteLength(rawOut.slice(0, sep + 4), 'utf8') + len;
    cursor = Buffer.from(rawOut, 'utf8').subarray(0, totalBytes).toString('utf8').length;
  }

  assert.equal(frames.length, 3);
  assert.equal(frames[0].result.protocolVersion, '2025-11-25', '应协商最新 2025-11-25 MCP 协议版本');
  const toolNames = frames[1].result.tools.map((t) => t.name);
  assert.deepEqual(toolNames, ['get_accounts_quota', 'get_remote_switch_status'], '默认只读不得暴露 request_account_switch');
  const statusPayload = frames[2].result.structuredContent;
  assert.equal(statusPayload.runtimeEnv.hostKind, 'wsl2');
  assert.equal(statusPayload.runtimeEnv.distroName, 'Ubuntu-24.04');
  assert.ok(statusPayload.reconnectGuidance.includes('WSL2/Ubuntu-24.04'), 'WSL2 重连指引应明确指出跨 Windows 宿主形态');

  // 3. 验证 macOS 重连指引文案
  const macGuide = mcp.buildRemoteReconnectGuidance('al***@example.com', {
    pendingRestart: true,
    runtimeEnv: mcp.detectRemoteHostRuntime({ platform: 'darwin', env: {} })
  });
  assert.ok(macGuide.includes('(macOS desktop host)'));
});


test('v1.0.29 WSL2 /etc/wsl.conf 自定义 automount.root 解析与沙箱挂载探测', () => {
  const conf = [
    '# comment line',
    '[boot]',
    'systemd=true',
    'root=/ignored',
    '[automount]',
    '; semicolon comment',
    'enabled = true',
    'root = /win-drives/  # inline comment'
  ].join('\n');
  assert.equal(wslUtils.parseWslConfAutomountRoot(conf), '/win-drives/');
  assert.equal(wslUtils.parseWslConfAutomountRoot('[boot]\nsystemd=true\n'), null);

  const sandbox = makeSandboxDir('ag-v1029-wsl-conf-');
  try {
    const physicalRoot = path.join(sandbox, 'win-drives');
    const winUser = path.join(physicalRoot, 'c', 'Users', 'DevWin');
    fs.mkdirSync(path.join(winUser, 'AppData', 'Local', 'AntigravityContextMeter'), { recursive: true });
    const mapVirtual = (p) => {
      const s = String(p || '').replace(/\\/g, '/');
      if (s === '/win-drives' || s.startsWith('/win-drives/')) {
        return path.join(physicalRoot, s.slice('/win-drives'.length));
      }
      return p;
    };
    const virtualFs = {
      existsSync: (p) => fs.existsSync(mapVirtual(p)),
      statSync: (p) => fs.statSync(mapVirtual(p)),
      readdirSync: (p) => fs.readdirSync(mapVirtual(p))
    };
    const res = wslUtils.probeWindowsHostPathsFromWsl({
      platform: 'linux',
      env: { WSL_DISTRO_NAME: 'Ubuntu-24.04', WSL_INTEROP: '/run/WSL/5_interop' },
      procVersion: 'Linux version 6.6.36-microsoft-standard-WSL2',
      wslConfContent: '[automount]\nroot = /win-drives/\n',
      homeDir: '/home/dev',
      fs: virtualFs
    });
    assert.equal(res.mountPrefix, '/win-drives');
    assert.equal(res.discoverySource, 'mnt_users_scored');
    assert.equal(res.winUserProfileWsl, '/win-drives/c/Users/DevWin');
    assert.equal(res.winUserProfileWin, 'C:\\Users\\DevWin');
    assert.equal(res.exists.winStateDir, true);
  } finally {
    fs.rmSync(sandbox, { recursive: true, force: true });
  }
});

test('v1.0.29 MCP prompts/list & prompts/get 脱敏模板、HTML 跨端运行态徽章与 macOS asdf/mise 直装回退', async () => {
  const macUtils = require(path.join(ROOT, 'lib', 'macos-binary-utils.js'));

  // 1. MCP initialize 宣告 prompts 能力 + prompts/list + prompts/get 脱敏校验 + -32602 负向校验
  const initRes = await mcp.handleMcpJsonRpcMessage({
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: { protocolVersion: '2025-11-25' }
  });
  assert.deepEqual(initRes.result.capabilities.prompts, { listChanged: false });

  const listRes = await mcp.handleMcpJsonRpcMessage({ jsonrpc: '2.0', id: 2, method: 'prompts/list' });
  const promptNames = listRes.result.prompts.map((p) => p.name);
  assert.deepEqual(promptNames, ['check_quota_and_switch_plan', 'wsl2_remote_bridge_guide']);

  const mockMgr = {
    async getPublicState() {
      return {
        accounts: [
          {
            id: 'a1',
            email: 'secret.user@corp.com',
            tier: 'PRO',
            isActive: true,
            access_token: 'ya29.super_secret_token_999',
            quotas: { gemini5hPct: 5, gemini7dPct: 20, claude5hPct: 70 }
          }
        ]
      };
    }
  };
  const promptRes = await mcp.handleMcpJsonRpcMessage({
    jsonrpc: '2.0',
    id: 3,
    method: 'prompts/get',
    params: { name: 'check_quota_and_switch_plan', arguments: { refresh: 'false' } }
  }, {
    accountsManager: mockMgr,
    platform: 'linux',
    env: { WSL_DISTRO_NAME: 'Ubuntu-24.04', WSL_INTEROP: '/run/WSL/11_interop' },
    procVersion: 'Linux version 6.6.36-microsoft-standard-WSL2'
  });
  const promptText = promptRes.result.messages[0].content.text;
  assert.ok(promptText.includes('wsl2 (Ubuntu-24.04)'), 'Prompt 应透出脱敏 WSL2 运行态');
  assert.ok(!promptText.includes('secret.user@corp.com'), 'Prompt 绝不得泄露明文邮箱');
  assert.ok(!promptText.includes('ya29.super_secret_token_999'), 'Prompt 绝不得泄露 OAuth Token');

  const badPrompt = await mcp.handleMcpJsonRpcMessage({
    jsonrpc: '2.0',
    id: 4,
    method: 'prompts/get',
    params: { name: 'unknown_prompt' }
  });
  assert.equal(badPrompt.error.code, -32602);

  // 2. resources/read HTML 含跨端运行态徽章
  const htmlRes = await mcp.handleMcpJsonRpcMessage({
    jsonrpc: '2.0',
    id: 5,
    method: 'resources/read',
    params: { uri: mcp.MCP_ACCOUNTS_UI_URI }
  }, {
    accountsManager: mockMgr,
    platform: 'linux',
    env: { WSL_DISTRO_NAME: 'Ubuntu-24.04', WSL_INTEROP: '/run/WSL/11_interop' },
    procVersion: 'Linux version 6.6.36-microsoft-standard-WSL2'
  });
  const html = htmlRes.result.contents[0].text;
  assert.ok(html.includes('WSL2 · Ubuntu-24.04'), 'MCP App HTML 应展示 WSL2 跨端运行态徽章');
  assert.ok(!html.includes('secret.user@corp.com'), 'HTML 面板绝不得包含明文邮箱');

  // 3. macOS parseNodeVersionTuple 容忍前导警告行 + asdf/mise shims 失败自动回退直装 installs 二进制
  assert.deepEqual(
    macUtils.parseNodeVersionTuple('dyld: warning: ignoring unexpected env\nv24.14.0\n'),
    [24, 14, 0]
  );

  const probe = macUtils.probeMacStandaloneNodePath({
    homeDir: '/Users/dev',
    env: { PATH: '' },
    execPath: '/Applications/Antigravity.app/Contents/MacOS/Electron',
    _existsSync: (p) => [
      '/Users/dev/.asdf/shims/node',
      '/Users/dev/.asdf/installs/nodejs',
      '/Users/dev/.asdf/installs/nodejs/22.12.0/bin/node',
      '/Users/dev/.asdf/installs/nodejs/24.1.0/bin/node'
    ].includes(p),
    _readdirSync: (dir) => (dir === '/Users/dev/.asdf/installs/nodejs' ? ['22.12.0', '24.1.0'] : []),
    _execFileSync: (bin) => {
      if (bin === '/Users/dev/.asdf/shims/node') throw new Error('asdf shim missing PATH');
      if (bin === '/Users/dev/.asdf/installs/nodejs/24.1.0/bin/node') return 'v24.1.0\n';
      if (bin === '/Users/dev/.asdf/installs/nodejs/22.12.0/bin/node') return 'v22.12.0\n';
      throw new Error('ENOENT');
    }
  });
  assert.equal(probe.ok, true);
  assert.equal(probe.source, 'asdf_install');
  assert.equal(probe.nodePath, '/Users/dev/.asdf/installs/nodejs/24.1.0/bin/node');
  assert.ok(probe.skippedCandidates.some((c) => c.path === '/Users/dev/.asdf/shims/node' && c.reason === 'exec_failed'));
});

test('v1.0.29 Context Anatomy Shadow DOM elementFromPoint 框选修复与 IME 防抖静态契约', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'context-inspector.js'), 'utf8');
  assert.ok(src.includes('chart.getRootNode'), '时间线拖拽必须优先经 getRootNode().elementFromPoint 穿透 Shadow DOM');
  assert.ok(src.includes('searchComposing'), '通用检查器搜索框必须具备中文 IME compositionstart/compositionend 保护');
});


test('v1.0.29 WSL2 脱敏 wslBridge 诊断接入 MCP 与 executeRemoteAccountSwitch 透传 runtimeEnv', async () => {
  const sandbox = makeSandboxDir('ag-v1029-wsl-diag-');
  try {
    const fakeUsersRoot = path.join(sandbox, 'mnt', 'c', 'Users');
    const fakeWslHome = path.join(sandbox, 'home', 'dev');
    const winUser = path.join(fakeUsersRoot, 'PrivateWinUser');
    const winStateDir = path.join(winUser, 'AppData', 'Local', 'AntigravityContextMeter');
    fs.mkdirSync(winStateDir, { recursive: true });
    fs.mkdirSync(path.join(winUser, 'AppData', 'Roaming', 'Antigravity'), { recursive: true });
    fs.mkdirSync(path.join(fakeWslHome, '.gemini', 'config', 'plugins', 'context-viewer'), { recursive: true });

    const mockMgr = {
      async getPublicState() {
        return {
          accounts: [
            { id: '1', email: 'active@example.com', tier: 'PRO', isActive: true, quotas: { gemini5hPct: 10 } },
            { id: '2', email: 'backup@example.com', tier: 'PRO', isActive: false, quotas: { gemini5hPct: 95 } }
          ]
        };
      }
    };

    const status = await mcp.getRemoteSwitchStatus({
      accountsManager: mockMgr,
      platform: 'linux',
      env: {
        WSL_DISTRO_NAME: 'Ubuntu-24.04',
        WSL_INTEROP: '/run/WSL/42_interop',
        AG_METER_STATE_DIR: winStateDir.replace(/\\/g, '/')
      },
      procVersion: 'Linux version 6.6.36-microsoft-standard-WSL2',
      homeDir: fakeWslHome,
      winUsersRoot: fakeUsersRoot
    });

    assert.ok(status.wslBridge, 'WSL2 环境下 getRemoteSwitchStatus 应附带脱敏 wslBridge 健康摘要');
    assert.equal(status.wslBridge.isWsl, true);
    assert.equal(status.wslBridge.hasWinStateDir, true);
    assert.equal(status.wslBridge.stateDirBridged, true);
    assert.equal(status.wslBridge.hasWslPlugin, true);
    assert.equal(status.wslBridge.ready, true);
    const serialized = JSON.stringify(status);
    assert.ok(!serialized.includes('PrivateWinUser'), 'wslBridge 脱敏摘要绝不得暴露 Windows 用户名隐私');

    // dryRun 与真实切号均应透传 runtimeEnv 生成 WSL2 跨端指引
    const dryRes = await mcp.executeRemoteAccountSwitch(
      { targetIndex: 2, confirm: true, dryRun: true },
      {
        allowRemoteSwitch: true,
        accountsManager: mockMgr,
        platform: 'linux',
        env: { WSL_DISTRO_NAME: 'Ubuntu-24.04', WSL_INTEROP: '/run/WSL/42_interop' },
        procVersion: 'Linux version 6.6.36-microsoft-standard-WSL2'
      }
    );
    assert.equal(dryRes.ok, true);
    assert.ok(dryRes.reconnectGuidance.includes('WSL2/Ubuntu-24.04'));

    const execRes = await mcp.executeRemoteAccountSwitch(
      { targetIndex: 2, confirm: true },
      {
        allowRemoteSwitch: true,
        accountsManager: mockMgr,
        switchAccount: async () => ({ ok: true, pendingRestart: false }),
        platform: 'darwin',
        env: {}
      }
    );
    assert.equal(execRes.ok, true);
    assert.ok(execRes.reconnectGuidance.includes('(macOS desktop host)'));
  } finally {
    fs.rmSync(sandbox, { recursive: true, force: true });
  }
});

test('v1.0.29 macOS nodenv/n 版本管理器探测与 FSP/设置页中文 IME 防误提交契约', () => {
  const macUtils = require(path.join(ROOT, 'lib', 'macos-binary-utils.js'));

  const nodenvProbe = macUtils.probeMacStandaloneNodePath({
    homeDir: '/Users/dev',
    env: { PATH: '' },
    execPath: '/Applications/Antigravity.app/Contents/MacOS/Electron',
    _existsSync: (p) => [
      '/Users/dev/.nodenv/shims/node',
      '/Users/dev/.nodenv/versions',
      '/Users/dev/.nodenv/versions/22.10.0/bin/node',
      '/Users/dev/.nodenv/versions/24.2.0/bin/node'
    ].includes(p),
    _readdirSync: (dir) => (dir === '/Users/dev/.nodenv/versions' ? ['22.10.0', '24.2.0'] : []),
    _execFileSync: (bin) => {
      if (bin === '/Users/dev/.nodenv/shims/node') throw new Error('shim failed');
      if (bin === '/Users/dev/.nodenv/versions/24.2.0/bin/node') return 'v24.2.0\n';
      if (bin === '/Users/dev/.nodenv/versions/22.10.0/bin/node') return 'v22.10.0\n';
      throw new Error('ENOENT');
    }
  });
  assert.equal(nodenvProbe.ok, true);
  assert.equal(nodenvProbe.source, 'nodenv_version');
  assert.equal(nodenvProbe.nodePath, '/Users/dev/.nodenv/versions/24.2.0/bin/node');

  const nProbe = macUtils.probeMacStandaloneNodePath({
    homeDir: '/Users/dev',
    env: { PATH: '', N_PREFIX: '~/n-home' },
    execPath: '/Applications/Antigravity.app/Contents/MacOS/Electron',
    _existsSync: (p) => p === '/Users/dev/n-home/bin/node',
    _readdirSync: () => [],
    _execFileSync: (bin) => (bin === '/Users/dev/n-home/bin/node' ? 'v22.14.0\n' : '')
  });
  assert.equal(nProbe.ok, true);
  assert.equal(nProbe.source, 'n_prefix');
  assert.equal(nProbe.nodePath, '/Users/dev/n-home/bin/node');

  const fspSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'full-session-panel.js'), 'utf8');
  const setSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'context-settings-ui.js'), 'utf8');
  assert.ok(fspSrc.includes('qComposing') && fspSrc.includes('keyCode === 229'), 'FSP #fsp-q 必须保护中文 IME 选词 Enter');
  assert.ok(setSrc.includes('_agComposing') && setSrc.includes('acSearchComposing'), '设置页自定义下拉与账号搜索框必须具备 IME 保护');
});


test('v1.0.29 WSL2 共享 stateDir 一站式解析器、MCP HTML WSL2 桥接状态条与 FSP 高刷鼠标 rAF 合并契约', async () => {
  const sandbox = makeSandboxDir('ag-v1029-wsl-state-');
  try {
    const fakeUsersRoot = path.join(sandbox, 'mnt', 'c', 'Users');
    const winStateDir = path.join(fakeUsersRoot, 'WinOwner', 'AppData', 'Local', 'AntigravityContextMeter');
    fs.mkdirSync(winStateDir, { recursive: true });
    const fakeWslHome = path.join(sandbox, 'home', 'wsluser');
    fs.mkdirSync(path.join(fakeWslHome, '.gemini', 'config', 'plugins', 'context-viewer'), { recursive: true });

    // 1. WSL2 未设 AG_METER_STATE_DIR 时自动发现并推荐 Windows 宿主 stateDir
    const autoRes = wslUtils.resolveWslSharedStateDir({
      platform: 'linux',
      env: { WSL_DISTRO_NAME: 'Ubuntu-24.04', WSL_INTEROP: '/run/WSL/8_interop' },
      procVersion: 'Linux version 6.6.36-microsoft-standard-WSL2',
      homeDir: fakeWslHome,
      winUsersRoot: fakeUsersRoot
    });
    assert.equal(autoRes.source, 'wsl_windows_host_auto');
    assert.equal(autoRes.bridgedToWindows, true);
    assert.equal(autoRes.needsExportHint, true);
    assert.ok(autoRes.stateDir.endsWith('/WinOwner/AppData/Local/AntigravityContextMeter'));

    // 2. WSL2 显式设置 AG_METER_STATE_DIR 指向宿主目录后 needsExportHint=false
    const explicitRes = wslUtils.resolveWslSharedStateDir({
      platform: 'linux',
      env: {
        WSL_DISTRO_NAME: 'Ubuntu-24.04',
        WSL_INTEROP: '/run/WSL/8_interop',
        AG_METER_STATE_DIR: winStateDir.replace(/\\/g, '/')
      },
      procVersion: 'Linux version 6.6.36-microsoft-standard-WSL2',
      homeDir: fakeWslHome,
      winUsersRoot: fakeUsersRoot
    });
    assert.equal(explicitRes.source, 'env_explicit');
    assert.equal(explicitRes.bridgedToWindows, true);
    assert.equal(explicitRes.needsExportHint, false);

    // 3. macOS 非 WSL 返回平台默认目录且不触发 WSL 探测
    const macRes = wslUtils.resolveWslSharedStateDir({
      platform: 'darwin',
      env: {},
      homeDir: '/Users/alice'
    });
    assert.equal(macRes.source, 'platform_default');
    assert.equal(macRes.stateDir, '/Users/alice/Library/Application Support/AntigravityContextMeter');
    assert.equal(macRes.probe, null);

    // 4. MCP resources/read 在 WSL2 下展示脱敏桥接状态条且不泄露 Windows 用户名
    const htmlRes = await mcp.handleMcpJsonRpcMessage({
      jsonrpc: '2.0',
      id: 99,
      method: 'resources/read',
      params: { uri: mcp.MCP_ACCOUNTS_UI_URI }
    }, {
      accountsState: { accounts: [{ id: '1', email: 'u@example.com', tier: 'PRO', isActive: true, quotas: { gemini5hPct: 50 } }] },
      platform: 'linux',
      env: {
        WSL_DISTRO_NAME: 'Ubuntu-24.04',
        WSL_INTEROP: '/run/WSL/8_interop',
        AG_METER_STATE_DIR: winStateDir.replace(/\\/g, '/')
      },
      procVersion: 'Linux version 6.6.36-microsoft-standard-WSL2',
      homeDir: fakeWslHome,
      winUsersRoot: fakeUsersRoot
    });
    const html = htmlRes.result.contents[0].text;
    assert.ok(html.includes('WSL2 host bridge:'), 'WSL2 下 MCP App HTML 应展示 WSL2 桥接状态条');
    assert.ok(html.includes('>Ready<'), '全绿桥接态应显示 Ready 胶囊');
    assert.ok(!html.includes('WinOwner'), 'HTML 状态条绝不得泄露 Windows 用户名');

    // 5. FSP 高刷鼠标 rAF 合并与 #fsp-cpname IME 保护静态契约
    const fspSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'full-session-panel.js'), 'utf8');
    assert.ok(fspSrc.includes('function scheduleSingleCanvasDraw'), 'FSP 应具备高刷鼠标 Canvas 单帧 rAF 合并调度器');
    assert.ok(fspSrc.includes('e.target?.id === \'fsp-cpname\' && e.key === \'Enter\' && !e.isComposing'), '#fsp-cpname 回车保存应拦截中文 IME 选词');
  } finally {
    fs.rmSync(sandbox, { recursive: true, force: true });
  }
});


test('v1.0.29 MCP 双目标冲突/越界拦截、WSLENV 路径透传解析、macOS ANSI 版本容错与设置页全量 IME 契约', async () => {
  const macUtils = require(path.join(ROOT, 'lib', 'macos-binary-utils.js'));

  // 1. MCP 同时传越界 targetIndex 与合法 targetMaskedEmail 必须拒绝，绝不悄悄回退误切
  const accountsState = {
    accounts: [
      { id: '1', email: 'active@example.com', tier: 'PRO', isActive: true },
      { id: '2', email: 'backup@example.com', tier: 'PRO', isActive: false }
    ]
  };
  const outOfRange = await mcp.executeRemoteAccountSwitch(
    { targetIndex: 99, targetMaskedEmail: 'ba***@example.com', confirm: true, dryRun: true },
    { allowRemoteSwitch: true, accountsState }
  );
  assert.equal(outOfRange.ok, false);
  assert.equal(outOfRange.code, 'TARGET_NOT_FOUND');

  // 同时传冲突的 targetIndex 与 targetMaskedEmail 必须报 TARGET_MISMATCH
  const mismatch = await mcp.executeRemoteAccountSwitch(
    { targetIndex: 2, targetMaskedEmail: 'ac***@example.com', confirm: true, dryRun: true },
    { allowRemoteSwitch: true, accountsState }
  );
  assert.equal(mismatch.ok, false);
  assert.equal(mismatch.code, 'TARGET_MISMATCH');

  // 2. WSLENV 透传解析与推荐合并值
  const wslEnvEmpty = wslUtils.inspectWslEnvForwarding('');
  assert.equal(wslEnvEmpty.hasStateDirPathForward, false);
  assert.equal(wslEnvEmpty.recommendedWslEnvValue, 'AG_METER_STATE_DIR/p:AG_METER_WIN_USERPROFILE/p');

  const wslEnvPartial = wslUtils.inspectWslEnvForwarding('GOPATH/p:AG_METER_STATE_DIR/u');
  assert.equal(wslEnvPartial.hasStateDirPathForward, false);
  assert.equal(wslEnvPartial.recommendedWslEnvValue, 'GOPATH/p:AG_METER_STATE_DIR/up:AG_METER_WIN_USERPROFILE/p');

  const wslEnvOk = wslUtils.inspectWslEnvForwarding('AG_METER_STATE_DIR/p:AG_METER_WIN_USERPROFILE/p');
  assert.equal(wslEnvOk.hasStateDirPathForward, true);
  assert.equal(wslEnvOk.hasUserProfilePathForward, true);

  // 3. macOS parseNodeVersionTuple 兼容 ANSI 颜色码与 prerelease 后缀
  assert.deepEqual(macUtils.parseNodeVersionTuple('\x1b[32mv24.14.0-rc.1\x1b[0m\n'), [24, 14, 0]);

  // 4. 设置页下拉空态 role="status" 与 3 处 Enter IME 保护静态契约
  const setSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'context-settings-ui.js'), 'utf8');
  assert.ok(setSrc.includes("emptyDiv.setAttribute('role', 'status')"), '自定义下拉无匹配空态应声明 role="status"');
  const imeEnterCount = (setSrc.match(/ev\.key === 'Enter' && !ev\.isComposing && ev\.keyCode !== 229/g) || []).length;
  assert.ok(imeEnterCount >= 3, `设置页关键输入框回车提交应全部受 IME 保护 (actual=${imeEnterCount})`);
});


test('v1.0.29 MCP snake_case remaining_fraction/reset_time 兼容、WSL2 长路径前缀与 macOS Homebrew opt 兜底', () => {
  const macUtils = require(path.join(ROOT, 'lib', 'macos-binary-utils.js'));

  // 1. MCP snake_case quota_snapshot + remaining_fraction (0..1) + reset_time + plan_tier 完整兼容
  const s1 = mcp.buildSanitizedAccountSummary({
    email: 'snake.case@example.com',
    is_active: true,
    plan_tier: 'PRO',
    quota_snapshot: {
      pools: [
        { pool_key: 'shared_gemini_main:five_hour', remaining_fraction: 0.17, reset_time: '2026-12-15T05:00:00Z' },
        { pool_key: 'shared_gemini_main:7d', remaining_fraction: 0.42, reset_time: '2026-12-20T00:00:00Z' },
        { pool_key: 'shared_3p_pool:five_hour', remaining_fraction: 0.85, reset_time: '2026-12-15T06:00:00Z' }
      ]
    }
  }, 0);
  assert.equal(s1.isActive, true);
  assert.equal(s1.planTier, 'PRO');
  assert.equal(s1.quotas.gemini5hPct, 17);
  assert.equal(s1.quotas.gemini7dPct, 42);
  assert.equal(s1.quotas.claude5hPct, 85);
  assert.equal(s1.quotas.gemini5hResetAt, '2026-12-15T05:00:00Z');
  assert.equal(s1.minPoolPct, 17);

  // 扁平 quotas + tier 同样精准识别
  const s2 = mcp.buildSanitizedAccountSummary({
    email: 'flat.quota@example.com',
    isActive: false,
    tier: 'ULTRA',
    quotas: { gemini5hPct: 91, gemini5hResetAt: '2026-12-15T07:00:00Z', claude5hPct: 100 }
  }, 1);
  assert.equal(s2.planTier, 'ULTRA');
  assert.equal(s2.quotas.gemini5hPct, 91);
  assert.equal(s2.quotas.gemini5hResetAt, '2026-12-15T07:00:00Z');
  assert.equal(s2.quotas.claude5hPct, 100);

  // 2. WSL2 Windows 长路径 \\?\C:\、\\?\UNC\wsl.localhost\ 与首尾引号兼容
  assert.equal(
    wslUtils.windowsPathToWslPath('"\\\\?\\C:\\Users\\Alice\\AppData\\Local"'),
    '/mnt/c/Users/Alice/AppData/Local'
  );
  assert.equal(
    wslUtils.windowsPathToWslPath('\\\\?\\UNC\\wsl.localhost\\Ubuntu-24.04\\home\\alice\\.gemini'),
    '/home/alice/.gemini'
  );

  // 3. macOS unversioned Homebrew opt/node 兜底（brew unlink node 场景）
  const hbOpt = macUtils.probeMacStandaloneNodePath({
    homeDir: '/Users/dev',
    env: { PATH: '' },
    execPath: '/Applications/Antigravity.app/Contents/MacOS/Electron',
    _existsSync: (p) => p === '/opt/homebrew/opt/node/bin/node',
    _readdirSync: () => [],
    _execFileSync: (bin) => (bin === '/opt/homebrew/opt/node/bin/node' ? 'v24.14.0\n' : '')
  });
  assert.equal(hbOpt.ok, true);
  assert.equal(hbOpt.source, 'homebrew_arm64_opt');
  assert.equal(hbOpt.nodePath, '/opt/homebrew/opt/node/bin/node');

  // 4. FSP showFloatTip 宽高与定位缓存契约
  const fspSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'full-session-panel.js'), 'utf8');
  assert.ok(fspSrc.includes('tip._cachedW') && fspSrc.includes('tip._lastLeft'), 'FSP showFloatTip 应缓存宽高与定位减少 30fps 悬停同步回流');
});


test('v1.0.29 MCP remaining_fraction 浮点越界钳制与 Carbon/Argon 池感知 + macOS AG_NODE_PATH + FSP 搜索索引缓存', () => {
  const macUtils = require(path.join(ROOT, 'lib', 'macos-binary-utils.js'));

  // 1. remaining_fraction 轻微越界 (1.05 -> 100%, -0.05 -> 0%) 绝不误判为 1%
  const clamped = mcp.buildSanitizedAccountSummary({
    email: 'carbon.pro@example.com',
    isActive: true,
    planTier: 'PRO',
    quota_snapshot: {
      pools: [
        { pool_key: 'shared_gemini_main:5h', remaining_fraction: 1.05 },
        { pool_key: 'shared_gemini_main:7d', remaining_fraction: -0.05 },
        { pool_key: 'shared_gemini_carbon:5h', remaining_fraction: 0.68, reset_time: '2026-12-15T09:00:00Z' },
        { pool_key: 'shared_gemini_argon:5h', remaining_fraction: 0.9 }
      ]
    }
  }, 0);
  assert.equal(clamped.quotas.gemini5hPct, 100, 'remaining_fraction=1.05 必须钳制为 100% 而非 1%');
  assert.equal(clamped.quotas.gemini7dPct, 0, 'remaining_fraction=-0.05 必须钳制为 0%');
  assert.equal(clamped.quotas.carbon5hPct, 68);
  assert.equal(clamped.quotas.carbon5hResetAt, '2026-12-15T09:00:00Z');
  assert.equal(clamped.quotas.argon5hPct, 90);

  // 无 Carbon/Argon 数据时不产生多余键
  const plain = mcp.buildSanitizedAccountSummary({
    email: 'plain@example.com',
    quotas: { gemini5hPct: 50 }
  }, 0);
  assert.equal('carbon5hPct' in plain.quotas, false);
  assert.equal('argon5hPct' in plain.quotas, false);

  // 2. macOS AG_NODE_PATH 显式覆盖优先于 PATH（且拒绝 Electron 宿主路径）
  const agNodeProbe = macUtils.probeMacStandaloneNodePath({
    homeDir: '/Users/dev',
    env: { AG_NODE_PATH: '"~/custom-node/bin/node"', PATH: '/opt/homebrew/bin' },
    execPath: '/Applications/Antigravity.app/Contents/MacOS/Electron',
    _existsSync: (p) => p === '/Users/dev/custom-node/bin/node' || p === '/opt/homebrew/bin/node',
    _readdirSync: () => [],
    _execFileSync: (bin) => (bin === '/Users/dev/custom-node/bin/node' ? 'v24.14.0\n' : 'v22.14.0\n')
  });
  assert.equal(agNodeProbe.ok, true);
  assert.equal(agNodeProbe.source, 'env_ag_node_path');
  assert.equal(agNodeProbe.nodePath, '/Users/dev/custom-node/bin/node');

  // 3. FSP 搜索索引预计算缓存与 hideFloatTip 缓存复位静态契约
  const fspSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'full-session-panel.js'), 'utf8');
  assert.ok(fspSrc.includes('function getCachedSearchBase()'), 'FSP 搜索弹层应缓存预计算的搜索索引基表');
  assert.ok(fspSrc.includes('tip._cachedW = 0;'), 'hideFloatTip 隐藏时应复位宽高缓存防止窄栏缩放残留旧尺寸');
});


test('v1.0.29 MCP Carbon/Argon 独立池告警闭环 + WSL2 同步计划生成器 + macOS 相对 PATH 安全拦截 + 宿主设置侧栏方向键漫游', async () => {
  const macUtils = require(path.join(ROOT, 'lib', 'macos-binary-utils.js'));

  // 1. Carbon 独立池余量 8% 时即使主 Gemini 池 95%，也必须触发 critical 告警并跟踪 carbon5h 最早重置
  const snap = await mcp.probeAccountsQuotaReadOnly({
    nowMs: Date.parse('2026-12-15T00:00:00Z'),
    accountsState: {
      accounts: [
        {
          id: '1',
          email: 'carbon.main@example.com',
          isActive: true,
          planTier: 'PRO',
          quota_snapshot: {
            pools: [
              { pool_key: 'shared_gemini_main:5h', remaining_fraction: 0.95, reset_time: '2026-12-15T05:00:00Z' },
              { pool_key: 'shared_gemini_carbon:5h', remaining_fraction: 0.08, reset_time: '2026-12-15T02:30:00Z' }
            ]
          }
        },
        {
          id: '2',
          email: 'carbon.bak@example.com',
          isActive: false,
          planTier: 'PRO',
          quota_snapshot: {
            pools: [
              { pool_key: 'shared_gemini_main:5h', remaining_fraction: 1.0 },
              { pool_key: 'shared_gemini_carbon:5h', remaining_fraction: 0.9 }
            ]
          }
        }
      ]
    }
  });
  assert.equal(snap.lowestActivePool.pool, 'carbon5h');
  assert.equal(snap.lowestActivePool.remainingPct, 8);
  assert.equal(snap.switchAdvisory.level, 'critical');
  assert.equal(snap.switchAdvisory.shouldSwitch, true);
  assert.equal(snap.soonestResetAt.pool, 'carbon5h');
  assert.equal(snap.soonestResetAt.resetAt, '2026-12-15T02:30:00Z');

  // 2. WSL2 buildWslPluginSyncPlan 在 os.tmpdir 沙箱中准确区分 bridge_state_dir / install_in_wsl / synced
  const sandbox = makeSandboxDir('ag-v1029-wsl-plan-');
  try {
    const fakeUsers = path.join(sandbox, 'mnt', 'c', 'Users');
    const winStateDir = path.join(fakeUsers, 'AliceWin', 'AppData', 'Local', 'AntigravityContextMeter');
    const fakeHome = path.join(sandbox, 'home', 'alice');
    fs.mkdirSync(winStateDir, { recursive: true });
    fs.mkdirSync(fakeHome, { recursive: true });

    const planUnbridged = wslUtils.buildWslPluginSyncPlan(null, {
      platform: 'linux',
      env: { WSL_DISTRO_NAME: 'Ubuntu-24.04', WSL_INTEROP: '/run/WSL/1_interop' },
      procVersion: 'Linux version 6.6.36-microsoft-standard-WSL2',
      homeDir: fakeHome,
      winUsersRoot: fakeUsers
    });
    assert.equal(planUnbridged.action, 'bridge_state_dir');
    assert.equal(planUnbridged.ready, false);
    assert.ok(planUnbridged.steps.length === 2);

    fs.mkdirSync(path.join(fakeHome, '.gemini', 'config', 'plugins', 'context-viewer'), { recursive: true });
    const planSynced = wslUtils.buildWslPluginSyncPlan(null, {
      platform: 'linux',
      env: {
        WSL_DISTRO_NAME: 'Ubuntu-24.04',
        WSL_INTEROP: '/run/WSL/1_interop',
        AG_METER_STATE_DIR: winStateDir.replace(/\\/g, '/')
      },
      procVersion: 'Linux version 6.6.36-microsoft-standard-WSL2',
      homeDir: fakeHome,
      winUsersRoot: fakeUsers
    });
    assert.equal(planSynced.action, 'synced');
    assert.equal(planSynced.ready, true);
    assert.deepEqual(planSynced.steps, []);
  } finally {
    fs.rmSync(sandbox, { recursive: true, force: true });
  }

  // 3. macOS PATH 含相对路径 "." / "./bin" 绝不执行当前目录 ./node
  const executed = [];
  const safeProbe = macUtils.probeMacStandaloneNodePath({
    platform: 'darwin',
    homeDir: '/Users/dev',
    env: { PATH: '.:./bin:/opt/homebrew/bin' },
    execPath: '/Applications/Antigravity.app/Contents/MacOS/Electron',
    _existsSync: (p) => p === './node' || p === 'node' || p === './bin/node' || p === '/opt/homebrew/bin/node',
    _readdirSync: () => [],
    _execFileSync: (bin) => {
      executed.push(bin);
      return 'v24.14.0\n';
    }
  });
  assert.equal(safeProbe.ok, true);
  assert.equal(safeProbe.nodePath, '/opt/homebrew/bin/node');
  assert.ok(executed.every((p) => p.startsWith('/')), `禁止探测执行相对路径 node: ${JSON.stringify(executed)}`);

  // 4. 宿主设置侧栏 5 枚插件 Tab 补齐 ArrowDown/ArrowUp/Home/End 键盘漫游
  const hsSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'host-settings.js'), 'utf8');
  assert.ok(
    hsSrc.includes("key === 'ArrowDown' || key === 'ArrowUp' || key === 'Home' || key === 'End'") && hsSrc.includes('.ag-cm-host-nav-item:not([disabled])'),
    '宿主设置侧栏插件导航入口应支持上下方向键与 Home/End 漫游'
  );
});


test('v1.0.29 MCP HTML/Markdown Carbon/Argon 展示 + WSL2 非 C 盘系统盘探测 + macOS preserveEntitlements 降级自愈 + FSP 拖拽零回流契约', async () => {
  const macUtils = require(path.join(ROOT, 'lib', 'macos-binary-utils.js'));

  // 1. MCP Markdown 与 HTML 面板按需渲染 Carbon / Argon 独立池
  const snap = await mcp.probeAccountsQuotaReadOnly({
    accountsState: {
      accounts: [
        {
          id: '1',
          email: 'flagship@example.com',
          isActive: true,
          planTier: 'ULTRA',
          quota_snapshot: {
            pools: [
              { pool_key: 'shared_gemini_main:5h', remaining_fraction: 0.72 },
              { pool_key: 'shared_gemini_carbon:5h', remaining_fraction: 0.44, reset_time: '2026-12-15T10:00:00Z' },
              { pool_key: 'shared_gemini_argon:5h', remaining_fraction: 0.88 }
            ]
          }
        }
      ]
    }
  });
  assert.ok(snap.summaryMarkdown.includes('Carbon/Argon pools:'), 'Markdown 摘要应透出 Carbon/Argon 独立池汇总行');
  assert.ok(snap.summaryMarkdown.includes('Carb5H 44%') && snap.summaryMarkdown.includes('Arg5H 88%'));
  const html = mcp.renderRemoteAccountsMcpAppHtml(snap);
  assert.ok(html.includes('Carb 5H') && html.includes('44%'), 'MCP App HTML 应渲染 Carbon 5H 进度条');
  assert.ok(html.includes('Arg 5H') && html.includes('88%'), 'MCP App HTML 应渲染 Argon 5H 进度条');

  // 2. WSL2 支持非 C 盘 systemDrive (D:)
  const sandbox = makeSandboxDir('ag-v1029-wsl-ddrive-');
  try {
    const physicalMnt = path.join(sandbox, 'mnt');
    const winUser = path.join(physicalMnt, 'd', 'Users', 'DriveDUser');
    fs.mkdirSync(path.join(winUser, 'AppData', 'Local', 'AntigravityContextMeter'), { recursive: true });
    const mapVirt = (p) => {
      const s = String(p || '').replace(/\\/g, '/');
      if (s === '/mnt' || s.startsWith('/mnt/')) return path.join(physicalMnt, s.slice('/mnt'.length));
      return p;
    };
    const res = wslUtils.probeWindowsHostPathsFromWsl({
      platform: 'linux',
      env: { WSL_DISTRO_NAME: 'Ubuntu-24.04', WSL_INTEROP: '/run/WSL/3_interop', AG_METER_WIN_SYSTEM_DRIVE: 'D:' },
      procVersion: 'Linux version 6.6.36-microsoft-standard-WSL2',
      homeDir: '/home/dev',
      fs: {
        existsSync: (p) => fs.existsSync(mapVirt(p)),
        statSync: (p) => fs.statSync(mapVirt(p)),
        readdirSync: (p) => fs.readdirSync(mapVirt(p))
      }
    });
    assert.equal(res.discoverySource, 'mnt_users_scored');
    assert.equal(res.winUserProfileWsl, '/mnt/d/Users/DriveDUser');
    assert.equal(res.winUserProfileWin, 'D:\\Users\\DriveDUser');
    assert.equal(res.exists.winStateDir, true);
  } finally {
    fs.rmSync(sandbox, { recursive: true, force: true });
  }

  // 3. macOS resignMacAppBundleWithRecovery 在 preserveEntitlements 失败时自动降级纯净 ad-hoc 重签
  const calls = [];
  const resSign = macUtils.resignMacAppBundleWithRecovery('/Applications/Antigravity.app', {
    _platform: 'darwin',
    _skipExistsCheck: true,
    preserveEntitlements: true,
    _execFileSync: (bin, args) => {
      calls.push([bin, ...args]);
      if (bin === 'codesign' && args.includes('--preserve-metadata=entitlements')) {
        const err = new Error('code object is not signed at all (entitlements)');
        err.stderr = 'code object is not signed at all';
        throw err;
      }
      return '';
    }
  });
  assert.equal(resSign.ok, true);
  assert.equal(resSign.recovered, true);
  assert.ok(resSign.recoverySteps.includes('fallback_without_preserve_entitlements'));
  assert.ok(!calls.some((c) => c[0] === 'xattr'), 'entitlements 降级分支不应盲目跑 xattr');

  // 4. FSP 僵尸浮层清理与拖拽仅首变刷新预设栏契约
  const fspSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'full-session-panel.js'), 'utf8');
  assert.ok(fspSrc.includes('if (st.activeTipCv && !st.activeTipCv.isConnected) hideFloatTip();'));
  assert.ok(fspSrc.includes('if (!wasModifiedBeforeRz && st.modified) renderPresetBar();'));
});

test('v1.0.29 切片43：FSP 抽屉自适应停靠/浮层 + MCP snake_case 切号防护与短管道刷新 + macOS 尾斜杠与版本归一沙箱验证', async () => {
  const macUtils = require(path.join(ROOT, 'lib', 'macos-binary-utils.js'));
  const { PassThrough } = require('stream');

  // 1. MCP executeRemoteAccountSwitch 必须识别 snake_case is_active / auth_invalid 防止误切
  const snakeState = {
    accounts: [
      { email: 'active.snake@example.com', is_active: true, plan_tier: 'PRO' },
      { email: 'bad.auth@example.com', is_active: false, auth_invalid: true, plan_tier: 'PRO' },
      {
        email: 'good.backup@example.com',
        is_active: false,
        auth_invalid: false,
        plan_tier: 'ULTRA',
        quota_snapshot: {
          pools: [
            { pool_key: 'shared_gemini_main:5h', remaining_fraction: 0.9 },
            { pool_key: 'shared_gemini_carbon:7d', remaining_fraction: 0.65, reset_time: '2026-12-20T08:00:00Z' }
          ]
        }
      }
    ]
  };
  const errActive = await mcp.executeRemoteAccountSwitch(
    { targetIndex: 1, confirm: true },
    { allowRemoteSwitch: true, accountsState: snakeState, switchAccount: async () => ({ ok: true }) }
  );
  assert.equal(errActive.ok, false);
  assert.equal(errActive.code, 'ALREADY_ACTIVE', 'snake_case is_active:true 必须拦截重复切号');

  const errAuth = await mcp.executeRemoteAccountSwitch(
    { targetIndex: 2, confirm: true },
    { allowRemoteSwitch: true, accountsState: snakeState, switchAccount: async () => ({ ok: true }) }
  );
  assert.equal(errAuth.ok, false);
  assert.equal(errAuth.code, 'TARGET_AUTH_INVALID', 'snake_case auth_invalid:true 必须拦截失效账号');

  const dryOk = await mcp.executeRemoteAccountSwitch(
    { targetIndex: 3, confirm: true, dryRun: true },
    { allowRemoteSwitch: true, accountsState: snakeState }
  );
  assert.equal(dryOk.ok, true);
  assert.ok(dryOk.fromMaskedEmail && dryOk.fromMaskedEmail.includes('***'), '应从 snake_case is_active 识别脱敏来源账号');

  // 2. MCP App HTML 补齐 Carb 7D 进度条展示 + notifications/cancelled 静默返回 null + onEnd UTF-8 BOM 无尾换行容错
  const snapC7 = await mcp.probeAccountsQuotaReadOnly({ accountsState: snakeState });
  const htmlC7 = mcp.renderRemoteAccountsMcpAppHtml(snapC7);
  assert.ok(htmlC7.includes('Carb 7D') && htmlC7.includes('65%'), 'MCP App HTML 应渲染 Carbon 7D 进度条');

  const cancelResp = await mcp.handleMcpJsonRpcMessage({
    jsonrpc: '2.0',
    method: 'notifications/cancelled',
    params: { requestId: 99, reason: 'User cancelled' }
  });
  assert.equal(cancelResp, null, 'notifications/cancelled 必须静默返回 null');

  const inBom = new PassThrough();
  const outBom = new PassThrough();
  const outChunks = [];
  outBom.on('data', (c) => outChunks.push(c.toString('utf8')));
  const trBom = mcp.createMcpStdioTransport({ input: inBom, output: outBom });
  // 发送带 UTF-8 BOM 且无尾换行的单帧后立即关闭流，验证 onEnd 正确剥离 BOM 并回包
  const bomEnded = new Promise((resolve) => inBom.once('end', resolve));
  inBom.end(Buffer.concat([
    Buffer.from([0xef, 0xbb, 0xbf]),
    Buffer.from(JSON.stringify({ jsonrpc: '2.0', id: 77, method: 'ping' }), 'utf8')
  ]));
  await bomEnded;
  await trBom.flush();
  trBom.destroy();
  const bomParsed = JSON.parse(outChunks.join('').trim());
  assert.equal(bomParsed.id, 77);
  assert.deepEqual(bomParsed.result, {});

  // 3. mcp-entry.mjs 保活模式无尾换行尾帧 + 退出前 flush 契约验证
  const entryMod = await import('file://' + path.join(ROOT, 'sidecars', 'panel', 'mcp-entry.mjs').replace(/\\/g, '/'));
  const keepIn = new PassThrough();
  const keepOut = new PassThrough();
  const keepChunks = [];
  keepOut.on('data', (c) => keepChunks.push(c.toString('utf8')));
  const keepTr = entryMod.createMcpEntryTransport({ input: keepIn, output: keepOut, enableRemoteControl: false });
  const keepEnded = new Promise((resolve) => keepIn.once('end', resolve));
  keepIn.end(Buffer.concat([
    Buffer.from([0xef, 0xbb, 0xbf]),
    Buffer.from(JSON.stringify({ jsonrpc: '2.0', id: 88, method: 'tools/list' }), 'utf8')
  ]));
  await keepEnded;
  await keepTr.flush();
  keepTr.destroy();
  const keepResp = JSON.parse(keepChunks.join('').trim());
  assert.equal(keepResp.id, 88);
  assert.deepEqual(keepResp.result, { tools: [] });
  const entrySrc = fs.readFileSync(path.join(ROOT, 'sidecars', 'panel', 'mcp-entry.mjs'), 'utf8');
  assert.ok(entrySrc.includes('gracefulExitAfterFlush') && entrySrc.includes('transport.flush?.()'), 'stdin end 时应等待 flush 完成后再退出');

  // 4. macOS os.tmpdir 沙箱验证：inspectMacAsarIntegrity 带尾斜杠 .app/ 不漏报 + preferStableMacNodeAlias ANSI/多行语义比对 + xattr 后 entitlements 二次降级自愈
  const sandboxMac = makeSandboxDir('ag-v1029-mac-trailing-');
  try {
    const fakeApp = path.join(sandboxMac, 'Antigravity.app');
    const plistDir = path.join(fakeApp, 'Contents');
    fs.mkdirSync(plistDir, { recursive: true });
    fs.writeFileSync(
      path.join(plistDir, 'Info.plist'),
      '<?xml version="1.0"?><plist><dict><key>ElectronAsarIntegrity</key><dict><key>algorithm</key><string>SHA256</string></dict></dict></plist>',
      'utf8'
    );
    const inspected = macUtils.inspectMacAsarIntegrity(`${fakeApp}/`, {
      _platform: 'darwin',
      _execFileSync: () => 'Authority=Developer ID Application: Google LLC\nTeamIdentifier=EQHXZ8M8AV\n'
    });
    assert.equal(inspected.isMacAppBundle, true, '带尾斜杠 .app/ 必须准确识别为 macOS App Bundle');
    assert.equal(inspected.hasAsarIntegrity, true);
    assert.equal(inspected.patchRisk, 'blocked_integrity');
    assert.ok(!inspected.appBundlePath.endsWith('/') && !inspected.appBundlePath.endsWith('\\'));

    // Cellar 路径遇带 ANSI/前导警告的稳定软链也能语义比对归一并输出规范化版本号
    const probed = macUtils.probeMacStandaloneNodePath({
      _platform: 'darwin',
      homeDir: sandboxMac,
      env: { PATH: '/opt/homebrew/Cellar/node/24.14.0/bin' },
      execPath: '/Applications/Antigravity.app/Contents/MacOS/Electron',
      _existsSync: (p) => p === '/opt/homebrew/Cellar/node/24.14.0/bin/node' || p === '/opt/homebrew/bin/node',
      _readdirSync: () => [],
      _execFileSync: (bin) => {
        if (bin === '/opt/homebrew/Cellar/node/24.14.0/bin/node') return 'dyld: warning\n\x1b[32mv24.14.0\x1b[0m\n';
        if (bin === '/opt/homebrew/bin/node') return 'v24.14.0\n';
        throw new Error('unexpected');
      }
    });
    assert.equal(probed.ok, true);
    assert.equal(probed.nodePath, '/opt/homebrew/bin/node', '语义版本一致时应归一至稳定软链');
    assert.equal(probed.version, 'v24.14.0', '返回 version 字段应剥离前导警告与 ANSI 颜色码');

    // xattr 清理后仍命中 entitlements 错误时二次自动降级纯 ad-hoc 重签成功
    let signAttempt = 0;
    const resCombo = macUtils.resignMacAppBundleWithRecovery(fakeApp, {
      _platform: 'darwin',
      preserveEntitlements: true,
      _execFileSync: (bin, args) => {
        if (bin === 'xattr') return '';
        if (bin === 'codesign' && args.includes('--verify')) return '';
        if (bin === 'codesign') {
          signAttempt += 1;
          if (signAttempt === 1) {
            const e1 = new Error('resource fork, Finder information, or similar detritus not allowed');
            e1.stderr = e1.message;
            throw e1;
          }
          if (signAttempt === 2 && args.includes('--preserve-metadata=entitlements')) {
            const e2 = new Error('code object is not signed at all');
            e2.stderr = e2.message;
            throw e2;
          }
          return '';
        }
        return '';
      }
    });
    assert.equal(resCombo.ok, true);
    assert.equal(resCombo.recovered, true);
    assert.ok(resCombo.recoverySteps.includes('cleared_xattr_detritus'));
    assert.ok(resCombo.recoverySteps.includes('fallback_without_preserve_entitlements_after_xattr'));
  } finally {
    fs.rmSync(sandboxMac, { recursive: true, force: true });
  }

  // 5. FSP 抽屉实时几何同步与 prefers-reduced-motion 动态监听契约
  const fspSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'full-session-panel.js'), 'utf8');
  assert.ok(fspSrc.includes('function syncDrawerGeometry('));
  assert.ok(fspSrc.includes("matchMedia('(prefers-reduced-motion: reduce)')"));
});

test('v1.0.29 切片44：autostart 接通 macOS 多级版本管理器与 Dock 重签自愈 + MCP 活跃停用/失效告警 + Anatomy 拖拽连贯手势', async () => {
  const autostart = require(path.join(ROOT, 'lib', 'autostart.js'));

  // 1. autostart.findStandaloneNodePath 在 darwin 常规 PATH 均缺合格 Node 时自动回退命中 nvm/fnm/keg-only
  const nvmNode = '/Users/dev/.nvm/versions/node/v22.14.0/bin/node';
  const foundViaFallback = autostart.findStandaloneNodePath({
    platform: 'darwin',
    homeDir: '/Users/dev',
    _isElectron: true,
    _execPath: '/Applications/Antigravity.app/Contents/MacOS/Antigravity',
    env: { PATH: '/usr/bin:/bin', NVM_DIR: '/Users/dev/.nvm' },
    _existsSync: (p) => p === '/Users/dev/.nvm/versions/node' || p === nvmNode,
    _readdirSync: (d) => (d === '/Users/dev/.nvm/versions/node' ? ['v22.14.0', 'v18.20.0'] : []),
    _execFileSync: (bin) => {
      if (bin === nvmNode) return 'v22.14.0\n';
      throw new Error('ENOENT');
    }
  });
  assert.equal(foundViaFallback, nvmNode, 'darwin PATH 缺失时 autostart 应通过 macos-binary-utils 回退命中 nvm Node >= 22.4');

  // 2. buildMacLauncherScript 包含 Volta / Homebrew opt / nvm / fnm / mise 运行时兜底探测
  const launcherScript = autostart.buildMacLauncherScript({
    nodePath: '/opt/homebrew/bin/node',
    scriptPath: '/opt/acv/cli.js',
    homeDir: '/Users/dev'
  });
  assert.ok(launcherScript.includes('$HOME/.volta/bin/node'));
  assert.ok(launcherScript.includes('/opt/homebrew/opt/node/bin/node'));
  assert.ok(launcherScript.includes('$HOME/.nvm/versions/node'));
  assert.ok(launcherScript.includes('Application Support/fnm/node-versions'));

  // 3. installMacDockLauncher 在 os.tmpdir 沙箱内命中 detritus 签名报错时自动 xattr -cr 并无 --deep 重签自愈
  const sandboxDock = makeSandboxDir('ag-v1029-dock-recover-');
  try {
    const appDir = path.join(sandboxDock, 'Applications');
    const calls = [];
    let signTries = 0;
    const prevTestMode = process.env.AG_METER_TEST_MODE;
    process.env.AG_METER_TEST_MODE = '1';
    try {
      const dockRes = autostart.installMacDockLauncher({
        platform: 'darwin',
        homeDir: sandboxDock,
        outDir: appDir,
        nodePath: '/opt/homebrew/bin/node',
        scriptPath: path.join(sandboxDock, 'cli.js'),
        exec: (file, args) => {
          calls.push([file, ...args]);
          if (file === 'codesign') {
            assert.equal(args.includes('--deep'), false, 'Dock 单壳启动器重签绝不能使用 --deep');
            signTries += 1;
            if (signTries === 1) {
              const e = new Error('resource fork, Finder information, or similar detritus not allowed');
              e.stderr = e.message;
              throw e;
            }
          }
          return '';
        }
      });
      assert.equal(dockRes.ok, true);
      assert.equal(dockRes.signed, true);
      assert.equal(dockRes.signRecovered, true, '命中 detritus 自动 xattr -cr 重签成功后应标记 signRecovered=true');
      assert.ok(calls.some((c) => c[0] === 'xattr' && c[1] === '-cr'), '应在首次 detritus 失败后触发 xattr -cr 清理');
    } finally {
      if (prevTestMode === undefined) delete process.env.AG_METER_TEST_MODE;
      else process.env.AG_METER_TEST_MODE = prevTestMode;
    }
  } finally {
    fs.rmSync(sandboxDock, { recursive: true, force: true });
  }

  // 4. MCP switchAdvisory 在活跃账号 suspended 或 authInvalid（即使缓存配额 90%）时严禁误报 healthy
  const suspSnap = await mcp.probeAccountsQuotaReadOnly({
    accountsState: {
      accounts: [
        { email: 'bad.active@example.com', isActive: true, suspended: true, planTier: 'PRO', quota: { gemini5hPct: 90, gemini7dPct: 90 } },
        { email: 'ok.backup@example.com', isActive: false, planTier: 'PRO', quota: { gemini5hPct: 80, gemini7dPct: 80 } }
      ]
    }
  });
  assert.equal(suspSnap.switchAdvisory.level, 'critical');
  assert.equal(suspSnap.switchAdvisory.shouldSwitch, true);
  assert.equal(suspSnap.switchAdvisory.recommendedTargetIndex, 2);

  const authSnap = await mcp.probeAccountsQuotaReadOnly({
    accountsState: {
      accounts: [
        { email: 'expired.active@example.com', is_active: true, auth_invalid: true, plan_tier: 'ULTRA', quota: { gemini5hPct: 95 } },
        { email: 'fresh.backup@example.com', is_active: false, plan_tier: 'PRO', quota: { gemini5hPct: 75 } }
      ]
    }
  });
  assert.equal(authSnap.switchAdvisory.level, 'critical');
  assert.equal(authSnap.switchAdvisory.shouldSwitch, true);
  assert.equal(authSnap.switchAdvisory.recommendedTargetIndex, 2);

  // 5. Context Anatomy 拖拽连贯 grabbing 手势与键鼠区间锚点衔接契约
  const ciSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'context-inspector.js'), 'utf8');
  assert.ok(ciSrc.includes('.om-ctx-timeline-chart.is-dragging'));
  assert.ok(ciSrc.includes("chart.classList.add('is-dragging')") && ciSrc.includes("chart.classList.remove('is-dragging')"));
  assert.ok(ciSrc.includes('Array.isArray(st.selectedRange) && st.selectedRange.length === 2'));
});

test('v1.0.29 切片45：macOS 原生启动器 detritus 重签自愈与状态透出 + MCP refresh="false" 严格解析 + FSP 搜索弹层实时跟宽契约', async () => {
  const { installNativeMacLauncherApp } = require(path.join(ROOT, 'lib', 'launcher-config.js'));

  // 1. os.tmpdir 沙箱测试 installNativeMacLauncherApp：spawnSync 返回非零 status+detritus 时触发 xattr -cr 并无 --deep 重签成功
  const sandboxNative = makeSandboxDir('ag-v1029-native-mac-sign-');
  try {
    const appDir = path.join(sandboxNative, 'Applications');
    const stateDir = path.join(sandboxNative, 'state');
    const calls = [];
    let codesignTries = 0;
    const res = installNativeMacLauncherApp({
      platform: 'darwin',
      homeDir: sandboxNative,
      stateDir,
      macLauncherDir: appDir,
      cdpEnabled: true,
      proxySpec: { enabled: false },
      allowInTest: true,
      _execFileSync: (file, args) => {
        calls.push([file, ...args]);
        if (file === 'codesign') {
          assert.equal(args.includes('--deep'), false, '原生壳启动器重签禁止使用 --deep');
          codesignTries += 1;
          if (codesignTries === 1) {
            return { status: 1, stdout: '', stderr: 'resource fork, Finder information, or similar detritus not allowed' };
          }
          return { status: 0, stdout: '', stderr: '' };
        }
        return { status: 0, stdout: '', stderr: '' };
      }
    });
    assert.equal(res.ok, true);
    assert.equal(res.signed, true);
    assert.equal(res.signRecovered, true);
    assert.equal(res.signWarning, null);
    assert.ok(calls.some((c) => c[0] === 'xattr' && c[1] === '-cr'), '命中 detritus 失败时必须执行 xattr -cr 清理');

    // 非可恢复签名失败应如实透出 signed=false 与 signWarning，不再静默吞错
    const resFail = installNativeMacLauncherApp({
      platform: 'darwin',
      homeDir: sandboxNative,
      stateDir,
      macLauncherDir: appDir,
      cdpEnabled: true,
      proxySpec: { enabled: false },
      allowInTest: true,
      _execFileSync: (file) => {
        if (file === 'codesign') return { status: 1, stdout: '', stderr: 'Permission denied' };
        return { status: 0, stdout: '', stderr: '' };
      }
    });
    assert.equal(resFail.ok, true);
    assert.equal(resFail.signed, false);
    assert.equal(resFail.signRecovered, false);
    assert.match(String(resFail.signWarning || ''), /Permission denied/);
  } finally {
    fs.rmSync(sandboxNative, { recursive: true, force: true });
  }

  // 2. MCP tools/call 传入 refresh:"false" / "0" 不得触发 refresh:true 网络刷新
  const seenRefreshFlags = [];
  const mockMgr = {
    getPublicState: async ({ refresh }) => {
      seenRefreshFlags.push(Boolean(refresh));
      return { accounts: [{ email: 'u@example.com', isActive: true, planTier: 'PRO', quota: { gemini5hPct: 80 } }] };
    }
  };
  await mcp.handleMcpJsonRpcMessage(
    { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'get_accounts_quota', arguments: { refresh: 'false' } } },
    { accountsManager: mockMgr }
  );
  await mcp.handleMcpJsonRpcMessage(
    { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'get_remote_switch_status', arguments: { refresh: '0' } } },
    { accountsManager: mockMgr }
  );
  await mcp.handleMcpJsonRpcMessage(
    { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'get_accounts_quota', arguments: { refresh: 'true' } } },
    { accountsManager: mockMgr }
  );
  assert.deepEqual(seenRefreshFlags, [false, false, true], 'refresh:"false"/"0" 必须严格解析为 false，仅 true/"true" 触发刷新');

  // 3. FSP 搜索弹层 #fsp-qpop 在 layout 与 scheduleLightLayout 中同步重定位契约
  const fspSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'full-session-panel.js'), 'utf8');
  const qpopRelocCount = (fspSrc.match(/positionOverlayInRoot\(openQPop,\s*qs\('#fsp-qbox'\)/g) || []).length;
  assert.ok(qpopRelocCount >= 2, `layout 与 scheduleLightLayout 均应重定位打开态 #fsp-qpop (actual=${qpopRelocCount})`);
});

test('v1.0.29 切片46：Turn Stream (execution-trace.js) 静态契约（容器查询/rAF拖选/blur清理/区间空态/减动效/OAuth脱敏）', () => {
  const traceSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'execution-trace.js'), 'utf8');
  assert.ok(traceSrc.includes('container-name: om-trace;') && traceSrc.includes('@container om-trace (max-width: 560px)'));
  assert.ok(traceSrc.includes('@media (prefers-reduced-motion: reduce)'));
  assert.ok(traceSrc.includes('scheduleBrushRender') && traceSrc.includes('cancelBrush') && traceSrc.includes("win?.addEventListener?.('blur', cancelBrush)"));
  assert.ok(traceSrc.includes('st.query || st.range || st.mode === \'subcall\''));
  assert.ok(traceSrc.includes('buildTraceDataSignature'));
  assert.ok(traceSrc.includes('ya29\\.'));
});

test('v1.0.29 切片47：Agent Collab Hub 容器查询替换 @media、跨重绘搜索/节点保焦、IME/Esc 与零冗余轮询契约', () => {
  const collabSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'agent-collab-hub.js'), 'utf8');
  assert.ok(collabSrc.includes('container-name: om-collab;') && collabSrc.includes('@container om-collab (max-width: 900px)'));
  assert.ok(!/@media\s*\(max-width:/i.test(collabSrc), 'agent-collab-hub 视口 @media(max-width) 应全部升级为容器查询 @container om-collab');
  assert.ok(collabSrc.includes('@media (prefers-reduced-motion: reduce)'));
  assert.ok(collabSrc.includes('function captureFocusSnapshot()') && collabSrc.includes('function restoreFocusSnapshot('));
  assert.ok(collabSrc.includes('function buildCollabDataSignature('));
});

test('v1.0.29 切片48：设置页 @container ag-ns-page 窄右栏自适应 + macOS resignMacAppBundleIfNeeded detritus 自愈 + MCP healthyBackupCount 与 logging/setLevel', async () => {
  const macUtils = require(path.join(ROOT, 'lib', 'macos-binary-utils.js'));

  // 1. 设置页启用 container-name: ag-ns-page 且 accounts 宽页双容器名共存
  const settingsSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'context-settings-ui.js'), 'utf8');
  assert.ok(settingsSrc.includes('container-name: ag-ns-page;'));
  assert.ok(settingsSrc.includes('container-name: accounts ag-ns-page;'));
  assert.ok(settingsSrc.includes('@container ag-ns-page (max-width: 560px)'));

  // 2. macOS resignMacAppBundleIfNeeded 遇 detritus 自动 xattr -cr 并重试成功，遇 entitlements 降级纯净 ad-hoc
  const calls = [];
  let signTries = 0;
  const resDetritus = macUtils.resignMacAppBundleIfNeeded(
    '/Applications/Antigravity.app',
    { isMacAppBundle: true, appBundlePath: '/Applications/Antigravity.app', signatureStatus: 'signed', teamIdentifier: 'TEAM1' },
    {
      _platform: 'darwin',
      _execFileSync: (bin, args) => {
        calls.push([bin, ...args]);
        if (bin === 'codesign' && args.includes('--verify')) {
          if (signTries === 0) throw new Error('invalid signature');
          return '';
        }
        if (bin === 'codesign') {
          signTries += 1;
          if (signTries === 1) {
            const e = new Error('resource fork, Finder information, or similar detritus not allowed');
            e.stderr = e.message;
            throw e;
          }
          return '';
        }
        return '';
      }
    }
  );
  assert.equal(resDetritus.ok, true);
  assert.equal(resDetritus.recovered, true);
  assert.ok(resDetritus.recoverySteps.includes('cleared_xattr_detritus'));
  assert.ok(calls.some((c) => c[0] === 'xattr' && c[1] === '-cr'));

  // 3. MCP healthyBackupCount 准确排除活跃/停用/失效账号，logging/setLevel 严格校验 RFC 5424 级别
  const snap = await mcp.probeAccountsQuotaReadOnly({
    accountsState: {
      accounts: [
        { email: 'a@example.com', isActive: true, planTier: 'PRO', quota: { gemini5hPct: 40 } },
        { email: 'b@example.com', isActive: false, suspended: true, planTier: 'PRO', quota: { gemini5hPct: 90 } },
        { email: 'c@example.com', isActive: false, authInvalid: true, planTier: 'PRO', quota: { gemini5hPct: 90 } },
        { email: 'd@example.com', isActive: false, planTier: 'PRO', quota: { gemini5hPct: 85 } },
        { email: 'e@example.com', isActive: false, planTier: 'ULTRA', quota: { gemini5hPct: 95 } }
      ]
    }
  });
  assert.equal(snap.healthyBackupCount, 2, 'healthyBackupCount 应仅计入健康可用备选账号（排除 active/suspended/authInvalid）');

  const logOk = await mcp.handleMcpJsonRpcMessage({
    jsonrpc: '2.0',
    id: 301,
    method: 'logging/setLevel',
    params: { level: 'warning' }
  });
  assert.deepEqual(logOk.result, {});
  const logBad = await mcp.handleMcpJsonRpcMessage({
    jsonrpc: '2.0',
    id: 302,
    method: 'logging/setLevel',
    params: { level: 'verbose-invalid' }
  });
  assert.equal(logBad.error?.code, -32602);
});

test('v1.0.29 切片49：FSP 预设栏跨重绘保焦与移出清浮层 + MCP 状态健康备选计数/HTML展示 + macOS XDG ~/.config/nvm 探测', async () => {
  const macUtils = require(path.join(ROOT, 'lib', 'macos-binary-utils.js'));

  // 1. MCP getRemoteSwitchStatus 与 HTML 面板均透出 totalAccounts 与 healthyBackupCount
  const statusRes = await mcp.getRemoteSwitchStatus({
    accountsState: {
      accounts: [
        { email: 'cur@example.com', isActive: true, planTier: 'PRO', quota: { gemini5hPct: 30 } },
        { email: 'bak1@example.com', isActive: false, planTier: 'ULTRA', quota: { gemini5hPct: 90 } }
      ]
    }
  });
  assert.equal(statusRes.totalAccounts, 2);
  assert.equal(statusRes.healthyBackupCount, 1);
  const snap = await mcp.probeAccountsQuotaReadOnly({
    accountsState: {
      accounts: [
        { email: 'cur@example.com', isActive: true, planTier: 'PRO', quota: { gemini5hPct: 30 } },
        { email: 'bak1@example.com', isActive: false, planTier: 'ULTRA', quota: { gemini5hPct: 90 } }
      ]
    }
  });
  const html = mcp.renderRemoteAccountsMcpAppHtml(snap);
  assert.ok(html.includes('1 healthy backup') && html.includes('(2 total)'), 'MCP App HTML 应展示健康备选池摘要');

  // 2. macOS XDG ~/.config/nvm 与 $XDG_CONFIG_HOME/nvm 探测
  const xdgNode = '/Users/dev/.config/nvm/versions/node/v22.15.0/bin/node';
  const probedXdg = macUtils.probeMacStandaloneNodePath({
    _platform: 'darwin',
    homeDir: '/Users/dev',
    env: { PATH: '/usr/bin' },
    execPath: '/Applications/Antigravity.app/Contents/MacOS/Electron',
    _existsSync: (p) => p === '/Users/dev/.config/nvm/versions/node' || p === xdgNode,
    _readdirSync: (d) => (d === '/Users/dev/.config/nvm/versions/node' ? ['v22.15.0'] : []),
    _execFileSync: (bin) => {
      if (bin === xdgNode) return 'v22.15.0\n';
      throw new Error('ENOENT');
    }
  });
  assert.equal(probedXdg.ok, true);
  assert.equal(probedXdg.nodePath, xdgNode);
  assert.equal(probedXdg.source, 'nvm');

  // 3. FSP 预设栏保焦、#fsp-root pointerleave 清浮层与秒表节点缓存契约
  const fspSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'full-session-panel.js'), 'utf8');
  assert.ok(fspSrc.includes('let focusRestoreSel = \'\';') && fspSrc.includes('pb.querySelector?.(focusRestoreSel)'));
  assert.ok(fspSrc.includes("addL(fspRootForLeave, 'pointerleave'"));
  assert.ok(fspSrc.includes('st.idleStopwatchEl'));
});

test('v1.0.29 切片50：MCP 对象字典型 pools 兼容 + macOS 复合 flags(adhoc,runtime) 与稳定正式版优先排序 + FSP 全屏条保焦契约', async () => {
  const macUtils = require(path.join(ROOT, 'lib', 'macos-binary-utils.js'));

  // 1. MCP readPoolPct / readPoolResetAt 支持对象字典型 quota.pools
  const dictSnap = await mcp.probeAccountsQuotaReadOnly({
    accountsState: {
      accounts: [
        {
          email: 'dict@example.com',
          isActive: true,
          planTier: 'PRO',
          quota_snapshot: {
            pools: {
              'shared_gemini_main:5h': { remaining_fraction: 0.62, reset_time: '2026-12-15T12:00:00Z' },
              'shared_3p_pool:7d': { remaining_fraction: 0.45, reset_time: '2026-12-20T00:00:00Z' }
            }
          }
        }
      ]
    }
  });
  assert.equal(dictSnap.accounts[0].quotas.gemini5hPct, 62);
  assert.equal(dictSnap.accounts[0].quotas.gemini5hResetAt, '2026-12-15T12:00:00Z');
  assert.equal(dictSnap.accounts[0].quotas.claude7dPct, 45);

  // 2. macOS inspectMacAsarIntegrity 准确识别复合 flags=0x10200(adhoc,runtime)
  const sandboxFlags = makeSandboxDir('ag-v1029-mac-flags-');
  try {
    const fakeApp = path.join(sandboxFlags, 'Antigravity.app');
    fs.mkdirSync(path.join(fakeApp, 'Contents'), { recursive: true });
    fs.writeFileSync(path.join(fakeApp, 'Contents', 'Info.plist'), '<?xml version="1.0"?><plist><dict></dict></plist>', 'utf8');
    const info = macUtils.inspectMacAsarIntegrity(fakeApp, {
      _platform: 'darwin',
      _execFileSync: () => 'CodeDirectory v=20500 size=512 flags=0x10200(adhoc,runtime) hashes=12+2\nSignature=adhoc\n'
    });
    assert.equal(info.signatureStatus, 'adhoc');
    assert.equal(info.hardenedRuntime, true, '复合 flags=0x10200(adhoc,runtime) 必须识别 hardenedRuntime=true');
  } finally {
    fs.rmSync(sandboxFlags, { recursive: true, force: true });
  }

  // 3. macOS probeMacStandaloneNodePath 同版本号正式版优先于 -rc 预发布版
  const stableVerNode = '/Users/dev/.nvm/versions/node/v22.14.0/bin/node';
  const rcVerNode = '/Users/dev/.nvm/versions/node/v22.14.0-rc.1/bin/node';
  const probedStable = macUtils.probeMacStandaloneNodePath({
    _platform: 'darwin',
    homeDir: '/Users/dev',
    env: { PATH: '/usr/bin', NVM_DIR: '/Users/dev/.nvm' },
    execPath: '/Applications/Antigravity.app/Contents/MacOS/Electron',
    _existsSync: (p) => p === '/Users/dev/.nvm/versions/node' || p === stableVerNode || p === rcVerNode,
    _readdirSync: (d) => (d === '/Users/dev/.nvm/versions/node' ? ['v22.14.0-rc.1', 'v22.14.0'] : []),
    _execFileSync: (bin) => {
      if (bin === stableVerNode) return 'v22.14.0\n';
      if (bin === rcVerNode) return 'v22.14.0-rc.1\n';
      throw new Error('ENOENT');
    }
  });
  assert.equal(probedStable.ok, true);
  assert.equal(probedStable.nodePath, stableVerNode, '同主次补丁版本下正式版应优先于 prerelease (-rc)');

  // 4. FSP 全屏条切卡保焦契约
  const fspSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'full-session-panel.js'), 'utf8');
  assert.ok(fspSrc.includes('const wasInFsBar = Boolean(curActive && curActive.closest?.(\'#fsp-fsbar\'))'));
});

test('v1.0.29 切片51：macOS 拦截短命 fnm_multishells 易失路径并落到持久化 fnm Node + MCP 报错反射脱敏与非法 targetMaskedEmail 拦截 + 展示弹窗关闭焦点环', async () => {
  const autostart = require(path.join(ROOT, 'lib', 'autostart.js'));

  // 1. autostart 跳过易失 ~/Library/Caches/fnm_multishells/<pid>/bin/node，自动落到持久化 fnm/node-versions
  const volatileFnm = '/Users/dev/Library/Caches/fnm_multishells/8812_1734162000/bin/node';
  const persistentFnm = '/Users/dev/Library/Application Support/fnm/node-versions/v22.14.0/installation/bin/node';
  assert.equal(autostart.isVolatileOrThirdPartyCacheNodePath(volatileFnm), true);
  assert.equal(autostart.isVolatileOrThirdPartyCacheNodePath(persistentFnm), false);

  const picked = autostart.findStandaloneNodePath({
    platform: 'darwin',
    homeDir: '/Users/dev',
    _isElectron: false,
    _execPath: volatileFnm,
    env: {
      PATH: '/Users/dev/Library/Caches/fnm_multishells/8812_1734162000/bin:/usr/bin',
      FNM_MULTISHELL_PATH: '/Users/dev/Library/Caches/fnm_multishells/8812_1734162000'
    },
    _existsSync: (p) => p === volatileFnm || p === '/Users/dev/Library/Application Support/fnm/node-versions' || p === persistentFnm,
    _readdirSync: (d) => (d === '/Users/dev/Library/Application Support/fnm/node-versions' ? ['v22.14.0'] : []),
    _execFileSync: (bin) => {
      if (bin === persistentFnm || bin === volatileFnm) return 'v22.14.0\n';
      throw new Error('ENOENT');
    }
  });
  assert.equal(picked, persistentFnm, 'macOS LaunchAgent Node 探测必须跳过 fnm_multishells 临时软链并落到持久化 fnm 安装路径');

  // 2. MCP 报错消息绝不原样反射 OAuth 令牌，并严格拦截非字符串 targetMaskedEmail
  const badUri = await mcp.handleMcpJsonRpcMessage({
    jsonrpc: '2.0',
    id: 401,
    method: 'resources/read',
    params: { uri: 'ui://bad?token=ya29.SUPERSECRETTOKEN123456' }
  });
  assert.equal(badUri.error?.code, -32002);
  assert.ok(!String(badUri.error?.message || '').includes('ya29.SUPERSECRETTOKEN'), '未知 URI 报错必须脱敏 OAuth 令牌');

  const badType = await mcp.executeRemoteAccountSwitch(
    { targetMaskedEmail: { bad: true }, confirm: true },
    { allowRemoteSwitch: true, accountsState: { accounts: [{ email: 'a@example.com', isActive: false }] } }
  );
  assert.equal(badType.ok, false);
  assert.equal(badType.code, 'INVALID_TARGET_EMAIL');

  // 3. 双模式展示弹窗关闭按钮具备可见 :focus-visible 焦点环与 :active 反馈
  const crpSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'compact-right-pane.js'), 'utf8');
  assert.ok(crpSrc.includes('.ag-dms-close:focus-visible') && crpSrc.includes('.ag-dms-close:active'));
});

test('v1.0.29 切片52：MCP 2025+ Tool Annotations 语义 + macOS 悬空坏软链 lstat 兜底清理 + FSP 拉伸 HUD 零回流缓存', async () => {
  const macUtils = require(path.join(ROOT, 'lib', 'macos-binary-utils.js'));

  // 1. MCP tools/list 返回标准 Tool Annotations（只读工具标 readOnlyHint:true，切号标 readOnlyHint:false）
  const toolsReadOnly = mcp.getMcpToolDefinitions({ allowRemoteSwitch: false });
  assert.equal(toolsReadOnly.length, 2);
  for (const td of toolsReadOnly) {
    assert.equal(td.annotations?.readOnlyHint, true, `${td.name} 必须声明 readOnlyHint:true`);
    assert.equal(td.annotations?.destructiveHint, false);
    assert.equal(td.annotations?.idempotentHint, true);
  }
  const toolsFull = mcp.getMcpToolDefinitions({ allowRemoteSwitch: true });
  const swTool = toolsFull.find((t) => t.name === 'request_account_switch');
  assert.ok(swTool);
  assert.equal(swTool.annotations?.readOnlyHint, false, 'request_account_switch 必须声明 readOnlyHint:false');

  // 2. macOS resignMacAppBundleWithRecovery 通过 lstat 捕获并清理 existsSync 返回 false 的悬空坏软链
  const unlinked = [];
  const resBrokenLink = macUtils.resignMacAppBundleWithRecovery('/Applications/Antigravity.app', {
    _platform: 'darwin',
    _skipExistsCheck: true,
    staleEntryNames: ['launch'],
    activeEntryName: 'launch-antigravity-meter',
    _existsSync: () => false, // 模拟悬空 symlink 在 existsSync 下返回 false
    _lstatSync: (p) => (String(p).replace(/\\/g, '/').endsWith('/Contents/MacOS/launch') ? { isSymbolicLink: () => true } : (() => { throw new Error('ENOENT'); })()),
    _unlinkSync: (p) => { unlinked.push(String(p).replace(/\\/g, '/')); },
    _execFileSync: () => ''
  });
  assert.equal(resBrokenLink.ok, true);
  assert.equal(resBrokenLink.recovered, true);
  assert.ok(resBrokenLink.recoverySteps.includes('removed_stale_entry:launch'));
  assert.ok(unlinked.some((p) => p.endsWith('/Contents/MacOS/launch')), '必须清理悬空坏软链防止 codesign 报 unsealed contents');

  // 3. FSP showMagGuides 缓存宽度与位置写入去重契约
  const fspSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'full-session-panel.js'), 'utf8');
  assert.ok(fspSrc.includes('hd._cachedW = hd.offsetWidth || 160') && fspSrc.includes('hd._lastLeft !== localX'));
});

test('v1.0.29 切片53：双模式弹窗容器查询与模态焦点闭环 + MCP 严格 Content-Length 与异常隔离 + macOS 失效 LaunchAgent Node 自愈', async () => {
  const autostart = require(path.join(ROOT, 'lib', 'autostart.js'));

  // 1. UI 容器查询与无障碍键盘闭环源码契约（双模式弹窗 + 项目记忆弹窗）
  const crpSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'compact-right-pane.js'), 'utf8');
  assert.ok(crpSrc.includes('container-name: ag-dms-dialog;') && crpSrc.includes('@container ag-dms-dialog (max-width: 620px)'), '双模式弹窗需启用容器查询');
  assert.ok(crpSrc.includes('.ag-dms-btn:focus-visible') && crpSrc.includes('getDialogFocusables') && crpSrc.includes('restorePrevFocus'), '双模式弹窗需支持按钮焦点环、Tab 焦点陷阱与关闭焦点归还');
  const pmSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'project-memory.js'), 'utf8');
  assert.ok(pmSrc.includes('container-name:ag-ws-memory') && pmSrc.includes('@container ag-ws-memory (max-width:560px)') && pmSrc.includes('prefers-reduced-motion:reduce'));

  // 2. MCP 传输层拒绝脏尾随字符 Content-Length 与冲突重复头，且内部异常不静默吞包而是返回脱敏 -32603
  const input1 = new PassThrough();
  const output1 = new PassThrough();
  const chunks1 = [];
  output1.on('data', (c) => chunks1.push(c.toString('utf8')));
  const tr1 = mcp.createMcpStdioTransport({ input: input1, output: output1 });
  input1.write('Content-Length: 12abc\r\n\r\n{"jsonrpc":"2.0"}');
  await tr1.flush();
  const out1 = chunks1.join('');
  assert.ok(out1.includes('-32600') && out1.includes('Invalid Content-Length header'), '必须拦截带非数字尾随字符的畸形 Content-Length');
  tr1.destroy();

  const input2 = new PassThrough();
  const output2 = new PassThrough();
  const chunks2 = [];
  output2.on('data', (c) => chunks2.push(c.toString('utf8')));
  const tr2 = mcp.createMcpStdioTransport({ input: input2, output: output2 });
  input2.write('Content-Length: 10\r\nContent-Length: 20\r\n\r\n{"jsonrpc":"2.0"}');
  await tr2.flush();
  assert.ok(chunks2.join('').includes('-32600'), '必须拦截数值冲突的重复 Content-Length 头');
  tr2.destroy();

  const input3 = new PassThrough();
  const output3 = new PassThrough();
  const chunks3 = [];
  output3.on('data', (c) => chunks3.push(c.toString('utf8')));
  const tr3 = mcp.createMcpStdioTransport({
    input: input3,
    output: output3,
    accountsManager: {
      getPublicState: async () => {
        throw new Error('boom token=ya29.SECRETLEAK999');
      }
    }
  });
  input3.write(JSON.stringify({ jsonrpc: '2.0', id: 5301, method: 'tools/call', params: { name: 'get_accounts_quota', arguments: {} } }) + '\n');
  await tr3.flush();
  const out3 = chunks3.join('');
  assert.ok(out3.includes('"id":5301') && out3.includes('-32603'), '异常请求必须回包脱敏 -32603 避免客户端挂死');
  assert.ok(!out3.includes('ya29.SECRETLEAK999'), '异常回包绝不可泄露 OAuth 令牌');
  tr3.destroy();

  // 3. macOS LaunchAgent 旧 plist 含失效 Homebrew Cellar / 易失 fnm_multishells 时在 os.tmpdir 沙箱原地自愈
  const sandboxHome = makeSandboxDir('ag-v1029-autostart-heal-');
  const prevTestMode = process.env.AG_METER_TEST_MODE;
  process.env.AG_METER_TEST_MODE = '1';
  try {
    const laDir = path.join(sandboxHome, 'Library', 'LaunchAgents');
    fs.mkdirSync(laDir, { recursive: true });
    const plistFile = path.join(laDir, `${autostart.LABEL}.plist`);
    const staleCellarNode = '/opt/homebrew/Cellar/node/22.9.0/bin/node';
    const healthyBrewNode = '/opt/homebrew/bin/node';
    const legacyPlist = `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${autostart.LABEL}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${staleCellarNode}</string>
    <string>/Users/tester/cli.js</string>
    <string>watch</string>
    <string>--chinese</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key>
    <string>/usr/bin:/bin</string>
  </dict>
  <key>ProcessType</key>
  <string>Interactive</string>
  <key>AbandonProcessGroup</key>
  <true/>
</dict>
</plist>`;
    fs.writeFileSync(plistFile, legacyPlist, 'utf8');

    assert.equal(
      autostart.isStaleLaunchAgentNodePath(staleCellarNode, { _existsSync: (p) => p === healthyBrewNode }),
      true,
      '磁盘不存在的旧 Homebrew Cellar 路径应判为失效'
    );
    assert.equal(
      autostart.isStaleLaunchAgentNodePath('/Users/tester/Library/Caches/fnm_multishells/1234/bin/node'),
      true,
      '易失 fnm_multishells 路径应判为失效'
    );

    const launchctlCalls = [];
    const enableRes = await autostart.enableAutostart({
      platform: 'darwin',
      homeDir: sandboxHome,
      nodePath: healthyBrewNode,
      _existsSync: (p) => p === healthyBrewNode,
      exec: (cmd, args) => {
        launchctlCalls.push([cmd, ...args]);
        return '';
      }
    });
    assert.equal(enableRes.ok, true);
    assert.notEqual(enableRes.action, 'already_enabled', '失效 Cellar Node 路径必须触发原地自愈而非误报 already_enabled');
    const healedPlist = fs.readFileSync(plistFile, 'utf8');
    const healedArgs = autostart.readLaunchAgentProgramArguments(healedPlist);
    assert.deepEqual(healedArgs, [healthyBrewNode, '/Users/tester/cli.js', 'watch', '--chinese'], '原地自愈必须替换 Node 并保留原有全部参数');
    assert.ok(healedPlist.includes('/opt/homebrew/bin:/usr/bin:/bin'), '原地自愈应同步在 EnvironmentVariables.PATH 补齐新 Node 目录');
    assert.ok(launchctlCalls.some((c) => c[0] === 'launchctl' && c[1] === 'bootstrap'));
  } finally {
    if (prevTestMode === undefined) delete process.env.AG_METER_TEST_MODE;
    else process.env.AG_METER_TEST_MODE = prevTestMode;
    fs.rmSync(sandboxHome, { recursive: true, force: true });
  }
});

test('v1.0.29 切片54：MCP resetAt 秒/毫秒时间戳归一与脏串拦截 + macOS Info.plist 空 ElectronAsarIntegrity 与作用域算法解析 + FSP 500Hz 心跳快速短路', async () => {
  const macUtils = require(path.join(ROOT, 'lib', 'macos-binary-utils.js'));

  // 1. MCP readPoolResetAt / probeAccountsQuotaReadOnly 正确归一 Unix 秒、毫秒时间戳并过滤非法日期脏串
  const nowMs = Date.UTC(2026, 11, 15, 10, 0, 0);
  const resetSec = Math.floor((nowMs + 3600 * 1000) / 1000); // +1h (秒级)
  const resetMs = nowMs + 7200 * 1000; // +2h (毫秒级)
  const snap = await mcp.probeAccountsQuotaReadOnly({
    nowMs,
    accountsState: {
      accounts: [
        {
          email: 'alice@example.com',
          isActive: true,
          planTier: 'PRO',
          quota: {
            gemini5hPct: 42,
            gemini5hResetAt: resetSec,
            claude5hPct: 80,
            claude5hResetAt: String(resetMs),
            gemini7dPct: 60,
            gemini7dResetAt: 'not-a-date-ya29.SECRET'
          }
        }
      ]
    }
  });
  const acc = snap.accounts[0];
  assert.equal(acc.quotas.gemini5hResetAt, new Date(resetSec * 1000).toISOString(), 'Unix 秒时间戳必须归一为 ISO 8601');
  assert.equal(acc.quotas.claude5hResetAt, new Date(resetMs).toISOString(), '纯数字毫秒字符串必须归一为 ISO 8601');
  assert.equal(acc.quotas.gemini7dResetAt, null, '非法日期脏串必须被过滤返回 null');
  assert.equal(snap.soonestResetAt?.pool, 'gemini5h', 'soonestResetAt 必须正确参与排序并命中最近重置池');
  const html = mcp.renderRemoteAccountsMcpAppHtml(snap);
  assert.ok(html.includes('11:00') && !html.includes('ya29.SECRET'), 'HTML 视图需渲染规范 HH:MM 且不泄露脏串');

  // 2. macOS inspectMacAsarIntegrity 精准区分空 <dict/> 与带其它 algorithm 键的 Info.plist
  const emptyIntegrityPlist = `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
  <key>CustomCrypto</key><dict><key>algorithm</key><string>MD5</string></dict>
  <key>ElectronAsarIntegrity</key><dict/>
</dict></plist>`;
  const rEmpty = macUtils.inspectMacAsarIntegrity('/Applications/Antigravity.app', {
    _platform: 'darwin',
    _existsSync: () => true,
    _readFileSync: () => emptyIntegrityPlist,
    _execFileSync: () => 'code object is not signed at all'
  });
  assert.equal(rEmpty.hasAsarIntegrity, false, '空 <dict/> 的 ElectronAsarIntegrity 不应误判为启用完整性校验');
  assert.equal(rEmpty.integrityAlgorithm, null);
  assert.equal(rEmpty.patchRisk, 'safe');

  const scopedAlgPlist = `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
  <key>UnrelatedSection</key><dict><key>algorithm</key><string>WRONG-ALG</string></dict>
  <key>ElectronAsarIntegrity</key><dict>
    <key>Resources/app.asar</key><dict>
      <key>algorithm</key><string>SHA256</string>
      <key>hash</key><string>deadbeef</string>
    </dict>
  </dict>
</dict></plist>`;
  const rScoped = macUtils.inspectMacAsarIntegrity('/Applications/Antigravity.app', {
    _platform: 'darwin',
    _existsSync: () => true,
    _readFileSync: () => scopedAlgPlist,
    _execFileSync: () => 'Signature=adhoc\nflags=0x10200(adhoc,runtime)'
  });
  assert.equal(rScoped.hasAsarIntegrity, true);
  assert.equal(rScoped.integrityAlgorithm, 'SHA256', '仅可在 ElectronAsarIntegrity 块内提取 algorithm，不得受上游无关 algorithm 键污染');

  // 3. FSP 500Hz 高刷 rAF 快速短路、prefers-reduced-motion 缓存与休眠唤醒 dt 钳制契约
  const fspSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'full-session-panel.js'), 'utf8');
  assert.ok(fspSrc.includes('st.reducedMotionCached = Boolean(rmMq.matches)'), '需缓存 prefers-reduced-motion 状态');
  assert.ok(fspSrc.includes('if (st.lastMotionFrameTs > 0 && (now - st.lastMotionFrameTs) < minStepMs)'), '高刷屏未满步长时需快速短路避免 DOM/账本轮询');
  assert.ok(fspSrc.includes('st.animSec += clampNum((now - prevTs) / 1000, 0, 0.2)'), '需钳制单步相位增量防休眠唤醒波形跳变');
});

test('v1.0.29 切片55：mcp-entry 默认保活模式 Content-Length 双帧/脱敏/批处理 + macOS resignIfNeeded 二级 entitlements 降级 + 速度对比页容器查询', async () => {
  const macUtils = require(path.join(ROOT, 'lib', 'macos-binary-utils.js'));
  const entryMod = await import(pathToFileURL(path.join(ROOT, 'sidecars', 'panel', 'mcp-entry.mjs')).href);

  // 1. mcp-entry 默认保活模式支持 Content-Length 帧（含多字节 UTF-8）、logging/setLevel、批量请求与未知方法脱敏
  const input = new PassThrough();
  const output = new PassThrough();
  const chunks = [];
  output.on('data', (c) => chunks.push(c.toString('utf8')));
  const tr = entryMod.createMcpEntryTransport({ input, output, enableRemoteControl: false });

  const sendFramed = (obj) => {
    const body = JSON.stringify(obj);
    input.write(`Content-Length: ${Buffer.byteLength(body, 'utf8')}\r\n\r\n${body}`);
  };
  sendFramed({ jsonrpc: '2.0', id: 5501, method: 'initialize', params: { protocolVersion: '2025-03-26', clientInfo: { name: '中文客户端' } } });
  sendFramed({ jsonrpc: '2.0', id: 5502, method: 'logging/setLevel', params: { level: 'warning' } });
  sendFramed({ jsonrpc: '2.0', id: 5503, method: 'unknown/ya29.SECRETTOKEN123456' });
  sendFramed([
    { jsonrpc: '2.0', id: 5504, method: 'ping' },
    { jsonrpc: '2.0', id: 5505, method: 'tools/list' }
  ]);
  await tr.flush();
  const rawOut = chunks.join('');
  assert.ok(rawOut.includes('Content-Length:') && rawOut.includes('"id":5501') && rawOut.includes('context-meter-host'), '默认保活模式必须正确响应 Content-Length 帧');
  assert.ok(rawOut.includes('"id":5502') && rawOut.includes('"result":{}'), '默认保活模式需支持 logging/setLevel');
  assert.ok(rawOut.includes('"id":5503') && !rawOut.includes('ya29.SECRETTOKEN'), '保活模式未知方法报错必须脱敏 OAuth 令牌');
  assert.ok(rawOut.includes('"id":5504') && rawOut.includes('"tools":[]'), '保活模式需支持 JSON-RPC 批量请求且保持零工具面');
  tr.destroy();

  // 2. macOS resignMacAppBundleIfNeeded 命中 detritus -> xattr -cr 后二次命中 entitlements 报错自动二级降级
  const calls = [];
  let signAttempt = 0;
  const r2 = macUtils.resignMacAppBundleIfNeeded('/Applications/Antigravity.app', {
    isMacAppBundle: true,
    appBundlePath: '/Applications/Antigravity.app',
    signatureStatus: 'signed',
    teamIdentifier: 'EQHXZ8M8AV'
  }, {
    _platform: 'darwin',
    _execFileSync: (bin, args) => {
      calls.push([bin, ...args]);
      if (bin === 'codesign' && args[0] === '--verify') {
        if (signAttempt < 3) throw new Error('a sealed resource is missing or invalid');
        return '';
      }
      if (bin === 'codesign' && args[0] === '--force') {
        signAttempt += 1;
        if (signAttempt === 1) throw new Error('resource fork, Finder information, or similar detritus not allowed');
        if (signAttempt === 2) throw new Error('entitlements could not be preserved');
        return '';
      }
      if (bin === 'xattr') return '';
      return '';
    }
  });
  assert.equal(r2.ok, true, 'xattr 清场后二次遇 entitlements 报错应二级降级重签成功');
  assert.equal(r2.recovered, true);
  assert.ok(r2.recoverySteps.includes('cleared_xattr_detritus'));
  assert.ok(r2.recoverySteps.includes('fallback_without_preserve_entitlements_after_detritus'));
  assert.ok(calls.some((c) => c[0] === 'codesign' && c[1] === '--force' && !c.includes('--preserve-metadata=entitlements')));

  // 3. 模型速度对比页启用 @container ag-spd-root 窄容器自适应与减动效契约
  const spdSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'model-speed-compare.js'), 'utf8');
  assert.ok(spdSrc.includes('container-name: ag-spd-root;') && spdSrc.includes('@container ag-spd-root (max-width: 820px)'));
  assert.ok(spdSrc.includes('prefers-reduced-motion: reduce'));
});

test('v1.0.29 切片56：热力图全 8 处 @container om-hm-wrap 升级 + MCP JSON-RPC 2.0 通知零回包与 params 校验 + macOS Volta image/XDG_DATA_HOME/相对 AG_NODE_PATH 拦截', async () => {
  const macUtils = require(path.join(ROOT, 'lib', 'macos-binary-utils.js'));

  // 1. 热力图根容器启用 @container om-hm-wrap 且 8 处窄屏媒体查询全部升级为容器查询
  const hmSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'heatmap.js'), 'utf8');
  assert.ok(hmSrc.includes('container-name: om-hm-wrap;'), '热力图根容器必须声明 container-name: om-hm-wrap');
  const containerMatches = hmSrc.match(/@container\s+om-hm-wrap\s*\(max-width:/g) || [];
  assert.ok(containerMatches.length >= 8, `热力图需至少 8 处 @container om-hm-wrap 响应式断点，实际 ${containerMatches.length}`);
  assert.ok(!/@media\s*\(\s*max-width:\s*(?:900|820|780|720|680|520)px\s*\)/.test(hmSrc), '热力图不应残留旧视口宽度 @media 断点');

  // 2. MCP 无 id 通知按 JSON-RPC 2.0 必须零回包且不触发副作用，initialize 拒绝非对象 params
  let probed = false;
  const notifMethods = ['initialize', 'tools/list', 'resources/list', 'resources/templates/list', 'resources/read', 'prompts/list', 'prompts/get', 'tools/call'];
  for (const method of notifMethods) {
    const res = await mcp.handleMcpJsonRpcMessage(
      { jsonrpc: '2.0', method, params: { name: 'get_accounts_quota', uri: mcp.MCP_ACCOUNTS_UI_URI } },
      { accountsManager: { getPublicState: async () => { probed = true; return { accounts: [] }; } } }
    );
    assert.equal(res, null, `无 id 的 ${method} 通知必须返回 null`);
  }
  assert.equal(probed, false, '无 id 通知不得触发多余的账号探测 I/O');

  const badInit = await mcp.handleMcpJsonRpcMessage({ jsonrpc: '2.0', id: 5601, method: 'initialize', params: ['bad'] });
  assert.equal(badInit?.error?.code, -32602, 'initialize 传入数组 params 必须返回 -32602');

  // 3. macOS 拦截相对 AG_NODE_PATH，支持 Volta tools/image/node 回退与 XDG_DATA_HOME/mise|fnm 探测
  const voltaImgBin = '/Users/dev/.volta/tools/image/node/22.15.0/bin/node';
  const rVolta = macUtils.probeMacStandaloneNodePath({
    _platform: 'darwin',
    homeDir: '/Users/dev',
    execPath: '',
    env: { AG_NODE_PATH: './evil-node', PATH: '', VOLTA_HOME: '/Users/dev/.volta' },
    _existsSync: (p) => p === '/Users/dev/.volta/tools/image/node' || p === voltaImgBin || p === './evil-node',
    _readdirSync: (d) => (d === '/Users/dev/.volta/tools/image/node' ? ['22.15.0'] : []),
    _execFileSync: (bin) => {
      if (bin === './evil-node') throw new Error('must not execute relative AG_NODE_PATH');
      if (bin === voltaImgBin) return 'v22.15.0\n';
      throw new Error('ENOENT');
    }
  });
  assert.equal(rVolta.ok, true);
  assert.equal(rVolta.nodePath, voltaImgBin, '相对 AG_NODE_PATH 必须被拦截并正确回退到 Volta tools/image/node 真实二进制');
  assert.equal(rVolta.source, 'volta_image');

  const xdgMiseBin = '/Users/dev/custom-data/mise/installs/node/22.16.0/bin/node';
  const rXdg = macUtils.probeMacStandaloneNodePath({
    _platform: 'darwin',
    homeDir: '/Users/dev',
    execPath: '',
    env: { PATH: '', XDG_DATA_HOME: '/Users/dev/custom-data' },
    _existsSync: (p) => p === '/Users/dev/custom-data/mise/installs/node' || p === xdgMiseBin,
    _readdirSync: (d) => (d === '/Users/dev/custom-data/mise/installs/node' ? ['22.16.0'] : []),
    _execFileSync: (bin) => (bin === xdgMiseBin ? 'v22.16.0\n' : (() => { throw new Error('ENOENT'); })())
  });
  assert.equal(rXdg.ok, true);
  assert.equal(rXdg.nodePath, xdgMiseBin, '必须支持 XDG_DATA_HOME/mise 目录下的 Node 探测');
});
