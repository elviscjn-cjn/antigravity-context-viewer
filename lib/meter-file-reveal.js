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
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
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
const TRAILING_LINE_COL_RE = /(?::L?\d+(?::\d+)?(?:-L?\d+(?::\d+)?)?|(?<=\S)\(\d+(?:,\s*\d+){0,3}\))$/i;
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
  '.vb', '.vba', '.vbs', '.vbe', '.js', '.jse', '.mjs', '.cjs', '.ts', '.mts', '.cts', '.tsx', '.jsx',
  '.wsf', '.wsh', '.hta', '.sct', '.wsc',
  '.reg', '.inf', '.sh', '.bash', '.zsh', '.fish', '.command', '.tool', '.csh', '.ksh',
  '.py', '.pyw', '.rb', '.pl', '.php', '.lua', '.awk', '.applescript'
]));

const HTML_EXTENSIONS = Object.freeze(new Set(['.html', '.htm']));

const SNIPPET_ACTIVE_DATA_AS_TEXT_EXTENSIONS = Object.freeze(new Set([
  '.xml', '.xsl', '.xslt', '.csv'
]));

const CODE_SNIPPET_LANGUAGE_TO_EXT = Object.freeze({
  javascript: 'js',
  js: 'js',
  mjs: 'mjs',
  cjs: 'cjs',
  jsx: 'jsx',
  typescript: 'ts',
  ts: 'ts',
  tsx: 'tsx',
  python: 'py',
  py: 'py',
  rust: 'rs',
  rs: 'rs',
  json: 'json',
  jsonc: 'jsonc',
  shell: 'sh',
  bash: 'sh',
  sh: 'sh',
  zsh: 'sh',
  fish: 'fish',
  powershell: 'ps1',
  pwsh: 'ps1',
  ps1: 'ps1',
  batch: 'bat',
  bat: 'bat',
  cmd: 'cmd',
  vbscript: 'vbs',
  vbs: 'vbs',
  markdown: 'md',
  md: 'md',
  html: 'html',
  htm: 'htm',
  css: 'css',
  scss: 'scss',
  less: 'less',
  sql: 'sql',
  yaml: 'yml',
  yml: 'yml',
  toml: 'toml',
  go: 'go',
  golang: 'go',
  java: 'java',
  kotlin: 'kt',
  kt: 'kt',
  c: 'c',
  cpp: 'cpp',
  'c++': 'cpp',
  cxx: 'cpp',
  csharp: 'cs',
  'c#': 'cs',
  cs: 'cs',
  ruby: 'rb',
  rb: 'rb',
  php: 'php',
  lua: 'lua',
  perl: 'pl',
  xml: 'xml',
  svg: 'svg',
  diff: 'diff',
  patch: 'patch',
  ini: 'ini',
  plaintext: 'txt',
  text: 'txt',
  txt: 'txt'
});

const SAFE_CODE_SNIPPET_EXTENSIONS = Object.freeze(new Set([
  '.txt', '.md', '.markdown', '.rst', '.adoc', '.tex', '.log',
  '.json', '.jsonc', '.json5', '.yaml', '.yml', '.toml', '.ini', '.cfg', '.conf', '.properties', '.env',
  '.xml', '.xsl', '.xslt', '.xsd', '.plist', '.html', '.htm', '.svg',
  '.css', '.scss', '.sass', '.less', '.styl',
  '.sql', '.graphql', '.gql', '.prisma', '.proto',
  '.ts', '.tsx', '.mts', '.cts', '.jsx', '.vue', '.svelte', '.astro',
  '.rs', '.go', '.java', '.kt', '.kts', '.scala', '.groovy', '.gradle',
  '.c', '.h', '.cpp', '.cc', '.cxx', '.hpp', '.hh', '.hxx',
  '.cs', '.fs', '.fsx', '.swift', '.m', '.mm', '.dart', '.zig', '.nim',
  '.ex', '.exs', '.erl', '.hrl', '.hs', '.ml', '.mli', '.clj', '.cljs', '.cljc', '.lisp', '.scm',
  '.r', '.jl', '.f', '.f90', '.f95', '.cob', '.pas', '.d', '.v', '.sv', '.vhdl',
  '.cmake', '.mk', '.make', '.dockerfile', '.tf', '.tfvars', '.hcl', '.nix',
  '.diff', '.patch', '.csv', '.tsv', '.mmd', '.mermaid', '.dot', '.plantuml', '.puml',
  '.asm', '.s', '.wat', '.glsl', '.hlsl', '.wgsl'
]));

const DEFAULT_SNIPPET_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const DEFAULT_SNIPPET_MAX_FILES = 50;
const DEFAULT_SNIPPET_MAX_BYTES = 2 * 1024 * 1024;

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

function realpathNative(p, fsImpl = fs, platform = process.platform) {
  let out = typeof fsImpl.realpathSync?.native === 'function'
    ? fsImpl.realpathSync.native(p)
    : fsImpl.realpathSync(p);
  if (platform === 'win32' && typeof out === 'string' && /^\\\\\?\\[A-Za-z]:[\\/]/.test(out)) {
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
  base = base.replace(/[\s.]+$/g, '');
  if (!base) return '';
  const dotIdx = base.lastIndexOf('.');
  if (dotIdx <= 0) return '';
  return base.slice(dotIdx).toLowerCase();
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

function inspectRevealTarget(localPath, fsImpl = fs, platform = process.platform) {
  const pathMod = platform === 'win32' ? path.win32 : path.posix;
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

function isFileRevealTestEnv(options = {}) {
  const envObj = (options && options.env) || process.env;
  return String(envObj?.AG_METER_TEST_MODE || '').trim() === '1' || Boolean(envObj?.NODE_TEST_CONTEXT);
}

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
  if (!rawTrimmed || hasUnsafeControlOrBidi(rawTrimmed)) {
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
  } else if (options.expectedRealPath && !sameLocalPath(checked.realPath, options.expectedRealPath, platform)) {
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
  const revealFile = inspected.status === 'file_revealed' || platform === 'darwin';

  const fallbackRevealViaSpawn = () => {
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
      const pathMod = platform === 'win32' ? path.win32 : path.posix;
      let command = '';
      let args = [];
      const spawnOpts = { detached: true, stdio: 'ignore', shell: false, windowsHide: false };

      if (platform === 'win32') {
        command = 'explorer.exe';
        if (revealFile) {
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
        const dirToOpen = revealFile ? pathMod.dirname(openPath) : openPath;
        args = [dirToOpen];
      }

      const child = spawnImpl(command, args, spawnOpts);
      const result = {
        ok: true, status: inspected.status, method: 'spawn', command, args,
        targetPath: inspected.targetPath, openedPath: openPath,
        missingTarget: inspected.status === 'parent_opened'
      };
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
        openedPath: ''
      };
    }
  };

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
          return fallbackRevealViaSpawn();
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

  return fallbackRevealViaSpawn();
}

async function revealLocalFileInManagerAsync(rawInput, options = {}) {
  return await revealLocalFileInManager(rawInput, options);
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

function classifyLocalFileOpenPolicy(localPath, fsImpl = fs, options = {}) {
  const platform = options.platform || process.platform;
  const rawPath = String(localPath || '');
  const checked = resolveVerifiedLocalPath(rawPath, fsImpl, platform);
  const realPath = checked.realPath;
  let reason = checked.reason;
  let statObj;
  if (!reason && options.expectedRealPath && !sameLocalPath(realPath, options.expectedRealPath, platform)) reason = 'path_verification_failed';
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

function normalizePathToFileUri(rawPathOrUri, options = {}) {
  if (typeof rawPathOrUri !== 'string') return '';
  const trimmed = rawPathOrUri.trim();
  if (!trimmed || hasUnsafeControlOrBidi(trimmed)) return rawPathOrUri;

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

  const extLocalMatch = /^(?:\\\\\?\\|\/\/\?\/)([A-Za-z]:[\\/].*)$/.exec(candidate);
  if (extLocalMatch) {
    candidate = extLocalMatch[1];
  }

  const extUncMatch = /^(?:\\\\\?\\|\/\/\?\/)UNC[\\/]([^\\/?#\s]+)[\\/](.*)$/i.exec(candidate);
  if (extUncMatch) {
    const host = extUncMatch[1];
    const rest = extUncMatch[2].replace(/\\/g, '/');
    const encodedRest = rest.split('/').map(encodeFileUriSegment).join('/');
    return `file://${host}/${encodedRest}${anchor}`;
  }

  if (/^[A-Za-z]:[\\/]/.test(candidate)) {
    const drive = `${candidate[0].toUpperCase()}:`;
    const rest = candidate.slice(2).replace(/\\/g, '/');
    const encodedRest = rest.split('/').map(encodeFileUriSegment).join('/');
    return `file:///${drive}${encodedRest}${anchor}`;
  }

  const uncMatch = /^(?:\\\\|\/\/)([^\\/?#\s]+)[\\/](.*)$/.exec(candidate);
  if (uncMatch && uncMatch[1] !== '.' && uncMatch[1] !== '?') {
    const host = uncMatch[1];
    const rest = uncMatch[2].replace(/\\/g, '/');
    const encodedRest = rest.split('/').map(encodeFileUriSegment).join('/');
    return `file://${host}/${encodedRest}${anchor}`;
  }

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
  if (!rawTrimmed || hasUnsafeControlOrBidi(rawTrimmed)) {
    return {
      ok: false,
      status: 'invalid_path',
      reason: 'invalid_input',
      targetPath: '',
      openedPath: ''
    };
  }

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
    if (parsedUrl.username || parsedUrl.password) {
      return {
        ok: false,
        status: 'invalid_url',
        reason: 'unsafe_characters',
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
    const revealRes = await revealLocalFileInManagerAsync(policy.realPath, {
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
    const dirRes = await revealLocalFileInManagerAsync(policy.realPath, {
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

  const treatAsPlainText = options.preferPlainText === true
    || policy.tier === 'script_as_text'
    || (options.preferPlainTextForHtml === true && (policy.isHtml || policy.ext === '.svg' || policy.realExt === '.svg'))
    || (options.preferPlainTextForActiveData === true && (
      SNIPPET_ACTIVE_DATA_AS_TEXT_EXTENSIONS.has(policy.ext)
      || SNIPPET_ACTIVE_DATA_AS_TEXT_EXTENSIONS.has(policy.realExt)
    ));

  if (treatAsPlainText) {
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
  if (!rawTrimmed || hasUnsafeControlOrBidi(rawTrimmed)) {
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

function sanitizeCodeSnippetExtension(rawExtOrLang) {
  const raw = String(rawExtOrLang == null ? '' : rawExtOrLang).trim().toLowerCase();
  if (!raw || hasUnsafeControlOrBidi(raw)) {
    return { ext: 'txt', downgraded: raw.length > 0, isScript: false, reason: 'empty_or_unsafe' };
  }
  const withoutLangPrefix = raw.replace(/^(?:language|lang)-/, '');
  const baseSegment = withoutLangPrefix.split(/[\\/]/).pop() || '';
  if (Object.prototype.hasOwnProperty.call(CODE_SNIPPET_LANGUAGE_TO_EXT, baseSegment)) {
    const mapped = CODE_SNIPPET_LANGUAGE_TO_EXT[baseSegment];
    const dotMapped = `.${mapped}`;
    if (BLOCKED_BINARY_EXTENSIONS.has(dotMapped)) {
      return { ext: 'txt', downgraded: true, isScript: false, reason: 'blocked_binary_extension' };
    }
    return {
      ext: mapped,
      downgraded: false,
      isScript: SCRIPT_AS_TEXT_EXTENSIONS.has(dotMapped),
      reason: SCRIPT_AS_TEXT_EXTENSIONS.has(dotMapped) ? 'script_as_text' : 'safe_extension'
    };
  }

  const trimmedDots = baseSegment.replace(/^\.+|\.+$/g, '');
  const lastSegment = trimmedDots.includes('.') ? trimmedDots.split('.').pop() : trimmedDots;
  if (Object.prototype.hasOwnProperty.call(CODE_SNIPPET_LANGUAGE_TO_EXT, lastSegment)) {
    const mapped = CODE_SNIPPET_LANGUAGE_TO_EXT[lastSegment];
    const dotMapped = `.${mapped}`;
    if (BLOCKED_BINARY_EXTENSIONS.has(dotMapped)) {
      return { ext: 'txt', downgraded: true, isScript: false, reason: 'blocked_binary_extension' };
    }
    return {
      ext: mapped,
      downgraded: trimmedDots.includes('.'),
      isScript: SCRIPT_AS_TEXT_EXTENSIONS.has(dotMapped),
      reason: SCRIPT_AS_TEXT_EXTENSIONS.has(dotMapped) ? 'script_as_text' : 'safe_extension'
    };
  }

  const clean = String(lastSegment || '').replace(/[^a-z0-9]/g, '').slice(0, 12);
  if (!clean) {
    return { ext: 'txt', downgraded: true, isScript: false, reason: 'invalid_extension' };
  }
  const dotExt = `.${clean}`;
  if (BLOCKED_BINARY_EXTENSIONS.has(dotExt)) {
    return { ext: 'txt', downgraded: true, isScript: false, reason: 'blocked_binary_extension' };
  }
  if (SCRIPT_AS_TEXT_EXTENSIONS.has(dotExt)) {
    return { ext: clean, downgraded: false, isScript: true, reason: 'script_as_text' };
  }
  if (SAFE_CODE_SNIPPET_EXTENSIONS.has(dotExt)) {
    return { ext: clean, downgraded: false, isScript: false, reason: 'safe_extension' };
  }
  return { ext: 'txt', downgraded: true, isScript: false, reason: 'unknown_extension' };
}

function cleanupCodeSnippetDir(snippetDir, options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const fsImpl = opts.fs || fs;
  const platform = opts.platform || process.platform;
  const maxAgeMs = Number(opts.maxAgeMs) > 0 ? Number(opts.maxAgeMs) : DEFAULT_SNIPPET_MAX_AGE_MS;
  const maxFiles = Number(opts.maxFiles) > 0 ? Math.floor(Number(opts.maxFiles)) : DEFAULT_SNIPPET_MAX_FILES;
  const nowMs = typeof opts.now === 'function'
    ? Number(opts.now())
    : (Number.isFinite(Number(opts.nowMs)) ? Number(opts.nowMs) : Date.now());
  const keepResolved = opts.keepFilePath ? path.resolve(String(opts.keepFilePath)) : '';
  const isKeepFile = (candidatePath) => Boolean(keepResolved && sameLocalPath(candidatePath, keepResolved, platform));
  let removedCount = 0;
  const entries = [];
  try {
    const names = fsImpl.readdirSync(snippetDir);
    for (const name of names) {
      if (!name || name === '.' || name === '..') continue;
      const fullPath = path.join(snippetDir, name);
      const resolvedFull = path.resolve(fullPath);
      try {
        const st = typeof fsImpl.lstatSync === 'function' ? fsImpl.lstatSync(fullPath) : fsImpl.statSync(fullPath);
        if (!st || (typeof st.isSymbolicLink === 'function' && st.isSymbolicLink())) continue;
        if (typeof st.isFile === 'function' && !st.isFile()) continue;
        const mtimeMs = Number.isFinite(Number(st.mtimeMs)) ? Number(st.mtimeMs) : 0;
        if (!isKeepFile(resolvedFull) && nowMs - mtimeMs > maxAgeMs) {
          try {
            fsImpl.unlinkSync(fullPath);
            removedCount += 1;
          } catch { }
          continue;
        }
        entries.push({ fullPath, resolvedFull, mtimeMs });
      } catch { }
    }
    if (entries.length > maxFiles) {
      entries.sort((a, b) => a.mtimeMs - b.mtimeMs);
      let remaining = entries.length;
      for (const item of entries) {
        if (remaining <= maxFiles) break;
        if (isKeepFile(item.resolvedFull)) continue;
        try {
          fsImpl.unlinkSync(item.fullPath);
          removedCount += 1;
          remaining -= 1;
        } catch { }
      }
      return { ok: true, removedCount, remainingCount: remaining };
    }
    return { ok: true, removedCount, remainingCount: entries.length };
  } catch {
    return { ok: false, removedCount, remainingCount: entries.length };
  }
}

function resolveConfiguredSnippetIdeCommand(options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const rawIde = typeof opts.ideCommand === 'string' ? opts.ideCommand.trim() : '';
  if (!rawIde || hasUnsafeControlOrBidi(rawIde)) return null;
  const fsImpl = opts.fs || fs;
  const platform = opts.platform || process.platform;
  const hasSep = rawIde.includes('/') || rawIde.includes('\\') || WIN_DRIVE_RE.test(rawIde);
  if (hasSep) {
    if (isUncPath(rawIde)) return null;
    try {
      if (typeof fsImpl.existsSync === 'function' && !fsImpl.existsSync(rawIde)) return null;
      if (typeof fsImpl.statSync === 'function') {
        const st = fsImpl.statSync(rawIde);
        if (!st || (typeof st.isDirectory === 'function' && st.isDirectory())) return null;
      }
    } catch {
      return null;
    }
    const ext = extractNormalizedExtension(rawIde, platform);
    if (SCRIPT_AS_TEXT_EXTENSIONS.has(ext)) return null;
  }
  const extraArgs = Array.isArray(opts.ideArgs)
    ? opts.ideArgs.filter((a) => typeof a === 'string' && !hasUnsafeControlOrBidi(a))
    : [];
  return { command: rawIde, extraArgs };
}

async function openCodeSnippetSafe(payload = {}, options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const codeContent = typeof payload?.content === 'string'
    ? payload.content
    : (typeof payload?.code === 'string' ? payload.code : '');
  const maxBytes = Number(opts.maxBytes) > 0 ? Number(opts.maxBytes) : DEFAULT_SNIPPET_MAX_BYTES;
  if (!codeContent || !codeContent.trim() || Buffer.byteLength(codeContent, 'utf8') > maxBytes) {
    return { ok: false, error: 'invalid_or_oversized_snippet' };
  }
  const fsImpl = opts.fs || fs;
  const platform = opts.platform || process.platform;
  const rawExtHint = (typeof payload?.ext === 'string' && payload.ext.trim())
    ? payload.ext
    : ((typeof payload?.language === 'string' && payload.language.trim()) ? payload.language : 'txt');
  const extInfo = sanitizeCodeSnippetExtension(rawExtHint);
  const snippetDir = opts.snippetDir && String(opts.snippetDir).trim()
    ? path.resolve(String(opts.snippetDir))
    : path.join(os.tmpdir(), 'acv-code-snippets');
  const stamp = typeof opts.now === 'function' ? Number(opts.now()) : Date.now();
  let customSafeBase = '';
  if (typeof opts.fileName === 'string' && opts.fileName.trim()) {
    const rawBase = path.basename(opts.fileName.trim(), path.extname(opts.fileName.trim()));
    let safeBase = rawBase.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'snippet';
    if (/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(safeBase) || /^\.+$/.test(safeBase)) {
      safeBase = `snippet-${safeBase.replace(/^\.+$/, 'file')}`;
    }
    customSafeBase = safeBase;
  }
  const buildRandomSnippetFileName = () => {
    const randSuffix = crypto.randomBytes(8).toString('hex');
    if (customSafeBase) {
      return `${customSafeBase}-${randSuffix}.${extInfo.ext}`;
    }
    return `snippet-${stamp}-${randSuffix}.${extInfo.ext}`;
  };
  let fileName = '';
  let snippetPath = '';

  const customSpawn = typeof opts.spawnProcess === 'function'
    ? opts.spawnProcess
    : (typeof opts.spawn === 'function' ? opts.spawn : (typeof opts.spawnImpl === 'function' ? opts.spawnImpl : null));
  const { spawnImpl, hasInjectedSpawn } = resolveFileRevealSpawn({ spawnProcess: customSpawn });
  const customOpenInIde = typeof opts.openInIde === 'function' ? opts.openInIde : null;
  const envBlocked = isFileRevealTestEnv(opts) && !hasInjectedSpawn && !customOpenInIde;

  const inspectLstatIfExists = (targetPath) => {
    if (typeof fsImpl.lstatSync !== 'function') return null;
    try {
      return fsImpl.lstatSync(targetPath);
    } catch (err) {
      if (err && err.code === 'ENOENT') return null;
      throw err;
    }
  };

  try {
    const existingDirStat = inspectLstatIfExists(snippetDir);
    if (existingDirStat) {
      if (typeof existingDirStat.isSymbolicLink === 'function' && existingDirStat.isSymbolicLink()) {
        return { ok: false, error: 'symlink_blocked', reason: 'symlink_detected' };
      }
      if (typeof existingDirStat.isDirectory === 'function' && !existingDirStat.isDirectory()) {
        return { ok: false, error: 'snippet_write_failed', reason: 'not_a_directory' };
      }
    }
    fsImpl.mkdirSync(snippetDir, { recursive: true, mode: 0o700 });
    const createdDirStat = inspectLstatIfExists(snippetDir);
    if (createdDirStat) {
      if (typeof createdDirStat.isSymbolicLink === 'function' && createdDirStat.isSymbolicLink()) {
        return { ok: false, error: 'symlink_blocked', reason: 'symlink_detected' };
      }
      if (typeof createdDirStat.isDirectory === 'function' && !createdDirStat.isDirectory()) {
        return { ok: false, error: 'snippet_write_failed', reason: 'not_a_directory' };
      }
    }
    if (typeof fsImpl.chmodSync === 'function') {
      try { fsImpl.chmodSync(snippetDir, 0o700); } catch { }
    }
    if (customSafeBase) {
      const requestedDirectPath = path.join(snippetDir, `${customSafeBase}.${extInfo.ext}`);
      const directStat = inspectLstatIfExists(requestedDirectPath);
      if (directStat && typeof directStat.isSymbolicLink === 'function' && directStat.isSymbolicLink()) {
        return { ok: false, error: 'symlink_blocked', reason: 'symlink_detected' };
      }
    }
    let writtenAtomically = false;
    let lastWriteErr = null;
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const candidateName = buildRandomSnippetFileName();
      const candidatePath = path.join(snippetDir, candidateName);
      const existingFileStat = inspectLstatIfExists(candidatePath);
      if (existingFileStat) {
        if (typeof existingFileStat.isSymbolicLink === 'function' && existingFileStat.isSymbolicLink()) {
          return { ok: false, error: 'symlink_blocked', reason: 'symlink_detected' };
        }
        lastWriteErr = Object.assign(new Error('Snippet target already exists'), { code: 'EEXIST' });
        continue;
      }
      try {
        fsImpl.writeFileSync(candidatePath, codeContent, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
        fileName = candidateName;
        snippetPath = candidatePath;
        writtenAtomically = true;
        break;
      } catch (wErr) {
        lastWriteErr = wErr;
        if (wErr && wErr.code === 'EEXIST') {
          const racedStat = inspectLstatIfExists(candidatePath);
          if (racedStat && typeof racedStat.isSymbolicLink === 'function' && racedStat.isSymbolicLink()) {
            return { ok: false, error: 'symlink_blocked', reason: 'symlink_detected' };
          }
          continue;
        }
        throw wErr;
      }
    }
    if (!writtenAtomically) {
      throw lastWriteErr || new Error('Failed to atomically create snippet file');
    }
    const writtenFileStat = inspectLstatIfExists(snippetPath);
    if (writtenFileStat && typeof writtenFileStat.isSymbolicLink === 'function' && writtenFileStat.isSymbolicLink()) {
      return { ok: false, error: 'symlink_blocked', reason: 'symlink_detected' };
    }
    if (typeof fsImpl.chmodSync === 'function') {
      try { fsImpl.chmodSync(snippetPath, 0o600); } catch { }
    }
  } catch (err) {
    return {
      ok: false,
      error: 'snippet_write_failed',
      detail: err?.message || String(err)
    };
  }

  cleanupCodeSnippetDir(snippetDir, {
    fs: fsImpl,
    platform,
    maxAgeMs: opts.maxAgeMs,
    maxFiles: opts.maxFiles,
    now: opts.now,
    keepFilePath: snippetPath
  });

  if (opts.blockedInTestMode === true || envBlocked) {
    return {
      ok: false,
      blockedInTestMode: true,
      filePath: snippetPath,
      fileName,
      extension: extInfo.ext,
      downgradedExtension: extInfo.downgraded,
      status: 'blocked_in_test_mode',
      error: 'Blocked external editor launch in test mode'
    };
  }

  const requiresStrictPlainText = extInfo.isScript
    || HTML_EXTENSIONS.has(`.${extInfo.ext}`)
    || extInfo.ext === 'svg'
    || SNIPPET_ACTIVE_DATA_AS_TEXT_EXTENSIONS.has(`.${extInfo.ext}`);

  if (customOpenInIde) {
    try {
      const ideRes = await customOpenInIde(snippetPath, { extension: extInfo.ext, fileName });
      if (ideRes === true || (ideRes && typeof ideRes === 'object' && ideRes.ok === true)) {
        return {
          ok: true,
          opened: true,
          openedInEditor: true,
          openedAsText: false,
          status: 'opened_in_editor',
          tier: extInfo.isScript ? 'script_as_text' : 'normal',
          method: 'ide',
          filePath: snippetPath,
          fileName,
          extension: extInfo.ext,
          downgradedExtension: extInfo.downgraded
        };
      }
    } catch { }
  }

  const configuredIde = !requiresStrictPlainText ? resolveConfiguredSnippetIdeCommand(opts) : null;
  if (configuredIde && (!isFileRevealTestEnv(opts) || hasInjectedSpawn)) {
    try {
      const info = await spawnDetachedSafe(
        spawnImpl,
        configuredIde.command,
        [...configuredIde.extraArgs, snippetPath],
        {},
        opts
      );
      return {
        ok: true,
        opened: true,
        openedInEditor: true,
        openedAsText: false,
        status: 'opened_in_editor',
        tier: extInfo.isScript ? 'script_as_text' : 'normal',
        method: 'spawn',
        command: info.command,
        args: info.args,
        filePath: snippetPath,
        fileName,
        extension: extInfo.ext,
        downgradedExtension: extInfo.downgraded
      };
    } catch { }
  }

  const openOpts = {
    mode: 'default',
    literalPath: true,
    platform,
    fs: fsImpl,
    preferPlainText: true,
    preferPlainTextForHtml: true,
    preferPlainTextForActiveData: true,
    ...(opts.env !== undefined ? { env: opts.env } : {}),
    ...(typeof opts.plainTextEditor === 'string' && opts.plainTextEditor.trim() ? { plainTextEditor: opts.plainTextEditor } : {}),
    ...(typeof opts.execFileSync === 'function' ? { execFileSync: opts.execFileSync } : {})
  };
  if (customSpawn) openOpts.spawnProcess = customSpawn;

  const res = await openLocalFileSafe(snippetPath, openOpts);
  if (res && res.blockedInTestMode === true) {
    return {
      ok: false,
      blockedInTestMode: true,
      filePath: snippetPath,
      fileName,
      extension: extInfo.ext,
      downgradedExtension: extInfo.downgraded,
      status: res.status || 'blocked_in_test_mode',
      error: 'Blocked external editor launch in test mode'
    };
  }
  if (res && res.ok === true) {
    return {
      ok: true,
      opened: true,
      openedAsText: res.status === 'opened_as_text',
      status: res.status || 'file_opened',
      tier: res.policy?.tier || (extInfo.isScript ? 'script_as_text' : 'normal'),
      method: res.method || '',
      command: res.command,
      args: res.args,
      filePath: snippetPath,
      fileName,
      extension: extInfo.ext,
      downgradedExtension: extInfo.downgraded
    };
  }
  return {
    ok: false,
    opened: false,
    openedAsText: false,
    status: res?.status || 'open_failed',
    tier: res?.policy?.tier || '',
    filePath: snippetPath,
    fileName,
    extension: extInfo.ext,
    downgradedExtension: extInfo.downgraded,
    error: res?.reason || res?.status || 'open_editor_failed'
  };
}

module.exports = {
  publicFileResult,
  runPublicFileAction,
  BLOCKED_BINARY_EXTENSIONS,
  SCRIPT_AS_TEXT_EXTENSIONS,
  HTML_EXTENSIONS,
  CODE_SNIPPET_LANGUAGE_TO_EXT,
  SAFE_CODE_SNIPPET_EXTENSIONS,
  DEFAULT_SNIPPET_MAX_AGE_MS,
  DEFAULT_SNIPPET_MAX_FILES,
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
  revealLocalFileInManagerAsync,
  classifyLocalFileOpenPolicy,
  openLocalFileSafe,
  sanitizeCodeSnippetExtension,
  cleanupCodeSnippetDir,
  openCodeSnippetSafe,
  probeLocalHtmlRisk
};
