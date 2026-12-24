'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const pkg = require('../package.json');
const packMod = require('../scripts/package-release');
const {
  NATIVE_PLUGIN_MARKER_FILE,
  inspectNativePluginIntegrity,
  inspectNativeMigrationStatus,
  installNativePlugin
} = require('../lib/native-plugin-installer');
const { checkUpdateAsync } = require('../lib/meter-collector');

function makeTmpDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('Issue #510 场景 1: 手动解压新版覆盖旧版 1.1.11 目录导致旧 .context-meter-native-plugin.json 滞留时自动自愈对齐且绝不误报同版本更新', async () => {
  const tmpBase = makeTmpDir('ag-issue510-s1-');
  const homeDir = path.join(tmpBase, 'home');
  const stateDir = path.join(tmpBase, 'state');
  const pluginDir = path.join(homeDir, '.gemini', 'config', 'plugins', 'context-viewer');
  fs.mkdirSync(stateDir, { recursive: true });

  try {
    // 1. 先完整安装当前版本（所有 98 个运行文件均为最新 pkg.version）
    await installNativePlugin({
      sourceDir: ROOT,
      pluginDir,
      homeDir,
      stateDir,
      version: pkg.version,
      skipLegacyFolderMigration: true,
      configureLauncher: false,
      disableLegacyAutostart: false,
      allowNonIsolatedInTest: true
    });

    // 2. 1:1 复现 @TimeseekerKK 手动覆盖升级后的残留现场：
    //    所有真实代码均为新版，唯独隐藏标记文件 .context-meter-native-plugin.json 仍滞留在 1.1.11 且存着旧哈希
    const markerPath = path.join(pluginDir, NATIVE_PLUGIN_MARKER_FILE);
    const staleMarker = {
      managedBy: 'antigravity-context-viewer',
      edition: 'native-plugin',
      pluginName: 'context-viewer',
      version: '1.1.11',
      rendererVersion: '1.1.11',
      installedAt: '2026-12-22T00:00:00.000Z',
      fileDigests: {
        'plugin.json': { size: 123, sha256: '0'.repeat(64) },
        'meter-renderer.js': { size: 456, sha256: 'f'.repeat(64) }
      }
    };
    fs.writeFileSync(markerPath, JSON.stringify(staleMarker, null, 2), 'utf8');

    // 3. 调用 inspectNativeMigrationStatus / inspectNativePluginIntegrity 应自动识别完整手动覆盖并原位自愈 marker
    const migStatus = inspectNativeMigrationStatus({ pluginDir, homeDir, stateDir });
    assert.equal(migStatus.pluginInstalled, true);
    assert.equal(migStatus.installedVersion, pkg.version, 'installedVersion 必须返回自愈后的真实新版而非滞留的 1.1.11');
    assert.equal(migStatus.pluginIntegrity.healthy, true, `完整手动覆盖目录不应误报损坏: ${JSON.stringify(migStatus.pluginIntegrity)}`);
    assert.equal(migStatus.pluginIntegrity.repairNeeded, false);
    assert.equal(migStatus.pluginIntegrity.markerReconciled, true);

    const refreshedMarker = JSON.parse(fs.readFileSync(markerPath, 'utf8'));
    assert.equal(refreshedMarker.version, pkg.version);
    assert.equal(refreshedMarker.rendererVersion, pkg.version);
    assert.equal(refreshedMarker.reconciledFromVersion, '1.1.11');

    // 4. 在线更新检查面对同版本远端 Release 必须返回 hasUpdate: false（不再反复提示重新安装当前版本）
    const releasesPayload = [{
      tag_name: `v${pkg.version}`,
      name: `v${pkg.version}`,
      prerelease: false,
      draft: false,
      published_at: '2026-12-24T00:00:00Z',
      html_url: `https://github.com/elvisc06/antigravity-context-viewer/releases/tag/v${pkg.version}`,
      body: `Release v${pkg.version}`,
      assets: [
        { name: 'checksums.txt', browser_download_url: `https://github.com/elvisc06/antigravity-context-viewer/releases/download/v${pkg.version}/checksums.txt` },
        { name: `antigravity-context-viewer_${pkg.version}_plugin.zip`, browser_download_url: `https://github.com/elvisc06/antigravity-context-viewer/releases/download/v${pkg.version}/antigravity-context-viewer_${pkg.version}_plugin.zip` }
      ]
    }];
    const checkRes = await checkUpdateAsync({
      nativePlugin: true,
      currentVersion: pkg.version,
      rendererVersion: pkg.version,
      pluginDir,
      homeDir,
      stateDir,
      force: true,
      _requestGithubUrl: async () => JSON.stringify(releasesPayload)
    });
    assert.equal(checkRes.ok, true);
    assert.equal(checkRes.hasUpdate, false, `同版本完整手动覆盖后不应再报发现新版: ${JSON.stringify(checkRes)}`);
    assert.equal(checkRes.repairRequired, undefined);
  } finally {
    fs.rmSync(tmpBase, { recursive: true, force: true });
  }
});

test('Issue #510 场景 2: 真损坏/半覆盖目录（如 renderer 版本滞后或文件缺失）严禁误自愈，必须继续触发修复更新', async () => {
  const tmpBase = makeTmpDir('ag-issue510-s2-');
  const homeDir = path.join(tmpBase, 'home');
  const stateDir = path.join(tmpBase, 'state');
  const pluginDir = path.join(homeDir, '.gemini', 'config', 'plugins', 'context-viewer');
  fs.mkdirSync(stateDir, { recursive: true });

  try {
    await installNativePlugin({
      sourceDir: ROOT,
      pluginDir,
      homeDir,
      stateDir,
      version: pkg.version,
      skipLegacyFolderMigration: true,
      configureLauncher: false,
      disableLegacyAutostart: false,
      allowNonIsolatedInTest: true
    });

    // 模拟半覆盖真故障：plugin.json 是新版，但 meter-renderer.js 仍是 1.1.11，marker 也是 1.1.11
    fs.writeFileSync(
      path.join(pluginDir, 'meter-renderer.js'),
      "(function () {\n  const METER_VERSION = '1.1.11';\n})();\n",
      'utf8'
    );
    fs.writeFileSync(
      path.join(pluginDir, NATIVE_PLUGIN_MARKER_FILE),
      JSON.stringify({ version: '1.1.11', rendererVersion: '1.1.11', fileDigests: {} }),
      'utf8'
    );

    const integrity = inspectNativePluginIntegrity(pluginDir);
    assert.equal(integrity.healthy, false, '半覆盖混用版本目录绝不能误自愈为健康');
    assert.equal(integrity.repairNeeded, true);
    assert.ok(integrity.reasons.some((r) => r.startsWith('renderer_version_mismatch:')));
  } finally {
    fs.rmSync(tmpBase, { recursive: true, force: true });
  }
});

test('Issue #510 场景 3: 官方打包产出的 _plugin.zip 与 _native-plugin.zip 源头预置权威 .context-meter-native-plugin.json，手动解压即 100% 健康', () => {
  const tmpBase = makeTmpDir('ag-issue510-s3-');
  const distDir = path.join(tmpBase, 'dist');
  const extractDir = path.join(tmpBase, 'extracted');
  fs.mkdirSync(extractDir, { recursive: true });

  try {
    const pluginBundle = packMod.packagePluginBundle(pkg.version, { distDir });
    if (process.platform === 'win32') {
      execFileSync('powershell.exe', [
        '-NoProfile',
        '-Command',
        `Expand-Archive -LiteralPath '${pluginBundle.path.replace(/'/g, "''")}' -DestinationPath '${extractDir.replace(/'/g, "''")}' -Force`
      ]);
    } else {
      execFileSync('unzip', ['-q', '-o', pluginBundle.path, '-d', extractDir]);
    }

    const unpackedPluginDir = path.join(extractDir, 'context-viewer');
    const unpackedMarkerPath = path.join(unpackedPluginDir, NATIVE_PLUGIN_MARKER_FILE);
    assert.equal(fs.existsSync(unpackedMarkerPath), true, '_plugin.zip 内必须预置 .context-meter-native-plugin.json');

    // 关闭运行时自愈（autoReconcileStaleMarker: false）直接校验 zip 自带 marker 的每个字节与 SHA-256 100% 匹配
    const integrity = inspectNativePluginIntegrity(unpackedPluginDir, { autoReconcileStaleMarker: false });
    assert.equal(integrity.healthy, true, `_plugin.zip 解压后自带 marker 应一次通过完整性摘要校验: ${JSON.stringify(integrity)}`);
    assert.equal(integrity.repairNeeded, false);
    assert.equal(integrity.markerVersion, pkg.version);
    assert.deepEqual(integrity.reasons, []);
  } finally {
    fs.rmSync(tmpBase, { recursive: true, force: true });
  }
});
