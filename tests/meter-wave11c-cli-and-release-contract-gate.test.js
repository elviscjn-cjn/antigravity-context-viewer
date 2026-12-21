'use strict';

/**
 * Wave 11-C 99 进位版本引擎、CLI 参数隔离与发版清洁度脚本全矩阵契约门禁
 *
 * 5 大自动化契约测试组 (共 14 个子测试):
 *   Group 1. 99 进位版本引擎与 SemVer 严格偏序契约 (lib/meter-core.js)
 *   Group 2. 四处版本文件同构一致性与双语 docs/RELEASE_NOTES.md 守卫
 *   Group 3. CLI 参数解析安全边界与 AG_METER_TEST_MODE 路径隔离防线
 *   Group 4. scripts/package-release.js 与 scripts/build-renderer.js 清单完整性与构建产物静态契约
 *   Group 5. 发版清洁度规则引擎与全仓 tests/meter-wave*.test.js 零语法错误/无裸露禁用词总守卫
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const LIB_DIR = path.join(ROOT, 'lib');
const RENDERER_DIR = path.join(ROOT, 'src', 'renderer');
const TESTS_DIR = path.join(ROOT, 'tests');

const meterCore = require(path.join(LIB_DIR, 'meter-core.js'));
const modulesConfig = require(path.join(LIB_DIR, 'modules-config.js'));
const asarEngine = require(path.join(LIB_DIR, 'asar-engine.js'));
const cliMod = require(path.join(ROOT, 'cli.js'));
const buildRendererMod = require(path.join(ROOT, 'scripts', 'build-renderer.js'));
const checkCleanMod = require(path.join(ROOT, 'scripts', 'check-clean.js'));

// 永久禁用词检测正则 (严格使用 Unicode / hex 转义，避免本文件字面量命中)
const BANNED_WORD_RE = new RegExp(
  '\\u9a7e\\u9a76\\u8231|\\u99d5\\u99db\\u8259|cock\\x70it|\\u5723\\u8bde|\\u8056\\u8a95',
  'i'
);

// 早期 wave1~wave3 测试中已存在的禁词自检定义行（仅放行禁词断言定义本身，严禁非自检行或 wave4+ 文件裸露出现）
const LEGACY_SELF_GUARD_ALLOWLIST = new Set([
  'meter-wave1a-fsp-perf-motion.test.js',
  'meter-wave1c-heatmap-insights-perf.test.js',
  'meter-wave2a-billing-extmodels-plan.test.js',
  'meter-wave3a-pills-branch-sidecar.test.js'
]);

const LEGACY_SELF_GUARD_LINE_RE = /(?:const\s+forbidden\w*\s*=|for\s*\(\s*const\s+word\s+of\s+\[|\/\/.*禁用词红线校验)/;

// 个人绝对路径检测正则 (分段拼接避免字面量自触发)
const PERSONAL_PATH_RE = new RegExp(
  '(?:[A-Za-z]:\\\\(?:Users\\\\el' + 'vis|AI_pl' + 'ugin)|/Users/el' + 'vis)',
  'i'
);

// 渲染层未替换构建占位符检测正则
const UNREPLACED_BUILD_PLACEHOLDER_RE = /\/\*\s*@INSERT_[A-Z0-9_]+\s*\*\/|__AG_RENDER_BUILD_ID__|__AG_ANTIGRAVITY_COLOR_SVG_DATA_URI__/g;

function resolveRepoSource(rel) {
  const candidates = [
    path.join(ROOT, rel),
    path.join(ROOT, 'lib', rel),
    path.join(ROOT, 'docs', 'readme', rel),
    path.join(ROOT, 'scripts', 'installers', rel)
  ];
  return candidates.find((p) => fs.existsSync(p)) || candidates[0];
}

function extractStringArray(source, pattern, label) {
  const match = source.match(pattern);
  assert.ok(match, `未能提取数组清单: ${label}`);
  return [...match[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
}

function readCurrentPkgVersion() {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  return {
    version: String(pkg.version || '').trim(),
    displayVersion: String(pkg.displayVersion || '').trim()
  };
}

// =========================================================================
// Group 1: 99 进位版本引擎与 SemVer 严格偏序契约 (lib/meter-core.js)
// =========================================================================
test.describe('Group 1: 99 进位版本引擎与 SemVer 严格偏序契约', () => {
  test('1.1 getNextReleaseVersion 覆盖常规递增、99 进位、二段进位契约、v 前缀与非法输入拒绝', () => {
    const { getNextReleaseVersion } = meterCore;
    assert.equal(typeof getNextReleaseVersion, 'function', 'meter-core 必须导出 getNextReleaseVersion');

    const cases = [
      ['1.0.0', '1.0.1'],
      ['1.0.1', '1.0.2'],
      ['1.0.9', '1.0.10'],
      ['1.0.85', '1.0.86'],
      ['1.0.88', '1.0.89'],
      ['1.0.98', '1.0.99'],
      ['1.0.99', '1.1.0'],
      ['1.1.0', '1.1.1'],
      ['1.1.99', '1.2.0'],
      ['1.9.99', '1.10.0'],
      // 二段进位契约：patch >= 99 时向 minor 进位，不擅自跨主版本 (major 变更由人工决策)
      ['1.99.99', '1.100.0'],
      ['2.0.99', '2.1.0'],
      ['0.9.99', '0.10.0'],
      // 超额 patch 同样按 >= 99 进位归零
      ['1.0.100', '1.1.0'],
      // 带 v 前缀与首尾空白兼容
      ['v1.0.0', '1.0.1'],
      ['v1.0.99', '1.1.0'],
      ['  v1.1.99  ', '1.2.0'],
      ['v1.99.99', '1.100.0'],
      // 带 prerelease 标签按主三段规则生成下一正式版号
      ['1.0.0-alpha.1', '1.0.1'],
      ['1.0.99-beta.2', '1.1.0']
    ];

    for (const [input, expected] of cases) {
      assert.equal(
        getNextReleaseVersion(input),
        expected,
        `getNextReleaseVersion(${JSON.stringify(input)}) 应返回 ${expected}`
      );
    }

    // 非法输入全部返回 null，防止误写入损坏版本号
    for (const invalid of [null, undefined, '', '   ', 123, {}, [], '1.0', '1.0.x', 'v1.0.0.1', 'invalid', '1.0.0+build']) {
      assert.equal(
        getNextReleaseVersion(invalid),
        null,
        `非法版本输入 ${JSON.stringify(invalid)} 应返回 null`
      );
    }
  });

  test('1.2 parseSemver 与 compareVersions 对历史 0.x / 1.0.85 / prerelease 满足严格全序偏序公理', () => {
    const { parseSemver, compareVersions } = meterCore;
    assert.equal(typeof parseSemver, 'function');
    assert.equal(typeof compareVersions, 'function');

    // 解析历史 0.x、带 v 前缀、prerelease 细节校验
    assert.deepEqual(parseSemver('0.8.5'), { major: 0, minor: 8, patch: 5 });
    assert.deepEqual(parseSemver('v1.0.85'), { major: 1, minor: 0, patch: 85 });
    assert.deepEqual(parseSemver('v1.0.85-beta.12'), { major: 1, minor: 0, patch: 85, prerelease: 'beta.12' });
    assert.equal(parseSemver('not-a-version'), null);

    // 严格升序版本全链（覆盖 0.x、prerelease 数字/字典序比较、两位数与 99 进位）
    const orderedChain = [
      '0.8.5',
      '0.8.8',
      '0.9.9',
      '0.9.10',
      '1.0.0-alpha',
      '1.0.0-alpha.1',
      '1.0.0-alpha.beta',
      '1.0.0-beta',
      '1.0.0-beta.2',
      '1.0.0-beta.11',
      '1.0.0-rc.1',
      '1.0.0',
      '1.0.9',
      '1.0.10',
      '1.0.85-beta.1',
      '1.0.85',
      '1.0.99',
      '1.1.0',
      '1.1.99',
      '1.2.0',
      '1.100.0',
      '2.0.0'
    ];

    // 穷举验证自反性、反对称性与严格单调传递性
    for (let i = 0; i < orderedChain.length; i += 1) {
      const vi = orderedChain[i];
      assert.equal(compareVersions(vi, vi), 0, `自反性失败: ${vi}`);
      assert.equal(compareVersions(`v${vi}`, vi), 0, `v 前缀等价性失败: ${vi}`);
      for (let j = i + 1; j < orderedChain.length; j += 1) {
        const vj = orderedChain[j];
        assert.equal(compareVersions(vi, vj), -1, `偏序失败: 期望 ${vi} < ${vj}`);
        assert.equal(compareVersions(vj, vi), 1, `反对称性失败: 期望 ${vj} > ${vi}`);
      }
    }

    // 非法版本与合法版本的降级比较契约
    assert.equal(compareVersions('bad', 'also-bad'), 0);
    assert.equal(compareVersions('bad', '0.0.1'), -1);
    assert.equal(compareVersions('0.0.1', 'bad'), 1);
  });

  test('1.3 filterReleases 正式版与预发布升级通道隔离契约', () => {
    const { filterReleases } = meterCore;
    assert.equal(typeof filterReleases, 'function');

    const mockReleases = [
      { tag_name: 'v1.0.84', draft: false, prerelease: false },
      { tag_name: 'v1.0.85', draft: false, prerelease: false },
      { tag_name: 'v1.0.86-beta.1', draft: false, prerelease: true },
      { tag_name: 'v1.0.86-beta.2', draft: false, prerelease: true },
      { tag_name: 'v1.0.86', draft: false, prerelease: false },
      { tag_name: 'v1.0.99', draft: true, prerelease: false },
      { tag_name: 'v1.1.0', draft: false, prerelease: false },
      { tag_name: 'invalid-tag', draft: false, prerelease: false }
    ];

    // 正式版默认屏蔽 draft 与 prerelease
    const stableUpdates = filterReleases(mockReleases, '1.0.85');
    assert.deepEqual(
      stableUpdates.map((r) => r.tagName),
      ['v1.1.0', 'v1.0.86'],
      '正式版默认应仅返回更高正式版本并按降序排列'
    );

    // 开启 allowBetaUpdates 或当前处于 beta 通道时允许看到 beta 与更高正式版
    const betaChannelUpdates = filterReleases(mockReleases, '1.0.86-beta.1');
    assert.deepEqual(
      betaChannelUpdates.map((r) => r.tagName),
      ['v1.1.0', 'v1.0.86', 'v1.0.86-beta.2'],
      '预发布用户应能平滑升级至后续 beta 或正式版'
    );
  });
});

// =========================================================================
// Group 2: 四处版本文件同构一致性与双语 docs/RELEASE_NOTES.md 守卫
// =========================================================================
test.describe('Group 2: 四处版本文件同构一致性与双语 Release Notes 守卫', () => {
  test('2.1 package.json / plugin.json / ide/vscode/package.json / lib/modules-config.js 四处版本号严格一致', () => {
    const rootPkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    const pluginManifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'plugin.json'), 'utf8'));
    const vscodePkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'ide', 'vscode', 'package.json'), 'utf8'));
    const modulesConfigSrc = fs.readFileSync(path.join(LIB_DIR, 'modules-config.js'), 'utf8');

    const fallbackProjectMatch = modulesConfigSrc.match(/const FALLBACK_PROJECT_VERSION = '([^']+)';/);
    const fallbackDisplayMatch = modulesConfigSrc.match(/const FALLBACK_DISPLAY_VERSION = '([^']+)';/);
    assert.ok(fallbackProjectMatch, 'lib/modules-config.js 必须声明 FALLBACK_PROJECT_VERSION');
    assert.ok(fallbackDisplayMatch, 'lib/modules-config.js 必须声明 FALLBACK_DISPLAY_VERSION');

    const versionEntries = {
      'package.json#version': rootPkg.version,
      'package.json#displayVersion': rootPkg.displayVersion,
      'plugin.json#version': pluginManifest.version,
      'ide/vscode/package.json#version': vscodePkg.version,
      'lib/modules-config.js#PROJECT_VERSION': modulesConfig.PROJECT_VERSION,
      'lib/modules-config.js#DISPLAY_VERSION': modulesConfig.DISPLAY_VERSION,
      'lib/modules-config.js#FALLBACK_PROJECT_VERSION': fallbackProjectMatch[1],
      'lib/modules-config.js#FALLBACK_DISPLAY_VERSION': fallbackDisplayMatch[1]
    };

    const canonical = rootPkg.version;
    const parsedCanonical = meterCore.parseSemver(canonical);
    assert.ok(parsedCanonical, `根版本号 ${canonical} 必须是合法 SemVer`);
    assert.ok(parsedCanonical.major >= 1, `当前正式版主版本号应 >= 1，实际 ${canonical}`);

    for (const [label, val] of Object.entries(versionEntries)) {
      assert.equal(typeof val, 'string', `${label} 必须是字符串`);
      assert.ok(meterCore.parseSemver(val), `${label} (${val}) 必须是合法 SemVer`);
      assert.equal(val, canonical, `版本漂移: ${label} (${val}) !== package.json#version (${canonical})`);
    }

    const nextVer = meterCore.getNextReleaseVersion(canonical);
    assert.ok(nextVer && meterCore.compareVersions(nextVer, canonical) > 0, `下一版本号 ${nextVer} 必须严格大于当前版本 ${canonical}`);
  });

  test('2.2 docs/RELEASE_NOTES.md 包含当前最新版本号的双语 (简体中文 + English) 非空章节', () => {
    const { version } = readCurrentPkgVersion();
    const notesPath = path.join(ROOT, 'docs', 'RELEASE_NOTES.md');
    assert.ok(fs.existsSync(notesPath), 'docs/RELEASE_NOTES.md 必须存在');
    const notesText = fs.readFileSync(notesPath, 'utf8');

    const escapedVer = version.replace(/\./g, '\\.');
    const headingRe = new RegExp(`^#{1,2}\\s+v${escapedVer}\\b.*$`, 'm');
    const headingMatch = headingRe.exec(notesText);
    assert.ok(headingMatch, `docs/RELEASE_NOTES.md 缺少当前最新版本 v${version} 的标题章节`);

    const sectionStart = headingMatch.index;
    const restAfterHeading = notesText.slice(sectionStart + headingMatch[0].length);
    const nextVersionHeading = restAfterHeading.match(/\n#{1,2}\s+v\d+\.\d+\.\d+\b/);
    const currentSection = nextVersionHeading
      ? notesText.slice(sectionStart, sectionStart + headingMatch[0].length + nextVersionHeading.index)
      : notesText.slice(sectionStart);

    const zhIdx = currentSection.search(/简体中文/);
    const enIdx = currentSection.search(/\bEnglish\b/);
    assert.ok(zhIdx >= 0, `v${version} 发布说明章节缺少简体中文段落`);
    assert.ok(enIdx >= 0, `v${version} 发布说明章节缺少 English 段落`);

    const zhBody = zhIdx < enIdx ? currentSection.slice(zhIdx, enIdx) : currentSection.slice(zhIdx);
    const enBody = enIdx > zhIdx ? currentSection.slice(enIdx) : currentSection.slice(enIdx, zhIdx);
    assert.ok(zhBody.replace(/\s+/g, '').length >= 40, `v${version} 简体中文说明正文过短`);
    assert.ok(enBody.replace(/\s+/g, '').length >= 40, `v${version} English 说明正文过短`);
    assert.equal(BANNED_WORD_RE.test(currentSection), false, `v${version} 发布说明章节不得包含永久禁用词`);
  });
});

// =========================================================================
// Group 3: CLI 参数解析安全边界与测试路径隔离契约
// =========================================================================
test.describe('Group 3: CLI 参数解析安全边界与路径隔离防线', () => {
  test('3.1 cli.js parseCliArgs 对帮助、未知命令、未知参数、缺值参数与多余位置参数严格拦截不回落 install', () => {
    const { parseCliArgs } = cliMod;
    assert.equal(typeof parseCliArgs, 'function', 'cli.js 必须导出 parseCliArgs');

    // 帮助请求返回 help + 非 0 退出码
    for (const helpArgs of [['--help'], ['-h'], ['status', '--help'], ['install', '-h']]) {
      const res = parseCliArgs(helpArgs);
      assert.equal(res.cmd, 'help', `${JSON.stringify(helpArgs)} 应解析为 help`);
      assert.equal(res.showHelp, true);
      assert.equal(res.exitCode, 1);
      assert.equal(res.reason, 'help');
    }

    // 未知命令、未知 flag、缺值 flag、多余位置参数绝不静默回落到 install
    const rejectCases = [
      [['unknown-cmd'], 'unknown_command', 'unknown-cmd'],
      [['--evil-flag'], 'unknown_flag', '--evil-flag'],
      [['status', '--not-a-flag'], 'unknown_flag', '--not-a-flag'],
      [['install', '--path'], 'missing_value', '--path'],
      [['status', '--port'], 'missing_value', '--port'],
      [['plugin-status', '--state-dir'], 'missing_value', '--state-dir'],
      [['install-plugin', '--plugin-dir'], 'missing_value', '--plugin-dir'],
      [['status', 'unexpected-extra'], 'unexpected_arg', 'unexpected-extra'],
      [['proxy:set', 'http://127.0.0.1:7897', 'extra-arg'], 'unexpected_arg', 'extra-arg']
    ];

    for (const [argv, expectedReason, expectedArg] of rejectCases) {
      const res = parseCliArgs(argv);
      assert.equal(res.cmd, 'unknown', `${JSON.stringify(argv)} 必须被拒绝而非回落到 ${res.cmd}`);
      assert.equal(res.showHelp, true);
      assert.equal(res.exitCode, 1);
      assert.equal(res.reason, expectedReason, `${JSON.stringify(argv)} reason 不匹配`);
      assert.equal(res.unknownArg, expectedArg, `${JSON.stringify(argv)} unknownArg 不匹配`);
    }

    // 合法命令与参数组合正常通过
    const validCases = [
      [[], 'install'],
      [['status'], 'status'],
      [['check', '--port', '9222'], 'check'],
      [['install', '--path', '/tmp/app.asar', '--pure-meter-only'], 'install'],
      [['plugin-status', '--plugin-dir', '/tmp/p', '--state-dir', '/tmp/s'], 'plugin-status'],
      [['proxy:set', 'http://127.0.0.1:7897'], 'proxy:set'],
      [['usage', '--today', '--json'], 'usage']
    ];

    for (const [argv, expectedCmd] of validCases) {
      const res = parseCliArgs(argv);
      assert.equal(res.cmd, expectedCmd, `${JSON.stringify(argv)} 应解析为 ${expectedCmd}`);
      assert.equal(res.showHelp, false);
      assert.equal(res.exitCode, 0);
      assert.equal(res.reason, null);
    }
  });

  test('3.2 isIsolatedTestPath 与 AG_METER_TEST_MODE=1 严格拦截非隔离路径写盘', () => {
    const { isIsolatedTestPath } = asarEngine;
    assert.equal(typeof isIsolatedTestPath, 'function');

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-w11c-iso-'));
    const prevTestMode = process.env.AG_METER_TEST_MODE;
    try {
      assert.equal(isIsolatedTestPath(tmpDir), true, 'os.tmpdir() 子目录应被识别为隔离测试路径');
      assert.equal(isIsolatedTestPath(path.join(tmpDir, 'nested', 'modules.json')), true);
      assert.equal(isIsolatedTestPath(ROOT), false, '仓库根目录不得被识别为隔离测试路径');
      assert.equal(isIsolatedTestPath(os.homedir()), false, '用户主目录不得被识别为隔离测试路径');
      assert.equal(isIsolatedTestPath(''), false);
      assert.equal(isIsolatedTestPath(null), false);

      process.env.AG_METER_TEST_MODE = '1';
      // 指向非隔离路径时必须 fail-closed 抛错阻止写入
      const nonIsolatedCfg = path.join(ROOT, 'non-existent-w11c-guard-dir', 'modules.json');
      assert.throws(
        () => modulesConfig.saveModulesConfig(modulesConfig.DEFAULT_CONFIG, { configPath: nonIsolatedCfg }),
        /测试模式禁止写入非隔离模块配置路径/,
        'AG_METER_TEST_MODE=1 必须拒绝写入非隔离路径'
      );
      assert.equal(fs.existsSync(nonIsolatedCfg), false, '被拦截的非隔离配置文件不得被创建');

      // 指向隔离临时路径时允许安全写入与读取
      const isolatedCfg = path.join(tmpDir, 'modules.json');
      modulesConfig.saveModulesConfig(modulesConfig.DEFAULT_CONFIG, { configPath: isolatedCfg });
      assert.equal(fs.existsSync(isolatedCfg), true, '隔离临时路径应允许正常写入');
      const loaded = modulesConfig.loadModulesConfig({ configPath: isolatedCfg, bypassCache: true });
      assert.equal(loaded.schemaVersion, modulesConfig.SCHEMA_VERSION);
    } finally {
      if (prevTestMode === undefined) delete process.env.AG_METER_TEST_MODE;
      else process.env.AG_METER_TEST_MODE = prevTestMode;
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

// =========================================================================
// Group 4: package-release.js 与 build-renderer.js 清单完整性与构建产物静态契约
// =========================================================================
test.describe('Group 4: package-release.js 与 build-renderer.js 清单与构建产物静态契约', () => {
  test('4.1 scripts/package-release.js 四清单对齐、6 平台矩阵与 10 项发版资产源存在性', () => {
    const packSrc = fs.readFileSync(path.join(ROOT, 'scripts', 'package-release.js'), 'utf8');
    const installSrc = fs.readFileSync(resolveRepoSource('install.js'), 'utf8');
    const collectorSrc = fs.readFileSync(resolveRepoSource('meter-collector.js'), 'utf8');
    const nativeInstallerSrc = fs.readFileSync(resolveRepoSource('native-plugin-installer.js'), 'utf8');
    const restoreSrc = fs.readFileSync(resolveRepoSource('restore.js'), 'utf8');

    const commonFiles = extractStringArray(packSrc, /const COMMON_FILES = \[([\s\S]*?)\];/, 'COMMON_FILES');
    const installAdditions = extractStringArray(installSrc, /const additions = \[([\s\S]*?)\];/, 'install.js additions');
    const liveRuntimeFiles = extractStringArray(collectorSrc, /const LIVE_RUNTIME_FILES = \[([\s\S]*?)\];/, 'LIVE_RUNTIME_FILES');
    const nativePluginFiles = extractStringArray(nativeInstallerSrc, /const NATIVE_PLUGIN_FILES = \[([\s\S]*?)\];/, 'NATIVE_PLUGIN_FILES');
    const restoreAdditions = extractStringArray(restoreSrc, /const additions = \[([\s\S]*?)\];/, 'restore.js additions');

    // 无重复条目
    assert.equal(new Set(commonFiles).size, commonFiles.length, 'COMMON_FILES 不得存在重复项');
    assert.equal(new Set(nativePluginFiles).size, nativePluginFiles.length, 'NATIVE_PLUGIN_FILES 不得存在重复项');

    // 四清单对齐：install.js 所有依赖必须同步覆盖其余三份清单
    for (const dep of installAdditions) {
      assert.ok(commonFiles.includes(dep), `COMMON_FILES 缺少安装器依赖: ${dep}`);
      assert.ok(liveRuntimeFiles.includes(dep), `LIVE_RUNTIME_FILES 缺少安装器依赖: ${dep}`);
      assert.ok(nativePluginFiles.includes(dep), `NATIVE_PLUGIN_FILES 缺少安装器依赖: ${dep}`);
      assert.ok(restoreAdditions.includes(dep), `restore.js additions 缺少安装器依赖: ${dep}`);
    }

    // 所有声明的源码文件真实存在
    for (const rel of [...commonFiles, ...nativePluginFiles]) {
      assert.ok(fs.existsSync(resolveRepoSource(rel)), `发布清单引用的文件不存在: ${rel}`);
    }

    // 6 平台矩阵与 3 个附加包 + checksums.txt = 10 项官方资产结构验证
    const platNames = [...packSrc.matchAll(/\{\s*name:\s*'([^']+)'/g)].map((m) => m[1]);
    assert.deepEqual(
      platNames,
      ['windows_amd64', 'windows_arm64', 'darwin_amd64', 'darwin_arm64', 'linux_amd64', 'linux_arm64'],
      'PLATFORMS 必须完整覆盖 6 个官方目标平台架构'
    );
    for (const scriptFile of ['install.bat', 'uninstall.bat', 'install.sh', 'uninstall.sh']) {
      assert.ok(fs.existsSync(resolveRepoSource(scriptFile)), `平台安装脚本缺失: ${scriptFile}`);
    }
    assert.ok(fs.existsSync(path.join(ROOT, 'scripts', 'cli-window-helper.cs')), 'Windows 辅助程序源码 scripts/cli-window-helper.cs 缺失');
    assert.match(packSrc, /packagePluginBundle\(/, '必须包含新版插件包打包入口');
    assert.match(packSrc, /packageNativePluginBundle\(/, '必须包含旧版兼容插件包打包入口');
    assert.match(packSrc, /packageVsixBundle\(/, '必须包含 VS Code VSIX 打包入口');
    assert.match(packSrc, /checksums\.txt/, '必须生成 checksums.txt 校验清单');

    // Rust 原生引擎协议版本一致性
    const nativeBinSrc = fs.readFileSync(resolveRepoSource('native-bin.js'), 'utf8');
    const versionRsPath = path.join(ROOT, 'native', 'acv-native', 'src', 'version.rs');
    if (fs.existsSync(versionRsPath)) {
      const jsProto = nativeBinSrc.match(/const NATIVE_PROTOCOL = (\d+);/);
      const rsProto = fs.readFileSync(versionRsPath, 'utf8').match(/pub const PROTOCOL:\s*u32\s*=\s*(\d+);/);
      assert.ok(jsProto && rsProto, '必须声明 NATIVE_PROTOCOL 与 Rust PROTOCOL');
      assert.equal(jsProto[1], rsProto[1], 'lib/native-bin.js 与 native/acv-native/src/version.rs 协议版本不一致');
    }
  });

  test('4.2 scripts/build-renderer.js 引用的全部渲染分片、排除清单与内联资源均真实存在', () => {
    const buildSrc = fs.readFileSync(path.join(ROOT, 'scripts', 'build-renderer.js'), 'utf8');

    // 1. 提取全部 readVerifiedRendererSource 与 readOptionalRendererModule 引用的文件名
    const verifiedRefs = [...buildSrc.matchAll(/readVerifiedRendererSource\([^,]+,\s*'([^']+)'\)/g)].map((m) => m[1]);
    const optionalRefs = [...buildSrc.matchAll(/readOptionalRendererModule\('([^']+)'/g)].map((m) => m[1]);
    const allRefs = Array.from(new Set([...verifiedRefs, ...optionalRefs]));

    assert.ok(allRefs.length >= 55, `渲染层分片数量异常偏少: ${allRefs.length}`);
    for (const fileName of allRefs) {
      const inRenderer = path.join(RENDERER_DIR, fileName);
      const inLib = path.join(LIB_DIR, fileName);
      assert.ok(
        fs.existsSync(inRenderer) || fs.existsSync(inLib),
        `build-renderer.js 引用的源码分片不存在: ${fileName}`
      );
      const actualPath = fs.existsSync(inRenderer) ? inRenderer : inLib;
      assert.ok(fs.statSync(actualPath).size > 0, `渲染层分片文件为空: ${fileName}`);
    }

    // 2. 校验 IDE_EXCLUDED_RENDERER_MODULES 中的每个模块都真实存在于 src/renderer/
    const excludedSet = buildRendererMod.IDE_EXCLUDED_RENDERER_MODULES;
    assert.ok(excludedSet instanceof Set && excludedSet.size >= 25, 'IDE_EXCLUDED_RENDERER_MODULES 必须是非空集合');
    for (const modName of excludedSet) {
      assert.ok(
        fs.existsSync(path.join(RENDERER_DIR, modName)),
        `IDE_EXCLUDED_RENDERER_MODULES 包含不存在的过时模块名: ${modName}`
      );
    }

    // 3. 校验所有内联图片与核心 SVG 资源
    const inlineAssets = [...buildSrc.matchAll(/readInlineAssetDataUri\('([^']+)'/g)].map((m) => m[1]);
    assert.ok(inlineAssets.length >= 6, '内联品牌/展示资源数量不足');
    for (const assetName of inlineAssets) {
      const assetPath = path.join(RENDERER_DIR, 'assets', assetName);
      assert.ok(fs.existsSync(assetPath) && fs.statSync(assetPath).size > 0, `缺失或空内联资源: ${assetName}`);
    }

    const svgPath = path.join(RENDERER_DIR, 'assets', 'antigravity-color.svg');
    assert.ok(fs.existsSync(svgPath), '缺少核心品牌图标 antigravity-color.svg');
    const svgContent = fs.readFileSync(svgPath, 'utf8').trim();
    assert.match(svgContent, /^<svg[\s>]/i, 'antigravity-color.svg 必须以 <svg 开头');
    assert.equal(/<script\b|on[a-z]+\s*=|javascript:/i.test(svgContent), false, 'SVG 不得包含脚本或事件处理器');
  });

  test('4.3 IDE 精简构建 (--target ide) 体积严格小于 8.5 MiB、语法合法且无未替换占位符泄漏', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-w11c-ide-'));
    try {
      const outPath = path.join(tmpDir, 'meter-renderer-ide.js');
      const result = buildRendererMod.buildRenderer({ target: 'ide', targetFile: outPath });
      const { version } = readCurrentPkgVersion();

      assert.equal(result.target, 'ide');
      assert.equal(result.version, version);
      assert.ok(fs.existsSync(outPath), 'IDE 构建产物必须生成');

      const maxIdeBytes = 8.5 * 1024 * 1024;
      assert.ok(result.bytes > 0, 'IDE 构建产物字节数必须 > 0');
      assert.ok(
        result.bytes < maxIdeBytes,
        `IDE 精简构建体积超限: ${(result.bytes / (1024 * 1024)).toFixed(3)} MiB >= 8.500 MiB`
      );

      const content = fs.readFileSync(outPath, 'utf8');
      const leaked = content.match(UNREPLACED_BUILD_PLACEHOLDER_RE) || [];
      assert.deepEqual(leaked, [], `IDE 构建产物存在未替换占位符泄漏: ${leaked.join(', ')}`);
      assert.ok(content.includes(`const METER_VERSION = '${version}';`), 'IDE 构建产物缺少同步的 METER_VERSION');
      assert.doesNotThrow(() => new vm.Script(content, { filename: 'meter-renderer-ide.js' }), 'IDE 构建产物存在 JS 语法错误');

      // 截断标记防护单元测试
      assert.doesNotThrow(() => buildRendererMod.assertNoTruncationMarker('clean.js', 'const ok = 1;\n'));
      assert.throws(
        () => buildRendererMod.assertNoTruncationMarker('broken.js', 'const a = 1;\n// truncated for diff preview\n'),
        (err) => err && err.code === 'ERR_SOURCE_TRUNCATED' && err.line === 2,
        'assertNoTruncationMarker 必须在检测到截断标记时抛出 ERR_SOURCE_TRUNCATED 并携带准确行号'
      );
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test('4.4 桌面完整构建产物无未替换占位符泄漏、包含核心符号且仓库 lib/meter-renderer.js 同步完整', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-w11c-desk-'));
    try {
      const outPath = path.join(tmpDir, 'meter-renderer.js');
      const result = buildRendererMod.buildRenderer({ target: 'desktop', targetFile: outPath });
      const { version } = readCurrentPkgVersion();

      assert.equal(result.target, 'desktop');
      assert.equal(result.version, version);
      assert.ok(result.bytes > 8.5 * 1024 * 1024, '桌面完整版包含 21 国语种包与桌面模块，体积应大于精简版阈值');

      const builtContent = fs.readFileSync(outPath, 'utf8');
      const leaked = builtContent.match(UNREPLACED_BUILD_PLACEHOLDER_RE) || [];
      assert.deepEqual(leaked, [], `桌面完整构建产物存在未替换占位符泄漏: ${leaked.join(', ')}`);
      assert.ok(builtContent.includes(`const METER_VERSION = '${version}';`), '桌面构建产物版本号未同步');
      assert.ok(builtContent.includes('buildNativeSettingsPageHtml'), '桌面构建产物缺少 buildNativeSettingsPageHtml');
      assert.ok(builtContent.includes('createHostSettingsController'), '桌面构建产物缺少 createHostSettingsController');
      assert.ok(result.buildId && /^[0-9a-f]{16}$/.test(result.buildId), '桌面构建产物必须生成 16 位十六进制 buildId');
      assert.doesNotThrow(() => new vm.Script(builtContent, { filename: 'meter-renderer.js' }), '桌面完整构建产物存在 JS 语法错误');

      // 校验仓库内已提交的 lib/meter-renderer.js 同样无未替换占位符泄漏且版本号一致
      const repoBundlePath = path.join(LIB_DIR, 'meter-renderer.js');
      assert.ok(fs.existsSync(repoBundlePath), '仓库 lib/meter-renderer.js 必须存在');
      const repoBundleContent = fs.readFileSync(repoBundlePath, 'utf8');
      const repoLeaked = repoBundleContent.match(UNREPLACED_BUILD_PLACEHOLDER_RE) || [];
      assert.deepEqual(repoLeaked, [], `仓库 lib/meter-renderer.js 存在未替换占位符泄漏: ${repoLeaked.join(', ')}`);
      assert.ok(
        repoBundleContent.includes(`const METER_VERSION = '${version}';`),
        `仓库 lib/meter-renderer.js 版本号未同步到 ${version}`
      );
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

// =========================================================================
// Group 5: 发版清洁度规则引擎与全仓波次测试清洁度总守卫
// =========================================================================
test.describe('Group 5: 发版清洁度规则引擎与全仓波次测试清洁度总守卫', () => {
  test('5.1 scripts/check-clean.js 规则引擎与白名单结构契约校验', () => {
    const whitelistPath = path.join(ROOT, 'scripts', 'check-clean-whitelist.json');
    assert.ok(fs.existsSync(whitelistPath), 'scripts/check-clean-whitelist.json 必须存在');
    const rawWl = JSON.parse(fs.readFileSync(whitelistPath, 'utf8'));
    assert.ok(Array.isArray(rawWl.fileAllowlist), '白名单必须包含 fileAllowlist 数组');
    assert.ok(Array.isArray(rawWl.patternAllowlist), '白名单必须包含 patternAllowlist 数组');

    const wlObj = {
      fileSet: new Set(rawWl.fileAllowlist.map((e) => String(e.path || '').replace(/\\/g, '/'))),
      patterns: rawWl.patternAllowlist.map((e) => ({ id: e.id, reason: e.reason, regex: new RegExp(e.regex, 'gi') }))
    };

    // 干净源码返回 0 阻塞命中
    const cleanRes = checkCleanMod.scanTextContent('lib/sample-clean.js', "'use strict';\nconst status = 'ready';\n", wlObj);
    assert.equal(cleanRes.blocking.length, 0, '干净源码不应产生阻塞级命中');

    // 违规内部工单号与本机个人路径必须被阻塞级命中拦截
    const dirtySample = [
      `const badRef = '${'ELV'}-404';`,
      `const badPath = 'C:\\Users\\${'el' + 'vis'}\\secret.txt';`
    ].join('\n');
    const dirtyRes = checkCleanMod.scanTextContent('lib/sample-dirty.js', dirtySample, wlObj);
    const ruleIds = new Set(dirtyRes.blocking.map((h) => h.rule));
    assert.ok(ruleIds.has('internal-ticket-id'), 'check-clean 必须拦截内部工单号');
    assert.ok(ruleIds.has('local-absolute-path'), 'check-clean 必须拦截本机个人绝对路径');
  });

  test('5.2 全仓 tests/meter-wave*.test.js 零语法错误校验', () => {
    const waveFiles = fs.readdirSync(TESTS_DIR)
      .filter((f) => /^meter-wave.*\.test\.js$/.test(f))
      .sort();

    assert.ok(waveFiles.length >= 45, `全仓波次专项测试数量应 >= 45，实际 ${waveFiles.length}`);
    assert.ok(waveFiles.includes('meter-wave11c-cli-and-release-contract-gate.test.js'), '当前 W11-C 门禁文件必须在扫描列表内');

    const syntaxErrors = [];
    for (const fileName of waveFiles) {
      const fullPath = path.join(TESTS_DIR, fileName);
      const src = fs.readFileSync(fullPath, 'utf8');
      try {
        new vm.Script(src, { filename: fileName });
      } catch (err) {
        syntaxErrors.push(`${fileName}: ${err.message}`);
      }
    }

    assert.deepEqual(syntaxErrors, [], `发现波次测试文件语法错误:\n${syntaxErrors.join('\n')}`);
  });

  test('5.3 全仓 tests/meter-wave*.test.js 无裸露永久禁用词与无本机个人路径泄漏总守卫', () => {
    const waveFiles = fs.readdirSync(TESTS_DIR)
      .filter((f) => /^meter-wave.*\.test\.js$/.test(f))
      .sort();

    const bannedViolations = [];
    const personalPathViolations = [];

    for (const fileName of waveFiles) {
      const fullPath = path.join(TESTS_DIR, fileName);
      const lines = fs.readFileSync(fullPath, 'utf8').split(/\r?\n/);

      for (let i = 0; i < lines.length; i += 1) {
        const line = lines[i];
        const lineNo = i + 1;

        if (BANNED_WORD_RE.test(line)) {
          const isLegacySelfGuardLine = LEGACY_SELF_GUARD_ALLOWLIST.has(fileName) && LEGACY_SELF_GUARD_LINE_RE.test(line);
          if (!isLegacySelfGuardLine) {
            bannedViolations.push(`${fileName}:${lineNo}: ${line.trim().slice(0, 120)}`);
          }
        }

        if (PERSONAL_PATH_RE.test(line)) {
          personalPathViolations.push(`${fileName}:${lineNo}: ${line.trim().slice(0, 120)}`);
        }
      }
    }

    assert.deepEqual(
      bannedViolations,
      [],
      `发现裸露永久禁用词命中:\n${bannedViolations.join('\n')}`
    );
    assert.deepEqual(
      personalPathViolations,
      [],
      `发现波次测试文件包含本机个人绝对路径:\n${personalPathViolations.join('\n')}`
    );
  });
});
