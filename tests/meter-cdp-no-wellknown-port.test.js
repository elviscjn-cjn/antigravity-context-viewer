'use strict';

process.env.AG_METER_TEST_MODE = '1';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const localApi = require('../lib/local-api');
const cli = require('../cli');
const {
  generatePosixNoTunLauncher,
  createStandaloneNoTunLauncher,
  normalizeLauncherCdpPort
} = require('../lib/meter-proxy');

const FIXED_POOL = [58321, 58322, 58323, 58324, 58325];

/**
 * 在临时覆盖的环境变量下执行回调（值为 undefined 表示删除），结束后无条件还原。
 */
async function withEnv(patch, fn) {
  const saved = {};
  for (const key of Object.keys(patch)) {
    saved[key] = Object.prototype.hasOwnProperty.call(process.env, key) ? process.env[key] : undefined;
    if (patch[key] === undefined) delete process.env[key];
    else process.env[key] = patch[key];
  }
  try {
    return await fn();
  } finally {
    for (const key of Object.keys(saved)) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  }
}

test('CDP 安全收口: 固定端口池默认关闭，仅 AG_CDP_LEGACY_PORTS=1 或 includeCandidatePorts:true 显式开启', () => {
  assert.deepEqual(localApi.HANS_CANDIDATE_PORTS, FIXED_POOL);
  assert.equal(localApi.LEGACY_CDP_PORTS_ENV, 'AG_CDP_LEGACY_PORTS');

  assert.equal(localApi.isLegacyCdpPortPoolEnabled({}, {}), false, '默认必须关闭');
  assert.equal(localApi.isLegacyCdpPortPoolEnabled(undefined, {}), false);
  assert.equal(localApi.isLegacyCdpPortPoolEnabled({}, { AG_CDP_LEGACY_PORTS: '1' }), true);
  assert.equal(localApi.isLegacyCdpPortPoolEnabled({}, { AG_CDP_LEGACY_PORTS: ' 1 ' }), true);
  assert.equal(localApi.isLegacyCdpPortPoolEnabled({}, { AG_CDP_LEGACY_PORTS: 'true' }), false, '仅接受字面量 1');
  assert.equal(localApi.isLegacyCdpPortPoolEnabled({}, { AG_CDP_LEGACY_PORTS: '0' }), false);
  assert.equal(localApi.isLegacyCdpPortPoolEnabled({ includeCandidatePorts: true }, {}), true);
  assert.equal(
    localApi.isLegacyCdpPortPoolEnabled({ includeCandidatePorts: false }, { AG_CDP_LEGACY_PORTS: '1' }),
    false,
    '调用方显式 false 优先于环境变量'
  );

  const resolve = localApi.resolveLegacyCandidatePorts;
  assert.deepEqual(resolve({}, { inIsolatedTest: false, env: {} }), [], '生产环境默认不探测任何固定端口');
  assert.deepEqual(resolve({}, { inIsolatedTest: false, env: { AG_CDP_LEGACY_PORTS: '1' } }), FIXED_POOL);
  assert.deepEqual(resolve({ includeCandidatePorts: true }, { inIsolatedTest: false, env: {} }), FIXED_POOL);
  assert.deepEqual(
    resolve({ includeCandidatePorts: true }, { inIsolatedTest: true, env: { AG_CDP_LEGACY_PORTS: '1' } }),
    [],
    '隔离测试环境下始终不触碰宿主机真实端口'
  );
  const copy = resolve({ includeCandidatePorts: true }, { inIsolatedTest: false, env: {} });
  copy.push(1);
  assert.deepEqual(localApi.HANS_CANDIDATE_PORTS, FIXED_POOL, '返回值必须是副本，不能污染常量');

  // 两处发现入口都必须经由统一开关，不能残留「默认探测、仅 false 才关闭」的旧判定
  const src = fs.readFileSync(path.join(__dirname, '..', 'lib', 'local-api.js'), 'utf8');
  assert.equal(/includeCandidatePorts\s*!==\s*false/.test(src), false);
  assert.equal((src.match(/resolveLegacyCandidatePorts\(options, \{ inIsolatedTest \}\)/g) || []).length, 2);
});

test('CDP 安全收口: 候选端口只来自显式端口与 DevToolsActivePort', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-cdp-trust-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));
  const emptyAppData = path.join(tmpDir, 'empty');
  const appData = path.join(tmpDir, 'appdata');
  fs.mkdirSync(emptyAppData, { recursive: true });
  fs.mkdirSync(path.join(appData, 'Antigravity'), { recursive: true });
  fs.writeFileSync(path.join(appData, 'Antigravity', 'DevToolsActivePort'), '41234\n/devtools/browser/mock-guid', 'utf8');

  await withEnv({ AG_CDP_PORT: undefined, AG_CDP_LEGACY_PORTS: undefined }, async () => {
    assert.deepEqual(localApi.getCandidateCdpPorts({ appDataDir: emptyAppData }), []);
    assert.deepEqual(localApi.getCandidateCdpPorts({ appDataDir: appData }), [41234]);
    assert.deepEqual(localApi.getCandidateCdpPorts({ appDataDir: appData, port: 40001 }), [40001, 41234]);
    assert.deepEqual(
      localApi.getCandidateCdpPorts({ appDataDir: appData, port: 40001, strictPort: true }),
      [40001],
      'strictPort 仅使用显式端口'
    );
    await assert.rejects(
      localApi.discoverAntigravityCdp({ appDataDir: emptyAppData }),
      /尚未就绪/,
      '没有可信端口来源时必须直接失败，而不是去探测固定端口'
    );
  });
});

test('CDP 安全收口: pickAvailableCdpPort 默认使用系统临时端口，固定端口池仅作回退', async () => {
  await withEnv({ AG_CDP_PORT: undefined, AG_CDP_LEGACY_PORTS: undefined }, async () => {
    // 1. 显式端口原样使用
    assert.equal(await cli.pickAvailableCdpPort(45678, { _allocateEphemeralPort: async () => 40123 }), 45678);

    // 2. 默认走系统临时端口，完全不触碰固定端口池
    let poolProbes = 0;
    const picked = await cli.pickAvailableCdpPort(null, {
      _allocateEphemeralPort: async () => 40123,
      _isPortFree: async () => { poolProbes += 1; return true; }
    });
    assert.equal(picked, 40123);
    assert.equal(poolProbes, 0, '默认路径不得探测固定端口池');

    // 3. 临时端口申请失败时回退固定端口池，并跳过被占端口
    const fallback = await cli.pickAvailableCdpPort(null, {
      _allocateEphemeralPort: async () => null,
      _isPortFree: async (p) => p !== 58321
    });
    assert.equal(fallback, 58322);

    // 4. 调用方显式开启兼容模式时恢复「固定端口池优先」
    const legacyByOption = await cli.pickAvailableCdpPort(null, {
      includeCandidatePorts: true,
      _allocateEphemeralPort: async () => 40123,
      _isPortFree: async () => true
    });
    assert.equal(legacyByOption, 58321);

    // 5. 测试模式且未注入任何桩时保持确定性返回值，不触碰真实网络栈
    assert.equal(await cli.pickAvailableCdpPort(null, {}), 58321);
  });

  // 6. 环境变量开启兼容模式：固定端口池优先，全部被占时再申请临时端口
  await withEnv({ AG_CDP_PORT: undefined, AG_CDP_LEGACY_PORTS: '1' }, async () => {
    assert.equal(await cli.pickAvailableCdpPort(null, {
      _allocateEphemeralPort: async () => 40999,
      _isPortFree: async (p) => p === 58323
    }), 58323);
    assert.equal(await cli.pickAvailableCdpPort(null, {
      _allocateEphemeralPort: async () => 40999,
      _isPortFree: async () => false
    }), 40999);
  });

  // 7. 非测试模式下真实向系统申请回环临时端口（仅瞬时绑定 127.0.0.1:0 后释放）
  await withEnv({ AG_METER_TEST_MODE: undefined, NODE_ENV: undefined, AG_CDP_PORT: undefined, AG_CDP_LEGACY_PORTS: undefined }, async () => {
    const real = await cli.pickAvailableCdpPort(null, {});
    assert.ok(Number.isInteger(real) && real >= 1 && real <= 65535, `应返回合法端口，实际为 ${real}`);
  });
});

test('CDP 安全收口: 手动启动指引默认使用 --remote-debugging-port=0，显式端口保持不变', async () => {
  const macTarget = {
    platform: 'darwin',
    appBundlePath: '/Applications/Antigravity.app',
    execPath: '/Applications/Antigravity.app/Contents/MacOS/Antigravity'
  };
  const winTarget = { platform: 'win32', appBundlePath: null, execPath: 'C:\\Apps\\Antigravity\\Antigravity.exe' };
  const linuxTarget = { platform: 'linux', appBundlePath: null, execPath: '/opt/antigravity/antigravity' };

  await withEnv({ AG_CDP_PORT: undefined }, async () => {
    assert.equal(cli.formatManualCdpLaunchCommand(macTarget), 'open -a Antigravity --args --remote-debugging-port=0');
    assert.equal(cli.formatManualCdpLaunchCommand(winTarget), '& "C:\\Apps\\Antigravity\\Antigravity.exe" --remote-debugging-port=0');
    assert.equal(cli.formatManualCdpLaunchCommand(linuxTarget), '"/opt/antigravity/antigravity" --remote-debugging-port=0');
    assert.match(cli.formatDirectMacCdpLaunchCommand(macTarget), /Contents\/MacOS\/Antigravity" --remote-debugging-port=0$/);

    const guide = cli.buildManualCdpRestartGuidance(null, { platform: 'darwin', _hostTarget: macTarget });
    assert.equal(guide.port, 0);
    assert.equal(guide.command, 'open -a Antigravity --args --remote-debugging-port=0');
    assert.equal(guide.command.includes('58321'), false);
    const joined = guide.lines.join('\n');
    assert.match(joined, /--remote-debugging-port=0/);
    assert.match(joined, /AG_CDP_LEGACY_PORTS=1/, '应提示旧固定端口用户的兼容开关');
    assert.match(joined, /--port <端口>/);

    const explicit = cli.buildManualCdpRestartGuidance(null, { platform: 'darwin', _hostTarget: macTarget, port: 45678 });
    assert.equal(explicit.port, 45678);
    assert.equal(explicit.command, 'open -a Antigravity --args --remote-debugging-port=45678');
  });

  await withEnv({ AG_CDP_PORT: '45679' }, async () => {
    const fromEnv = cli.buildManualCdpRestartGuidance(null, { platform: 'linux', _hostTarget: linuxTarget });
    assert.equal(fromEnv.port, 45679);
    assert.match(fromEnv.command, /--remote-debugging-port=45679$/);
  });
});

test('CDP 安全收口: macOS/Linux 独立免 TUN 启动器默认不再固定 58321', (t) => {
  assert.equal(normalizeLauncherCdpPort(undefined), 0);
  assert.equal(normalizeLauncherCdpPort(null), 0);
  assert.equal(normalizeLauncherCdpPort(0), 0);
  assert.equal(normalizeLauncherCdpPort(58329), 58329);
  assert.equal(normalizeLauncherCdpPort('58329'), 58329);
  assert.equal(normalizeLauncherCdpPort(-1), 0);
  assert.equal(normalizeLauncherCdpPort(70000), 0);
  assert.equal(normalizeLauncherCdpPort(1.5), 0);
  assert.equal(normalizeLauncherCdpPort('abc'), 0);
  assert.equal(normalizeLauncherCdpPort("0'; touch /tmp/pwned; '"), 0);

  const base = { exePath: '/opt/antigravity/antigravity', proxyUrl: 'http://127.0.0.1:7897', noProxy: 'localhost' };

  // 1. 默认：代理可用与代理被跳过两条 exec 分支都使用系统分配端口
  const shDefault = generatePosixNoTunLauncher(base);
  assert.equal((shDefault.match(/--remote-debugging-port='0'/g) || []).length, 2);
  assert.equal(shDefault.includes('58321'), false);

  // 2. 调用方显式指定端口时保持原行为
  const shExplicit = generatePosixNoTunLauncher({ ...base, cdpPort: 58329 });
  assert.equal((shExplicit.match(/--remote-debugging-port='58329'/g) || []).length, 2);
  assert.equal(shExplicit.includes("--remote-debugging-port='0'"), false);

  // 3. 非法端口输入回落为 0，不会原样拼进脚本
  const shInvalid = generatePosixNoTunLauncher({ ...base, cdpPort: '9222 --inspect' });
  assert.equal((shInvalid.match(/--remote-debugging-port='0'/g) || []).length, 2);
  assert.equal(shInvalid.includes('--inspect'), false);

  // 4. macOS .app 包装器：未显式指定端口时不再向 launcher:run 传固定 --port
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-cdp-notun-'));
  t.after(() => fs.rmSync(tmpRoot, { recursive: true, force: true }));
  const fakeExe = path.join(tmpRoot, 'Antigravity');
  fs.writeFileSync(fakeExe, '#!/bin/sh\n', 'utf8');
  const buildMacLauncher = (name, extra = {}) => createStandaloneNoTunLauncher({
    platform: 'darwin',
    exePath: fakeExe,
    proxyUrl: 'http://127.0.0.1:7897',
    noProxy: 'localhost',
    stateDir: path.join(tmpRoot, name, 'state'),
    outDir: path.join(tmpRoot, name, 'out'),
    appDir: path.join(tmpRoot, name, 'apps'),
    _execFileSync: () => '',
    ...extra
  });
  const readAppExec = (res) => fs.readFileSync(
    path.join(res.shortcutPath, 'Contents', 'MacOS', 'launch-antigravity-no-tun'),
    'utf8'
  );

  const macDefault = buildMacLauncher('default');
  assert.equal(macDefault.ok, true);
  assert.match(fs.readFileSync(macDefault.launcherPath, 'utf8'), /--remote-debugging-port='0'/);
  const defaultExec = readAppExec(macDefault);
  assert.match(defaultExec, /launcher:run --no-tun --no-relaunch/);
  assert.equal(/launcher:run --port/.test(defaultExec), false);
  assert.equal(defaultExec.includes('58321'), false);

  const macExplicit = buildMacLauncher('explicit', { cdpPort: 58329 });
  assert.match(fs.readFileSync(macExplicit.launcherPath, 'utf8'), /--remote-debugging-port='58329'/);
  assert.match(readAppExec(macExplicit), /launcher:run --port 58329 --no-tun --no-relaunch/);
});
