'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { StringDecoder } = require('string_decoder');
const { spawn, execFileSync } = require('child_process');
const { getStateDir } = require('./asar-engine');

const NATIVE_PROTOCOL = 1;
const CAP_REHYDRATE = 'hook.rehydrate.v1';
const CAP_NUDGE = 'hook.silent-nudge.v1';
const CAP_ATTACH = 'attachment-scan.v1';
const CAP_SESSION_DIGEST = 'session-digest.v1';

const DEFAULT_SESSION_DIGEST_TAIL_LINES = 32;
const MAX_SESSION_DIGEST_TAIL_LINES = 256;
const SESSION_DIGEST_CHUNK_SIZE = 64 * 1024;
const SESSION_DIGEST_CARRY_CAP = 17;
const MAX_SESSION_DIGEST_CACHE_ENTRIES = 256;
const DEFAULT_SESSION_DIGEST_TIMEOUT_MS = 2500;

const DIGEST_NEEDLE_COMPACT_XML = Buffer.from('<CONTEXT_SUMMARY>', 'utf8');
const DIGEST_NEEDLE_COMPACT_QUOTED = Buffer.from('"compacted"', 'utf8');
const DIGEST_NEEDLE_COMPACT_SNAKE = Buffer.from('context_compaction', 'utf8');
const DIGEST_NEEDLE_TOOL_CALLS = Buffer.from('"toolCalls"', 'utf8');
const DIGEST_NEEDLE_TOOL_NAME = Buffer.from('"toolName"', 'utf8');
const DIGEST_NEEDLE_SUBAGENT = Buffer.from('"invoke_subagent"', 'utf8');

const RESERVED_WIN_DEVICE_RE = /^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i;

const CAP_TO_PY_NAME = {
  [CAP_REHYDRATE]: 'rehydrate_after_compact.py',
  [CAP_NUDGE]: 'silent_turn_nudge.py',
  [CAP_ATTACH]: 'attachment_scan.py'
};

const SUPPORTED_PLATFORM_KEYS = new Set([
  'win32-x64',
  'win32-arm64',
  'darwin-x64',
  'darwin-arm64',
  'linux-x64',
  'linux-arm64'
]);

const PROBE_CACHE_TTL_MS = 30_000;
const MAX_NATIVE_CACHE_ENTRIES = 128;
const probeCache = new Map();
const hashStatCache = new Map();
const packagedBinaryCache = new Map();
const installedNativeCache = new Map();
const sessionDigestCache = new Map();

function clearNativeCaches() {
  probeCache.clear();
  hashStatCache.clear();
  packagedBinaryCache.clear();
  installedNativeCache.clear();
  sessionDigestCache.clear();
}

function getNativeCacheStats() {
  return {
    probeEntries: probeCache.size,
    hashEntries: hashStatCache.size,
    packagedEntries: packagedBinaryCache.size,
    installedEntries: installedNativeCache.size,
    sessionDigestEntries: sessionDigestCache.size
  };
}

function setBoundedMapEntry(map, key, value, maxEntries = MAX_NATIVE_CACHE_ENTRIES) {
  if (map.has(key)) {
    map.delete(key);
  } else if (map.size >= maxEntries) {
    const oldestKey = map.keys().next().value;
    if (oldestKey !== undefined) map.delete(oldestKey);
  }
  map.set(key, value);
}

function getNativePlatformKey(platform = process.platform, arch = process.arch) {
  const key = `${platform}-${arch}`;
  return SUPPORTED_PLATFORM_KEYS.has(key) ? key : null;
}

function getNativeExeName(platform = process.platform) {
  return platform === 'win32' ? 'acv-native.exe' : 'acv-native';
}

function sha256Buffer(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function normalizedPySha256(bufOrStr) {
  const text = Buffer.isBuffer(bufOrStr) ? bufOrStr.toString('utf8') : String(bufOrStr || '');
  const normalized = text.replace(/\r\n/g, '\n');
  return crypto.createHash('sha256').update(normalized, 'utf8').digest('hex');
}

function isTestModeActive() {
  return (
    process.env.AG_METER_TEST_MODE === '1' ||
    process.env.NODE_ENV === 'test' ||
    Boolean(process.env.NODE_TEST_CONTEXT)
  );
}

function getNativeDisabledReason(options = {}) {
  if (process.env.AG_METER_NATIVE === '0') return 'env';
  if (options && options.native === false) return 'env';
  const hasInjectedNative = Boolean(options && typeof options._nativeProbe === 'function');
  const hasTestBinEnv = Boolean(
    process.env.AG_METER_NATIVE_TEST_BIN && String(process.env.AG_METER_NATIVE_TEST_BIN).trim()
  );
  if (isTestModeActive() && !hasInjectedNative && !hasTestBinEnv) {
    return 'test';
  }
  if (options && typeof options._pythonProbe === 'function' && !hasInjectedNative) {
    return 'test';
  }
  return null;
}

function isNativeDisabled(options = {}) {
  return getNativeDisabledReason(options) !== null;
}

function hasAsarSegment(p) {
  return /\.asar(?:[\\/]|$)/i.test(String(p || ''));
}

function isPathWithinDir(targetPath, rootDir, platform = process.platform) {
  const pathMod = platform === 'win32' ? path.win32 : path.posix;
  const norm = (s) => {
    let out = String(s || '');
    if (platform === 'win32') {
      out = out.replace(/^\\\\\?\\(?=[A-Za-z]:\\)/, '');
      out = pathMod.resolve(out).replace(/[\\/]+$/, '').toLowerCase();
    } else {
      out = pathMod.resolve(out);
      if (out.length > 1) out = out.replace(/\/+$/, '');
    }
    return out;
  };
  const r = norm(rootDir);
  const t = norm(targetPath);
  if (t === r) return true;
  const rel = pathMod.relative(r, t);
  return Boolean(rel) && rel !== '..' && !rel.startsWith('..' + pathMod.sep) && !pathMod.isAbsolute(rel);
}

function lstatSafe(filePath) {
  try {
    return fs.lstatSync(filePath);
  } catch (err) {
    if (err && err.code === 'ENOENT') return null;
    throw err;
  }
}

function sha256FileCached(filePath) {
  const resolvedPath = path.resolve(filePath);
  const st = fs.lstatSync(resolvedPath);
  if (!st.isFile() || st.isSymbolicLink()) {
    hashStatCache.delete(resolvedPath);
    throw new Error('not_regular_file');
  }
  const cached = hashStatCache.get(resolvedPath);
  if (cached && cached.mtimeMs === st.mtimeMs && cached.size === st.size) {
    return cached.digest;
  }
  const digest = sha256Buffer(fs.readFileSync(resolvedPath));
  setBoundedMapEntry(hashStatCache, resolvedPath, {
    mtimeMs: st.mtimeMs,
    size: st.size,
    digest
  });
  return digest;
}

function resolvePackagedNativeBinary(sourceRoot, options = {}) {
  if (!sourceRoot || typeof sourceRoot !== 'string') return null;
  if (hasAsarSegment(sourceRoot)) return null;

  const platform = options.platform || process.platform;
  const arch = options.arch || process.arch;
  const key = getNativePlatformKey(platform, arch);
  if (!key) return null;

  const exe = getNativeExeName(platform);
  const absRoot = path.resolve(sourceRoot);
  const parentRoot = path.dirname(absRoot);
  const pkgCacheKey = `${absRoot}|${key}`;

  const candidates = [
    { file: path.join(absRoot, 'native', 'bin', key, exe), boundRoot: absRoot, manifestDir: path.join(absRoot, 'native') },
    { file: path.join(parentRoot, 'native', 'bin', key, exe), boundRoot: parentRoot, manifestDir: path.join(parentRoot, 'native') },
    { file: path.join(absRoot, 'dist', 'native', key, exe), boundRoot: absRoot, manifestDir: path.join(absRoot, 'native') }
  ];

  for (const cand of candidates) {
    if (hasAsarSegment(cand.file)) continue;
    let st;
    try {
      st = lstatSafe(cand.file);
    } catch {
      continue;
    }
    if (!st) continue;
    if (st.isSymbolicLink() || !st.isFile()) {
      packagedBinaryCache.delete(pkgCacheKey);
      if (options._diag) options._diag.reason = 'symlink_source';
      return null;
    }
    let realFile;
    let realBound;
    try {
      realFile = fs.realpathSync(cand.file);
      realBound = fs.realpathSync(cand.boundRoot);
    } catch {
      continue;
    }
    if (!isPathWithinDir(realFile, realBound, platform)) {
      packagedBinaryCache.delete(pkgCacheKey);
      if (options._diag) options._diag.reason = 'path_escape';
      return null;
    }

    const manifestPath = path.join(cand.manifestDir, 'native-manifest.json');
    let mfSt = null;
    try {
      mfSt = lstatSafe(manifestPath);
    } catch {
      mfSt = null;
    }
    const metaSig = `${realFile}|${st.mtimeMs}|${st.size}|${mfSt ? `${mfSt.mtimeMs}:${mfSt.size}` : 'none'}`;
    if (!options.noCache) {
      const cachedPkg = packagedBinaryCache.get(pkgCacheKey);
      if (cachedPkg && cachedPkg.metaSig === metaSig) {
        return { ...cachedPkg.value };
      }
    }

    let actualSha;
    try {
      actualSha = sha256FileCached(realFile);
    } catch {
      actualSha = sha256Buffer(fs.readFileSync(realFile));
    }
    if (mfSt) {
      try {
        const mf = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
        const expected = mf?.binaries?.[key]?.sha256;
        if (expected && String(expected).toLowerCase() !== actualSha.toLowerCase()) {
          packagedBinaryCache.delete(pkgCacheKey);
          if (options._diag) options._diag.reason = 'manifest_mismatch';
          return null;
        }
      } catch {
        packagedBinaryCache.delete(pkgCacheKey);
        if (options._diag) options._diag.reason = 'manifest_invalid';
        return null;
      }
    }

    const resolved = {
      path: realFile,
      sha256: actualSha,
      size: st.size,
      key
    };
    setBoundedMapEntry(packagedBinaryCache, pkgCacheKey, { metaSig, value: resolved }, 64);
    return { ...resolved };
  }
  packagedBinaryCache.delete(pkgCacheKey);
  return null;
}

function isPermissionError(err) {
  const code = err && typeof err.code === 'string' ? err.code.toUpperCase() : '';
  return code === 'EACCES' || code === 'EPERM';
}

function probeNativeBinary(binPath, options = {}) {
  if (!binPath || typeof binPath !== 'string') {
    return { ok: false, reason: 'missing_path', info: null };
  }
  const resolvedBinPath = path.resolve(binPath);
  let st;
  try {
    st = lstatSafe(resolvedBinPath);
    if (!st || st.isSymbolicLink() || !st.isFile()) {
      probeCache.delete(resolvedBinPath);
      return { ok: false, reason: 'not_regular_file', info: null };
    }
  } catch (err) {
    probeCache.delete(resolvedBinPath);
    if (isPermissionError(err)) {
      return { ok: false, reason: 'permission_denied', info: null };
    }
    return { ok: false, reason: 'stat_failed', info: null };
  }

  const now = Date.now();
  const hasCustomExec = typeof options._execFileSync === 'function';
  const cached = probeCache.get(resolvedBinPath);
  if (
    cached &&
    cached.mtimeMs === st.mtimeMs &&
    cached.size === st.size &&
    (!hasCustomExec || cached.customExec === options._execFileSync)
  ) {
    const isCachedPermDeny = !cached.value.ok && (
      cached.value.reason === 'EACCES' ||
      cached.value.reason === 'EPERM' ||
      cached.value.reason === 'permission_denied'
    );
    if (isCachedPermDeny && !options.forceProbe && (now - cached.ts < PROBE_CACHE_TTL_MS)) {
      return { ...cached.value, info: null };
    }
    if (!options.noCache && (cached.value.ok || cached.value.reason === 'invalid_version_info' || (now - cached.ts < PROBE_CACHE_TTL_MS))) {
      return {
        ...cached.value,
        info: cached.value.info ? { ...cached.value.info } : null
      };
    }
  }

  const runExecSync = hasCustomExec ? options._execFileSync : execFileSync;
  try {
    const stdout = runExecSync(binPath, ['version', '--json'], {
      encoding: 'utf8',
      timeout: Number(options.timeoutMs) || 3000,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe']
    });
    const firstLine = String(stdout || '').trim().split(/\r?\n/)[0] || '';
    const info = JSON.parse(firstLine);
    if (
      !info ||
      typeof info !== 'object' ||
      info.name !== 'acv-native' ||
      info.protocol !== NATIVE_PROTOCOL ||
      !Array.isArray(info.capabilities)
    ) {
      const invalidRes = { ok: false, reason: 'invalid_version_info', info: null };
      setBoundedMapEntry(probeCache, resolvedBinPath, {
        mtimeMs: st.mtimeMs,
        size: st.size,
        ts: now,
        customExec: hasCustomExec ? options._execFileSync : null,
        value: invalidRes
      });
      return { ...invalidRes };
    }
    const res = { ok: true, reason: null, info };
    setBoundedMapEntry(probeCache, resolvedBinPath, {
      mtimeMs: st.mtimeMs,
      size: st.size,
      ts: now,
      customExec: hasCustomExec ? options._execFileSync : null,
      value: res
    });
    return { ...res, info: { ...info } };
  } catch (err) {
    const reason = err?.code || 'probe_failed';
    const failRes = { ok: false, reason, info: null };
    if (reason !== 'ETIMEDOUT') {
      setBoundedMapEntry(probeCache, resolvedBinPath, {
        mtimeMs: st.mtimeMs,
        size: st.size,
        ts: now,
        customExec: hasCustomExec ? options._execFileSync : null,
        value: failRes
      });
    } else {
      probeCache.delete(resolvedBinPath);
    }
    return failRes;
  }
}

function writeJsonAtomic(targetPath, data) {
  const dir = path.dirname(targetPath);
  const tmp = path.join(dir, `.${path.basename(targetPath)}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`);
  const content = JSON.stringify(data, null, 2) + '\n';
  const fd = fs.openSync(tmp, 'wx', 0o600);
  try {
    fs.writeFileSync(fd, content, 'utf8');
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(tmp, targetPath);
}

function installNativeBinary({ sourceRoot, stateDir, platform, arch } = {}) {
  try {
    const effPlatform = platform || process.platform;
    const effArch = arch || process.arch;
    const key = getNativePlatformKey(effPlatform, effArch);
    if (!key) {
      return { ok: true, skipped: true, reason: 'unsupported_platform', path: null, sha256: null };
    }

    const diag = {};
    const src = resolvePackagedNativeBinary(sourceRoot, { platform: effPlatform, arch: effArch, _diag: diag });
    if (!src) {
      return {
        ok: diag.reason ? false : true,
        skipped: !diag.reason,
        reason: diag.reason || 'no_packaged_binary',
        path: null,
        sha256: null
      };
    }

    const targetStateDir = stateDir ? path.resolve(stateDir) : getStateDir();
    const binDir = path.join(targetStateDir, 'bin');

    const existingDirStat = lstatSafe(binDir);
    if (existingDirStat) {
      if (existingDirStat.isSymbolicLink() || !existingDirStat.isDirectory()) {
        return { ok: false, skipped: false, reason: 'bin_dir_unsafe', path: null, sha256: null };
      }
    } else {
      fs.mkdirSync(binDir, { recursive: true });
      const createdStat = lstatSafe(binDir);
      if (!createdStat || createdStat.isSymbolicLink() || !createdStat.isDirectory()) {
        return { ok: false, skipped: false, reason: 'bin_dir_unsafe', path: null, sha256: null };
      }
    }

    const ext = effPlatform === 'win32' ? '.exe' : '';
    const fileName = `acv-native-${src.sha256.slice(0, 12)}${ext}`;
    const targetPath = path.join(binDir, fileName);

    let needWrite = true;
    const existingBin = lstatSafe(targetPath);
    if (existingBin) {
      if (existingBin.isSymbolicLink() || !existingBin.isFile()) {
        return { ok: false, skipped: false, reason: 'target_unsafe', path: null, sha256: null };
      }
      if (sha256Buffer(fs.readFileSync(targetPath)) === src.sha256) {
        needWrite = false;
      }
    }

    if (needWrite) {
      const rawBytes = fs.readFileSync(src.path);
      const tmpPath = path.join(binDir, `.acv-native.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`);
      const fd = fs.openSync(tmpPath, 'wx', 0o755);
      try {
        fs.writeFileSync(fd, rawBytes);
        if (effPlatform !== 'win32') {
          try { fs.fchmodSync(fd, 0o755); } catch {}
        }
      } finally {
        fs.closeSync(fd);
      }
      try {
        fs.renameSync(tmpPath, targetPath);
      } catch (err) {
        try { fs.unlinkSync(tmpPath); } catch {}
        throw err;
      }
      if (effPlatform !== 'win32') {
        try { fs.chmodSync(targetPath, 0o755); } catch {}
      }
    }

    const verifySha = sha256Buffer(fs.readFileSync(targetPath));
    if (verifySha !== src.sha256) {
      try { fs.unlinkSync(targetPath); } catch {}
      return { ok: false, skipped: false, reason: 'sha_mismatch', path: null, sha256: null };
    }

    const probe = probeNativeBinary(targetPath, { noCache: true });
    const manifest = {
      schema: 1,
      key,
      file: fileName,
      sha256: src.sha256,
      engineVersion: probe.info?.engineVersion || null,
      productVersion: probe.info?.productVersion || null,
      protocol: probe.info?.protocol || NATIVE_PROTOCOL,
      capabilities: probe.info?.capabilities || [],
      parityPins: probe.info?.parityPins || {},
      probeOk: probe.ok,
      installedAt: new Date().toISOString()
    };
    const manifestFilePath = path.join(binDir, 'native-manifest.json');
    writeJsonAtomic(manifestFilePath, manifest);
    installedNativeCache.delete(manifestFilePath);

    try {
      for (const name of fs.readdirSync(binDir)) {
        if (name === fileName) continue;
        if (/^acv-native-[0-9a-f]{12}(?:\.exe)?$/i.test(name)) {
          const oldPath = path.join(binDir, name);
          try {
            const st = lstatSafe(oldPath);
            if (st && st.isFile() && !st.isSymbolicLink()) fs.unlinkSync(oldPath);
          } catch {}
        }
      }
    } catch {}

    return {
      ok: true,
      skipped: false,
      reason: probe.ok ? null : 'probe_failed',
      path: targetPath,
      sha256: src.sha256,
      probeOk: probe.ok
    };
  } catch (err) {
    return {
      ok: false,
      skipped: false,
      reason: err?.message || 'install_failed',
      path: null,
      sha256: null
    };
  }
}

function getInstalledNative(options = {}) {
  const disabledReason = getNativeDisabledReason(options);
  if (disabledReason) {
    return { ok: false, reason: disabledReason, path: null, sha256: null, info: null };
  }

  if (options && typeof options._nativeProbe === 'function') {
    return options._nativeProbe();
  }

  const testBin = process.env.AG_METER_NATIVE_TEST_BIN && String(process.env.AG_METER_NATIVE_TEST_BIN).trim();
  if (testBin) {
    const resolvedTestBin = path.resolve(testBin);
    const testCacheKey = `test|${resolvedTestBin}`;
    try {
      const st = lstatSafe(resolvedTestBin);
      if (!st || st.isSymbolicLink() || !st.isFile()) {
        installedNativeCache.delete(testCacheKey);
        return { ok: false, reason: 'not_installed', path: null, sha256: null, info: null };
      }
      if (!options.noCache) {
        const cachedTest = installedNativeCache.get(testCacheKey);
        if (cachedTest && cachedTest.binMtimeMs === st.mtimeMs && cachedTest.binSize === st.size) {
          return {
            ...cachedTest.value,
            info: cachedTest.value.info ? { ...cachedTest.value.info } : null
          };
        }
      }
      const sha256 = sha256FileCached(resolvedTestBin);
      const probe = probeNativeBinary(resolvedTestBin, options);
      if (!probe.ok) {
        installedNativeCache.delete(testCacheKey);
        return { ok: false, reason: 'probe_failed', path: testBin, sha256, info: null };
      }
      const res = { ok: true, reason: null, path: testBin, sha256, info: probe.info };
      setBoundedMapEntry(installedNativeCache, testCacheKey, {
        binMtimeMs: st.mtimeMs,
        binSize: st.size,
        value: res
      });
      return { ...res, info: { ...res.info } };
    } catch {
      installedNativeCache.delete(testCacheKey);
      return { ok: false, reason: 'probe_failed', path: null, sha256: null, info: null };
    }
  }

  const key = getNativePlatformKey(options.platform || process.platform, options.arch || process.arch);
  if (!key) {
    return { ok: false, reason: 'unsupported_platform', path: null, sha256: null, info: null };
  }

  const targetStateDir = options.stateDir ? path.resolve(options.stateDir) : getStateDir();
  const binDir = path.join(targetStateDir, 'bin');
  const manifestPath = path.join(binDir, 'native-manifest.json');
  try {
    const dirSt = lstatSafe(binDir);
    if (!dirSt || dirSt.isSymbolicLink() || !dirSt.isDirectory()) {
      installedNativeCache.delete(manifestPath);
      return { ok: false, reason: 'not_installed', path: null, sha256: null, info: null };
    }
    const mfSt = lstatSafe(manifestPath);
    if (!mfSt || mfSt.isSymbolicLink() || !mfSt.isFile()) {
      installedNativeCache.delete(manifestPath);
      return { ok: false, reason: 'not_installed', path: null, sha256: null, info: null };
    }
    if (!options.noCache) {
      const cachedInst = installedNativeCache.get(manifestPath);
      if (cachedInst && cachedInst.mfMtimeMs === mfSt.mtimeMs && cachedInst.mfSize === mfSt.size) {
        const binSt = lstatSafe(cachedInst.binPath);
        if (
          binSt &&
          !binSt.isSymbolicLink() &&
          binSt.isFile() &&
          binSt.mtimeMs === cachedInst.binMtimeMs &&
          binSt.size === cachedInst.binSize
        ) {
          return {
            ...cachedInst.value,
            info: cachedInst.value.info ? { ...cachedInst.value.info } : null
          };
        }
      }
    }
    const mf = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    if (!mf || mf.schema !== 1 || mf.protocol !== NATIVE_PROTOCOL || mf.probeOk === false) {
      installedNativeCache.delete(manifestPath);
      return { ok: false, reason: mf?.probeOk === false ? 'probe_failed' : 'not_installed', path: null, sha256: null, info: null };
    }
    if (typeof mf.file !== 'string' || !/^acv-native-[0-9a-f]{12}(?:\.exe)?$/i.test(mf.file)) {
      installedNativeCache.delete(manifestPath);
      return { ok: false, reason: 'not_installed', path: null, sha256: null, info: null };
    }
    const binPath = path.join(binDir, mf.file);
    const binSt = lstatSafe(binPath);
    if (!binSt || binSt.isSymbolicLink() || !binSt.isFile()) {
      installedNativeCache.delete(manifestPath);
      return { ok: false, reason: 'not_installed', path: null, sha256: null, info: null };
    }
    const actualSha = sha256FileCached(binPath);
    if (!mf.sha256 || actualSha.toLowerCase() !== String(mf.sha256).toLowerCase()) {
      installedNativeCache.delete(manifestPath);
      return { ok: false, reason: 'sha_mismatch', path: null, sha256: null, info: null };
    }
    const info = {
      name: 'acv-native',
      engineVersion: mf.engineVersion || '1.0.0',
      productVersion: mf.productVersion || null,
      protocol: mf.protocol,
      capabilities: Array.isArray(mf.capabilities) ? mf.capabilities : [],
      parityPins: mf.parityPins && typeof mf.parityPins === 'object' ? mf.parityPins : {}
    };
    const res = { ok: true, reason: null, path: binPath, sha256: actualSha, info };
    setBoundedMapEntry(installedNativeCache, manifestPath, {
      mfMtimeMs: mfSt.mtimeMs,
      mfSize: mfSt.size,
      binPath,
      binMtimeMs: binSt.mtimeMs,
      binSize: binSt.size,
      value: res
    });
    return { ...res, info: { ...res.info } };
  } catch {
    installedNativeCache.delete(manifestPath);
    return { ok: false, reason: 'not_installed', path: null, sha256: null, info: null };
  }
}

function nativeSupports(cap, info, bundledPyShaOrBuf) {
  if (!info || typeof info !== 'object') return false;
  if (info.name !== 'acv-native' || info.protocol !== NATIVE_PROTOCOL) return false;
  if (!Array.isArray(info.capabilities) || !info.capabilities.includes(cap)) return false;

  const pyName = CAP_TO_PY_NAME[cap];
  if (pyName && bundledPyShaOrBuf !== undefined && bundledPyShaOrBuf !== null) {
    const expectedSha = (typeof bundledPyShaOrBuf === 'string' && /^[0-9a-f]{64}$/i.test(bundledPyShaOrBuf))
      ? bundledPyShaOrBuf.toLowerCase()
      : normalizedPySha256(bundledPyShaOrBuf);
    const pinned = info.parityPins && typeof info.parityPins[pyName] === 'string'
      ? info.parityPins[pyName].toLowerCase()
      : '';
    if (!pinned || pinned !== expectedSha) {
      return false;
    }
  }
  return true;
}

function emptyScanRecord() {
  return { chars: 0, bytes: 0, low: 0, high: 0 };
}

function runNativeAttachmentScan(items, options = {}) {
  const signal = options.signal || null;
  const timeoutMs = Math.max(10, Number(options.timeoutMs) || 120_000);
  const killGraceMs = Math.max(20, Math.min(2000, Number(options.killGraceMs) || 300));
  const spawnFn = typeof options._spawn === 'function' ? options._spawn : spawn;
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      return resolve(items.map(item => ({
        key: item.key,
        ...emptyScanRecord(),
        status: 'unknown',
        unknownParts: ['扫描已切换会话取消']
      })));
    }
    let binPath = options.binPath || null;
    if (!binPath) {
      const inst = getInstalledNative(options);
      if (!inst.ok || !inst.path) {
        return reject(new Error('原生附件扫描引擎不可用'));
      }
      binPath = inst.path;
    }

    if (spawnFn === spawn && process.platform !== 'win32') {
      try {
        fs.accessSync(binPath, fs.constants.X_OK);
      } catch (accessErr) {
        if (isPermissionError(accessErr)) {
          return reject(accessErr);
        }
      }
    }

    let child;
    try {
      child = spawnFn(binPath, ['attachment-scan', '--json-lines'], {
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe']
      });
    } catch (spawnErr) {
      return reject(spawnErr);
    }

    const stdoutDecoder = new StringDecoder('utf8');
    const stderrDecoder = new StringDecoder('utf8');
    let output = '';
    let errors = '';
    let timedOut = false;
    let aborted = false;
    let settled = false;
    let closed = false;
    let forceKillTimer = null;
    const completed = [];

    const clearAllTimers = () => {
      clearTimeout(timer);
      if (forceKillTimer !== null) {
        clearTimeout(forceKillTimer);
        forceKillTimer = null;
      }
      if (signal) signal.removeEventListener('abort', onAbort);
    };

    const terminateChild = () => {
      try {
        child.kill('SIGTERM');
      } catch {
        try { child.kill(); } catch {}
      }
      if (forceKillTimer === null && !closed) {
        forceKillTimer = setTimeout(() => {
          forceKillTimer = null;
          if (closed) return;
          try {
            child.kill('SIGKILL');
          } catch {
            try { child.kill(); } catch {}
          }
          if (!settled && (timedOut || aborted)) {
            settled = true;
            clearAllTimers();
            const reason = aborted ? '扫描已切换会话取消' : '扫描超时，未完成部分不计为零';
            const done = new Set(completed.map(v => v.key));
            for (const item of items) {
              if (!done.has(item.key)) {
                completed.push({
                  key: item.key,
                  ...emptyScanRecord(),
                  status: 'unknown',
                  unknownParts: [reason]
                });
              }
            }
            resolve(completed);
          }
        }, killGraceMs);
        forceKillTimer?.unref?.();
      }
    };

    const onAbort = () => {
      aborted = true;
      terminateChild();
    };
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
    const timer = setTimeout(() => {
      timedOut = true;
      terminateChild();
    }, timeoutMs);
    timer?.unref?.();

    const flushOutputLines = (flushEnd = false) => {
      if (flushEnd) {
        output += stdoutDecoder.end();
      }
      let at;
      while ((at = output.indexOf('\n')) >= 0) {
        const line = output.slice(0, at).trim();
        output = output.slice(at + 1);
        if (line) {
          try { completed.push(JSON.parse(line)); } catch {}
        }
      }
      if (flushEnd) {
        const tail = output.trim();
        output = '';
        if (tail) {
          try { completed.push(JSON.parse(tail)); } catch {}
        }
      }
    };

    child.stdout.on('data', chunk => {
      output += Buffer.isBuffer(chunk) ? stdoutDecoder.write(chunk) : String(chunk);
      flushOutputLines(false);
    });
    child.stderr.on('data', chunk => {
      if (errors.length < 1000) {
        errors += Buffer.isBuffer(chunk) ? stderrDecoder.write(chunk) : String(chunk);
      }
    });
    child.on('error', err => {
      closed = true;
      clearAllTimers();
      if (settled) return;
      settled = true;
      reject(err);
    });
    child.on('close', code => {
      closed = true;
      clearAllTimers();
      if (settled) return;
      settled = true;
      flushOutputLines(true);
      if (errors.length < 1000) errors += stderrDecoder.end();
      const reason = aborted
        ? '扫描已切换会话取消'
        : timedOut
          ? '扫描超时，未完成部分不计为零'
          : code !== 0
            ? '解析进程失败：' + errors.slice(0, 160)
            : '附件没有返回解析结果';
      const done = new Set(completed.map(v => v.key));
      for (const item of items) {
        if (!done.has(item.key)) {
          completed.push({
            key: item.key,
            ...emptyScanRecord(),
            status: 'unknown',
            unknownParts: [reason]
          });
        }
      }
      resolve(completed);
    });
    child.stdin.on('error', () => {});
    child.stdin.end(JSON.stringify(items));
  });
}

function normalizeSessionDigestTailLines(raw) {
  if (raw === undefined || raw === null || raw === '') {
    return DEFAULT_SESSION_DIGEST_TAIL_LINES;
  }
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) {
    return DEFAULT_SESSION_DIGEST_TAIL_LINES;
  }
  return Math.min(MAX_SESSION_DIGEST_TAIL_LINES, Math.floor(n));
}

function isSafeDigestFilePath(rawPath, platform = process.platform) {
  if (typeof rawPath !== 'string' || !rawPath.trim()) return false;
  if (rawPath.includes('\0')) return false;
  if (rawPath.startsWith('\\\\') || rawPath.startsWith('//')) return false;
  const resolved = path.resolve(rawPath);
  if (resolved.startsWith('\\\\') || resolved.startsWith('//')) return false;
  const parts = resolved.split(/[\\/]+/).filter(Boolean);
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (platform === 'win32' && i === 0 && /^[A-Za-z]:$/.test(part)) continue;
    if (part === '..') return false;
    const base = part.split('.')[0].replace(/[ .]+$/, '');
    if (RESERVED_WIN_DEVICE_RE.test(base)) return false;
  }
  return true;
}

function bufferSliceHasNonWs(buf, start, end) {
  for (let i = start; i < end; i++) {
    const b = buf[i];
    if (b !== 0x20 && b !== 0x09 && b !== 0x0d && b !== 0x0b && b !== 0x0c) {
      return true;
    }
  }
  return false;
}

function cloneSessionDigestResult(digest, cached = false) {
  return {
    ok: true,
    engine: digest.engine,
    cached: Boolean(cached),
    fileBytes: digest.fileBytes,
    totalLines: digest.totalLines,
    nonEmptyLines: digest.nonEmptyLines,
    compactionCount: digest.compactionCount,
    toolCallCount: digest.toolCallCount,
    subagentCount: digest.subagentCount,
    tailOffsets: Array.isArray(digest.tailOffsets)
      ? digest.tailOffsets.map(pair => [pair[0], pair[1]])
      : [],
    elapsedUs: digest.elapsedUs,
    mtimeMs: digest.mtimeMs,
    size: digest.size
  };
}

function scanSessionTranscriptDigestJs(filePath, options = {}) {
  const fsImpl = options.fs || fs;
  const platform = options.platform || process.platform;
  const tailLimit = normalizeSessionDigestTailLines(options.tailLines);

  if (!isSafeDigestFilePath(filePath, platform)) {
    return { ok: false, error: 'invalid_path', engine: 'js-fallback' };
  }

  const resolvedPath = path.resolve(filePath);
  let st;
  try {
    st = fsImpl.lstatSync(resolvedPath);
  } catch (err) {
    const code = err && err.code === 'ENOENT'
      ? 'file_not_found'
      : isPermissionError(err)
        ? 'permission_denied'
        : 'stat_failed';
    return { ok: false, error: code, engine: 'js-fallback' };
  }
  if (!st) {
    return { ok: false, error: 'file_not_found', engine: 'js-fallback' };
  }
  if (typeof st.isSymbolicLink === 'function' && st.isSymbolicLink()) {
    return { ok: false, error: 'symlink_not_allowed', engine: 'js-fallback' };
  }
  if (typeof st.isDirectory === 'function' && st.isDirectory()) {
    return { ok: false, error: 'is_directory', engine: 'js-fallback' };
  }
  if (typeof st.isFile === 'function' && !st.isFile()) {
    return { ok: false, error: 'not_regular_file', engine: 'js-fallback' };
  }

  const t0 = process.hrtime.bigint();
  let fd = null;
  try {
    fd = fsImpl.openSync(resolvedPath, 'r');
    const chunkBuf = Buffer.allocUnsafe(SESSION_DIGEST_CHUNK_SIZE);
    const carryBuf = Buffer.allocUnsafe(SESSION_DIGEST_CARRY_CAP);
    const seamBuf = Buffer.allocUnsafe(SESSION_DIGEST_CARRY_CAP * 2);

    let fileBytes = 0;
    let totalLines = 0;
    let nonEmptyLines = 0;
    let compactionCount = 0;
    let toolCallCount = 0;
    let subagentCount = 0;

    const ring = tailLimit > 0 ? new Array(tailLimit) : null;
    let ringHead = 0;
    let ringCount = 0;

    let lineStart = 0;
    let lineLen = 0;
    let lastByte = -1;
    let hasNonWs = false;
    let hitCompaction = false;
    let hitToolCall = false;
    let hitSubagent = false;
    let carryLen = 0;

    const scanPatternsInView = (view) => {
      if (!hitCompaction && (
        view.indexOf(DIGEST_NEEDLE_COMPACT_XML) !== -1 ||
        view.indexOf(DIGEST_NEEDLE_COMPACT_QUOTED) !== -1 ||
        view.indexOf(DIGEST_NEEDLE_COMPACT_SNAKE) !== -1
      )) {
        hitCompaction = true;
      }
      if (!hitSubagent && view.indexOf(DIGEST_NEEDLE_SUBAGENT) !== -1) {
        hitSubagent = true;
        hitToolCall = true;
      }
      if (!hitToolCall && (
        view.indexOf(DIGEST_NEEDLE_TOOL_CALLS) !== -1 ||
        view.indexOf(DIGEST_NEEDLE_TOOL_NAME) !== -1
      )) {
        hitToolCall = true;
      }
    };

    const feedSegment = (buf, segStart, segEnd, isLineEnding) => {
      const segLen = segEnd - segStart;
      if (segLen <= 0) return;
      if (!hasNonWs && bufferSliceHasNonWs(buf, segStart, segEnd)) {
        hasNonWs = true;
      }
      if (carryLen > 0) {
        const take = Math.min(segLen, SESSION_DIGEST_CARRY_CAP);
        carryBuf.copy(seamBuf, 0, 0, carryLen);
        buf.copy(seamBuf, carryLen, segStart, segStart + take);
        scanPatternsInView(seamBuf.subarray(0, carryLen + take));
      }
      scanPatternsInView(buf.subarray(segStart, segEnd));

      lineLen += segLen;
      lastByte = buf[segEnd - 1];

      if (!isLineEnding) {
        if (segLen >= SESSION_DIGEST_CARRY_CAP) {
          buf.copy(carryBuf, 0, segEnd - SESSION_DIGEST_CARRY_CAP, segEnd);
          carryLen = SESSION_DIGEST_CARRY_CAP;
        } else {
          const total = carryLen + segLen;
          if (total <= SESSION_DIGEST_CARRY_CAP) {
            buf.copy(carryBuf, carryLen, segStart, segEnd);
            carryLen = total;
          } else {
            const dropN = total - SESSION_DIGEST_CARRY_CAP;
            carryBuf.copy(carryBuf, 0, dropN, carryLen);
            const kept = carryLen - dropN;
            buf.copy(carryBuf, kept, segStart, segEnd);
            carryLen = SESSION_DIGEST_CARRY_CAP;
          }
        }
      }
    };

    const finishLine = (nextLineStart) => {
      totalLines += 1;
      if (hasNonWs) {
        nonEmptyLines += 1;
        if (hitCompaction) compactionCount += 1;
        if (hitToolCall) toolCallCount += 1;
        if (hitSubagent) subagentCount += 1;
        if (tailLimit > 0 && ring) {
          const contentEnd = (lastByte === 0x0d && lineLen > 0)
            ? (lineStart + lineLen - 1)
            : (lineStart + lineLen);
          const slot = (ringHead + ringCount) % tailLimit;
          if (ringCount === tailLimit) {
            ring[ringHead] = [lineStart, contentEnd];
            ringHead = (ringHead + 1) % tailLimit;
          } else {
            ring[slot] = [lineStart, contentEnd];
            ringCount += 1;
          }
        }
      }
      lineStart = nextLineStart;
      lineLen = 0;
      lastByte = -1;
      hasNonWs = false;
      hitCompaction = false;
      hitToolCall = false;
      hitSubagent = false;
      carryLen = 0;
    };

    while (true) {
      const n = fsImpl.readSync(fd, chunkBuf, 0, SESSION_DIGEST_CHUNK_SIZE, null);
      if (n <= 0) break;
      const view = chunkBuf.subarray(0, n);
      let cursor = 0;
      while (cursor < n) {
        const lfIdx = view.indexOf(0x0a, cursor);
        if (lfIdx !== -1) {
          feedSegment(view, cursor, lfIdx, true);
          finishLine(fileBytes + lfIdx + 1);
          cursor = lfIdx + 1;
        } else {
          feedSegment(view, cursor, n, false);
          cursor = n;
        }
      }
      fileBytes += n;
    }

    if (lineLen > 0) {
      finishLine(fileBytes);
    }

    const tailOffsets = [];
    if (ring && ringCount > 0) {
      for (let i = 0; i < ringCount; i++) {
        tailOffsets.push(ring[(ringHead + i) % tailLimit]);
      }
    }

    const elapsedUs = Math.max(0, Math.round(Number(process.hrtime.bigint() - t0) / 1000));
    return {
      ok: true,
      engine: 'js-fallback',
      cached: false,
      fileBytes,
      totalLines,
      nonEmptyLines,
      compactionCount,
      toolCallCount,
      subagentCount,
      tailOffsets,
      elapsedUs,
      mtimeMs: st.mtimeMs,
      size: st.size
    };
  } catch (err) {
    const code = err && err.code === 'ENOENT'
      ? 'file_not_found'
      : isPermissionError(err)
        ? 'permission_denied'
        : 'read_failed';
    return { ok: false, error: code, engine: 'js-fallback' };
  } finally {
    if (fd !== null) {
      try { fsImpl.closeSync(fd); } catch {}
    }
  }
}

function resolveDigestNativeBinary(options = {}) {
  if (options.forceJs === true || options.native === false || process.env.AG_METER_NATIVE === '0') {
    return null;
  }
  if (options.fs && options.fs !== fs) {
    return null;
  }
  if (typeof options.binPath === 'string' && options.binPath.trim()) {
    const binPath = path.resolve(options.binPath.trim());
    const probe = probeNativeBinary(binPath, options);
    if (probe.ok && nativeSupports(CAP_SESSION_DIGEST, probe.info)) {
      return binPath;
    }
    return null;
  }
  const inst = getInstalledNative(options);
  if (inst && inst.ok && inst.path && nativeSupports(CAP_SESSION_DIGEST, inst.info)) {
    return inst.path;
  }
  if (typeof options.sourceRoot === 'string' && options.sourceRoot.trim()) {
    const pkg = resolvePackagedNativeBinary(options.sourceRoot, options);
    if (pkg && pkg.path) {
      const probe = probeNativeBinary(pkg.path, options);
      if (probe.ok && nativeSupports(CAP_SESSION_DIGEST, probe.info)) {
        return pkg.path;
      }
    }
  }
  return null;
}

function parseRustSessionDigestOutput(stdout, st) {
  const firstLine = String(stdout || '').trim().split(/\r?\n/)[0] || '';
  if (!firstLine) return null;
  const parsed = JSON.parse(firstLine);
  if (
    !parsed ||
    typeof parsed !== 'object' ||
    parsed.ok !== true ||
    !Number.isSafeInteger(parsed.fileBytes) ||
    !Number.isSafeInteger(parsed.totalLines) ||
    !Number.isSafeInteger(parsed.nonEmptyLines) ||
    !Number.isSafeInteger(parsed.compactionCount) ||
    !Number.isSafeInteger(parsed.toolCallCount) ||
    !Number.isSafeInteger(parsed.subagentCount) ||
    !Array.isArray(parsed.tailOffsets)
  ) {
    return null;
  }
  const tailOffsets = [];
  for (const pair of parsed.tailOffsets) {
    if (
      !Array.isArray(pair) ||
      pair.length !== 2 ||
      !Number.isSafeInteger(pair[0]) ||
      !Number.isSafeInteger(pair[1]) ||
      pair[0] < 0 ||
      pair[1] < pair[0]
    ) {
      return null;
    }
    tailOffsets.push([pair[0], pair[1]]);
  }
  return {
    ok: true,
    engine: 'rust-native',
    cached: false,
    fileBytes: parsed.fileBytes,
    totalLines: parsed.totalLines,
    nonEmptyLines: parsed.nonEmptyLines,
    compactionCount: parsed.compactionCount,
    toolCallCount: parsed.toolCallCount,
    subagentCount: parsed.subagentCount,
    tailOffsets,
    elapsedUs: Number.isFinite(Number(parsed.elapsedUs)) ? Math.max(0, Math.round(Number(parsed.elapsedUs))) : 0,
    mtimeMs: st.mtimeMs,
    size: st.size
  };
}

function scanSessionTranscriptDigest(filePath, options = {}) {
  const fsImpl = options.fs || fs;
  const platform = options.platform || process.platform;
  const tailLines = normalizeSessionDigestTailLines(options.tailLines);

  if (!isSafeDigestFilePath(filePath, platform)) {
    return { ok: false, error: 'invalid_path', engine: 'js-fallback' };
  }

  const resolvedPath = path.resolve(filePath);
  const normKeyPath = platform === 'win32' ? resolvedPath.toLowerCase() : resolvedPath;

  let st;
  try {
    st = fsImpl.lstatSync(resolvedPath);
  } catch (err) {
    const code = err && err.code === 'ENOENT'
      ? 'file_not_found'
      : isPermissionError(err)
        ? 'permission_denied'
        : 'stat_failed';
    return { ok: false, error: code, engine: 'js-fallback' };
  }
  if (!st) {
    return { ok: false, error: 'file_not_found', engine: 'js-fallback' };
  }
  if (typeof st.isSymbolicLink === 'function' && st.isSymbolicLink()) {
    return { ok: false, error: 'symlink_not_allowed', engine: 'js-fallback' };
  }
  if (typeof st.isDirectory === 'function' && st.isDirectory()) {
    return { ok: false, error: 'is_directory', engine: 'js-fallback' };
  }
  if (typeof st.isFile === 'function' && !st.isFile()) {
    return { ok: false, error: 'not_regular_file', engine: 'js-fallback' };
  }

  const nativeBinPath = resolveDigestNativeBinary(options);
  const cacheMode = nativeBinPath ? `rust:${nativeBinPath}` : 'js';
  const cacheKey = `${normKeyPath}|tail=${tailLines}|mode=${cacheMode}`;
  const canUseCache = !options.noCache && fsImpl === fs;

  if (canUseCache) {
    const cached = sessionDigestCache.get(cacheKey);
    if (cached && cached.mtimeMs === st.mtimeMs && cached.size === st.size) {
      setBoundedMapEntry(sessionDigestCache, cacheKey, cached, MAX_SESSION_DIGEST_CACHE_ENTRIES);
      return cloneSessionDigestResult(cached.value, true);
    }
  }

  if (nativeBinPath) {
    const runExecSync = typeof options._execFileSync === 'function' ? options._execFileSync : execFileSync;
    const timeoutMs = Number(options.timeoutMs) > 0
      ? Number(options.timeoutMs)
      : DEFAULT_SESSION_DIGEST_TIMEOUT_MS;
    try {
      const stdout = runExecSync(
        nativeBinPath,
        ['session-digest', '--file', resolvedPath, '--tail-lines', String(tailLines)],
        {
          encoding: 'utf8',
          timeout: timeoutMs,
          maxBuffer: 2 * 1024 * 1024,
          windowsHide: true,
          stdio: ['ignore', 'pipe', 'pipe']
        }
      );
      const parsed = parseRustSessionDigestOutput(stdout, st);
      if (parsed) {
        if (canUseCache) {
          setBoundedMapEntry(sessionDigestCache, cacheKey, {
            mtimeMs: st.mtimeMs,
            size: st.size,
            value: parsed
          }, MAX_SESSION_DIGEST_CACHE_ENTRIES);
        }
        return cloneSessionDigestResult(parsed, false);
      }
    } catch (execErr) {
      if (isPermissionError(execErr)) {
        try {
          const binSt = lstatSafe(nativeBinPath);
          if (binSt && binSt.isFile() && !binSt.isSymbolicLink()) {
            setBoundedMapEntry(probeCache, path.resolve(nativeBinPath), {
              mtimeMs: binSt.mtimeMs,
              size: binSt.size,
              ts: Date.now(),
              customExec: typeof options._execFileSync === 'function' ? options._execFileSync : null,
              value: { ok: false, reason: execErr.code, info: null }
            });
          }
        } catch {}
      }
    }
  }

  const fallback = scanSessionTranscriptDigestJs(resolvedPath, { tailLines, fs: fsImpl, platform });
  if (fallback && fallback.ok && canUseCache) {
    setBoundedMapEntry(sessionDigestCache, cacheKey, {
      mtimeMs: st.mtimeMs,
      size: st.size,
      value: fallback
    }, MAX_SESSION_DIGEST_CACHE_ENTRIES);
    return cloneSessionDigestResult(fallback, false);
  }
  return fallback;
}

module.exports = {
  NATIVE_PROTOCOL,
  CAP_REHYDRATE,
  CAP_NUDGE,
  CAP_ATTACH,
  CAP_SESSION_DIGEST,
  clearNativeCaches,
  getNativeCacheStats,
  getNativePlatformKey,
  getNativeExeName,
  normalizedPySha256,
  resolvePackagedNativeBinary,
  installNativeBinary,
  getInstalledNative,
  probeNativeBinary,
  isNativeDisabled,
  getNativeDisabledReason,
  nativeSupports,
  runNativeAttachmentScan,
  scanSessionTranscriptDigestJs,
  scanSessionTranscriptDigest
};
