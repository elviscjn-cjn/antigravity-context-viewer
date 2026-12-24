'use strict';
require('./check-release-manifest');
/**
 * Cross-Platform Release Packager for Antigravity Context & Token Viewer (Pure Node.js Engine)
 * Builds 6 platform-specific zip bundles and generates checksums.txt matching standard GitHub Release layout.
 */

const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { crc32, deflateRawSync } = require('zlib');
const { execFileSync, spawnSync } = require('child_process');

const ROOT_DIR = path.resolve(__dirname, '..');
const outDirArgIdx = process.argv.indexOf('--out-dir');
const DIST_DIR = outDirArgIdx !== -1 && process.argv[outDirArgIdx + 1]
  ? path.resolve(process.argv[outDirArgIdx + 1])
  : (process.env.DIST_DIR ? path.resolve(process.env.DIST_DIR) : path.join(ROOT_DIR, 'dist', 'release'));

const COMMON_FILES = [
  'cli.js',
  'install.js',
  'restore.js',
  'native-plugin-installer.js',
  'launcher-config.js',
  'cloudcode-proxy.js',
  'custom-generation.js',
  'model-pricing.js',
  'provider-catalog.js',
  'custom-models.js',
  'model-icons.js',
  'role-picker.js',
  'swarm-native-bridge.js',
  'live-host.js',
  'live-i18n.js',
  'host-recovery.js',
  'host-guard.js',
  'local-api.js',
  'meter-main.js',
  'meter-core.js',
  'meter-renderer.js',
  'meter-collector.js',
  'meter-storage.js',
  'meter-proxy.js',
  'meter-cli-launcher.js',
  'meter-cli-monitor.js',
  'meter-cli-adapter.js',
  'meter-cli-companion.js',
  'meter-cli-ui.js',
  'meter-context-unlock.js',
  'meter-enhance.js',
  'meter-rehydrate.js',
  'native-bin.js',
  'meter-autoguard.js',
  'meter-accounts.js',
  'meter-webhook.js',
  'meter-mcp.js',
  'meter-config-sync.js',
  'meter-task-quota.js',
  'meter-quota-ledger.js',
  'meter-next-prompt.js',
  'meter-quota-autostart.js',
  'meter-step-translator.js',
  'meter-star-badge.js',
  'meter-community-submit.js',
  'meter-metrics-spec.js',
  'meter-session-batch.js',
  'meter-session-storage-stats.js',
  'meter-session-search-index.js',
  'meter-session-export.js',
  'meter-file-reveal.js',
  'meter-workspace-fs.js',
  'meter-media-preview.js',
  'autostart.js',
  'macos-binary-utils.js',
  'wsl-bridge-utils.js',
  'attachment_scan.py',
  'asar-engine.js',
  'modules-config.js',
  'launch-proxy-probe.js',
  'modular-installer.js',
  'mcp_config.json',
  'sidecars/panel/sidecar.json',
  'sidecars/panel/main.mjs',
  'sidecars/panel/mcp-entry.mjs',
  'sidecars/panel/sidecar-ui.html',
  'sidecars/panel/sidecar-ui.js',
  'sidecars/panel/sidecar-ui.css',
  'sidecars/panel/sidecar-i18n.json',
  'i18n/zh-CN.json',
  'i18n/i18n-runtime.js',
  'rehydrate/README.md',
  'rehydrate/rehydrate_after_compact.py',
  'rehydrate/silent_turn_nudge.py',
  'autoguard/auto_guard_hook.js',
  'unlock/README.md',
  'unlock/language-server/README.md',
  'unlock/language-server/patch-language_server.py',
  'unlock/agy-cli/README.md',
  'unlock/agy-cli/README-Windows.md',
  'unlock/agy-cli/FINDINGS.md',
  'unlock/agy-cli/agy-patch.py',
  'unlock/agy-cli/apply.sh',
  'unlock/agy-cli/verify_tui.py',
  'package.json',
  'plugin.json',
  'assets/logo.png',
  'README.md',
  'README.zh-CN.md',
  'README.en.md',
  'README.ja.md',
  'README.ko.md',
  'README.es.md',
  'AGENTS.md',
  'CONTRIBUTING.md',
  'THIRD_PARTY_NOTICES.md',
  'LICENSE'
];

const PLATFORMS = [
  { name: 'windows_amd64', nativeKey: 'win32-x64', scripts: ['install.bat', 'uninstall.bat', 'scripts/cli-window-helper.exe'] },
  { name: 'windows_arm64', nativeKey: 'win32-arm64', scripts: ['install.bat', 'uninstall.bat', 'scripts/cli-window-helper.exe'] },
  { name: 'darwin_amd64', nativeKey: 'darwin-x64', scripts: ['install.sh', 'uninstall.sh'] },
  { name: 'darwin_arm64', nativeKey: 'darwin-arm64', scripts: ['install.sh', 'uninstall.sh'] },
  { name: 'linux_amd64', nativeKey: 'linux-x64', scripts: ['install.sh', 'uninstall.sh'] },
  { name: 'linux_arm64', nativeKey: 'linux-arm64', scripts: ['install.sh', 'uninstall.sh'] }
];

function sha256File(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function supportsCscDeterministicFlag(cscExe) {
  if (!cscExe || !fs.existsSync(cscExe)) return false;
  try {
    const out = execFileSync(cscExe, ['/help'], { encoding: 'utf8', stdio: 'pipe', windowsHide: true });
    return /(?:^|\s)[/-]deterministic\b/i.test(String(out || ''));
  } catch {
    return false;
  }
}

// Legacy Framework csc writes the build clock and a random module GUID even for
// identical input. Normalize these two fields on our freshly built unsigned PE.
function normalizeLegacyHelper(file) {
  const image = fs.readFileSync(file);
  const pe = image.readUInt32LE(0x3c);
  const optional = pe + 24;
  if (image.toString('ascii', pe, pe + 4) !== 'PE\0\0' || image.readUInt16LE(optional) !== 0x10b) {
    throw new Error('Unexpected Windows helper PE format');
  }
  const directory = optional + 96;
  const sectionCount = image.readUInt16LE(pe + 6);
  const sectionTable = optional + image.readUInt16LE(pe + 20);
  const offsetOf = rva => {
    for (let i = 0; i < sectionCount; i++) {
      const section = sectionTable + i * 40;
      const start = image.readUInt32LE(section + 12);
      const size = image.readUInt32LE(section + 16);
      if (rva >= start && rva < start + size) return image.readUInt32LE(section + 20) + rva - start;
    }
    throw new Error('Invalid Windows helper metadata address');
  };
  const cli = offsetOf(image.readUInt32LE(directory + 14 * 8));
  if (image.readUInt32LE(directory + 4 * 8 + 4) || image.readUInt32LE(cli + 36) || image.readUInt32LE(optional + 64)) {
    throw new Error('Refusing to normalize signed or checksummed Windows helper');
  }
  const metadata = offsetOf(image.readUInt32LE(cli + 8));
  if (image.toString('ascii', metadata, metadata + 4) !== 'BSJB') throw new Error('Invalid Windows helper metadata');
  const streamHeader = metadata + 16 + image.readUInt32LE(metadata + 12);
  const count = image.readUInt16LE(streamHeader + 2);
  for (let i = 0, stream = streamHeader + 4; i < count; i++) {
    const end = image.indexOf(0, stream + 8);
    if (end < stream + 8) break;
    if (image.toString('ascii', stream + 8, end) === '#GUID' && image.readUInt32LE(stream + 4) === 16) {
      const guid = metadata + image.readUInt32LE(stream);
      if (guid + 16 > image.length) break;
      image.fill(0, guid, guid + 16);
      image.writeUInt32LE(0, pe + 8);
      const digest = crypto.createHash('sha256').update(image).digest();
      digest.copy(image, guid, 0, 16);
      fs.writeFileSync(file, image);
      return;
    }
    stream = (end + 4) & ~3;
  }
  throw new Error('Expected one module GUID in Windows helper');
}

/**
 * 解析并构建 Windows 窗口辅助程序（构建来源可追溯）:
 * - Windows 本地打包: 强制从 scripts/cli-window-helper.cs 源码编译至系统临时目录，不采信源码目录残留 .exe；编译或源缺失直接报错退出。
 * - CI / 非 Windows 打包: 强制读取本轮 Windows 作业生成的 scripts/cli-window-helper.exe 并核对 .sha256，缺失或校验失败直接报错退出。
 */
function ensureWindowsHelper(opts = {}) {
  const rootDir = opts.rootDir ? path.resolve(opts.rootDir) : ROOT_DIR;
  const platform = opts.platform || process.platform;
  const csSrc = opts.csSrc ? path.resolve(opts.csSrc) : path.join(rootDir, 'scripts', 'cli-window-helper.cs');
  const useCiArtifact = opts.useCiArtifact === true || platform !== 'win32';

  if (!useCiArtifact) {
    if (!fs.existsSync(csSrc)) {
      throw new Error(`缺少 Windows 辅助程序源码 ${csSrc}，拒绝使用任何未验证预编译二进制！`);
    }
    const cscCandidates = Array.isArray(opts.cscCandidates) ? opts.cscCandidates : [
      'C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe',
      'C:\\Windows\\Microsoft.NET\\Framework\\v4.0.30319\\csc.exe'
    ];
    const cscExe = cscCandidates.find(p => p && fs.existsSync(p));
    if (!cscExe) {
      throw new Error('未找到 .NET Framework csc.exe，无法从源码编译 scripts/cli-window-helper.cs，已终止本地打包！');
    }

    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-win-helper-'));
    const tempHelperPath = path.join(tempDir, 'cli-window-helper.exe');
    try {
      const cscArgs = ['/nologo', '/target:exe', '/platform:anycpu', '/optimize+'];
      const deterministic = supportsCscDeterministicFlag(cscExe);
      if (deterministic) {
        cscArgs.push('/deterministic');
      }
      cscArgs.push(`/out:${tempHelperPath}`, csSrc);
      const res = spawnSync(cscExe, cscArgs, { encoding: 'utf8', stdio: 'pipe', windowsHide: true });
      if (res.error) {
        throw res.error;
      }
      if (res.status !== 0) {
        const detail = String(res.stderr || res.stdout || '').trim();
        throw new Error(`csc.exe 退出码 ${res.status}${detail ? `: ${detail}` : ''}`);
      }
      if (!fs.existsSync(tempHelperPath) || fs.statSync(tempHelperPath).size === 0) {
        throw new Error('编译完成但未生成有效的 cli-window-helper.exe');
      }
      if (!deterministic) normalizeLegacyHelper(tempHelperPath);
      const helperSha256 = sha256File(tempHelperPath);
      const size = fs.statSync(tempHelperPath).size;
      console.log(`已在临时目录源码编译 cli-window-helper.exe (${size} 字节, SHA-256: ${helperSha256})`);
      return {
        helperPath: tempHelperPath,
        helperSha256,
        size,
        tempDir,
        compiled: true,
        source: 'local_source_build'
      };
    } catch (e) {
      try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch { }
      throw new Error(`本地源码编译 scripts/cli-window-helper.cs 失败，已终止打包 (禁止回退残留 .exe): ${e.message}`);
    }
  }

  const ciHelperPath = opts.ciHelperPath
    ? path.resolve(opts.ciHelperPath)
    : path.join(rootDir, 'scripts', 'cli-window-helper.exe');
  const ciSha256File = opts.ciSha256File
    ? path.resolve(opts.ciSha256File)
    : path.join(rootDir, 'scripts', 'cli-window-helper.exe.sha256');

  if (!fs.existsSync(ciHelperPath) || fs.statSync(ciHelperPath).size === 0) {
    throw new Error(`缺少 CI 构建产物 ${ciHelperPath}，拒绝打包！`);
  }

  let expectedSha = typeof opts.expectedSha256 === 'string' ? opts.expectedSha256.trim().toLowerCase() : '';
  if (!expectedSha) {
    if (!fs.existsSync(ciSha256File)) {
      throw new Error(`缺少 CI 辅助程序哈希校验文件 ${ciSha256File}，无法验证构建来源！`);
    }
    const shaContent = fs.readFileSync(ciSha256File, 'utf8');
    const shaMatch = shaContent.match(/([a-f0-9]{64})/i);
    if (!shaMatch) {
      throw new Error(`哈希校验文件 ${ciSha256File} 格式无效，未包含 64 位 SHA-256！`);
    }
    expectedSha = shaMatch[1].toLowerCase();
  }

  const actualSha = sha256File(ciHelperPath).toLowerCase();
  if (actualSha !== expectedSha) {
    throw new Error(`CI 构建的 cli-window-helper.exe 哈希校验失败 (期望: ${expectedSha}, 实际: ${actualSha})！`);
  }

  console.log(`已验证 CI 源码构建产物 scripts/cli-window-helper.exe (SHA-256: ${actualSha})`);
  return {
    helperPath: ciHelperPath,
    helperSha256: actualSha,
    size: fs.statSync(ciHelperPath).size,
    tempDir: null,
    compiled: false,
    source: 'ci_verified_artifact'
  };
}

function readNativeMetadataFromSource(rootDir) {
  const versionRs = path.join(rootDir, 'native', 'acv-native', 'src', 'version.rs');
  const readConst = (src, name, fallback) => {
    const m = src.match(new RegExp(`pub const ${name}[^=]*=\\s*"([^"]+)"`));
    return m ? m[1] : fallback;
  };
  let pins = {};
  let protocol = 1;
  if (fs.existsSync(versionRs)) {
    const src = fs.readFileSync(versionRs, 'utf8');
    const pm = src.match(/pub const PROTOCOL:\s*u32\s*=\s*(\d+)/);
    if (pm) protocol = Number(pm[1]) || 1;
    pins = {
      'rehydrate_after_compact.py': readConst(src, 'PINNED_REHYDRATE', ''),
      'silent_turn_nudge.py': readConst(src, 'PINNED_NUDGE', ''),
      'attachment_scan.py': readConst(src, 'PINNED_ATTACH', '')
    };
  }
  return { engineVersion: '1.0.0', protocol, parityPins: pins };
}

/**
 * 解析并构建 acv-native 原生辅助二进制：
 * - Windows 本地打包：调用 scripts/build-native.js 从源码编译 win32-x64 至系统临时目录；
 * - CI / 非 Windows 打包：读取 dist/native/<key>/ 下的产物与 .sha256 并逐项核验。
 */
function ensureNativeBinaries(opts = {}) {
  const rootDir = opts.rootDir ? path.resolve(opts.rootDir) : ROOT_DIR;
  const platform = opts.platform || process.platform;
  const useCiArtifact = opts.useCiArtifact === true || platform !== 'win32';
  const cargoToml = path.join(rootDir, 'native', 'acv-native', 'Cargo.toml');
  const meta = readNativeMetadataFromSource(rootDir);
  const { TARGET_MAP, buildNative } = require('./build-native');

  if (opts.skipNative === true) {
    return { binaries: {}, tempDir: null, meta };
  }

  if (!useCiArtifact) {
    if (!fs.existsSync(cargoToml)) {
      return { binaries: {}, tempDir: null, meta };
    }
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-native-pack-'));
    try {
      const key = 'win32-x64';
      const outDir = path.join(tempDir, key);
      const built = buildNative({
        repoRoot: rootDir,
        key,
        outDir,
        quiet: true
      });
      const binaries = {
        [key]: {
          path: built.outBinPath,
          relPath: `native/bin/${key}/${built.exe}`,
          sha256: built.sha256,
          size: built.size,
          target: built.triple
        }
      };
      console.log(`已在临时目录源码编译 acv-native (${key}, ${built.size} 字节, SHA-256: ${built.sha256.slice(0, 16)}...)`);
      return { binaries, tempDir, meta };
    } catch (err) {
      try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch {}
      if (process.env.ACV_NATIVE_OPTIONAL === '1' || opts.nativeOptional === true) {
        console.warn(`跳过原生引擎打包 (ACV_NATIVE_OPTIONAL): ${err.message}`);
        return { binaries: {}, tempDir: null, meta };
      }
      throw new Error(`本地源码编译 acv-native 失败: ${err.message}`);
    }
  }

  const distNativeRoot = opts.distNativeDir
    ? path.resolve(opts.distNativeDir)
    : path.join(rootDir, 'dist', 'native');
  const binaries = {};
  for (const [key, spec] of Object.entries(TARGET_MAP)) {
    const binPath = path.join(distNativeRoot, key, spec.exe);
    const shaPath = `${binPath}.sha256`;
    if (!fs.existsSync(binPath)) continue;
    if (!fs.existsSync(shaPath)) {
      throw new Error(`缺少原生产物哈希校验文件: ${shaPath}`);
    }
    const shaRaw = fs.readFileSync(shaPath, 'utf8');
    const shaMatch = shaRaw.match(/([a-f0-9]{64})/i);
    if (!shaMatch) {
      throw new Error(`原生产物哈希文件格式无效: ${shaPath}`);
    }
    const expected = shaMatch[1].toLowerCase();
    const actual = sha256File(binPath).toLowerCase();
    if (actual !== expected) {
      throw new Error(`原生产物哈希校验失败 (${key}): 期望 ${expected}, 实际 ${actual}`);
    }
    binaries[key] = {
      path: binPath,
      relPath: `native/bin/${key}/${spec.exe}`,
      sha256: actual,
      size: fs.statSync(binPath).size,
      target: spec.triple
    };
  }
  const foundKeys = Object.keys(binaries);
  if (foundKeys.length > 0) {
    console.log(`已验证 CI 原生引擎产物: ${foundKeys.join(', ')}`);
  }
  return { binaries, tempDir: null, meta };
}

function buildNativeZipOverrides(nativeInfo, keys, version) {
  const fileList = [];
  const fileOverrides = {};
  if (!nativeInfo || !nativeInfo.binaries) return { fileList, fileOverrides };
  const manifestBinaries = {};
  for (const key of keys) {
    const entry = nativeInfo.binaries[key];
    if (!entry || !entry.path || !fs.existsSync(entry.path)) continue;
    fileList.push(entry.relPath);
    fileOverrides[entry.relPath] = fs.readFileSync(entry.path);
    manifestBinaries[key] = {
      path: entry.relPath,
      sha256: entry.sha256,
      size: entry.size,
      target: entry.target
    };
  }
  if (fileList.length > 0) {
    const meta = nativeInfo.meta || { engineVersion: '1.0.0', protocol: 1, parityPins: {} };
    const manifestObj = {
      schema: 1,
      protocol: meta.protocol || 1,
      engineVersion: meta.engineVersion || '1.0.0',
      productVersion: version,
      parityPins: meta.parityPins || {},
      binaries: manifestBinaries
    };
    fileList.push('native/native-manifest.json');
    fileOverrides['native/native-manifest.json'] = JSON.stringify(manifestObj, null, 2) + '\n';
  }
  return { fileList, fileOverrides };
}

function getVersion() {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'package.json'), 'utf8'));
  return pkg.version || '0.8.5';
}

function resolveReleaseSourceFile(relative, helperPath) {
  if (relative === 'scripts/cli-window-helper.exe' && helperPath) {
    return path.resolve(helperPath);
  }
  const candidates = [
    path.join(ROOT_DIR, relative),
    path.join(ROOT_DIR, 'lib', relative),
    path.join(ROOT_DIR, 'docs', 'readme', relative),
    path.join(ROOT_DIR, 'scripts', 'installers', relative)
  ];
  for (const cand of candidates) {
    if (fs.existsSync(cand)) return cand;
  }
  return candidates[0];
}

function resolvePackagedEntryBuffer(relative, helperPath, fileOverrides = null) {
  let raw;
  if (fileOverrides && Object.prototype.hasOwnProperty.call(fileOverrides, relative)) {
    const ov = fileOverrides[relative];
    raw = Buffer.isBuffer(ov) ? ov : Buffer.from(String(ov), 'utf8');
  } else {
    const file = resolveReleaseSourceFile(relative, helperPath);
    if (!fs.existsSync(file)) throw new Error(`缺少必需的发布文件: ${relative}`);
    raw = fs.readFileSync(file);
  }
  const isBinaryAsset = /\.(?:exe|png|jpe?g|webp|ico|gif|pdf|zip|woff2?|ttf|otf|wasm)$/i.test(relative) || relative.startsWith('native/bin/');
  if (!isBinaryAsset) {
    const lf = raw.toString('utf8').replace(/\r\n/g, '\n');
    raw = Buffer.from(relative.endsWith('.bat') ? lf.replace(/\n/g, '\r\n') : lf);
  }
  return raw;
}

function buildPackagedPluginMarkerJson({ version, pluginName, helperPath, fileOverrides = null, requiredFiles = [] }) {
  const fileDigests = {};
  for (const rel of requiredFiles) {
    const cleanRel = String(rel).replace(/\\/g, '/');
    const buf = resolvePackagedEntryBuffer(cleanRel, helperPath, fileOverrides);
    fileDigests[cleanRel] = {
      size: buf.length,
      sha256: crypto.createHash('sha256').update(buf).digest('hex')
    };
  }
  return JSON.stringify({
    managedBy: 'antigravity-context-viewer',
    edition: 'native-plugin',
    pluginName,
    version,
    rendererVersion: version,
    packagedRelease: true,
    fileDigests
  }, null, 2) + '\n';
}

// Write ZIP metadata directly so timestamps, permissions and entry order do not
// depend on the checkout filesystem or the OS archive tool.
function createReleaseZip(fileList, helperPath, options = {}) {
  const localChunks = [];
  const centralChunks = [];
  let localOffset = 0;
  const dosDate = ((2020 - 1980) << 9) | (1 << 5) | 1;
  const rawPrefix = typeof options.entryPrefix === 'string' ? options.entryPrefix.replace(/^\/+|\/+$/g, '') : '';
  const entryPrefix = rawPrefix ? `${rawPrefix}/` : '';
  const fileOverrides = options.fileOverrides && typeof options.fileOverrides === 'object' ? options.fileOverrides : null;

  for (const relative of fileList) {
    const raw = resolvePackagedEntryBuffer(relative, helperPath, fileOverrides);
    const zipEntryName = `${entryPrefix}${relative}`;
    const name = Buffer.from(zipEntryName, 'utf8');
    const packed = deflateRawSync(raw, { level: 6 });
    const fields = Buffer.alloc(26);
    fields.writeUInt16LE(20, 0); // Minimum reader version
    fields.writeUInt16LE(0x0800, 2); // UTF-8 file names
    fields.writeUInt16LE(8, 4); // Deflate
    fields.writeUInt16LE(dosDate, 8);
    fields.writeUInt32LE(crc32(raw), 10);
    fields.writeUInt32LE(packed.length, 14);
    fields.writeUInt32LE(raw.length, 18);
    fields.writeUInt16LE(name.length, 22);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50);
    fields.copy(local, 4);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50);
    central.writeUInt16LE(0x0314, 4); // Unix attributes
    fields.copy(central, 6);
    const mode = (relative.endsWith('.sh') || relative.startsWith('native/bin/')) ? 0o100755 : 0o100644;
    central.writeUInt32LE(mode * 65536, 38);
    central.writeUInt32LE(localOffset, 42);
    localChunks.push(local, name, packed);
    centralChunks.push(central, name);
    localOffset += local.length + name.length + packed.length;
  }

  const centralSize = centralChunks.reduce((size, chunk) => size + chunk.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(fileList.length, 8);
  end.writeUInt16LE(fileList.length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(localOffset, 16);
  return Buffer.concat([...localChunks, ...centralChunks, end]);
}

function packagePlatform(plat, version, options = {}) {
  const platName = plat.name;
  const targetDistDir = options.distDir ? path.resolve(options.distDir) : DIST_DIR;
  const zipFilename = `antigravity-context-viewer_${version}_${platName}.zip`;
  const zipPath = path.join(targetDistDir, zipFilename);

  fs.mkdirSync(targetDistDir, { recursive: true });
  const nativeKeys = plat.nativeKey ? [plat.nativeKey] : [];
  const { fileList: nativeFiles, fileOverrides: nativeOverrides } = buildNativeZipOverrides(options.nativeInfo, nativeKeys, version);
  const archive = createReleaseZip(
    [...COMMON_FILES, ...plat.scripts, ...nativeFiles].sort(),
    options.helperPath,
    { fileOverrides: nativeOverrides }
  );
  fs.writeFileSync(zipPath, archive);
  const sz = archive.length;
  const sha = crypto.createHash('sha256').update(archive).digest('hex');
  console.log(`Packaged ${zipFilename} (${sz} bytes) - SHA-256: ${sha.slice(0, 16)}...`);
  return { name: zipFilename, path: zipPath, sha256: sha, size: sz };
}

function packagePluginBundle(version, options = {}) {
  const targetDistDir = options.distDir ? path.resolve(options.distDir) : DIST_DIR;
  const zipFilename = `antigravity-context-viewer_${version}_plugin.zip`;
  const zipPath = path.join(targetDistDir, zipFilename);
  const { NATIVE_PLUGIN_FILES, REQUIRED_NATIVE_PLUGIN_FILES, NATIVE_PLUGIN_MARKER_FILE } = require('../lib/native-plugin-installer');
  const nativeFileSet = new Set([...NATIVE_PLUGIN_FILES, NATIVE_PLUGIN_MARKER_FILE]);
  if (options.helperPath) {
    nativeFileSet.add('scripts/cli-window-helper.exe');
  }
  const allNativeKeys = options.nativeInfo?.binaries ? Object.keys(options.nativeInfo.binaries).sort() : [];
  const { fileList: nativeFiles, fileOverrides: nativeOverrides } = buildNativeZipOverrides(options.nativeInfo, allNativeKeys, version);
  for (const nf of nativeFiles) nativeFileSet.add(nf);
  const pluginManifest = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'plugin.json'), 'utf8'));
  const normalizedManifestJson = JSON.stringify({ ...pluginManifest, version, name: 'context-viewer' }, null, 2) + '\n';
  const pkgJsonObj = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'package.json'), 'utf8'));
  const normalizedPkgJson = JSON.stringify({ ...pkgJsonObj, version, displayVersion: version }, null, 2) + '\n';
  const baseOverrides = {
    ...nativeOverrides,
    'plugin.json': normalizedManifestJson,
    'package.json': normalizedPkgJson
  };
  const markerJson = buildPackagedPluginMarkerJson({
    version,
    pluginName: 'context-viewer',
    helperPath: options.helperPath,
    fileOverrides: baseOverrides,
    requiredFiles: REQUIRED_NATIVE_PLUGIN_FILES
  });
  const sortedFiles = Array.from(nativeFileSet).sort();
  fs.mkdirSync(targetDistDir, { recursive: true });
  const archive = createReleaseZip(sortedFiles, options.helperPath, {
    entryPrefix: 'context-viewer',
    fileOverrides: { ...baseOverrides, [NATIVE_PLUGIN_MARKER_FILE]: markerJson }
  });
  fs.writeFileSync(zipPath, archive);
  const sz = archive.length;
  const sha = crypto.createHash('sha256').update(archive).digest('hex');
  console.log(`Packaged ${zipFilename} (${sz} bytes) - SHA-256: ${sha.slice(0, 16)}...`);
  return { name: zipFilename, path: zipPath, sha256: sha, size: sz, edition: 'plugin' };
}

function packageNativePluginBundle(version, options = {}) {
  const targetDistDir = options.distDir ? path.resolve(options.distDir) : DIST_DIR;
  const zipFilename = `antigravity-context-viewer_${version}_native-plugin.zip`;
  const zipPath = path.join(targetDistDir, zipFilename);
  const { NATIVE_PLUGIN_FILES, REQUIRED_NATIVE_PLUGIN_FILES, NATIVE_PLUGIN_MARKER_FILE } = require('../lib/native-plugin-installer');
  const nativeFileSet = new Set([...NATIVE_PLUGIN_FILES, NATIVE_PLUGIN_MARKER_FILE]);
  if (options.helperPath) {
    nativeFileSet.add('scripts/cli-window-helper.exe');
  }
  const allNativeKeys = options.nativeInfo?.binaries ? Object.keys(options.nativeInfo.binaries).sort() : [];
  const { fileList: nativeFiles, fileOverrides: nativeOverrides } = buildNativeZipOverrides(options.nativeInfo, allNativeKeys, version);
  for (const nf of nativeFiles) nativeFileSet.add(nf);
  const sortedFiles = Array.from(nativeFileSet).sort();
  // 旧版（1.0.13）自动更新兼容包：顶层文件夹和 plugin.json 的 name 保持 context-meter，其余内容与新版插件包一致
  const pluginManifest = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'plugin.json'), 'utf8'));
  const legacyManifestJson = JSON.stringify({ ...pluginManifest, version, name: 'context-meter' }, null, 2) + '\n';
  const pkgJsonObj = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'package.json'), 'utf8'));
  const normalizedPkgJson = JSON.stringify({ ...pkgJsonObj, version, displayVersion: version }, null, 2) + '\n';
  const baseOverrides = {
    ...nativeOverrides,
    'plugin.json': legacyManifestJson,
    'package.json': normalizedPkgJson
  };
  const markerJson = buildPackagedPluginMarkerJson({
    version,
    pluginName: 'context-meter',
    helperPath: options.helperPath,
    fileOverrides: baseOverrides,
    requiredFiles: REQUIRED_NATIVE_PLUGIN_FILES
  });
  fs.mkdirSync(targetDistDir, { recursive: true });
  const archive = createReleaseZip(sortedFiles, options.helperPath, {
    entryPrefix: 'context-meter',
    fileOverrides: { ...baseOverrides, [NATIVE_PLUGIN_MARKER_FILE]: markerJson }
  });
  fs.writeFileSync(zipPath, archive);
  const sz = archive.length;
  const sha = crypto.createHash('sha256').update(archive).digest('hex');
  console.log(`Packaged ${zipFilename} (${sz} bytes) - SHA-256: ${sha.slice(0, 16)}...`);
  return { name: zipFilename, path: zipPath, sha256: sha, size: sz, edition: 'native-plugin' };
}

function packageVsixBundle(version, options = {}) {
  const targetDistDir = options.distDir ? path.resolve(options.distDir) : DIST_DIR;
  const { buildVsix } = require('./build-vscode');
  const vsixFilename = `antigravity-context-viewer_${version}.vsix`;
  const vsixPath = path.join(targetDistDir, vsixFilename);
  const stageOutDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-vsix-stage-'));
  try {
    fs.mkdirSync(targetDistDir, { recursive: true });
    const built = buildVsix({
      rootDir: ROOT_DIR,
      outDir: stageOutDir,
      vsixPath,
      syncSourcePackage: false
    });
    const sha = sha256File(built.vsixPath);
    console.log(`Packaged ${vsixFilename} (${built.bytes} bytes) - SHA-256: ${sha.slice(0, 16)}...`);
    return { name: vsixFilename, path: built.vsixPath, sha256: sha, size: built.bytes, edition: 'vscode' };
  } finally {
    try { fs.rmSync(stageOutDir, { recursive: true, force: true }); } catch { }
  }
}

function main(options = {}) {
  const helperInfo = ensureWindowsHelper(options);
  const nativeInfo = ensureNativeBinaries(options);
  const targetDistDir = options.distDir ? path.resolve(options.distDir) : DIST_DIR;

  try {
    if (!options.skipBuild) {
      console.log('Building latest meter-renderer.js from src/renderer/...');
      execFileSync('node', [path.join(ROOT_DIR, 'scripts', 'build-renderer.js')], { stdio: 'inherit' });
    }

    const version = getVersion();
    fs.mkdirSync(targetDistDir, { recursive: true });

    const results = [];
    // 相同载荷必须产出逐字节一致的资产：按载荷签名复用已生成的包，
    // 消除归档器在条目元数据与读取顺序上的非确定性
    const builtBySignature = new Map();
    for (const plat of PLATFORMS) {
      const platNativeEntry = plat.nativeKey ? nativeInfo.binaries[plat.nativeKey] : null;
      const signature = JSON.stringify({
        version,
        files: [...COMMON_FILES, ...plat.scripts].slice().sort(),
        helper: helperInfo.helperSha256 || null,
        native: platNativeEntry ? { [plat.nativeKey]: platNativeEntry.sha256 } : null
      });
      const cached = builtBySignature.get(signature);
      if (cached) {
        const zipFilename = `antigravity-context-viewer_${version}_${plat.name}.zip`;
        const zipPath = path.join(targetDistDir, zipFilename);
        fs.copyFileSync(cached.path, zipPath);
        const reused = {
          name: zipFilename,
          path: zipPath,
          sha256: cached.sha256,
          size: cached.size,
          reusedFrom: cached.name
        };
        console.log(`复用同载荷资产 ${zipFilename} (${reused.size} 字节) - SHA-256: ${reused.sha256.slice(0, 16)}...`);
        results.push(reused);
        continue;
      }
      const r = packagePlatform(plat, version, { distDir: targetDistDir, helperPath: helperInfo.helperPath, nativeInfo });
      builtBySignature.set(signature, r);
      results.push(r);
    }

    // 新版跨平台插件包（顶层 context-viewer/，供手动下载与 1.0.14+ 更新）
    const pluginRes = packagePluginBundle(version, { distDir: targetDistDir, helperPath: helperInfo.helperPath, nativeInfo });
    results.push(pluginRes);

    // 旧版（1.0.13）自动更新兼容插件包（顶层 context-meter/）
    const nativeRes = packageNativePluginBundle(version, { distDir: targetDistDir, helperPath: helperInfo.helperPath, nativeInfo });
    results.push(nativeRes);

    // VS Code 扩展包（.vsix），与桌面安装包同目录发布并写入 checksums.txt
    const vsixRes = packageVsixBundle(version, { distDir: targetDistDir });
    results.push(vsixRes);

    const checksumLines = results.map(r => `${r.sha256}  ${r.name}`).join('\n') + '\n';
    const checksumFile = path.join(targetDistDir, 'checksums.txt');
    fs.writeFileSync(checksumFile, checksumLines, 'utf8');
    console.log(`已生成 checksums.txt (共 ${results.length} 个资产包)`);

    if (options.skipCleanCheck !== true) {
      const { runCheckClean, formatReport } = require('./check-clean');
      const cleanReport = runCheckClean({
        rootDir: ROOT_DIR,
        zipPaths: results.map(r => r.path)
      });
      console.log(formatReport(cleanReport));
      if (!cleanReport.ok) {
        throw new Error(`发布包清洁检查未通过（发现 ${cleanReport.totalBlocking} 处阻塞级命中）`);
      }
    }

    results.helperSha256 = helperInfo.helperSha256 || null;
    results.helperSource = helperInfo.source || null;
    results.nativeBinaries = nativeInfo.binaries || {};
    return results;
  } finally {
    if (helperInfo?.tempDir) {
      try { fs.rmSync(helperInfo.tempDir, { recursive: true, force: true }); } catch { }
    }
    if (nativeInfo?.tempDir) {
      try { fs.rmSync(nativeInfo.tempDir, { recursive: true, force: true }); } catch { }
    }
  }
}

if (require.main === module) {
  main();
}

module.exports = { main, packagePlatform, packagePluginBundle, packageNativePluginBundle, packageVsixBundle, createReleaseZip, ensureWindowsHelper, ensureNativeBinaries, buildNativeZipOverrides, supportsCscDeterministicFlag };

