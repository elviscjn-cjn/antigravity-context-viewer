const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');

const ROOT = __dirname;

function readZipEntryNames(zipBuf) {
  const names = [];
  let offset = 0;
  while (offset + 30 <= zipBuf.length) {
    const sig = zipBuf.readUInt32LE(offset);
    if (sig !== 0x04034b50) break;
    const compSize = zipBuf.readUInt32LE(offset + 18);
    const nameLen = zipBuf.readUInt16LE(offset + 26);
    const extraLen = zipBuf.readUInt16LE(offset + 28);
    const name = zipBuf.slice(offset + 30, offset + 30 + nameLen).toString('utf8');
    names.push(name);
    offset += 30 + nameLen + extraLen + compSize;
  }
  return names;
}

test('品牌改名自动门禁: 用户可见文案、20 语言词典、文档与 plugin.json 不得再出现旧名 Context Meter', () => {
  const pluginManifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'plugin.json'), 'utf8'));
  assert.equal(pluginManifest.name, 'context-viewer');
  assert.equal(pluginManifest.displayName, 'AGY-Context');

  const oldBrandRe = /Context[\s-]+Meter|ContextMeter|com\.ContextMeter/i;
  // 明确允许保留的历史/兼容白名单（不含任何用户可见产品名）
  const allowedLineWhitelist = [
    /AntigravityContextMeter/,
    /__AGContextMeter/,
    /contextMeterAPI/,
    /installContextMeter/,
    /\bcontextMeterTab\b/,
    /ag-context-meter/,
    /new-tab-card-context-meter/,
    /side-panel-plus-context-meter/,
    /ag-plugins-submenu-context-meter/,
    /context-meter:/,
    /\.context-meter-native-plugin\.json/,
    /\.managed-by-context-meter/
  ];

  // 1. 17 个扩展语言 JSON 文件
  const localesDir = path.join(ROOT, 'src', 'renderer', 'locales');
  for (const lf of fs.readdirSync(localesDir).filter(f => f.endsWith('.json')).sort()) {
    const dict = JSON.parse(fs.readFileSync(path.join(localesDir, lf), 'utf8'));
    for (const [k, v] of Object.entries(dict)) {
      if (typeof v !== 'string') continue;
      assert.ok(!oldBrandRe.test(v), `${lf}[${k}] 仍包含旧产品名: ${v}`);
      assert.ok(!/context-meter/i.test(v), `${lf}[${k}] 仍包含旧文件夹名 context-meter: ${v}`);
    }
  }

  // 2. 用户可见渲染源与文档
  const filesToCheck = [
    'src/renderer/i18n.js',
    'src/renderer/template.html',
    'src/renderer/aux-quick-switch.js',
    'src/renderer/compact-right-pane.js',
    'src/renderer/right-pane-session.js',
    'src/renderer/context-inspector.js',
    'README.md',
    'README.en.md',
    'README.ja.md',
    'README.ko.md',
    'README.es.md',
    'DESIGN.md',
    ...fs.readdirSync(path.join(ROOT, 'docs', 'readme')).filter(f => f.endsWith('.md')).sort().map(f => `docs/readme/${f}`)
  ];
  for (const rel of filesToCheck) {
    const full = path.join(ROOT, rel);
    const isJs = /\.(js|mjs|cjs)$/i.test(rel);
    const lines = fs.readFileSync(full, 'utf8').split('\n');
    lines.forEach((line, idx) => {
      const trimmed = line.trim();
      if (trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('/*')) return;
      if (allowedLineWhitelist.some(re => re.test(line))) return;
      if (isJs) {
        const strs = line.match(/(['"`])(?:\\.|(?!\1).)*\1/g) || [];
        for (const lit of strs) {
          if (allowedLineWhitelist.some(re => re.test(lit))) continue;
          assert.ok(!oldBrandRe.test(lit), `${rel}:${idx + 1} 字符串仍含旧产品名: ${lit}`);
        }
      } else {
        assert.ok(!oldBrandRe.test(line), `${rel}:${idx + 1} 仍含旧产品名: ${trimmed.slice(0, 120)}`);
      }
    });
  }

  // 3. cli.js 帮助文本与 macOS 启动器名称
  const cliSrc = fs.readFileSync(path.join(ROOT, 'cli.js'), 'utf8');
  assert.ok(cliSrc.includes('~/.gemini/config/plugins/context-viewer'), 'cli.js 帮助文案须指向 context-viewer');
  assert.ok(!cliSrc.includes('~/.gemini/config/plugins/context-meter'), 'cli.js 帮助文案不得再指向旧目录 context-meter');

  const launcherMod = require(path.join(ROOT, 'launcher-config.js'));
  assert.equal(launcherMod.MAC_NATIVE_LAUNCHER_NAME, 'Antigravity (Context Viewer).app');
  assert.equal(launcherMod.MAC_LEGACY_NATIVE_LAUNCHER_NAME, 'Antigravity (Context Meter).app');
});

test('双插件包校验 + v1.0.13 真实更新代码兼容实测: _plugin.zip 用 context-viewer, _native-plugin.zip 供 1.0.13 成功更新', async () => {
  const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v1014-pack-compat-'));
  try {
    const distDir = path.join(tmpBase, 'dist');
    const packMod = require(path.join(ROOT, 'scripts', 'package-release.js'));
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    const ver = pkg.version;

    const pluginZip = packMod.packagePluginBundle(ver, { distDir });
    const legacyZip = packMod.packageNativePluginBundle(ver, { distDir });

    const pluginEntries = readZipEntryNames(fs.readFileSync(pluginZip.path));
    const legacyEntries = readZipEntryNames(fs.readFileSync(legacyZip.path));

    assert.ok(pluginEntries.length > 20);
    assert.ok(pluginEntries.every(e => e.startsWith('context-viewer/')), '_plugin.zip 全部条目必须位于 context-viewer/ 顶层目录');
    assert.ok(pluginEntries.includes('context-viewer/sidecars/panel/sidecar-i18n.json'), '_plugin.zip 须包含 sidecar-i18n.json');

    assert.ok(legacyEntries.length === pluginEntries.length, '兼容包与新包文件数量应完全一致');
    assert.ok(legacyEntries.every(e => e.startsWith('context-meter/')), '_native-plugin.zip 全部条目必须保持 context-meter/ 顶层目录供 1.0.13 自动更新');

    // 验证用 git v1.0.13 标签中的真实更新代码（meter-collector.js）在临时目录从 _native-plugin.zip 更新成功
    const v1013Dir = path.join(tmpBase, 'v1013-runtime');
    fs.mkdirSync(v1013Dir, { recursive: true });
    const v1013Tree = execFileSync('git', ['ls-tree', '-r', '--name-only', 'v1.0.13'], {
      cwd: ROOT,
      encoding: 'utf8',
      maxBuffer: 16 * 1024 * 1024
    }).split(/\r?\n/).filter(Boolean);
    for (const rel of v1013Tree) {
      if (rel.endsWith('.test.js') || rel.startsWith('docs/') || rel.startsWith('.github/') || rel.startsWith('scripts/')) continue;
      if (!/\.(js|mjs|cjs|json|html|css|sh|bat)$/i.test(rel)) continue;
      const outPath = path.join(v1013Dir, rel);
      fs.mkdirSync(path.dirname(outPath), { recursive: true });
      const content = execFileSync('git', ['show', `v1.0.13:${rel}`], { cwd: ROOT, maxBuffer: 64 * 1024 * 1024 });
      fs.writeFileSync(outPath, content);
    }

    const checksumTxt = `${pluginZip.sha256}  ${pluginZip.name}\n${legacyZip.sha256}  ${legacyZip.name}\n`;
    const checksumUrl = `https://github.com/elviscjn-cjn/antigravity-context-viewer/releases/download/v${ver}/checksums.txt`;
    const legacyZipUrl = `https://github.com/elviscjn-cjn/antigravity-context-viewer/releases/download/v${ver}/${legacyZip.name}`;
    const pluginZipUrl = `https://github.com/elviscjn-cjn/antigravity-context-viewer/releases/download/v${ver}/${pluginZip.name}`;
    const legacyZipBuf = fs.readFileSync(legacyZip.path);
    const pluginZipBuf = fs.readFileSync(pluginZip.path);

    const releaseListPayload = [
      {
        tag_name: `v${ver}`,
        name: `v${ver}`,
        prerelease: false,
        draft: false,
        published_at: '2026-12-08T00:00:00Z',
        html_url: `https://github.com/elviscjn-cjn/antigravity-context-viewer/releases/tag/v${ver}`,
        assets: [
          { name: 'checksums.txt', browser_download_url: checksumUrl },
          { name: pluginZip.name, browser_download_url: pluginZipUrl },
          { name: legacyZip.name, browser_download_url: legacyZipUrl }
        ]
      }
    ];

    const v1013DownloadedUrls = [];
    const mockV1013Fetcher = async (url, opts = {}) => {
      v1013DownloadedUrls.push(url);
      if (String(url).includes('/releases')) {
        if (url === checksumUrl && opts.streamTo) {
          opts.streamTo.end(Buffer.from(checksumTxt, 'utf8'));
          return;
        }
        if (url === legacyZipUrl && opts.streamTo) {
          opts.streamTo.end(legacyZipBuf);
          return;
        }
        if (url === pluginZipUrl && opts.streamTo) {
          opts.streamTo.end(pluginZipBuf);
          return;
        }
        return JSON.stringify(releaseListPayload);
      }
      throw new Error(`Unexpected URL in v1.0.13 update test: ${url}`);
    };

    const targetLegacyInstallDir = path.join(tmpBase, 'mock-home', '.gemini', 'config', 'plugins', 'context-meter');
    const mockStateDir = path.join(tmpBase, 'mock-state');
    fs.mkdirSync(mockStateDir, { recursive: true });

    const v1013Collector = require(path.join(v1013Dir, 'meter-collector.js'));
    const updateRes = await v1013Collector.applyUpdateAsync({
      nativePlugin: true,
      version: ver,
      currentVersion: '1.0.13',
      pluginDir: targetLegacyInstallDir,
      stateDir: mockStateDir,
      homeDir: path.join(tmpBase, 'mock-home'),
      allowNonIsolatedInTest: true,
      _requestGithubUrl: mockV1013Fetcher
    });

    assert.equal(updateRes.ok, true, `v1.0.13 真实更新程序应使用兼容包更新成功: ${JSON.stringify(updateRes)}`);
    assert.equal(updateRes.nativePluginUpdated, true);
    assert.ok(v1013DownloadedUrls.includes(legacyZipUrl), 'v1.0.13 更新程序必须下载 _native-plugin.zip 兼容包');
    const updatedManifest = JSON.parse(fs.readFileSync(path.join(targetLegacyInstallDir, 'plugin.json'), 'utf8'));
    assert.equal(updatedManifest.version, ver);
    assert.equal(updatedManifest.name, 'context-meter', '1.0.13 兼容包更新后留在旧目录时 plugin.json 的 name 应保持 context-meter');

    // 验证当前 1.0.14 更新程序优先下载 _plugin.zip，并识别 context-viewer 顶层目录完成安装
    const v1014DownloadedUrls = [];
    const mockV1014Fetcher = async (url, opts = {}) => {
      v1014DownloadedUrls.push(url);
      if (url === checksumUrl && opts.streamTo) {
        opts.streamTo.end(Buffer.from(checksumTxt, 'utf8'));
        return;
      }
      if (url === pluginZipUrl && opts.streamTo) {
        opts.streamTo.end(pluginZipBuf);
        return;
      }
      if (url === legacyZipUrl && opts.streamTo) {
        opts.streamTo.end(legacyZipBuf);
        return;
      }
      if (String(url).includes('/releases')) {
        return JSON.stringify(releaseListPayload);
      }
      throw new Error(`Unexpected URL in v1.0.14 update test: ${url}`);
    };
    const v1014Home = path.join(tmpBase, 'mock-home-v1014');
    const v1014State = path.join(tmpBase, 'mock-state-v1014');
    fs.mkdirSync(v1014State, { recursive: true });
    const currentCollector = require(path.join(ROOT, 'meter-collector.js'));
    const curUpdateRes = await currentCollector.applyUpdateAsync({
      nativePlugin: true,
      version: ver,
      currentVersion: '1.0.13',
      stateDir: v1014State,
      homeDir: v1014Home,
      allowNonIsolatedInTest: true,
      _requestGithubUrl: mockV1014Fetcher
    });
    assert.equal(curUpdateRes.ok, true, `1.0.14 更新程序应优先使用 _plugin.zip 更新成功: ${JSON.stringify(curUpdateRes)}`);
    assert.ok(v1014DownloadedUrls.includes(pluginZipUrl), '1.0.14 更新程序应优先下载 _plugin.zip');
    assert.ok(!v1014DownloadedUrls.includes(legacyZipUrl), '存在 _plugin.zip 时 1.0.14 不应回退下载 _native-plugin.zip');
    const curInstalledManifest = JSON.parse(fs.readFileSync(path.join(v1014Home, '.gemini', 'config', 'plugins', 'context-viewer', 'plugin.json'), 'utf8'));
    assert.equal(curInstalledManifest.name, 'context-viewer');
    assert.equal(curInstalledManifest.version, ver);

    // 验证运行时读取自身 plugin.json 的 name（同时兼容 context-meter 与 context-viewer）
    const hostGuard = require(path.join(ROOT, 'host-guard.js'));
    assert.equal(hostGuard.resolveSelfPluginName(targetLegacyInstallDir), 'context-meter');
    assert.equal(hostGuard.resolveSelfPluginName(ROOT), 'context-viewer');
  } finally {
    fs.rmSync(tmpBase, { recursive: true, force: true });
  }
});

test('旧文件夹安全迁移与回滚: 受管校验、保留停用状态、不伪造 sidecars/projects、占用失败完整回滚及双目录卸载', async () => {
  const installer = require(path.join(ROOT, 'native-plugin-installer.js'));
  const restoreMod = require(path.join(ROOT, 'restore.js'));
  const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v1014-migrate-'));
  try {
    // 场景 1: 无受管标记的旧目录 -> 必须中止并拒绝移动
    const s1Home = path.join(tmpBase, 's1-home');
    const s1Legacy = path.join(s1Home, '.gemini', 'config', 'plugins', 'context-meter');
    const s1New = path.join(s1Home, '.gemini', 'config', 'plugins', 'context-viewer');
    fs.mkdirSync(s1Legacy, { recursive: true });
    fs.writeFileSync(path.join(s1Legacy, 'plugin.json'), '{"name":"context-meter"}', 'utf8');
    await assert.rejects(
      () => installer.installNativePlugin({
        sourceDir: ROOT,
        homeDir: s1Home,
        stateDir: path.join(tmpBase, 's1-state'),
        configureLauncher: false,
        disableLegacyAutostart: false,
        allowNonIsolatedInTest: true
      }),
      /缺少受管标记/
    );
    assert.equal(fs.existsSync(s1Legacy), true);
    assert.equal(fs.existsSync(s1New), false);

    // 场景 2: 含 .git 的旧目录 -> 必须中止并拒绝移动
    const s2Home = path.join(tmpBase, 's2-home');
    const s2Legacy = path.join(s2Home, '.gemini', 'config', 'plugins', 'context-meter');
    fs.mkdirSync(path.join(s2Legacy, '.git'), { recursive: true });
    fs.writeFileSync(path.join(s2Legacy, installer.NATIVE_PLUGIN_MARKER_FILE), '{"managedBy":"antigravity-context-viewer"}', 'utf8');
    await assert.rejects(
      () => installer.installNativePlugin({
        sourceDir: ROOT,
        homeDir: s2Home,
        stateDir: path.join(tmpBase, 's2-state'),
        configureLauncher: false,
        disableLegacyAutostart: false,
        allowNonIsolatedInTest: true
      }),
      /\.git/
    );
    assert.equal(fs.existsSync(s2Legacy), true);

    // 场景 3: 移动旧目录被占用 (EBUSY) -> 必须完整回滚，不能留下双份插件
    const s3Home = path.join(tmpBase, 's3-home');
    const s3Legacy = path.join(s3Home, '.gemini', 'config', 'plugins', 'context-meter');
    const s3New = path.join(s3Home, '.gemini', 'config', 'plugins', 'context-viewer');
    fs.mkdirSync(s3Legacy, { recursive: true });
    fs.writeFileSync(path.join(s3Legacy, installer.NATIVE_PLUGIN_MARKER_FILE), '{"managedBy":"antigravity-context-viewer"}', 'utf8');
    fs.writeFileSync(path.join(s3Legacy, 'plugin.json'), '{"name":"context-meter"}', 'utf8');
    await assert.rejects(
      () => installer.installNativePlugin({
        sourceDir: ROOT,
        homeDir: s3Home,
        stateDir: path.join(tmpBase, 's3-state'),
        configureLauncher: false,
        disableLegacyAutostart: false,
        allowNonIsolatedInTest: true,
        _fsOps: {
          renameSync: () => { const e = new Error('EBUSY: resource busy'); e.code = 'EBUSY'; throw e; }
        }
      }),
      /EBUSY/
    );
    assert.equal(fs.existsSync(s3Legacy), true, '失败回滚后旧目录必须保持原样');
    assert.equal(fs.existsSync(s3New), false, '失败回滚后不得遗留新创建的 context-viewer 形成双份插件');

    // 场景 4: 正常安全迁移（原停用状态 enabled: false 必须保留，不伪造 sidecars/projects，更新旧路径引用）
    const s4Home = path.join(tmpBase, 's4-home');
    const s4State = path.join(tmpBase, 's4-state');
    const s4PluginsDir = path.join(s4Home, '.gemini', 'config', 'plugins');
    const s4Legacy = path.join(s4PluginsDir, 'context-meter');
    const s4New = path.join(s4PluginsDir, 'context-viewer');
    const s4ConfigPath = path.join(s4Home, '.gemini', 'config', 'config.json');
    const s4SettingsPath = path.join(s4Home, '.gemini', 'settings.json');
    fs.mkdirSync(s4Legacy, { recursive: true });
    fs.writeFileSync(path.join(s4Legacy, installer.NATIVE_PLUGIN_MARKER_FILE), '{"managedBy":"antigravity-context-viewer","version":"1.0.13"}', 'utf8');
    fs.writeFileSync(path.join(s4Legacy, 'plugin.json'), '{"name":"context-meter","version":"1.0.13"}', 'utf8');
    fs.writeFileSync(s4ConfigPath, JSON.stringify({
      plugins: {
        'context-meter': { enabled: false },
        'other-plugin': { enabled: true }
      },
      sidecars: {
        'context-meter/panel': { approved: true }
      }
    }, null, 2), 'utf8');
    fs.writeFileSync(s4SettingsPath, JSON.stringify({
      statusLine: { command: `node "${path.join(s4Legacy, 'cli.js')}" statusline` }
    }, null, 2), 'utf8');

    const res4 = await installer.installNativePlugin({
      sourceDir: ROOT,
      homeDir: s4Home,
      stateDir: s4State,
      configureLauncher: false,
      disableLegacyAutostart: false,
      allowNonIsolatedInTest: true
    });
    assert.equal(res4.ok, true);
    assert.equal(res4.legacyMigration.migrated, true);
    assert.equal(res4.legacyMigration.configMigrated, true);
    assert.equal(res4.legacyMigration.preservedEnabled, false);
    assert.deepEqual(fs.readdirSync(s4PluginsDir), ['context-viewer'], 'plugins 目录内只能保留唯一的 context-viewer');
    assert.ok(fs.existsSync(res4.legacyMigration.backupDir), '旧目录应安全移至 plugins 外的备份目录');
    assert.ok(!res4.legacyMigration.backupDir.startsWith(s4PluginsDir), '备份目录必须在 plugins 目录之外');

    const cfgAfter = JSON.parse(fs.readFileSync(s4ConfigPath, 'utf8'));
    assert.equal(cfgAfter.plugins['context-meter'], undefined);
    assert.equal(cfgAfter.plugins['context-viewer'].enabled, false, '原停用状态迁移后仍须为停用');
    assert.equal(cfgAfter.plugins['other-plugin'].enabled, true, '不得修改其他插件配置');
    assert.equal(cfgAfter.sidecars['context-viewer/panel'], undefined, '不得复制或伪造 sidecars 权限记录');

    const settingsAfter = fs.readFileSync(s4SettingsPath, 'utf8');
    assert.ok(settingsAfter.includes('context-viewer'), '旧目录路径引用应同步更新为 context-viewer');
    assert.ok(!settingsAfter.includes('context-meter'), 'settings.json 不应残留旧插件目录路径');

    // 场景 5: 卸载同时识别新旧两个目录
    const unRes = await installer.uninstallNativePlugin({
      sourceDir: ROOT,
      homeDir: s4Home,
      stateDir: s4State,
      cleanLauncher: false,
      skipHotDispose: true,
      allowNonIsolatedInTest: true
    });
    assert.equal(unRes.ok, true);
    assert.equal(unRes.removed, true);
    assert.equal(fs.existsSync(s4New), false);

    // 验证 restore.unregisterAntigravityPlugin 可清理受管旧目录
    fs.mkdirSync(s4Legacy, { recursive: true });
    fs.writeFileSync(path.join(s4Legacy, '.managed-by-context-meter'), '1', 'utf8');
    const unreg = restoreMod.unregisterAntigravityPlugin({ sourceDir: ROOT, homeDir: s4Home });
    assert.equal(unreg.removed, true);
    assert.equal(fs.existsSync(s4Legacy), false);
  } finally {
    fs.rmSync(tmpBase, { recursive: true, force: true });
  }
});
