'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const net = require('node:net');
const { randomBytes, timingSafeEqual } = require('node:crypto');
const { pipeline } = require('node:stream/promises');
const { fileURLToPath, pathToFileURL } = require('node:url');
const { parseLocalFileTarget, resolveLocalPathSafe, sameLocalPath, normalizeWinPathForCompare } = require('./meter-file-reveal');

const MIME = new Map(Object.entries({
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.gif': 'image/gif', '.svg': 'image/svg+xml', '.bmp': 'image/bmp', '.avif': 'image/avif',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.ogv': 'video/ogg', '.ogg': 'video/ogg'
}));
const METADATA = new Set([
  '.heic', '.heif', '.tif', '.tiff', '.psd', '.raw', '.dng', '.cr2', '.cr3', '.nef', '.arw',
  '.raf', '.orf', '.rw2', '.mkv', '.avi', '.mov', '.m4v', '.wmv', '.flv'
]);
const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
const mediaType = name => {
  const ext = path.extname(name).toLowerCase();
  return MIME.get(ext) || (METADATA.has(ext) ? 'metadata' : '');
};
const fail = reason => ({ ok: false, reason });

const LOOPBACK_MEDIA_ORIGIN_RE = /^https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::(\d{1,5}))?$/i;
const VSCODE_WEBVIEW_MEDIA_ORIGIN_RE = /^vscode-webview:\/\/[^/?#\s]+$/i;
const IPV6_LOOPBACK_MEDIA_ORIGIN_RE = /^https?:\/\/\[::1\](?::(\d{1,5}))?$/i;
const MEDIA_LSTAT_BATCH_SIZE = 32;

function toFsAccessPath(targetPath) {
  if (typeof targetPath !== 'string' || !targetPath) return targetPath;
  if (process.platform !== 'win32') return targetPath;
  if (/^\\\\\?\\/.test(targetPath)) return targetPath;
  const normalized = path.win32.normalize(targetPath);
  if (normalized.length >= 248 && /^[A-Za-z]:\\/.test(normalized)) {
    return '\\\\?\\' + normalized;
  }
  return targetPath;
}

function isLoopbackMediaOrigin(origin) {
  if (typeof origin !== 'string') return false;
  const trimmed = origin.trim();
  const match = LOOPBACK_MEDIA_ORIGIN_RE.exec(trimmed);
  if (!match) return false;
  if (match[1] !== undefined) {
    const portNum = Number(match[1]);
    if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) return false;
  }
  return true;
}

function isVscodeWebviewMediaOrigin(origin) {
  if (typeof origin !== 'string') return false;
  return VSCODE_WEBVIEW_MEDIA_ORIGIN_RE.test(origin.trim());
}

function isIpv6LoopbackOrigin(origin) {
  if (typeof origin !== 'string') return false;
  const trimmed = origin.trim();
  const match = IPV6_LOOPBACK_MEDIA_ORIGIN_RE.exec(trimmed);
  if (!match) return false;
  if (match[1] !== undefined) {
    const portNum = Number(match[1]);
    if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) return false;
  }
  return true;
}

function isTrustedMediaRequestOrigin(origin) {
  return isLoopbackMediaOrigin(origin) || isVscodeWebviewMediaOrigin(origin);
}

function resolveMediaTicketPolicy(rawOrigin, allowOriginless = false) {
  const trimmed = typeof rawOrigin === 'string' ? rawOrigin.trim() : '';
  if (trimmed) {
    if (isLoopbackMediaOrigin(trimmed)) {
      return {
        mode: 'loopback',
        boundOrigin: trimmed,
        preferIpv6: isIpv6LoopbackOrigin(trimmed),
        allowMissingOriginHeader: false
      };
    }
    if (isVscodeWebviewMediaOrigin(trimmed)) {
      return {
        mode: 'vscode-webview',
        boundOrigin: trimmed,
        preferIpv6: false,
        allowMissingOriginHeader: true
      };
    }
    return null;
  }
  if (allowOriginless === true) {
    return {
      mode: 'originless',
      boundOrigin: '',
      preferIpv6: false,
      allowMissingOriginHeader: true
    };
  }
  return null;
}

function isRequestOriginAllowedForTicket(reqOriginRaw, policy) {
  const reqOrigin = typeof reqOriginRaw === 'string' ? reqOriginRaw.trim() : '';
  if (!reqOrigin) {
    return policy.allowMissingOriginHeader === true;
  }
  if (policy.mode === 'loopback') {
    return reqOrigin === policy.boundOrigin;
  }
  if (policy.mode === 'vscode-webview') {
    return reqOrigin === policy.boundOrigin;
  }
  if (policy.mode === 'originless') {
    return isTrustedMediaRequestOrigin(reqOrigin);
  }
  return false;
}

function localPath(raw) {
  if (typeof raw !== 'string' || !raw || raw.length > 32768 || /[\x00-\x1f\x7f]/.test(raw)) return null;
  let file = raw;
  if (/^file:/i.test(raw)) {
    if (!/^file:\/\/\/[^/\\]/i.test(raw) || raw.includes('\\') || /%(?:5c|2f)/i.test(raw)) return null;
    try { file = fileURLToPath(raw); } catch { return null; }
  }
  if (!path.isAbsolute(file) || /^[\\/]{2}/.test(file) || /[\x00-\x1f\x7f]/.test(file)) return null;
  if (process.platform === 'win32') {
    if (!/^[a-z]:[\\/]/i.test(file) || /[:*?"<>|]/.test(file.slice(2))) return null;
    if (file.slice(3).split(/[\\/]/).some(p => /[. ]$/.test(p)
      || /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/i.test(p))) return null;
  }

  const parsed = parseLocalFileTarget(pathToFileURL(file).href);
  if (!parsed.ok || path.relative(file, parsed.localPath) !== '') return null;
  return parsed.localPath;
}

function visibleMedia(name) {
  return !/^(?:[.$]|~\$|desktop\.ini$|thumbs\.db$)/i.test(name) && !!mediaType(name);
}

function isSameOrAncestorLocalPath(ancestor, descendant) {
  const na = normalizeWinPathForCompare(ancestor);
  const nd = normalizeWinPathForCompare(descendant);
  if (!na || !nd) return false;
  if (na === nd) return true;
  const sep = process.platform === 'win32' ? '\\' : '/';
  const prefix = na.endsWith(sep) ? na : na + sep;
  return nd.startsWith(prefix);
}

function resolveRealPathNoThrow(targetPath) {
  if (typeof targetPath !== 'string' || !targetPath) return '';
  try {
    let out = typeof fs.realpathSync?.native === 'function'
      ? fs.realpathSync.native(targetPath)
      : fs.realpathSync(targetPath);
    if (process.platform === 'win32' && typeof out === 'string' && /^\\\\\?\\[A-Za-z]:[\\/]/.test(out)) {
      out = out.slice(4);
    }
    return out || '';
  } catch {
    return '';
  }
}

function collectTrustedAncestorRoots() {
  const home = typeof os.homedir === 'function' ? os.homedir() : (process.env.USERPROFILE || process.env.HOME || '');
  const stateAndProfileRoots = [
    process.env.AG_DIR,
    process.env.AG_METER_STATE_DIR,
    process.env.AG_CONTEXT_VIEWER_STATE_DIR,
    process.env.USERPROFILE,
    process.env.APPDATA,
    process.env.LOCALAPPDATA,
    home,
    home ? path.join(home, '.gemini') : '',
    home ? path.join(home, '.gemini', 'antigravity') : ''
  ].filter(Boolean);

  const strictScopedRoots = [
    process.env.AG_DIR,
    process.env.AG_METER_STATE_DIR,
    process.env.AG_CONTEXT_VIEWER_STATE_DIR,
    home ? path.join(home, '.gemini') : '',
    home ? path.join(home, '.gemini', 'antigravity') : ''
  ].filter(Boolean);

  try {
    const collector = require('./meter-collector');
    if (typeof collector?.discoverActiveWorkspaceRoots === 'function') {
      const homeNorm = normalizeWinPathForCompare(home);
      for (const wsRoot of collector.discoverActiveWorkspaceRoots() || []) {
        if (typeof wsRoot !== 'string' || !wsRoot.trim()) continue;
        const trimmed = wsRoot.trim();
        const normWs = normalizeWinPathForCompare(trimmed);
        const parsedRoot = normalizeWinPathForCompare(path.parse(trimmed).root);
        if (!normWs || normWs === parsedRoot || (homeNorm && normWs === homeNorm)) continue;
        stateAndProfileRoots.push(trimmed);
        strictScopedRoots.push(trimmed);
      }
    }
  } catch { }

  return { stateAndProfileRoots, strictScopedRoots };
}

const TRUSTED_BRAIN_MEDIA_SUBDIR_RE = /^brain[\\/](?:[^\\/]+[\\/])?(?:\.user_uploaded|tempmediaStorage)$/i;

function isTrustedAncestorJunction(junctionPath, filePath, resolvedFilePath = '') {
  if (process.platform === 'darwin' && (junctionPath === '/var' || junctionPath === '/tmp')) {
    return true;
  }
  const { stateAndProfileRoots, strictScopedRoots } = collectTrustedAncestorRoots();
  for (const root of stateAndProfileRoots) {
    if (sameLocalPath(junctionPath, root)) return true;
    if (isSameOrAncestorLocalPath(junctionPath, root) && isSameOrAncestorLocalPath(root, filePath)) {
      return true;
    }
  }
  const resolvedJunction = resolveRealPathNoThrow(junctionPath);
  const effectiveResolvedFile = resolvedFilePath || resolveRealPathNoThrow(filePath);
  if (resolvedJunction && effectiveResolvedFile) {
    for (const root of strictScopedRoots) {
      const resolvedRoot = resolveRealPathNoThrow(root) || root;
      if (isSameOrAncestorLocalPath(resolvedJunction, resolvedRoot) && isSameOrAncestorLocalPath(resolvedRoot, effectiveResolvedFile)) {
        return true;
      }
    }
    if (process.platform === 'win32') {
      const relSubdir = path.relative(junctionPath, path.dirname(filePath));
      if (relSubdir && !relSubdir.startsWith('..') && !path.isAbsolute(relSubdir) && TRUSTED_BRAIN_MEDIA_SUBDIR_RE.test(relSubdir)) {
        const junctionInsideTrusted = stateAndProfileRoots.some(root => isSameOrAncestorLocalPath(root, junctionPath));
        const targetInsideTrusted = stateAndProfileRoots.some(root => {
          const resolvedRoot = resolveRealPathNoThrow(root) || root;
          return isSameOrAncestorLocalPath(resolvedRoot, resolvedJunction);
        });
        if (junctionInsideTrusted && targetInsideTrusted) return true;
      }
    }
  }
  return false;
}

function classifyUncOrInvalid(raw) {
  if (typeof raw !== 'string' || !raw) return 'invalid_media';
  if (/^(?:\\\\|\/\/|file:\/\/(?!\/[^/\\])|file:\/\/\/(?:%5c|%2f){2})/i.test(raw.trim())) {
    return 'unc_blocked';
  }
  return 'invalid_media';
}

async function inspect(raw) {
  const file = localPath(raw);
  if (!file) return fail(classifyUncOrInvalid(raw));
  if (!visibleMedia(path.basename(file))) return fail('invalid_media');
  try {

    const verified = resolveLocalPathSafe(file, {
      mustExist: true,
      allowAncestorJunction: true,
      allowLeafSymlink: false,
      requireFile: false,
      literalPath: true
    });
    if (!verified.ok) {
      if (verified.errorCode === 'unc_blocked') return fail('unc_blocked');
      if (verified.errorCode === 'path_not_found') return fail('file_not_found');
      if (verified.errorCode === 'permission_denied') return fail('permission_denied');
      if (verified.errorCode === 'symlink_unsafe') return fail('symlink_unsafe');
      return fail('invalid_media');
    }
    if (verified.hasReparsePoint) {
      let parent = path.parse(file).root;
      for (const part of path.relative(parent, path.dirname(file)).split(path.sep).filter(Boolean)) {
        parent = path.join(parent, part);
        const st = await fs.promises.lstat(toFsAccessPath(parent));
        if (st.isSymbolicLink() && !isTrustedAncestorJunction(parent, file, verified.realPath)) {
          return fail('symlink_unsafe');
        }
      }
    }
    const stat = await fs.promises.lstat(toFsAccessPath(verified.realPath));
    if (!stat.isFile() || stat.isSymbolicLink()) return fail('not_a_file');
    let resolved = await fs.promises.realpath(toFsAccessPath(verified.realPath));
    if (process.platform === 'win32' && /^\\\\\?\\[A-Za-z]:[\\/]/.test(resolved)) {
      resolved = resolved.slice(4);
    }
    if (!localPath(resolved) || mediaType(resolved) !== mediaType(file)) return fail('symlink_unsafe');
    return {
      ok: true,
      file,
      realFile: resolved,
      viaJunction: Boolean(verified.hasReparsePoint && !sameLocalPath(file, resolved)),
      stat,
      mime: mediaType(file)
    };
  } catch (err) {
    if (err?.code === 'ENOENT' || err?.code === 'ENOTDIR') return fail('file_not_found');
    if (err?.code === 'EACCES' || err?.code === 'EPERM') return fail('permission_denied');
    return fail('unavailable');
  }
}

function compare(a, b) {
  return collator.compare(a, b) || (a < b ? -1 : a > b ? 1 : 0);
}

let windowsMediaAttributes;
function getWindowsMediaAttributes() {
  if (process.platform !== 'win32') return null;
  if (windowsMediaAttributes === undefined) {
    windowsMediaAttributes = null;
    if (process.arch === 'x64' || process.arch === 'arm64') {
      try {
        const ffi = process.getBuiltinModule?.('node:ffi');
        if (ffi && typeof ffi.dlopen === 'function') {
          const loaded = ffi.dlopen('kernel32.dll', {
            GetFileAttributesW: { arguments: ['buffer'], return: 'uint32' }
          });
          if (loaded && typeof loaded.functions?.GetFileAttributesW === 'function') {
            windowsMediaAttributes = loaded;
          }
        }
      } catch { }
    }
  }
  return windowsMediaAttributes;
}

function isVisibleWindowsSibling(file) {
  if (process.platform !== 'win32') return true;
  const attrs = getWindowsMediaAttributes();
  if (!attrs) return true;
  const flags = attrs.functions.GetFileAttributesW(Buffer.from(file + '\0', 'utf16le'));
  return flags !== 0xffffffff && (flags & (0x2 | 0x4 | 0x400)) === 0;
}

function canScanWindowsDirWithCmd(folder) {
  if (process.platform !== 'win32') return false;
  if (typeof folder !== 'string' || !folder || /^\\\\\?\\/.test(folder)) return false;
  const normalized = path.win32.normalize(folder);
  if (normalized.length >= 248 || !/^[A-Za-z]:\\/.test(normalized)) return false;
  return true;
}

function resolveWindowsCmdContext() {
  const systemRoot = process.env.SYSTEMROOT || process.env.SystemRoot || 'C:\\Windows';
  if (typeof systemRoot !== 'string' || !/^[a-z]:[\\/]/i.test(systemRoot)) return null;
  return {
    systemRoot,
    cmdExe: path.join(systemRoot, 'System32', 'cmd.exe')
  };
}

async function* windowsCmdFileNames(folder) {
  const folderAccess = toFsAccessPath(folder);
  const folderStat = await fs.promises.lstat(folderAccess);
  if (!folderStat || !folderStat.isDirectory() || folderStat.isSymbolicLink()) {
    throw new Error('directory_unavailable');
  }
  const cmdCtx = resolveWindowsCmdContext();
  if (!cmdCtx) {
    yield* opendirFileNames(folder);
    return;
  }
  const { spawn } = require('node:child_process');
  let child;
  try {
    child = spawn(
      cmdCtx.cmdExe,
      ['/d', '/u', '/c', 'dir', '/b', '/a:-d-h-s-l'],
      {
        cwd: folder,
        env: { SystemRoot: cmdCtx.systemRoot, SYSTEMROOT: cmdCtx.systemRoot },
        stdio: ['ignore', 'pipe', 'ignore'],
        windowsHide: true,
        timeout: 10000
      }
    );
  } catch {
    yield* opendirFileNames(folder);
    return;
  }
  let settled = false;
  let resolveDone;
  const done = new Promise((resolve) => {
    resolveDone = (status) => {
      if (settled) return;
      settled = true;
      resolve(status);
    };
  });
  child.once('error', () => resolveDone({ ok: false, code: -1, errored: true }));
  child.once('close', (code) => resolveDone({ ok: code === 0, code: code == null ? -1 : code, errored: false }));
  if (!child.stdout) {
    resolveDone({ ok: false, code: -1, errored: true });
  } else {
    child.stdout.on('error', () => resolveDone({ ok: false, code: -1, errored: true }));
    child.stdout.setEncoding('utf16le');
  }
  let partial = '';
  let sawOutput = false;
  let streamFailed = false;
  try {
    if (child.stdout) {
      try {
        for await (const chunk of child.stdout) {
          const lines = (partial + chunk).split('\n');
          partial = lines.pop();
          for (const rawLine of lines) {
            const name = rawLine.replace(/\r$/, '');
            if (!name) continue;
            sawOutput = true;
            if (name === '.' || name === '..' || /[\\/\x00-\x1f\x7f]/.test(name) || !visibleMedia(name)) continue;
            yield name;
          }
        }
      } catch {
        streamFailed = true;
      }
    }
    const status = await done;
    if (!status.ok || streamFailed) {
      if ((status.errored || streamFailed) && !sawOutput && !partial) {
        yield* opendirFileNames(folder);
        return;
      }
      if (!status.errored && !streamFailed && status.code === 1 && !sawOutput && !partial.trim()) {
        try {
          await fs.promises.access(folderAccess, fs.constants.R_OK);
          return;
        } catch { }
      }
      throw new Error('directory_unavailable');
    }
    const tail = partial.replace(/\r$/, '');
    if (tail && tail !== '.' && tail !== '..' && !/[\\/\x00-\x1f\x7f]/.test(tail) && visibleMedia(tail)) {
      yield tail;
    }
  } finally {
    if (child && child.exitCode === null && !child.killed) {
      try { child.kill(); } catch { }
    }
  }
}

async function verifyBatchRegularMediaFiles(folder, names) {
  const verified = [];
  const checks = await Promise.all(names.map(async (name) => {
    const candidate = path.join(folder, name);
    if (path.dirname(candidate) !== folder) return '';
    try {
      const accessPath = toFsAccessPath(candidate);
      const st = await fs.promises.lstat(accessPath);
      if (st && st.isFile() && !st.isSymbolicLink() && isVisibleWindowsSibling(accessPath)) return name;
    } catch { }
    return '';
  }));
  for (const name of checks) {
    if (name) verified.push(name);
  }
  return verified;
}

async function* opendirFileNames(folder) {
  const folderAccess = toFsAccessPath(folder);
  const folderStat = await fs.promises.lstat(folderAccess);
  if (!folderStat || !folderStat.isDirectory() || folderStat.isSymbolicLink()) {
    throw new Error('directory_unavailable');
  }
  const dir = await fs.promises.opendir(folderAccess, { bufferSize: 128 });
  const pendingNames = [];
  let closed = false;
  try {
    for await (const entry of dir) {
      const name = entry?.name;
      if (typeof name !== 'string' || !name || name === '.' || name === '..') continue;
      if (/[\\/\x00-\x1f\x7f]/.test(name) || !visibleMedia(name)) continue;
      if (
        entry.isSymbolicLink()
        || entry.isDirectory()
        || entry.isFIFO()
        || entry.isSocket()
        || entry.isBlockDevice()
        || entry.isCharacterDevice()
      ) {
        continue;
      }
      pendingNames.push(name);
      if (pendingNames.length >= MEDIA_LSTAT_BATCH_SIZE) {
        const batch = pendingNames.splice(0, pendingNames.length);
        const validNames = await verifyBatchRegularMediaFiles(folder, batch);
        for (const validName of validNames) yield validName;
      }
    }
    closed = true;
    if (pendingNames.length > 0) {
      const validNames = await verifyBatchRegularMediaFiles(folder, pendingNames);
      for (const validName of validNames) yield validName;
    }
  } finally {
    if (!closed) {
      try { await dir.close(); } catch { }
    }
  }
}

async function* mediaFileNames(folder) {
  if (process.platform === 'win32' && !getWindowsMediaAttributes() && canScanWindowsDirWithCmd(folder)) {
    yield* windowsCmdFileNames(folder);
    return;
  }
  yield* opendirFileNames(folder);
}

const SIBLING_DIR_CACHE_MAX = 16;
const SIBLING_DIR_CACHE_TTL_MS = 1500;
const SIBLING_DIR_CACHE_MAX_ENTRIES = 4000;
const siblingDirCache = new Map();
const siblingDirInFlight = new Map();

function sameMediaFileName(a, b) {
  return a === b || (process.platform === 'win32' && a.toLowerCase() === b.toLowerCase());
}

function findSortedInsertIndex(sortedNames, name) {
  let lo = 0;
  let hi = sortedNames.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (compare(sortedNames[mid], name) < 0) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function sliceCenteredWindow(sortedNames, matchedIdx, limit) {
  const total = sortedNames.length;
  const truncated = total > limit;
  let start = 0;
  let end = total;
  if (truncated) {
    const halfBefore = Math.floor((limit - 1) / 2);
    start = matchedIdx - halfBefore;
    end = start + limit;
    if (start < 0) {
      start = 0;
      end = limit;
    } else if (end > total) {
      end = total;
      start = total - limit;
    }
  }
  return {
    names: sortedNames.slice(start, end),
    index: matchedIdx - start,
    truncated
  };
}

function buildSiblingSliceFromSorted(allSortedNames, current, limit, displayFolder, canonicalFallbackName = '') {
  let workingNames = allSortedNames;
  let matchedIdx = allSortedNames.findIndex(n => sameMediaFileName(n, current));
  if (matchedIdx < 0) {
    const fallbackName = canonicalFallbackName || current;
    workingNames = allSortedNames.slice();
    const insertIdx = findSortedInsertIndex(workingNames, fallbackName);
    workingNames.splice(insertIdx, 0, fallbackName);
    matchedIdx = insertIdx;
  }
  const { names, index, truncated } = sliceCenteredWindow(workingNames, matchedIdx, limit);
  return {
    ok: true,
    truncated,
    index,
    items: names.map(name => ({ name, path: path.join(displayFolder, name), mime: mediaType(name) }))
  };
}

function insertBoundedBefore(names, name, maxCount) {
  if (maxCount <= 0) return true;
  if (names.length >= maxCount && compare(name, names[0]) <= 0) return true;
  const lo = findSortedInsertIndex(names, name);
  names.splice(lo, 0, name);
  if (names.length > maxCount) {
    names.shift();
    return true;
  }
  return false;
}

function insertBoundedAfter(names, name, maxCount) {
  if (maxCount <= 0) return true;
  if (names.length >= maxCount && compare(name, names[names.length - 1]) >= 0) return true;
  const lo = findSortedInsertIndex(names, name);
  names.splice(lo, 0, name);
  if (names.length > maxCount) {
    names.pop();
    return true;
  }
  return false;
}

async function listSiblingMedia(rawPath, { maxItems = 500 } = {}) {
  const target = await inspect(rawPath);
  if (!target.ok) return target;
  const limit = Number.isInteger(maxItems) ? Math.min(500, Math.max(1, maxItems)) : 500;
  const displayFolder = path.dirname(target.file);
  const scanFolder = path.dirname(target.realFile || target.file);
  const current = path.basename(target.file);
  const realBase = target.realFile ? path.basename(target.realFile) : '';
  const canonicalCurrent = (realBase && sameMediaFileName(realBase, current)) ? realBase : current;
  const dirKey = normalizeWinPathForCompare(scanFolder);
  let dirSig = '';
  const nowMs = Date.now();
  try {
    const dirStat = await fs.promises.stat(toFsAccessPath(scanFolder));
    dirSig = `${dirStat.mtimeMs}:${dirStat.ctimeMs}:${dirStat.ino}:${dirStat.dev}`;
  } catch (err) {
    if (err?.code === 'EACCES' || err?.code === 'EPERM') return fail('permission_denied');
    return fail('directory_unavailable');
  }
  const cached = dirKey ? siblingDirCache.get(dirKey) : null;
  if (cached && (nowMs - cached.atMs) < SIBLING_DIR_CACHE_TTL_MS && cached.dirSig === dirSig) {
    const cachedRes = buildSiblingSliceFromSorted(cached.sortedNames, current, limit, displayFolder, canonicalCurrent);
    siblingDirCache.delete(dirKey);
    siblingDirCache.set(dirKey, cached);
    return cachedRes;
  }
  const flightKey = dirKey ? `${dirKey}|${dirSig}` : '';
  const existingFlight = flightKey ? siblingDirInFlight.get(flightKey) : null;
  if (existingFlight) {
    try {
      const scanRes = await existingFlight;
      if (scanRes?.complete && Array.isArray(scanRes.sortedNames)) {
        return buildSiblingSliceFromSorted(scanRes.sortedNames, current, limit, displayFolder, canonicalCurrent);
      }
    } catch (err) {
      if (err?.code === 'EACCES' || err?.code === 'EPERM') return fail('permission_denied');
      return fail('directory_unavailable');
    }
  }

  let resolveFlight = null;
  let rejectFlight = null;
  let flightSettled = false;
  const settleFlightResolve = (val) => {
    if (flightSettled) return;
    flightSettled = true;
    if (flightKey && siblingDirInFlight.get(flightKey) === flightPromise) {
      siblingDirInFlight.delete(flightKey);
    }
    if (resolveFlight) resolveFlight(val);
  };
  const settleFlightReject = (err) => {
    if (flightSettled) return;
    flightSettled = true;
    if (flightKey && siblingDirInFlight.get(flightKey) === flightPromise) {
      siblingDirInFlight.delete(flightKey);
    }
    if (rejectFlight) rejectFlight(err);
  };
  let flightPromise = null;
  if (flightKey && !siblingDirInFlight.has(flightKey)) {
    flightPromise = new Promise((resolve, reject) => {
      resolveFlight = resolve;
      rejectFlight = reject;
    });
    flightPromise.catch(() => {});
    siblingDirInFlight.set(flightKey, flightPromise);
  }

  let collected = [];
  let overflowed = false;
  let beforeNames = null;
  let afterNames = null;
  let matchedRealName = '';
  let truncated = false;
  const maxSideCount = Math.max(0, limit - 1);
  const acceptOverflowName = (name) => {
    if (sameMediaFileName(name, current)) {
      matchedRealName = name;
      return;
    }
    if (compare(name, canonicalCurrent) < 0) {
      if (insertBoundedBefore(beforeNames, name, maxSideCount)) truncated = true;
    } else if (insertBoundedAfter(afterNames, name, maxSideCount)) {
      truncated = true;
    }
  };
  try {
    for await (const name of mediaFileNames(scanFolder)) {
      if (!visibleMedia(name) || /[\\/\x00-\x1f\x7f]/.test(name)) continue;
      if (!overflowed) {
        if (collected.length < SIBLING_DIR_CACHE_MAX_ENTRIES) {
          collected.push(name);
          continue;
        }
        overflowed = true;
        settleFlightResolve({ complete: false, sortedNames: null });
        beforeNames = [];
        afterNames = [];
        for (const prevName of collected) {
          acceptOverflowName(prevName);
        }
        collected = null;
      }
      acceptOverflowName(name);
    }
  } catch (err) {
    settleFlightReject(err);
    if (err?.code === 'EACCES' || err?.code === 'EPERM') return fail('permission_denied');
    return fail('directory_unavailable');
  }

  if (!overflowed) {
    collected.sort(compare);
    if (dirKey) {
      siblingDirCache.delete(dirKey);
      while (siblingDirCache.size >= SIBLING_DIR_CACHE_MAX) {
        siblingDirCache.delete(siblingDirCache.keys().next().value);
      }
      siblingDirCache.set(dirKey, { atMs: Date.now(), dirSig, sortedNames: collected });
    }
    settleFlightResolve({ complete: true, sortedNames: collected });
    return buildSiblingSliceFromSorted(collected, current, limit, displayFolder, canonicalCurrent);
  }

  const selfName = matchedRealName || canonicalCurrent;
  const combined = [...beforeNames, selfName, ...afterNames];
  const windowSlice = sliceCenteredWindow(combined, beforeNames.length, limit);
  return {
    ok: true,
    truncated: truncated || windowSlice.truncated,
    index: windowSlice.index,
    items: windowSlice.names.map(name => ({ name, path: path.join(displayFolder, name), mime: mediaType(name) }))
  };
}

const IMAGE_LIMIT = 20 * 1024 * 1024;

function findDoctypeEnd(rest) {
  let bracketDepth = 0;
  let quote = '';
  for (let i = 0; i < rest.length; i += 1) {
    const ch = rest[i];
    if (quote) {
      if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (bracketDepth > 0 && ch === '<') {
      if (rest.startsWith('<!--', i)) {
        const commentEnd = rest.indexOf('-->', i + 4);
        if (commentEnd < 0) return -1;
        i = commentEnd + 2;
        continue;
      }
      if (rest.startsWith('<?', i)) {
        const piEnd = rest.indexOf('?>', i + 2);
        if (piEnd < 0) return -1;
        i = piEnd + 1;
        continue;
      }
    }
    if (ch === '[') {
      bracketDepth += 1;
      continue;
    }
    if (ch === ']') {
      if (bracketDepth === 0) return -1;
      bracketDepth -= 1;
      continue;
    }
    if (ch === '>' && bracketDepth === 0) {
      return i;
    }
  }
  return -1;
}

function hasSvgRoot(text) {
  let rest = String(text || '').trimStart();
  while (rest) {
    if (rest.startsWith('<!--')) {
      const end = rest.indexOf('-->', 4);
      if (end < 0) return false;
      rest = rest.slice(end + 3).trimStart();
      continue;
    }
    if (/^<\?[A-Za-z_][\w.:-]*(?=[\s?])/.test(rest)) {
      const end = rest.indexOf('?>', 2);
      if (end < 0) return false;
      rest = rest.slice(end + 2).trimStart();
      continue;
    }
    if (/^<!doctype\s+svg(?=[\s>\[])/i.test(rest)) {
      const end = findDoctypeEnd(rest);
      if (end < 0) return false;
      rest = rest.slice(end + 1).trimStart();
      continue;
    }
    break;
  }
  return /^<svg(?:\s|\/?>)/i.test(rest);
}

function matchesImage(mime, data) {
  const tag = (start, end) => data.toString('latin1', start, end);
  switch (mime) {
    case 'image/png': return tag(0, 8) === '\x89PNG\r\n\x1a\n';
    case 'image/jpeg': return tag(0, 3) === '\xff\xd8\xff';
    case 'image/webp': return tag(0, 4) === 'RIFF' && tag(8, 12) === 'WEBP';
    case 'image/gif': return /^GIF8[79]a$/.test(tag(0, 6));
    case 'image/bmp': return tag(0, 2) === 'BM';
    case 'image/avif': return tag(4, 8) === 'ftyp' && /avif|avis/.test(tag(8, 80));
    case 'image/svg+xml':
      return hasSvgRoot(data.toString('utf8', 0, Math.min(data.length, 32768)));
    default: return false;
  }
}

const MAX_VIDEO_TICKETS = 8;
const VIDEO_TICKET_TTL_MS = 15 * 60 * 1000;
const tickets = new Map();
const ticketsByFileKey = new Map();
const pendingVideoTickets = new Map();

function buildVideoFileKey(target, origin) {
  const normReal = normalizeWinPathForCompare(target.realFile || target.file);
  return `${origin}|${normReal}`;
}

function buildVideoFingerprint(target) {
  const st = target.stat;
  return `${st.size}:${st.mtimeMs}:${st.ctimeMs}:${st.ino}:${st.dev}:${target.mime}`;
}

function releaseMediaTicket(ticket) {
  const entry = tickets.get(ticket);
  if (typeof entry === 'function') entry();
  else entry?.release?.();
  return { ok: true };
}

function evictOneVideoTicketIfFull() {
  if (tickets.size < MAX_VIDEO_TICKETS) return;
  let candidate = null;
  for (const [tok, entry] of tickets.entries()) {
    if (!candidate) candidate = tok;
    if (!entry.isActive()) {
      candidate = tok;
      break;
    }
  }
  if (candidate) releaseMediaTicket(candidate);
}

function byteRange(header, size) {
  if (!Number.isSafeInteger(size) || size <= 0) return null;
  if (header === undefined) return { start: 0, end: size - 1 };
  const match = /^bytes=(\d{0,16})-(\d{0,16})$/.exec(header);
  if (!match) return null;
  let start = Number(match[1]);
  let end = match[2] ? Number(match[2]) : size - 1;
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end)) return null;
  if (!match[1]) {
    if (!match[2] || !end) return null;
    start = Math.max(0, size - end);
    end = size - 1;
  }
  if (start >= size || end < start) return null;
  return { start, end: Math.min(end, size - 1) };
}

function sameFile(current, stat) {
  return current.isFile() && current.size === stat.size && current.mtimeMs === stat.mtimeMs
    && current.ctimeMs === stat.ctimeMs && current.ino === stat.ino && current.dev === stat.dev;
}

async function openUnchanged({ file, realFile, stat }) {
  const flags = fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0) | (fs.constants.O_NONBLOCK || 0);
  const handle = await fs.promises.open(toFsAccessPath(realFile || file), flags);
  try {
    if (sameFile(await handle.stat(), stat)) return handle;
  } catch {  }
  await handle.close();
  return null;
}

function isLoopbackRemoteAddress(remote) {
  return remote === '127.0.0.1' || remote === '::ffff:127.0.0.1' || remote === '::1' || remote === '[::1]';
}

const IPV6_PROBE_CACHE_TTL_MS = 30 * 1000;
let ipv6LoopbackProbeCache = { checkedAt: 0, reachable: null };

function resetIpv6LoopbackProbeCacheForTest() {
  ipv6LoopbackProbeCache = { checkedAt: 0, reachable: null };
}

function probeLoopbackConnectable(host, port, timeoutMs = 300) {
  return new Promise((resolve) => {
    let settled = false;
    const done = (ok) => {
      if (settled) return;
      settled = true;
      try { socket.destroy(); } catch { }
      resolve(ok);
    };
    const socket = net.connect({ host, port });
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => done(true));
    socket.once('timeout', () => done(false));
    socket.once('error', () => done(false));
  });
}

function closeServerQuietly(server) {
  return new Promise((resolve) => {
    try {
      if (!server.listening) {
        resolve();
        return;
      }
      server.close(() => resolve());
      if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
    } catch {
      resolve();
    }
  });
}

async function listenLoopbackServer(server, preferIpv6 = false, options = {}) {
  const bindOnce = (bindHost) => new Promise((resolve, reject) => {
    const onErr = (err) => {
      server.removeListener('listening', onListen);
      reject(err);
    };
    const onListen = () => {
      server.removeListener('error', onErr);
      resolve();
    };
    server.once('error', onErr);
    server.once('listening', onListen);
    server.listen(0, bindHost);
  });
  if (!preferIpv6) {
    await bindOnce('127.0.0.1');
    return;
  }
  const hasCustomProbe = typeof options?.probeConnect === 'function';
  const now = Date.now();
  if (!hasCustomProbe && ipv6LoopbackProbeCache.reachable === false
    && (now - ipv6LoopbackProbeCache.checkedAt) < IPV6_PROBE_CACHE_TTL_MS) {
    await bindOnce('127.0.0.1');
    return;
  }
  try {
    await bindOnce('::1');
  } catch {
    if (!hasCustomProbe) ipv6LoopbackProbeCache = { checkedAt: Date.now(), reachable: false };
    await bindOnce('127.0.0.1');
    return;
  }
  if (options?.skipIpv6Probe === true) {
    return;
  }
  const addr = server.address();
  const probeFn = hasCustomProbe ? options.probeConnect : probeLoopbackConnectable;
  const reachable = Boolean(addr && addr.port && await probeFn('::1', addr.port));
  if (!hasCustomProbe) {
    ipv6LoopbackProbeCache = { checkedAt: Date.now(), reachable };
  }
  if (reachable) return;
  await closeServerQuietly(server);
  await bindOnce('127.0.0.1');
}

async function createVideoTicket(target, origin, ticketOptions = {}) {
  const policy = resolveMediaTicketPolicy(origin, ticketOptions?.allowOriginless === true);
  if (!policy) return null;
  const preferIpv6 = policy.preferIpv6 || ticketOptions?.preferIpv6 === true;
  const scopeKey = `${policy.mode}:${policy.boundOrigin}:${preferIpv6 ? 'v6' : 'v4'}`;
  const fileKey = buildVideoFileKey(target, scopeKey);
  const fingerprint = buildVideoFingerprint(target);
  const existingToken = ticketsByFileKey.get(fileKey);
  if (existingToken) {
    const existing = tickets.get(existingToken);
    if (existing && existing.fingerprint === fingerprint && existing.isAlive()) {
      existing.touch();
      tickets.delete(existingToken);
      tickets.set(existingToken, existing);
      return { ticket: existing.ticket, url: existing.url };
    }
    releaseMediaTicket(existingToken);
  }

  const inflightKey = `${fileKey}|${fingerprint}`;
  const inflight = pendingVideoTickets.get(inflightKey);
  if (inflight) return inflight;

  const createPromise = (async () => {
    const ticket = randomBytes(32).toString('hex');
    const route = '/media/' + ticket;
    const routeBuf = Buffer.from(route, 'utf8');
    const size = target.stat.size;
    let host;
    let expiry;
    let active = 0;
    const server = http.createServer(async (req, res) => {
      const stop = code => res.writeHead(code).end();
      const remote = req.socket.remoteAddress;
      const isLoopback = isLoopbackRemoteAddress(remote);
      const reqUrlBuf = typeof req.url === 'string' ? Buffer.from(req.url, 'utf8') : null;
      const routeMatch = Boolean(reqUrlBuf && reqUrlBuf.length === routeBuf.length && timingSafeEqual(reqUrlBuf, routeBuf));
      const reqHost = typeof req.headers.host === 'string' ? req.headers.host.trim().toLowerCase() : '';
      const reqOrigin = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
      const originAllowed = isRequestOriginAllowedForTicket(reqOrigin, policy);
      if (!tickets.has(ticket) || !isLoopback || !host
        || reqHost !== host.toLowerCase() || !originAllowed || !routeMatch) return stop(403);
      if (req.method !== 'GET' && req.method !== 'HEAD') return stop(405);

      if (reqOrigin) {
        res.setHeader('Access-Control-Allow-Origin', reqOrigin);
        res.setHeader('Vary', 'Origin');
      }
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Security-Policy', "default-src 'none'");
      const range = byteRange(req.headers.range, size);
      if (!range) {
        res.setHeader('Content-Range', 'bytes */' + size);
        return stop(416);
      }
      active++;
      let handle;
      try {
        const current = await inspect(target.file);
        if (current.ok && sameLocalPath(current.realFile, target.realFile)) {
          handle = await openUnchanged(target);
        }
        if (!handle || !tickets.has(ticket)) return stop(410);
        const { start, end } = range;
        if (req.headers.range) res.setHeader('Content-Range', 'bytes ' + start + '-' + end + '/' + size);
        res.setHeader('Content-Length', end - start + 1);
        res.setHeader('Content-Type', target.mime);
        res.writeHead(req.headers.range ? 206 : 200);
        if (req.method === 'HEAD') return res.end();
        const stream = handle.createReadStream({ start, end });
        handle = null;
        await pipeline(stream, res);
      } catch {
        if (!res.headersSent) stop(410);
        else res.destroy();
      } finally {
        active--;
        if (tickets.has(ticket)) expiry.refresh();
        if (handle) await handle.close().catch(() => {});
      }
    });
    server.maxConnections = 8;
    server.setTimeout(2 * 60 * 1000);
    const release = () => {
      tickets.delete(ticket);
      if (ticketsByFileKey.get(fileKey) === ticket) ticketsByFileKey.delete(fileKey);
      clearTimeout(expiry);
      server.close();
      server.closeAllConnections();
    };
    const customBind = typeof ticketOptions?.listenServer === 'function'
      ? ticketOptions.listenServer
      : (srv, useV6) => listenLoopbackServer(srv, useV6, ticketOptions);
    await customBind(server, preferIpv6);
    server.unref();
    server.on('error', release);
    const addr = server.address();
    const boundIpv6 = Boolean(addr && (addr.family === 'IPv6' || String(addr.address || '').includes(':')));
    host = (boundIpv6 ? '[::1]:' : '127.0.0.1:') + addr.port;
    const url = 'http://' + host + route;
    expiry = setTimeout(() => active ? expiry.refresh() : release(), VIDEO_TICKET_TTL_MS).unref();
    const previousToken = ticketsByFileKey.get(fileKey);
    if (previousToken && previousToken !== ticket) {
      releaseMediaTicket(previousToken);
    }
    evictOneVideoTicketIfFull();
    tickets.set(ticket, {
      ticket,
      url,
      fileKey,
      fingerprint,
      release,
      touch: () => expiry.refresh(),
      isActive: () => active > 0,
      isAlive: () => server.listening
    });
    ticketsByFileKey.set(fileKey, ticket);
    return { ticket, url };
  })();

  pendingVideoTickets.set(inflightKey, createPromise);
  try {
    return await createPromise;
  } finally {
    if (pendingVideoTickets.get(inflightKey) === createPromise) {
      pendingVideoTickets.delete(inflightKey);
    }
  }
}

function matchesVideo(mime, data) {
  return (mime === 'video/mp4' && data.toString('latin1', 4, 8) === 'ftyp')
    || (mime === 'video/webm' && data.toString('hex', 0, 4) === '1a45dfa3')
    || (mime === 'video/ogg' && data.toString('latin1', 0, 4) === 'OggS');
}

async function readLocalMediaSlice(rawPath, { maxBytes = IMAGE_LIMIT, origin, allowOriginless = false, preferIpv6 = false, ticketOptions = null } = {}) {
  const target = await inspect(rawPath);
  if (!target.ok) return target;
  const { file, stat, mime } = target;
  const bytes = stat.size;

  const meta = { ok: true, kind: 'metadata', name: path.basename(file), uri: pathToFileURL(file).href, bytes, mime };
  if (mime === 'metadata') return meta;
  const limit = Number.isSafeInteger(maxBytes) ? Math.max(1, Math.min(IMAGE_LIMIT, maxBytes)) : IMAGE_LIMIT;
  if (mime.startsWith('image/') && bytes > limit) {
    return { ...meta, ...fail('image_too_large') };
  }
  if (!bytes) return meta;
  let handle;
  try {
    handle = await openUnchanged(target);
    if (!handle) return fail('media_changed');
    if (mime.startsWith('video/')) {
      const header = Buffer.alloc(12);
      await handle.read(header, 0, header.length, 0);
      if (!matchesVideo(mime, header)) return { ...meta, reason: 'corrupt_or_mismatch' };
      const extraTicketOpts = ticketOptions && typeof ticketOptions === 'object' ? ticketOptions : {};
      const stream = await createVideoTicket(target, origin, { ...extraTicketOpts, allowOriginless, preferIpv6 });
      return stream ? { ...meta, kind: 'video', ...stream } : meta;
    }

    const data = Buffer.allocUnsafe(bytes);
    let offset = 0;
    while (offset < bytes) {
      const { bytesRead } = await handle.read(data, offset, bytes - offset, offset);
      if (!bytesRead) return fail('media_changed');
      offset += bytesRead;
    }
    if (!sameFile(await handle.stat(), stat)) return fail('media_changed');
    if (!matchesImage(mime, data)) return { ...meta, reason: 'corrupt_or_mismatch' };
    return { ...meta, kind: 'image', base64: data.toString('base64') };
  } catch (err) {
    if (err?.code === 'ENOENT' || err?.code === 'ENOTDIR') return fail('file_not_found');
    if (err?.code === 'EACCES' || err?.code === 'EPERM') return fail('permission_denied');
    return fail('unavailable');
  }
  finally { if (handle) await handle.close().catch(() => {}); }
}

function handleMediaRequest(route, payload, origin, options = {}) {
  const file = typeof payload === 'string' ? payload : payload?.path || payload?.uri;
  if (route === '/list-sibling-media') return listSiblingMedia(file);
  if (route !== '/read-local-media') return fail('invalid_route');
  if (typeof payload?.release === 'string') return releaseMediaTicket(payload.release);
  return readLocalMediaSlice(file, {
    origin,
    allowOriginless: options?.allowOriginless === true,
    preferIpv6: options?.preferIpv6 === true
  });
}

module.exports = {
  listSiblingMedia,
  readLocalMediaSlice,
  releaseMediaTicket,
  handleMediaRequest,
  hasSvgRoot,
  buildSiblingSliceFromSorted,
  isLoopbackRemoteAddress,
  isLoopbackMediaOrigin,
  isVscodeWebviewMediaOrigin,
  isIpv6LoopbackOrigin,
  resolveMediaTicketPolicy,
  resetIpv6LoopbackProbeCacheForTest
};
