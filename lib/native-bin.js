'use strict';

/**
 * 原生辅助二进制 (acv-native) 管理模块.
 * 职责：平台键映射、包内二进制来源校验、stateDir 落盘与清单、版本探测、parity pin 守卫与附件扫描调用.
 * 所有运行时二进制均位于真实文件系统，不从 app.asar 内直接执行.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn, execFileSync } = require('child_process');
const { getStateDir } = require('./asar-engine');

const NATIVE_PROTOCOL = 1;
const CAP_REHYDRATE = 'hook.rehydrate.v1';
const CAP_NUDGE = 'hook.silent-nudge.v1';
const CAP_ATTACH = 'attachment-scan.v1';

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

function clearNativeCaches() {
  probeCache.clear();
  hashStatCache.clear();
  packagedBinaryCache.clear();
  installedNativeCache.clear();
}

function getNativeCacheStats() {
  return {
    probeEntries: probeCache.size,
    hashEntries: hashStatCache.size,
    packagedEntries: packagedBinaryCache.size,
    installedEntries: installedNativeCache.size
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

/**
 * 对 Python 源文本做 CRLF -> LF 归一化后计算 SHA-256，消除 Windows 与 Unix 换行差异
 */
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

/**
 * 在只读包目录或开发目录中定位对应平台的原生二进制，拒绝符号链接、.asar 内路径与清单哈希不符
 */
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

/**
 * 同步探测原生二进制的 version --json 输出（按 binaryPath + mtimeMs + size 缓存复用）
 */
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
  } catch {
    probeCache.delete(resolvedBinPath);
    return { ok: false, reason: 'stat_failed', info: null };
  }

  const now = Date.now();
  const hasCustomExec = typeof options._execFileSync === 'function';
  if (!options.noCache) {
    const cached = probeCache.get(resolvedBinPath);
    if (
      cached &&
      cached.mtimeMs === st.mtimeMs &&
      cached.size === st.size &&
      (!hasCustomExec || cached.customExec === options._execFileSync)
    ) {
      if (cached.value.ok || cached.value.reason === 'invalid_version_info' || (now - cached.ts < PROBE_CACHE_TTL_MS)) {
        return {
          ...cached.value,
          info: cached.value.info ? { ...cached.value.info } : null
        };
      }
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

/**
 * 将随包原生二进制以内容寻址文件名落盘至 <stateDir>/bin/，并原子写入 native-manifest.json.
 * 通过内存读写创建新文件以剥离 Windows Zone.Identifier 标记. 永不抛出异常.
 */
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

    // 尽力回收旧版副本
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

/**
 * 读取并校验已落盘的原生引擎；任何一步校验不通过即返回 ok:false 由调用方回退 Python
 */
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

/**
 * 校验协议版本、能力声明与对应 Python 源文件的 parity pin 是否一致
 */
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

/**
 * 通过原生二进制执行 attachment-scan --json-lines，与 runPythonScan 保持一致的超时与取消契约
 */
function runNativeAttachmentScan(items, options = {}) {
  const signal = options.signal || null;
  const timeoutMs = Number(options.timeoutMs) || 120_000;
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

    const child = spawn(binPath, ['attachment-scan', '--json-lines'], {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe']
    });
    let output = '';
    let errors = '';
    let timedOut = false;
    let aborted = false;
    const completed = [];

    const onAbort = () => {
      aborted = true;
      try { child.kill(); } catch {}
    };
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
    const timer = setTimeout(() => {
      timedOut = true;
      try { child.kill(); } catch {}
    }, timeoutMs);

    child.stdout.on('data', chunk => {
      output += chunk;
      let at;
      while ((at = output.indexOf('\n')) >= 0) {
        const line = output.slice(0, at).trim();
        output = output.slice(at + 1);
        if (line) {
          try { completed.push(JSON.parse(line)); } catch {}
        }
      }
    });
    child.stderr.on('data', chunk => {
      if (errors.length < 1000) errors += chunk;
    });
    child.on('error', err => {
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onAbort);
      reject(err);
    });
    child.on('close', code => {
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onAbort);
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

module.exports = {
  NATIVE_PROTOCOL,
  CAP_REHYDRATE,
  CAP_NUDGE,
  CAP_ATTACH,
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
  runNativeAttachmentScan
};
