'use strict';

/**
 * Issue #304 / PR #305 回归测试：
 * 验证 macOS relaunchDesktopHost 优先经 `open -a` 拉起 `.app` 以保留 Launch Services / Keychain 登录态，
 * 开启免 TUN 代理时经 `open --env` 透传代理环境变量并具备三级回退，
 * 同时对所有分支生成的 POSIX sh 命令执行真实 `sh -n` 静态语法校验。
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const { relaunchDesktopHost } = require('../lib/launcher-config');

/**
 * 捕获 macOS relaunchDesktopHost 传给 `/bin/sh -c` 的完整命令字符串
 */
function captureMacRelaunchCmd(options = {}) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-issue304-mac-'));
  const calls = [];
  const mockSpawn = (cmd, args, opts) => {
    calls.push({ cmd, args, opts });
    return { unref() {} };
  };
  try {
    const res = relaunchDesktopHost({
      platform: 'darwin',
      stateDir: tmp,
      homeDir: tmp,
      appDataDir: tmp,
      allowInTest: true,
      _existsSync: () => true,
      _spawn: mockSpawn,
      ...options
    });
    assert.equal(res.ok, true, 'relaunchDesktopHost 应返回 ok: true');
    assert.equal(calls.length, 1, '应仅触发一次 /bin/sh 子进程调用');
    assert.equal(calls[0].cmd, '/bin/sh');
    assert.equal(calls[0].args[0], '-c');
    return { res, cmd: calls[0].args[1], env: calls[0].opts?.env || {} };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

/**
 * 自动探测本机可用的 POSIX sh 可执行路径（支持 Linux/macOS 与 Windows Git Bash / w64devkit）
 */
function findPosixShell() {
  const candidates = process.platform === 'win32'
    ? [
        'C:\\Program Files\\Git\\bin\\sh.exe',
        'C:\\Program Files\\Git\\usr\\bin\\sh.exe',
        'C:\\Program Files (x86)\\Git\\bin\\sh.exe'
      ]
    : ['/bin/sh', '/usr/bin/sh'];

  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }

  const locator = process.platform === 'win32' ? 'where.exe' : 'which';
  const r = spawnSync(locator, ['sh'], { encoding: 'utf8', windowsHide: true });
  if (r.status === 0 && r.stdout) {
    const found = r.stdout
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find((line) => line && fs.existsSync(line));
    if (found) return found;
  }
  return null;
}

const SAMPLE_PROXY_SPEC = {
  enabled: true,
  proxyUrl: 'http://127.0.0.1:7897',
  redactedProxyUrl: 'http://127.0.0.1:7897',
  chromiumBypass: 'localhost;127.0.0.1;::1',
  envNoProxy: 'localhost,127.0.0.1,::1'
};

test('Issue #304 场景 A：开启免 TUN 代理 + .app 路径，经 open -a --env 透传代理并带三级回退且不含 NODE_USE_ENV_PROXY', () => {
  const { cmd } = captureMacRelaunchCmd({
    execPath: '/Applications/Antigravity.app/Contents/MacOS/Antigravity',
    cdpEnabled: true,
    proxySpec: SAMPLE_PROXY_SPEC
  });

  // 必须包含 open -a 目标 .app Bundle
  assert.ok(cmd.includes("open -a '/Applications/Antigravity.app'"), '应优先使用 open -a 拉起 .app');

  // 校验 open --env 透传所有免 TUN 代理变量与标志
  const expectedEnvPairs = [
    'HTTP_PROXY=http://127.0.0.1:7897',
    'HTTPS_PROXY=http://127.0.0.1:7897',
    'ALL_PROXY=http://127.0.0.1:7897',
    'http_proxy=http://127.0.0.1:7897',
    'https_proxy=http://127.0.0.1:7897',
    'all_proxy=http://127.0.0.1:7897',
    'NO_PROXY=localhost,127.0.0.1,::1',
    'no_proxy=localhost,127.0.0.1,::1',
    'AG_METER_NO_TUN_LAUNCH=1'
  ];
  for (const kv of expectedEnvPairs) {
    assert.ok(cmd.includes(`--env '${kv}'`), `open 命令必须包含 --env '${kv}'`);
  }

  // 提取最终 launch 条件分支（避开 buildPosixProxyProbeLines 前段环境准备分支），校验 open --env 绝不传递 NODE_USE_ENV_PROXY 或 NODE_CHILD_ONLY_ENV_KEYS
  const launchBranchLine = cmd
    .split('\n')
    .filter((line) => line.includes('if [ "$AG_PROXY_USE" = "1" ]; then'))
    .pop();
  assert.ok(launchBranchLine, '应包含 $AG_PROXY_USE 启动条件分支');
  assert.ok(!launchBranchLine.includes('NODE_USE_ENV_PROXY'), '启动分支的 open --env 严禁传递 NODE_USE_ENV_PROXY');
  for (const forbidden of ['ELECTRON_RUN_AS_NODE', 'NODE_OPTIONS', 'NODE_CHANNEL_FD', 'NODE_CHANNEL_SERIALIZATION_MODE', 'NODE_UNIQUE_ID']) {
    assert.ok(!launchBranchLine.includes(forbidden), `启动分支的 open --env 严禁传递 ${forbidden}`);
  }

  // 校验 --args 透传、三级回退结构、旁路直连 --env 以及圆括号包裹的 nohup（杜绝 &;）
  assert.ok(
    launchBranchLine.includes("--args '--remote-debugging-port=0' '--proxy-server=http://127.0.0.1:7897' '--proxy-bypass-list=localhost;127.0.0.1;::1'"),
    '代理分支应经 --args 传递完整 CDP 与代理参数'
  );
  assert.ok(
    launchBranchLine.includes("|| open -a '/Applications/Antigravity.app' --args '--remote-debugging-port=0' '--proxy-server=http://127.0.0.1:7897'"),
    '代理分支应包含不带 --env 的二级 open -a 回退'
  );
  assert.ok(
    launchBranchLine.includes('--env \'AG_METER_PROXY_BYPASSED=1\''),
    '旁路直连分支应经 --env 透传 AG_METER_PROXY_BYPASSED=1'
  );
  assert.ok(
    launchBranchLine.includes('(nohup "$TARGET_BIN"'),
    '回退的 nohup 必须使用子 shell 圆括号包裹'
  );
  assert.ok(!cmd.includes('&;'), '命令字符串中严禁出现非法 POSIX 语法 &;');
});

test('Issue #304 场景 B：关闭免 TUN 代理 + .app 路径，使用 open -a --args 并保留圆括号包裹的 nohup 回退', () => {
  const { cmd } = captureMacRelaunchCmd({
    execPath: '/Applications/Antigravity.app',
    cdpEnabled: true,
    proxySpec: { enabled: false }
  });

  assert.ok(
    cmd.includes("open -a '/Applications/Antigravity.app' --args '--remote-debugging-port=0' >/dev/null 2>&1 || (nohup \"$TARGET_BIN\" '--remote-debugging-port=0' >/dev/null 2>&1 </dev/null &)"),
    '关闭代理时应使用 open -a --args 并在失败时回退至子 shell 包裹的 nohup'
  );
  assert.ok(!cmd.includes('--env '), '关闭代理时不应附加多余的 --env 参数');
  assert.ok(!cmd.includes('&;'), '命令字符串中严禁出现非法 POSIX 语法 &;');
});

test('Issue #304 场景 C：非 .app 裸可执行路径，不调用 open -a 而直接使用圆括号包裹的 nohup', () => {
  const bareWithProxy = captureMacRelaunchCmd({
    execPath: '/usr/local/bin/antigravity',
    cdpEnabled: true,
    proxySpec: SAMPLE_PROXY_SPEC
  });
  assert.ok(!bareWithProxy.cmd.includes('open -a'), '非 .app 裸路径开启代理时不应调用 open -a');
  assert.ok(bareWithProxy.cmd.includes('(nohup "$TARGET_BIN"'), '非 .app 裸路径应走圆括号包裹的 nohup');
  assert.ok(!bareWithProxy.cmd.includes('&;'), '命令字符串中严禁出现非法 POSIX 语法 &;');

  const bareNoProxy = captureMacRelaunchCmd({
    execPath: '/usr/local/bin/antigravity',
    cdpEnabled: true,
    proxySpec: { enabled: false }
  });
  assert.ok(!bareNoProxy.cmd.includes('open -a'), '非 .app 裸路径关闭代理时不应调用 open -a');
  assert.ok(
    bareNoProxy.cmd.includes("(nohup \"$TARGET_BIN\" '--remote-debugging-port=0' >/dev/null 2>&1 </dev/null &)"),
    '非 .app 裸路径关闭代理时应直接使用圆括号包裹的 nohup'
  );
});

test('Issue #304 场景 D：使用真实 POSIX sh -n 静态校验场景 A/B/C 生成的完整命令语法', (t) => {
  const shBin = findPosixShell();
  if (!shBin) {
    t.skip('当前环境未检测到 POSIX sh，跳过 sh -n 静态语法校验');
    return;
  }

  const cases = [
    {
      name: '场景 A（开启免 TUN 代理 + .app 路径）',
      opts: {
        execPath: '/Applications/Antigravity.app/Contents/MacOS/Antigravity',
        cdpEnabled: true,
        proxySpec: SAMPLE_PROXY_SPEC
      }
    },
    {
      name: '场景 A-无 NO_PROXY（开启免 TUN 代理且 envNoProxy 为空 + 含空格路径）',
      opts: {
        execPath: '/Applications/My Custom App/Antigravity.app/Contents/MacOS/Antigravity',
        cdpEnabled: false,
        proxySpec: {
          enabled: true,
          proxyUrl: 'http://127.0.0.1:7897',
          chromiumBypass: '',
          envNoProxy: ''
        }
      }
    },
    {
      name: '场景 B（关闭免 TUN 代理 + .app 路径）',
      opts: {
        execPath: '/Applications/Antigravity.app',
        cdpEnabled: true,
        proxySpec: { enabled: false }
      }
    },
    {
      name: '场景 C-有代理（非 .app 裸路径 + 开启代理）',
      opts: {
        execPath: '/usr/local/bin/antigravity',
        cdpEnabled: true,
        proxySpec: SAMPLE_PROXY_SPEC
      }
    },
    {
      name: '场景 C-无代理（非 .app 裸路径 + 关闭代理）',
      opts: {
        execPath: '/usr/local/bin/antigravity',
        cdpEnabled: true,
        proxySpec: { enabled: false }
      }
    }
  ];

  for (const item of cases) {
    const { cmd } = captureMacRelaunchCmd(item.opts);
    const check = spawnSync(shBin, ['-n', '-c', cmd], {
      encoding: 'utf8',
      windowsHide: true
    });
    assert.equal(
      check.status,
      0,
      `${item.name} 未通过 ${shBin} -n 语法检查 (exitCode=${check.status}): ${check.stderr}`
    );
    assert.equal(
      String(check.stderr || ''),
      '',
      `${item.name} 的 ${shBin} -n 不应产生任何 stderr 输出`
    );
  }
});
