'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { safeWriteJsonSync } = require('./meter-storage');

const DEFAULT_TAIL_READ_MAX_BYTES = 64 * 1024;
const MAX_TAIL_READ_LIMIT_BYTES = 4 * 1024 * 1024;
const DEFAULT_MAX_JSONL_LINE_CHARS = 256 * 1024;
const DEFAULT_PROBE_TIMEOUT_MS = 3000;
const DEFAULT_SHORT_PATH_TIMEOUT_MS = 2000;
const DEFAULT_SELF_CHECK_TIMEOUT_MS = 5000;

function findUtf8SafeStartIndex(buf, length) {
  let idx = 0;
  const maxSkip = Math.min(length, 4);
  while (idx < maxSkip && (buf[idx] & 0xC0) === 0x80) {
    idx += 1;
  }
  return idx;
}

function readFileTailChunkSync(filePath, options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const fsImpl = opts.fs || fs;
  const requestedBytes = Number(opts.maxBytes);
  const maxBytes = Number.isFinite(requestedBytes) && requestedBytes > 0
    ? Math.min(Math.floor(requestedBytes), MAX_TAIL_READ_LIMIT_BYTES)
    : DEFAULT_TAIL_READ_MAX_BYTES;
  const dropPartialFirstLine = opts.dropPartialFirstLine !== false;

  const fd = fsImpl.openSync(filePath, 'r');
  try {
    const stat = fsImpl.fstatSync(fd);
    const fileSize = Number(stat?.size || 0);
    const mtimeMs = Number(stat?.mtimeMs || 0);
    if (!stat || !stat.isFile() || fileSize <= 0) {
      return {
        text: '',
        rawText: '',
        fileSize: Math.max(0, fileSize),
        bytesRead: 0,
        startOffset: 0,
        truncated: false,
        droppedPartialHead: false,
        endsWithNewline: true,
        mtimeMs
      };
    }

    const readSize = Math.min(fileSize, maxBytes);
    const startOffset = fileSize - readSize;
    const truncated = startOffset > 0;
    const buf = Buffer.allocUnsafe(readSize);
    let totalRead = 0;
    while (totalRead < readSize) {
      const n = fsImpl.readSync(fd, buf, totalRead, readSize - totalRead, startOffset + totalRead);
      if (!n || n <= 0) break;
      totalRead += n;
    }

    const utf8Start = truncated ? findUtf8SafeStartIndex(buf, totalRead) : 0;
    const rawText = buf.subarray(utf8Start, totalRead).toString('utf8');
    const endsWithNewline = rawText.length === 0 || rawText.endsWith('\n') || rawText.endsWith('\r');

    let text = rawText;
    let droppedPartialHead = false;
    if (truncated && dropPartialFirstLine) {
      const firstNl = rawText.indexOf('\n');
      if (firstNl >= 0) {
        text = rawText.slice(firstNl + 1);
        droppedPartialHead = true;
      } else {
        text = '';
        droppedPartialHead = true;
      }
    }

    return {
      text,
      rawText,
      fileSize,
      bytesRead: totalRead,
      startOffset,
      truncated,
      droppedPartialHead,
      endsWithNewline,
      mtimeMs
    };
  } finally {
    try { fsImpl.closeSync(fd); } catch {}
  }
}

function readTailJsonlRecordsSync(filePath, options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const maxRecords = Number.isFinite(Number(opts.maxRecords)) && Number(opts.maxRecords) > 0
    ? Math.floor(Number(opts.maxRecords))
    : 200;
  const maxLineChars = Number.isFinite(Number(opts.maxLineChars)) && Number(opts.maxLineChars) > 0
    ? Math.floor(Number(opts.maxLineChars))
    : DEFAULT_MAX_JSONL_LINE_CHARS;
  const requireObject = opts.requireObject !== false;

  const emptyStats = {
    fileSize: 0,
    bytesRead: 0,
    startOffset: 0,
    truncated: false,
    totalLines: 0,
    validLines: 0,
    corruptLines: 0,
    oversizedLines: 0,
    droppedPartialHead: false,
    droppedPartialTail: false,
    mtimeMs: 0
  };

  if (typeof filePath !== 'string' || !filePath.trim()) {
    return {
      ok: false,
      error: 'invalid_file_path',
      records: [],
      latest: null,
      stats: emptyStats
    };
  }

  let chunk;
  try {
    chunk = readFileTailChunkSync(filePath, opts);
  } catch (err) {
    return {
      ok: false,
      error: String(err?.message || err || 'tail_read_failed'),
      records: [],
      latest: null,
      stats: emptyStats
    };
  }

  if (!chunk || !chunk.text) {
    const truncatedSingleOversized = Boolean(chunk && chunk.truncated && chunk.droppedPartialHead && chunk.bytesRead > 0);
    return {
      ok: true,
      records: [],
      latest: null,
      stats: {
        fileSize: chunk ? chunk.fileSize : 0,
        bytesRead: chunk ? chunk.bytesRead : 0,
        startOffset: chunk ? chunk.startOffset : 0,
        truncated: Boolean(chunk && chunk.truncated),
        totalLines: truncatedSingleOversized ? 1 : 0,
        validLines: 0,
        corruptLines: truncatedSingleOversized ? 1 : 0,
        oversizedLines: truncatedSingleOversized ? 1 : 0,
        droppedPartialHead: Boolean(chunk && chunk.droppedPartialHead),
        droppedPartialTail: Boolean(truncatedSingleOversized && !chunk.endsWithNewline),
        mtimeMs: chunk ? chunk.mtimeMs : 0
      }
    };
  }

  const lines = chunk.text.split(/\r?\n/);
  let totalLines = 0;
  let validLines = 0;
  let corruptLines = 0;
  let oversizedLines = 0;
  let droppedPartialTail = false;
  const parsed = [];

  for (let i = 0; i < lines.length; i++) {
    let rawLine = lines[i];
    if (i === 0 && rawLine.charCodeAt(0) === 0xFEFF) {
      rawLine = rawLine.slice(1);
    }
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    totalLines += 1;

    if (trimmed.length > maxLineChars) {
      corruptLines += 1;
      oversizedLines += 1;
      if (i === lines.length - 1 && !chunk.endsWithNewline) {
        droppedPartialTail = true;
      }
      continue;
    }

    try {
      const obj = JSON.parse(trimmed);
      if (requireObject && (!obj || typeof obj !== 'object' || Array.isArray(obj))) {
        corruptLines += 1;
        continue;
      }
      validLines += 1;
      parsed.push(obj);
    } catch {
      corruptLines += 1;
      if (i === lines.length - 1 && !chunk.endsWithNewline) {
        droppedPartialTail = true;
      }
    }
  }

  const records = parsed.length > maxRecords ? parsed.slice(parsed.length - maxRecords) : parsed;
  return {
    ok: true,
    records,
    latest: records.length > 0 ? records[records.length - 1] : null,
    stats: {
      fileSize: chunk.fileSize,
      bytesRead: chunk.bytesRead,
      startOffset: chunk.startOffset,
      truncated: chunk.truncated,
      totalLines,
      validLines,
      corruptLines,
      oversizedLines,
      droppedPartialHead: chunk.droppedPartialHead,
      droppedPartialTail,
      mtimeMs: chunk.mtimeMs
    }
  };
}

function resolveAgyLaunchChain(options = {}) {
  const customChain = options.launchChain;
  if (Array.isArray(customChain) && customChain.length > 0) {
    return {
      proxyScript: customChain.find(p => /proxy-bin[\\/]agy\.(cmd|bat)$/i.test(p)) || customChain[0],
      binScript: customChain.find(p => /bin[\\/]agy\.(cmd|bat)$/i.test(p)) || null,
      rawBinary: customChain.find(p => /agy\.exe$/i.test(p)) || null,
      chain: customChain
    };
  }

  const explicitProxy = options.proxyScript || process.env.AG_CLI_PROXY_SCRIPT;
  if (explicitProxy && fs.existsSync(explicitProxy)) {
    return {
      proxyScript: path.resolve(explicitProxy),
      binScript: options.binScript || null,
      rawBinary: options.rawBinary || null,
      chain: [path.resolve(explicitProxy)]
    };
  }

  const chain = [];
  const execProbe = typeof options._execFileSync === 'function' ? options._execFileSync : execFileSync;
  const probeTimeout = Number.isFinite(Number(options.probeTimeoutMs)) && Number(options.probeTimeoutMs) > 0
    ? Math.floor(Number(options.probeTimeoutMs))
    : DEFAULT_PROBE_TIMEOUT_MS;
  const targetPlatform = options.platform || process.platform;
  if (targetPlatform === 'win32') {
    try {
      const out = execProbe('where.exe', ['agy'], {
        encoding: 'utf8',
        timeout: probeTimeout,
        maxBuffer: 1024 * 1024,
        stdio: ['ignore', 'pipe', 'ignore'],
        windowsHide: true
      });
      for (const line of String(out || '').split(/\r?\n/)) {
        const trimmed = line.trim();
        if (trimmed && fs.existsSync(trimmed)) {
          chain.push(path.resolve(trimmed));
        }
      }
    } catch {}
  } else {
    try {
      const out = execProbe('which', ['-a', 'agy'], {
        encoding: 'utf8',
        timeout: probeTimeout,
        maxBuffer: 1024 * 1024,
        stdio: ['ignore', 'pipe', 'ignore'],
        windowsHide: true
      });
      for (const line of String(out || '').split(/\r?\n/)) {
        const trimmed = line.trim();
        if (trimmed && fs.existsSync(trimmed)) {
          chain.push(path.resolve(trimmed));
        }
      }
    } catch {}
  }

  if (chain.length === 0) {
    const customBinDir = typeof options.cliBinDir === 'string' && options.cliBinDir.trim()
      ? options.cliBinDir.trim()
      : (typeof process.env.AG_CLI_BIN_DIR === 'string' ? process.env.AG_CLI_BIN_DIR.trim() : '');
    const defaultCandidates = [
      ...(customBinDir ? [
        path.join(customBinDir, 'proxy-bin', 'agy.cmd'),
        path.join(customBinDir, 'bin', 'agy.cmd'),
        path.join(customBinDir, 'bin', 'agy.exe'),
        path.join(customBinDir, 'agy.cmd'),
        path.join(customBinDir, 'agy.exe')
      ] : []),
      path.join(os.homedir(), '.gemini', 'bin', 'agy.cmd'),
      path.join(os.homedir(), '.gemini', 'bin', 'agy.exe'),
      path.join(os.homedir(), '.gemini', 'antigravity-cli', 'bin', 'agy.cmd'),
      path.join(os.homedir(), '.gemini', 'antigravity-cli', 'bin', 'agy.exe')
    ];
    for (const cand of defaultCandidates) {
      if (fs.existsSync(cand)) {
        chain.push(path.resolve(cand));
      }
    }
  }

  const proxyScript = chain.find(p => /proxy-bin[\\/]agy\.(cmd|bat)$/i.test(p)) || chain[0] || null;
  const binScript = chain.find(p => /bin[\\/]agy\.(cmd|bat)$/i.test(p)) || null;
  const rawBinary = chain.find(p => /agy\.exe$/i.test(p) || (process.platform !== 'win32' && /bin[\\/]agy$/i.test(p))) || null;

  return {
    proxyScript,
    binScript,
    rawBinary,
    chain
  };
}

function getCliSettingsPath(options = {}) {
  const dir = options.agCliDir || process.env.AG_CLI_DIR || path.join(options.homeDir || os.homedir(), '.gemini', 'antigravity-cli');
  return path.join(dir, 'settings.json');
}

function isScriptAdapted(content) {
  if (typeof content !== 'string') return false;
  return content.includes('meter-cli-companion.js') || content.includes('AntigravityContextMeter');
}

function isLikelyBinaryFile(filePath) {
  try {
    const fd = fs.openSync(filePath, 'r');
    try {
      const buf = Buffer.alloc(4096);
      const n = fs.readSync(fd, buf, 0, buf.length, 0);
      if (n <= 0) return false;
      if (n >= 4) {
        const magicBE = buf.readUInt32BE(0);
        if (
          magicBE === 0xFEEDFACE || magicBE === 0xFEEDFACF
          || magicBE === 0xCEFAEDFE || magicBE === 0xCFFAEDFE
          || magicBE === 0xCAFEBABE || magicBE === 0xBEBAFECA
        ) {
          return true;
        }
        if (buf[0] === 0x7F && buf[1] === 0x45 && buf[2] === 0x4C && buf[3] === 0x46) {
          return true;
        }
        if (buf[0] === 0x4D && buf[1] === 0x5A) {
          return true;
        }
      }
      for (let i = 0; i < n; i++) {
        if (buf[i] === 0x00) return true;
      }
      return false;
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return false;
  }
}

function shellQuotePosix(val) {
  return `'${String(val || '').replace(/'/g, `'\\''`)}'`;
}

function buildAdaptedProxyScript(originalContent, companionScriptPath, binaryPath, options = {}) {
  const platform = options.platform || process.platform;
  const normCompanion = path.resolve(companionScriptPath);
  const resolvedBin = binaryPath ? path.resolve(binaryPath) : null;

  if (platform !== 'win32') {
    const lines = String(originalContent || '').split(/\r?\n/);
    const proxyLines = [];
    let detectedTarget = resolvedBin;
    for (const line of lines) {
      const trimmed = line.trim();
      if (/^(export\s+)?(HTTP_PROXY|HTTPS_PROXY|ALL_PROXY|NO_PROXY)=/i.test(trimmed)) {
        proxyLines.push(line);
      } else if (!detectedTarget && /^exec\s+/.test(trimmed) && !trimmed.includes('meter-cli-companion.js')) {
        const m = trimmed.match(/^exec\s+(?:"([^"]+)"|'([^']+)'|(\S+))/);
        const cand = m && (m[1] || m[2] || m[3]);
        if (cand && cand !== 'node') detectedTarget = cand;
      }
    }
    const targetArg = detectedTarget ? shellQuotePosix(detectedTarget) : 'agy';
    return [
      '#!/bin/sh',
      '# Antigravity Context Viewer - Enhanced POSIX Proxy Wrapper with Context Companion',
      ...proxyLines,
      `exec node ${shellQuotePosix(normCompanion)} --run ${targetArg} "$@"`,
      ''
    ].join('\n');
  }

  let targetBin = resolvedBin ? `"${resolvedBin}"` : null;

  const lines = String(originalContent || '').split(/\r?\n/);
  const proxyLines = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (/^set\s+["']?(HTTP_PROXY|HTTPS_PROXY|ALL_PROXY|NO_PROXY)/i.test(trimmed)) {
      proxyLines.push(line);
    } else if (/^"[^"]*agy(\.exe|\.cmd|\.bat)?"\s+%\*/i.test(trimmed) || /agy(\.exe|\.cmd|\.bat)?\s+%\*/i.test(trimmed)) {
      const m = trimmed.match(/^("?[^"\r\n]+agy(?:\.exe|\.cmd|\.bat)?"?)/i);
      if (m && m[1] && !targetBin) {
        targetBin = m[1];
      }
    }
  }
  if (!targetBin) targetBin = 'agy.exe';

  return [
    '@echo off',
    ':: Antigravity Context Viewer - Enhanced Proxy Wrapper with Context Companion',
    'setlocal',
    ...proxyLines,
    '',
    ':: Launch agy client wrapped by Context Viewer Companion',
    ':: Preserves interactive TUI, arguments, Ctrl+C handling, and exit code',
    `node "${normCompanion}" --run ${targetBin} %*`,
    'exit /b %errorlevel%',
    ''
  ].join('\r\n');
}

function getShortPath(targetPath, options = {}) {
  const targetPlatform = options && options.platform ? options.platform : process.platform;
  if (targetPlatform !== 'win32' || !targetPath || !targetPath.includes(' ')) {
    return targetPath;
  }

  const rawPath = String(targetPath);
  if (!path.isAbsolute(rawPath) || /["&|<>^%!`\r\n]/.test(rawPath)) return targetPath;
  try {
    if (!fs.existsSync(rawPath)) return targetPath;
  } catch { return targetPath; }
  try {
    const execProbe = options && typeof options._execFileSync === 'function' ? options._execFileSync : execFileSync;
    const out = execProbe('cmd.exe', ['/d', '/c', `for %I in ("${rawPath}") do @echo %~sI`], {
      windowsVerbatimArguments: true,
      windowsHide: true,
      encoding: 'utf8',
      maxBuffer: 64 * 1024,
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: DEFAULT_SHORT_PATH_TIMEOUT_MS
    });
    const trimmed = String(out || '').trim();
    if (trimmed && !trimmed.includes(' ') && fs.existsSync(trimmed)) {
      return trimmed;
    }
  } catch {}
  return targetPath;
}

function buildCompatibleStatusLineCommand(cliJsPath, options = {}) {
  const rawInput = String(cliJsPath || '').trim();
  const isWinDrivePath = /^[a-zA-Z]:[\\/]/.test(rawInput);
  const normPath = isWinDrivePath && process.platform !== 'win32'
    ? rawInput.replace(/\\/g, '/')
    : path.resolve(rawInput);
  const shortPath = getShortPath(normPath);
  const cleanPath = shortPath.replace(/\\/g, '/');

  if (!cleanPath.includes(' ')) {
    return `node ${cleanPath} statusline`;
  }

  const stateDir = options.stateDir || (require('./asar-engine').getStateDir ? require('./asar-engine').getStateDir() : null);
  const launcherDir = stateDir && !stateDir.includes(' ') ? stateDir : (options.proxyScript ? path.dirname(options.proxyScript) : path.dirname(normPath));
  const launcherPath = path.join(launcherDir, 'acm-statusline.cmd');
  try {
    const scriptContent = `@echo off\r\nnode "${normPath}" statusline %*\r\n`;
    fs.writeFileSync(launcherPath, scriptContent, 'utf8');
    const shortLauncher = getShortPath(launcherPath).replace(/\\/g, '/');
    if (!shortLauncher.includes(' ')) {
      return shortLauncher;
    }
  } catch {}

  return `cmd.exe /c node "${normPath}" statusline`;
}

function readCliSettingsStatSync(fsImpl, filePath) {
  try {
    const st = fsImpl.statSync(filePath);
    return { exists: true, mtimeMs: Number(st.mtimeMs || 0), size: Number(st.size || 0) };
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      return { exists: false, mtimeMs: 0, size: 0 };
    }
    throw err;
  }
}

function hasCliSettingsStatChanged(before, after) {
  if (before.exists !== after.exists) return true;
  if (!before.exists) return false;
  return before.mtimeMs !== after.mtimeMs || before.size !== after.size;
}

function readCliSettingsObjectSync(fsImpl, settingsPath) {
  const stat = readCliSettingsStatSync(fsImpl, settingsPath);
  if (!stat.exists) {
    return { stat, data: {} };
  }
  const parsed = JSON.parse(fsImpl.readFileSync(settingsPath, 'utf8'));
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('settings.json 顶层不是 JSON 对象');
  }
  return { stat, data: parsed };
}

function updateCliSettingsFileAtomicSync(settingsPath, mergeFn, options = {}) {
  const opts = (options && typeof options === 'object') ? options : {};
  const fsImpl = opts.fs || fs;
  const maxMergeRetries = Number.isInteger(opts.maxMergeRetries) && opts.maxMergeRetries >= 0
    ? Math.min(opts.maxMergeRetries, 8)
    : 3;
  const onBeforeWriteCheck = typeof opts.onBeforeWriteCheck === 'function' ? opts.onBeforeWriteCheck : null;

  fsImpl.mkdirSync(path.dirname(settingsPath), { recursive: true });
  let current = readCliSettingsObjectSync(fsImpl, settingsPath);
  let nextObj = mergeFn({ ...current.data }, { attempt: 0, existed: current.stat.exists });
  let mergeRetries = 0;

  for (let attempt = 0; attempt <= maxMergeRetries; attempt += 1) {
    if (onBeforeWriteCheck) {
      onBeforeWriteCheck({ attempt, settingsPath, stat: current.stat, nextObj });
    }
    const latestStat = readCliSettingsStatSync(fsImpl, settingsPath);
    if (!hasCliSettingsStatChanged(current.stat, latestStat)) {
      break;
    }
    mergeRetries += 1;
    current = readCliSettingsObjectSync(fsImpl, settingsPath);
    nextObj = mergeFn({ ...current.data }, { attempt: attempt + 1, existed: current.stat.exists });
  }

  const writeRes = safeWriteJsonSync(settingsPath, nextObj, {
    fs: fsImpl,
    indent: 2,
    ...(Array.isArray(opts.renameRetryDelaysMs) ? { renameRetryDelaysMs: opts.renameRetryDelaysMs } : {}),
    ...(Number.isInteger(opts.renameMaxRetries) ? { renameMaxRetries: opts.renameMaxRetries } : {})
  });
  if (!writeRes || !writeRes.ok) {
    const err = new Error(writeRes?.error || '原子写入 settings.json 失败');
    if (writeRes?.code) err.code = writeRes.code;
    if (writeRes?.phase) err.phase = writeRes.phase;
    throw err;
  }

  return { ok: true, settings: nextObj, mergeRetries };
}

function installCliAdapter(options = {}) {
  const chainInfo = resolveAgyLaunchChain(options);
  const proxyScript = chainInfo.proxyScript;
  if (!proxyScript || !fs.existsSync(proxyScript)) {
    return {
      ok: false,
      code: 'PROXY_SCRIPT_NOT_FOUND',
      error: '未找到可适配的 agy 代理启动脚本 (请在 PATH 中配置或通过 --proxy-script 指定)'
    };
  }

  const companionPath = options.companionPath || path.resolve(__dirname, 'meter-cli-companion.js');
  if (!fs.existsSync(companionPath)) {
    return {
      ok: false,
      code: 'COMPANION_NOT_FOUND',
      error: `伴随模块文件不存在: ${companionPath}`
    };
  }

  const platform = options.platform || process.platform;
  const resolvedProxy = path.resolve(proxyScript);
  let rawBinary = chainInfo.rawBinary || chainInfo.binScript || null;
  const isBinaryProxy = isLikelyBinaryFile(resolvedProxy);

  if (isBinaryProxy && platform === 'win32') {
    return {
      ok: false,
      code: 'BINARY_PROXY_UNSUPPORTED',
      error: `目标文件是原生二进制程序（${resolvedProxy}），为避免破坏可执行文件已拒绝改写；请通过 .cmd/.bat 代理脚本或仅启用 settings.json 的 statusLine`
    };
  }

  let backupCreated = false;
  const backupPath = options.backupPath || `${resolvedProxy}.bak`;
  if (!fs.existsSync(backupPath)) {
    fs.copyFileSync(resolvedProxy, backupPath);
    backupCreated = true;
  }

  let relocatedRealBinary = null;
  let originalContent = '';
  if (isBinaryProxy) {
    relocatedRealBinary = options.realBinaryPath || `${resolvedProxy}.real`;
    if (!fs.existsSync(relocatedRealBinary)) {
      fs.copyFileSync(resolvedProxy, relocatedRealBinary);
      try {
        const st = fs.statSync(resolvedProxy);
        fs.chmodSync(relocatedRealBinary, st.mode || 0o755);
      } catch {}
    }
    rawBinary = relocatedRealBinary;
  } else {
    originalContent = fs.readFileSync(resolvedProxy, 'utf8');
    if (rawBinary && path.resolve(rawBinary) === resolvedProxy) {
      const siblingReal = options.realBinaryPath || `${resolvedProxy}.real`;
      if (fs.existsSync(siblingReal)) {
        rawBinary = siblingReal;
      } else {
        rawBinary = null;
      }
    }
  }

  if (rawBinary && path.resolve(rawBinary) === resolvedProxy) {
    return {
      ok: false,
      code: 'SELF_RECURSIVE_TARGET',
      error: `检测到 --run 目标与入口路径相同（${resolvedProxy}），已阻止自我递归改写`
    };
  }

  const adaptedContent = buildAdaptedProxyScript(originalContent, companionPath, rawBinary, { platform });
  if (platform !== 'win32' && adaptedContent.includes('@echo off')) {
    return {
      ok: false,
      code: 'INVALID_PLATFORM_WRAPPER',
      error: '非 Windows 平台禁止写入 Windows 批处理 wrapper'
    };
  }

  const rollbackWrapper = () => {
    try {
      if (fs.existsSync(backupPath)) {
        fs.copyFileSync(backupPath, resolvedProxy);
      } else if (relocatedRealBinary && fs.existsSync(relocatedRealBinary)) {
        fs.copyFileSync(relocatedRealBinary, resolvedProxy);
      }
      if (relocatedRealBinary && fs.existsSync(relocatedRealBinary)) {
        try { fs.unlinkSync(relocatedRealBinary); } catch {}
      }
    } catch {}
  };

  try {
    fs.writeFileSync(resolvedProxy, adaptedContent, 'utf8');
    if (platform !== 'win32') {
      try { fs.chmodSync(resolvedProxy, 0o755); } catch {}
    }
  } catch (writeErr) {
    rollbackWrapper();
    return {
      ok: false,
      code: 'WRAPPER_WRITE_FAILED',
      rolledBack: true,
      error: String(writeErr?.message || writeErr)
    };
  }

  let selfCheckOk = true;
  let selfCheckError = '';
  try {
    if (typeof options._selfCheck === 'function') {
      const checkRes = options._selfCheck({ proxyScript: resolvedProxy, rawBinary, adaptedContent, platform });
      if (checkRes === false || (checkRes && checkRes.ok === false)) {
        selfCheckOk = false;
        selfCheckError = String(checkRes?.error || 'wrapper 自检失败');
      }
    } else if (!options.skipSelfCheck) {
      if (platform !== 'win32') {
        if (!adaptedContent.startsWith('#!/bin/sh\n') || adaptedContent.includes('@echo off')) {
          selfCheckOk = false;
          selfCheckError = 'POSIX wrapper 缺少合法 #!/bin/sh 头部';
        } else if (rawBinary && path.resolve(rawBinary) === resolvedProxy) {
          selfCheckOk = false;
          selfCheckError = 'wrapper 目标指向自身';
        } else if (process.platform !== 'win32' && isBinaryProxy) {
          execFileSync(resolvedProxy, ['--version'], {
            encoding: 'utf8',
            timeout: DEFAULT_SELF_CHECK_TIMEOUT_MS,
            maxBuffer: 512 * 1024,
            stdio: ['ignore', 'pipe', 'pipe'],
            windowsHide: true
          });
        }
      }
    }
  } catch (err) {
    selfCheckOk = false;
    selfCheckError = String(err?.message || err || 'wrapper 自检执行失败').slice(0, 240);
  }

  if (!selfCheckOk) {
    rollbackWrapper();
    return {
      ok: false,
      code: 'SELF_CHECK_FAILED',
      rolledBack: true,
      error: `安装后自检失败并已自动回滚: ${selfCheckError}`,
      proxyScript: resolvedProxy,
      backupPath
    };
  }

  let statusLineConfigured = false;
  let statusLineError = null;
  const settingsPath = options.settingsPath || getCliSettingsPath(options);
  try {
    const settingsBackupPath = options.settingsBackupPath || `${settingsPath}.bak`;
    const originalStatusLineFile = options.originalStatusLineFile || path.join(path.dirname(settingsPath), '.original_statusline.json');
    const localCliPath = path.resolve(__dirname, 'cli.js');
    const parentCliPath = path.resolve(__dirname, '..', 'cli.js');
    const cliJsPath = fs.existsSync(localCliPath) ? localCliPath : (fs.existsSync(parentCliPath) ? parentCliPath : localCliPath);
    const targetStatusLine = {
      command: buildCompatibleStatusLineCommand(cliJsPath, options),
      stack_with_default: true
    };
    let backupPrepared = false;
    updateCliSettingsFileAtomicSync(settingsPath, (settingsObj, meta) => {
      if (!backupPrepared && meta.existed) {
        backupPrepared = true;
        if (!fs.existsSync(settingsBackupPath) && fs.existsSync(settingsPath)) {
          fs.copyFileSync(settingsPath, settingsBackupPath);
        }
        if (settingsObj.statusLine && !fs.existsSync(originalStatusLineFile)) {
          const cmdStr = String(settingsObj.statusLine.command || '');
          const isOurCmd = cmdStr.includes('cli.js') || cmdStr.includes('AntigravityContextMeter');
          if (!isOurCmd) {
            const backupStatusLineRes = safeWriteJsonSync(originalStatusLineFile, settingsObj.statusLine, { indent: 2 });
            if (!backupStatusLineRes || !backupStatusLineRes.ok) {
              throw new Error(backupStatusLineRes?.error || '写入原始 statusLine 备份失败');
            }
          }
        }
      }
      return {
        ...settingsObj,
        statusLine: targetStatusLine
      };
    }, {
      onBeforeWriteCheck: options._onBeforeSettingsWriteCheck
    });
    statusLineConfigured = true;
  } catch (err) {
    statusLineError = String(err?.message || err || 'unknown').slice(0, 200);
  }

  return {
    ok: true,
    adapted: true,
    proxyScript,
    backupPath,
    backupCreated,
    statusLineConfigured,
    ...(statusLineError ? { statusLineError } : {}),
    settingsPath,
    chainInfo
  };
}

function restoreCliAdapter(options = {}) {
  const chainInfo = resolveAgyLaunchChain(options);
  const proxyScript = chainInfo.proxyScript;
  if (!proxyScript) {
    return {
      ok: false,
      code: 'PROXY_SCRIPT_NOT_FOUND',
      error: '未找到 agy 代理启动脚本'
    };
  }

  const platform = options.platform || process.platform;
  const backupPath = options.backupPath || `${proxyScript}.bak`;
  const realBinaryPath = options.realBinaryPath || `${proxyScript}.real`;
  let scriptRestored = false;
  if (fs.existsSync(backupPath)) {
    fs.copyFileSync(backupPath, proxyScript);
    if (platform !== 'win32') {
      try { fs.chmodSync(proxyScript, 0o755); } catch {}
    }
    if (fs.existsSync(realBinaryPath)) {
      try { fs.unlinkSync(realBinaryPath); } catch {}
    }
    scriptRestored = true;
  } else if (fs.existsSync(realBinaryPath)) {
    fs.copyFileSync(realBinaryPath, proxyScript);
    if (platform !== 'win32') {
      try { fs.chmodSync(proxyScript, 0o755); } catch {}
    }
    try { fs.unlinkSync(realBinaryPath); } catch {}
    scriptRestored = true;
  } else if (fs.existsSync(proxyScript) && !isLikelyBinaryFile(proxyScript)) {
    const cur = fs.readFileSync(proxyScript, 'utf8');
    if (isScriptAdapted(cur)) {
      const curLines = cur.split(/\r?\n/);
      if (platform !== 'win32') {
        const keptProxy = curLines.filter(l => /^(export\s+)?(HTTP_PROXY|HTTPS_PROXY|ALL_PROXY|NO_PROXY)=/i.test(l.trim()));
        const runMatch = cur.match(/--run\s+('[^']+'|"[^"]+"|\S+)/);
        const cleanTarget = (runMatch && runMatch[1]) ? runMatch[1] : 'agy';
        const cleanScript = [
          '#!/bin/sh',
          ...keptProxy,
          `exec ${cleanTarget} "$@"`,
          ''
        ].join('\n');
        fs.writeFileSync(proxyScript, cleanScript, 'utf8');
        try { fs.chmodSync(proxyScript, 0o755); } catch {}
      } else {
        const keptProxy = curLines.filter(l => /^set\s+["']?(HTTP_PROXY|HTTPS_PROXY|ALL_PROXY|NO_PROXY)/i.test(l.trim()));
        const runMatch = cur.match(/--run\s+("[^"]+"|\S+)\s+%\*/i);
        const cleanTarget = (runMatch && runMatch[1]) ? runMatch[1] : 'agy.exe';
        const cleanScript = [
          '@echo off',
          'setlocal',
          ...keptProxy,
          `${cleanTarget} %*`,
          'exit /b %errorlevel%',
          ''
        ].join('\r\n');
        fs.writeFileSync(proxyScript, cleanScript, 'utf8');
      }
      scriptRestored = true;
    }
  }

  let statusLineRestored = false;
  const settingsPath = options.settingsPath || getCliSettingsPath(options);
  const originalStatusLineFile = options.originalStatusLineFile || path.join(path.dirname(settingsPath), '.original_statusline.json');
  if (fs.existsSync(settingsPath)) {
    try {
      let hasOriginalStatusLine = false;
      let originalStatusLine = null;
      let removeOriginalFileAfterWrite = false;
      if (fs.existsSync(originalStatusLineFile)) {
        try {
          originalStatusLine = JSON.parse(fs.readFileSync(originalStatusLineFile, 'utf8'));
          hasOriginalStatusLine = true;
          removeOriginalFileAfterWrite = true;
        } catch {
          hasOriginalStatusLine = false;
        }
      }
      updateCliSettingsFileAtomicSync(settingsPath, (parsed) => {
        const next = { ...parsed };
        if (hasOriginalStatusLine) {
          next.statusLine = originalStatusLine;
        } else {
          delete next.statusLine;
        }
        return next;
      }, {
        onBeforeWriteCheck: options._onBeforeSettingsWriteCheck
      });
      if (removeOriginalFileAfterWrite && fs.existsSync(originalStatusLineFile)) {
        try { fs.unlinkSync(originalStatusLineFile); } catch {}
      }
      statusLineRestored = true;
    } catch {}
  }

  return {
    ok: true,
    scriptRestored,
    statusLineRestored,
    proxyScript,
    backupPath
  };
}

function statusCliAdapter(options = {}) {
  const chainInfo = resolveAgyLaunchChain(options);
  const proxyScript = chainInfo.proxyScript;
  let isAdapted = false;
  let backupExists = false;
  if (proxyScript && fs.existsSync(proxyScript)) {
    if (!isLikelyBinaryFile(proxyScript)) {
      const content = fs.readFileSync(proxyScript, 'utf8');
      isAdapted = isScriptAdapted(content);
    }
    backupExists = fs.existsSync(`${proxyScript}.bak`);
  }

  const settingsPath = options.settingsPath || getCliSettingsPath(options);
  let statusLineConfigured = false;
  if (fs.existsSync(settingsPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
      statusLineConfigured = Boolean(parsed && parsed.statusLine);
    } catch {}
  }

  return {
    ok: true,
    isAdapted,
    backupExists,
    statusLineConfigured,
    proxyScript,
    chainInfo
  };
}

module.exports = {
  DEFAULT_TAIL_READ_MAX_BYTES,
  DEFAULT_MAX_JSONL_LINE_CHARS,
  DEFAULT_PROBE_TIMEOUT_MS,
  DEFAULT_SHORT_PATH_TIMEOUT_MS,
  DEFAULT_SELF_CHECK_TIMEOUT_MS,
  readFileTailChunkSync,
  readTailJsonlRecordsSync,
  getShortPath,
  buildCompatibleStatusLineCommand,
  resolveAgyLaunchChain,
  getCliSettingsPath,
  isScriptAdapted,
  isLikelyBinaryFile,
  buildAdaptedProxyScript,
  updateCliSettingsFileAtomicSync,
  installCliAdapter,
  restoreCliAdapter,
  statusCliAdapter
};
