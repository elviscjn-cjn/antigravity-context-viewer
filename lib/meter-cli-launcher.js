'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { StringDecoder } = require('string_decoder');
const { fileURLToPath } = require('url');
const childProcess = require('child_process');
const { spawn, spawnSync, execFile, execFileSync } = childProcess;
const REAL_CHILD_PROCESS_SPAWN = spawn;
const REAL_CHILD_PROCESS_EXEC_FILE = execFile;
const { renameFileWithTransientRetrySync } = require('./meter-storage');

function isCliLauncherTestEnv(envObj = process.env) {
  return String(envObj?.AG_METER_TEST_MODE || '').trim() === '1' || Boolean(envObj?.NODE_TEST_CONTEXT);
}

function hasInjectedLauncherSpawn(options = {}) {
  return typeof options?._spawn === 'function'
    && options._spawn !== REAL_CHILD_PROCESS_SPAWN
    && options._spawn !== childProcess.spawn;
}

function hasInjectedLauncherExecFile(options = {}) {
  return typeof options?._execFile === 'function'
    && options._execFile !== REAL_CHILD_PROCESS_EXEC_FILE
    && options._execFile !== childProcess.execFile;
}
const { buildCliProxyEnv } = require('./meter-proxy');
const { normalizePathToFileUri } = require('./meter-file-reveal');

const NETFX45_MIN_RELEASE = 378389;
const NETFX_REG_KEY = 'HKLM\\SOFTWARE\\Microsoft\\NET Framework Setup\\NDP\\v4\\Full';
let cachedNetFxCheckResult = null;

function resetNetFrameworkCheckCacheForTest() {
  cachedNetFxCheckResult = null;
}

function parseNetFxReleaseFromRegOutput(rawOutput) {
  const text = String(rawOutput || '');
  const hexMatch = text.match(/\bRelease\s+REG_DWORD\s+0x([0-9a-f]+)/i);
  if (hexMatch) {
    const val = parseInt(hexMatch[1], 16);
    return Number.isFinite(val) ? val : null;
  }
  const decMatch = text.match(/\bRelease\s+REG_DWORD\s+(\d+)/i);
  if (decMatch) {
    const val = parseInt(decMatch[1], 10);
    return Number.isFinite(val) ? val : null;
  }
  return null;
}

function checkNetFramework45Available(options = {}) {
  const platform = options._platform || process.platform;
  if (platform !== 'win32') {
    return { available: false, release: null, reason: 'non_win32' };
  }
  const envObj = options._env || process.env;
  if (
    String(envObj?.AG_SIMULATE_NETFX_UNAVAILABLE || '').trim() === '1'
    && (String(envObj?.AG_METER_TEST_MODE || '').trim() === '1' || options._allowSimulate === true)
  ) {
    return { available: false, release: null, reason: 'netfx_unavailable', simulated: true };
  }

  const isDefaultProbe = (
    !options._queryRegistry
    && !options._execFileSync
    && (!options._platform || options._platform === process.platform)
    && (!options._env || options._env === process.env)
    && options._forceRecheck !== true
  );
  if (isDefaultProbe && cachedNetFxCheckResult) {
    return cachedNetFxCheckResult;
  }

  let release = null;
  try {
    let rawOut = '';
    if (typeof options._queryRegistry === 'function') {
      const customRes = options._queryRegistry(NETFX_REG_KEY, 'Release');
      if (typeof customRes === 'number') {
        release = Number.isFinite(customRes) ? customRes : null;
      } else if (customRes && typeof customRes === 'object' && customRes.release !== undefined) {
        const n = Number(customRes.release);
        release = Number.isFinite(n) ? n : null;
      } else {
        rawOut = String(customRes || '');
      }
    } else {
      const execSyncFn = typeof options._execFileSync === 'function' ? options._execFileSync : execFileSync;
      const sysRoot = String(envObj?.SystemRoot || envObj?.WINDIR || 'C:\\Windows').trim();
      const regExe = sysRoot ? path.win32.join(sysRoot, 'System32', 'reg.exe') : 'reg.exe';
      const targetExe = (typeof options._execFileSync === 'function' || fs.existsSync(regExe)) ? regExe : 'reg.exe';
      rawOut = String(execSyncFn(targetExe, ['query', NETFX_REG_KEY, '/v', 'Release'], {
        encoding: 'utf8',
        timeout: 1800,
        windowsHide: true
      }) || '');
    }
    if (release === null && rawOut) {
      release = parseNetFxReleaseFromRegOutput(rawOut);
    }
  } catch {
    release = null;
  }

  const available = Number.isInteger(release) && release >= NETFX45_MIN_RELEASE;
  const result = {
    available,
    release: Number.isInteger(release) ? release : null,
    reason: available ? 'ok' : 'netfx_unavailable'
  };
  if (isDefaultProbe) {
    cachedNetFxCheckResult = result;
  }
  return result;
}

const windowsTerminalPlacement = `
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;

public static class CliWindowPlacement {
    [StructLayout(LayoutKind.Sequential)]
    public struct Rect {
        public int Left;
        public int Top;
        public int Right;
        public int Bottom;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct Point {
        public int X;
        public int Y;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct MonitorInfo {
        public int cbSize;
        public Rect rcMonitor;
        public Rect rcWork;
        public uint dwFlags;
    }

    delegate bool EnumProc(IntPtr hwnd, IntPtr data);
    [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc callback, IntPtr data);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr hwnd, int command);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr hwnd, StringBuilder name, int count);
    [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr hwnd, out Rect rect);
    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr hwnd, IntPtr after, int x, int y, int width, int height, uint flags);
    [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr hwnd, uint dwFlags);
    [DllImport("user32.dll")] static extern IntPtr MonitorFromPoint(Point pt, uint dwFlags);
    [DllImport("user32.dll")] static extern bool GetCursorPos(out Point lpPoint);
    [DllImport("user32.dll")] static extern bool GetMonitorInfo(IntPtr hMonitor, ref MonitorInfo lpmi);
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool BringWindowToTop(IntPtr hwnd);
    [DllImport("user32.dll")] static extern IntPtr SetFocus(IntPtr hwnd);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint lpdwProcessId);
    [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
    [DllImport("user32.dll")] static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool fAttach);

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    public struct STARTUPINFO {
        public int cb;
        public string lpReserved;
        public string lpDesktop;
        public string lpTitle;
        public int dwX;
        public int dwY;
        public int dwXSize;
        public int dwYSize;
        public int dwXCountChars;
        public int dwYCountChars;
        public int dwFillAttribute;
        public int dwFlags;
        public short wShowWindow;
        public short cbReserved2;
        public IntPtr lpReserved2;
        public IntPtr hStdInput;
        public IntPtr hStdOutput;
        public IntPtr hStdError;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct PROCESS_INFORMATION {
        public IntPtr hProcess;
        public IntPtr hThread;
        public int dwProcessId;
        public int dwThreadId;
    }

    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    static extern bool CreateProcess(
        string lpApplicationName,
        string lpCommandLine,
        IntPtr lpProcessAttributes,
        IntPtr lpThreadAttributes,
        bool bInheritHandles,
        uint dwCreationFlags,
        IntPtr lpEnvironment,
        string lpCurrentDirectory,
        ref STARTUPINFO lpStartupInfo,
        out PROCESS_INFORMATION lpProcessInformation
    );

    const int SW_RESTORE = 9;
    const int SW_SHOW = 5;
    const uint SWP_SHOWWINDOW = 0x0040;
    const int STARTF_USEPOSITION = 0x00000004;
    const int STARTF_USESIZE = 0x00000002;
    const uint CREATE_NEW_CONSOLE = 0x00000010;
    const uint MONITOR_DEFAULTTONEAREST = 2;

    public static int LaunchCenteredCmd(string commandLine, string workingDir, IntPtr host) {
        IntPtr prevDpi = SetThreadDpiAwarenessContext((IntPtr)(-4));
        try {
            Point pt = new Point();
            IntPtr hMon = IntPtr.Zero;
            if (GetCursorPos(out pt)) {
                hMon = MonitorFromPoint(pt, MONITOR_DEFAULTTONEAREST);
            }
            if (hMon == IntPtr.Zero && host != IntPtr.Zero && IsWindowVisible(host)) {
                hMon = MonitorFromWindow(host, MONITOR_DEFAULTTONEAREST);
            }

            MonitorInfo mi = new MonitorInfo();
            mi.cbSize = Marshal.SizeOf(typeof(MonitorInfo));
            if (!GetMonitorInfo(hMon, ref mi)) {
                mi.rcWork = new Rect { Left = 0, Top = 0, Right = 1920, Bottom = 1080 };
            }

            int workW = mi.rcWork.Right - mi.rcWork.Left;
            int workH = mi.rcWork.Bottom - mi.rcWork.Top;

            int targetW = Math.Min(1050, Math.Max(400, workW * 8 / 10));
            int targetH = Math.Min(680, Math.Max(300, workH * 8 / 10));

            int targetX = mi.rcWork.Left + (workW - targetW) / 2;
            int targetY = mi.rcWork.Top + (workH - targetH) / 2;

            STARTUPINFO si = new STARTUPINFO();
            si.cb = Marshal.SizeOf(typeof(STARTUPINFO));
            si.dwFlags = STARTF_USEPOSITION | STARTF_USESIZE;
            si.dwX = targetX;
            si.dwY = targetY;
            si.dwXSize = targetW;
            si.dwYSize = targetH;

            PROCESS_INFORMATION pi = new PROCESS_INFORMATION();

            bool ok = CreateProcess(
                null,
                commandLine,
                IntPtr.Zero,
                IntPtr.Zero,
                false,
                CREATE_NEW_CONSOLE,
                IntPtr.Zero,
                workingDir,
                ref si,
                out pi
            );

            if (ok) return pi.dwProcessId;
            return 0;
        } finally {
            if (prevDpi != IntPtr.Zero) SetThreadDpiAwarenessContext(prevDpi);
        }
    }

    public static IntPtr[] Terminals() {
        var windows = new List<IntPtr>();
        EnumWindows((hwnd, data) => {
            if (!IsWindowVisible(hwnd)) return true;
            var name = new StringBuilder(128);
            GetClassName(hwnd, name, name.Capacity);
            string cls = name.ToString();
            if (cls == "ConsoleWindowClass" || cls == "CASCADIA_HOSTING_WINDOW_CLASS" || cls == "VirtualConsoleClass") {
                windows.Add(hwnd);
            }
            return true;
        }, IntPtr.Zero);
        return windows.ToArray();
    }

    public static uint GetProcessId(IntPtr hwnd) {
        uint pid = 0;
        GetWindowThreadProcessId(hwnd, out pid);
        return pid;
    }

    public static bool PositionAndActivate(IntPtr terminal, IntPtr host) {
        if (terminal == IntPtr.Zero) return false;
        IntPtr previous = SetThreadDpiAwarenessContext((IntPtr)(-4));
        try {
            if (IsZoomed(terminal)) ShowWindow(terminal, SW_RESTORE);

            Rect child = new Rect();
            if (!GetWindowRect(terminal, out child)) return false;
            int childWidth = child.Right - child.Left;
            int childHeight = child.Bottom - child.Top;
            if (childWidth < 80 || childHeight < 60) return false;

            // 1. 确定当前操作所在的显示器（优先以鼠标光标位置或宿主窗口为准）
            IntPtr hMon = IntPtr.Zero;
            Point cursorPt = new Point();
            if (GetCursorPos(out cursorPt)) {
                hMon = MonitorFromPoint(cursorPt, MONITOR_DEFAULTTONEAREST);
            }
            if (hMon == IntPtr.Zero && host != IntPtr.Zero && IsWindowVisible(host)) {
                hMon = MonitorFromWindow(host, MONITOR_DEFAULTTONEAREST);
            }
            if (hMon == IntPtr.Zero) {
                hMon = MonitorFromWindow(terminal, MONITOR_DEFAULTTONEAREST);
            }

            // 2. 获取该显示器的可用工作区（排除任务栏）
            MonitorInfo mi = new MonitorInfo();
            mi.cbSize = Marshal.SizeOf(typeof(MonitorInfo));
            Rect workArea = new Rect();
            if (GetMonitorInfo(hMon, ref mi)) {
                workArea = mi.rcWork;
            } else {
                workArea = new Rect { Left = 0, Top = 0, Right = 1920, Bottom = 1080 };
            }

            int workWidth = workArea.Right - workArea.Left;
            int workHeight = workArea.Bottom - workArea.Top;

            // 终端窗口尺寸限制（若超出工作区则缩至 90%）
            int finalW = Math.Min(childWidth, Math.Max(200, workWidth * 9 / 10));
            int finalH = Math.Min(childHeight, Math.Max(150, workHeight * 9 / 10));

            // 3. 计算在当前显示器工作区的正中心位置
            int targetX = workArea.Left + (workWidth - finalW) / 2;
            int targetY = workArea.Top + (workHeight - finalH) / 2;

            // 边界保护（避免超出屏幕或遮挡任务栏）
            if (targetX < workArea.Left) targetX = workArea.Left;
            if (targetX + finalW > workArea.Right) targetX = workArea.Right - finalW;
            if (targetY < workArea.Top) targetY = workArea.Top;
            if (targetY + finalH > workArea.Bottom) targetY = workArea.Bottom - finalH;

            // 4. 定位并置于顶层（HWND_TOP = IntPtr.Zero，非永久置顶）
            bool ok = SetWindowPos(terminal, IntPtr.Zero, targetX, targetY, finalW, finalH, SWP_SHOWWINDOW);

            // 5. 突破 Windows 前台锁定，将终端窗口带到前台并激活输入焦点
            try {
                IntPtr curFg = GetForegroundWindow();
                uint curFgPid = 0;
                uint curFgThread = GetWindowThreadProcessId(curFg, out curFgPid);
                uint myThread = GetCurrentThreadId();

                if (curFgThread != 0 && curFgThread != myThread) {
                    AttachThreadInput(myThread, curFgThread, true);
                }

                ShowWindow(terminal, SW_SHOW);
                BringWindowToTop(terminal);
                SetForegroundWindow(terminal);
                SetFocus(terminal);

                if (curFgThread != 0 && curFgThread != myThread) {
                    AttachThreadInput(myThread, curFgThread, false);
                }
            } catch {}

            return ok;
        } finally {
            if (previous != IntPtr.Zero) SetThreadDpiAwarenessContext(previous);
        }
    }

    public static bool Center(IntPtr terminal, IntPtr host) {
        return PositionAndActivate(terminal, host);
    }
}
`;

const LAUNCHER_VERSION = '0.8.4-helper-v2';
const DEFAULT_CLI_MODEL = 'gemini-4-carbon-high';

function sanitizeCliModelName(rawModel, fallback = DEFAULT_CLI_MODEL) {
  if (typeof rawModel !== 'string') return fallback;
  const trimmed = rawModel.trim();
  if (!trimmed || trimmed.length > 80) return fallback;
  if (/[\x00-\x1f\x7f]/.test(trimmed)) return fallback;
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._() /-]*$/.test(trimmed)) return fallback;
  if (trimmed.includes('--')) return fallback;
  return trimmed;
}

function escapeCmdDoubleQuotedValue(val) {
  return String(val ?? '')
    .replace(/[\x00-\x1f\x7f"]/g, '')
    .replace(/%/g, '%%');
}

function escapeAppleScriptString(str) {
  return String(str ?? '')
    .replace(/\0/g, '')
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n');
}

function isExecutableRegularFile(filePath, fsImpl = fs) {
  try {
    const st = fsImpl.statSync(filePath);
    if (!st || !st.isFile()) return false;
    if (typeof fsImpl.accessSync === 'function') {
      fsImpl.accessSync(filePath, fs.constants.X_OK);
    }
    return true;
  } catch {
    return false;
  }
}

function spawnDetachedSafely(spawnFactory, onError = null) {
  const child = spawnFactory();
  if (!child || typeof child !== 'object') {
    throw new Error('spawn did not return a child process handle');
  }
  if (typeof child.on === 'function') {
    child.on('error', (err) => {
      if (typeof onError === 'function') {
        try { onError(err); } catch {}
      }
    });
  }
  if (typeof child.unref === 'function') {
    try { child.unref(); } catch {}
  }
  return child;
}

const CONVERSATION_WORKSPACES_MAX_ENTRIES = 256;
const conversationWorkspaces = new Map();

function getCachedConversationWorkspace(cascadeId) {
  if (!cascadeId || !conversationWorkspaces.has(cascadeId)) return undefined;
  const cachedPath = conversationWorkspaces.get(cascadeId);
  conversationWorkspaces.delete(cascadeId);
  conversationWorkspaces.set(cascadeId, cachedPath);
  return cachedPath;
}

function setCachedConversationWorkspace(cascadeId, wsPath) {
  if (!cascadeId || !wsPath) return;
  if (conversationWorkspaces.has(cascadeId)) {
    conversationWorkspaces.delete(cascadeId);
  }
  conversationWorkspaces.set(cascadeId, wsPath);
  while (conversationWorkspaces.size > CONVERSATION_WORKSPACES_MAX_ENTRIES) {
    const oldestKey = conversationWorkspaces.keys().next().value;
    if (oldestKey === undefined) break;
    conversationWorkspaces.delete(oldestKey);
  }
}

const TRANSCRIPT_WORKSPACE_SCAN_CHUNK_BYTES = 64 * 1024;
const TRANSCRIPT_WORKSPACE_SCAN_MAX_BYTES = 256 * 1024;

function isExistingDirectoryWithFs(dirPath, fsImpl = fs) {
  if (!dirPath || typeof dirPath !== 'string') return false;
  try {
    if (typeof fsImpl.existsSync === 'function' && !fsImpl.existsSync(dirPath)) {
      return false;
    }
    if (typeof fsImpl.statSync === 'function') {
      const st = fsImpl.statSync(dirPath);
      return Boolean(st && typeof st.isDirectory === 'function' && st.isDirectory());
    }
    if (fsImpl !== fs && typeof fsImpl.existsSync === 'function') {
      return true;
    }
    const st = fs.statSync(dirPath);
    return Boolean(st && st.isDirectory());
  } catch {
    return false;
  }
}

function isExistingFileWithFs(filePath, fsImpl = fs) {
  if (!filePath || typeof filePath !== 'string') return false;
  try {
    if (typeof fsImpl.existsSync === 'function') {
      if (!fsImpl.existsSync(filePath)) return false;
      if (typeof fsImpl.statSync !== 'function') return true;
    }
    const statFn = typeof fsImpl.statSync === 'function' ? fsImpl.statSync.bind(fsImpl) : fs.statSync;
    const st = statFn(filePath);
    return Boolean(st && (typeof st.isFile === 'function' ? st.isFile() : true));
  } catch {
    return false;
  }
}

function collectConversationTranscriptCandidates(cascadeId, options = {}) {
  const fsImpl = options._fs || fs;
  const candidates = [];
  const seen = new Set();
  const pushRoot = (rootDir) => {
    if (!rootDir || typeof rootDir !== 'string') return;
    const tPath = path.resolve(rootDir, 'brain', cascadeId, '.system_generated', 'logs', 'transcript.jsonl');
    const dedupKey = process.platform === 'win32' ? tPath.toLowerCase() : tPath;
    if (seen.has(dedupKey)) return;
    seen.add(dedupKey);
    candidates.push(tPath);
  };

  if (options.isolatedDir) {
    pushRoot(options.isolatedDir);
  }

  const agCliDir = options.agCliDir;
  const profilesBaseDir = options.cliProfilesDir || (agCliDir ? path.join(agCliDir, 'profiles') : null);
  const rawAccount = typeof options.account === 'string' && options.account.trim()
    ? options.account.trim()
    : (typeof options.email === 'string' && options.email.trim() ? options.email.trim() : '');
  if (rawAccount && profilesBaseDir) {
    const safeDirName = rawAccount.toLowerCase().replace(/[@.]/g, '_');
    pushRoot(path.join(profilesBaseDir, safeDirName));
  }

  if (agCliDir) {
    pushRoot(agCliDir);
  }

  if (profilesBaseDir) {
    try {
      const canReadDir = typeof fsImpl.readdirSync === 'function'
        && (typeof fsImpl.existsSync !== 'function' || fsImpl.existsSync(profilesBaseDir));
      if (canReadDir) {
        const entries = fsImpl.readdirSync(profilesBaseDir, { withFileTypes: true })
          .filter((entry) => entry && typeof entry.isDirectory === 'function' && entry.isDirectory())
          .sort((a, b) => a.name.localeCompare(b.name));
        for (const entry of entries) {
          pushRoot(path.join(profilesBaseDir, entry.name));
        }
      }
    } catch {}
  }

  if (options.agDir) {
    pushRoot(options.agDir);
  }

  return candidates;
}

function extractWorkspacePathFromUri(uriStr) {
  if (!uriStr || typeof uriStr !== 'string') return null;
  try {
    const trimmed = uriStr.trim();
    if (/^file:\/\//i.test(trimmed)) {
      const normalizedUri = normalizePathToFileUri(trimmed);
      return path.resolve(fileURLToPath(normalizedUri));
    }
    if (path.isAbsolute(trimmed)) {
      return path.resolve(trimmed);
    }
  } catch {
    try {
      const decoded = decodeURIComponent(uriStr.replace(/^file:\/\/\/?/i, ''));
      const normalized = process.platform === 'win32' && /^[a-zA-Z]:/.test(decoded)
        ? decoded
        : (process.platform === 'win32' ? decoded.replace(/^\//, '') : '/' + decoded);
      if (path.isAbsolute(normalized)) return path.resolve(normalized);
    } catch {}
  }
  return null;
}

function extractWorkspaceFromTrajectory(trajectory, options = {}) {
  const fsImpl = options._fs || fs;
  try {
    const meta = trajectory?.metadata || trajectory?.trajectoryMetadata || {};
    const wsList = Array.isArray(meta.workspaces) ? meta.workspaces : [];
    for (const ws of wsList) {
      const cand = extractWorkspacePathFromUri(ws?.workspaceFolderAbsoluteUri || ws?.gitRootAbsoluteUri);
      if (cand && isExistingDirectoryWithFs(cand, fsImpl)) return cand;
    }
    const uriList = Array.isArray(meta.workspaceUris) ? meta.workspaceUris : [];
    for (const u of uriList) {
      const cand = extractWorkspacePathFromUri(u);
      if (cand && isExistingDirectoryWithFs(cand, fsImpl)) return cand;
    }
  } catch {}
  return null;
}

function decodeRawTranscriptPathSegment(rawRest, isJsonEscaped) {
  if (!isJsonEscaped) {
    const plainMatch = rawRest.match(/^([^\r\n"<]*)([\r\n"<])?/);
    if (!plainMatch) return { value: '', terminated: false };
    return {
      value: String(plainMatch[1] || '').trim(),
      terminated: Boolean(plainMatch[2])
    };
  }
  let out = '';
  let terminated = false;
  for (let i = 0; i < rawRest.length; i++) {
    const ch = rawRest[i];
    if (ch === '"' || ch === '\r' || ch === '\n' || ch === '<') {
      terminated = true;
      break;
    }
    if (ch === '\\') {
      if (i + 1 >= rawRest.length) {
        return { value: out.trim(), terminated: false };
      }
      const next = rawRest[i + 1];
      if (next === 'n' || next === 'r' || next === '"') {
        terminated = true;
        break;
      }
      if (next === '\\') {
        out += '\\';
        i += 1;
        continue;
      }
      if (next === '/') {
        out += '/';
        i += 1;
        continue;
      }
      if (next === 't') {
        out += '\t';
        i += 1;
        continue;
      }
      if (next === 'u') {
        if (i + 5 >= rawRest.length) {
          return { value: out.trim(), terminated: false };
        }
        const hex = rawRest.slice(i + 2, i + 6);
        if (/^[0-9a-fA-F]{4}$/.test(hex)) {
          const code = parseInt(hex, 16);
          if (code === 0x0a || code === 0x0d) {
            terminated = true;
            break;
          }
          out += String.fromCharCode(code);
          i += 5;
          continue;
        }
      }
    }
    out += ch;
  }
  return { value: out.trim(), terminated };
}

function resolveValidWorkspaceCandidate(rawCandidate, fsImpl) {
  if (!rawCandidate || typeof rawCandidate !== 'string') return null;
  const trimmed = rawCandidate.trim();
  if (!trimmed) return null;
  const normalized = /^file:\/\//i.test(trimmed)
    ? extractWorkspacePathFromUri(trimmed)
    : trimmed;
  if (normalized && isExistingDirectoryWithFs(normalized, fsImpl)) {
    return path.resolve(normalized);
  }
  return null;
}

function extractWorkspaceFromDecodedContent(text, fsImpl) {
  if (!text || typeof text !== 'string') return null;
  const jm1 = text.match(/Command Working Directory:[ \t]*([^\r\n"<]+)/i);
  if (jm1 && jm1[1]) {
    const resolved = resolveValidWorkspaceCandidate(jm1[1], fsImpl);
    if (resolved) return resolved;
  }
  const jm2 = text.match(/Active Workspaces:[ \t]*\r?\n[ \t]*-[ \t]*([^\r\n"<]+)/i);
  if (jm2 && jm2[1]) {
    const resolved = resolveValidWorkspaceCandidate(jm2[1], fsImpl);
    if (resolved) return resolved;
  }
  return null;
}

function inspectTranscriptScanWindow(scannedText, fsImpl, requireTerminator) {
  if (!scannedText) return { workspace: null, shouldStop: false };

  const lines = scannedText.split(/\r?\n/);
  const completeLineCount = requireTerminator ? Math.max(0, lines.length - 1) : lines.length;
  for (let i = 0; i < completeLineCount; i++) {
    const trimmed = lines[i].trim();
    if (!trimmed || !trimmed.startsWith('{')) continue;
    try {
      const obj = JSON.parse(trimmed);
      let text = '';
      if (typeof obj?.content === 'string') {
        text = obj.content;
      } else if (Array.isArray(obj?.content)) {
        text = obj.content.map((part) => (typeof part?.text === 'string' ? part.text : '')).join('\n');
      }
      const fromContent = extractWorkspaceFromDecodedContent(text, fsImpl);
      if (fromContent) {
        return { workspace: fromContent, shouldStop: true };
      }
      const directCwd = typeof obj?.cwd === 'string'
        ? obj.cwd
        : (typeof obj?.workspacePath === 'string' ? obj.workspacePath : '');
      const fromDirect = resolveValidWorkspaceCandidate(directCwd, fsImpl);
      if (fromDirect) {
        return { workspace: fromDirect, shouldStop: true };
      }
    } catch {}
  }

  const trimmedStart = scannedText.trimStart();
  const isJsonEscaped = trimmedStart.startsWith('{');
  const fieldPatterns = [
    /Command Working Directory:[ \t]*/gi,
    /Active Workspaces:[ \t]*(?:\\r\\n|\\n|\r?\n)[ \t]*-[ \t]*/gi
  ];
  let sawTerminatedWorkspaceField = false;
  let hasUnterminatedWorkspaceField = false;

  for (const pattern of fieldPatterns) {
    pattern.lastIndex = 0;
    let match;
    while ((match = pattern.exec(scannedText)) !== null) {
      const startIdx = match.index + match[0].length;
      const slice = scannedText.slice(startIdx, startIdx + 4096);
      const decoded = decodeRawTranscriptPathSegment(slice, isJsonEscaped);
      if (!requireTerminator || decoded.terminated) {
        sawTerminatedWorkspaceField = true;
        const resolved = resolveValidWorkspaceCandidate(decoded.value, fsImpl);
        if (resolved) {
          return { workspace: resolved, shouldStop: true };
        }
      } else {
        hasUnterminatedWorkspaceField = true;
      }
    }
  }

  const hasClosedUserInfo = /<\/user_information>/i.test(scannedText);
  const firstRecordEnded = trimmedStart.length > 0 && /\r?\n/.test(trimmedStart);
  const shouldStop = !hasUnterminatedWorkspaceField
    && (hasClosedUserInfo || sawTerminatedWorkspaceField || firstRecordEnded);

  return { workspace: null, shouldStop };
}

function extractWorkspaceFromTranscriptFile(transcriptPath, options = {}) {
  const fsImpl = options?._fs || options?.fs || fs;
  try {
    if (!isExistingFileWithFs(transcriptPath, fsImpl)) return null;
    if (
      typeof fsImpl.openSync === 'function'
      && typeof fsImpl.readSync === 'function'
      && typeof fsImpl.closeSync === 'function'
    ) {
      const fd = fsImpl.openSync(transcriptPath, 'r');
      try {
        const chunkBuf = Buffer.alloc(TRANSCRIPT_WORKSPACE_SCAN_CHUNK_BYTES);
        const decoder = new StringDecoder('utf8');
        let scannedText = '';
        let totalBytesRead = 0;
        while (totalBytesRead < TRANSCRIPT_WORKSPACE_SCAN_MAX_BYTES) {
          const toRead = Math.min(
            TRANSCRIPT_WORKSPACE_SCAN_CHUNK_BYTES,
            TRANSCRIPT_WORKSPACE_SCAN_MAX_BYTES - totalBytesRead
          );
          const bytes = fsImpl.readSync(fd, chunkBuf, 0, toRead, totalBytesRead);
          if (!bytes || bytes <= 0) {
            scannedText += decoder.end();
            const finalRes = inspectTranscriptScanWindow(scannedText, fsImpl, false);
            return finalRes.workspace;
          }
          totalBytesRead += bytes;
          const reachedCap = totalBytesRead >= TRANSCRIPT_WORKSPACE_SCAN_MAX_BYTES;
          scannedText += decoder.write(chunkBuf.subarray(0, bytes));
          if (reachedCap) {
            scannedText += decoder.end();
          }
          const stepRes = inspectTranscriptScanWindow(scannedText, fsImpl, !reachedCap);
          if (stepRes.workspace) {
            return stepRes.workspace;
          }
          if (reachedCap || stepRes.shouldStop) {
            break;
          }
        }
        return null;
      } finally {
        fsImpl.closeSync(fd);
      }
    }
    if (typeof fsImpl.readFileSync === 'function') {
      const rawData = fsImpl.readFileSync(transcriptPath);
      const fullBuf = Buffer.isBuffer(rawData)
        ? rawData.subarray(0, TRANSCRIPT_WORKSPACE_SCAN_MAX_BYTES)
        : Buffer.from(String(rawData || ''), 'utf8').subarray(0, TRANSCRIPT_WORKSPACE_SCAN_MAX_BYTES);
      const decoder = new StringDecoder('utf8');
      let scannedText = '';
      for (let offset = 0; offset < fullBuf.length; offset += TRANSCRIPT_WORKSPACE_SCAN_CHUNK_BYTES) {
        const end = Math.min(offset + TRANSCRIPT_WORKSPACE_SCAN_CHUNK_BYTES, fullBuf.length);
        const isLast = end >= fullBuf.length;
        scannedText += decoder.write(fullBuf.subarray(offset, end));
        if (isLast) {
          scannedText += decoder.end();
        }
        const stepRes = inspectTranscriptScanWindow(scannedText, fsImpl, !isLast);
        if (stepRes.workspace) {
          return stepRes.workspace;
        }
        if (isLast || stepRes.shouldStop) {
          break;
        }
      }
    }
  } catch {}
  return null;
}

function unwrapCmdTargetExe(candidatePath) {
  let exePath = candidatePath;
  if (!candidatePath) return exePath;
  const lower = candidatePath.toLowerCase();
  if (lower.endsWith('.cmd') || lower.endsWith('.bat')) {
    try {
      const content = fs.readFileSync(candidatePath, 'utf8');
      const m = content.match(/"([^"]*agy\.exe)"/i);
      if (m && m[1]) {
        const resolvedM = m[1].replace(/%~dp0/gi, path.dirname(candidatePath) + path.sep);
        if (fs.existsSync(resolvedM)) exePath = path.resolve(resolvedM);
      } else {
        const sib = path.join(path.dirname(candidatePath), 'agy.exe');
        if (fs.existsSync(sib)) exePath = sib;
      }
    } catch {}
  }
  return exePath;
}

function resolveCliExecutable(customCliPath, options = {}) {
  const env = options.env || process.env;
  const platform = options.platform || process.platform;
  if (customCliPath !== undefined && customCliPath !== null && String(customCliPath).trim() !== '') {
    const explicit = path.resolve(String(customCliPath).trim());
    try {
      if (fs.existsSync(explicit) && fs.statSync(explicit).isFile()) {
        const directExe = explicit.toLowerCase().endsWith('.exe') ? explicit : unwrapCmdTargetExe(explicit);
        return { ok: true, cliPath: explicit, exePath: directExe, source: 'explicit' };
      }
    } catch {}
    return {
      ok: false,
      code: 'CLI_NOT_FOUND',
      cliPath: explicit,
      error: `指定的 Antigravity CLI 路径不存在或不可用: ${explicit}`
    };
  }

  const home = options.homeDir || env.USERPROFILE || os.homedir();
  const localAppData = env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
  const appData = env.APPDATA || path.join(home, 'AppData', 'Roaming');

  const candidates = [];
  if (env.AG_CLI_PATH) candidates.push({ p: env.AG_CLI_PATH, src: 'env_AG_CLI_PATH' });
  let resolvedInstallRoot = null;
  try {
    const {
      resolveAsarTarget,
      deriveHostResourcesDirFromAsar,
      normalizeAsarPathCandidate,
      getSavedCustomAsarPath
    } = require('./asar-engine');
    const explicitInstall = options.customInstallPath || options.asarPath || env.AG_ASAR_PATH || null;
    let asarFile = null;
    if (explicitInstall) {
      asarFile = normalizeAsarPathCandidate(String(explicitInstall));
    } else {
      asarFile = getSavedCustomAsarPath({
        stateDir: options.stateDir,
        homeDir: home,
        agDir: options.agDir
      });
      if (!asarFile) {
        const resolvedAsar = resolveAsarTarget(null, {
          stateDir: options.stateDir,
          homeDir: home,
          agDir: options.agDir,
          platform,
          env,
          useRecordedManifest: options.useRecordedManifest !== false,
          disableSystemProbe: Boolean(options.homeDir || options.macAppRoots)
        });
        if (resolvedAsar?.ok && resolvedAsar.asarPath) asarFile = resolvedAsar.asarPath;
      }
    }
    if (asarFile) {
      const derived = deriveHostResourcesDirFromAsar(asarFile);
      if (derived?.resourcesDir) {
        const parentRes = derived.resourcesDir;
        const upDir = derived.installDir;
        resolvedInstallRoot = path.basename(upDir).toLowerCase() === 'contents' ? path.dirname(upDir) : upDir;
        if (platform === 'win32') {
          candidates.push(
            { p: path.join(resolvedInstallRoot, 'bin', 'agy.exe'), src: 'custom_install_bin_exe' },
            { p: path.join(resolvedInstallRoot, 'bin', 'agy.cmd'), src: 'custom_install_bin_cmd' },
            { p: path.join(parentRes, 'bin', 'agy.exe'), src: 'custom_install_res_bin_exe' },
            { p: path.join(parentRes, 'app', 'bin', 'agy.exe'), src: 'custom_install_app_bin_exe' }
          );
        } else if (platform !== 'darwin') {
          candidates.push(
            { p: path.join(resolvedInstallRoot, 'bin', 'agy'), src: 'custom_install_root_bin' },
            { p: path.join(parentRes, 'app', 'bin', 'agy'), src: 'custom_install_app_bin' },
            { p: path.join(parentRes, 'bin', 'agy'), src: 'custom_install_res_bin' }
          );
        }
      }
    }
  } catch {}
  if (platform === 'win32') {
    candidates.push(
      { p: path.join(home, '.gemini', 'antigravity', 'bin', 'agy.exe'), src: 'gemini_bin_exe' },
      { p: path.join(home, '.gemini', 'bin', 'agy.exe'), src: 'gemini_cli_bin_exe' },
      { p: path.join(home, '.gemini', 'antigravity', 'bin', 'agy.cmd'), src: 'gemini_bin_cmd' },
      { p: path.join(home, '.gemini', 'bin', 'agy.cmd'), src: 'gemini_cli_bin_cmd' },
      { p: path.join(appData, 'Antigravity', 'bin', 'agy.exe'), src: 'appdata_bin_exe' },
      { p: path.join(appData, 'Antigravity', 'bin', 'agy.cmd'), src: 'appdata_bin_cmd' },
      { p: path.join(localAppData, 'Programs', 'Antigravity IDE', 'bin', 'agy.exe'), src: 'ide_bin_exe' },
      { p: path.join(localAppData, 'Programs', 'Antigravity IDE', 'bin', 'agy.cmd'), src: 'ide_bin_cmd' },
      { p: path.join(home, '.local', 'bin', 'agy.exe'), src: 'local_bin' }
    );
  } else if (platform === 'darwin') {
    const appRoots = Array.isArray(options.macAppRoots)
      ? [...options.macAppRoots]
      : [
          '/Applications/Antigravity.app',
          path.join(home, 'Applications', 'Antigravity.app'),
          '/Applications/Antigravity IDE.app',
          path.join(home, 'Applications', 'Antigravity IDE.app'),
          '/Applications/Google Antigravity.app',
          path.join(home, 'Applications', 'Google Antigravity.app')
        ];
    if (resolvedInstallRoot && !appRoots.includes(resolvedInstallRoot)) {
      appRoots.unshift(resolvedInstallRoot);
    }
    for (const appRoot of appRoots) {
      candidates.push(
        { p: path.join(appRoot, 'Contents', 'Resources', 'app', 'bin', 'agy'), src: 'mac_app_bin' },
        { p: path.join(appRoot, 'Contents', 'Resources', 'bin', 'agy'), src: 'mac_resources_bin' }
      );
    }
    candidates.push(
      { p: path.join(home, '.gemini', 'antigravity', 'bin', 'agy'), src: 'gemini_bin' },
      { p: path.join(home, '.gemini', 'bin', 'agy'), src: 'gemini_cli_bin' },
      { p: path.join(home, '.local', 'bin', 'agy'), src: 'local_bin' },
      { p: '/opt/homebrew/bin/agy', src: 'homebrew_bin' },
      { p: '/usr/local/bin/agy', src: 'usr_local_bin' }
    );
  } else {
    candidates.push(
      { p: path.join(home, '.gemini', 'antigravity', 'bin', 'agy'), src: 'gemini_bin' },
      { p: path.join(home, '.gemini', 'bin', 'agy'), src: 'gemini_cli_bin' },
      { p: path.join(home, '.local', 'bin', 'agy'), src: 'local_bin' },
      { p: '/usr/local/bin/agy', src: 'usr_local_bin' }
    );
  }

  for (const item of candidates) {
    try {
      if (item.p && fs.existsSync(item.p) && fs.statSync(item.p).isFile()) {
        const exePath = unwrapCmdTargetExe(item.p);
        return {
          ok: true,
          cliPath: item.launcher && fs.existsSync(item.launcher) ? item.launcher : item.p,
          exePath,
          source: item.src
        };
      }
    } catch {}
  }

  const pathDirs = String(env.PATH || '').split(path.delimiter).filter(Boolean);
  const binNames = platform === 'win32' ? ['agy.exe', 'agy.cmd', 'agy.bat'] : ['agy'];
  for (const d of pathDirs) {
    for (const b of binNames) {
      const full = path.join(d, b);
      try {
        if (fs.existsSync(full) && fs.statSync(full).isFile()) {
          return { ok: true, cliPath: full, exePath: unwrapCmdTargetExe(full), source: 'PATH' };
        }
      } catch {}
    }
  }

  return {
    ok: false,
    code: 'CLI_NOT_FOUND',
    cliPath: null,
    error: '未找到已安装的 Antigravity CLI (agy)。请将 agy 加入 PATH，或通过 AG_CLI_PATH 指定可执行文件。'
  };
}

const SINGLE_CASCADE_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LEGACY_CASCADE_UUID_RE = /^[a-f\d-]{36}$/i;

function isValidSingleCascadeUuid(token) {
  if (typeof token !== 'string') return false;
  const trimmed = token.trim();
  if (!trimmed || trimmed.length !== 36) return false;
  return SINGLE_CASCADE_UUID_RE.test(trimmed) || (LEGACY_CASCADE_UUID_RE.test(trimmed) && trimmed.includes('-'));
}

function extractCandidateCascadeIds(rawCascadeId, options = {}) {
  const result = [];
  const seen = new Set();
  const pushUuid = (candidate) => {
    if (typeof candidate !== 'string') return;
    const clean = candidate.trim().replace(/^\*+/, '').toLowerCase();
    if (!isValidSingleCascadeUuid(clean)) return;
    if (seen.has(clean)) return;
    seen.add(clean);
    result.push(clean);
  };

  let rawStr = typeof rawCascadeId === 'string' ? rawCascadeId.trim() : '';
  if (rawStr) {
    try {
      if (/%[0-9a-fA-F]{2}/.test(rawStr)) {
        rawStr = decodeURIComponent(rawStr);
      }
    } catch {}
  }

  let inlineFocused = '';
  if (rawStr) {
    const focusQueryMatch = rawStr.match(/[?&](?:focused|focusedCascadeId|focusedPaneId|activeId)=([^&#]+)/i);
    if (focusQueryMatch && focusQueryMatch[1]) {
      inlineFocused = focusQueryMatch[1].trim();
    }
  }

  const explicitFocusedCandidates = [
    options?.focusedCascadeId,
    options?.focusedPaneId,
    options?.focused,
    options?.activeCascadeId,
    options?.activePaneId,
    inlineFocused
  ];
  for (const foc of explicitFocusedCandidates) {
    if (typeof foc === 'string' && foc.trim() && foc.trim().toLowerCase() !== '_new') {
      pushUuid(foc);
    }
  }

  if (rawStr) {
    let pathPart = rawStr.split(/[?#]/)[0].trim();
    const routeSegMatch = pathPart.match(/(?:^|\/)c\/([^/]+)(?:\/|$)/i);
    if (routeSegMatch && routeSegMatch[1]) {
      pathPart = routeSegMatch[1].trim();
    }
    const tokens = pathPart.split('+').map((part) => part.trim()).filter(Boolean);
    for (const tok of tokens) {
      if (tok.startsWith('*')) {
        pushUuid(tok);
      }
    }
    for (const tok of tokens) {
      if (tok.toLowerCase() === '_new') continue;
      pushUuid(tok);
    }
  }

  return result;
}

function resolveLauncherStateDir(options = {}) {
  const { getStateDir } = require('./asar-engine');
  const envObj = options.env || options._env || process.env;
  const runtimePlatform = options.platform || options._platform || process.platform;
  return getStateDir({
    stateDir: options.stateDir,
    homeDir: options.homeDir,
    platform: runtimePlatform,
    env: envObj,
    fs: { mkdirSync: null }
  });
}

async function resolveCliWorkspace(options = {}) {
  const fsImpl = options._fs || fs;
  const home = options.homeDir || process.env.USERPROFILE || os.homedir();
  const agDir = options.agDir || process.env.AG_DIR || path.join(home, '.gemini', 'antigravity');
  const agCliDir = options.agCliDir || options.cliAppDataDir || process.env.AG_CLI_DIR || path.join(home, '.gemini', 'antigravity-cli');
  const cliProfilesDir = options.cliProfilesDir || path.join(agCliDir, 'profiles');
  const configDir = options.configDir || path.join(home, '.gemini', 'config');
  const platform = options.platform || process.platform;
  const appDataDir = options.appDataDir || process.env.APPDATA || (
    platform === 'win32'
      ? path.join(home, 'AppData', 'Roaming')
      : platform === 'darwin'
        ? path.join(home, 'Library', 'Application Support')
        : (process.env.XDG_CONFIG_HOME || path.join(home, '.config'))
  );

  if (options.cwd !== undefined && options.cwd !== null && String(options.cwd).trim() !== '') {
    const rawCwd = String(options.cwd).trim();
    const resolvedCwd = extractWorkspacePathFromUri(rawCwd) || path.resolve(rawCwd);
    if (isExistingDirectoryWithFs(resolvedCwd, fsImpl)) {
      return { ok: true, cwd: resolvedCwd, source: 'explicit_cwd' };
    }
    if (options.strictCwd) {
      return { ok: false, code: 'CWD_NOT_FOUND', cwd: resolvedCwd, error: `指定的工作目录不存在或无法访问: ${resolvedCwd}` };
    }
  }

  const cascadeIds = extractCandidateCascadeIds(options.cascadeId, options);

  if (cascadeIds.length > 0) {
    for (const cascadeId of cascadeIds) {
      const cachedWs = getCachedConversationWorkspace(cascadeId);
      if (cachedWs) {
        if (isExistingDirectoryWithFs(cachedWs, fsImpl)) {
          return { ok: true, cwd: cachedWs, source: 'conversation_cache' };
        }
        conversationWorkspaces.delete(cascadeId);
      }
      const transcriptCandidates = collectConversationTranscriptCandidates(cascadeId, {
        isolatedDir: options.isolatedDir,
        account: options.account,
        email: options.email,
        agCliDir,
        cliProfilesDir,
        agDir,
        _fs: fsImpl
      });
      for (const tPath of transcriptCandidates) {
        const fromTranscript = extractWorkspaceFromTranscriptFile(tPath, { _fs: fsImpl });
        if (fromTranscript) {
          setCachedConversationWorkspace(cascadeId, fromTranscript);
          return { ok: true, cwd: fromTranscript, source: 'conversation_transcript' };
        }
      }
    }
    try {
      const connectFn = typeof options._connectLocalApi === 'function'
        ? options._connectLocalApi
        : require('./local-api').connect;
      const api = await connectFn();
      for (const cascadeId of cascadeIds) {
        try {
          const full = await api.call('GetCascadeTrajectory', { cascadeId, trajectoryVerbosity: 1 });
          const wsPath = extractWorkspaceFromTrajectory(full?.trajectory, { _fs: fsImpl });
          if (wsPath) {
            setCachedConversationWorkspace(cascadeId, wsPath);
            return { ok: true, cwd: wsPath, source: 'conversation_trajectory' };
          }
        } catch {}
      }
    } catch {}
  }

  try {
    const storagePath = path.join(appDataDir, 'Antigravity', 'app_storage.json');
    if (isExistingFileWithFs(storagePath, fsImpl) && typeof fsImpl.readFileSync === 'function') {
      const storage = JSON.parse(String(fsImpl.readFileSync(storagePath, 'utf8')));
      const lastProjId = storage['new-convo-last-selected-project'];
      if (lastProjId && typeof lastProjId === 'string') {
        const projFile = path.join(configDir, 'projects', `${lastProjId}.json`);
        if (isExistingFileWithFs(projFile, fsImpl)) {
          const proj = JSON.parse(String(fsImpl.readFileSync(projFile, 'utf8')));
          const resources = proj?.projectResources?.resources || [];
          for (const res of resources) {
            const uri = res?.gitFolder?.folderUri || res?.folderUri;
            const folderPath = extractWorkspacePathFromUri(uri);
            if (folderPath && isExistingDirectoryWithFs(folderPath, fsImpl)) {
              return { ok: true, cwd: folderPath, source: 'last_selected_project', projectName: proj.name || lastProjId };
            }
          }
        }
      }
    }
  } catch {}

  const defaultCandidates = [
    options.defaultDir,
    path.join(home, 'Documents', 'antigravity'),
    home
  ].filter(Boolean);

  for (const cand of defaultCandidates) {
    const resolved = path.resolve(cand);
    if (isExistingDirectoryWithFs(resolved, fsImpl)) {
      return { ok: true, cwd: resolved, source: 'default_fallback' };
    }
  }

  return { ok: true, cwd: home, source: 'homedir_fallback' };
}

function escapePosixArg(arg) {
  if (arg === undefined || arg === null) return "''";
  return "'" + String(arg).replace(/'/g, "'\\''") + "'";
}

const helperDigestCache = new Map();

function getCachedHelperSha256(filePath, st) {
  const resolved = path.resolve(filePath);
  const cached = helperDigestCache.get(resolved);
  if (cached && cached.mtimeMs === st.mtimeMs && cached.size === st.size) {
    return cached.sha256;
  }
  const crypto = require('crypto');
  const sha256 = crypto.createHash('sha256').update(fs.readFileSync(resolved)).digest('hex');
  if (helperDigestCache.size >= 32) {
    const oldest = helperDigestCache.keys().next().value;
    if (oldest !== undefined) helperDigestCache.delete(oldest);
  }
  helperDigestCache.set(resolved, { mtimeMs: st.mtimeMs, size: st.size, sha256 });
  return sha256;
}

function resolveHelperExecutable(options = {}) {
  if (typeof options._resolveHelperExecutable === 'function') {
    return options._resolveHelperExecutable(options);
  }
  if (options.helperPath !== undefined && options.helperPath !== null && String(options.helperPath).trim() !== '') {
    const explicit = path.resolve(String(options.helperPath).trim());
    try {
      const st = fs.statSync(explicit);
      if (st && st.isFile()) {
        const helperSha = getCachedHelperSha256(explicit, st);
        return {
          ok: true,
          helperPath: explicit,
          helperSha256: helperSha,
          source: 'explicit'
        };
      }
    } catch {}
    return {
      ok: false,
      helperPath: explicit,
      helperSha256: null,
      error: `指定的辅助程序路径不存在或不可用: ${explicit}`
    };
  }

  const candidates = [];

  if (process.env.AG_HELPER_PATH) {
    candidates.push({ p: path.resolve(process.env.AG_HELPER_PATH.trim()), src: 'env_AG_HELPER_PATH' });
  }

  if (options.stateDir) {
    candidates.push({ p: path.join(path.resolve(options.stateDir), 'cli-window-helper.exe'), src: 'custom_stateDir' });
  } else if ((options.platform || options._platform || process.platform) === 'win32') {
    const fallbackStateDir = resolveLauncherStateDir(options);
    candidates.push({ p: path.join(fallbackStateDir, 'cli-window-helper.exe'), src: 'installed_stateDir' });
  }

  if (process.resourcesPath) {
    candidates.push({ p: path.join(process.resourcesPath, 'bin', 'cli-window-helper.exe'), src: 'host_resources_bin' });
  }

  candidates.push(
    { p: path.join(__dirname, 'scripts', 'cli-window-helper.exe'), src: 'local_scripts' },
    { p: path.join(path.dirname(__dirname), 'scripts', 'cli-window-helper.exe'), src: 'parent_scripts' }
  );

  for (const item of candidates) {
    try {
      if (!item.p || !fs.existsSync(item.p)) continue;
      const st = fs.statSync(item.p);
      if (st && st.isFile()) {
        const helperSha = getCachedHelperSha256(item.p, st);
        return {
          ok: true,
          helperPath: item.p,
          helperSha256: helperSha,
          source: item.src
        };
      }
    } catch {}
  }

  return {
    ok: false,
    helperPath: null,
    helperSha256: null,
    error: '未找到原生辅助定位程序 cli-window-helper.exe'
  };
}

function maskSecretToken(raw) {
  if (raw === undefined || raw === null) return undefined;
  const s = String(raw);
  if (!s) return undefined;
  return s.length > 4 ? `***${s.slice(-4)}` : '***';
}

function maskLaunchCliResultForDisplay(res) {
  if (!res || typeof res !== 'object') return res;
  const out = { ...res };
  if (out.env && typeof out.env === 'object') {
    out.env = { ...out.env };
    if (out.env.JETSKI_OAUTH_TOKEN) {
      out.env.JETSKI_OAUTH_TOKEN = maskSecretToken(out.env.JETSKI_OAUTH_TOKEN);
    }
  }
  const redactInlineToken = (str) => String(str).replace(
    /(JETSKI_OAUTH_TOKEN=)(?:'([^']*)'|"([^"]*)"|([^\s;&"']+))/g,
    (_m, prefix, sq, dq, bare) => {
      const val = sq ?? dq ?? bare ?? '';
      const masked = maskSecretToken(val) || '***';
      if (sq !== undefined) return `${prefix}'${masked}'`;
      if (dq !== undefined) return `${prefix}"${masked}"`;
      return `${prefix}${masked}`;
    }
  );
  if (typeof out.shellCmd === 'string' && out.shellCmd.includes('JETSKI_OAUTH_TOKEN=')) {
    out.shellCmd = redactInlineToken(out.shellCmd);
  }
  if (typeof out.appleScript === 'string' && out.appleScript.includes('JETSKI_OAUTH_TOKEN=')) {
    out.appleScript = redactInlineToken(out.appleScript);
  }
  return out;
}

function ensureSecureProfileDir(dirPath, options = {}) {
  const fsImpl = options._fs || fs;
  const platform = options._platform || options.platform || process.platform;
  fsImpl.mkdirSync(dirPath, { recursive: true, mode: 0o700 });
  if (platform !== 'win32' && typeof fsImpl.chmodSync === 'function') {
    try { fsImpl.chmodSync(dirPath, 0o700); } catch {}
  }
}

function writeSecureTokenFile(filePath, content, options = {}) {
  const fsImpl = options._fs || fs;
  const platform = options._platform || options.platform || process.platform;
  const resolvedPath = path.resolve(filePath);
  if (typeof fsImpl.renameSync !== 'function') {
    fsImpl.writeFileSync(resolvedPath, content, { encoding: 'utf8', mode: 0o600 });
    if (platform !== 'win32' && typeof fsImpl.chmodSync === 'function') {
      fsImpl.chmodSync(resolvedPath, 0o600);
    }
    return;
  }
  const dir = path.dirname(resolvedPath);
  const base = path.basename(resolvedPath);
  const tmpPath = path.join(dir, `.${base}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`);
  try {
    fsImpl.writeFileSync(tmpPath, content, { encoding: 'utf8', mode: 0o600 });
    if (platform !== 'win32' && typeof fsImpl.chmodSync === 'function') {
      fsImpl.chmodSync(tmpPath, 0o600);
    }
    renameFileWithTransientRetrySync(fsImpl, tmpPath, resolvedPath);
    if (platform !== 'win32' && typeof fsImpl.chmodSync === 'function') {
      fsImpl.chmodSync(resolvedPath, 0o600);
    }
  } finally {
    try {
      const stillExists = typeof fsImpl.existsSync === 'function' ? fsImpl.existsSync(tmpPath) : true;
      if (stillExists && typeof fsImpl.unlinkSync === 'function') {
        fsImpl.unlinkSync(tmpPath);
      }
    } catch {}
  }
}

function unlinkLegacyProfileSymlinksSafely(isolatedDir, options = {}) {
  const fsImpl = options._fs || fs;
  const platform = options._platform || options.platform || process.platform;
  if (typeof fsImpl.lstatSync !== 'function') return;
  const legacyLinks = [
    path.join(isolatedDir, '.ssh'),
    path.join(isolatedDir, '.agents'),
    path.join(isolatedDir, '.gemini', 'config')
  ];
  for (const linkPath of legacyLinks) {
    let lst = null;
    try { lst = fsImpl.lstatSync(linkPath); } catch { lst = null; }
    if (!lst || typeof lst.isSymbolicLink !== 'function' || !lst.isSymbolicLink()) continue;
    if (platform === 'win32') {
      try {
        fsImpl.rmdirSync(linkPath);
      } catch {
        try { fsImpl.unlinkSync(linkPath); } catch {}
      }
    } else {
      try { fsImpl.unlinkSync(linkPath); } catch {}
    }
  }
}

function computeGeminiRelativeAppDataSubdir(homeDir, isolatedDir) {
  if (!homeDir || !isolatedDir) return null;
  const geminiRoot = path.resolve(homeDir, '.gemini');
  const rel = path.relative(geminiRoot, path.resolve(isolatedDir)).replace(/\\/g, '/');
  if (!rel || rel.startsWith('.') || rel.startsWith('/') || rel.includes('..') || /^[a-zA-Z]:/.test(rel)) {
    return null;
  }
  return rel;
}

const DEFAULT_ISOLATED_JETSKI_STATE_TEMPLATE = [
  'post_onboarding: {',
  '  completed_steps: POST_ONBOARDING_STEP_TYPE_MANAGER_WELCOME',
  '  completed_steps: POST_ONBOARDING_STEP_TYPE_USAGE_MODE',
  '  completed_steps: POST_ONBOARDING_STEP_TYPE_AGENT_CONFIGURATION',
  '  completed_steps: POST_ONBOARDING_STEP_TYPE_ADD_WORKSPACE',
  '}',
  'installation_uuid: "__UUID__"',
  'migrations: {',
  '  key: 3',
  '  value: MIGRATION_STATUS_COMPLETED',
  '}',
  'migrations: {',
  '  key: 4',
  '  value: MIGRATION_STATUS_COMPLETED',
  '}',
  'migrations: {',
  '  key: 5',
  '  value: MIGRATION_STATUS_COMPLETED',
  '}',
  'migrations: {',
  '  key: 11',
  '  value: MIGRATION_STATUS_COMPLETED',
  '}',
  ''
].join('\n');

function ensureIsolatedProfileOnboardingState(cliAppDataDir, isolatedDir, options = {}) {
  const fsImpl = options._fs || fs;
  const runtimePlatform = options._platform || options.platform || process.platform;
  const dstStatePath = path.join(isolatedDir, 'jetski_state.pbtxt');
  try {
    if (fsImpl.existsSync(dstStatePath)) return;
    const crypto = require('crypto');
    const newUuid = typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : crypto.randomBytes(16).toString('hex');
    const srcStatePath = cliAppDataDir ? path.join(cliAppDataDir, 'jetski_state.pbtxt') : '';
    let content = '';
    if (srcStatePath && fsImpl.existsSync(srcStatePath) && typeof fsImpl.readFileSync === 'function') {
      const raw = String(fsImpl.readFileSync(srcStatePath, 'utf8') || '');
      if (raw.includes('post_onboarding')) {
        content = /installation_uuid\s*:\s*"[^"]*"/.test(raw)
          ? raw.replace(/installation_uuid\s*:\s*"[^"]*"/, `installation_uuid: "${newUuid}"`)
          : `${raw.trimEnd()}\ninstallation_uuid: "${newUuid}"\n`;
      }
    }
    if (!content) {
      content = DEFAULT_ISOLATED_JETSKI_STATE_TEMPLATE.replace('__UUID__', newUuid);
    }
    writeSecureTokenFile(dstStatePath, content, { _fs: fsImpl, _platform: runtimePlatform });
  } catch {}
}

function syncIsolatedProfileSettings(cliAppDataDir, isolatedDir, targetCwd, options = {}) {
  const fsImpl = options._fs || fs;
  const runtimePlatform = options._platform || options.platform || process.platform;
  const srcSettings = cliAppDataDir ? path.join(cliAppDataDir, 'settings.json') : '';
  const dstSettings = path.join(isolatedDir, 'settings.json');
  try {
    let settingsObj = null;
    if (fsImpl.existsSync(dstSettings) && typeof fsImpl.readFileSync === 'function') {
      try { settingsObj = JSON.parse(fsImpl.readFileSync(dstSettings, 'utf8')); } catch { settingsObj = null; }
    } else if (srcSettings && fsImpl.existsSync(srcSettings) && typeof fsImpl.readFileSync === 'function') {
      try { settingsObj = JSON.parse(fsImpl.readFileSync(srcSettings, 'utf8')); } catch { settingsObj = null; }
      if (!settingsObj && typeof fsImpl.copyFileSync === 'function') {
        fsImpl.copyFileSync(srcSettings, dstSettings);
        if (runtimePlatform !== 'win32' && typeof fsImpl.chmodSync === 'function') {
          try { fsImpl.chmodSync(dstSettings, 0o600); } catch {}
        }
        return;
      }
    }
    if (!settingsObj || typeof settingsObj !== 'object' || Array.isArray(settingsObj)) {
      if (!targetCwd) return;
      settingsObj = { allowNonWorkspaceAccess: true, trustedWorkspaces: [] };
    }
    let mutated = !fsImpl.existsSync(dstSettings);
    if (settingsObj.allowNonWorkspaceAccess === undefined) {
      settingsObj.allowNonWorkspaceAccess = true;
      mutated = true;
    }
    if (targetCwd && typeof targetCwd === 'string' && targetCwd.trim()) {
      const resolvedCwd = path.resolve(targetCwd.trim());
      const existingList = Array.isArray(settingsObj.trustedWorkspaces)
        ? settingsObj.trustedWorkspaces.filter((x) => typeof x === 'string' && x.trim())
        : [];
      const normTarget = runtimePlatform === 'win32' ? resolvedCwd.toLowerCase() : resolvedCwd;
      const hasWorkspace = existingList.some((item) => {
        const normItem = runtimePlatform === 'win32' ? path.resolve(item).toLowerCase() : path.resolve(item);
        return normItem === normTarget;
      });
      if (!hasWorkspace) {
        existingList.push(resolvedCwd);
        settingsObj.trustedWorkspaces = existingList;
        mutated = true;
      }
    }
    if (mutated) {
      writeSecureTokenFile(dstSettings, JSON.stringify(settingsObj, null, 2), { _fs: fsImpl, _platform: runtimePlatform });
    }
  } catch {}
}

function inspectLatestIsolatedLogSuspension(isolatedDir, detectFn, options = {}) {
  if (typeof detectFn !== 'function') return null;
  const fsImpl = options._fs || fs;
  try {
    const logDir = path.join(isolatedDir, 'log');
    if (!fsImpl.existsSync(logDir) || typeof fsImpl.readdirSync !== 'function') return null;
    const files = fsImpl.readdirSync(logDir).filter((f) => /^cli-.*\.log$/i.test(f)).sort();
    if (!files.length) return null;
    const latestPath = path.join(logDir, files[files.length - 1]);
    const st = fsImpl.statSync(latestPath);
    if (!st || !st.isFile() || st.size <= 0) return null;
    const minUpdatedMs = Number(options.minLogMtimeMs || 0);
    if (minUpdatedMs > 0 && Number(st.mtimeMs || 0) < minUpdatedMs) return null;
    let tailText = '';
    if (typeof fsImpl.openSync === 'function' && typeof fsImpl.readSync === 'function' && typeof fsImpl.closeSync === 'function') {
      const readLen = Math.min(16384, st.size);
      const buf = Buffer.alloc(readLen);
      const fd = fsImpl.openSync(latestPath, 'r');
      try {
        const bytes = fsImpl.readSync(fd, buf, 0, readLen, Math.max(0, st.size - readLen));
        tailText = buf.subarray(0, bytes).toString('utf8');
      } finally {
        fsImpl.closeSync(fd);
      }
    } else if (typeof fsImpl.readFileSync === 'function') {
      tailText = String(fsImpl.readFileSync(latestPath, 'utf8') || '').slice(-16384);
    }
    return detectFn(tailText);
  } catch {
    return null;
  }
}

function pruneStaleCliRunnerScripts(stateDir, options = {}) {
  const fsImpl = options._fs || fs;
  const maxAgeMs = Number.isFinite(options.maxAgeMs) ? options.maxAgeMs : 3600 * 1000;
  const nowMs = Date.now();
  try {
    const entries = fsImpl.readdirSync(stateDir);
    for (const name of entries) {
      if (!/^launch-cli-runner-.*\.cmd$/i.test(name) && !/^last-cli-cwd-.*\.txt$/i.test(name)) continue;
      const fullPath = path.join(stateDir, name);
      try {
        const st = fsImpl.statSync(fullPath);
        if (st && st.isFile() && (nowMs - Number(st.mtimeMs || 0)) > maxAgeMs) {
          fsImpl.unlinkSync(fullPath);
        }
      } catch {}
    }
  } catch {}
}

function collectAccountAliasesLower(acc) {
  const aliases = new Set();
  if (!acc || typeof acc !== 'object') return aliases;
  const singleFields = [acc.alias, acc.label, acc.nickname, acc.displayName, acc.name];
  for (const raw of singleFields) {
    if (typeof raw === 'string' && raw.trim()) {
      aliases.add(raw.trim().toLowerCase());
    }
  }
  if (Array.isArray(acc.aliases)) {
    for (const raw of acc.aliases) {
      if (typeof raw === 'string' && raw.trim()) {
        aliases.add(raw.trim().toLowerCase());
      }
    }
  }
  return aliases;
}

function matchAccountRecord(accounts, queryRaw, normalizeEmailFn) {
  const map = accounts && typeof accounts === 'object' ? accounts : {};
  const trimmed = String(queryRaw || '').trim();
  const qLower = trimmed.toLowerCase();
  const queryNorm = typeof normalizeEmailFn === 'function' ? normalizeEmailFn(trimmed) : qLower;
  const available = Object.keys(map);

  const entries = [];
  for (const [accKey, acc] of Object.entries(map)) {
    if (!acc || typeof acc !== 'object') continue;
    const keyLower = String(accKey || '').trim().toLowerCase();
    const emailStr = String(acc.email || accKey || '').trim();
    const emailLower = emailStr.toLowerCase();
    const localParts = new Set();
    if (emailLower) localParts.add(emailLower.includes('@') ? emailLower.split('@')[0] : emailLower);
    if (keyLower) localParts.add(keyLower.includes('@') ? keyLower.split('@')[0] : keyLower);
    const aliases = collectAccountAliasesLower(acc);
    entries.push({
      accKey,
      acc,
      emailDisplay: emailStr || accKey,
      keyLower,
      emailLower,
      localParts,
      aliases
    });
  }

  if (queryNorm && map[queryNorm] && typeof map[queryNorm] === 'object') {
    return { ok: true, account: map[queryNorm], matchStage: 'exact_email' };
  }
  const exactEmailMatches = entries.filter((e) => e.keyLower === qLower || e.emailLower === qLower);
  if (exactEmailMatches.length === 1) {
    return { ok: true, account: exactEmailMatches[0].acc, matchStage: 'exact_email' };
  }
  if (exactEmailMatches.length >= 2) {
    const candidates = exactEmailMatches.map((e) => e.emailDisplay);
    return {
      ok: false,
      code: 'ACCOUNT_AMBIGUOUS',
      error: `账号标识 "${trimmed}" 匹配到多个账号 (${candidates.join(', ')})，请使用完整邮箱精确指定`,
      targetAccount: trimmed,
      candidates
    };
  }

  const exactLocalOrAliasMatches = entries.filter(
    (e) => e.localParts.has(qLower) || e.aliases.has(qLower)
  );
  if (exactLocalOrAliasMatches.length === 1) {
    return { ok: true, account: exactLocalOrAliasMatches[0].acc, matchStage: 'exact_local_or_alias' };
  }
  if (exactLocalOrAliasMatches.length >= 2) {
    const candidates = exactLocalOrAliasMatches.map((e) => e.emailDisplay);
    return {
      ok: false,
      code: 'ACCOUNT_AMBIGUOUS',
      error: `账号标识 "${trimmed}" 匹配到多个账号 (${candidates.join(', ')})，请使用完整邮箱精确指定`,
      targetAccount: trimmed,
      candidates
    };
  }

  const prefixMatches = entries.filter((e) => {
    if (e.emailLower.startsWith(qLower) || e.keyLower.startsWith(qLower)) return true;
    for (const alias of e.aliases) {
      if (alias.startsWith(qLower)) return true;
    }
    return false;
  });
  if (prefixMatches.length === 1) {
    return { ok: true, account: prefixMatches[0].acc, matchStage: 'unique_prefix' };
  }
  if (prefixMatches.length >= 2) {
    const candidates = prefixMatches.map((e) => e.emailDisplay);
    return {
      ok: false,
      code: 'ACCOUNT_AMBIGUOUS',
      error: `账号前缀 "${trimmed}" 存在歧义，匹配到多个账号 (${candidates.join(', ')})，请使用完整邮箱精确指定`,
      targetAccount: trimmed,
      candidates
    };
  }

  return {
    ok: false,
    code: 'ACCOUNT_NOT_FOUND',
    error: `未在多账号管理器中找到指定账号: ${trimmed}${available.length > 0 ? ` (可用账号: ${available.join(', ')})` : ' (暂无已配置账号)'}`,
    targetAccount: trimmed
  };
}

const WINDOWS_RESERVED_PROFILE_NAMES = new Set([
  'con', 'prn', 'aux', 'nul',
  'com1', 'com2', 'com3', 'com4', 'com5', 'com6', 'com7', 'com8', 'com9',
  'lpt1', 'lpt2', 'lpt3', 'lpt4', 'lpt5', 'lpt6', 'lpt7', 'lpt8', 'lpt9'
]);

const LEGACY_SAFE_PROFILE_EMAIL_RE = /^[a-z0-9._-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)*$/;

function isDirectChildProfileDirSafe(baseDir, targetDir) {
  if (!baseDir || !targetDir) return false;
  const resolvedBase = path.resolve(String(baseDir));
  const resolvedTarget = path.resolve(String(targetDir));
  const rel = path.relative(resolvedBase, resolvedTarget);
  if (!rel || rel === '.' || rel === '..' || rel.startsWith('..') || path.isAbsolute(rel)) {
    return false;
  }
  if (rel.includes('/') || rel.includes('\\')) {
    return false;
  }
  if (WINDOWS_RESERVED_PROFILE_NAMES.has(rel.toLowerCase())) {
    return false;
  }
  return true;
}

function buildLegacyProfileDirName(emailRaw) {
  const emailLower = String(emailRaw || '').trim().toLowerCase();
  if (!emailLower || emailLower.includes('..') || !LEGACY_SAFE_PROFILE_EMAIL_RE.test(emailLower)) {
    return null;
  }
  const candidate = emailLower.replace(/[@.]/g, '_');
  if (!candidate || candidate.length > 120 || WINDOWS_RESERVED_PROFILE_NAMES.has(candidate)) {
    return null;
  }
  return candidate;
}

function buildHashedProfileDirName(emailRaw) {
  const emailLower = String(emailRaw || '').trim().toLowerCase();
  const hash = crypto.createHash('sha256').update(emailLower).digest('hex').slice(0, 12);
  let prefix = emailLower
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  if (!prefix || WINDOWS_RESERVED_PROFILE_NAMES.has(prefix)) {
    prefix = 'account';
  }
  return `${prefix}_${hash}`;
}

function inspectProfileDirOwner(dirPath, fsImpl = fs) {
  const result = { exists: false, ownerEmail: null, hasTokenFile: false };
  if (!dirPath) return result;
  try {
    if (typeof fsImpl.existsSync === 'function' && !fsImpl.existsSync(dirPath)) {
      return result;
    }
    result.exists = true;
    const tokenNames = [
      'antigravity-oauth-token',
      'antigravity-unified-oauth-token',
      'jetski-standalone-oauth-token'
    ];
    for (const name of tokenNames) {
      const fp = path.join(dirPath, name);
      try {
        if (typeof fsImpl.existsSync === 'function' && !fsImpl.existsSync(fp)) continue;
        if (typeof fsImpl.readFileSync !== 'function') continue;
        const raw = fsImpl.readFileSync(fp, 'utf8');
        result.hasTokenFile = true;
        const parsed = JSON.parse(String(raw || ''));
        const owner = typeof parsed?.id_token_email === 'string' ? parsed.id_token_email.trim().toLowerCase() : '';
        if (owner) {
          result.ownerEmail = owner;
          return result;
        }
      } catch {
        if (typeof fsImpl.existsSync === 'function' && fsImpl.existsSync(fp)) {
          result.hasTokenFile = true;
        }
      }
    }
  } catch {}
  return result;
}

function resolveSafeCliProfileDir(emailRaw, options = {}) {
  const fsImpl = options._fs || fs;
  const profilesBaseDir = path.resolve(String(options.profilesBaseDir || ''));
  const emailLower = String(emailRaw || '').trim().toLowerCase();
  if (!emailLower) {
    return {
      ok: false,
      code: 'INVALID_PROFILE_PATH',
      error: '账号邮箱为空，无法构建隔离 Profile 目录'
    };
  }

  const legacyName = buildLegacyProfileDirName(emailLower);
  const hashedName = buildHashedProfileDirName(emailLower);
  let hasStoreCollision = false;
  if (legacyName && options.accounts && typeof options.accounts === 'object') {
    for (const [accKey, acc] of Object.entries(options.accounts)) {
      if (!acc || typeof acc !== 'object') continue;
      const otherEmail = String(acc.email || accKey || '').trim().toLowerCase();
      if (!otherEmail || otherEmail === emailLower) continue;
      if (buildLegacyProfileDirName(otherEmail) === legacyName) {
        hasStoreCollision = true;
        break;
      }
    }
  }

  let selectedDirName = hashedName;
  let usedLegacy = false;
  if (legacyName) {
    const legacyDir = path.resolve(profilesBaseDir, legacyName);
    if (isDirectChildProfileDirSafe(profilesBaseDir, legacyDir)) {
      const ownerInfo = inspectProfileDirOwner(legacyDir, fsImpl);
      if (ownerInfo.ownerEmail === emailLower) {
        selectedDirName = legacyName;
        usedLegacy = true;
      } else if (!ownerInfo.ownerEmail && !ownerInfo.hasTokenFile && !hasStoreCollision) {
        selectedDirName = legacyName;
        usedLegacy = true;
      }
    }
  }

  const isolatedDir = path.resolve(profilesBaseDir, selectedDirName);
  if (!isDirectChildProfileDirSafe(profilesBaseDir, isolatedDir)) {
    return {
      ok: false,
      code: 'INVALID_PROFILE_PATH',
      error: `隔离 Profile 目录越界或非法: ${selectedDirName}`
    };
  }

  return {
    ok: true,
    dirName: selectedDirName,
    isolatedDir,
    usedLegacy,
    collisionAvoided: !usedLegacy
  };
}

async function resolveCliAccountProfile(accountQuery, options = {}) {
  const fsImpl = options._fs || fs;
  const runtimePlatform = options._platform || options.platform || process.platform;
  const home = options.homeDir || process.env.USERPROFILE || os.homedir();
  const cliAppDataDir = options.cliAppDataDir || path.join(home, '.gemini', 'antigravity-cli');
  const profilesBaseDir = options.cliProfilesDir || path.join(cliAppDataDir, 'profiles');
  const effectiveStateDir = resolveLauncherStateDir(options);
  const envObj = options.env || options._env || process.env;

  let targetAccount = accountQuery || options.account || options.email || null;
  if (!targetAccount) {
    try {
      const { getPluginSettings } = require('./meter-collector');
      const settingsSnap = getPluginSettings({ stateDir: effectiveStateDir });
      if (settingsSnap?.cliAccountEmail) {
        targetAccount = settingsSnap.cliAccountEmail;
      }
    } catch {}
  }

  if (!targetAccount || typeof targetAccount !== 'string' || !targetAccount.trim()) {
    return { ok: true, isolated: false, email: null, isolatedDir: null, accountRecord: null };
  }

  const queryRaw = targetAccount.trim();
  const { getSharedAccountsManager, normalizeEmail, detectAccountSuspendedSignal } = require('./meter-accounts');
  const mgr = getSharedAccountsManager({
    stateDir: effectiveStateDir,
    forceNew: Boolean(options.stateDir || envObj?.AG_METER_STATE_DIR)
  });
  const store = mgr.loadStore();
  const accounts = store.accounts || {};

  const matchRes = matchAccountRecord(accounts, queryRaw, normalizeEmail);
  if (!matchRes.ok) {
    return matchRes;
  }
  const matchedAccount = matchRes.account;

  let cred = { ...(matchedAccount.credential || {}) };
  if (!cred.accessToken && !cred.refreshToken) {
    return {
      ok: false,
      code: 'ACCOUNT_NO_CREDENTIALS',
      error: `账号 ${matchedAccount.email} 暂无可用凭据，请先在面板多账号管理中登录或重新授权`,
      email: matchedAccount.email
    };
  }

  const profileDirRes = resolveSafeCliProfileDir(matchedAccount.email, {
    profilesBaseDir,
    accounts,
    _fs: fsImpl
  });
  if (!profileDirRes.ok) {
    return {
      ok: false,
      code: profileDirRes.code || 'INVALID_PROFILE_PATH',
      error: profileDirRes.error || '无法解析安全的隔离账号目录',
      email: matchedAccount.email
    };
  }
  const isolatedDir = profileDirRes.isolatedDir;
  const appDataSubdir = computeGeminiRelativeAppDataSubdir(home, isolatedDir);

  if (options.allowSuspendedAccount !== true) {
    const storeSusp = detectAccountSuspendedSignal(matchedAccount)
      || detectAccountSuspendedSignal(matchedAccount.quotaError || matchedAccount.lastQuotaError || matchedAccount.authError);
    const logSusp = !storeSusp
      ? inspectLatestIsolatedLogSuspension(isolatedDir, detectAccountSuspendedSignal, {
          _fs: fsImpl,
          minLogMtimeMs: Number(matchedAccount.updatedAt || 0)
        })
      : null;
    const suspHit = storeSusp || logSusp;
    if (suspHit && suspHit.suspended) {
      if (!storeSusp && !options._fs && typeof mgr.markAccountSuspended === 'function') {
        try { mgr.markAccountSuspended(matchedAccount.email, suspHit.reason); } catch {}
      }
      return {
        ok: false,
        code: 'ACCOUNT_SUSPENDED',
        error: `账号 ${matchedAccount.email} 已被服务端停用 (ToS HTTP 403)，无法发起模型对话，请切换其他可用账号`,
        suspendedReason: suspHit.reason,
        email: matchedAccount.email
      };
    }
  }

  const rawExpiresMs = cred.expiresAt
    ? (typeof cred.expiresAt === 'number' ? cred.expiresAt : Date.parse(String(cred.expiresAt)))
    : NaN;
  const needsTokenRefresh = !cred.accessToken || (Number.isFinite(rawExpiresMs) && (rawExpiresMs - Date.now() < 5 * 60 * 1000));
  const canAutoRefresh = options.autoRefreshToken !== false
    && Boolean(cred.refreshToken)
    && (
      typeof options._refreshAccountToken === 'function'
      || (
        process.env.AG_METER_TEST_MODE !== '1'
        && !options._fs
        && !/^mock_/i.test(String(cred.refreshToken))
        && !/^mock_/i.test(String(cred.accessToken || ''))
      )
    );
  if (needsTokenRefresh && canAutoRefresh) {
    try {
      const refreshed = typeof options._refreshAccountToken === 'function'
        ? await options._refreshAccountToken(matchedAccount.email, matchedAccount)
        : await mgr.ensureFreshTokenForAccount(matchedAccount.email, { directQueryEnabled: true });
      if (refreshed && typeof refreshed === 'object' && refreshed.accessToken) {
        cred = {
          ...cred,
          ...refreshed,
          refreshToken: refreshed.refreshToken || cred.refreshToken
        };
      }
    } catch (refreshErr) {
      const errSusp = detectAccountSuspendedSignal(refreshErr?.message || refreshErr);
      if (errSusp?.suspended && options.allowSuspendedAccount !== true) {
        return {
          ok: false,
          code: 'ACCOUNT_SUSPENDED',
          error: `账号 ${matchedAccount.email} 已被服务端停用 (ToS HTTP 403)，无法发起模型对话，请切换其他可用账号`,
          suspendedReason: errSusp.reason,
          email: matchedAccount.email
        };
      }
      const alreadyExpired = !cred.accessToken || (Number.isFinite(rawExpiresMs) && rawExpiresMs <= Date.now());
      if (refreshErr?.isAuthInvalid && alreadyExpired) {
        return {
          ok: false,
          code: 'ACCOUNT_AUTH_INVALID',
          error: `账号 ${matchedAccount.email} 授权凭据已失效 (${refreshErr.message || 'invalid_grant'})，请先在多账号管理中重新登录授权`,
          email: matchedAccount.email
        };
      }
    }
  }

  try {
    ensureSecureProfileDir(isolatedDir, { _fs: fsImpl, _platform: runtimePlatform });
    unlinkLegacyProfileSymlinksSafely(isolatedDir, { _fs: fsImpl, _platform: runtimePlatform });

    const finalExpiresMs = cred.expiresAt
      ? (typeof cred.expiresAt === 'number' ? cred.expiresAt : Date.parse(String(cred.expiresAt)))
      : NaN;
    const isoExpiry = Number.isFinite(finalExpiresMs)
      ? new Date(finalExpiresMs).toISOString()
      : new Date(Date.now() + 3600000).toISOString();

    const tokenFile = path.join(isolatedDir, 'antigravity-oauth-token');
    const unifiedTokenFile = path.join(isolatedDir, 'antigravity-unified-oauth-token');
    const standaloneTokenFile = path.join(isolatedDir, 'jetski-standalone-oauth-token');
    const tokenPayload = {
      token: {
        access_token: cred.accessToken || '',
        token_type: 'Bearer',
        refresh_token: cred.refreshToken || '',
        expiry: isoExpiry
      },
      auth_method: 'consumer',
      id_token_email: matchedAccount.email,
      id_token: cred.idToken || ''
    };
    const serializedTokenPayload = JSON.stringify(tokenPayload, null, 2);

    for (const name of ['antigravity-oauth-token', 'antigravity-unified-oauth-token', 'jetski-standalone-oauth-token']) {
      writeSecureTokenFile(path.join(isolatedDir, name), serializedTokenPayload, { _fs: fsImpl, _platform: runtimePlatform });
    }
    writeSecureTokenFile(path.join(isolatedDir, 'keyring-marker-disabled'), '1', { _fs: fsImpl, _platform: runtimePlatform });

    ensureIsolatedProfileOnboardingState(cliAppDataDir, isolatedDir, { _fs: fsImpl, _platform: runtimePlatform });
    syncIsolatedProfileSettings(cliAppDataDir, isolatedDir, options.cwd || null, { _fs: fsImpl, _platform: runtimePlatform });

    return {
      ok: true,
      isolated: true,
      email: matchedAccount.email,
      accountRecord: { ...matchedAccount, credential: cred },
      isolatedDir,
      appDataSubdir,
      tokenFile,
      unifiedTokenFile,
      standaloneTokenFile
    };
  } catch (err) {
    return {
      ok: false,
      code: 'PROFILE_PREPARE_ERROR',
      error: `准备独立账号运行目录失败: ${err?.message || err}`,
      email: matchedAccount.email
    };
  }
}

const POSIX_PROXY_ENV_PAIRS = [
  ['HTTP_PROXY', 'http_proxy'],
  ['HTTPS_PROXY', 'https_proxy'],
  ['ALL_PROXY', 'all_proxy'],
  ['NO_PROXY', 'no_proxy']
];

function syncDualCaseProxyEnv(envObj) {
  if (!envObj || typeof envObj !== 'object') return envObj;
  for (const [upperKey, lowerKey] of POSIX_PROXY_ENV_PAIRS) {
    const upperVal = typeof envObj[upperKey] === 'string' && envObj[upperKey].trim()
      ? envObj[upperKey]
      : '';
    const lowerVal = typeof envObj[lowerKey] === 'string' && envObj[lowerKey].trim()
      ? envObj[lowerKey]
      : '';
    if (upperVal && !lowerVal) {
      envObj[lowerKey] = upperVal;
    } else if (lowerVal && !upperVal) {
      envObj[upperKey] = lowerVal;
    }
  }
  return envObj;
}

function matchModelContextPreference(prefs, modelName) {
  if (!prefs || typeof prefs !== 'object' || Array.isArray(prefs)) return null;
  const mLower = String(modelName || '').trim().toLowerCase();
  if (!mLower) return null;
  const prefixCandidates = [];
  for (const [rawKey, pref] of Object.entries(prefs)) {
    if (!pref || typeof pref !== 'object' || Array.isArray(pref)) continue;
    const keyLower = String(rawKey || '').trim().toLowerCase();
    if (!keyLower) continue;
    if (keyLower === mLower) {
      return pref;
    }
    prefixCandidates.push({ keyLower, pref });
  }
  prefixCandidates.sort((a, b) => b.keyLower.length - a.keyLower.length);
  for (const entry of prefixCandidates) {
    if (mLower.startsWith(entry.keyLower)) {
      return entry.pref;
    }
  }
  return null;
}

async function launchCliSession(options = {}, ownerHwnd = 0) {
  const effectiveStateDir = resolveLauncherStateDir(options);
  const optionsWithStateDir = options.stateDir
    ? options
    : { ...options, stateDir: effectiveStateDir };

  const cliInfo = resolveCliExecutable(options.cliPath, optionsWithStateDir);
  if (!cliInfo.ok) {
    return cliInfo;
  }

  const wsInfo = await resolveCliWorkspace(optionsWithStateDir);
  if (!wsInfo.ok) {
    return wsInfo;
  }

  const accProfile = await resolveCliAccountProfile(options.account || options.email, {
    ...optionsWithStateDir,
    cwd: wsInfo.cwd
  });
  if (!accProfile.ok) {
    return accProfile;
  }

  const cwd = wsInfo.cwd;
  const model = sanitizeCliModelName(options.model, DEFAULT_CLI_MODEL);
  const extraArgs = Array.isArray(options.args)
    ? options.args.filter(a => typeof a === 'string' && a.trim().length > 0 && !/[\x00-\x1f\x7f]/.test(a))
    : [];

  const appDataCliFlag = (accProfile.isolated && accProfile.appDataSubdir)
    ? `--app_data_dir=${accProfile.appDataSubdir}`
    : null;
  const cliArgs = [
    ...(appDataCliFlag ? [appDataCliFlag] : []),
    '--model',
    model,
    ...extraArgs
  ];
  const env = syncDualCaseProxyEnv(buildCliProxyEnv(options.env || process.env, optionsWithStateDir));

  if (accProfile.isolated) {
    env.JETSKI_APP_DATA_DIR = accProfile.isolatedDir;
    env.AGY_CLI_FORCE_FILE_TOKEN_STORAGE = '1';
    env.AG_CLI_ACCOUNT_EMAIL = accProfile.email;
    delete env.JETSKI_OAUTH_TOKEN;
  }
  delete env.NO_COLOR;
  env.TERM = 'xterm-256color';
  env.COLORTERM = 'truecolor';

  let modelContextPreference = null;
  try {
    const { getPluginSettings } = require('./meter-collector');
    const fsImpl = options._fs || fs;
    const envObj = options.env || options._env || process.env;
    let prefStateDir = effectiveStateDir;
    if (
      !options.stateDir
      && !envObj?.AG_METER_STATE_DIR
      && !isExistingFileWithFs(path.join(effectiveStateDir, 'custom_plan_v1.json'), fsImpl)
      && options.agDir
      && isExistingFileWithFs(path.join(options.agDir, 'custom_plan_v1.json'), fsImpl)
    ) {
      prefStateDir = options.agDir;
    }
    const settingsSnap = getPluginSettings({ stateDir: prefStateDir });
    const prefs = settingsSnap?.contextPreferences || {};
    modelContextPreference = matchModelContextPreference(prefs, model);
    if (!modelContextPreference && settingsSnap?.contextUnifiedPreference?.mode && settingsSnap.contextUnifiedPreference.mode !== 'default') {
      modelContextPreference = settingsSnap.contextUnifiedPreference;
    }
    if (modelContextPreference) {
      env.AG_METER_CLI_MODEL_CONTEXT = JSON.stringify({
        sessionId: options.sessionId || null,
        model,
        mode: modelContextPreference.mode,
        limitTokens: modelContextPreference.limitTokens ?? null
      });
      if (modelContextPreference.mode === 'fixed' && Number.isFinite(Number(modelContextPreference.limitTokens))) {
        env.AG_CONTEXT_LIMIT = String(Math.round(Number(modelContextPreference.limitTokens)));
      }
    }
  } catch {}
  if (options.sessionId) {
    env.AG_CLI_SESSION_ID = String(options.sessionId);
  }

  if (options.dryRun === true) {
    const rawPreviewToken = accProfile.isolated
      ? (accProfile.accountRecord?.credential?.accessToken || options.env?.JETSKI_OAUTH_TOKEN)
      : env.JETSKI_OAUTH_TOKEN;
    return maskLaunchCliResultForDisplay({
      ok: true,
      dryRun: true,
      cliPath: cliInfo.cliPath,
      exePath: cliInfo.exePath,
      cliSource: cliInfo.source,
      cwd,
      cwdSource: wsInfo.source,
      model,
      account: accProfile.isolated ? accProfile.email : null,
      isolatedDir: accProfile.isolated ? accProfile.isolatedDir : null,
      keyringBypassed: accProfile.isolated === true,
      modelContextPreference,
      args: cliArgs,
      env: {
        NO_COLOR: env.NO_COLOR,
        TERM: env.TERM,
        COLORTERM: env.COLORTERM,
        HTTP_PROXY: env.HTTP_PROXY,
        http_proxy: env.http_proxy,
        HTTPS_PROXY: env.HTTPS_PROXY,
        https_proxy: env.https_proxy,
        ALL_PROXY: env.ALL_PROXY,
        all_proxy: env.all_proxy,
        NO_PROXY: env.NO_PROXY,
        no_proxy: env.no_proxy,
        AG_METER_CLI_MODEL_CONTEXT: env.AG_METER_CLI_MODEL_CONTEXT,
        AG_CONTEXT_LIMIT: env.AG_CONTEXT_LIMIT,
        AG_CLI_SESSION_ID: env.AG_CLI_SESSION_ID,
        JETSKI_APP_DATA_DIR: env.JETSKI_APP_DATA_DIR,
        AGY_CLI_FORCE_FILE_TOKEN_STORAGE: env.AGY_CLI_FORCE_FILE_TOKEN_STORAGE,
        JETSKI_OAUTH_TOKEN: maskSecretToken(rawPreviewToken),
        AG_CLI_ACCOUNT_EMAIL: env.AG_CLI_ACCOUNT_EMAIL
      }
    });
  }

  try {
    const runtimePlatform = options.platform || process.platform;
    if (runtimePlatform === 'win32') {
      const stateDir = effectiveStateDir;
      const spawnFn = typeof options._spawn === 'function' ? options._spawn : spawn;
      const execFileFn = typeof options._execFile === 'function' ? options._execFile : execFile;
      const helperResolution = resolveHelperExecutable(options);
      const helperExe = helperResolution.ok ? helperResolution.helperPath : null;
      const helperSha = helperResolution.helperSha256;
      let netfxCheck = { available: false, release: null, reason: 'helper_not_found' };
      if (helperExe) {
        try {
          netfxCheck = typeof options._checkNetFx === 'function'
            ? options._checkNetFx()
            : checkNetFramework45Available({
              _platform: options._platform,
              _queryRegistry: options._queryRegistry,
              _execFileSync: options._execFileSync,
              _env: options._env
            });
        } catch {
          netfxCheck = { available: false, release: null, reason: 'netfx_unavailable' };
        }
      }

      const inTestEnv = isCliLauncherTestEnv(options._env || process.env);
      const willUseHelper = Boolean(helperExe && netfxCheck && netfxCheck.available);
      if (inTestEnv) {
        const helperBlocked = willUseHelper && !hasInjectedLauncherExecFile(options) && !hasInjectedLauncherSpawn(options);
        const directFallbackBlocked = !willUseHelper && !hasInjectedLauncherSpawn(options);
        if (helperBlocked || directFallbackBlocked) {
          return {
            ok: false,
            code: 'BLOCKED_IN_TEST_MODE',
            blockedInTestMode: true,
            error: 'Blocked external terminal launch in test mode without mock spawn',
            cliPath: cliInfo.cliPath,
            cwd
          };
        }
      }

      fs.mkdirSync(stateDir, { recursive: true });
      pruneStaleCliRunnerScripts(stateDir);
      const launchToken = `${process.pid}-${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
      const runnerBat = path.join(stateDir, `launch-cli-runner-${launchToken}.cmd`);
      const probeFile = path.join(stateDir, `last-cli-cwd-${launchToken}.txt`);

      const extraArgsStr = extraArgs.map(a => `"${escapeCmdDoubleQuotedValue(a)}"`).join(' ');
      const launchTarget = cliInfo.cliPath || cliInfo.exePath;
      const safeLaunchTarget = escapeCmdDoubleQuotedValue(launchTarget);
      const safeModelForCmd = escapeCmdDoubleQuotedValue(model);
      const isWrapperScript = /\.(cmd|bat)$/i.test(String(launchTarget));
      const cmdPreSetLines = [];
      let invokeTargetToken = `"${safeLaunchTarget}"`;
      let appDataArgToken = appDataCliFlag ? `"${escapeCmdDoubleQuotedValue(appDataCliFlag)}"` : '';
      const invokeExtraTokens = [];
      if (isWrapperScript) {
        if (String(launchTarget).includes('%')) {
          cmdPreSetLines.push(`set "AG_CLI_CMD_TARGET=${safeLaunchTarget}"`);
          invokeTargetToken = '"%%AG_CLI_CMD_TARGET%%"';
        }
        if (appDataCliFlag && String(appDataCliFlag).includes('%')) {
          cmdPreSetLines.push(`set "AG_CLI_CMD_APPDATA=${escapeCmdDoubleQuotedValue(appDataCliFlag)}"`);
          appDataArgToken = '"%%AG_CLI_CMD_APPDATA%%"';
        }
        for (let i = 0; i < extraArgs.length; i++) {
          const escapedArg = escapeCmdDoubleQuotedValue(extraArgs[i]);
          if (extraArgs[i].includes('%')) {
            const varName = `AG_CLI_CMD_ARG_${i}`;
            cmdPreSetLines.push(`set "${varName}=${escapedArg}"`);
            invokeExtraTokens.push(`"%%${varName}%%"`);
          } else {
            invokeExtraTokens.push(`"${escapedArg}"`);
          }
        }
      } else {
        for (const arg of extraArgs) {
          invokeExtraTokens.push(`"${escapeCmdDoubleQuotedValue(arg)}"`);
        }
      }
      const invokeParts = [
        ...(appDataArgToken ? [appDataArgToken] : []),
        '--model',
        `"${safeModelForCmd}"`,
        ...invokeExtraTokens
      ];
      const invokeLine = isWrapperScript
        ? `call ${invokeTargetToken} ${invokeParts.join(' ')}`
        : `${invokeTargetToken} ${invokeParts.join(' ')}`;
      const isolatedBatEnvLines = accProfile.isolated
        ? [
            `set "JETSKI_APP_DATA_DIR=${escapeCmdDoubleQuotedValue(accProfile.isolatedDir)}"`,
            'set "AGY_CLI_FORCE_FILE_TOKEN_STORAGE=1"',
            `set "AG_CLI_ACCOUNT_EMAIL=${escapeCmdDoubleQuotedValue(accProfile.email)}"`,
            'set "JETSKI_OAUTH_TOKEN="'
          ]
        : [];
      const batContent = [
        '@echo off',
        'chcp 65001 >nul',
        ...isolatedBatEnvLines,
        ...cmdPreSetLines,
        'if not defined AG_CLI_PROBE_FILE goto :ag_skip_probe',
        '> "%AG_CLI_PROBE_FILE%" cd',
        ':ag_skip_probe',
        invokeLine,
        '(goto) 2>nul & del /f /q "%~f0" >nul 2>&1'
      ].join('\r\n') + '\r\n';
      fs.writeFileSync(runnerBat, batContent, { encoding: 'utf8', mode: 0o600 });

      env.AG_CLI_TARGET_EXE = cliInfo.exePath;
      env.AG_CLI_TARGET_MODEL = model;
      env.AG_CLI_TARGET_CWD = cwd;
      env.AG_CLI_RUNNER_BAT = runnerBat;
      env.AG_CLI_PROBE_FILE = probeFile;
      env.AG_CLI_EXTRA_ARGS = extraArgsStr;

      const resolvedOwnerHwnd = String(options.ownerHwnd || ownerHwnd || 0);
      env.AG_CLI_OWNER_HWND = resolvedOwnerHwnd;
      if (options.hostBounds && typeof options.hostBounds === 'object') {
        try {
          env.AG_CLI_HOST_BOUNDS = JSON.stringify(options.hostBounds);
        } catch {}
      } else {
        delete env.AG_CLI_HOST_BOUNDS;
      }

      if (willUseHelper) {
        const helperArgs = ['--cmd', runnerBat, '--cwd', cwd];
        if (resolvedOwnerHwnd && resolvedOwnerHwnd !== '0') {
          helperArgs.push('--owner', resolvedOwnerHwnd);
        }

        const helperResult = await new Promise((resolve) => {
          execFileFn(helperExe, helperArgs, {
            cwd,
            env,
            timeout: 5500,
            windowsHide: true
          }, (error, stdout, stderr) => {
            let parsed = null;
            const rawOut = (stdout || '').trim();
            const rawErr = (stderr || '').trim();
            if (rawOut) {
              try {
                parsed = JSON.parse(rawOut);
              } catch {
                const m = rawOut.match(/\{[\s\S]*\}/);
                if (m) {
                  try { parsed = JSON.parse(m[0]); } catch {}
                }
              }
            }

            if (parsed && typeof parsed === 'object') {
              if (error && parsed.ok === undefined) {
                parsed.ok = false;
              }
              if (error && !parsed.error) {
                parsed.error = error.message;
              }
              resolve(parsed);
            } else if (error) {
              resolve({
                ok: false,
                terminalSpawned: false,
                error: error.message,
                stderr: rawErr,
                stdout: rawOut
              });
            } else {
              resolve({
                ok: false,
                terminalSpawned: false,
                error: '解析辅助程序输出失败',
                stdout: rawOut
              });
            }
          });
        });

        const runtimeInfo = {
          launcherModulePath: __filename,
          launcherVersion: LAUNCHER_VERSION,
          helperPath: helperExe,
          helperSha256: helperSha,
          timestamp: new Date().toISOString()
        };

        if (helperResult.terminalSpawned === true || (helperResult.cmdPid && helperResult.cmdPid > 0)) {
          if (helperResult.ok === true) {
            return {
              ok: true,
              nativePlacement: true,
              fallback: false,
              terminalSpawned: true,
              cliAlive: helperResult.cliAlive !== false,
              windowLocated: helperResult.windowLocated !== false,
              isCentered: helperResult.isCentered === true,
              isForeground: helperResult.isForeground === true,
              pid: helperResult.cmdPid || helperResult.windowPid || null,
              probeFile,
              cliPath: cliInfo.cliPath,
              exePath: cliInfo.exePath,
              cliSource: cliInfo.source,
              cwd,
              cwdSource: wsInfo.source,
              model,
              account: accProfile.isolated ? accProfile.email : null,
              isolatedDir: accProfile.isolated ? accProfile.isolatedDir : null,
              keyringBypassed: accProfile.isolated === true,
              args: cliArgs,
              telemetry: helperResult,
              runtimeInfo
            };
          }

          return {
            ok: false,
            code: 'WINDOW_PLACEMENT_PARTIAL',
            nativePlacement: true,
            fallback: false,
            terminalSpawned: true,
            cliAlive: helperResult.cliAlive !== false,
            windowLocated: helperResult.windowLocated === true,
            isCentered: helperResult.isCentered === true,
            isForeground: helperResult.isForeground === true,
            error: helperResult.error || '终端已启动，但窗口定位或前台激活未达标',
            pid: helperResult.cmdPid || helperResult.windowPid || null,
            probeFile,
            cliPath: cliInfo.cliPath,
            exePath: cliInfo.exePath,
            cwd,
            account: accProfile.isolated ? accProfile.email : null,
            isolatedDir: accProfile.isolated ? accProfile.isolatedDir : null,
            keyringBypassed: accProfile.isolated === true,
            telemetry: helperResult,
            runtimeInfo
          };
        }

        if (inTestEnv && !hasInjectedLauncherSpawn(options)) {
          try { if (fs.existsSync(runnerBat)) fs.unlinkSync(runnerBat); } catch {}
          return {
            ok: false,
            code: 'BLOCKED_IN_TEST_MODE',
            blockedInTestMode: true,
            error: 'Blocked external terminal launch in test mode without mock spawn',
            cliPath: cliInfo.cliPath,
            cwd
          };
        }
        const fallbackChild = spawnDetachedSafely(() => spawnFn('cmd.exe', ['/d', '/k', runnerBat], {
          cwd,
          env,
          detached: true,
          stdio: 'ignore',
          windowsHide: false
        }), options.onSpawnError);

        return {
          ok: true,
          fallback: true,
          nativePlacement: false,
          terminalSpawned: true,
          windowLocated: false,
          isCentered: false,
          isForeground: false,
          fallbackReason: `原生辅助定位失败 (${helperResult.error || helperResult.stderr || '未知错误'})，已自动降级启动标准控制台`,
          pid: fallbackChild.pid || null,
          probeFile,
          cliPath: cliInfo.cliPath,
          exePath: cliInfo.exePath,
          cliSource: cliInfo.source,
          cwd,
          cwdSource: wsInfo.source,
          model,
          account: accProfile.isolated ? accProfile.email : null,
          isolatedDir: accProfile.isolated ? accProfile.isolatedDir : null,
          keyringBypassed: accProfile.isolated === true,
          args: cliArgs,
          telemetry: helperResult,
          runtimeInfo
        };
      }

      if (isCliLauncherTestEnv(options._env || process.env) && !hasInjectedLauncherSpawn(options)) {
        return {
          ok: false,
          code: 'BLOCKED_IN_TEST_MODE',
          blockedInTestMode: true,
          error: 'Blocked external terminal launch in test mode without mock spawn',
          cliPath: cliInfo.cliPath,
          cwd
        };
      }
      const child = spawnDetachedSafely(() => spawnFn('cmd.exe', ['/d', '/k', runnerBat], {
        cwd,
        env,
        detached: true,
        stdio: 'ignore',
        windowsHide: false
      }), options.onSpawnError);

      const skippedForNetFx = Boolean(helperExe && (!netfxCheck || !netfxCheck.available));
      return {
        ok: true,
        fallback: true,
        nativePlacement: false,
        terminalSpawned: true,
        windowLocated: false,
        isCentered: false,
        isForeground: false,
        ...(skippedForNetFx ? { netfxUnavailable: true } : {}),
        fallbackReason: skippedForNetFx
          ? '未检测到可用的 .NET Framework 4.5+ 运行时，已跳过辅助定位程序并改用标准控制台启动'
          : '未检测到原生定位辅助程序 (cli-window-helper.exe)，已改用标准控制台启动',
        pid: child.pid || null,
        probeFile,
        cliPath: cliInfo.cliPath,
        exePath: cliInfo.exePath,
        cliSource: cliInfo.source,
        cwd,
        cwdSource: wsInfo.source,
        model,
        account: accProfile.isolated ? accProfile.email : null,
        isolatedDir: accProfile.isolated ? accProfile.isolatedDir : null,
        keyringBypassed: accProfile.isolated === true,
        args: cliArgs,
        runtimeInfo: {
          launcherModulePath: __filename,
          launcherVersion: LAUNCHER_VERSION,
          helperPath: skippedForNetFx ? helperExe : null,
          fallback: true,
          ...(skippedForNetFx ? { netfxUnavailable: true, netfxRelease: netfxCheck?.release ?? null } : {})
        }
      };
    } else if (runtimePlatform === 'darwin') {
      const preferredShell = (env.SHELL && typeof env.SHELL === 'string' && fs.existsSync(env.SHELL))
        ? env.SHELL
        : (fs.existsSync('/bin/zsh') ? '/bin/zsh' : '/bin/bash');
      const safeShell = escapePosixArg(preferredShell);
      const safeCwd = escapePosixArg(cwd);
      const safeCli = escapePosixArg(cliInfo.exePath);
      const safeArgs = cliArgs.map(escapePosixArg).join(' ');
      const envAssigns = [
        `TERM=${escapePosixArg(env.TERM)}`,
        `COLORTERM=${escapePosixArg(env.COLORTERM)}`
      ];
      if (accProfile.isolated) {
        envAssigns.push(`JETSKI_APP_DATA_DIR=${escapePosixArg(accProfile.isolatedDir)}`);
        envAssigns.push('AGY_CLI_FORCE_FILE_TOKEN_STORAGE=1');
        envAssigns.push(`AG_CLI_ACCOUNT_EMAIL=${escapePosixArg(accProfile.email)}`);
      }
      for (const k of [
        'HTTP_PROXY',
        'http_proxy',
        'HTTPS_PROXY',
        'https_proxy',
        'ALL_PROXY',
        'all_proxy',
        'NO_PROXY',
        'no_proxy',
        'AG_METER_CLI_MODEL_CONTEXT',
        'AG_CONTEXT_LIMIT',
        'AG_CLI_SESSION_ID'
      ]) {
        if (env[k]) envAssigns.push(`${k}=${escapePosixArg(env[k])}`);
      }
      const shellCmd = accProfile.isolated
        ? `cd ${safeCwd} && unset NO_COLOR && unset JETSKI_OAUTH_TOKEN && export ${envAssigns.join(' ')} && ${safeCli} ${safeArgs}; exec ${safeShell} -l`
        : `cd ${safeCwd} && unset NO_COLOR && export ${envAssigns.join(' ')} && ${safeCli} ${safeArgs}; exec ${safeShell} -l`;
      const escapedScriptCmd = escapeAppleScriptString(shellCmd);
      const appleScript = `tell application "Terminal"\n  do script "${escapedScriptCmd}"\n  activate\nend tell`;

      if (options._inspectAppleScript === true) {
        return maskLaunchCliResultForDisplay({
          ok: true,
          dryRun: true,
          terminal: 'Terminal.app',
          shell: preferredShell,
          shellCmd,
          appleScript,
          cliPath: cliInfo.cliPath,
          exePath: cliInfo.exePath,
          cliSource: cliInfo.source,
          cwd,
          cwdSource: wsInfo.source,
          model,
          account: accProfile.isolated ? accProfile.email : null,
          isolatedDir: accProfile.isolated ? accProfile.isolatedDir : null,
          keyringBypassed: accProfile.isolated === true,
          args: cliArgs
        });
      }

      if (isCliLauncherTestEnv(options._env || process.env) && !hasInjectedLauncherSpawn(options)) {
        return {
          ok: false,
          code: 'BLOCKED_IN_TEST_MODE',
          blockedInTestMode: true,
          error: 'Blocked external terminal launch in test mode without mock spawn',
          cliPath: cliInfo.cliPath,
          cwd
        };
      }

      const spawner = typeof options._spawn === 'function' ? options._spawn : spawn;
      const child = spawnDetachedSafely(() => spawner('osascript', ['-e', appleScript], {
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
        env
      }), options.onSpawnError);

      return {
        ok: true,
        nativePlacement: false,
        fallback: false,
        terminal: 'Terminal.app',
        shell: preferredShell,
        pid: child.pid || null,
        cliPath: cliInfo.cliPath,
        exePath: cliInfo.exePath,
        cliSource: cliInfo.source,
        cwd,
        cwdSource: wsInfo.source,
        model,
        account: accProfile.isolated ? accProfile.email : null,
        isolatedDir: accProfile.isolated ? accProfile.isolatedDir : null,
        keyringBypassed: accProfile.isolated === true,
        args: cliArgs
      };
    } else if (runtimePlatform === 'linux') {
      const candidateTerminals = [
        { bin: 'x-terminal-emulator', buildArgs: cmd => ['-e', `bash -c ${escapePosixArg(cmd + '; exec bash')}`] },
        { bin: 'gnome-terminal', buildArgs: cmd => ['--', 'bash', '-c', `${cmd}; exec bash`] },
        { bin: 'konsole', buildArgs: cmd => ['-e', 'bash', '-c', `${cmd}; exec bash`] },
        { bin: 'xfce4-terminal', buildArgs: cmd => ['-x', 'bash', '-c', `${cmd}; exec bash`] },
        { bin: 'xterm', buildArgs: cmd => ['-e', 'bash', '-c', `${cmd}; exec bash`] }
      ];

      const safeCwd = escapePosixArg(cwd);
      const safeCli = escapePosixArg(cliInfo.exePath);
      const safeArgs = cliArgs.map(escapePosixArg).join(' ');
      const linuxEnvExports = [
        `TERM=${escapePosixArg(env.TERM)}`,
        `COLORTERM=${escapePosixArg(env.COLORTERM)}`
      ];
      if (accProfile.isolated) {
        linuxEnvExports.push(`JETSKI_APP_DATA_DIR=${escapePosixArg(accProfile.isolatedDir)}`);
        linuxEnvExports.push('AGY_CLI_FORCE_FILE_TOKEN_STORAGE=1');
        linuxEnvExports.push(`AG_CLI_ACCOUNT_EMAIL=${escapePosixArg(accProfile.email)}`);
      }
      for (const k of [
        'HTTP_PROXY',
        'http_proxy',
        'HTTPS_PROXY',
        'https_proxy',
        'ALL_PROXY',
        'all_proxy',
        'NO_PROXY',
        'no_proxy',
        'AG_METER_CLI_MODEL_CONTEXT',
        'AG_CONTEXT_LIMIT',
        'AG_CLI_SESSION_ID'
      ]) {
        if (env[k]) linuxEnvExports.push(`${k}=${escapePosixArg(env[k])}`);
      }
      const targetCommand = accProfile.isolated
        ? `cd ${safeCwd} && unset NO_COLOR && unset JETSKI_OAUTH_TOKEN && export ${linuxEnvExports.join(' ')} && ${safeCli} ${safeArgs}`
        : `cd ${safeCwd} && unset NO_COLOR && export ${linuxEnvExports.join(' ')} && ${safeCli} ${safeArgs}`;

      if (options._inspectLinuxCommand === true) {
        return maskLaunchCliResultForDisplay({
          ok: true,
          dryRun: true,
          shellCmd: targetCommand,
          cliPath: cliInfo.cliPath,
          exePath: cliInfo.exePath,
          cliSource: cliInfo.source,
          cwd,
          cwdSource: wsInfo.source,
          model,
          account: accProfile.isolated ? accProfile.email : null,
          isolatedDir: accProfile.isolated ? accProfile.isolatedDir : null,
          keyringBypassed: accProfile.isolated === true,
          args: cliArgs
        });
      }

      let foundTerm = null;
      const fsImpl = options._fs || fs;
      const pathDirs = String(env.PATH || process.env.PATH || '').split(path.delimiter).filter(Boolean);
      for (const t of candidateTerminals) {
        for (const dir of pathDirs) {
          const full = path.join(dir, t.bin);
          if (isExecutableRegularFile(full, fsImpl)) {
            foundTerm = { full, t };
            break;
          }
        }
        if (foundTerm) break;
      }

      if (!foundTerm) {
        return {
          ok: false,
          code: 'NO_TERMINAL_EMULATOR',
          error: '未在系统中检测到支持的图形终端模拟器（需安装 x-terminal-emulator、gnome-terminal、konsole 或 xterm）',
          cliPath: cliInfo.cliPath,
          cwd
        };
      }

      if (isCliLauncherTestEnv(options._env || process.env) && !hasInjectedLauncherSpawn(options)) {
        return {
          ok: false,
          code: 'BLOCKED_IN_TEST_MODE',
          blockedInTestMode: true,
          error: 'Blocked external terminal launch in test mode without mock spawn',
          cliPath: cliInfo.cliPath,
          cwd
        };
      }

      const termArgs = foundTerm.t.buildArgs(targetCommand);
      const spawn = typeof options._spawn === 'function' ? options._spawn : REAL_CHILD_PROCESS_SPAWN;
      const child = spawnDetachedSafely(() => spawn(foundTerm.full, termArgs, {
        cwd,
        env,
        detached: true,
        stdio: 'ignore'
      }), options.onSpawnError);

      return {
        ok: true,
        nativePlacement: false,
        fallback: false,
        terminal: foundTerm.t.bin,
        pid: child.pid || null,
        cliPath: cliInfo.cliPath,
        exePath: cliInfo.exePath,
        cliSource: cliInfo.source,
        cwd,
        cwdSource: wsInfo.source,
        model,
        account: accProfile.isolated ? accProfile.email : null,
        isolatedDir: accProfile.isolated ? accProfile.isolatedDir : null,
        keyringBypassed: accProfile.isolated === true,
        args: cliArgs
      };
    } else {
      return {
        ok: false,
        code: 'PLATFORM_UNSUPPORTED',
        error: `不支持的操作系统平台: ${process.platform}`,
        cliPath: cliInfo.cliPath,
        cwd
      };
    }
  } catch (err) {
    return {
      ok: false,
      code: 'LAUNCH_ERROR',
      error: `启动 Antigravity CLI 异常: ${err?.message || err}`,
      cliPath: cliInfo.cliPath,
      cwd
    };
  }
}

module.exports = {
  DEFAULT_CLI_MODEL,
  sanitizeCliModelName,
  escapeCmdDoubleQuotedValue,
  escapeAppleScriptString,
  isExecutableRegularFile,
  spawnDetachedSafely,
  windowsTerminalPlacement,
  CONVERSATION_WORKSPACES_MAX_ENTRIES,
  TRANSCRIPT_WORKSPACE_SCAN_CHUNK_BYTES,
  TRANSCRIPT_WORKSPACE_SCAN_MAX_BYTES,
  conversationWorkspaces,
  getCachedConversationWorkspace,
  setCachedConversationWorkspace,
  collectConversationTranscriptCandidates,
  extractCandidateCascadeIds,
  extractWorkspacePathFromUri,
  extractWorkspaceFromTrajectory,
  extractWorkspaceFromTranscriptFile,
  resolveLauncherStateDir,
  matchModelContextPreference,
  resolveCliExecutable,
  resolveCliWorkspace,
  resolveHelperExecutable,
  matchAccountRecord,
  isDirectChildProfileDirSafe,
  buildHashedProfileDirName,
  resolveSafeCliProfileDir,
  resolveCliAccountProfile,
  maskSecretToken,
  maskLaunchCliResultForDisplay,
  ensureSecureProfileDir,
  writeSecureTokenFile,
  escapePosixArg,
  launchCliSession,
  NETFX45_MIN_RELEASE,
  NETFX_REG_KEY,
  parseNetFxReleaseFromRegOutput,
  checkNetFramework45Available,
  resetNetFrameworkCheckCacheForTest
};
