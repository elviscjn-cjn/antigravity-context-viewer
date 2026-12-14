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
