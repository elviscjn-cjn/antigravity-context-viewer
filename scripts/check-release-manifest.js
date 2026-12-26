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
const requiredNativePluginFiles = files(nativeInstaller, /const REQUIRED_NATIVE_PLUGIN_FILES = Array\.from\(new Set\(\[([\s\S]*?)\]\)\);/);
const rehydrateScriptsToPack = files(install, /const rehydrateScriptsToPack = \[([\s\S]*?)\];/);
const watchBundleFiles = files(install, /const WATCH_BUNDLE_BUILD_FILES = Array\.from\(new Set\(\[([\s\S]*?)\]\)\)\.sort\(\);/);
const installAllowedChanges = files(install, /const allowedChanges = \[([\s\S]*?)\]\.map\(/);
const restoreSrc = fs.readFileSync(resolveRepoSource('restore.js'), 'utf8');
const restoreAdditions = files(restoreSrc, /const additions = \[([\s\S]*?)\];/);
const mandatoryRuntimeModules = [
  'cloudcode-proxy.js',
  'custom-generation.js',
  'custom-models.js',
  'host-guard.js',
  'host-recovery.js',
  'live-i18n.js',
  'local-api.js',
  'meter-accounts.js',
  'meter-autoguard.js',
  'meter-cli-monitor.js',
  'meter-cli-launcher.js',
  'meter-context-unlock.js',
  'meter-enhance.js',
  'meter-file-reveal.js',
  'meter-rehydrate.js',
  'meter-renderer.js',
  'meter-core.js',
  'meter-collector.js',
  'meter-storage.js',
  'meter-task-quota.js',
  'meter-quota-ledger.js',
  'meter-next-prompt.js',
  'meter-quota-autostart.js',
  'meter-step-translator.js',
  'meter-github-http.js',
  'meter-star-badge.js',
  'meter-community-submit.js',
  'meter-metrics-spec.js',
  'meter-session-batch.js',
  'meter-session-bookmarks.js',
  'meter-sidebar-decorations.js',
  'meter-session-export.js',
  'meter-ledger-export.js',
  'meter-session-storage-stats.js',
  'meter-session-search-index.js',
  'meter-workspace-fs.js',
  'meter-media-preview.js',
  'meter-webhook.js',
  'meter-mcp.js',
  'meter-config-sync.js',
  'model-icons.js',
  'model-pricing.js',
  'native-bin.js',
  'provider-catalog.js',
  'role-picker.js',
  'swarm-native-bridge.js',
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
const mandatoryHookSubdirAssets = Array.from(new Set([
  'rehydrate/rehydrate_after_compact.py',
  'rehydrate/empty_response_guard.py',
  'rehydrate/silent_turn_nudge.py',
  'autoguard/auto_guard_hook.js',
  ...rehydrateScriptsToPack.map(name => `rehydrate/${name}`)
]));
for (const asset of mandatoryHookSubdirAssets) {
  if (!fs.existsSync(resolveRepoSource(asset))) throw new Error('Missing hook subdir asset source. ' + asset);
  if (asset.startsWith('rehydrate/')) {
    const base = asset.slice('rehydrate/'.length);
    if (!rehydrateScriptsToPack.includes(base)) throw new Error('Missing rehydrate script in install rehydrateScriptsToPack. ' + base);
  }
  if (!installAllowedChanges.includes(`dist/${asset}`)) throw new Error('Missing hook subdir asset in install allowedChanges. ' + asset);
  if (!watchBundleFiles.includes(asset)) throw new Error('Missing hook subdir asset in install WATCH_BUNDLE_BUILD_FILES. ' + asset);
  if (!common.includes(asset)) throw new Error('Missing hook subdir asset in COMMON_FILES. ' + asset);
  if (!liveRuntime.includes(asset)) throw new Error('Missing hook subdir asset in LIVE_RUNTIME_FILES. ' + asset);
  if (!nativePluginFiles.includes(asset)) throw new Error('Missing hook subdir asset in NATIVE_PLUGIN_FILES. ' + asset);
  if (!requiredNativePluginFiles.includes(asset)) throw new Error('Missing hook subdir asset in REQUIRED_NATIVE_PLUGIN_FILES. ' + asset);
}
const manifestRehydrateAssets = Array.from(new Set([
  ...common.filter(f => f.startsWith('rehydrate/') && f.endsWith('.py')),
  ...liveRuntime.filter(f => f.startsWith('rehydrate/') && f.endsWith('.py')),
  ...nativePluginFiles.filter(f => f.startsWith('rehydrate/') && f.endsWith('.py')),
  ...requiredNativePluginFiles.filter(f => f.startsWith('rehydrate/') && f.endsWith('.py')),
  ...watchBundleFiles.filter(f => f.startsWith('rehydrate/') && f.endsWith('.py'))
]));
for (const asset of manifestRehydrateAssets) {
  const base = asset.slice('rehydrate/'.length);
  if (!rehydrateScriptsToPack.includes(base)) throw new Error('Manifest rehydrate script missing from install rehydrateScriptsToPack. ' + asset);
  if (!common.includes(asset)) throw new Error('Manifest rehydrate script missing from COMMON_FILES. ' + asset);
  if (!liveRuntime.includes(asset)) throw new Error('Manifest rehydrate script missing from LIVE_RUNTIME_FILES. ' + asset);
  if (!nativePluginFiles.includes(asset)) throw new Error('Manifest rehydrate script missing from NATIVE_PLUGIN_FILES. ' + asset);
  if (!requiredNativePluginFiles.includes(asset)) throw new Error('Manifest rehydrate script missing from REQUIRED_NATIVE_PLUGIN_FILES. ' + asset);
  if (!watchBundleFiles.includes(asset)) throw new Error('Manifest rehydrate script missing from WATCH_BUNDLE_BUILD_FILES. ' + asset);
}
for (const file of common) {
  if (!fs.existsSync(resolveRepoSource(file))) throw new Error('Missing release source. ' + file);
}
for (const file of nativePluginFiles) {
  if (!fs.existsSync(resolveRepoSource(file))) throw new Error('Missing native plugin source. ' + file);
}
function normalizeManifestRelPath(absFilePath) {
  const rel = path.relative(root, absFilePath).replace(/\\/g, '/');
  if (rel.startsWith('lib/')) return rel.slice(4);
  return rel;
}
function resolveLocalDependencyFile(fromFilePath, specifier, isPluginRootRelative) {
  if (!specifier || typeof specifier !== 'string') return null;
  const cleaned = specifier.trim();
  if (!cleaned) return null;
  if (!isPluginRootRelative && !cleaned.startsWith('.')) return null;
  const baseDir = isPluginRootRelative ? root : path.dirname(fromFilePath);
  const candidates = [];
  const rawTargets = isPluginRootRelative
    ? [path.resolve(root, cleaned), path.resolve(root, 'lib', cleaned)]
    : [path.resolve(baseDir, cleaned)];
  for (const target of rawTargets) {
    if (path.extname(target)) {
      candidates.push(target);
    } else {
      candidates.push(target + '.js', target + '.mjs', target + '.cjs', target + '.json');
    }
  }
  for (const cand of candidates) {
    const rel = path.relative(root, cand);
    if (rel.startsWith('..') || path.isAbsolute(rel)) continue;
    try {
      if (fs.existsSync(cand) && fs.statSync(cand).isFile()) return cand;
    } catch { }
  }
  return null;
}
function collectStaticLocalDependencies(entryRelPaths) {
  const queue = [];
  const visited = new Set();
  const discovered = new Map();
  for (const entryRel of entryRelPaths) {
    const full = resolveRepoSource(entryRel);
    if (fs.existsSync(full) && fs.statSync(full).isFile()) {
      const normalized = path.resolve(full);
      if (!visited.has(normalized)) {
        visited.add(normalized);
        queue.push(normalized);
      }
    }
  }
  while (queue.length > 0) {
    const currentFile = queue.shift();
    let src = '';
    try { src = fs.readFileSync(currentFile, 'utf8'); } catch { continue; }
    if (!src.trim()) continue;
    const refs = [];
    for (const m of src.matchAll(/\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g)) {
      refs.push({ spec: m[1], pluginRoot: false });
    }
    for (const m of src.matchAll(/\bresolvePluginModule\s*\(\s*['"]([^'"]+)['"]\s*\)/g)) {
      refs.push({ spec: m[1], pluginRoot: true });
    }
    for (const m of src.matchAll(/\brequire\s*\(\s*join\s*\(\s*PLUGIN_ROOT\s*,\s*['"]([^'"]+)['"]\s*\)\s*\)/g)) {
      refs.push({ spec: m[1], pluginRoot: true });
    }
    for (const m of src.matchAll(/\bimport\s+(?:[^'"\n]*?\s+from\s+)?['"]([^'"]+)['"]/g)) {
      refs.push({ spec: m[1], pluginRoot: false });
    }
    for (const m of src.matchAll(/\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g)) {
      refs.push({ spec: m[1], pluginRoot: false });
    }
    const fromRel = path.relative(root, currentFile).replace(/\\/g, '/');
    for (const ref of refs) {
      const resolved = resolveLocalDependencyFile(currentFile, ref.spec, ref.pluginRoot);
      if (!resolved) continue;
      const manifestRel = normalizeManifestRelPath(resolved);
      if (!discovered.has(manifestRel)) {
        discovered.set(manifestRel, fromRel);
      }
      if (!visited.has(resolved) && /\.(?:[cm]?js)$/i.test(resolved)) {
        visited.add(resolved);
        queue.push(resolved);
      }
    }
  }
  return discovered;
}
const commonSet = new Set(common);
const nativePluginSet = new Set(nativePluginFiles);
const staticGraphEntries = [
  'sidecars/panel/main.mjs',
  'lib/live-host.js',
  'lib/native-plugin-installer.js'
];
const staticDependencies = collectStaticLocalDependencies(staticGraphEntries);
for (const [depRel, importedBy] of staticDependencies.entries()) {
  if (!commonSet.has(depRel)) {
    throw new Error(`Missing static runtime dependency in COMMON_FILES: ${depRel} (referenced by ${importedBy})`);
  }
  if (!nativePluginSet.has(depRel)) {
    throw new Error(`Missing static runtime dependency in NATIVE_PLUGIN_FILES: ${depRel} (referenced by ${importedBy})`);
  }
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
