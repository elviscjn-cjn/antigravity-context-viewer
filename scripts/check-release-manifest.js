'use strict';
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const resolveRepoSource = (rel) => {
  const candidates = [
    path.join(root, rel),
    path.join(root, 'lib', rel),
    path.join(root, 'docs', 'readme', rel),
    path.join(root, 'scripts', 'installers', rel)
  ];
  return candidates.find((p) => fs.existsSync(p)) || candidates[0];
};
const pack = fs.readFileSync(path.join(__dirname, 'package-release.js'), 'utf8');
const install = fs.readFileSync(resolveRepoSource('install.js'), 'utf8');
function files(source, pattern) {
  const match = source.match(pattern);
  if (!match) throw new Error('Release file list not found');
  return [...match[1].matchAll(/'([^']+)'/g)].map(m => m[1]);
}
const common = files(pack, /const COMMON_FILES = \[([\s\S]*?)\];/);
const required = files(install, /const additions = \[([\s\S]*?)\];/);
const collector = fs.readFileSync(resolveRepoSource('meter-collector.js'), 'utf8');
const liveRuntime = files(collector, /const LIVE_RUNTIME_FILES = \[([\s\S]*?)\];/);
const nativeInstaller = fs.readFileSync(resolveRepoSource('native-plugin-installer.js'), 'utf8');
const nativePluginFiles = files(nativeInstaller, /const NATIVE_PLUGIN_FILES = \[([\s\S]*?)\];/);
const restoreSrc = fs.readFileSync(resolveRepoSource('restore.js'), 'utf8');
const restoreAdditions = files(restoreSrc, /const additions = \[([\s\S]*?)\];/);
const mandatoryRuntimeModules = [
  'meter-cli-monitor.js',
  'meter-cli-launcher.js',
  'meter-context-unlock.js',
  'meter-renderer.js',
  'meter-core.js',
  'meter-collector.js',
  'meter-storage.js',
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
  'meter-workspace-fs.js',
  'meter-media-preview.js',
  'meter-webhook.js',
  'meter-mcp.js',
  'meter-config-sync.js',
  'wsl-bridge-utils.js'
];
for (const file of mandatoryRuntimeModules) {
  if (!required.includes(file)) throw new Error('Missing mandatory runtime module in install additions. ' + file);
  if (!common.includes(file)) throw new Error('Missing mandatory runtime module in release manifest. ' + file);
  if (!liveRuntime.includes(file)) throw new Error('Missing mandatory runtime module in LIVE_RUNTIME_FILES. ' + file);
  if (!nativePluginFiles.includes(file)) throw new Error('Missing mandatory runtime module in NATIVE_PLUGIN_FILES. ' + file);
  if (!restoreAdditions.includes(file)) throw new Error('Missing mandatory runtime module in restore additions. ' + file);
}
for (const file of required) {
  if (!common.includes(file)) throw new Error('Missing installer dependency in release manifest. ' + file);
  if (!liveRuntime.includes(file)) throw new Error('Missing installer dependency in LIVE_RUNTIME_FILES. ' + file);
  if (!nativePluginFiles.includes(file)) throw new Error('Missing installer dependency in NATIVE_PLUGIN_FILES. ' + file);
  if (!restoreAdditions.includes(file)) throw new Error('Missing installer dependency in restore additions. ' + file);
}
for (const file of common) {
  if (!fs.existsSync(resolveRepoSource(file))) throw new Error('Missing release source. ' + file);
}
for (const file of nativePluginFiles) {
  if (!fs.existsSync(resolveRepoSource(file))) throw new Error('Missing native plugin source. ' + file);
}
const nativeBinJsPath = resolveRepoSource('native-bin.js');
const versionRsPath = path.join(root, 'native', 'acv-native', 'src', 'version.rs');
if (fs.existsSync(nativeBinJsPath) && fs.existsSync(versionRsPath)) {
  const jsProto = fs.readFileSync(nativeBinJsPath, 'utf8').match(/const NATIVE_PROTOCOL = (\d+);/);
  const rsProto = fs.readFileSync(versionRsPath, 'utf8').match(/pub const PROTOCOL:\s*u32\s*=\s*(\d+);/);
  if (!jsProto || !rsProto || jsProto[1] !== rsProto[1]) {
    throw new Error('NATIVE_PROTOCOL mismatch between lib/native-bin.js and native/acv-native/src/version.rs');
  }
}
console.log('Release manifest includes all ' + required.length + ' installer dependencies (verified across release, live, native-plugin and restore manifests).');
const rootPkgVer = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
const pluginJsonVer = JSON.parse(fs.readFileSync(path.join(root, 'plugin.json'), 'utf8')).version;
const vscodePkgVer = JSON.parse(fs.readFileSync(path.join(root, 'ide', 'vscode', 'package.json'), 'utf8')).version;
if (rootPkgVer !== pluginJsonVer || rootPkgVer !== vscodePkgVer) {
  throw new Error(`Manifest version mismatch: package.json=${rootPkgVer}, plugin.json=${pluginJsonVer}, ide/vscode/package.json=${vscodePkgVer}`);
}
