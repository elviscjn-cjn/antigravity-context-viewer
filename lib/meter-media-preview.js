'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { randomBytes, timingSafeEqual } = require('node:crypto');
const { pipeline } = require('node:stream/promises');
const { fileURLToPath, pathToFileURL } = require('node:url');
const _fileRevealMod = require('./meter-file-reveal');

const _fallbackPathHelpers = (() => {
  const CONTROL_CHARS_RE = /[\x00-\x1f\x7f]/;
  const BIDI_CONTROL_RE = /[\u202a-\u202e\u2066-\u2069]/;
  const ENCODED_CONTROL_RE = /%(?:0[0-9a-fA-F]|1[0-9a-fA-F]|7[fF])/;
  const FORBIDDEN_PROTOCOL_RE = /^(?:https?|javascript|vbscript|data|mailto|tel|cmd|powershell|shell|search-ms|mhtml|blob|ftp|sftp|smb|file-exec|ms-[a-z0-9+.-]+):/i;
  const ANY_SCHEME_RE = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;
  const WIN_DRIVE_RE = /^[A-Za-z]:[\\/]/;
  const WIN_DRIVE_ROOT_RE = /^[A-Za-z]:\\$/;
  const FILE_URI_PREFIX_RE = /^file:\/\//i;
  const FILE_URI_AUTHORITY_RE = /^file:\/\/([^/?#]*)/i;
  const PERCENT_ENCODED_RE = /%[0-9a-fA-F]{2}/;
  const LINE_COL_SUFFIX_RE = /^([A-Za-z]:)?(.*)$/;
  const TRAILING_LINE_COL_RE = /:\d+(?::\d+)?(?:-\d+(?::\d+)?)?$/;
  const LEADING_SLASH_WIN_DRIVE_RE = /^\/[A-Za-z]:[\\/]/;
  const UNC_OR_DEVICE_RE = /^(?:\\\\|\/\/|\/+\\|\\+\/)/;
  const WIN_UNSAFE_CHARS_RE = /[\x00-\x1f\x7f"<>|*?]/;
  const POSIX_UNSAFE_CHARS_RE = /[\x00-\x1f\x7f"]/;
  
  function hasUnsafeControlOrBidi(str) {
    return CONTROL_CHARS_RE.test(str) || BIDI_CONTROL_RE.test(str);
  }
  
  
  function isUncPath(rawInput) {
    if (typeof rawInput !== 'string') return false;
    const s = rawInput.trim();
    if (!s) return false;
    if (/^\\\\/.test(s) || /^\/\//.test(s) || /^[\\/]\\/.test(s) || /^\\\//.test(s)) return true;
    if (/^[\\/]{2,}[?.][\\/]/.test(s)) return true;
    if (/^file:\\\\/i.test(s)) return true;
    if (/^file:\/\//i.test(s)) {
      if (/^file:\/\/(?!\/|localhost(?:\/|$))[^/]+/i.test(s)) return true;
      if (/^file:\/\/\/\/+/i.test(s)) return true;
      const stripped = s.replace(/^file:\/\/(?:localhost)?/i, '');
      let decoded = stripped;
      try { decoded = decodeURIComponent(stripped); } catch { }
      if (/^\/?(?:\\\\|\/\/|\\\/|\/\\)/.test(decoded)) return true;
      if (/^\/?[\\/]{2,}[?.][\\/]/.test(decoded)) return true;
      return false;
    }
    if (/%[0-9a-fA-F]{2}/.test(s)) {
      try {
        const dec = decodeURIComponent(s);
        if (dec !== s && (/^\\\\/.test(dec) || /^\/\//.test(dec) || /^[\\/]\\/.test(dec) || /^\\\//.test(dec))) {
          return true;
        }
      } catch { }
    }
    return false;
  }
  
  function normalizeLocalLinkTarget(linkTarget, platform) {
    const raw = String(linkTarget || '').trim();
    if (!raw) return '';
    if (platform === 'win32' && /^\\\\\?\\[A-Za-z]:[\\/]/.test(raw)) {
      return raw.slice(4);
    }
    return raw;
  }
  
  function localPathFailure(err) {
    if (err?.code === 'ENOENT' || err?.code === 'ENOTDIR') return 'path_not_found';
    if (err?.code === 'EACCES' || err?.code === 'EPERM') return 'permission_denied';
    return 'path_verification_failed';
  }
  

  function checkLocalPathChain(localPath, fsImpl = fs, platform = process.platform) {
    if (typeof localPath !== 'string' || !localPath) return 'invalid_input';
    const pathMod = platform === 'win32' || /^[A-Za-z]:[\\/]/.test(localPath) ? path.win32 : path.posix;
    if (!pathMod.isAbsolute(localPath)) return 'not_absolute_path';
    let currentPath = localPath;
    const visited = new Set();
    for (let hop = 0; hop <= 16; hop++) {
      if (isUncPath(currentPath)) return 'unc_path_blocked';
      if (visited.has(currentPath)) return 'path_verification_failed';
      visited.add(currentPath);
      let prefix = pathMod.parse(currentPath).root;
      const parts = currentPath.slice(prefix.length).split(pathMod.sep).filter(Boolean);
      let redirected = false;
      for (let i = 0; i < parts.length; i++) {
        prefix = pathMod.join(prefix, parts[i]);
        if (isUncPath(prefix)) return 'unc_path_blocked';
        let stat;
        try { stat = fsImpl.lstatSync(prefix); } catch (err) { return localPathFailure(err); }
        if (typeof stat?.isSymbolicLink !== 'function') return 'path_verification_failed';
        if (!stat.isSymbolicLink()) continue;
        let target;
        try { target = normalizeLocalLinkTarget(fsImpl.readlinkSync(prefix), platform); }
        catch { return 'path_verification_failed'; }
        if (!target) return 'path_verification_failed';
        if (isUncPath(target)) return 'unc_path_blocked';
        currentPath = pathMod.resolve(pathMod.dirname(prefix), target, ...parts.slice(i + 1));
        redirected = true;
        break;
      }
      if (!redirected) return '';
    }
    return 'path_verification_failed';
  }
  
  function normalizeWinPathForCompare(rawPath, platform = process.platform) {
    let s = String(rawPath || '').trim();
    if (!s) return '';
    if (platform === 'win32' && /^\\\\\?\\[A-Za-z]:[\\/]/.test(s)) s = s.slice(4);
    if (platform === 'win32' || /^[A-Za-z]:[\\/]/.test(s)) {
      let norm = path.win32.normalize(s.replace(/\//g, '\\'));
      if (!/^[A-Za-z]:\\$/.test(norm)) norm = norm.replace(/\\+$/, '');
      return norm.toLowerCase();
    }
    const norm = path.posix.normalize(s);
    return norm.length > 1 ? norm.replace(/\/+$/, '') : norm;
  }
  
  function sameLocalPath(a, b, platform = process.platform) {
    const na = normalizeWinPathForCompare(a, platform);
    const nb = normalizeWinPathForCompare(b, platform);
    return Boolean(na && nb && na === nb);
  }
  
  function realpathNative(p, fsImpl = fs) {
    let out = typeof fsImpl.realpathSync?.native === 'function'
      ? fsImpl.realpathSync.native(p)
      : fsImpl.realpathSync(p);
    if (process.platform === 'win32' && typeof out === 'string' && /^\\\\\?\\[A-Za-z]:[\\/]/.test(out)) {
      out = out.slice(4);
    }
    return out;
  }
  

  function resolveLocalPathSafe(rawInput, options = {}) {
    const fsImpl = options.fsImpl || fs;
    const platform = options.platform || process.platform;
    const mustExist = options.mustExist !== false;
    const allowAncestorJunction = options.allowAncestorJunction !== false;
    const allowLeafSymlink = options.allowLeafSymlink === true;
    const allowHardlink = options.allowHardlink !== false;
    const literalPath = options.literalPath !== false;
    const requireDirectory = options.requireDirectory === true;
    const requireFile = options.requireFile === true;
    const rootFence = typeof options.rootFence === 'string' ? options.rootFence.trim() : '';
  
    if (typeof rawInput !== 'string' || !rawInput.trim()) {
      return { ok: false, errorCode: 'invalid_folder', reason: 'invalid_input', realPath: '', inputPath: '' };
    }
    if (isUncPath(rawInput)) {
      return { ok: false, errorCode: 'unc_blocked', reason: 'unc_path_blocked', realPath: '', inputPath: '' };
    }
    const parsed = parseLocalFileTarget(rawInput, { platform, literalPath });
    if (!parsed.ok) {
      const errorCode = (parsed.reason === 'unc_path_blocked' || parsed.reason === 'remote_unc_blocked') ? 'unc_blocked'
        : (parsed.reason === 'unsafe_characters' ? 'invalid_folder' : 'invalid_folder');
      return { ok: false, errorCode, reason: parsed.reason, realPath: '', inputPath: '' };
    }
    if (parsed.isUnc) {
      return { ok: false, errorCode: 'unc_blocked', reason: 'unc_path_blocked', realPath: '', inputPath: '' };
    }
  
    const pathMod = platform === 'win32' || /^[A-Za-z]:[\\/]/.test(parsed.localPath) ? path.win32 : path.posix;
    const targetPath = parsed.localPath;
  
    let currentPath = targetPath;
    let hasReparsePoint = false;
    let leafIsSymlink = false;
    let existingTailParts = [];
    const visited = new Set();
  
    for (let hop = 0; hop <= 16; hop++) {
      if (isUncPath(currentPath)) {
        return { ok: false, errorCode: 'unc_blocked', reason: 'unc_path_blocked', realPath: '', inputPath: targetPath };
      }
      const visitKey = normalizeWinPathForCompare(currentPath, platform);
      if (visited.has(visitKey)) {
        return { ok: false, errorCode: 'symlink_unsafe', reason: 'symlink_loop', realPath: '', inputPath: targetPath };
      }
      visited.add(visitKey);
  
      let prefix = pathMod.parse(currentPath).root;
      const parts = currentPath.slice(prefix.length).split(pathMod.sep).filter(Boolean);
      let redirected = false;
      existingTailParts = [];
  
      for (let i = 0; i < parts.length; i++) {
        const nextPrefix = pathMod.join(prefix, parts[i]);
        if (isUncPath(nextPrefix)) {
          return { ok: false, errorCode: 'unc_blocked', reason: 'unc_path_blocked', realPath: '', inputPath: targetPath };
        }
        let stat;
        try {
          stat = fsImpl.lstatSync(nextPrefix);
        } catch (err) {
          if (!mustExist && (err?.code === 'ENOENT' || err?.code === 'ENOTDIR')) {
            existingTailParts = parts.slice(i);
            break;
          }
          const failReason = localPathFailure(err);
          const errorCode = failReason === 'path_not_found' ? 'path_not_found'
            : failReason === 'permission_denied' ? 'permission_denied' : 'symlink_unsafe';
          return { ok: false, errorCode, reason: failReason, realPath: '', inputPath: targetPath };
        }
        if (typeof stat?.isSymbolicLink !== 'function') {
          return { ok: false, errorCode: 'symlink_unsafe', reason: 'path_verification_failed', realPath: '', inputPath: targetPath };
        }
        prefix = nextPrefix;
        if (!stat.isSymbolicLink()) continue;
  
        hasReparsePoint = true;
        const isLeaf = i === parts.length - 1;
        if (isLeaf) {
          leafIsSymlink = true;
          if (!allowLeafSymlink) {
            return { ok: false, errorCode: 'symlink_unsafe', reason: 'leaf_symlink_blocked', realPath: '', inputPath: targetPath };
          }
        } else if (!allowAncestorJunction) {
          return { ok: false, errorCode: 'symlink_unsafe', reason: 'ancestor_symlink_blocked', realPath: '', inputPath: targetPath };
        }
  
        let linkTarget;
        try {
          linkTarget = normalizeLocalLinkTarget(fsImpl.readlinkSync(prefix), platform);
        } catch (err) {
          const failReason = localPathFailure(err);
          return { ok: false, errorCode: failReason === 'permission_denied' ? 'permission_denied' : 'symlink_unsafe', reason: failReason, realPath: '', inputPath: targetPath };
        }
        if (!linkTarget) {
          return { ok: false, errorCode: 'symlink_unsafe', reason: 'invalid_reparse_target', realPath: '', inputPath: targetPath };
        }
        if (isUncPath(linkTarget)) {
          return { ok: false, errorCode: 'unc_blocked', reason: 'unc_path_blocked', realPath: '', inputPath: targetPath };
        }
        currentPath = pathMod.resolve(pathMod.dirname(prefix), linkTarget, ...parts.slice(i + 1));
        redirected = true;
        break;
      }
  
      if (!redirected) {
        let realPath;
        try {
          if (existingTailParts.length > 0) {
            const existingBase = realpathNative(prefix, fsImpl);
            realPath = pathMod.join(existingBase, ...existingTailParts);
          } else {
            realPath = realpathNative(currentPath, fsImpl);
          }
        } catch (err) {
          const failReason = localPathFailure(err);
          const errorCode = failReason === 'path_not_found' ? 'path_not_found'
            : failReason === 'permission_denied' ? 'permission_denied' : 'symlink_unsafe';
          return { ok: false, errorCode, reason: failReason, realPath: '', inputPath: targetPath };
        }
  
        if (!realPath || typeof realPath !== 'string' || isUncPath(realPath)) {
          return { ok: false, errorCode: 'unc_blocked', reason: 'unc_path_blocked', realPath: '', inputPath: targetPath };
        }
        if (/[\x00-\x1f\x7f"]/.test(realPath) || (platform === 'win32' && realPath.slice(2).includes(':'))) {
          return { ok: false, errorCode: 'invalid_folder', reason: 'unsafe_characters', realPath: '', inputPath: targetPath };
        }
  
        let finalStat = null;
        if (existingTailParts.length === 0) {
          try {
            finalStat = fsImpl.statSync(realPath);
          } catch (err) {
            const failReason = localPathFailure(err);
            const errorCode = failReason === 'path_not_found' ? 'path_not_found'
              : failReason === 'permission_denied' ? 'permission_denied' : 'symlink_unsafe';
            return { ok: false, errorCode, reason: failReason, realPath: '', inputPath: targetPath };
          }
          if (requireDirectory && !finalStat.isDirectory()) {
            return { ok: false, errorCode: 'invalid_folder', reason: 'not_a_directory', realPath, inputPath: targetPath };
          }
          if (requireFile && !finalStat.isFile()) {
            return { ok: false, errorCode: 'not_a_file', reason: 'not_a_file', realPath, inputPath: targetPath };
          }
          if (!allowHardlink && finalStat.isFile() && finalStat.nlink !== 1) {
            return { ok: false, errorCode: 'symlink_unsafe', reason: 'hardlink_blocked', realPath, inputPath: targetPath };
          }
        }
  
        if (rootFence) {
          const fenceRes = resolveLocalPathSafe(rootFence, {
            fsImpl, platform, mustExist: true, allowAncestorJunction: true, allowLeafSymlink: true, requireDirectory: true
          });
          if (!fenceRes.ok) {
            return { ok: false, errorCode: 'outside_workspace', reason: 'invalid_root_fence', realPath: '', inputPath: targetPath };
          }
          const normRoot = normalizeWinPathForCompare(fenceRes.realPath, platform);
          const normTarget = normalizeWinPathForCompare(realPath, platform);
          const sep = platform === 'win32' ? '\\' : '/';
          const rootWithSep = normRoot.endsWith(sep) ? normRoot : normRoot + sep;
          if (normTarget !== normRoot && !normTarget.startsWith(rootWithSep)) {
            return { ok: false, errorCode: 'outside_workspace', reason: 'outside_root_fence', realPath, inputPath: targetPath };
          }
        }
  
        return {
          ok: true,
          errorCode: '',
          reason: '',
          realPath,
          inputPath: targetPath,
          exists: existingTailParts.length === 0,
          stat: finalStat,
          hasReparsePoint,
          leafIsSymlink
        };
      }
    }
  
    return { ok: false, errorCode: 'symlink_unsafe', reason: 'symlink_hop_limit', realPath: '', inputPath: targetPath };
  }
  
  
  function parseLocalFileTarget(rawInput, options = {}) {
    const platform = options.platform || process.platform;
    if (typeof rawInput !== 'string') {
      return { ok: false, reason: 'invalid_input', localPath: '' };
    }
    if (hasUnsafeControlOrBidi(rawInput)) {
      return { ok: false, reason: 'invalid_input', localPath: '' };
    }
    const raw = options.literalPath ? rawInput : rawInput.trim();
    if (!raw || (!options.literalPath && ENCODED_CONTROL_RE.test(raw))) {
      return { ok: false, reason: 'invalid_input', localPath: '' };
    }
  
    if (!options.literalPath && FORBIDDEN_PROTOCOL_RE.test(raw) && !WIN_DRIVE_RE.test(raw)) {
      return { ok: false, reason: 'unsupported_protocol', localPath: '' };
    }
  
    let candidate = raw;
    let hadFileProtocol = false;
    let anchor = '';
    if (!options.literalPath) {
      if (FILE_URI_PREFIX_RE.test(candidate)) {
        hadFileProtocol = true;
        const authMatch = FILE_URI_AUTHORITY_RE.exec(candidate);
        const authority = authMatch ? authMatch[1] : '';
        if (authority && authority.toLowerCase() !== 'localhost') {
          return { ok: false, reason: 'remote_unc_blocked', localPath: '' };
        }
        candidate = candidate.slice(authMatch ? authMatch[0].length : 7);
        if (UNC_OR_DEVICE_RE.test(candidate)) {
          return { ok: false, reason: 'remote_unc_blocked', localPath: '' };
        }
      } else if (ANY_SCHEME_RE.test(candidate) && !WIN_DRIVE_RE.test(candidate)) {
        return { ok: false, reason: 'unsupported_protocol', localPath: '' };
      }
  
      if (UNC_OR_DEVICE_RE.test(candidate)) {
        return { ok: false, reason: 'remote_unc_blocked', localPath: '' };
      }
  
      const hashIdx = candidate.indexOf('#');
      if (hashIdx >= 0) {
        anchor = candidate.slice(hashIdx);
        candidate = candidate.slice(0, hashIdx);
      }
      const queryIdx = candidate.indexOf('?');
      if (queryIdx >= 0) {
        candidate = candidate.slice(0, queryIdx);
      }
  
      if (hadFileProtocol || PERCENT_ENCODED_RE.test(candidate)) {
        if (ENCODED_CONTROL_RE.test(candidate)) {
          return { ok: false, reason: 'invalid_input', localPath: '' };
        }
        try {
          candidate = decodeURIComponent(candidate);
        } catch {
          candidate = candidate.replace(/(?:%[0-9A-Fa-f]{2})+/g, (seq) => {
            try { return decodeURIComponent(seq); } catch { return seq; }
          });
        }
        if (hasUnsafeControlOrBidi(candidate)) {
          return { ok: false, reason: 'unsafe_characters', localPath: '' };
        }
      }
  
      candidate = candidate.replace(LINE_COL_SUFFIX_RE, (_m, drive = '', rest = '') => {
        const cleanRest = rest.replace(TRAILING_LINE_COL_RE, '');
        return `${drive}${cleanRest}`;
      });
  
      if (LEADING_SLASH_WIN_DRIVE_RE.test(candidate)) {
        candidate = candidate.slice(1);
      }
    }
  
    if (UNC_OR_DEVICE_RE.test(candidate) || isUncPath(raw) || isUncPath(candidate)) {
      return { ok: false, reason: 'remote_unc_blocked', localPath: '' };
    }
  
    const isWinDrive = WIN_DRIVE_RE.test(candidate);
    const isPosixAbs = candidate.startsWith('/') && !isWinDrive;
  
    if (platform === 'win32') {
      if (!isWinDrive) {
        return { ok: false, reason: 'not_absolute_path', localPath: '' };
      }
    } else if (!isWinDrive && !isPosixAbs) {
      return { ok: false, reason: 'not_absolute_path', localPath: '' };
    }
  
    let normalized = candidate;
    if (platform === 'win32' || isWinDrive) {
      normalized = normalized.replace(/\//g, '\\');
      if (isWinDrive) {
        normalized = normalized[0].toUpperCase() + normalized.slice(1);
      }
      if (!WIN_DRIVE_ROOT_RE.test(normalized)) {
        normalized = normalized.replace(/\\+$/, '');
      }
      if (WIN_UNSAFE_CHARS_RE.test(normalized) || hasUnsafeControlOrBidi(normalized) || normalized.slice(2).includes(':')) {
        return { ok: false, reason: 'unsafe_characters', localPath: '' };
      }
    } else {
      normalized = path.posix.normalize(normalized);
      if (POSIX_UNSAFE_CHARS_RE.test(normalized) || hasUnsafeControlOrBidi(normalized)) {
        return { ok: false, reason: 'unsafe_characters', localPath: '' };
      }
    }
  
    return {
      ok: true,
      localPath: normalized,
      anchor,
      hadFileProtocol,
      isUnc: false
    };
  }
  
  return { parseLocalFileTarget, resolveLocalPathSafe, sameLocalPath, normalizeWinPathForCompare };
})();

const hasEnhancedReveal = typeof _fileRevealMod.resolveLocalPathSafe === 'function';
const parseLocalFileTarget = hasEnhancedReveal && typeof _fileRevealMod.parseLocalFileTarget === 'function'
  ? _fileRevealMod.parseLocalFileTarget : _fallbackPathHelpers.parseLocalFileTarget;
const resolveLocalPathSafe = hasEnhancedReveal
  ? _fileRevealMod.resolveLocalPathSafe : _fallbackPathHelpers.resolveLocalPathSafe;
const sameLocalPath = typeof _fileRevealMod.sameLocalPath === 'function'
  ? _fileRevealMod.sameLocalPath : _fallbackPathHelpers.sameLocalPath;
const normalizeWinPathForCompare = typeof _fileRevealMod.normalizeWinPathForCompare === 'function'
  ? _fileRevealMod.normalizeWinPathForCompare : _fallbackPathHelpers.normalizeWinPathForCompare;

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
        const st = await fs.promises.lstat(parent);
        if (st.isSymbolicLink() && !isTrustedAncestorJunction(parent, file, verified.realPath)) {
          return fail('symlink_unsafe');
        }
      }
    }
    const stat = await fs.promises.lstat(verified.realPath);
    if (!stat.isFile() || stat.isSymbolicLink()) return fail('not_a_file');
    let resolved = await fs.promises.realpath(verified.realPath);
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

async function* opendirFileNames(folder) {
  const dir = await fs.promises.opendir(folder);
  for await (const entry of dir) {
    if (entry.isFile()) yield entry.name;
  }
}

async function* mediaFileNames(folder) {
  if (process.platform !== 'win32') {
    yield* opendirFileNames(folder);
    return;
  }

  const { spawn } = require('node:child_process');
  const systemRoot = process.env.SYSTEMROOT || process.env.SystemRoot || 'C:\\Windows';
  if (!/^[a-z]:[\\/]/i.test(systemRoot)) {
    yield* opendirFileNames(folder);
    return;
  }
  const child = spawn(path.join(systemRoot, 'System32', 'cmd.exe'),
    ['/d', '/u', '/c', 'dir', '/b', '/a:-d-h-s-l'], {
      cwd: folder, env: { SystemRoot: systemRoot, SYSTEMROOT: systemRoot }, stdio: ['ignore', 'pipe', 'ignore'],
      windowsHide: true, timeout: 10000
    });
  const done = new Promise(resolve => {
    child.once('error', () => resolve({ ok: false, code: -1, errored: true }));
    child.once('close', code => resolve({ ok: code === 0, code: code == null ? -1 : code, errored: false }));
  });
  child.stdout.setEncoding('utf16le');
  let partial = '';
  let yielded = 0;
  try {
    for await (const chunk of child.stdout) {
      const lines = (partial + chunk).split('\n');
      partial = lines.pop();
      for (const line of lines) {
        yielded += 1;
        yield line.replace(/\r$/, '');
      }
    }
    const status = await done;
    if (!status.ok) {
      if (status.errored && yielded === 0 && !partial) {
        yield* opendirFileNames(folder);
        return;
      }
      if (!status.errored && status.code === 1 && yielded === 0 && !partial.trim()) {
        try {
          await fs.promises.access(folder, fs.constants.R_OK);
          return;
        } catch { }
      }
      throw new Error('directory_unavailable');
    }
    const tail = partial.replace(/\r$/, '');
    if (tail) yield tail;
  } finally {
    if (child.exitCode === null && !child.killed) {
      try { child.kill(); } catch { }
    }
  }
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
    const dirStat = await fs.promises.stat(scanFolder);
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
  const handle = await fs.promises.open(realFile || file, flags);
  try {
    if (sameFile(await handle.stat(), stat)) return handle;
  } catch {  }
  await handle.close();
  return null;
}

function isLoopbackRemoteAddress(remote) {
  return remote === '127.0.0.1' || remote === '::ffff:127.0.0.1' || remote === '::1' || remote === '[::1]';
}

async function createVideoTicket(target, origin) {
  if (!/^https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d{1,5})?$/.test(origin)) return null;
  const fileKey = buildVideoFileKey(target, origin);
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
      if (!tickets.has(ticket) || !isLoopback
        || req.headers.host !== host || req.headers.origin !== origin || !routeMatch) return stop(403);
      if (req.method !== 'GET' && req.method !== 'HEAD') return stop(405);

      res.setHeader('Access-Control-Allow-Origin', origin);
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
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    server.unref();
    server.on('error', release);
    host = '127.0.0.1:' + server.address().port;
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

async function readLocalMediaSlice(rawPath, { maxBytes = IMAGE_LIMIT, origin } = {}) {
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
      const stream = await createVideoTicket(target, origin);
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

function handleMediaRequest(route, payload, origin) {
  const file = typeof payload === 'string' ? payload : payload?.path || payload?.uri;
  if (route === '/list-sibling-media') return listSiblingMedia(file);
  if (route !== '/read-local-media') return fail('invalid_route');
  if (typeof payload?.release === 'string') return releaseMediaTicket(payload.release);
  return readLocalMediaSlice(file, { origin });
}

module.exports = {
  listSiblingMedia,
  readLocalMediaSlice,
  releaseMediaTicket,
  handleMediaRequest,
  hasSvgRoot,
  buildSiblingSliceFromSorted,
  isLoopbackRemoteAddress
};
