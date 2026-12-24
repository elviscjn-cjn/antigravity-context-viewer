'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');

const ROOT_DIR = path.resolve(__dirname, '..');
const MANIFEST_PATH = path.join(ROOT_DIR, 'native', 'acv-native', 'Cargo.toml');

const TARGET_MAP = {
  'win32-x64': { triple: 'x86_64-pc-windows-gnu', exe: 'acv-native.exe', isWin: true },
  'win32-arm64': { triple: 'aarch64-pc-windows-msvc', exe: 'acv-native.exe', isWin: true },
  'darwin-x64': { triple: 'x86_64-apple-darwin', exe: 'acv-native', isWin: false },
  'darwin-arm64': { triple: 'aarch64-apple-darwin', exe: 'acv-native', isWin: false },
  'linux-x64': { triple: 'x86_64-unknown-linux-musl', exe: 'acv-native', isWin: false },
  'linux-arm64': { triple: 'aarch64-unknown-linux-musl', exe: 'acv-native', isWin: false }
};

const TRIPLE_TO_KEY = {
  'x86_64-pc-windows-gnu': 'win32-x64',
  'x86_64-pc-windows-msvc': 'win32-x64',
  'aarch64-pc-windows-gnullvm': 'win32-arm64',
  'aarch64-pc-windows-msvc': 'win32-arm64',
  'x86_64-apple-darwin': 'darwin-x64',
  'aarch64-apple-darwin': 'darwin-arm64',
  'x86_64-unknown-linux-musl': 'linux-x64',
  'aarch64-unknown-linux-musl': 'linux-arm64'
};

const ALLOWED_WIN_DLLS = new Set([
  'kernel32.dll',
  'msvcrt.dll',
  'ntdll.dll',
  'bcryptprimitives.dll',
  'userenv.dll',
  'ws2_32.dll',
  'advapi32.dll'
]);

const FORBIDDEN_WIN_DLL_RES = [
  /^libgcc_s_/i,
  /^libwinpthread/i,
  /^libstdc\+\+/i,
  /^vcruntime/i,
  /^msvcp/i
];

function isPathInsideDir(targetPath, baseDir) {
  const rel = path.relative(path.resolve(baseDir), path.resolve(targetPath));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function resolveCargoTargetDir(opts = {}) {
  const repoRoot = opts.repoRoot ? path.resolve(opts.repoRoot) : ROOT_DIR;
  let candidate = opts.targetDir || process.env.ACV_NATIVE_TARGET_DIR || process.env.CARGO_TARGET_DIR || '';
  if (!candidate) {
    const winRustDir = 'D:\\Rust';
    if (process.platform === 'win32' && fs.existsSync(winRustDir)) {
      candidate = path.join(winRustDir, 'target-acv-native');
    } else {
      candidate = path.join(os.tmpdir(), 'acv-native-target');
    }
  }
  const resolved = path.resolve(candidate);
  if (isPathInsideDir(resolved, repoRoot)) {
    throw new Error(`CARGO_TARGET_DIR 不得位于仓库根目录之内: ${resolved}`);
  }
  return resolved;
}

function resolveCargoBin(opts = {}) {
  if (opts.cargoBin) return opts.cargoBin;
  if (process.env.ACV_CARGO && fs.existsSync(process.env.ACV_CARGO)) return process.env.ACV_CARGO;
  if (process.platform === 'win32') {
    const cargoHome = process.env.CARGO_HOME || 'D:\\Rust\\.cargo';
    const localCargo = path.join(cargoHome, 'bin', 'cargo.exe');
    if (fs.existsSync(localCargo)) return localCargo;
  }
  return 'cargo';
}

function resolveObjdumpBin() {
  if (process.env.ACV_OBJDUMP && fs.existsSync(process.env.ACV_OBJDUMP)) return process.env.ACV_OBJDUMP;
  if (process.platform === 'win32') {
    const cand = 'D:\\Rust\\w64devkit\\bin\\objdump.exe';
    if (fs.existsSync(cand)) return cand;
  }
  return 'objdump';
}

function resolveGitSha(repoRoot) {
  if (process.env.ACV_GIT_SHA && process.env.ACV_GIT_SHA.trim()) {
    return process.env.ACV_GIT_SHA.trim();
  }
  try {
    const res = spawnSync('git', ['rev-parse', '--short=12', 'HEAD'], {
      cwd: repoRoot,
      encoding: 'utf8',
      stdio: 'pipe',
      windowsHide: true
    });
    if (res.status === 0 && res.stdout && res.stdout.trim()) {
      return res.stdout.trim();
    }
  } catch {}
  return 'unknown';
}

function sha256File(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function writeSha256Manifest(binPath) {
  const resolved = path.resolve(binPath);
  if (!fs.existsSync(resolved)) {
    throw new Error(`未找到待校验产物: ${resolved}`);
  }
  const sha256 = sha256File(resolved);
  const exeName = path.basename(resolved);
  const shaPath = `${resolved}.sha256`;
  fs.writeFileSync(shaPath, `${sha256}  ${exeName}\n`, 'utf8');
  return {
    binPath: resolved,
    shaPath,
    sha256,
    size: fs.statSync(resolved).size
  };
}

function checkWindowsImports(binPath) {
  const objdump = resolveObjdumpBin();
  const res = spawnSync(objdump, ['-p', binPath], {
    encoding: 'utf8',
    stdio: 'pipe',
    windowsHide: true,
    maxBuffer: 16 * 1024 * 1024
  });
  if (res.error || res.status !== 0) {
    return { checked: false, dlls: [], reason: res.error ? res.error.message : `exit ${res.status}` };
  }
  const dlls = [];
  for (const line of String(res.stdout || '').split(/\r?\n/)) {
    const m = line.match(/DLL Name:\s*(\S+)/i);
    if (m) dlls.push(m[1]);
  }
  const bad = [];
  for (const dll of dlls) {
    const low = dll.toLowerCase();
    if (FORBIDDEN_WIN_DLL_RES.some(re => re.test(dll))) {
      bad.push(dll);
      continue;
    }
    if (!ALLOWED_WIN_DLLS.has(low) && !low.startsWith('api-ms-win-core-')) {
      bad.push(dll);
    }
  }
  if (bad.length > 0) {
    throw new Error(`Windows 二进制导入了白名单之外的 DLL: ${bad.join(', ')}`);
  }
  return { checked: true, dlls };
}

function checkNoLocalPathsInBinary(binPath, extraProbes = []) {
  const buf = fs.readFileSync(binPath);
  const home = os.homedir();
  const homeUser = path.basename(home);
  const probes = new Set([
    'D:\\Rust',
    'D:/Rust',
    ...extraProbes
  ]);
  if (home && home.length >= 4) {
    probes.add(home);
    probes.add(home.replace(/\\/g, '/'));
  }
  if (homeUser && homeUser.length >= 2) {
    probes.add(`Users\\${homeUser}`);
    probes.add(`Users/${homeUser}`);
  }
  const hits = [];
  for (const needle of probes) {
    if (needle && buf.includes(Buffer.from(needle, 'utf8'))) {
      hits.push(needle);
    }
  }
  if (hits.length > 0) {
    throw new Error(`编译产物包含本机路径残留: ${hits.join(', ')}`);
  }
}

function buildNative(opts = {}) {
  const repoRoot = opts.repoRoot ? path.resolve(opts.repoRoot) : ROOT_DIR;
  const manifestPath = path.join(repoRoot, 'native', 'acv-native', 'Cargo.toml');
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`未找到 Cargo.toml: ${manifestPath}`);
  }

  let key = opts.key || `${process.platform}-${process.arch}`;
  let triple = opts.target || null;
  if (triple && TRIPLE_TO_KEY[triple]) {
    key = TRIPLE_TO_KEY[triple];
  }
  const entry = TARGET_MAP[key];
  if (!entry) {
    throw new Error(`不支持的原生构建平台键: ${key}`);
  }
  if (!triple) triple = entry.triple;

  const targetDir = resolveCargoTargetDir({ targetDir: opts.targetDir, repoRoot });
  fs.mkdirSync(targetDir, { recursive: true });

  const cargoBin = resolveCargoBin(opts);
  const cargoHome = process.env.CARGO_HOME || (process.platform === 'win32' && fs.existsSync('D:\\Rust\\.cargo') ? 'D:\\Rust\\.cargo' : path.join(os.homedir(), '.cargo'));
  const rustupHome = process.env.RUSTUP_HOME || (process.platform === 'win32' && fs.existsSync('D:\\Rust\\.rustup') ? 'D:\\Rust\\.rustup' : path.join(os.homedir(), '.rustup'));

  const rustflags = [];
  if (entry.isWin) {
    rustflags.push('-C', 'target-feature=+crt-static');
  }
  rustflags.push(`--remap-path-prefix=${cargoHome}=/cargo`);
  rustflags.push(`--remap-path-prefix=${rustupHome}=/rustup`);
  rustflags.push(`--remap-path-prefix=${path.join(repoRoot, 'native', 'acv-native')}=/acv-native`);
  rustflags.push(`--remap-path-prefix=${repoRoot}=/repo`);

  const env = {
    ...process.env,
    CARGO_TARGET_DIR: targetDir,
    CARGO_HOME: cargoHome,
    RUSTUP_HOME: rustupHome,
    CARGO_ENCODED_RUSTFLAGS: rustflags.join('\x1f'),
    ACV_GIT_SHA: resolveGitSha(repoRoot)
  };
  if (process.platform === 'win32') {
    const extraPath = [
      path.join(cargoHome, 'bin'),
      'D:\\Rust\\w64devkit\\bin'
    ].filter(p => fs.existsSync(p));
    if (extraPath.length) {
      env.PATH = `${extraPath.join(path.delimiter)}${path.delimiter}${env.PATH || ''}`;
    }
  }
  delete env.RUSTFLAGS;

  const cargoArgs = ['build', '--release', '--target', triple, '--manifest-path', manifestPath];
  if (opts.locked !== false && fs.existsSync(path.join(repoRoot, 'native', 'acv-native', 'Cargo.lock'))) {
    cargoArgs.push('--locked');
  }
  if (opts.features) {
    cargoArgs.push('--features', String(opts.features));
  }

  const res = spawnSync(cargoBin, cargoArgs, {
    cwd: repoRoot,
    env,
    encoding: 'utf8',
    stdio: opts.quiet ? 'pipe' : 'inherit',
    windowsHide: true
  });
  if (res.error) {
    throw new Error(`执行 cargo 失败: ${res.error.message}`);
  }
  if (res.status !== 0) {
    const detail = String(res.stderr || res.stdout || '').trim();
    throw new Error(`cargo build 退出码 ${res.status}${detail ? `: ${detail}` : ''}`);
  }

  const builtBin = path.join(targetDir, triple, 'release', entry.exe);
  if (!fs.existsSync(builtBin)) {
    throw new Error(`未找到编译产物: ${builtBin}`);
  }

  let importCheck = { checked: false, dlls: [] };
  if (entry.isWin && process.platform === 'win32' && opts.skipImportCheck !== true) {
    importCheck = checkWindowsImports(builtBin);
  }
  if (opts.skipPathCheck !== true) {
    checkNoLocalPathsInBinary(builtBin);
  }

  const sha256 = sha256File(builtBin);
  const size = fs.statSync(builtBin).size;

  const outputs = [];
  const writeArtifact = (dirPath) => {
    fs.mkdirSync(dirPath, { recursive: true });
    const destBin = path.join(dirPath, entry.exe);
    const destSha = path.join(dirPath, `${entry.exe}.sha256`);
    fs.writeFileSync(destBin, fs.readFileSync(builtBin));
    if (!entry.isWin) {
      try { fs.chmodSync(destBin, 0o755); } catch {}
    }
    if (opts.skipSha256 === true) {
      try { fs.rmSync(destSha, { force: true }); } catch {}
    } else {
      fs.writeFileSync(destSha, `${sha256}  ${entry.exe}\n`, 'utf8');
    }
    outputs.push(destBin);
    return destBin;
  };

  let outBinPath;
  if (opts.outDir) {
    outBinPath = writeArtifact(path.resolve(opts.outDir));
  } else {
    const distBin = writeArtifact(path.join(repoRoot, 'dist', 'native', key));
    const nativeBin = writeArtifact(path.join(repoRoot, 'native', 'bin', key));
    outBinPath = nativeBin || distBin;
  }

  return {
    ok: true,
    key,
    triple,
    exe: entry.exe,
    builtBin,
    outBinPath,
    outputs,
    targetDir,
    sha256,
    size,
    importCheck
  };
}

function parseCliArgs(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--target' && argv[i + 1]) opts.target = argv[++i];
    else if (a === '--key' && argv[i + 1]) opts.key = argv[++i];
    else if (a === '--target-dir' && argv[i + 1]) opts.targetDir = argv[++i];
    else if (a === '--out-dir' && argv[i + 1]) opts.outDir = argv[++i];
    else if (a === '--features' && argv[i + 1]) opts.features = argv[++i];
    else if (a === '--unlocked') opts.locked = false;
    else if (a === '--quiet') opts.quiet = true;
    else if (a === '--skip-import-check') opts.skipImportCheck = true;
    else if (a === '--skip-sha256') opts.skipSha256 = true;
    else if (a === '--write-sha256' && argv[i + 1]) opts.writeSha256 = argv[++i];
  }
  return opts;
}

if (require.main === module) {
  try {
    const opts = parseCliArgs(process.argv.slice(2));
    if (opts.writeSha256) {
      const manifest = writeSha256Manifest(opts.writeSha256);
      console.log(JSON.stringify(manifest, null, 2));
      process.exit(0);
    }
    const r = buildNative(opts);
    console.log(JSON.stringify({
      key: r.key,
      triple: r.triple,
      size: r.size,
      sha256: r.sha256,
      targetDir: r.targetDir,
      outputs: r.outputs,
      dlls: r.importCheck.dlls
    }, null, 2));
  } catch (err) {
    console.error(err.message || String(err));
    process.exit(1);
  }
}

module.exports = {
  TARGET_MAP,
  TRIPLE_TO_KEY,
  ALLOWED_WIN_DLLS,
  resolveCargoTargetDir,
  resolveCargoBin,
  sha256File,
  writeSha256Manifest,
  checkWindowsImports,
  checkNoLocalPathsInBinary,
  buildNative
};
