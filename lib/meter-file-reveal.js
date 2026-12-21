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
const { spawn } = require('node:child_process');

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
  const raw = rawInput.trim();
  if (!raw || ENCODED_CONTROL_RE.test(raw)) {
    return { ok: false, reason: 'invalid_input', localPath: '' };
  }

  // 拒绝明显非本地协议（排除 Windows 盘符如 C:\ 或 d:/）
  if (FORBIDDEN_PROTOCOL_RE.test(raw) && !WIN_DRIVE_RE.test(raw)) {
    return { ok: false, reason: 'unsupported_protocol', localPath: '' };
  }

  let candidate = raw;
  let hadFileProtocol = false;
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
  let anchor = '';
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
      candidate = candidate.replace(/%20/g, ' ');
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

  // 解码与规范化前再次拦截 UNC / 设备路径伪装（例如 %5c%5cevil%5cshare）
  if (UNC_OR_DEVICE_RE.test(candidate)) {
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
    hadFileProtocol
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
 * 在系统文件管理器中定位并选中指定本地文件（仅定位选中，不执行任何可执行文件）。
 * 不拼接 shell 命令字符串；优先使用 Electron shell.showItemInFolder 或参数数组 spawn。
 */
function revealLocalFileInManager(rawInput, options = {}) {
  const platform = options.platform || process.platform;
  const fsImpl = options.fs || fs;
  const spawnImpl = typeof options.spawnProcess === 'function' ? options.spawnProcess : spawn;
  const electronShell = options.electronShell || null;

  const parsed = parseLocalFileTarget(rawInput, { platform });
  if (!parsed.ok) {
    return {
      ok: false,
      status: 'invalid_path',
      reason: parsed.reason,
      targetPath: '',
      openedPath: ''
    };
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
  const revealFile = inspected.status === 'file_revealed';

  // 1. 优先使用 Electron 原生 shell.showItemInFolder（Win32 SHOpenFolderAndSelectItems / macOS NSWorkspace，只定位不执行）
  if (revealFile && electronShell && typeof electronShell.showItemInFolder === 'function') {
    try {
      electronShell.showItemInFolder(openPath);
      return {
        ok: true,
        status: inspected.status,
        method: 'electron-shell',
        targetPath: inspected.targetPath,
        openedPath: openPath,
        missingTarget: false
      };
    } catch { }
  }

  // 2. 跨平台参数数组安全调用系统文件管理器（shell: false + windowsHide: true，绝不拼接未转义 shell 命令）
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

  try {
    let command = '';
    let args = [];
    const spawnOpts = { detached: true, stdio: 'ignore', shell: false, windowsHide: true };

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
      args = revealFile ? ['-R', openPath] : [openPath];
    } else {
      command = 'xdg-open';
      const dirToOpen = revealFile ? path.dirname(openPath) : openPath;
      args = [dirToOpen];
    }

    const child = spawnImpl(command, args, spawnOpts);
    child?.on?.('error', () => { });
    child?.unref?.();

    return {
      ok: true,
      status: inspected.status,
      method: 'spawn',
      command,
      args,
      targetPath: inspected.targetPath,
      openedPath: openPath,
      missingTarget: inspected.status === 'parent_opened'
    };
  } catch (err) {
    return {
      ok: false,
      status: 'reveal_failed',
      reason: err?.message || 'spawn_failed',
      targetPath: inspected.targetPath,
      openedPath: openPath
    };
  }
}

module.exports = {
  parseLocalFileTarget,
  inspectRevealTarget,
  revealLocalFileInManager
};
