'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { execFileSync: run } = require('node:child_process');
const { install } = require('../lib/install');
const { applyUnlockAsync, getUnlockBackupDir } = require('../lib/meter-context-unlock');
const { applyEnhancePatchAsync } = require('../lib/meter-enhance');
const source = '/Applications/Antigravity.app';
const home = path.join(os.homedir(), 'Applications');
const dest = path.join(home, 'Antigravity (Context Viewer).app');

function argValue(name, fallback) {
  const idx = process.argv.indexOf(name);
  if (idx >= 0 && process.argv[idx + 1]) return process.argv[idx + 1];
  return fallback;
}

function hash(file) {
  const bytes = fs.readFileSync(file);
  return crypto.createHash('sha256')
    .update(bytes.subarray(16, 16 + bytes.readUInt32LE(12))).digest('hex');
}

function patch(js) {
  const start = 'async function startLanguageServer(port, csrf, options = {}) {';
  const flag = "            '--enable_sidecars',";
  if ([start, flag].some(x => js.split(x).length !== 2) || js.includes('--inference_api_server_url'))
    throw Error('Unexpected host source');
  const end = flag + "\n        ];";
  if (!js.includes(end)) throw Error('Unexpected host argument list');
  return js.replace(start, start + "\n    const cvEndpoint = await require('./cv/test-inference-host').endpoint();")
    .replace(end, flag + "\n            '--inference_api_server_url', cvEndpoint,\n        ];\n" +
      "        for (const key of ['--cloud_code_endpoint', '--api_server_url']) {\n" +
      "            const idx = args.indexOf(key);\n" +
      "            if (idx >= 0) args[idx + 1] = cvEndpoint;\n" +
      "        }");
}

function detectSigningIdentity() {
  const explicit = argValue('--sign-identity', '');
  if (explicit) return explicit;
  if (process.argv.includes('--adhoc')) return '-';
  try {
    const out = run('security', ['find-identity', '-v', '-p', 'codesigning']).toString('utf8');
    const m = out.match(/^\s*\d+\)\s+([0-9A-F]{40})\s+"([^"]+)"/m);
    if (m && m[1]) return m[1];
  } catch {}
  return '-';
}

async function build(options = {}) {
  const replace = Boolean(options.replace || process.argv.includes('--replace'));
  const unlockMode = String(options.unlockMode || argValue('--unlock-mode', 'dynamic')).toLowerCase();
  if (!['default', 'fixed', 'dynamic'].includes(unlockMode)) {
    throw Error(`Unsupported --unlock-mode: ${unlockMode}`);
  }
  const rawLimit = options.unlockLimit ?? argValue('--unlock-limit', undefined);
  const unlockLimit = rawLimit !== undefined ? Number(rawLimit) : undefined;
  const rawTier = options.enhanceTier ?? argValue('--enhance-tier', '4');
  const enhanceTier = Number(rawTier);
  if (!Number.isInteger(enhanceTier) || enhanceTier < 0 || enhanceTier > 4) {
    throw Error(`Unsupported --enhance-tier: ${rawTier}`);
  }
  const chineseTitle = options.chineseTitle === undefined
    ? !process.argv.includes('--no-chinese-title')
    : Boolean(options.chineseTitle);
  if (process.platform !== 'darwin') throw Error('Requires macOS');
  if (fs.existsSync(dest) && !replace) throw Error('Requires an unused destination (pass --replace to overwrite)');
  run('codesign', ['--verify', '--strict', source]);
  fs.mkdirSync(home, { recursive: true });
  const work = fs.mkdtempSync(path.join(home, '.cv-build-'));
  try {
    const copy = path.join(work, 'Test.app');
    run('ditto', [source, copy]);
    const plist = path.join(copy, 'Contents/Info.plist');
    const file = path.join(copy, 'Contents/Resources/app.asar');
    const key = 'ElectronAsarIntegrity.Resources/app\\.asar.hash';
    const get = k => run('plutil', ['-extract', k, 'raw', plist]).toString().trim();
    const set = (k, v) => run('plutil', ['-replace', k, '-string', v, plist]);
    if (!/^2\.4\d\.\d+$/.test(get('CFBundleShortVersionString')) || get(key) !== hash(file)) throw Error('Unexpected baseline');
    const result = await install({
      path: file,
      stateDir: path.join(work, 'state'),
      allowIntegrityOverride: true,
      injectChinese: true,
      injectProxy: true,
      skipGuardRefresh: true,
      skipPluginRegistration: true,
      noHotInject: true,
      silent: true
    });
    if (!Array.isArray(result?.modified) || !result.modified.includes('dist/languageServer.js')) {
      throw Error('Failed to inject dist/languageServer.js custom models hook');
    }
    const lsPath = path.join(copy, 'Contents/Resources/bin/language_server');
    const unlockBackupDir = path.join(work, 'unlock-backups');
    let unlockApplied = false;
    if (unlockMode !== 'default') {
      const unlockRes = await applyUnlockAsync({
        targetPath: lsPath,
        backupDir: unlockBackupDir,
        mode: unlockMode,
        ...(unlockLimit !== undefined && Number.isFinite(unlockLimit) ? { limitTokens: unlockLimit } : {}),
        skipProcessCheck: true
      });
      if (unlockRes?.ok) {
        unlockApplied = true;
      } else {
        const msg = unlockRes?.error || unlockRes?.message || unlockRes?.reason || 'unknown';
        if (options.strictUnlock || process.argv.includes('--strict-unlock')) {
          throw Error(`Failed to apply language_server unlock (${unlockMode}): ${msg}`);
        }
        console.warn(`[warn] Skipping language_server unlock (${unlockMode}): ${msg}`);
      }
    }
    const enhanceBackupDir = path.join(work, 'enhance-backups');
    let enhanceApplied = false;
    if (enhanceTier > 0 || chineseTitle) {
      const enhRes = await applyEnhancePatchAsync(
        { promptTier: enhanceTier, chineseTitle },
        {
          targets: [{ id: 'desktop', label: 'Antigravity (Context Viewer)', path: lsPath }],
          stateDir: path.join(work, 'state'),
          backupDir: unlockBackupDir,
          enhanceBackupDir,
          skipProcessCheck: true
        }
      );
      if (enhRes?.ok) {
        enhanceApplied = true;
      } else {
        const msg = enhRes?.error || 'unknown';
        if (options.strictEnhance || process.argv.includes('--strict-enhance')) {
          throw Error(`Failed to apply language_server enhance (tier=${enhanceTier}, chineseTitle=${chineseTitle}): ${msg}`);
        }
        console.warn(`[warn] Skipping language_server enhance (tier=${enhanceTier}, chineseTitle=${chineseTitle}): ${msg}`);
      }
    }
    set(key, hash(file));
    // 注意：不能修改 CFBundleName，否则 Electron 会去 Contents/Frameworks/ 找 "<CFBundleName> Helper.app" 而启动崩溃
    set('CFBundleDisplayName', 'Antigravity (Context Viewer)');
    set('CFBundleIdentifier', 'local.contextviewer.app');
    // 声明本地网络用途，避免 macOS 15+ 静默拦截局域网代理（如 192.168.x.x）与局域网外部模型端点
    set('NSLocalNetworkUsageDescription', 'Antigravity (Context Viewer) needs local network access to connect to LAN proxy servers and local/LAN model endpoints.');
    const signIdentity = options.signIdentity || detectSigningIdentity();
    if (signIdentity !== '-') {
      // macOS 15+ 对 ad-hoc 签名会静默拒绝本地网络权限且不弹窗；使用本地代码签名证书可正常触发并持久化本地网络授权
      run('codesign', ['--force', '--sign', signIdentity, '--preserve-metadata=entitlements', lsPath]);
    }
    run('codesign', ['--force', '--sign', signIdentity, '--preserve-metadata=entitlements', copy]);
    run('codesign', ['--verify', '--deep', '--strict', copy]);
    if (fs.existsSync(dest)) {
      fs.rmSync(dest, { recursive: true, force: true });
    }
    fs.renameSync(copy, dest);
    const sidecarSrc = path.join(unlockBackupDir, 'gate3b.json');
    if (unlockApplied && fs.existsSync(sidecarSrc)) {
      const sidecar = JSON.parse(fs.readFileSync(sidecarSrc, 'utf8'));
      sidecar.targetPath = path.join(dest, 'Contents/Resources/bin/language_server');
      const targetBackupDir = getUnlockBackupDir();
      fs.mkdirSync(targetBackupDir, { recursive: true });
      fs.writeFileSync(path.join(targetBackupDir, 'gate3b.json'), JSON.stringify(sidecar, null, 2), 'utf8');
    }
    const enhBakSrc = path.join(enhanceBackupDir, 'language_server.orig.bak');
    if (enhanceApplied && fs.existsSync(enhBakSrc)) {
      const targetEnhanceDir = path.join(getUnlockBackupDir(), 'enhance');
      fs.mkdirSync(targetEnhanceDir, { recursive: true });
      fs.copyFileSync(enhBakSrc, path.join(targetEnhanceDir, 'language_server.orig.bak'));
    }
    console.log(dest);
  } finally { fs.rmSync(work, { recursive: true, force: true }); }
}
if (require.main === module) build().catch(e => { console.error(e.message); process.exitCode = 1; });
module.exports = { patch, build };
