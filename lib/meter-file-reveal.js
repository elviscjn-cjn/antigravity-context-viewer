'use strict';
/**
 * Antigravity 本地文件链接安全解析与文件管理器定位服务 (meter-file-reveal.js)
 *
 * 第三方实现参考声明：
 * Windows 下使用 explorer.exe /select 定位选中文件的方式参考自
 * agy-powertools (MIT License) 的 lib/launcher.mjs，并增加了严格协议白名单、
 * 中文与空格解码、#L 行号与 :行:列 后缀剥离、可执行文件防执行保护及已删文件父目录回退。
 */

const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const childProcess = require('node:child_process');
const { spawn, execFileSync } = childProcess;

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

const BLOCKED_BINARY_EXTENSIONS = Object.freeze(new Set([
  '.exe', '.msi', '.msix', '.msixbundle', '.appx', '.appxbundle', '.msp', '.mst', '.msu', '.msc', '.com', '.scr', '.pif', '.cpl',
  '.dll', '.sys', '.ocx', '.drv', '.app', '.dmg', '.pkg', '.appimage',
  '.jar', '.jnlp', '.lnk', '.url', '.website', '.desktop', '.webloc', '.scf', '.settingcontent-ms',
  '.library-ms', '.searchconnector-ms', '.search-ms',
  '.action', '.workflow', '.terminal', '.inetloc', '.scpt', '.scptd',
  '.appref-ms', '.application', '.gadget', '.diagcab', '.xbap', '.chm',
  '.deb', '.rpm', '.apk', '.ipa', '.run', '.efi', '.iso', '.img', '.vhd', '.vhdx',
  '.pyz', '.pyzw'
]));

const SCRIPT_AS_TEXT_EXTENSIONS = Object.freeze(new Set([
  '.bat', '.cmd', '.ps1', '.psm1', '.psd1', '.ps1xml', '.psc1', '.pssc', '.ps2', '.ps2xml', '.psc2',
  '.vb', '.vba', '.vbs', '.vbe', '.js', '.jse', '.mjs', '.cjs', '.wsf', '.wsh', '.hta', '.sct', '.wsc',
  '.reg', '.inf', '.sh', '.bash', '.zsh', '.fish', '.command', '.tool', '.csh', '.ksh',
  '.py', '.pyw', '.rb', '.pl', '.php', '.lua', '.awk', '.applescript'
]));

const HTML_EXTENSIONS = Object.freeze(new Set(['.html', '.htm']));

const TIER_SEVERITY = Object.freeze({
  normal: 1,
  script_as_text: 2,
  blocked_binary: 3,
  unc_blocked: 4
});

const DEFAULT_HTML_MAX_SIZE_BYTES = 512 * 1024;
const DEFAULT_HTML_MAX_LINE_BYTES = 20 * 1024;
const DEFAULT_HTML_SAMPLE_BYTES = 256 * 1024;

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
  // Windows local junctions/symlinks commonly return \\?\C:\...; strip extended prefix only for local drive roots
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

// Inspect ancestors before resolving any child. Unknown reparse targets must never
// be treated as ordinary directories, including loops and exhausted hop limits.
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

function realpathNative(p, fsImpl = fs, platform = process.platform) {
  let out = typeof fsImpl.realpathSync?.native === 'function'
    ? fsImpl.realpathSync.native(p)
    : fsImpl.realpathSync(p);
  if (platform === 'win32' && typeof out === 'string' && /^\\\\\?\\[A-Za-z]:[\\/]/.test(out)) {
    out = out.slice(4);
  }
  return out;
}

// Unified local path & NTFS Junction verification kernel.
// Related to #259, #260 (NTFS Junction directory support).
// Allows legitimate local-drive ancestor NTFS Junctions (normalized via realpathSync.native),
// while strictly blocking UNC paths, device paths, NTFS ADS, symlink loops, and optional root-fence escapes.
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

  // Walk ancestor chain (and existing prefix when mustExist=false) to detect symlinks/junctions & UNC redirects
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
          const existingBase = realpathNative(prefix, fsImpl, platform);
          realPath = pathMod.join(existingBase, ...existingTailParts);
        } else {
          realPath = realpathNative(currentPath, fsImpl, platform);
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

function resolveVerifiedLocalPath(localPath, fsImpl = fs, platform = process.platform) {
  const reason = checkLocalPathChain(localPath, fsImpl, platform);
  if (reason) return { reason };
  try {
    let realPath = fsImpl.realpathSync(localPath);
    if (!realPath || typeof realPath !== 'string') return { reason: 'path_verification_failed' };
    if (platform === 'win32' && /^\\\\\?\\[A-Za-z]:[\\/]/.test(realPath)) {
      realPath = realPath.slice(4);
    }
    if (isUncPath(realPath)) return { reason: 'unc_path_blocked' };
    if (/[\x00-\x1f\x7f"]/.test(realPath) ||
        (platform === 'win32' && realPath.slice(2).includes(':'))) return { reason: 'unsafe_characters' };
    return { realPath };
  } catch (err) {
    return { reason: localPathFailure(err) };
  }
}

function localPathError(reason) {
  const status = reason === 'unc_path_blocked' ? 'unc_blocked'
    : reason === 'path_not_found' ? 'not_found' : 'invalid_path';
  return { ok: false, status, reason, targetPath: '', openedPath: '' };
}

function extractNormalizedExtension(filePath, platform = process.platform) {
  const raw = String(filePath || '').trim();
  if (!raw) return '';
  const pathMod = platform === 'win32' || /^[A-Za-z]:[\\/]/.test(raw) || raw.includes('\\')
    ? path.win32
    : path.posix;
  let base = pathMod.basename(raw);
  // Strip trailing whitespace and dots (defeats Windows "script.bat . " / "payload.exe." bypasses)
  base = base.replace(/[\s.]+$/g, '');
  if (!base) return '';
  const dotIdx = base.lastIndexOf('.');
  if (dotIdx <= 0) return '';
  return base.slice(dotIdx).toLowerCase();
}

/**
 * 将 file:/// URI 或本地文件路径规范解析为安全、解码后的本地绝对路径。
 * 严格拒绝非本地协议、远程 UNC/设备路径伪装与控制字符，剥离 #L10-L20 / :10:5 行列号后缀。
 */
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

  // 拒绝明显非本地协议（排除 Windows 盘符如 C:\ 或 d:/）
  if (!options.literalPath && FORBIDDEN_PROTOCOL_RE.test(raw) && !WIN_DRIVE_RE.test(raw)) {
    return { ok: false, reason: 'unsupported_protocol', localPath: '' };
  }

  let candidate = raw;
  let hadFileProtocol = false;
  let anchor = '';
  // A trusted scan result is a filesystem name, never a URI or a line reference.
  if (!options.literalPath) {
    if (FILE_URI_PREFIX_RE.test(candidate)) {
      hadFileProtocol = true;
      // 严格校验 file:// authority：只允许空主机 (file:///) 或 localhost，拦截 file://remote-host/share 伪装
      const authMatch = FILE_URI_AUTHORITY_RE.exec(candidate);
      const authority = authMatch ? authMatch[1] : '';
      if (authority && authority.toLowerCase() !== 'localhost') {
        return { ok: false, reason: 'remote_unc_blocked', localPath: '' };
      }
      candidate = candidate.slice(authMatch ? authMatch[0].length : 7);
      // 拦截 file:////server/share 形式的 UNC 绕过
      if (UNC_OR_DEVICE_RE.test(candidate)) {
        return { ok: false, reason: 'remote_unc_blocked', localPath: '' };
      }
    } else if (ANY_SCHEME_RE.test(candidate) && !WIN_DRIVE_RE.test(candidate)) {
      // 其它未知非本地 URI scheme 直接拒绝（包括不带 // 的 file: 变形与 ms-*）
      return { ok: false, reason: 'unsupported_protocol', localPath: '' };
    }

    // 直接传入的远程 UNC 或 Windows 设备命名空间路径一律拦截
    if (UNC_OR_DEVICE_RE.test(candidate)) {
      return { ok: false, reason: 'remote_unc_blocked', localPath: '' };
    }

    // 剥离 URL query 与 hash（例如 #L10-L20、#L12、?foo=bar）
    const hashIdx = candidate.indexOf('#');
    if (hashIdx >= 0) {
      anchor = candidate.slice(hashIdx);
      candidate = candidate.slice(0, hashIdx);
    }
    const queryIdx = candidate.indexOf('?');
    if (queryIdx >= 0) {
      candidate = candidate.slice(0, queryIdx);
    }

    // 安全百分号解码（还原中文与空格，同时拦截解码后冒出的控制字符或 UNC 伪装）
    if (hadFileProtocol || PERCENT_ENCODED_RE.test(candidate)) {
      if (ENCODED_CONTROL_RE.test(candidate)) {
        return { ok: false, reason: 'invalid_input', localPath: '' };
      }
      try {
        candidate = decodeURIComponent(candidate);
      } catch {
        // Safely decode valid %XX UTF-8 / drive-colon sequences without letting one literal '%' corrupt the whole path
        candidate = candidate.replace(/(?:%[0-9A-Fa-f]{2})+/g, (seq) => {
          try { return decodeURIComponent(seq); } catch { return seq; }
        });
      }
      if (hasUnsafeControlOrBidi(candidate)) {
        return { ok: false, reason: 'unsafe_characters', localPath: '' };
      }
    }

    // 剥离末尾 :行号 或 :行号:列号 后缀（保护 Windows 盘符 C:）
    candidate = candidate.replace(LINE_COL_SUFFIX_RE, (_m, drive = '', rest = '') => {
      const cleanRest = rest.replace(TRAILING_LINE_COL_RE, '');
      return `${drive}${cleanRest}`;
    });

    // 处理 file:///C:/... 产生的开头斜杠
    if (LEADING_SLASH_WIN_DRIVE_RE.test(candidate)) {
      candidate = candidate.slice(1);
    }
  }

  // 解码与规范化前再次拦截 UNC / 设备路径伪装（例如 %5c%5cevil%5cshare）
  if (UNC_OR_DEVICE_RE.test(candidate) || isUncPath(raw) || isUncPath(candidate)) {
    return { ok: false, reason: 'remote_unc_blocked', localPath: '' };
  }

  // 检查最终是否为有效完全本地路径
  const isWinDrive = WIN_DRIVE_RE.test(candidate);
  const isPosixAbs = candidate.startsWith('/') && !isWinDrive;

  if (platform === 'win32') {
    // Windows 仅允许显式盘符绝对路径，阻止 /root,calc.exe 等 explorer 开关伪装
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
    // 保留盘符根目录尾斜杠（如 D:\），移除普通路径多余尾斜杠
    if (!WIN_DRIVE_ROOT_RE.test(normalized)) {
      normalized = normalized.replace(/\\+$/, '');
    }
    // 拦截 Windows 控制字符、双引号、非法文件名字符与盘符后的冒号（NTFS ADS 伪装）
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

/**
 * 向上查找存在的文件或父目录，用于文件已删除时回退打开所在目录。
 */
function inspectRevealTarget(localPath, fsImpl = fs, platform = process.platform) {
  const pathMod = platform === 'win32' ? path.win32 : path;
  try {
    const st = fsImpl.statSync(localPath);
    return {
      exists: true,
      isDirectory: st.isDirectory(),
      targetPath: localPath,
      openedPath: localPath,
      status: st.isDirectory() ? 'directory_opened' : 'file_revealed'
    };
  } catch { }

  // 目标不存在，检查直接父目录
  const parentDir = pathMod.dirname(localPath);
  if (parentDir && parentDir !== localPath) {
    try {
      const pst = fsImpl.statSync(parentDir);
      if (pst.isDirectory()) {
        return {
          exists: false,
          isDirectory: true,
          targetPath: localPath,
          openedPath: parentDir,
          status: 'parent_opened'
        };
      }
    } catch { }
  }

  return {
    exists: false,
    isDirectory: false,
    targetPath: localPath,
    openedPath: '',
    status: 'not_found'
  };
}

/**
 * 判断当前调用是否处于自动化测试环境（支持通过 options.env 覆盖模拟测试/生产态）。
 */
function isFileRevealTestEnv(options = {}) {
  const envObj = (options && options.env) || process.env;
  return String(envObj?.AG_METER_TEST_MODE || '').trim() === '1' || Boolean(envObj?.NODE_TEST_CONTEXT);
}

/**
 * 解析显式注入的自定义 spawn mock（兼容 options.spawnProcess / options.spawn / options.spawnImpl，排除真实 spawn）。
 */
function resolveFileRevealSpawn(options = {}) {
  const opts = (options && typeof options === 'object') ? options : {};
  const injected = [opts.spawnProcess, opts.spawn, opts.spawnImpl].find(
    (fn) => typeof fn === 'function' && fn !== spawn && fn !== childProcess.spawn
  ) || null;
  return {
    spawnImpl: injected || spawn,
    hasInjectedSpawn: Boolean(injected)
  };
}

/**
 * 构造测试态未注入 mock spawn 时的明确拦截错误对象。
 */
function buildTestModeBlockedResult(targetPath = '', extra = {}) {
  return {
    ok: false,
    status: 'blocked_in_test_mode',
    reason: 'blocked_in_test_mode',
    errorCode: 'BLOCKED_IN_TEST_MODE',
    blockedInTestMode: true,
    error: 'Blocked OS process launch in test mode without mock spawn',
    targetPath: String(targetPath || ''),
    openedPath: '',
    ...extra
  };
}

/**
 * 在系统文件管理器中定位并选中指定本地文件（仅定位选中，不执行任何可执行文件）。
 * 不拼接 shell 命令字符串；优先使用 Electron shell.showItemInFolder 或参数数组 spawn。
 */
function revealLocalFileInManager(rawInput, options = {}) {
  const platform = options.platform || process.platform;
  const fsImpl = options.fs || fs;
  const { spawnImpl, hasInjectedSpawn } = resolveFileRevealSpawn(options);
  const electronShell = options.electronShell || null;

  if (typeof rawInput !== 'string') {
    return {
      ok: false,
      status: 'invalid_path',
      reason: 'invalid_input',
      targetPath: '',
      openedPath: ''
    };
  }

  const rawTrimmed = options.literalPath ? rawInput : rawInput.trim();
  if (!rawTrimmed || /[\x00-\x1f\x7f]/.test(rawTrimmed)) {
    return {
      ok: false,
      status: 'invalid_path',
      reason: 'invalid_input',
      targetPath: '',
      openedPath: ''
    };
  }

  if (isUncPath(rawTrimmed)) {
    return {
      ok: false,
      status: 'unc_blocked',
      reason: 'unc_path_blocked',
      targetPath: rawTrimmed,
      openedPath: ''
    };
  }

  const parsed = parseLocalFileTarget(rawTrimmed, { platform, literalPath: options.literalPath });
  if (!parsed.ok) {
    if (parsed.reason === 'remote_unc_blocked') {
      return {
        ok: false,
        status: 'unc_blocked',
        reason: 'unc_path_blocked',
        targetPath: rawTrimmed,
        openedPath: ''
      };
    }
    return {
      ok: false,
      status: 'invalid_path',
      reason: parsed.reason,
      targetPath: '',
      openedPath: ''
    };
  }

  const checked = resolveVerifiedLocalPath(parsed.localPath, fsImpl, platform);
  if (checked.reason) {
    if (checked.reason !== 'path_not_found' || options.expectedRealPath) return localPathError(checked.reason);
    const parent = (platform === 'win32' ? path.win32 : path.posix).dirname(parsed.localPath);
    const parentCheck = resolveVerifiedLocalPath(parent, fsImpl, platform);
    if (parentCheck.reason) return localPathError(parentCheck.reason);
  } else if (options.expectedRealPath && checked.realPath !== options.expectedRealPath) {
    return localPathError('path_verification_failed');
  }
  const inspected = inspectRevealTarget(parsed.localPath, fsImpl, platform);
  if (inspected.status === 'not_found') {
    return {
      ok: false,
      status: 'not_found',
      reason: 'path_not_found',
      targetPath: inspected.targetPath,
      openedPath: ''
    };
  }

  const openPath = inspected.openedPath;
  // Finder must select package directories, including a deleted file's .app parent.
  const revealFile = inspected.status === 'file_revealed' || platform === 'darwin';

  // 1. 优先使用 Electron 原生 shell（文件用 showItemInFolder，目录/空白工作区用 openPath）
  if (electronShell) {
    if (revealFile && typeof electronShell.showItemInFolder === 'function') {
      try {
        electronShell.showItemInFolder(openPath);
        return {
          ok: true,
          status: inspected.status,
          method: 'electron-shell',
          targetPath: inspected.targetPath,
          openedPath: openPath,
          missingTarget: inspected.status === 'parent_opened'
        };
      } catch { }
    } else if (!revealFile && typeof electronShell.openPath === 'function') {
      try {
        const resOrPromise = electronShell.openPath(openPath);
        const finishOpenPath = (errMsg) => {
          if (!errMsg) {
            return {
              ok: true,
              status: inspected.status,
              method: 'electron-shell',
              targetPath: inspected.targetPath,
              openedPath: openPath,
              missingTarget: inspected.status === 'parent_opened'
            };
          }
          if (typeof electronShell.showItemInFolder === 'function') {
            try {
              electronShell.showItemInFolder(openPath);
              return {
                ok: true,
                status: inspected.status,
                method: 'electron-shell',
                targetPath: inspected.targetPath,
                openedPath: openPath,
                missingTarget: inspected.status === 'parent_opened'
              };
            } catch { }
          }
          return {
            ok: false,
            status: 'reveal_failed',
            reason: 'shell_open_failed',
            targetPath: inspected.targetPath,
            openedPath: ''
          };
        };
        if (resOrPromise && typeof resOrPromise.then === 'function') {
          return resOrPromise.then(finishOpenPath, () => finishOpenPath('open_failed'));
        }
        return finishOpenPath(resOrPromise);
      } catch { }
    } else if (typeof electronShell.showItemInFolder === 'function') {
      try {
        electronShell.showItemInFolder(openPath);
        return {
          ok: true,
          status: inspected.status,
          method: 'electron-shell',
          targetPath: inspected.targetPath,
          openedPath: openPath,
          missingTarget: inspected.status === 'parent_opened'
        };
      } catch { }
    }
  }

  // 2. 跨平台参数数组安全调用系统文件管理器（shell: false，Windows 下 explorer.exe 显式 windowsHide: false 以展示资源管理器 GUI 窗口）
  if (
    !openPath ||
    hasUnsafeControlOrBidi(openPath) ||
    openPath.includes('"') ||
    UNC_OR_DEVICE_RE.test(openPath) ||
    (platform === 'win32' && !WIN_DRIVE_RE.test(openPath))
  ) {
    return {
      ok: false,
      status: 'invalid_path',
      reason: 'unsafe_characters',
      targetPath: inspected.targetPath,
      openedPath: ''
    };
  }

  if (isFileRevealTestEnv(options) && !hasInjectedSpawn) {
    return buildTestModeBlockedResult(inspected.targetPath);
  }

  try {
    let command = '';
    let args = [];
    const spawnOpts = { detached: true, stdio: 'ignore', shell: false, windowsHide: false };

    if (platform === 'win32') {
      command = 'explorer.exe';
      if (revealFile) {
        // explorer.exe 要求 /select,"path" 作为单个参数原样传递，上面已严格阻止路径中出现引号与控制字符
        args = [`/select,"${openPath}"`];
        spawnOpts.windowsVerbatimArguments = true;
      } else {
        args = [openPath];
      }
    } else if (platform === 'darwin') {
      command = 'open';
      args = ['-R', openPath];
    } else {
      command = 'xdg-open';
      const dirToOpen = revealFile ? path.dirname(openPath) : openPath;
      args = [dirToOpen];
    }

    const child = spawnImpl(command, args, spawnOpts);
    const result = {
      ok: true, status: inspected.status, method: 'spawn', command, args,
      targetPath: inspected.targetPath, openedPath: openPath,
      missingTarget: inspected.status === 'parent_opened'
    };
    // Preserve synchronous return for native selections and synchronous adapters.
    if (typeof child?.once !== 'function') {
      child?.unref?.();
      return result;
    }
    return waitForSpawn(child).then(() => result, () => ({
      ok: false, status: 'reveal_failed', reason: 'spawn_failed',
      targetPath: inspected.targetPath, openedPath: ''
    }));
  } catch (err) {
    return {
      ok: false,
      status: 'reveal_failed',
      reason: 'spawn_failed',
      targetPath: inspected.targetPath,
      openedPath: openPath
    };
  }
}

function classifySingleExtension(ext, statObj, platform) {
  if (BLOCKED_BINARY_EXTENSIONS.has(ext)) return 'blocked_binary';
  if (SCRIPT_AS_TEXT_EXTENSIONS.has(ext)) return 'script_as_text';
  if (!ext) {
    if (statObj && typeof statObj.isDirectory === 'function' && statObj.isDirectory()) {
      return 'normal';
    }
    if (platform !== 'win32' && statObj && typeof statObj.mode === 'number' && (statObj.mode & 0o111) !== 0) {
      return 'blocked_binary';
    }
    return 'script_as_text';
  }
  return 'normal';
}

/**
 * 三级严格后缀安全分类：
 * - blocked_binary: 可执行二进制、安装包、快捷方式，禁止默认直接打开
 * - script_as_text: 可运行脚本文本类，强制降级为纯文本编辑器打开
 * - normal: 普通文档/媒体/网页
 * - unc_blocked: 远程 UNC 网络路径，禁止默认打开/外跳（防 NTLM 凭据泄露与远程执行）
 *
 * 对原始路径与 realpathSync 真实目标双方后缀取最严格层级，防符号链接与双后缀/尾部空格点绕过。
 */
function classifyLocalFileOpenPolicy(localPath, fsImpl = fs, options = {}) {
  const platform = options.platform || process.platform;
  const rawPath = String(localPath || '');
  const checked = resolveVerifiedLocalPath(rawPath, fsImpl, platform);
  const realPath = checked.realPath;
  let reason = checked.reason;
  let statObj;
  if (!reason && options.expectedRealPath && realPath !== options.expectedRealPath) reason = 'path_verification_failed';
  if (!reason) {
    try { statObj = fsImpl.statSync(realPath); } catch (err) { reason = localPathFailure(err); }
  }
  if (reason) {
    const uncBlocked = reason === 'unc_path_blocked';
    return { tier: uncBlocked ? 'unc_blocked' : 'unverified', reason, realPath: '',
      ext: '', realExt: '', safeTextFallback: false, isHtml: false, uncBlocked };
  }

  const ext = extractNormalizedExtension(rawPath, platform);
  const realExt = extractNormalizedExtension(realPath, platform);
  const linkTier = classifySingleExtension(ext, statObj, platform);
  const targetTier = classifySingleExtension(realExt, statObj, platform);
  const tier = TIER_SEVERITY[linkTier] >= TIER_SEVERITY[targetTier] ? linkTier : targetTier;
  const isHtml = tier === 'normal' && HTML_EXTENSIONS.has(ext) && HTML_EXTENSIONS.has(realExt);

  return {
    tier,
    ext,
    realExt,
    realPath,
    safeTextFallback: tier === 'script_as_text',
    isDirectory: Boolean(statObj?.isDirectory?.()),
    sizeBytes: Number(statObj?.size || 0),
    isHtml,
    uncBlocked: false
  };
}

function resolveLinuxPlainTextCommand(targetPath, options = {}) {
  const fsImpl = options.fs || fs;
  if (typeof options.plainTextEditor === 'string' && options.plainTextEditor.trim()) {
    return { command: options.plainTextEditor.trim(), args: [targetPath] };
  }
  const execFileSyncImpl = typeof options.execFileSync === 'function' ? options.execFileSync : execFileSync;
  try {
    const desktopId = String(
      execFileSyncImpl('xdg-mime', ['query', 'default', 'text/plain'], {
        encoding: 'utf8',
        timeout: 1500,
        stdio: ['ignore', 'pipe', 'ignore']
      }) || ''
    ).trim();
    if (/^[a-zA-Z0-9._-]+\.desktop$/.test(desktopId)) {
      return { command: 'gtk-launch', args: [desktopId, targetPath] };
    }
  } catch { }
  const editorCandidates = [
    '/usr/bin/gedit',
    '/usr/bin/kate',
    '/usr/bin/mousepad',
    '/usr/bin/xed',
    '/usr/bin/pluma',
    '/usr/bin/featherpad',
    '/usr/bin/leafpad',
    '/usr/bin/code'
  ];
  for (const bin of editorCandidates) {
    try {
      if (fsImpl && typeof fsImpl.existsSync === 'function' && fsImpl.existsSync(bin)) {
        return { command: bin, args: [targetPath] };
      }
    } catch { }
  }
  return null;
}

function waitForSpawn(child) {
  return new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('spawn', () => {
      child.unref?.();
      resolve();
    });
  });
}

async function spawnDetachedSafe(spawnImpl, command, args, extraOpts = {}, guardOptions = null) {
  const isRealSpawn = spawnImpl === spawn || spawnImpl === childProcess.spawn;
  if (isRealSpawn && isFileRevealTestEnv(guardOptions || {})) {
    const err = new Error('Blocked OS process launch in test mode without mock spawn');
    err.code = 'BLOCKED_IN_TEST_MODE';
    throw err;
  }
  const spawnOpts = { detached: true, stdio: 'ignore', shell: false, ...extraOpts };
  const child = spawnImpl(command, args, spawnOpts);
  if (typeof child?.once === 'function') await waitForSpawn(child);
  else child?.unref?.();
  return { command, args, opts: spawnOpts };
}

function encodeFileUriSegment(seg) {
  const raw = String(seg || '');
  if (!raw) return '';
  try {
    return encodeURI(raw)
      .replace(/#/g, '%23')
      .replace(/\?/g, '%3F')
      .replace(/\[/g, '%5B')
      .replace(/\]/g, '%5D');
  } catch {
    return raw
      .replace(/%/g, '%25')
      .replace(/ /g, '%20')
      .replace(/#/g, '%23')
      .replace(/\?/g, '%3F');
  }
}

/**
 * 将裸 Windows 盘符路径（如 C:/Users/... 或 C:\Users\...）或 UNC 路径规范化为标准 file:// URI。
 * 对合法的 file:/// 与 file://host/... 保持严格幂等，同时自动修复大小写 scheme、缺失第三斜杠及反斜杠。
 */
function normalizePathToFileUri(rawPathOrUri, options = {}) {
  if (typeof rawPathOrUri !== 'string') return '';
  const trimmed = rawPathOrUri.trim();
  if (!trimmed || hasUnsafeControlOrBidi(trimmed)) return rawPathOrUri;

  // 1. 已带 file:// 协议：幂等返回，顺带修复大写 scheme、file://C:/ 缺失第三斜杠与路径段反斜杠
  if (/^file:\/\//i.test(trimmed)) {
    const twoSlashWin = /^file:\/\/([A-Za-z]:)([\\/].*)$/i.exec(trimmed);
    if (twoSlashWin) {
      const restFixed = twoSlashWin[2].replace(/\\/g, '/').replace(/ /g, '%20');
      return `file:///${twoSlashWin[1][0].toUpperCase()}:${restFixed}`;
    }
    const qIdx = trimmed.indexOf('?');
    const hIdx = trimmed.indexOf('#');
    let splitIdx = -1;
    if (qIdx >= 0 && hIdx >= 0) splitIdx = Math.min(qIdx, hIdx);
    else if (qIdx >= 0) splitIdx = qIdx;
    else if (hIdx >= 0) splitIdx = hIdx;
    const head = splitIdx >= 0 ? trimmed.slice(0, splitIdx) : trimmed;
    const tail = splitIdx >= 0 ? trimmed.slice(splitIdx) : '';
    let nextHead = head.startsWith('file://') ? head : (`file://${head.slice(7)}`);
    if (nextHead.includes('\\')) nextHead = nextHead.replace(/\\/g, '/');
    if (nextHead.includes(' ')) nextHead = nextHead.replace(/ /g, '%20');
    return `${nextHead}${tail}`;
  }

  let candidate = trimmed;
  let anchor = '';
  if (options.preserveHashAnchor === true) {
    const anchorMatch = /(#L\d+(?:-L?\d+)?)$/i.exec(candidate);
    if (anchorMatch) {
      anchor = anchorMatch[1];
      candidate = candidate.slice(0, -anchor.length);
    }
  }

  // 2. 剥离 Windows 扩展长度本地路径前缀 \\?\C:\... 或 //?/C:/...
  const extLocalMatch = /^(?:\\\\\?\\|\/\/\?\/)([A-Za-z]:[\\/].*)$/.exec(candidate);
  if (extLocalMatch) {
    candidate = extLocalMatch[1];
  }

  // 3. Windows 扩展长度 UNC 路径 \\?\UNC\server\share\...
  const extUncMatch = /^(?:\\\\\?\\|\/\/\?\/)UNC[\\/]([^\\/?#\s]+)[\\/](.*)$/i.exec(candidate);
  if (extUncMatch) {
    const host = extUncMatch[1];
    const rest = extUncMatch[2].replace(/\\/g, '/');
    const encodedRest = rest.split('/').map(encodeFileUriSegment).join('/');
    return `file://${host}/${encodedRest}${anchor}`;
  }

  // 4. 裸 Windows 盘符绝对路径 C:/... 或 C:\...
  if (/^[A-Za-z]:[\\/]/.test(candidate)) {
    const drive = `${candidate[0].toUpperCase()}:`;
    const rest = candidate.slice(2).replace(/\\/g, '/');
    const encodedRest = rest.split('/').map(encodeFileUriSegment).join('/');
    return `file:///${drive}${encodedRest}${anchor}`;
  }

  // 5. 裸 Windows UNC 网络路径 \\server\share\... 或 //server/share/...（排除设备路径 \\.\ 与 \\?\）
  const uncMatch = /^(?:\\\\|\/\/)([^\\/?#\s]+)[\\/](.*)$/.exec(candidate);
  if (uncMatch && uncMatch[1] !== '.' && uncMatch[1] !== '?') {
    const host = uncMatch[1];
    const rest = uncMatch[2].replace(/\\/g, '/');
    const encodedRest = rest.split('/').map(encodeFileUriSegment).join('/');
    return `file://${host}/${encodedRest}${anchor}`;
  }

  // 6. 可选 POSIX 绝对路径转换（默认关闭以免误改非 URI 相对/路由字符串）
  if (options.convertPosixAbsolute === true && candidate.startsWith('/') && !candidate.startsWith('//')) {
    const encoded = candidate.split('/').map(encodeFileUriSegment).join('/');
    return `file://${encoded}${anchor}`;
  }

  return rawPathOrUri;
}

function toSafeLocalFileUrl(realPath, platform = process.platform) {
  const normalized = normalizePathToFileUri(realPath, { convertPosixAbsolute: true });
  if (/^file:\/\//i.test(normalized)) {
    return normalized;
  }
  try {
    if (platform === 'win32' && /^[A-Za-z]:[\\/]/.test(realPath) && process.platform !== 'win32') {
      const encoded = realPath.replace(/\\/g, '/').split('/').map((seg, i) => (i === 0 ? seg : encodeURIComponent(seg))).join('/');
      return `file:///${encoded}`;
    }
    return pathToFileURL(realPath).href;
  } catch {
    const slashPath = String(realPath || '').replace(/\\/g, '/');
    return slashPath.startsWith('/') ? `file://${encodeURI(slashPath)}` : `file:///${encodeURI(slashPath)}`;
  }
}

/**
 * 本地文件安全打开与本地 HTML / 网页外部浏览器打开入口。
 *
 * mode:
 * - 'default': 普通文档默认打开；脚本文本强制纯文本编辑器打开；可执行程序严格拒绝 (executable_blocked)
 * - 'open_with': 唤起系统「打开方式」弹窗（由用户主动承担选择运行器的风险）
 * - 'browser_html': 放行经校验的 http/https 链接或本地 .html/.htm 文件直达系统外部浏览器
 */
async function openLocalFileSafe(rawInput, options = {}) {
  const platform = options.platform || process.platform;
  const fsImpl = options.fs || fs;
  const { spawnImpl, hasInjectedSpawn } = resolveFileRevealSpawn(options);
  const inTestEnv = isFileRevealTestEnv(options);
  const electronShell = options.electronShell || null;
  const rawMode = options.mode;
  let mode = 'default';
  if (rawMode !== undefined && rawMode !== null && rawMode !== '') {
    if (typeof rawMode !== 'string') {
      return {
        ok: false,
        status: 'invalid_mode',
        reason: 'unsupported_mode',
        targetPath: '',
        openedPath: ''
      };
    }
    mode = rawMode.trim().toLowerCase() || 'default';
    if (mode === 'openwith') mode = 'open_with';
  }

  if (mode !== 'default' && mode !== 'open_with' && mode !== 'browser_html') {
    return {
      ok: false,
      status: 'invalid_mode',
      reason: 'unsupported_mode',
      targetPath: '',
      openedPath: ''
    };
  }

  if (typeof rawInput !== 'string') {
    return {
      ok: false,
      status: 'invalid_path',
      reason: 'invalid_input',
      targetPath: '',
      openedPath: ''
    };
  }

  const rawTrimmed = options.literalPath ? rawInput : rawInput.trim();
  if (!rawTrimmed || /[\x00-\x1f\x7f]/.test(rawTrimmed)) {
    return {
      ok: false,
      status: 'invalid_path',
      reason: 'invalid_input',
      targetPath: '',
      openedPath: ''
    };
  }

  // 1) browser_html 模式放行经严格校验的 http/https 外部网页链接（供侧栏网页预览外跳修复）
  if (mode === 'browser_html' && /^https?:\/\//i.test(rawTrimmed)) {
    let parsedUrl = null;
    try { parsedUrl = new URL(rawTrimmed); } catch { }
    if (!parsedUrl || (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') || !parsedUrl.hostname) {
      return {
        ok: false,
        status: 'invalid_url',
        reason: 'unsupported_protocol',
        targetPath: '',
        openedPath: ''
      };
    }
    if (electronShell && typeof electronShell.openExternal === 'function') {
      try {
        await electronShell.openExternal(parsedUrl.href);
        return {
          ok: true,
          status: 'browser_opened',
          mode,
          method: 'electron-shell',
          url: parsedUrl.href,
          targetPath: parsedUrl.href,
          openedPath: parsedUrl.href
        };
      } catch { }
    }
    if (inTestEnv && !hasInjectedSpawn) {
      return buildTestModeBlockedResult(parsedUrl.href, { mode, url: parsedUrl.href });
    }
    try {
      let info;
      if (platform === 'win32') {
        info = await spawnDetachedSafe(spawnImpl, 'rundll32.exe', ['url.dll,FileProtocolHandler', parsedUrl.href], { windowsHide: true }, options);
      } else if (platform === 'darwin') {
        info = await spawnDetachedSafe(spawnImpl, 'open', [parsedUrl.href], {}, options);
      } else {
        info = await spawnDetachedSafe(spawnImpl, 'xdg-open', [parsedUrl.href], {}, options);
      }
      return {
        ok: true,
        status: 'browser_opened',
        mode,
        method: 'spawn',
        command: info.command,
        args: info.args,
        url: parsedUrl.href,
        targetPath: parsedUrl.href,
        openedPath: parsedUrl.href
      };
    } catch (err) {
      return {
        ok: false,
        status: 'open_failed',
        reason: 'spawn_failed',
        targetPath: parsedUrl.href,
        openedPath: ''
      };
    }
  }

  // 2) 在触发任何文件系统 stat 之前先拦截远程 UNC 路径，彻底杜绝 NTLM 凭据外泄
  if (isUncPath(rawTrimmed)) {
    return {
      ok: false,
      status: 'unc_blocked',
      reason: 'unc_path_blocked',
      targetPath: rawTrimmed,
      openedPath: ''
    };
  }

  const parsed = parseLocalFileTarget(rawTrimmed, { platform, literalPath: options.literalPath });
  if (!parsed.ok) {
    if (parsed.reason === 'remote_unc_blocked') {
      return {
        ok: false,
        status: 'unc_blocked',
        reason: 'unc_path_blocked',
        targetPath: rawTrimmed,
        openedPath: ''
      };
    }
    return {
      ok: false,
      status: 'invalid_path',
      reason: parsed.reason,
      targetPath: '',
      openedPath: ''
    };
  }
  const policy = classifyLocalFileOpenPolicy(parsed.localPath, fsImpl, { platform, expectedRealPath: options.expectedRealPath });
  if (policy.reason) return { ...localPathError(policy.reason), policy };
  const isDir = policy.isDirectory;

  // 3) browser_html 模式：仅允许真实存在且双方后缀均为 .html/.htm 的常规本地文件
  if (mode === 'browser_html') {
    if (policy.tier === 'blocked_binary') {
      return {
        ok: false,
        status: 'executable_blocked',
        reason: 'executable_blocked',
        policy,
        targetPath: parsed.localPath,
        openedPath: ''
      };
    }
    if (isDir || !policy.isHtml) {
      return {
        ok: false,
        status: 'not_html_file',
        reason: 'not_html_file',
        policy,
        targetPath: parsed.localPath,
        openedPath: ''
      };
    }
    const fileUrl = toSafeLocalFileUrl(policy.realPath, platform);
    if (electronShell && typeof electronShell.openExternal === 'function') {
      try {
        await electronShell.openExternal(fileUrl);
        return {
          ok: true,
          status: 'browser_opened',
          mode,
          method: 'electron-shell',
          policy,
          url: fileUrl,
          targetPath: parsed.localPath,
          openedPath: policy.realPath
        };
      } catch { }
    }
    if (electronShell && typeof electronShell.openPath === 'function') {
      try {
        const errMsg = await electronShell.openPath(policy.realPath);
        if (!errMsg) {
          return {
            ok: true,
            status: 'browser_opened',
            mode,
            method: 'electron-shell-path',
            policy,
            url: fileUrl,
            targetPath: parsed.localPath,
            openedPath: policy.realPath
          };
        }
      } catch { }
    }
    if (inTestEnv && !hasInjectedSpawn) {
      return buildTestModeBlockedResult(parsed.localPath, { mode, policy, url: fileUrl });
    }
    try {
      let info;
      if (platform === 'win32') {
        info = await spawnDetachedSafe(spawnImpl, 'rundll32.exe', ['url.dll,FileProtocolHandler', fileUrl], { windowsHide: true }, options);
      } else if (platform === 'darwin') {
        info = await spawnDetachedSafe(spawnImpl, 'open', [fileUrl], {}, options);
      } else {
        info = await spawnDetachedSafe(spawnImpl, 'xdg-open', [fileUrl], {}, options);
      }
      return {
        ok: true,
        status: 'browser_opened',
        mode,
        method: 'spawn',
        command: info.command,
        args: info.args,
        policy,
        url: fileUrl,
        targetPath: parsed.localPath,
        openedPath: policy.realPath
      };
    } catch (err) {
      return {
        ok: false,
        status: 'open_failed',
        reason: 'spawn_failed',
        policy,
        targetPath: parsed.localPath,
        openedPath: ''
      };
    }
  }

  // 4) open_with 模式：保留系统「打开方式」弹窗，由用户显式自担选择运行器的风险
  if (mode === 'open_with') {
    if (isDir && (platform === 'win32' || policy.tier !== 'blocked_binary')) {
      return {
        ok: false,
        status: 'directory_unsupported',
        reason: 'directory_unsupported',
        policy,
        targetPath: parsed.localPath,
        openedPath: ''
      };
    }
    if (platform === 'win32') {
      if (inTestEnv && !hasInjectedSpawn) {
        return buildTestModeBlockedResult(parsed.localPath, { mode, policy });
      }
      try {
        // OpenAs_RunDLL parses raw lpszCmdLine after the entrypoint; passing quotes breaks paths containing spaces
        const info = await spawnDetachedSafe(spawnImpl, 'rundll32.exe', ['shell32.dll,OpenAs_RunDLL', policy.realPath], { windowsVerbatimArguments: true }, options);
        return {
          ok: true,
          status: 'open_with_invoked',
          mode,
          method: 'spawn',
          command: info.command,
          args: info.args,
          policy,
          targetPath: parsed.localPath,
          openedPath: policy.realPath
        };
      } catch (err) {
        return {
          ok: false,
          status: 'open_failed',
          reason: 'spawn_failed',
          policy,
          targetPath: parsed.localPath,
          openedPath: ''
        };
      }
    }
    // macOS / Linux 无标准命令行「打开方式」系统弹窗，安全回退为文件管理器定位选中（绝不直接执行）
    const revealRes = await revealLocalFileInManager(policy.realPath, {
      platform,
      literalPath: true,
      expectedRealPath: policy.realPath,
      fs: fsImpl,
      ...(hasInjectedSpawn ? { spawnProcess: spawnImpl } : {}),
      ...(options.env ? { env: options.env } : {}),
      electronShell
    });
    return {
      ...revealRes,
      status: revealRes.ok ? 'revealed_for_open_with' : revealRes.status,
      mode,
      policy
    };
  }

  // 5) default 模式：严格按三级后缀策略执行
  if (policy.tier === 'blocked_binary') {
    return {
      ok: false,
      status: 'executable_blocked',
      reason: 'executable_blocked',
      policy,
      targetPath: parsed.localPath,
      openedPath: ''
    };
  }

  if (isDir) {
    const dirRes = await revealLocalFileInManager(policy.realPath, {
      platform,
      literalPath: true,
      expectedRealPath: policy.realPath,
      fs: fsImpl,
      ...(hasInjectedSpawn ? { spawnProcess: spawnImpl } : {}),
      ...(options.env ? { env: options.env } : {}),
      electronShell
    });
    return { ...dirRes, mode, policy };
  }

  if (policy.tier === 'script_as_text') {
    if (inTestEnv && !hasInjectedSpawn) {
      return buildTestModeBlockedResult(parsed.localPath, { mode, policy });
    }
    try {
      let info = null;
      if (platform === 'win32') {
        const editorCmd = (typeof options.plainTextEditor === 'string' && options.plainTextEditor.trim())
          ? options.plainTextEditor.trim()
          : 'notepad.exe';
        info = await spawnDetachedSafe(spawnImpl, editorCmd, [policy.realPath], {}, options);
      } else if (platform === 'darwin') {
        info = await spawnDetachedSafe(spawnImpl, 'open', ['-t', policy.realPath], {}, options);
      } else {
        const linuxCmd = resolveLinuxPlainTextCommand(policy.realPath, options);
        if (!linuxCmd) {
          return {
            ok: false,
            status: 'plain_text_editor_unavailable',
            reason: 'plain_text_editor_unavailable',
            policy,
            targetPath: parsed.localPath,
            openedPath: ''
          };
        }
        info = await spawnDetachedSafe(spawnImpl, linuxCmd.command, linuxCmd.args, {}, options);
      }
      return {
        ok: true,
        status: 'opened_as_text',
        mode,
        method: 'spawn',
        command: info.command,
        args: info.args,
        policy,
        targetPath: parsed.localPath,
        openedPath: policy.realPath
      };
    } catch (err) {
      return {
        ok: false,
        status: 'open_failed',
        reason: 'spawn_failed',
        policy,
        targetPath: parsed.localPath,
        openedPath: ''
      };
    }
  }

  // Tier 3 普通文档/媒体/网页
  if (electronShell && typeof electronShell.openPath === 'function') {
    try {
      const errMsg = await electronShell.openPath(policy.realPath);
      if (!errMsg) {
        return {
          ok: true,
          status: 'file_opened',
          mode,
          method: 'electron-shell',
          policy,
          targetPath: parsed.localPath,
          openedPath: policy.realPath
        };
      }
    } catch { }
  }

  if (inTestEnv && !hasInjectedSpawn) {
    return buildTestModeBlockedResult(parsed.localPath, { mode, policy });
  }

  try {
    let info;
    if (platform === 'win32') {
      info = await spawnDetachedSafe(spawnImpl, 'rundll32.exe', ['url.dll,FileProtocolHandler', policy.realPath], { windowsHide: true, windowsVerbatimArguments: true }, options);
    } else if (platform === 'darwin') {
      info = await spawnDetachedSafe(spawnImpl, 'open', [policy.realPath], {}, options);
    } else {
      info = await spawnDetachedSafe(spawnImpl, 'xdg-open', [policy.realPath], {}, options);
    }
    return {
      ok: true,
      status: 'file_opened',
      mode,
      method: 'spawn',
      command: info.command,
      args: info.args,
      policy,
      targetPath: parsed.localPath,
      openedPath: policy.realPath
    };
  } catch (err) {
    return {
      ok: false,
      status: 'open_failed',
      reason: 'spawn_failed',
      policy,
      targetPath: parsed.localPath,
      openedPath: ''
    };
  }
}

/**
 * 本地 HTML 防卡死快速采样探针：
 * 仅做 stat 与头部固定窗口（默认 256 KB）字节扫描，绝不整文件读入内存。
 */
function probeLocalHtmlRisk(rawInput, options = {}) {
  const platform = options.platform || process.platform;
  const fsImpl = options.fs || fs;
  const maxSizeBytes = Math.max(1024, Number(options.maxSizeBytes) || DEFAULT_HTML_MAX_SIZE_BYTES);
  const maxLineThreshold = Math.max(512, Number(options.maxLineBytes) || DEFAULT_HTML_MAX_LINE_BYTES);
  const sampleBytes = Math.max(4096, Math.min(1024 * 1024, Number(options.sampleBytes) || DEFAULT_HTML_SAMPLE_BYTES));

  if (typeof rawInput !== 'string') {
    return { ok: false, isHtml: false, risky: false, reason: 'invalid_input', sizeBytes: 0, maxLineBytes: 0 };
  }

  const rawTrimmed = options.literalPath ? rawInput : rawInput.trim();
  if (!rawTrimmed || /[\x00-\x1f\x7f]/.test(rawTrimmed)) {
    return { ok: false, isHtml: false, risky: false, reason: 'invalid_input', sizeBytes: 0, maxLineBytes: 0 };
  }
  if (isUncPath(rawTrimmed)) {
    return { ok: false, isHtml: false, risky: false, reason: 'unc_path_blocked', sizeBytes: 0, maxLineBytes: 0 };
  }

  const parsed = parseLocalFileTarget(rawTrimmed, { platform, literalPath: options.literalPath });
  if (!parsed.ok) {
    const reason = parsed.reason === 'remote_unc_blocked' ? 'unc_path_blocked' : parsed.reason;
    return { ok: false, isHtml: false, risky: false, reason, sizeBytes: 0, maxLineBytes: 0 };
  }
  const policy = classifyLocalFileOpenPolicy(parsed.localPath, fsImpl, { platform });
  if (policy.reason) {
    return { ok: false, isHtml: false, risky: false, reason: policy.reason, sizeBytes: 0, maxLineBytes: 0 };
  }
  const sizeBytes = policy.sizeBytes;
  if (policy.isDirectory) {
    return { ok: true, isHtml: false, risky: false, reason: 'is_directory', sizeBytes: 0, maxLineBytes: 0 };
  }

  if (!policy.isHtml) {
    return {
      ok: true,
      isHtml: false,
      risky: false,
      reason: 'not_html',
      sizeBytes,
      maxLineBytes: 0,
      localPath: parsed.localPath,
      realPath: policy.realPath
    };
  }

  let maxLineBytes = 0;
  let fd = null;
  try {
    const bytesToRead = Math.min(sizeBytes, sampleBytes);
    if (bytesToRead > 0 && typeof fsImpl.openSync === 'function' && typeof fsImpl.readSync === 'function') {
      const buf = Buffer.allocUnsafe(bytesToRead);
      fd = fsImpl.openSync(policy.realPath, 'r');
      const bytesRead = fsImpl.readSync(fd, buf, 0, bytesToRead, 0);
      let currentLine = 0;
      for (let i = 0; i < bytesRead; i++) {
        const b = buf[i];
        if (b === 0x0a || b === 0x0d) {
          if (currentLine > maxLineBytes) maxLineBytes = currentLine;
          currentLine = 0;
        } else {
          currentLine++;
        }
      }
      if (currentLine > maxLineBytes) maxLineBytes = currentLine;
    }
  } catch {
    // 头部采样失败时仍保留基于文件体积的判断，不抛异常中断
  } finally {
    if (fd != null && typeof fsImpl.closeSync === 'function') {
      try { fsImpl.closeSync(fd); } catch { }
    }
  }

  const reasons = [];
  if (sizeBytes > maxSizeBytes) reasons.push('large_file');
  if (maxLineBytes > maxLineThreshold) reasons.push('long_line');

  return {
    ok: true,
    isHtml: true,
    risky: reasons.length > 0,
    reasons,
    sizeBytes,
    maxLineBytes,
    localPath: parsed.localPath,
    realPath: policy.realPath
  };
}

// All renderer transports use this projection. Never forward OS messages,
// real paths, URLs, commands, arguments or arbitrary fields from adapters.
const PUBLIC_FILE_CODES = new Set([
  'file_opened', 'browser_opened', 'opened_as_text', 'opened_in_editor', 'opened',
  'open_with_invoked', 'revealed_for_open_with', 'file_revealed', 'directory_opened', 'parent_opened',
  'invalid_path', 'invalid_input', 'unsafe_characters', 'not_absolute_path', 'invalid_mode', 'unsupported_mode',
  'invalid_url', 'unsupported_protocol', 'executable_blocked', 'unc_blocked', 'unc_path_blocked', 'remote_unc_blocked',
  'path_verification_failed', 'permission_denied', 'not_found', 'path_not_found', 'file_not_found', 'path_too_long',
  'directory_unsupported', 'not_html_file', 'not_html', 'is_directory', 'plain_text_editor_unavailable',
  'spawn_failed', 'blocked_in_test_mode', 'BLOCKED_IN_TEST_MODE', 'unknown_item_id', 'unsupported_extension', 'outside_scan_root', 'read_failed',
  'open_failed', 'reveal_failed', 'probe_failed', 'editor_unavailable'
]);

function publicFileResult(result, failure = 'open_failed') {
  const ok = result?.ok === true;
  const out = { ok };
  const status = PUBLIC_FILE_CODES.has(result?.status) ? result.status : '';
  const code = PUBLIC_FILE_CODES.has(result?.errorCode) ? result.errorCode : '';
  if (status || !ok) out.status = status || code || failure;
  if (!ok) out.errorCode = code || (status === 'not_found' ? 'file_not_found' : status || failure);
  if (PUBLIC_FILE_CODES.has(result?.reason)) out.reason = result.reason;
  else if (!ok) out.reason = out.errorCode;
  if (result?.blockedInTestMode === true) out.blockedInTestMode = true;
  if (['default', 'open_with', 'browser_html'].includes(result?.mode)) out.mode = result.mode;
  const tier = result?.tier || result?.policy?.tier;
  if (typeof tier === 'string' && Object.hasOwn(TIER_SEVERITY, tier)) out.tier = tier;
  for (const key of ['openedInEditor', 'missingTarget', 'isHtml', 'risky']) {
    if (typeof result?.[key] === 'boolean') out[key] = result[key];
  }
  if (failure === 'open_failed') out.openedAsText = ok && (status === 'opened_as_text' || result?.openedAsText === true);
  for (const key of ['sizeBytes', 'maxLineBytes']) {
    if (Number.isSafeInteger(result?.[key]) && result[key] >= 0) out[key] = result[key];
  }
  if (Array.isArray(result?.reasons)) out.reasons = result.reasons.filter(x => x === 'large_file' || x === 'long_line');
  if (typeof result?.itemId === 'string' && /^ctxfile_[0-9a-f]{16}$/i.test(result.itemId)) out.itemId = result.itemId;
  return out;
}

async function runPublicFileAction(action, failure = 'open_failed') {
  try { return publicFileResult(await action(), failure); }
  catch { return publicFileResult(null, failure); }
}

module.exports = {
  publicFileResult,
  runPublicFileAction,
  BLOCKED_BINARY_EXTENSIONS,
  SCRIPT_AS_TEXT_EXTENSIONS,
  HTML_EXTENSIONS,
  DEFAULT_HTML_MAX_SIZE_BYTES,
  DEFAULT_HTML_MAX_LINE_BYTES,
  isUncPath,
  normalizePathToFileUri,
  normalizeWinPathForCompare,
  sameLocalPath,
  resolveLocalPathSafe,
  checkLocalPathChain,
  resolveVerifiedLocalPath,
  extractNormalizedExtension,
  parseLocalFileTarget,
  inspectRevealTarget,
  revealLocalFileInManager,
  classifyLocalFileOpenPolicy,
  openLocalFileSafe,
  probeLocalHtmlRisk
};
