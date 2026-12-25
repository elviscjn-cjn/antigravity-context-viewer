'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const http = require('http');
const childProcess = require('child_process');
const { spawn } = childProcess;
const REAL_CHILD_PROCESS_SPAWN = spawn;
const { getStateDir } = require('./asar-engine');
const core = require('./meter-core');
const collector = require('./meter-collector');
const storage = require('./meter-storage');
const { scanCliSessions, getSessionDetail, maskSessionId, queryCliUsage, saveCliModelContextPreference, resolveCliModelContextBudget } = require('./meter-cli-monitor');
const { PROJECT_VERSION, DISPLAY_VERSION } = require('./modules-config');

const DEFAULT_CLI_UI_PORT = 56780;
const MAX_PORT_ATTEMPTS = 20;
const MAX_POST_BODY_BYTES = 64 * 1024;
const CSRF_HEADER_NAME = 'x-cli-ui-csrf-token';
const TERMINAL_WIDTH_CACHE_LIMIT = 1024;
const ANSI_ESCAPE_RE = /\x1b(?:\][^\x07\x1b]*(?:\x07|\x1b\\)|\[[0-?]*[ -/]*[@-~]|[@-Z\\-_])|\u009b[0-?]*[ -/]*[@-~]/g;

function escapeHtmlServer(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/'/g, '&#39;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function isLoopbackHostHeader(hostHeader) {
  if (typeof hostHeader !== 'string') return false;
  const raw = hostHeader.trim();
  if (!raw || /[\r\n\s/@\\]/.test(raw)) return false;
  if (raw.startsWith('[')) {
    const m = raw.match(/^\[([^\]]+)\](?::(\d+))?$/);
    if (!m) return false;
    if (m[2] !== undefined) {
      const portNum = Number(m[2]);
      if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) return false;
    }
    return m[1].toLowerCase() === '::1';
  }
  const colonIdx = raw.lastIndexOf(':');
  let hostname = raw;
  if (colonIdx !== -1) {
    if (raw.indexOf(':') !== colonIdx) return false;
    hostname = raw.slice(0, colonIdx);
    const portStr = raw.slice(colonIdx + 1);
    if (!/^\d+$/.test(portStr)) return false;
    const portNum = Number(portStr);
    if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) return false;
  }
  const lower = hostname.toLowerCase();
  return lower === '127.0.0.1' || lower === 'localhost';
}

function isLoopbackOrigin(originHeader) {
  if (typeof originHeader !== 'string') return false;
  const raw = originHeader.trim();
  if (!raw) return false;
  return /^https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d{1,5})?$/i.test(raw);
}

function isCliUiTestEnv(envObj = process.env) {
  return String(envObj?.AG_METER_TEST_MODE || '').trim() === '1' || Boolean(envObj?.NODE_TEST_CONTEXT);
}

function verifyCsrfToken(expectedToken, providedToken) {
  if (typeof expectedToken !== 'string' || !expectedToken) return false;
  if (typeof providedToken !== 'string' || !providedToken) return false;
  const expectedBuf = Buffer.from(expectedToken, 'utf8');
  const providedBuf = Buffer.from(providedToken, 'utf8');
  if (expectedBuf.length !== providedBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, providedBuf);
}

function hasBrowserRequestContext(headers) {
  if (!headers || typeof headers !== 'object') return false;
  return Boolean(
    headers.origin
    || headers.referer
    || headers['sec-fetch-site']
    || headers['sec-fetch-mode']
    || headers['sec-fetch-dest']
    || headers.cookie
    || headers['user-agent']
  );
}

function validateMutationRequest(req, expectedCsrfToken, options = {}) {
  const headers = req?.headers || {};
  const contentType = String(headers['content-type'] || '').toLowerCase();
  if (!contentType.includes('application/json')) {
    return { ok: false, status: 403, error: 'Unsupported Content-Type' };
  }
  const originHeader = String(headers.origin || '').trim();
  if (originHeader && !isLoopbackOrigin(originHeader)) {
    return { ok: false, status: 403, error: 'Forbidden origin' };
  }
  const refererHeader = String(headers.referer || '').trim();
  if (refererHeader) {
    let refOrigin = '';
    try { refOrigin = new URL(refererHeader).origin; } catch {}
    if (!refOrigin || !isLoopbackOrigin(refOrigin)) {
      return { ok: false, status: 403, error: 'Forbidden referer' };
    }
  }
  const fetchSite = String(headers['sec-fetch-site'] || '').trim().toLowerCase();
  if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none') {
    return { ok: false, status: 403, error: 'Forbidden cross-site request' };
  }
  const rawTokenHeader = headers[CSRF_HEADER_NAME] !== undefined
    ? headers[CSRF_HEADER_NAME]
    : headers['x-csrf-token'];
  if (rawTokenHeader !== undefined) {
    const provided = Array.isArray(rawTokenHeader) ? String(rawTokenHeader[0] || '') : String(rawTokenHeader);
    if (!verifyCsrfToken(expectedCsrfToken, provided.trim())) {
      return { ok: false, status: 403, error: 'Invalid CSRF token' };
    }
    return { ok: true };
  }
  const mustEnforceToken = options.requireCsrfToken === true
    || !isCliUiTestEnv(options.env || process.env)
    || hasBrowserRequestContext(headers);
  if (mustEnforceToken) {
    return { ok: false, status: 403, error: 'Missing CSRF token' };
  }
  return { ok: true };
}

const terminalWidthCache = new Map();
let terminalWidthCacheHits = 0;
let terminalWidthCacheMisses = 0;
let terminalWidthAsciiFastHits = 0;
let cachedDashboardHtmlKey = '';
let cachedDashboardHtmlValue = '';

function clearTerminalWidthCache() {
  terminalWidthCache.clear();
  terminalWidthCacheHits = 0;
  terminalWidthCacheMisses = 0;
  terminalWidthAsciiFastHits = 0;
}

function getTerminalWidthCacheStats() {
  return {
    size: terminalWidthCache.size,
    hits: terminalWidthCacheHits,
    misses: terminalWidthCacheMisses,
    asciiFastHits: terminalWidthAsciiFastHits
  };
}

function safeRepeat(unit, count) {
  const str = String(unit ?? '');
  if (!str) return '';
  const n = Number(count);
  if (!Number.isFinite(n) || n <= 0) return '';
  return str.repeat(Math.floor(n));
}

function stripAnsiSequences(input) {
  const str = String(input ?? '');
  if (!str) return '';
  if (str.indexOf('\x1b') === -1 && str.indexOf('\u009b') === -1) {
    return str;
  }
  return str.replace(ANSI_ESCAPE_RE, '');
}

function isZeroWidthCodePoint(cp) {
  return (
    cp === 0x200b ||
    (cp >= 0x0300 && cp <= 0x036f) ||
    (cp >= 0x1ab0 && cp <= 0x1aff) ||
    (cp >= 0x1dc0 && cp <= 0x1dff) ||
    (cp >= 0x200c && cp <= 0x200f) ||
    (cp >= 0x20d0 && cp <= 0x20ff) ||
    (cp >= 0xfe00 && cp <= 0xfe0f) ||
    (cp >= 0xfe20 && cp <= 0xfe2f) ||
    cp === 0xfeff
  );
}

function isFullwidthCodePoint(cp) {
  if (cp < 0x1100) return false;
  return (
    cp <= 0x115f ||
    cp === 0x2329 ||
    cp === 0x232a ||
    (cp >= 0x2e80 && cp <= 0x3247 && cp !== 0x303f) ||
    (cp >= 0x3250 && cp <= 0x4dbf) ||
    (cp >= 0x4e00 && cp <= 0xa4c6) ||
    (cp >= 0xa960 && cp <= 0xa97c) ||
    (cp >= 0xac00 && cp <= 0xd7a3) ||
    (cp >= 0xf900 && cp <= 0xfaff) ||
    (cp >= 0xfe10 && cp <= 0xfe19) ||
    (cp >= 0xfe30 && cp <= 0xfe6b) ||
    (cp >= 0xff01 && cp <= 0xff60) ||
    (cp >= 0xffe0 && cp <= 0xffe6) ||
    (cp >= 0x1f300 && cp <= 0x1faff) ||
    (cp >= 0x20000 && cp <= 0x3fffd)
  );
}

function codePointDisplayWidth(cp) {
  if (cp < 0x20 || (cp >= 0x7f && cp < 0xa0)) return 0;
  if (cp < 0x7f) return 1;
  if (isZeroWidthCodePoint(cp)) return 0;
  return isFullwidthCodePoint(cp) ? 2 : 1;
}

function getTerminalDisplayWidth(input) {
  const raw = String(input ?? '');
  if (!raw) return 0;
  const clean = stripAnsiSequences(raw);
  const len = clean.length;
  if (len === 0) return 0;

  let pureAscii = true;
  for (let i = 0; i < len; i++) {
    const code = clean.charCodeAt(i);
    if (code < 0x20 || code > 0x7e) {
      pureAscii = false;
      break;
    }
  }
  if (pureAscii) {
    terminalWidthAsciiFastHits++;
    return len;
  }

  if (len <= 256) {
    const cached = terminalWidthCache.get(clean);
    if (cached !== undefined) {
      terminalWidthCacheHits++;
      return cached;
    }
  }

  terminalWidthCacheMisses++;
  let width = 0;
  for (let i = 0; i < len; i++) {
    const cp = clean.codePointAt(i);
    if (cp > 0xffff) i++;
    width += codePointDisplayWidth(cp);
  }

  if (len <= 256) {
    if (terminalWidthCache.size >= TERMINAL_WIDTH_CACHE_LIMIT) {
      const oldest = terminalWidthCache.keys().next().value;
      if (oldest !== undefined) terminalWidthCache.delete(oldest);
    }
    terminalWidthCache.set(clean, width);
  }
  return width;
}

function truncateTerminalText(input, maxCols, ellipsis = '…') {
  const budget = Number.isFinite(Number(maxCols)) ? Math.max(0, Math.floor(Number(maxCols))) : 0;
  if (budget <= 0) return '';
  const str = String(input ?? '');
  if (!str) return '';
  const fullWidth = getTerminalDisplayWidth(str);
  if (fullWidth <= budget) return str;

  const ell = String(ellipsis ?? '');
  const ellWidth = getTerminalDisplayWidth(ell);
  const useEllipsis = ellWidth > 0 && budget > ellWidth;
  const targetCols = useEllipsis ? (budget - ellWidth) : budget;

  const hasAnsi = str.indexOf('\x1b') !== -1 || str.indexOf('\u009b') !== -1;
  let out = '';
  let usedCols = 0;
  let sawAnsi = false;

  if (!hasAnsi) {
    for (let i = 0; i < str.length; i++) {
      const cp = str.codePointAt(i);
      const charLen = cp > 0xffff ? 2 : 1;
      const w = codePointDisplayWidth(cp);
      if (usedCols + w > targetCols) break;
      out += str.slice(i, i + charLen);
      usedCols += w;
      if (charLen === 2) i++;
    }
    return useEllipsis ? (out + ell) : out;
  }

  let idx = 0;
  ANSI_ESCAPE_RE.lastIndex = 0;
  while (idx < str.length) {
    ANSI_ESCAPE_RE.lastIndex = idx;
    const m = ANSI_ESCAPE_RE.exec(str);
    if (m && m.index === idx) {
      out += m[0];
      sawAnsi = true;
      idx += m[0].length;
      continue;
    }
    const nextEsc = m ? m.index : str.length;
    while (idx < nextEsc) {
      const cp = str.codePointAt(idx);
      const charLen = cp > 0xffff ? 2 : 1;
      const w = codePointDisplayWidth(cp);
      if (usedCols + w > targetCols) {
        const suffix = sawAnsi ? '\x1b[0m' : '';
        return useEllipsis ? `${out}${ell}${suffix}` : `${out}${suffix}`;
      }
      out += str.slice(idx, idx + charLen);
      usedCols += w;
      idx += charLen;
    }
  }
  const suffix = sawAnsi ? '\x1b[0m' : '';
  return useEllipsis ? `${out}${ell}${suffix}` : `${out}${suffix}`;
}

function padTerminalCell(input, targetCols, align = 'left') {
  const widthBudget = Number.isFinite(Number(targetCols)) ? Math.max(0, Math.floor(Number(targetCols))) : 0;
  if (widthBudget <= 0) return '';
  const clipped = truncateTerminalText(input, widthBudget);
  const actual = getTerminalDisplayWidth(clipped);
  const pad = Math.max(0, widthBudget - actual);
  if (pad === 0) return clipped;
  if (align === 'right') return safeRepeat(' ', pad) + clipped;
  if (align === 'center') {
    const left = Math.floor(pad / 2);
    const right = pad - left;
    return safeRepeat(' ', left) + clipped + safeRepeat(' ', right);
  }
  return clipped + safeRepeat(' ', pad);
}

function renderTerminalProgressBar(percent, options = {}) {
  const rawPct = Number(percent);
  const hasPct = percent !== null && percent !== undefined && percent !== '' && Number.isFinite(rawPct);
  const clampedPct = hasPct ? Math.max(0, Math.min(100, rawPct)) : 0;
  const pctLabel = hasPct ? `${Math.round(clampedPct)}%` : '--%';
  const useAnsi = options.ansi === true;

  const rawCols = options.columns !== undefined ? Number(options.columns) : (options.width !== undefined ? Number(options.width) : 28);
  const cols = Number.isFinite(rawCols) ? Math.max(0, Math.floor(rawCols)) : 28;
  if (cols <= 0) return '';

  const colorPrefix = !useAnsi
    ? ''
    : (clampedPct >= 90 ? '\x1b[31m' : (clampedPct >= 75 ? '\x1b[33m' : '\x1b[36m'));
  const colorReset = useAnsi ? '\x1b[0m' : '';

  const minBracketBarCols = pctLabel.length + 5;
  if (cols < minBracketBarCols) {
    const tiny = truncateTerminalText(pctLabel, cols, '');
    return useAnsi && tiny ? `${colorPrefix}${tiny}${colorReset}` : tiny;
  }

  const maxBarSlots = Math.max(1, Math.min(Number(options.maxBarWidth) || 32, cols - pctLabel.length - 3));
  const filled = hasPct ? Math.max(0, Math.min(maxBarSlots, Math.round((clampedPct / 100) * maxBarSlots))) : 0;
  const empty = Math.max(0, maxBarSlots - filled);
  const fillChar = options.fillChar || '█';
  const emptyChar = options.emptyChar || '░';
  const barBody = safeRepeat(fillChar, filled) + safeRepeat(emptyChar, empty);
  if (useAnsi) {
    return `[${colorPrefix}${barBody}${colorReset}] ${pctLabel}`;
  }
  return `[${barBody}] ${pctLabel}`;
}

function formatTerminalTable(rows, options = {}) {
  if (!Array.isArray(rows) || rows.length === 0) return '';
  const rawCols = options.columns !== undefined ? Number(options.columns) : 80;
  const maxCols = Number.isFinite(rawCols) ? Math.max(0, Math.floor(rawCols)) : 80;
  if (maxCols <= 0) return '';

  const headers = Array.isArray(options.headers) ? options.headers.map((h) => String(h ?? '')) : null;
  const aligns = Array.isArray(options.aligns) ? options.aligns : [];
  const sep = options.separator !== undefined ? String(options.separator) : ' │ ';
  const sepWidth = getTerminalDisplayWidth(sep);

  const normalizedRows = rows.map((r) => (Array.isArray(r) ? r.map((c) => String(c ?? '')) : [String(r ?? '')]));
  const colCount = Math.max(
    headers ? headers.length : 0,
    ...normalizedRows.map((r) => r.length)
  );
  if (colCount <= 0) return '';

  if (maxCols < Math.max(16, colCount * 4 + Math.max(0, colCount - 1) * sepWidth)) {
    const lines = [];
    if (headers) {
      lines.push(truncateTerminalText(headers.join(' '), maxCols));
    }
    for (const row of normalizedRows) {
      lines.push(truncateTerminalText(row.filter(Boolean).join(' '), maxCols));
    }
    return lines.join('\n');
  }

  const naturalWidths = new Array(colCount).fill(1);
  if (headers) {
    for (let c = 0; c < colCount; c++) {
      naturalWidths[c] = Math.max(naturalWidths[c], getTerminalDisplayWidth(headers[c] || ''));
    }
  }
  for (const row of normalizedRows) {
    for (let c = 0; c < colCount; c++) {
      naturalWidths[c] = Math.max(naturalWidths[c], getTerminalDisplayWidth(row[c] || ''));
    }
  }

  const totalSepWidth = Math.max(0, colCount - 1) * sepWidth;
  const availableCellCols = Math.max(colCount, maxCols - totalSepWidth);
  const colWidths = naturalWidths.slice();
  let sumWidths = colWidths.reduce((a, b) => a + b, 0);

  while (sumWidths > availableCellCols) {
    let widestIdx = 0;
    for (let c = 1; c < colCount; c++) {
      if (colWidths[c] > colWidths[widestIdx]) widestIdx = c;
    }
    if (colWidths[widestIdx] <= 1) break;
    colWidths[widestIdx]--;
    sumWidths--;
  }

  const renderRow = (cells) => {
    const parts = [];
    for (let c = 0; c < colCount; c++) {
      parts.push(padTerminalCell(cells[c] || '', colWidths[c], aligns[c] || 'left'));
    }
    return truncateTerminalText(parts.join(sep), maxCols);
  };

  const outLines = [];
  if (headers) {
    outLines.push(renderRow(headers));
    const dividerParts = colWidths.map((w) => safeRepeat('─', w));
    outLines.push(truncateTerminalText(dividerParts.join(sep.replace(/│/g, '┼')), maxCols));
  }
  for (const row of normalizedRows) {
    outLines.push(renderRow(row));
  }
  return outLines.join('\n');
}

function renderCliTerminalDashboard(scanOrSessions, options = {}) {
  const rawCols = options.columns !== undefined
    ? Number(options.columns)
    : (process.stdout && Number(process.stdout.columns) > 0 ? Number(process.stdout.columns) : 100);
  const cols = Number.isFinite(rawCols) ? Math.max(0, Math.floor(rawCols)) : 100;
  if (cols <= 0) return '';

  const sessions = Array.isArray(scanOrSessions)
    ? scanOrSessions
    : (Array.isArray(scanOrSessions?.sessions) ? scanOrSessions.sessions : []);
  const useAnsi = options.ansi === true;

  const titleRaw = `Antigravity CLI 看板 (${sessions.length} 会话)`;
  if (cols < 24) {
    if (sessions.length === 0) {
      return truncateTerminalText('CLI:0', cols);
    }
    const top = sessions[0];
    const bar = renderTerminalProgressBar(top.contextPercent, { columns: cols, ansi: useAnsi });
    return bar || truncateTerminalText(`${top.shortId || 'CLI'}`, cols);
  }

  const headerLine = truncateTerminalText(titleRaw, cols);
  const ruleLine = safeRepeat('─', Math.min(cols, getTerminalDisplayWidth(headerLine)));
  if (sessions.length === 0) {
    return [headerLine, ruleLine, truncateTerminalText('暂无活跃或历史 CLI 会话', cols)].join('\n');
  }

  const barBudget = cols < 40 ? Math.max(6, Math.floor(cols / 3)) : Math.min(22, Math.max(12, Math.floor(cols * 0.24)));
  const tableRows = sessions.slice(0, Number(options.maxRows) || 12).map((s) => {
    const wsName = s.cwd ? (String(s.cwd).split(/[\\/]/).pop() || s.cwd) : (s.shortId || '独立会话');
    const modelName = s.modelLabel || s.model || '未知模型';
    const bar = renderTerminalProgressBar(s.contextPercent, { columns: barBudget, ansi: useAnsi });
    const statusText = s.status === 'active' ? '运行中' : (s.status === 'idle' ? '空闲' : '历史');
    return cols < 48
      ? [wsName, bar]
      : [wsName, modelName, bar, statusText];
  });

  const headers = cols < 48
    ? ['工作区', '上下文']
    : ['工作区', '模型', '上下文进度', '状态'];
  const table = formatTerminalTable(tableRows, {
    columns: cols,
    headers
  });
  return [headerLine, ruleLine, table].filter(Boolean).join('\n');
}

function getCliUiLockFilePath(stateDir = null) {
  const dir = stateDir || getStateDir();
  return path.join(dir, '.cli-ui-server.json');
}

function computeUsageCacheHitRate(totals) {
  if (!totals || typeof totals !== 'object') {
    return {
      rate: 0,
      rateText: '0',
      inputTokens: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      denominator: 0
    };
  }
  const inputTokens = Math.max(0, Number(totals.inputTokens ?? totals.freshInputTokens ?? 0) || 0);
  const cacheReadTokens = Math.max(0, Number(totals.cacheTokens ?? totals.cacheReadTokens ?? 0) || 0);
  const cacheWriteTokens = Math.max(
    0,
    Number(
      totals.cacheCreationTokens
      ?? totals.cacheWriteTokens
      ?? totals.cacheCreationInputTokens
      ?? 0
    ) || 0
  );
  const denominator = inputTokens + cacheReadTokens + cacheWriteTokens;
  const rate = denominator > 0 ? (cacheReadTokens / denominator) * 100 : 0;
  const rateText = denominator > 0 ? rate.toFixed(1) : '0';
  return {
    rate,
    rateText,
    inputTokens,
    cacheReadTokens,
    cacheWriteTokens,
    denominator
  };
}

function createZeroUsageTotals() {
  return {
    totalTokens: 0,
    inputTokens: 0,
    cacheCreationTokens: 0,
    cacheTokens: 0,
    outputTokens: 0,
    steps: 0,
    activeDays: 0
  };
}

function readRunningUiServer(stateDir = null, options = {}) {
  try {
    const opts = (options && typeof options === 'object') ? options : {};
    const fsImpl = opts.fs || fs;
    const killFn = typeof opts._kill === 'function'
      ? opts._kill
      : (typeof opts.kill === 'function' ? opts.kill : null);
    const lockFile = getCliUiLockFilePath(stateDir);
    if (!fsImpl.existsSync(lockFile)) return null;
    const raw = JSON.parse(fsImpl.readFileSync(lockFile, 'utf8'));
    if (!raw || !raw.port || !raw.pid) return null;
    const pidNum = Number(raw.pid);
    if (!Number.isInteger(pidNum) || pidNum <= 0) return null;
    try {
      if (killFn) killFn(pidNum, 0);
      else process.kill(pidNum, 0);
      return raw;
    } catch (err) {
      if (err && err.code === 'EPERM') {
        return raw;
      }
      if (err && err.code === 'ESRCH') {
        try { fsImpl.unlinkSync(lockFile); } catch {}
      }
      return null;
    }
  } catch {
    return null;
  }
}

function isLoopbackUrl(parsedUrl) {
  if (!parsedUrl || (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:')) return false;
  if (parsedUrl.username || parsedUrl.password) return false;
  const cleanHost = String(parsedUrl.hostname || '').replace(/^\[|\]$/g, '').toLowerCase();
  return cleanHost === '127.0.0.1' || cleanHost === 'localhost' || cleanHost === '::1';
}

function writeRunningUiServer(info, stateDir = null, options = {}) {
  try {
    const opts = (options && typeof options === 'object') ? options : {};
    const fsImpl = opts.fs || fs;
    const lockFile = getCliUiLockFilePath(stateDir);
    const dir = path.dirname(lockFile);
    const baseName = path.basename(lockFile);
    fsImpl.mkdirSync(dir, { recursive: true });
    const tmpFile = path.join(dir, `.${baseName}.${process.pid}.${Date.now()}.${crypto.randomBytes(6).toString('hex')}.tmp`);
    try {
      fsImpl.writeFileSync(tmpFile, JSON.stringify(info, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });
      if (typeof fsImpl.chmodSync === 'function') {
        try { fsImpl.chmodSync(tmpFile, 0o600); } catch {}
      }
      storage.renameFileWithTransientRetrySync(fsImpl, tmpFile, lockFile, opts);
    } finally {
      try { if (fsImpl.existsSync(tmpFile)) fsImpl.unlinkSync(tmpFile); } catch {}
    }
  } catch {}
}

function clearRunningUiServer(stateDir = null) {
  try {
    const lockFile = getCliUiLockFilePath(stateDir);
    if (fs.existsSync(lockFile)) fs.unlinkSync(lockFile);
  } catch {}
}

function openUrlInDefaultBrowser(url, options = {}) {
  const opts = (options && typeof options === 'object') ? options : {};
  const envObj = opts.env || process.env;
  if (envObj?.AG_NO_BROWSER_OPEN === '1') return false;
  const rawUrl = String(url || '').trim();
  if (!rawUrl || /[\r\n\t\x00-\x1f\x7f]/.test(rawUrl)) return false;
  let parsedUrl = null;
  try { parsedUrl = new URL(rawUrl); } catch { }
  if (!isLoopbackUrl(parsedUrl)) return false;

  const hasInjectedSpawn = typeof opts.spawn === 'function'
    && opts.spawn !== REAL_CHILD_PROCESS_SPAWN
    && opts.spawn !== childProcess.spawn;
  const inTestEnv = isCliUiTestEnv(envObj) || isCliUiTestEnv(process.env);
  if (inTestEnv && !hasInjectedSpawn) return false;

  const spawnImpl = hasInjectedSpawn ? opts.spawn : spawn;
  const platform = opts.platform || process.platform;
  try {
    let child;
    if (platform === 'win32') {
      child = spawnImpl('rundll32.exe', ['url.dll,FileProtocolHandler', parsedUrl.href], { detached: true, stdio: 'ignore', windowsHide: true });
    } else if (platform === 'darwin') {
      child = spawnImpl('open', [parsedUrl.href], { detached: true, stdio: 'ignore', windowsHide: true });
    } else {
      child = spawnImpl('xdg-open', [parsedUrl.href], { detached: true, stdio: 'ignore', windowsHide: true });
    }
    if (!child) return false;

    if (typeof child.on === 'function') {
      child.on('error', (err) => {
        if (typeof opts.onError === 'function') {
          try { opts.onError(err); } catch {}
        }
      });
    }
    if (typeof child.unref === 'function') child.unref();
    return true;
  } catch {
    return false;
  }
}

function renderDashboardHtml(initialData = {}) {
  const v = PROJECT_VERSION || '0.9.0';
  const dv = escapeHtmlServer(DISPLAY_VERSION || '0.9.0');
  const csrfToken = typeof initialData?.csrfToken === 'string' ? initialData.csrfToken : '';
  const canUseStaticCache = !initialData || Object.keys(initialData).length === 0;
  const htmlCacheKey = `${v}|${dv}`;
  if (canUseStaticCache && cachedDashboardHtmlKey === htmlCacheKey && cachedDashboardHtmlValue) {
    return cachedDashboardHtmlValue;
  }
  const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="cli-ui-csrf-token" content="${escapeHtmlServer(csrfToken)}">
  <title>Antigravity CLI Dashboard · ${dv}</title>
  <style>
    :root {
      --bg: #0b0f19;
      --card-bg: rgba(22, 27, 46, 0.75);
      --card-border: rgba(255, 255, 255, 0.08);
      --text: #e2e8f0;
      --text-muted: #94a3b8;
      --primary: #38bdf8;
      --primary-glow: rgba(56, 189, 248, 0.25);
      --success: #34d399;
      --warning: #fbbf24;
      --danger: #f87171;
      --accent: #818cf8;
      --font: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
    }
    @media (prefers-color-scheme: light) {
      :root[data-theme="auto"] {
        --bg: #f8fafc;
        --card-bg: rgba(255, 255, 255, 0.9);
        --card-border: rgba(0, 0, 0, 0.08);
        --text: #0f172a;
        --text-muted: #64748b;
        --primary: #0284c7;
        --primary-glow: rgba(2, 132, 199, 0.2);
        --card-shadow: 0 4px 20px -2px rgba(0, 0, 0, 0.05);
      }
    }
    :root[data-theme="light"] {
      --bg: #f8fafc;
      --card-bg: rgba(255, 255, 255, 0.9);
      --card-border: rgba(0, 0, 0, 0.08);
      --text: #0f172a;
      --text-muted: #64748b;
      --primary: #0284c7;
      --primary-glow: rgba(2, 132, 199, 0.2);
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      background: var(--bg);
      color: var(--text);
      font-family: var(--font);
      min-height: 100vh;
      display: flex;
      flex-direction: column;
      padding: 24px;
      line-height: 1.5;
    }
    header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 24px;
      padding-bottom: 16px;
      border-bottom: 1px solid var(--card-border);
      flex-wrap: wrap;
      gap: 16px;
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 12px;
    }
    .brand-icon {
      width: 32px;
      height: 32px;
      border-radius: 8px;
      background: linear-gradient(135deg, #0284c7, #818cf8);
      display: flex;
      align-items: center;
      justify-content: center;
      font-weight: bold;
      color: #fff;
      font-size: 16px;
    }
    .brand-title {
      font-size: 20px;
      font-weight: 700;
      letter-spacing: -0.02em;
    }
    .brand-badge {
      font-size: 12px;
      padding: 2px 8px;
      border-radius: 12px;
      background: rgba(56, 189, 248, 0.15);
      color: var(--primary);
      font-weight: 600;
      border: 1px solid rgba(56, 189, 248, 0.3);
    }
    .controls {
      display: flex;
      align-items: center;
      gap: 12px;
    }
    .btn {
      background: var(--card-bg);
      border: 1px solid var(--card-border);
      color: var(--text);
      padding: 6px 14px;
      border-radius: 8px;
      font-size: 13px;
      font-weight: 500;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      transition: all 0.15s ease;
    }
    .btn:hover {
      border-color: var(--primary);
      color: var(--primary);
    }
    .btn-primary {
      background: var(--primary);
      color: #fff;
      border-color: var(--primary);
    }
    .btn-primary:hover {
      opacity: 0.9;
      color: #fff;
    }
    .kpi-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
      gap: 16px;
      margin-bottom: 28px;
    }
    .kpi-card {
      background: var(--card-bg);
      border: 1px solid var(--card-border);
      border-radius: 12px;
      padding: 16px 20px;
      backdrop-filter: blur(12px);
    }
    .kpi-label {
      font-size: 13px;
      color: var(--text-muted);
      margin-bottom: 6px;
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    .kpi-value {
      font-size: 26px;
      font-weight: 700;
      letter-spacing: -0.02em;
    }
    .kpi-sub {
      font-size: 12px;
      color: var(--text-muted);
      margin-top: 4px;
    }
    .section-title {
      font-size: 16px;
      font-weight: 600;
      margin-bottom: 16px;
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .session-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(360px, 1fr));
      gap: 20px;
      margin-bottom: 32px;
    }
    .session-card {
      background: var(--card-bg);
      border: 1px solid var(--card-border);
      border-radius: 14px;
      padding: 20px;
      display: flex;
      flex-direction: column;
      gap: 16px;
      backdrop-filter: blur(16px);
      transition: transform 0.15s ease, border-color 0.15s ease;
      position: relative;
      overflow: hidden;
    }
    .session-card:hover {
      border-color: rgba(56, 189, 248, 0.4);
      transform: translateY(-2px);
    }
    .session-header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 12px;
    }
    .session-title-group {
      min-width: 0;
      flex: 1;
    }
    .session-workspace {
      font-size: 16px;
      font-weight: 600;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      display: flex;
      align-items: center;
      gap: 6px;
    }
    .session-id {
      font-size: 12px;
      color: var(--text-muted);
      font-family: monospace;
      margin-top: 2px;
    }
    .status-pill {
      font-size: 11px;
      padding: 2px 8px;
      border-radius: 10px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.05em;
    }
    .status-active { background: rgba(52, 211, 153, 0.15); color: var(--success); border: 1px solid rgba(52, 211, 153, 0.3); }
    .status-idle { background: rgba(251, 191, 36, 0.15); color: var(--warning); border: 1px solid rgba(251, 191, 36, 0.3); }
    .status-stale { background: rgba(148, 163, 184, 0.15); color: var(--text-muted); border: 1px solid rgba(148, 163, 184, 0.3); }
    .status-started { background: rgba(56, 189, 248, 0.15); color: var(--primary); border: 1px solid rgba(56, 189, 248, 0.3); }
    .model-badge {
      display: inline-block;
      font-size: 12px;
      padding: 3px 10px;
      border-radius: 6px;
      background: rgba(129, 140, 248, 0.15);
      color: var(--accent);
      font-weight: 500;
      border: 1px solid rgba(129, 140, 248, 0.25);
    }
    .context-meter-box {
      background: rgba(0, 0, 0, 0.2);
      border: 1px solid var(--card-border);
      border-radius: 10px;
      padding: 14px;
    }
    .context-header {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      margin-bottom: 8px;
    }
    .context-title {
      font-size: 13px;
      font-weight: 500;
      color: var(--text-muted);
    }
    .context-percent {
      font-size: 20px;
      font-weight: 700;
      color: var(--primary);
    }
    .progress-bar-bg {
      height: 8px;
      background: rgba(255, 255, 255, 0.06);
      border-radius: 4px;
      overflow: hidden;
      margin-bottom: 8px;
    }
    .progress-bar-fill {
      height: 100%;
      background: linear-gradient(90deg, #38bdf8, #818cf8);
      border-radius: 4px;
      transition: width 0.3s ease;
    }
    .context-stats-row {
      display: flex;
      justify-content: space-between;
      font-size: 12px;
      color: var(--text-muted);
    }
    .secondary-metrics {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 10px;
      font-size: 13px;
    }
    .metric-pill {
      background: rgba(255, 255, 255, 0.03);
      border: 1px solid var(--card-border);
      border-radius: 8px;
      padding: 8px 12px;
    }
    .metric-pill-label {
      font-size: 11px;
      color: var(--text-muted);
      margin-bottom: 2px;
    }
    .metric-pill-val {
      font-weight: 600;
    }
    .session-footer {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-top: 4px;
      padding-top: 12px;
      border-top: 1px solid var(--card-border);
    }
    .time-hint {
      font-size: 11px;
      color: var(--text-muted);
    }
    .empty-state {
      text-align: center;
      padding: 60px 20px;
      color: var(--text-muted);
      border: 1px dashed var(--card-border);
      border-radius: 16px;
      margin: 20px 0;
    }
    .modal-overlay {
      position: fixed;
      top: 0; left: 0; right: 0; bottom: 0;
      background: rgba(0, 0, 0, 0.7);
      backdrop-filter: blur(8px);
      display: flex;
      align-items: center;
      justify-content: center;
      z-index: 1000;
      opacity: 0;
      pointer-events: none;
      transition: opacity 0.2s ease;
    }
    .modal-overlay.open {
      opacity: 1;
      pointer-events: auto;
    }
    .modal-card {
      background: var(--card-bg);
      border: 1px solid var(--card-border);
      border-radius: 16px;
      width: 90%;
      max-width: 500px;
      padding: 24px;
      box-shadow: 0 20px 40px rgba(0,0,0,0.5);
    }
    .modal-title {
      font-size: 18px;
      font-weight: 700;
      margin-bottom: 16px;
    }
    .form-group {
      margin-bottom: 16px;
    }
    .form-label {
      display: block;
      font-size: 13px;
      color: var(--text-muted);
      margin-bottom: 6px;
    }
    .form-input, .form-select {
      width: 100%;
      background: rgba(0, 0, 0, 0.25);
      border: 1px solid var(--card-border);
      border-radius: 8px;
      padding: 8px 12px;
      color: var(--text);
      font-size: 14px;
      outline: none;
    }
    .form-input:focus, .form-select:focus {
      border-color: var(--primary);
    }
    .modal-actions {
      display: flex;
      justify-content: flex-end;
      gap: 10px;
      margin-top: 20px;
    }
    .timeline-modal-card {
      max-width: 720px;
      max-height: 82vh;
      display: flex;
      flex-direction: column;
    }
    .timeline-body {
      overflow-y: auto;
      max-height: 58vh;
      display: flex;
      flex-direction: column;
      gap: 10px;
      padding-right: 4px;
    }
    .timeline-turn-box {
      border: 1px solid var(--card-border);
      border-radius: 10px;
      padding: 10px 12px;
      background: rgba(0, 0, 0, 0.18);
    }
    .timeline-turn-hdr {
      display: flex;
      justify-content: space-between;
      font-size: 12px;
      font-weight: 600;
      margin-bottom: 6px;
      color: var(--primary);
    }
    .timeline-call-row {
      display: flex;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 8px;
      font-size: 12px;
      padding: 6px 0;
      border-top: 1px dashed var(--card-border);
      color: var(--text-muted);
    }
    .filter-toolbar {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
      align-items: center;
      margin-bottom: 14px;
      padding: 10px 14px;
      border-radius: 12px;
      background: var(--card-bg);
      border: 1px solid var(--card-border);
    }
    .filter-toolbar .form-input, .filter-toolbar .form-select {
      padding: 6px 10px;
      font-size: 12px;
      width: auto;
      min-width: 140px;
    }
    .modal-tab-bar {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      margin-bottom: 10px;
    }
    .modal-tab-btn {
      padding: 5px 10px;
      font-size: 12px;
      border-radius: 999px;
      border: 1px solid var(--card-border);
      background: transparent;
      color: var(--text-muted);
      cursor: pointer;
    }
    .modal-tab-btn.active {
      background: rgba(56, 189, 248, 0.16);
      border-color: var(--primary);
      color: var(--primary);
      font-weight: 600;
    }
    .delta-chip {
      display: inline-block;
      padding: 1px 6px;
      border-radius: 4px;
      font-size: 11px;
      font-weight: 600;
      background: rgba(148, 163, 184, 0.14);
      color: var(--text-muted);
    }
    .delta-chip.up { background: rgba(245, 158, 11, 0.16); color: var(--warning); }
    .delta-chip.down { background: rgba(16, 185, 129, 0.16); color: var(--success); }
    .delta-chip.jump { border: 1px solid var(--danger); color: var(--danger); }
    .target-banner {
      background: linear-gradient(135deg, rgba(56, 189, 248, 0.12), rgba(129, 140, 248, 0.1));
      border: 1px solid rgba(56, 189, 248, 0.45);
      border-radius: 14px;
      padding: 16px 20px;
      margin-bottom: 20px;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .target-banner.is-warn {
      background: rgba(251, 191, 36, 0.1);
      border-color: rgba(251, 191, 36, 0.45);
    }
    .target-banner-hdr {
      display: flex;
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: 10px;
    }
    .source-tag {
      font-size: 11px;
      padding: 2px 8px;
      border-radius: 999px;
      font-weight: 600;
      background: rgba(56, 189, 248, 0.2);
      color: var(--primary);
      border: 1px solid rgba(56, 189, 248, 0.35);
    }
    .source-tag.desktop {
      background: rgba(129, 140, 248, 0.2);
      color: var(--accent);
      border-color: rgba(129, 140, 248, 0.4);
    }
    .progress-bar-fill.warn { background: linear-gradient(90deg, #f59e0b, #fbbf24); }
    .progress-bar-fill.crit { background: linear-gradient(90deg, #ef4444, #f87171); }
    .cross-summary-strip {
      display: flex;
      flex-wrap: wrap;
      gap: 16px;
      font-size: 12px;
      color: var(--text-muted);
      margin-left: auto;
    }
  </style>
</head>
<body>
  <header>
    <div class="brand">
      <div class="brand-icon">&gt;_</div>
      <div>
        <span class="brand-title">Antigravity CLI 看板</span>
        <span class="brand-badge">${dv}</span>
      </div>
    </div>
    <div class="controls">
      <span id="auto-refresh-indicator" style="font-size: 12px; color: var(--success); display: flex; align-items: center; gap: 4px;">
        <span style="display:inline-block; width:8px; height:8px; border-radius:50%; background:var(--success);"></span> 实时同步中 (2s)
      </span>
      <button class="btn" id="btn-refresh">刷新</button>
      <button class="btn" id="btn-toggle-theme">切换主题</button>
    </div>
  </header>

  <section class="kpi-grid">
    <div class="kpi-card">
      <div class="kpi-label">活跃 CLI 会话数 <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/></svg></div>
      <div class="kpi-value" id="kpi-active-sessions">--</div>
      <div class="kpi-sub" id="kpi-total-sessions">总会话: --</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">今日总 Token <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5v14c0 1.66 4.03 3 9 3s9-1.34 9-3V5"/><path d="M3 12c0 1.66 4.03 3 9 3s9-1.34 9-3"/></svg></div>
      <div class="kpi-value" id="kpi-today-tokens">--</div>
      <div class="kpi-sub" id="kpi-month-tokens">本月: -- · 全量: --</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">整体缓存读取占比 <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg></div>
      <div class="kpi-value" id="kpi-cache-rate">--%</div>
      <div class="kpi-sub" id="kpi-cache-tokens">缓存读取 Token: --</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">来源分布 <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M18 20V10M12 20V4M6 20v-6"/></svg></div>
      <div class="kpi-value" id="kpi-source-ratio" style="font-size: 18px; line-height: 1.4;">CLI: --<br>Desktop: --</div>
      <div class="kpi-sub">共用同一权威账本</div>
    </div>
  </section>

  <div id="targeted-session-host"></div>

  <div class="section-title">
    <span>并发 CLI 会话实时看板</span>
    <span style="font-size: 12px; font-weight: normal; color: var(--text-muted);">(按会话 ID 独立区分，相同工作目录并发互不干扰)</span>
  </div>

  <div class="filter-toolbar" id="session-filter-bar">
    <input type="text" class="form-input" id="filter-session-query" placeholder="搜索工作区、会话 ID 或模型…" style="flex:1;min-width:180px;">
    <select class="form-select" id="filter-session-status">
      <option value="all">全部状态</option>
      <option value="active">仅看运行中</option>
      <option value="idle">仅看空闲</option>
      <option value="stale">已结束/历史</option>
    </select>
    <select class="form-select" id="sort-session-by">
      <option value="recent">排序: 最近活跃</option>
      <option value="context_desc">排序: 上下文占用降序</option>
      <option value="tokens_desc">排序: 累计 Token 降序</option>
    </select>
    <div id="cross-session-stats" class="cross-summary-strip"></div>
    <span id="filter-session-count" style="font-size:12px;color:var(--text-muted);white-space:nowrap;">—</span>
  </div>

  <div id="session-container" class="session-grid">
    <div class="empty-state">正在扫描本机 CLI 会话状态...</div>
  </div>

  <!-- 按模型上下文配置弹窗 -->
  <div id="context-modal" class="modal-overlay">
    <div class="modal-card">
      <div class="modal-title" id="modal-model-title">配置模型上下文上限</div>
      <input type="hidden" id="modal-model-id" value="">
      <div class="form-group">
        <label class="form-label">调整模式</label>
        <select class="form-select" id="modal-mode-select">
          <option value="fixed">固定上限 (Fixed Token Budget)</option>
          <option value="default">官方原版默认 (Default 128K)</option>
        </select>
      </div>
      <div class="form-group" id="group-limit-tokens">
        <label class="form-label">上下文上限 Tokens</label>
        <select class="form-select" id="modal-preset-select" style="margin-bottom: 8px;">
          <option value="128000">128K (128,000)</option>
          <option value="256000">256K (256,000)</option>
          <option value="512000">512K (512,000)</option>
          <option value="900000">900K (900,000)</option>
          <option value="custom">自定义数值...</option>
        </select>
        <input type="number" class="form-input" id="modal-limit-input" placeholder="输入整数 Token 数" value="128000">
      </div>
      <div style="font-size: 12px; color: var(--text-muted); margin-bottom: 16px;">
        💡 保存后立即写入共享磁盘配置. CLI 进程在下一次启动或新开会话后读取新上限.
      </div>
      <div class="modal-actions">
        <button class="btn" id="modal-btn-clear" style="margin-right:auto">恢复默认</button>
        <button class="btn" id="modal-btn-cancel">取消</button>
        <button class="btn btn-primary" id="modal-btn-save">立即保存</button>
      </div>
    </div>
  </div>

  <!-- 会话请求时间线与历史弹窗 -->
  <div id="timeline-modal" class="modal-overlay">
    <div class="modal-card timeline-modal-card">
      <div class="modal-title" id="timeline-modal-title">请求时间线与历史</div>
      <div id="timeline-modal-meta" style="font-size:12px;color:var(--text-muted);margin-bottom:8px"></div>
      <div class="modal-tab-bar" id="timeline-modal-tabs">
        <button class="modal-tab-btn active" data-tab="turns" type="button">轮次与 Δ</button>
        <button class="modal-tab-btn" data-tab="timing" type="button">阶段耗时</button>
        <button class="modal-tab-btn" data-tab="files" type="button">文件活动</button>
        <button class="modal-tab-btn" data-tab="commands" type="button">命令执行</button>
        <button class="modal-tab-btn" data-tab="fleet" type="button">Agent 家族</button>
      </div>
      <div id="timeline-modal-body" class="timeline-body">
        <div class="empty-state">加载中...</div>
      </div>
      <div class="modal-actions">
        <button class="btn" id="timeline-btn-close">关闭</button>
      </div>
    </div>
  </div>

  <script>
    function formatTokens(n) {
      if (n === null || n === undefined || isNaN(n)) return '未知';
      const num = Number(n);
      if (num >= 1e9) return (num / 1e9).toFixed(2) + 'B';
      if (num >= 1e6) return (num / 1e6).toFixed(2) + 'M';
      if (num >= 1e3) return (num / 1e3).toFixed(1) + 'K';
      return String(Math.round(num));
    }

    function formatCliReportedUsage(usage) {
      return 'CLI 报告总量: <b>' + Number(usage.totalTokens).toLocaleString() + '</b> · 缓存读取: <b>' + Number(usage.cacheReadTokens).toLocaleString() + '</b>';
    }

    function escAttr(str) {
      return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/'/g, '&#39;')
        .replace(/"/g, '&quot;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
    }

    function timeAgo(ms) {
      if (!ms) return '未知';
      const sec = Math.max(0, Math.round((Date.now() - ms) / 1000));
      if (sec < 10) return '刚刚';
      if (sec < 60) return sec + ' 秒前';
      if (sec < 3600) return Math.floor(sec / 60) + ' 分钟前';
      return Math.floor(sec / 3600) + ' 小时前';
    }

    async function fetchApi(endpoint) {
      try {
        const res = await fetch(endpoint);
        return await res.json();
      } catch (e) {
        return { ok: false, error: e.message };
      }
    }

    const CLI_UI_CSRF_TOKEN = document.querySelector('meta[name="cli-ui-csrf-token"]')?.getAttribute('content') || '';
    let activeSessions = [];
    let currentTimelineData = null;
    let currentTimelineTab = 'turns';
    let timelineRequestSeq = 0;
    let refreshTimer = null;
    let loadInFlight = false;
    let pendingImmediateRefresh = false;
    let urlParams = new URLSearchParams(window.location.search || '');
    let targetSessionId = (urlParams.get('sessionId') || '').trim();
    let targetSessionSource = (urlParams.get('source') || '').trim();
    let targetSessionDetail = null;
    let targetAutoModalOpened = false;

    function buildSessionShareUrl(sid, src) {
      const u = new URL(window.location.href);
      u.search = '';
      if (sid) u.searchParams.set('sessionId', sid);
      if (src) u.searchParams.set('source', src);
      return u.toString();
    }

    function copyTextFallback(txt) {
      if (navigator?.clipboard?.writeText) {
        navigator.clipboard.writeText(txt).catch(() => {});
        return;
      }
      const ta = document.createElement('textarea');
      ta.value = txt;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); } catch {}
      ta.remove();
    }

    function clearTargetedSession() {
      targetSessionId = '';
      targetSessionSource = '';
      targetSessionDetail = null;
      targetAutoModalOpened = false;
      try {
        const cleanUrl = new URL(window.location.href);
        cleanUrl.searchParams.delete('sessionId');
        cleanUrl.searchParams.delete('source');
        window.history.replaceState({}, '', cleanUrl.toString());
      } catch {}
      renderTargetedSessionBanner();
    }

    function renderTargetedSessionBanner() {
      const hostEl = document.getElementById('targeted-session-host');
      if (!hostEl) return;
      if (!targetSessionId) {
        hostEl.innerHTML = '';
        return;
      }
      const res = targetSessionDetail;
      if (!res) {
        hostEl.innerHTML = '<div class="target-banner"><div class="target-banner-hdr"><span>正在按精确 ID 定位会话: <code>' + escAttr(targetSessionId) + '</code>...</span><button class="btn" type="button" data-action="clear-target">取消定位</button></div></div>';
        return;
      }
      if (!res.ok) {
        hostEl.innerHTML = \`
          <div class="target-banner is-warn" id="missing-session-alert">
            <div class="target-banner-hdr">
              <div>
                <strong>⚠️ 未找到目标会话详情</strong>
                <span style="font-size:12px;color:var(--text-muted);margin-left:8px;">请求 ID: <code>\${escAttr(targetSessionId)}</code>\${targetSessionSource ? ' · 来源: ' + escAttr(targetSessionSource) : ''}</span>
              </div>
              <button class="btn" type="button" data-action="clear-target">关闭提示</button>
            </div>
            <div style="font-size:12px;color:var(--text-muted);">
              \${escAttr(res.error || '本地尚无该会话的 transcript 或账本记录.')} 已保留完整 CLI 会话列表供手动查看，未替您自动选择其他会话.
            </div>
          </div>\`;
        return;
      }
      const s = res;
      const pctNum = s.contextPercent !== null && Number.isFinite(Number(s.contextPercent)) ? Number(s.contextPercent) : 0;
      const pctClamped = Math.max(0, Math.min(100, pctNum));
      const pctDisplay = s.contextPercent !== null && Number.isFinite(Number(s.contextPercent)) ? escAttr(String(s.contextPercent)) + '%' : '未知';
      const fillCls = pctNum >= 90 ? 'crit' : (pctNum >= 75 ? 'warn' : '');
      const srcLabel = s.source === 'desktop' ? '🖥️ 桌面会话' : '💻 CLI 会话';
      const srcTagCls = s.source === 'desktop' ? 'source-tag desktop' : 'source-tag';
      const speed = (s.speedTokPerSec !== null && s.speedTokPerSec !== undefined) ? (escAttr(String(s.speedTokPerSec)) + ' tok/s') : '— tok/s';
      const cacheHit = s.cacheHitRate !== undefined && s.cacheHitRate !== null ? (escAttr(String(s.cacheHitRate)) + '%') : '--%';
      const modelLabel = s.modelLabel || s.model || '未识别模型';
      const usedStr = s.contextUsedTokens !== null ? formatTokens(s.contextUsedTokens) : '暂无用量';
      const limitStr = s.contextLimitTokens !== null ? formatTokens(s.contextLimitTokens) : '未知';
      const remainStr = s.contextRemainingTokens !== null ? formatTokens(s.contextRemainingTokens) : '未知';
      const shareUrl = buildSessionShareUrl(s.sessionId, s.source);

      hostEl.innerHTML = \`
        <div class="target-banner" id="targeted-session-banner" data-session-id="\${escAttr(s.sessionId)}" data-source="\${escAttr(s.source)}">
          <div class="target-banner-hdr">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              <span class="\${srcTagCls}">\${srcLabel}</span>
              <strong style="font-size:15px;">\${escAttr(s.titlePreview || (s.cwd ? s.cwd.split(/[\\\\/]/).pop() : '当前定位会话'))}</strong>
              <span style="font-family:monospace;font-size:12px;color:var(--text-muted);" title="\${escAttr(s.sessionId)}">ID: \${escAttr(s.maskedId || s.shortId)}</span>
              <span class="model-badge">\${escAttr(modelLabel)}</span>
            </div>
            <div style="display:flex;gap:6px;flex-wrap:wrap;">
              <button class="btn btn-primary" type="button" data-action="open-timeline" data-session-id="\${escAttr(s.sessionId)}" data-short-id="\${escAttr(s.shortId)}" data-cwd="\${escAttr(s.cwd || '')}" data-source="\${escAttr(s.source || '')}">📋 查看时间线与 5 维洞察</button>
              <button class="btn" type="button" data-action="copy-share" data-share-url="\${escAttr(shareUrl)}">🔗 复制定位链接</button>
              <button class="btn" type="button" data-action="refresh-target">刷新定位</button>
              <button class="btn" type="button" data-action="clear-target">关闭定位</button>
            </div>
          </div>
          <div class="context-meter-box" style="padding:10px 12px;">
            <div class="context-header" style="margin-bottom:6px;">
              <span class="context-title">当前定位会话上下文 (\${escAttr(s.contextLimitSource || '未知')})</span>
              <span class="context-percent" style="font-size:16px;">\${pctDisplay}</span>
            </div>
            <div class="progress-bar-bg">
              <div class="progress-bar-fill \${fillCls}" style="width: \${pctClamped}%;"></div>
            </div>
            <div class="context-stats-row">
              <span>已用: <b>\${escAttr(usedStr)}</b> / 上限: <b>\${escAttr(limitStr)}</b> · 剩余: <b>\${escAttr(remainStr)}</b></span>
              <span>\${s.cliReportedUsage ? formatCliReportedUsage(s.cliReportedUsage) : '累计: <b>' + escAttr(formatTokens(s.sessionTotalTokens)) + '</b>'} · 缓存命中: <b>\${cacheHit}</b> · 速度: <b>\${speed}</b> · \${Number(s.turnCount || 0)} 轮 \${Number(s.stepCount || 0)} 步</span>
            </div>
          </div>
        </div>\`;
    }

    async function loadTargetedSession() {
      if (!targetSessionId) return;
      renderTargetedSessionBanner();
      const qs = 'sessionId=' + encodeURIComponent(targetSessionId) + (targetSessionSource ? ('&source=' + encodeURIComponent(targetSessionSource)) : '');
      const detail = await fetchApi('/api/session-detail?' + qs);
      targetSessionDetail = detail;
      renderTargetedSessionBanner();
      if (!targetAutoModalOpened && urlParams.get('modal') !== '0' && detail && detail.ok && detail.timeline) {
        targetAutoModalOpened = true;
        document.getElementById('timeline-modal-title').innerText = '会话时间线与历史 · ' + (detail.shortId || detail.sessionId);
        document.getElementById('timeline-modal-meta').innerText = (detail.cwd ? ('工作目录: ' + detail.cwd + ' | ') : '') + '会话 ID: ' + detail.sessionId + (detail.source ? (' | 来源: ' + detail.source) : '');
        currentTimelineData = detail.timeline;
        currentTimelineTab = 'turns';
        document.getElementById('timeline-modal').classList.add('open');
        renderTimelineModalBody();
      }
    }

    function renderSessionsGrid() {
      const container = document.getElementById('session-container');
      const countEl = document.getElementById('filter-session-count');
      const q = (document.getElementById('filter-session-query')?.value || '').trim().toLowerCase();
      const statusFilter = document.getElementById('filter-session-status')?.value || 'all';
      const sortBy = document.getElementById('sort-session-by')?.value || 'recent';

      if (!Array.isArray(activeSessions) || activeSessions.length === 0) {
        container.innerHTML = '<div class="empty-state">当前未发现活跃或历史 CLI 会话. 请在终端运行 <code>agy</code> 后自动显示.</div>';
        if (countEl) countEl.innerText = '0 / 0 会话';
        return;
      }

      let filtered = activeSessions.filter(s => {
        if (statusFilter !== 'all' && String(s.status || 'stale') !== statusFilter) return false;
        if (q) {
          const hay = [s.cwd, s.sessionId, s.shortId, s.modelLabel, s.model].filter(Boolean).join(' ').toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });

      filtered = filtered.slice().sort((a, b) => {
        if (sortBy === 'context_desc') return (Number(b.contextPercent ?? -1)) - (Number(a.contextPercent ?? -1));
        if (sortBy === 'tokens_desc') return (Number(b.sessionTotalTokens ?? 0)) - (Number(a.sessionTotalTokens ?? 0));
        return (Number(b.lastActiveMs ?? 0)) - (Number(a.lastActiveMs ?? 0));
      });

      if (countEl) countEl.innerText = '显示 ' + filtered.length + ' / ' + activeSessions.length + ' 会话';
      const crossStatsEl = document.getElementById('cross-session-stats');
      if (crossStatsEl) {
        const sumTok = filtered.reduce((acc, item) => acc + Number(item.sessionTotalTokens || 0), 0);
        const sumInp = filtered.reduce((acc, item) => acc + Number(item.sessionInputTokens || 0), 0);
        const sumCap = filtered.reduce((acc, item) => acc + Number(item.sessionCacheTokens || 0), 0);
        const avgHit = (sumInp + sumCap) > 0 ? ((sumCap / (sumInp + sumCap)) * 100).toFixed(1) + '%' : '--%';
        crossStatsEl.innerHTML = '<span>筛选合计: <b>' + formatTokens(sumTok) + '</b></span><span>平均缓存命中: <b>' + avgHit + '</b></span>';
      }
      if (filtered.length === 0) {
        container.innerHTML = '<div class="empty-state">当前筛选条件下无匹配会话. 请尝试清空关键词或放宽状态筛选.</div>';
        return;
      }

      container.innerHTML = filtered.map(s => {
        const cwdName = s.cwd ? String(s.cwd).split(/[\\\\/]/).pop() || String(s.cwd) : '独立会话';
        const pctNum = s.contextPercent !== null && Number.isFinite(Number(s.contextPercent)) ? Number(s.contextPercent) : 0;
        const pctClamped = Math.max(0, Math.min(100, pctNum));
        const pctDisplay = s.contextPercent !== null && Number.isFinite(Number(s.contextPercent)) ? escAttr(String(s.contextPercent)) + '%' : '未知';
        const usedDisplay = formatTokens(s.contextUsedTokens);
        const limitDisplay = formatTokens(s.contextLimitTokens);
        const remainDisplay = s.contextRemainingTokens !== null ? formatTokens(s.contextRemainingTokens) : (s.contextLimitTokens && s.contextUsedTokens !== null ? formatTokens(Math.max(0, s.contextLimitTokens - s.contextUsedTokens)) : '未知');
        const safeStatus = (s.status === 'active' || s.status === 'idle' || s.status === 'started' || s.status === 'stale') ? s.status : 'stale';
        const statusClass = 'status-' + safeStatus;
        const statusLabel = safeStatus === 'active' ? '🟢 运行中' : (safeStatus === 'idle' ? '🟡 空闲' : (safeStatus === 'started' ? '🔵 刚启动' : '⚪ 已结束'));
        const modelLabel = s.modelLabel || s.model || '未识别模型';
        const turns = Number(s.turnCount || 0);
        const steps = Number(s.stepCount || s.requestCount || 0);
        const speed = (s.speedTokPerSec !== null && s.speedTokPerSec !== undefined) ? (escAttr(String(s.speedTokPerSec)) + ' tok/s') : '— tok/s';
        const cacheHit = s.cacheHitRate !== undefined && s.cacheHitRate !== null ? (escAttr(String(s.cacheHitRate)) + '%') : '--%';
        const limitSrcLabel = s.contextLimitSource ? (String(s.contextLimitSource).startsWith('per_model_pref') ? '偏好' : (s.contextLimitSource === 'cli_settings_contextWindow' ? '设置' : String(s.contextLimitSource))) : '未知';
        const fillCls = pctNum >= 90 ? 'crit' : (pctNum >= 75 ? 'warn' : '');
        const shareUrl = buildSessionShareUrl(s.sessionId, 'cli');
        const safeContextLimit = Number.isFinite(Number(s.contextLimitTokens)) && Number(s.contextLimitTokens) > 0 ? Math.round(Number(s.contextLimitTokens)) : 128000;

        return \`
          <div class="session-card" data-session-id="\${escAttr(s.sessionId)}">
            <div class="session-header">
              <div class="session-title-group">
                <div class="session-workspace" title="\${escAttr(s.cwd || s.sessionId)}">
                  📁 \${escAttr(cwdName)}
                </div>
                <div class="session-id">ID: \${escAttr(s.shortId)} \${s.isSubagent ? '(子代理)' : ''}</div>
              </div>
              <span class="status-pill \${statusClass}">\${statusLabel}</span>
            </div>

            <div>
              <span class="model-badge">\${escAttr(modelLabel)}</span>
            </div>

            <div class="context-meter-box">
              <div class="context-header">
                <span class="context-title">当前会话上下文已用</span>
                <span class="context-percent">\${pctDisplay}</span>
              </div>
              <div class="progress-bar-bg">
                <div class="progress-bar-fill \${fillCls}" style="width: \${pctClamped}%;"></div>
              </div>
              <div class="context-stats-row">
                <span>已用: <b>\${escAttr(usedDisplay)}</b> / 上限: <b>\${escAttr(limitDisplay)}</b> <span style="opacity:0.7">(\${escAttr(limitSrcLabel)})</span></span>
                <span>剩余: <b>\${escAttr(remainDisplay)}</b></span>
              </div>
            </div>

            <div class="secondary-metrics">
              <div class="metric-pill">
                <div class="metric-pill-label">累计处理 Token</div>
                <div class="metric-pill-val">🛢 \${escAttr(formatTokens(s.sessionTotalTokens))}</div>
              </div>
              <div class="metric-pill">
                <div class="metric-pill-label">缓存读取占比</div>
                <div class="metric-pill-val">⚡ \${cacheHit}</div>
              </div>
              <div class="metric-pill">
                <div class="metric-pill-label">轮次与步数</div>
                <div class="metric-pill-val">⏱ \${turns} 轮 \${steps} 步</div>
              </div>
              <div class="metric-pill">
                <div class="metric-pill-label">流式速度</div>
                <div class="metric-pill-val">\${speed}</div>
              </div>
            </div>

            <div class="session-footer">
              <span class="time-hint">最后活跃: \${escAttr(timeAgo(s.lastActiveMs))}</span>
              <div style="display:flex;gap:6px;flex-wrap:wrap;">
                <button class="btn" type="button" data-action="open-timeline" data-session-id="\${escAttr(s.sessionId)}" data-short-id="\${escAttr(s.shortId)}" data-cwd="\${escAttr(s.cwd || '')}" data-source="cli">
                  📋 时间线与历史
                </button>
                <button class="btn" type="button" title="复制本会话精确链接" data-action="copy-share" data-share-url="\${escAttr(shareUrl)}">🔗</button>
                <button class="btn" type="button" data-action="open-context" data-model-id="\${escAttr(s.model || s.modelLabel || '')}" data-model-label="\${escAttr(s.modelLabel || s.model || '')}" data-context-limit="\${safeContextLimit}">
                  ⚙️ 上下文配置
                </button>
              </div>
            </div>
          </div>
        \`;
      }).join('');
    }

    async function loadData() {
      const [sessionsRes, usageTodayRes, usageMonthRes, usageAllRes] = await Promise.all([
        fetchApi('/api/sessions'),
        fetchApi('/api/usage?period=today'),
        fetchApi('/api/usage?period=month'),
        fetchApi('/api/usage'),
        targetSessionId ? loadTargetedSession() : Promise.resolve(null)
      ]);

      const todayTotals = (usageTodayRes && usageTodayRes.ok && usageTodayRes.totals)
        ? usageTodayRes.totals
        : (usageAllRes && usageAllRes.ok ? (usageAllRes.todayTotals || (usageAllRes.periods && usageAllRes.periods.today && usageAllRes.periods.today.totals) || null) : null);
      const monthTotals = (usageMonthRes && usageMonthRes.ok && usageMonthRes.totals)
        ? usageMonthRes.totals
        : (usageAllRes && usageAllRes.ok ? (usageAllRes.monthTotals || (usageAllRes.periods && usageAllRes.periods.month && usageAllRes.periods.month.totals) || null) : null);
      const allTotals = (usageAllRes && usageAllRes.ok && usageAllRes.totals)
        ? (usageAllRes.allTotals || (usageAllRes.periods && usageAllRes.periods.all && usageAllRes.periods.all.totals) || usageAllRes.totals)
        : null;

      if (todayTotals) {
        document.getElementById('kpi-today-tokens').innerText = formatTokens(todayTotals.totalTokens);
      } else if (usageAllRes && usageAllRes.ok) {
        document.getElementById('kpi-today-tokens').innerText = '--';
      }

      if (monthTotals && allTotals) {
        document.getElementById('kpi-month-tokens').innerText =
          '本月: ' + formatTokens(monthTotals.totalTokens) + ' · 全量: ' + formatTokens(allTotals.totalTokens);
      } else if (monthTotals) {
        document.getElementById('kpi-month-tokens').innerText = '本月: ' + formatTokens(monthTotals.totalTokens);
      } else if (allTotals) {
        document.getElementById('kpi-month-tokens').innerText = '全量: ' + formatTokens(allTotals.totalTokens);
      }

      const cacheTotals = allTotals || monthTotals || todayTotals;
      if (cacheTotals) {
        const inp = Math.max(0, Number(cacheTotals.inputTokens ?? cacheTotals.freshInputTokens ?? 0) || 0);
        const cap = Math.max(0, Number(cacheTotals.cacheTokens ?? cacheTotals.cacheReadTokens ?? 0) || 0);
        const cacheWrite = Math.max(
          0,
          Number(
            cacheTotals.cacheCreationTokens
            ?? cacheTotals.cacheWriteTokens
            ?? cacheTotals.cacheCreationInputTokens
            ?? 0
          ) || 0
        );
        const cacheDenom = inp + cap + cacheWrite;
        const rate = cacheDenom > 0 ? ((cap / cacheDenom) * 100).toFixed(1) : '0';
        document.getElementById('kpi-cache-rate').innerText = rate + '%';
        document.getElementById('kpi-cache-tokens').innerText = cacheWrite > 0
          ? ('缓存读取: ' + formatTokens(cap) + ' · 写入: ' + formatTokens(cacheWrite))
          : ('缓存读取: ' + formatTokens(cap));
      }

      const srcBreakdown = (usageAllRes && usageAllRes.ok && usageAllRes.sourceBreakdown)
        || (usageMonthRes && usageMonthRes.ok && usageMonthRes.sourceBreakdown)
        || (usageTodayRes && usageTodayRes.ok && usageTodayRes.sourceBreakdown)
        || null;
      if (srcBreakdown) {
        document.getElementById('kpi-source-ratio').innerHTML =
          'CLI: ' + formatTokens(srcBreakdown.cli) + '<br>Desktop: ' + formatTokens(srcBreakdown.desktop);
      }

      if (!sessionsRes || !sessionsRes.ok || !sessionsRes.sessions || sessionsRes.sessions.length === 0) {
        activeSessions = [];
        document.getElementById('kpi-active-sessions').innerText = '0';
        document.getElementById('kpi-total-sessions').innerText = '总会话: 0';
        renderSessionsGrid();
        return;
      }

      activeSessions = sessionsRes.sessions;
      const activeCount = activeSessions.filter(s => s.status === 'active' || s.status === 'started').length;
      const staleCount = activeSessions.filter(s => s.status === 'stale').length;
      document.getElementById('kpi-active-sessions').innerText = String(activeCount);
      document.getElementById('kpi-total-sessions').innerText = '总会话: ' + activeSessions.length + ' · 已结束: ' + staleCount;
      renderSessionsGrid();
    }

    function fmtDeltaChip(d, isMaxJump = false) {
      if (d === null || d === undefined || isNaN(d)) return '';
      const cls = d > 0 ? (isMaxJump ? 'up jump' : 'up') : (d < 0 ? 'down' : '');
      const sign = d > 0 ? '+' : (d < 0 ? '-' : '');
      const jumpTag = isMaxJump ? ' 最大跃升' : '';
      return '<span class="delta-chip ' + cls + '">Δ ' + sign + formatTokens(Math.abs(d)) + jumpTag + '</span>';
    }

    function renderTimelineModalBody() {
      const bodyEl = document.getElementById('timeline-modal-body');
      const data = currentTimelineData;
      if (!data || !data.ok) {
        bodyEl.innerHTML = '<div class="empty-state">读取时间线失败: ' + escAttr(data?.error || '未知错误') + '</div>';
        return;
      }

      document.querySelectorAll('#timeline-modal-tabs .modal-tab-btn').forEach(btn => {
        btn.classList.toggle('active', btn.getAttribute('data-tab') === currentTimelineTab);
      });

      if (currentTimelineTab === 'turns') {
        const turns = Array.isArray(data.turns) && data.turns.length > 0
          ? data.turns
          : (Array.isArray(data.calls) && data.calls.length > 0 ? [{ turnIndex: 1, preview: '请求明细', calls: data.calls }] : []);
        if (turns.length === 0) {
          bodyEl.innerHTML = '<div class="empty-state">当前会话暂无已记录的模型调用历史.</div>';
          return;
        }
        const deltaSum = data.contextDeltaSummary;
        const deltaHdr = (deltaSum && deltaSum.latestContextTokens != null)
          ? '<div class="timeline-turn-box" style="padding:8px 12px;font-size:12px;color:var(--text-muted)">上下文演化: 首帧 <b>' + formatTokens(deltaSum.initialContextTokens) + '</b> → 最新 <b>' + formatTokens(deltaSum.latestContextTokens) + '</b> ' + fmtDeltaChip(deltaSum.netDeltaTokens) + '</div>'
          : '';
        const mbList = Array.isArray(data.modelBreakdown) ? data.modelBreakdown : [];
        const mbTot = data.sessionTokenTotals;
        const cliUsage = data.cliReportedUsage;
        const cliUsageHtml = cliUsage ? '<div class="timeline-turn-box">' + formatCliReportedUsage(cliUsage) + '</div>' : '';
        const mbHtml = mbList.length > 0
          ? '<div class="timeline-turn-box">' +
            '<div class="timeline-turn-hdr"><span>按实际执行模型汇总' + (cliUsage ? '（含缓存读取）' : '') + '</span><span>' + (mbTot ? (mbTot.callCount + ' 次 · ' + formatTokens(mbTot.totalTokens) + (mbTot.isConsistent ? ' · 守恒✓' : '')) : '') + '</span></div>' +
            mbList.map(m => '<div class="timeline-call-row"><span><b>' + escAttr(m.modelLabel || m.modelKey || '未知模型') + '</b> (' + m.callCount + ' 次 · ' + (m.pct ?? 0) + '%)</span><span>In ' + formatTokens(m.inputTokens) + ' / Cache ' + formatTokens(m.cacheReadTokens) + ' / Out ' + formatTokens(m.outputTokens) + ' · 总 <b>' + formatTokens(m.totalTokens) + '</b></span></div>').join('') +
            '</div>'
          : '';
        bodyEl.innerHTML = cliUsageHtml + deltaHdr + mbHtml + turns.map(t => {
          const rows = (t.calls || []).map(c => {
            const modelName = escAttr(c.attributedModelLabel || c.modelLabel || (c.model && !/^unknown$/i.test(c.model) ? c.model : '') || '未知模型');
            const speedVal = c.streamingTps ?? c.speedTokPerSec ?? c.tps;
            const speedTxt = speedVal != null ? (speedVal + ' tok/s') : '—';
            const durTxt = c.durationSec != null ? (c.durationSec + 's') : '—';
            const tsTxt = c.created_at ? escAttr(String(c.created_at).replace('T', ' ').slice(0, 19)) : '—';
            const dBadge = fmtDeltaChip(c.deltaFromPrevStep, Boolean(c.isMaxContextJump));
            return '<div class="timeline-call-row">' +
              '<span><b>' + modelName + '</b> (Step ' + (c.stepIndex ?? '?') + ') ' + dBadge + '</span>' +
              '<span>In ' + formatTokens(c.inputTokens) + ' / Cache ' + formatTokens(c.cacheReadTokens) + ' / Out ' + formatTokens(c.outputTokens) + '</span>' +
              '<span>耗时 ' + durTxt + ' · ' + speedTxt + ' · ' + tsTxt + '</span>' +
              '</div>';
          }).join('');
          const turnDelta = fmtDeltaChip(t.deltaFromPrevTurn);
          return '<div class="timeline-turn-box">' +
            '<div class="timeline-turn-hdr"><span>第 ' + t.turnIndex + ' 轮 · ' + escAttr((t.preview || '').slice(0, 48)) + ' ' + turnDelta + '</span><span>' + (t.calls || []).length + ' 次调用</span></div>' +
            rows +
            '</div>';
        }).join('');
        return;
      }

      if (currentTimelineTab === 'timing') {
        const tm = data.timingSummary;
        if (!tm || tm.activeWallSec <= 0) {
          bodyEl.innerHTML = '<div class="empty-state">当前会话暂无可用的阶段耗时指标.</div>';
          return;
        }
        bodyEl.innerHTML = '<div class="timeline-turn-box">' +
          '<div class="timeline-turn-hdr"><span>活跃阶段总耗时: ' + tm.activeWallSec + 's</span><span>调用 ' + tm.durationCount + ' 次 · 工具 ' + tm.toolExecCount + ' 次</span></div>' +
          '<div class="timeline-call-row"><span>首字等待 (TTFT, ' + tm.ttftCount + ' 次)</span><b>' + tm.totalTtftSec + 's (' + tm.ttftPct + '%)</b></div>' +
          '<div class="timeline-call-row"><span>模型流式输出 (' + tm.streamingCount + ' 次)</span><b>' + tm.totalStreamingSec + 's (' + tm.streamingPct + '%)</b></div>' +
          '<div class="timeline-call-row"><span>工具执行开销' + (tm.toolExecEstimated ? ' (步间估算)' : '') + '</span><b>' + tm.totalToolExecSec + 's (' + tm.toolExecPct + '%)</b></div>' +
          '</div>';
        return;
      }

      if (currentTimelineTab === 'files') {
        const files = Array.isArray(data.fileActivities) ? data.fileActivities : [];
        const fsSum = data.fileActivitySummary || {};
        if (files.length === 0) {
          bodyEl.innerHTML = '<div class="empty-state">当前会话暂无可识别的文件读写或搜索记录.</div>';
          return;
        }
        bodyEl.innerHTML = '<div class="timeline-turn-box" style="font-size:12px;">共涉及 <b>' + (fsSum.uniqueFiles || files.length) + '</b> 个文件 · 读 ' + (fsSum.readCount || 0) + ' / 改 ' + (fsSum.writeCount || 0) + ' / 搜 ' + (fsSum.searchCount || 0) + ' (+' + (fsSum.totalAddedLines || 0) + '/-' + (fsSum.totalRemovedLines || 0) + ' 行)</div>' +
          files.slice(0, 80).map(f => {
            const ops = [f.readCount ? '读 ' + f.readCount : '', f.writeCount ? '改 ' + f.writeCount : '', f.searchCount ? '搜 ' + f.searchCount : ''].filter(Boolean).join(' · ');
            const linesTxt = (f.addedLines || f.removedLines) ? (' · +' + f.addedLines + '/-' + f.removedLines + '行') : '';
            const turnTxt = Array.isArray(f.turnNumbers) && f.turnNumbers.length ? ('T' + f.turnNumbers.join(',')) : '';
            return '<div class="timeline-call-row"><span title="' + escAttr(f.path) + '"><b>' + escAttr(f.basename) + '</b> <span style="opacity:0.7">' + escAttr(f.path) + '</span></span><span>' + ops + linesTxt + (turnTxt ? ' · ' + turnTxt : '') + '</span></div>';
          }).join('');
        return;
      }

      if (currentTimelineTab === 'commands') {
        const cmds = Array.isArray(data.commandExecutions) ? data.commandExecutions : [];
        const cs = data.commandSummary || {};
        if (cmds.length === 0) {
          bodyEl.innerHTML = '<div class="empty-state">当前会话暂无命令执行记录.</div>';
          return;
        }
        bodyEl.innerHTML = '<div class="timeline-turn-box" style="font-size:12px;">共执行 <b>' + (cs.totalCount || cmds.length) + '</b> 条命令 · 失败 ' + (cs.failedCount || 0) + ' · 慢命令 ' + (cs.slowCount || 0) + ' · 后台 ' + (cs.backgroundCount || 0) + ' (已自动脱敏凭据)</div>' +
          cmds.slice().reverse().slice(0, 80).map(c => {
            const flags = [c.status === 'failed' ? '失败' : '', c.isSlow ? '慢命令' : '', c.isBackground ? '后台' : ''].filter(Boolean).join('/');
            return '<div class="timeline-call-row"><span><b>[' + escAttr(c.program) + ']</b> <code>' + escAttr(c.command) + '</code></span><span>' + (flags ? flags + ' · ' : '') + (c.durationSec != null ? c.durationSec + 's · ' : '') + (c.turnNumber != null ? 'T' + c.turnNumber + ' ' : '') + 'S' + (c.stepIndex ?? '?') + '</span></div>';
          }).join('');
        return;
      }

      if (currentTimelineTab === 'fleet') {
        const fleet = data.agentFleetSummary;
        if (!fleet || !fleet.mainAgent) {
          bodyEl.innerHTML = '<div class="empty-state">暂无 Agent 家族归属统计.</div>';
          return;
        }
        const m = fleet.mainAgent;
        const mainHtml = '<div class="timeline-turn-box"><div class="timeline-turn-hdr"><span>主会话自身 (' + escAttr((m.models || []).join(', ') || '默认') + ')</span><span>' + m.callCount + ' 次调用 · ' + formatTokens(m.totalTokens) + '</span></div></div>';
        const subHtml = (fleet.subagents || []).map(sa =>
          '<div class="timeline-turn-box"><div class="timeline-turn-hdr"><span>子代理 · ' + escAttr(sa.type || sa.role || sa.childCid) + ' (' + escAttr(sa.confidence || '') + ')</span><span>' + sa.callCount + ' 次调用 · ' + formatTokens(sa.totalTokens) + '</span></div></div>'
        ).join('');
        const unlinkedHtml = fleet.unlinkedCount > 0 ? '<div class="timeline-turn-box" style="font-size:12px;">存在 ' + fleet.unlinkedCount + ' 次父级不明调用 (' + formatTokens(fleet.unlinkedTotalTokens) + '), 未盲目合并.</div>' : '';
        const collabList = Array.isArray(fleet.collaborationTimeline) ? fleet.collaborationTimeline : [];
        const collabHtml = collabList.length > 0
          ? '<div class="timeline-turn-box"><div class="timeline-turn-hdr"><span>主子协作时间线</span><span>' + collabList.length + ' 条节点</span></div>' +
            collabList.slice(0, 40).map(ev => '<div class="timeline-call-row"><span>Step ' + (ev.stepIndex ?? '?') + ' · [' + escAttr(ev.role || ev.kind) + '] ' + escAttr(ev.detail || '') + '</span><span>' + escAttr(ev.modelLabel || '') + '</span></div>').join('') + '</div>'
          : '';
        const tasks = Array.isArray(fleet.taskEvents) ? fleet.taskEvents : [];
        const taskHtml = '<div class="timeline-turn-box"><div class="timeline-turn-hdr"><span>任务与调度记录</span><span>' + tasks.length + ' 条 · 任务依赖 DAG: 宿主暂未提供</span></div>' +
          (tasks.length > 0 ? tasks.slice(0, 30).map(te => '<div class="timeline-call-row"><span>Step ' + (te.stepIndex ?? '?') + ' · [' + escAttr(te.toolName) + '] ' + escAttr(te.summary || '') + '</span><span>' + escAttr(te.status || 'completed') + '</span></div>').join('') : '<div style="font-size:12px;color:var(--text-muted)">暂无显式任务或调度调用.</div>') +
          '</div>';
        bodyEl.innerHTML = '<div class="timeline-turn-box" style="font-size:12px;">主会话独占 <b>' + formatTokens(fleet.mainOnlyTotalTokens) + '</b> · 家族总计 <b>' + formatTokens(fleet.fleetCombinedTotalTokens) + '</b> (去重守恒: ' + (fleet.dedupVerified ? '通过' : '否') + ')</div>' + mainHtml + subHtml + unlinkedHtml + collabHtml + taskHtml;
      }
    }

    function closeTimelineModal() {
      timelineRequestSeq += 1;
      document.getElementById('timeline-modal')?.classList.remove('open');
    }

    function closeContextModal() {
      document.getElementById('context-modal')?.classList.remove('open');
    }

    async function openTimelineModal(sessionId, shortId, cwd, src) {
      const reqSeq = ++timelineRequestSeq;
      document.getElementById('timeline-modal-title').innerText = '会话时间线与历史 · ' + (shortId || sessionId);
      document.getElementById('timeline-modal-meta').innerText = (cwd ? ('工作目录: ' + cwd + ' | ') : '') + '会话 ID: ' + sessionId + (src ? (' | 来源: ' + src) : '');
      const bodyEl = document.getElementById('timeline-modal-body');
      bodyEl.innerHTML = '<div class="empty-state">正在读取请求历史...</div>';
      currentTimelineData = null;
      currentTimelineTab = 'turns';
      document.getElementById('timeline-modal').classList.add('open');

      const qs = 'sessionId=' + encodeURIComponent(sessionId) + (src ? ('&source=' + encodeURIComponent(src)) : '');
      const data = await fetchApi('/api/session-timeline?' + qs);
      if (reqSeq !== timelineRequestSeq) return;
      if (!document.getElementById('timeline-modal')?.classList.contains('open')) return;
      currentTimelineData = data;
      renderTimelineModalBody();
    }

    function handleDelegatedActionClick(event) {
      const btn = event.target && typeof event.target.closest === 'function'
        ? event.target.closest('[data-action]')
        : null;
      if (!btn) return;
      const action = btn.dataset.action;
      if (action === 'open-timeline') {
        openTimelineModal(
          btn.dataset.sessionId || '',
          btn.dataset.shortId || '',
          btn.dataset.cwd || '',
          btn.dataset.source || ''
        );
      } else if (action === 'copy-share') {
        copyTextFallback(btn.dataset.shareUrl || '');
      } else if (action === 'open-context') {
        const lim = Number(btn.dataset.contextLimit);
        openContextModal(
          btn.dataset.modelId || '',
          btn.dataset.modelLabel || '',
          Number.isFinite(lim) && lim > 0 ? lim : 128000
        );
      } else if (action === 'refresh-target') {
        loadTargetedSession();
      } else if (action === 'clear-target') {
        clearTargetedSession();
      }
    }

    document.getElementById('session-container')?.addEventListener('click', handleDelegatedActionClick);
    document.getElementById('targeted-session-host')?.addEventListener('click', handleDelegatedActionClick);

    document.addEventListener('keydown', (e) => {
      if (!e || e.isComposing || e.keyCode === 229) return;
      if (e.key !== 'Escape') return;
      const tlModal = document.getElementById('timeline-modal');
      if (tlModal && tlModal.classList.contains('open')) {
        closeTimelineModal();
        return;
      }
      const ctxModal = document.getElementById('context-modal');
      if (ctxModal && ctxModal.classList.contains('open')) {
        closeContextModal();
      }
    });

    document.getElementById('filter-session-query')?.addEventListener('input', renderSessionsGrid);
    document.getElementById('filter-session-status')?.addEventListener('change', renderSessionsGrid);
    document.getElementById('sort-session-by')?.addEventListener('change', renderSessionsGrid);
    document.querySelectorAll('#timeline-modal-tabs .modal-tab-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        currentTimelineTab = btn.getAttribute('data-tab') || 'turns';
        renderTimelineModalBody();
      });
    });

    document.getElementById('timeline-btn-close').onclick = closeTimelineModal;

    function openContextModal(modelId, modelLabel, currentLimit) {
      document.getElementById('modal-model-title').innerText = '配置 ' + (modelLabel || modelId || '当前模型') + ' 上下文上限';
      document.getElementById('modal-model-id').value = modelId;
      document.getElementById('modal-limit-input').value = currentLimit || 128000;
      document.getElementById('context-modal').classList.add('open');
    }

    document.getElementById('modal-btn-cancel').onclick = closeContextModal;

    document.getElementById('modal-preset-select').onchange = (e) => {
      if (e.target.value !== 'custom') {
        document.getElementById('modal-limit-input').value = e.target.value;
      }
    };

    document.getElementById('modal-btn-save').onclick = async () => {
      const modelId = document.getElementById('modal-model-id').value;
      const mode = document.getElementById('modal-mode-select').value;
      const limit = Number(document.getElementById('modal-limit-input').value);
      if (!modelId) {
        alert('无法识别目标模型标识');
        return;
      }
      const res = await fetch('/api/context-set', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-CLI-UI-CSRF-Token': CLI_UI_CSRF_TOKEN
        },
        body: JSON.stringify({ model: modelId, mode, limitTokens: limit, syncCliSettings: false })
      }).then(r => r.json());

      if (res && res.ok) {
        alert('✅ 上下文偏好已立即保存至磁盘！\\n生效说明: ' + (res.effectiveTiming?.explanation || '重启 CLI 或新开会话生效'));
        closeContextModal();
        runLoadCycle();
      } else {
        alert('❌ 保存失败: ' + (res?.error || '未知错误'));
      }
    };

    document.getElementById('modal-btn-clear').onclick = async () => {
      const modelId = document.getElementById('modal-model-id').value;
      if (!modelId) return;
      const res = await fetch('/api/context-set', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-CLI-UI-CSRF-Token': CLI_UI_CSRF_TOKEN
        },
        body: JSON.stringify({ model: modelId, clear: true, syncCliSettings: false })
      }).then(r => r.json());
      if (res && res.ok) {
        closeContextModal();
        runLoadCycle();
      } else {
        alert('❌ 清除失败: ' + (res?.error || '未知错误'));
      }
    };

    function clearRefreshTimer() {
      if (refreshTimer !== null) {
        clearTimeout(refreshTimer);
        refreshTimer = null;
      }
    }

    function scheduleNextRefresh() {
      clearRefreshTimer();
      if (document.hidden) return;
      refreshTimer = setTimeout(() => {
        refreshTimer = null;
        runLoadCycle();
      }, 2000);
    }

    async function runLoadCycle() {
      if (loadInFlight) {
        pendingImmediateRefresh = true;
        return;
      }
      loadInFlight = true;
      clearRefreshTimer();
      try {
        await loadData();
      } finally {
        loadInFlight = false;
        if (pendingImmediateRefresh && !document.hidden) {
          pendingImmediateRefresh = false;
          runLoadCycle();
        } else {
          scheduleNextRefresh();
        }
      }
    }

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        clearRefreshTimer();
      } else {
        runLoadCycle();
      }
    });

    document.getElementById('btn-refresh').onclick = () => runLoadCycle();
    document.getElementById('btn-toggle-theme').onclick = () => {
      const cur = document.documentElement.getAttribute('data-theme') || 'dark';
      const next = cur === 'dark' ? 'light' : 'dark';
      document.documentElement.setAttribute('data-theme', next);
    };

    runLoadCycle();
  </script>
</body>
</html>`;
  if (canUseStaticCache) {
    cachedDashboardHtmlKey = htmlCacheKey;
    cachedDashboardHtmlValue = html;
  }
  return html;
}

function getCliSessionTimeline({ sessionId, source = null, agCliDir = null, agDir = null } = {}) {
  const cleanSid = String(sessionId || '').trim();
  if (!cleanSid || /[/\\]|\.\./.test(cleanSid)) {
    return { ok: false, error: '无效会话 ID' };
  }
  const home = os.homedir();
  const resolvedCliDir = agCliDir || process.env.AG_CLI_DIR || path.join(home, '.gemini', 'antigravity-cli');
  const resolvedAgDir = agDir || process.env.AG_DIR || path.join(home, '.gemini', 'antigravity');

  const collector = require('./meter-collector');
  const cliTranscript = path.join(resolvedCliDir, 'brain', cleanSid, '.system_generated', 'logs', 'transcript.jsonl');
  const desktopTranscript = path.join(resolvedAgDir, 'brain', cleanSid, '.system_generated', 'logs', 'transcript.jsonl');
  const reqSrc = source ? String(source).trim().toLowerCase() : '';
  const hasCliTranscript = fs.existsSync(cliTranscript);
  const hasDesktopTranscript = fs.existsSync(desktopTranscript);
  const useDesktop = reqSrc === 'desktop' || (reqSrc !== 'cli' && !hasCliTranscript && hasDesktopTranscript);
  const transcriptPath = useDesktop ? desktopTranscript : (hasCliTranscript ? cliTranscript : desktopTranscript);
  const actualSource = useDesktop ? 'desktop' : 'cli';
  const convDir = path.join(path.dirname(path.dirname(path.dirname(path.dirname(transcriptPath)))), 'conversations');
  const parsed = typeof collector.parseTranscriptForSessionTimeline === 'function'
    ? collector.parseTranscriptForSessionTimeline(transcriptPath, cleanSid, convDir, actualSource)
    : { turns: [], calls: [], subagentLinks: [], rawSteps: [], toolEntries: [] };

  const targetCascadeIds = [cleanSid];
  for (const lnk of (parsed.subagentLinks || [])) {
    const subCid = String(lnk?.childCascadeId || lnk?.cascadeId || lnk?.conversationId || '').trim();
    if (subCid && !targetCascadeIds.includes(subCid)) targetCascadeIds.push(subCid);
  }
  const queriedCalls = typeof collector.loadLedgerCallsForCascadeSync === 'function'
    ? collector.loadLedgerCallsForCascadeSync(resolvedAgDir, targetCascadeIds)
    : (() => {
        const ledger = collector.loadPricingLedger(resolvedAgDir, { readOnly: true });
        const all = (ledger && !ledger.__corrupted && !ledger.__unreadable && ledger.calls)
          ? Object.values(ledger.calls).filter(c => c && typeof c === 'object')
          : [];
        const idSet = new Set(targetCascadeIds.map(v => v.toLowerCase()));
        return all.filter(c => idSet.has(String(c.cascadeId || '').trim().toLowerCase()));
      })();
  const allLedgerCalls = Array.isArray(queriedCalls) ? queriedCalls.filter(c => c && typeof c === 'object') : [];
  const rawSidCalls = allLedgerCalls.filter(c => String(c.cascadeId || '').trim().toLowerCase() === cleanSid.toLowerCase());
  const ledgerCalls = (reqSrc === 'cli' || reqSrc === 'desktop')
    ? rawSidCalls.filter(c => !c.source || String(c.source).trim().toLowerCase() === reqSrc)
    : rawSidCalls;
  const isCliUsage = !useDesktop && (hasCliTranscript || (!hasDesktopTranscript && ledgerCalls.some(c => String(c.source || '').trim().toLowerCase() === 'cli')));

  const subagentInfo = typeof collector.collectVerifiedSubagentCallsForSessionSync === 'function'
    ? collector.collectVerifiedSubagentCallsForSessionSync({
        cascadeId: cleanSid,
        rootEntries: useDesktop
          ? [{ dir: resolvedAgDir, source: 'desktop' }, { dir: resolvedCliDir, source: 'cli' }]
          : [{ dir: resolvedCliDir, source: 'cli' }, { dir: resolvedAgDir, source: 'desktop' }],
        initialLinks: parsed.subagentLinks || [],
        ledgerCalls: allLedgerCalls
      })
    : { subagentCalls: [] };

  const rawMergedCalls = [...(parsed.calls || []), ...ledgerCalls, ...(subagentInfo.subagentCalls || [])];
  const prelimTurns = [...(parsed.turns || [])]
    .sort((a, b) => ((a.stepIndex ?? 0) - (b.stepIndex ?? 0)) || ((a.timestamp || 0) - (b.timestamp || 0)))
    .map((t, idx) => ({ ...t, turnIndex: idx + 1 }));
  const toolInsights = typeof collector.extractSessionToolInsights === 'function'
    ? collector.extractSessionToolInsights(parsed.toolEntries || [], prelimTurns)
    : { fileActivities: [], fileActivitySummary: null, commandExecutions: [], commandSummary: null, taskEvents: [], toolExecEvents: [] };

  const grouped = typeof core.groupSessionCallsByTurns === 'function'
    ? core.groupSessionCallsByTurns(parsed.turns || [], rawMergedCalls, {
        cascadeId: cleanSid,
        sessionSource: isCliUsage ? 'cli' : 'desktop',
        toolExecEvents: toolInsights.toolExecEvents,
        taskEvents: toolInsights.taskEvents
      })
    : { turns: [], calls: rawMergedCalls, totalCalls: rawMergedCalls.length };
  const flatCalls = [
    ...(grouped.turns || []).flatMap(t => t.calls || []),
    ...(grouped.unlinkedSubagentCalls || [])
  ];
  const contextChangeEvents = typeof core.detectContextChangeEvents === 'function'
    ? core.detectContextChangeEvents(parsed.rawSteps || [], flatCalls, { cascadeId: cleanSid })
    : [];

  return {
    ok: true,
    sessionId: cleanSid,
    totalCalls: grouped.totalCalls ?? flatCalls.length,
    mainCallsCount: grouped.mainCallsCount ?? flatCalls.filter(c => c.agentRole !== 'subagent').length,
    subagentCallsCount: grouped.subagentCallsCount ?? flatCalls.filter(c => c.agentRole === 'subagent').length,
    turns: grouped.turns || [],
    calls: flatCalls,
    modelBreakdown: grouped.modelBreakdown || [],
    sessionTokenTotals: grouped.sessionTokenTotals || null,
    ...(grouped.cliReportedUsage ? { cliReportedUsage: grouped.cliReportedUsage } : {}),
    contextChangeEvents,
    contextDeltaSummary: grouped.contextDeltaSummary || null,
    timingSummary: grouped.timingSummary || null,
    agentFleetSummary: grouped.agentFleetSummary || null,
    fileActivities: toolInsights.fileActivities || [],
    fileActivitySummary: toolInsights.fileActivitySummary || null,
    commandExecutions: toolInsights.commandExecutions || [],
    commandSummary: toolInsights.commandSummary || null
  };
}

async function startCliUiServer(options = {}) {
  const stateDir = options.stateDir || getStateDir();
  const existing = readRunningUiServer(stateDir);
  const preferredPort = Number(options.port) || DEFAULT_CLI_UI_PORT;

  if (existing && existing.port && (!options.port || Number(options.port) === existing.port)) {
    const isAlive = await new Promise((resolve) => {
      let settled = false;
      const finish = (val) => {
        if (settled) return;
        settled = true;
        resolve(val);
      };
      const req = http.get(`http://127.0.0.1:${existing.port}/api/status`, { timeout: 800, agent: false }, (res) => {
        if (res.statusCode !== 200) {
          res.resume();
          finish(false);
          return;
        }
        const chunks = [];
        let totalBytes = 0;
        const maxStatusBytes = 16 * 1024;
        res.on('data', (chunk) => {
          const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          totalBytes += buf.length;
          if (totalBytes > maxStatusBytes) {
            req.destroy();
            finish(false);
            return;
          }
          chunks.push(buf);
        });
        res.on('end', () => {
          try {
            const data = JSON.parse(Buffer.concat(chunks, totalBytes).toString('utf8'));
            const matched = Boolean(
              data
              && data.ok === true
              && Number.isInteger(Number(existing.pid))
              && Number(data.pid) === Number(existing.pid)
            );
            finish(matched);
          } catch {
            finish(false);
          }
        });
        res.on('error', () => finish(false));
      });
      req.on('error', () => finish(false));
      req.on('timeout', () => { req.destroy(); finish(false); });
    });
    if (isAlive) {
      const baseUrl = `http://127.0.0.1:${existing.port}`;
      const qsParts = [];
      if (options.sessionId) qsParts.push(`sessionId=${encodeURIComponent(String(options.sessionId).trim())}`);
      if (options.source) qsParts.push(`source=${encodeURIComponent(String(options.source).trim())}`);
      const url = qsParts.length ? `${baseUrl}/?${qsParts.join('&')}` : baseUrl;
      if (options.open !== false && !options.noOpen) {
        openUrlInDefaultBrowser(url, { spawn: options._spawnBrowser || options.spawnBrowser, env: options.env });
      }
      return {
        ok: true,
        reused: true,
        port: existing.port,
        pid: existing.pid,
        baseUrl,
        url
      };
    }
  }

  let server = null;
  let allocatedPort = preferredPort;
  let attempts = 0;
  const csrfToken = crypto.randomBytes(24).toString('hex');
  let inflightUsageHistoryPromise = null;

  const getSharedUsageHistory = () => {
    if (!inflightUsageHistoryPromise) {
      inflightUsageHistoryPromise = collector.collectTokenHistoryAsync({
        stateDir: options.stateDir,
        agCliDir: options.agCliDir,
        agDir: options.agDir,
        ...(options.wslRoots !== undefined ? { wslRoots: options.wslRoots } : {}),
        force: true,
        readOnly: true
      }).finally(() => {
        inflightUsageHistoryPromise = null;
      });
    }
    return inflightUsageHistoryPromise;
  };

  while (attempts < MAX_PORT_ATTEMPTS) {
    try {
      const testPort = preferredPort + attempts;
      const srv = http.createServer(async (req, res) => {
        res.setHeader('X-Content-Type-Options', 'nosniff');

        if (!isLoopbackHostHeader(req.headers?.host)) {
          res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ ok: false, error: 'Forbidden host' }));
          return;
        }

        const reqUrl = new URL(req.url, `http://127.0.0.1:${testPort}`);
        const pathname = reqUrl.pathname;

        const reqOrigin = String(req.headers?.origin || '').trim();
        if (reqOrigin && isLoopbackOrigin(reqOrigin)) {
          res.setHeader('Access-Control-Allow-Origin', reqOrigin);
          res.setHeader('Vary', 'Origin');
        }
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-CLI-UI-CSRF-Token');

        if (req.method === 'OPTIONS') {
          res.writeHead(204);
          res.end();
          return;
        }

        if (pathname === '/api/status') {
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({
            ok: true,
            version: PROJECT_VERSION || '0.9.0',
            displayVersion: DISPLAY_VERSION || '0.9.0',
            port: testPort,
            pid: process.pid,
            uptimeSec: Math.round(process.uptime()),
            now: new Date().toISOString()
          }));
          return;
        }

        if (pathname === '/api/sessions') {
          try {
            const scan = scanCliSessions({
              stateDir: options.stateDir,
              agCliDir: options.agCliDir,
              agDir: options.agDir
            });
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify(scan));
          } catch (err) {
            res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ ok: false, error: err.message }));
          }
          return;
        }

        if (pathname === '/api/usage') {
          try {
            const hasExplicitPeriod = reqUrl.searchParams.has('period');
            const period = reqUrl.searchParams.get('period') || 'all';
            const includeSummary = reqUrl.searchParams.get('summary') === '1' || !hasExplicitPeriod;
            const account = reqUrl.searchParams.get('account') || undefined;
            const model = reqUrl.searchParams.get('model') || undefined;
            const sharedHistory = await getSharedUsageHistory();
            const baseQueryOpts = {
              ...(account ? { account } : {}),
              ...(model ? { model } : {}),
              ...(options.now instanceof Date ? { now: options.now } : {}),
              ...(options.tzOffsetMinutes !== undefined ? { tzOffsetMinutes: options.tzOffsetMinutes } : {}),
              stateDir: options.stateDir,
              agCliDir: options.agCliDir,
              agDir: options.agDir,
              ...(options.wslRoots !== undefined ? { wslRoots: options.wslRoots } : {}),
              _history: sharedHistory,
              readOnly: true
            };
            const usage = await queryCliUsage({
              ...baseQueryOpts,
              period
            });
            let payload = usage;
            if (includeSummary && usage && usage.ok) {
              const [todayUsage, monthUsage, allUsage] = await Promise.all([
                period === 'today' ? Promise.resolve(usage) : queryCliUsage({ ...baseQueryOpts, period: 'today' }),
                period === 'month' ? Promise.resolve(usage) : queryCliUsage({ ...baseQueryOpts, period: 'month' }),
                period === 'all' ? Promise.resolve(usage) : queryCliUsage({ ...baseQueryOpts, period: 'all' })
              ]);
              const resolvePeriodTotals = (resObj) => {
                if (resObj && resObj.ok && resObj.totals) return resObj.totals;
                if (resObj && resObj.code === 'MODEL_NOT_FOUND') return createZeroUsageTotals();
                return null;
              };
              const resolvePeriodEntry = (resObj) => {
                const t = resolvePeriodTotals(resObj);
                if (!t) return null;
                return {
                  totals: t,
                  sourceBreakdown: resObj?.ok
                    ? (resObj.sourceBreakdown || null)
                    : { desktop: 0, cli: 0, legacyUnallocated: 0 }
                };
              };
              const todayTotals = resolvePeriodTotals(todayUsage);
              const monthTotals = resolvePeriodTotals(monthUsage);
              const allTotals = resolvePeriodTotals(allUsage);
              payload = {
                ...usage,
                todayTotals,
                monthTotals,
                allTotals,
                periods: {
                  today: resolvePeriodEntry(todayUsage),
                  month: resolvePeriodEntry(monthUsage),
                  all: resolvePeriodEntry(allUsage)
                }
              };
            }
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify(payload));
          } catch (err) {
            res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ ok: false, error: err.message }));
          }
          return;
        }

        if (pathname === '/api/session-timeline') {
          try {
            const sessionId = reqUrl.searchParams.get('sessionId') || '';
            const source = reqUrl.searchParams.get('source') || '';
            const timeline = getCliSessionTimeline({
              sessionId,
              source,
              agCliDir: options.agCliDir,
              agDir: options.agDir
            });
            res.writeHead(timeline.ok ? 200 : 400, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify(timeline));
          } catch (err) {
            res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ ok: false, error: err.message }));
          }
          return;
        }

        if (pathname === '/api/session-detail') {
          try {
            const sessionId = reqUrl.searchParams.get('sessionId') || '';
            const source = reqUrl.searchParams.get('source') || '';
            const detail = getSessionDetail({
              sessionId,
              source,
              stateDir: options.stateDir,
              agCliDir: options.agCliDir,
              agDir: options.agDir
            });
            const status = detail.ok ? 200 : (detail.code === 'SESSION_NOT_FOUND' ? 404 : 400);
            res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify(detail));
          } catch (err) {
            res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ ok: false, error: err.message }));
          }
          return;
        }

        if (pathname === '/api/context-set' && req.method === 'POST') {
          const authCheck = validateMutationRequest(req, csrfToken, {
            requireCsrfToken: options.requireCsrfToken,
            env: options.env
          });
          if (!authCheck.ok) {
            res.writeHead(authCheck.status || 403, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ ok: false, error: authCheck.error || 'Forbidden' }));
            return;
          }
          const declaredLen = Number(req.headers?.['content-length']);
          if (Number.isFinite(declaredLen) && declaredLen > MAX_POST_BODY_BYTES) {
            res.writeHead(413, { 'Content-Type': 'application/json; charset=utf-8', Connection: 'close' });
            res.end(JSON.stringify({ ok: false, error: 'Payload too large' }));
            req.resume();
            return;
          }
          const chunks = [];
          let totalBytes = 0;
          let exceeded = false;
          req.on('error', () => {});
          req.on('data', (chunk) => {
            if (exceeded) return;
            const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
            totalBytes += buf.length;
            if (totalBytes > MAX_POST_BODY_BYTES) {
              exceeded = true;
              chunks.length = 0;
              res.writeHead(413, { 'Content-Type': 'application/json; charset=utf-8', Connection: 'close' });
              res.end(JSON.stringify({ ok: false, error: 'Payload too large' }));
              res.once('finish', () => {
                try { req.destroy(); } catch {}
              });
              return;
            }
            chunks.push(buf);
          });
          req.on('end', () => {
            if (exceeded) return;
            try {
              const body = totalBytes > 0 ? Buffer.concat(chunks, totalBytes).toString('utf8') : '';
              const parsed = JSON.parse(body || '{}');
              const saveRes = saveCliModelContextPreference({
                model: parsed.model,
                mode: parsed.mode || 'fixed',
                limitTokens: parsed.limitTokens ? Number(parsed.limitTokens) : null,
                clear: Boolean(parsed.clear),
                syncCliSettings: parsed.syncCliSettings !== false,
                stateDir: options.stateDir,
                agCliDir: options.agCliDir
              });
              res.writeHead(saveRes.ok ? 200 : 400, { 'Content-Type': 'application/json; charset=utf-8' });
              res.end(JSON.stringify(saveRes));
            } catch (err) {
              res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
              res.end(JSON.stringify({ ok: false, error: '无效请求 JSON: ' + err.message }));
            }
          });
          return;
        }

        if (pathname === '/api/terminal') {
          try {
            const colsParam = reqUrl.searchParams.get('cols');
            const ansiParam = reqUrl.searchParams.get('ansi') === '1';
            const scan = scanCliSessions({
              stateDir: options.stateDir,
              agCliDir: options.agCliDir,
              agDir: options.agDir
            });
            const rendered = renderCliTerminalDashboard(scan, {
              ...(colsParam !== null ? { columns: Number(colsParam) } : {}),
              ansi: ansiParam
            });
            res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end(rendered);
          } catch (err) {
            res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end(err.message);
          }
          return;
        }

        if (pathname === '/' || pathname === '/index.html') {
          res.writeHead(200, {
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'no-store'
          });
          res.end(renderDashboardHtml({ csrfToken }));
          return;
        }

        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not Found');
      });

      await new Promise((resolve, reject) => {
        srv.once('error', reject);
        srv.listen(testPort, '127.0.0.1', () => {
          server = srv;
          allocatedPort = testPort;
          resolve();
        });
      });
      break;
    } catch (e) {
      if (e.code === 'EADDRINUSE') {
        attempts++;
        continue;
      }
      throw e;
    }
  }

  if (!server) {
    throw new Error(`无法在 127.0.0.1 分配端口 (${preferredPort}~${preferredPort + attempts}) 启动独立看板`);
  }

  const baseUrl = `http://127.0.0.1:${allocatedPort}`;
  const qsParts = [];
  if (options.sessionId) qsParts.push(`sessionId=${encodeURIComponent(String(options.sessionId).trim())}`);
  if (options.source) qsParts.push(`source=${encodeURIComponent(String(options.source).trim())}`);
  const url = qsParts.length ? `${baseUrl}/?${qsParts.join('&')}` : baseUrl;
  writeRunningUiServer({
    port: allocatedPort,
    pid: process.pid,
    url: baseUrl,
    startedAt: new Date().toISOString()
  }, stateDir);

  let cleanedUp = false;
  const detachProcessListeners = () => {
    process.removeListener('exit', cleanup);
    process.removeListener('SIGINT', cleanup);
    process.removeListener('SIGTERM', cleanup);
  };
  const cleanup = () => {
    if (cleanedUp) return;
    cleanedUp = true;
    detachProcessListeners();
    clearRunningUiServer(stateDir);
    try {
      if (server) {
        if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
        if (typeof server.closeIdleConnections === 'function') server.closeIdleConnections();
        if (server.listening) server.close();
        if (typeof server.unref === 'function') server.unref();
      }
    } catch {}
  };
  server.once('close', () => {
    detachProcessListeners();
    clearRunningUiServer(stateDir);
  });
  process.once('exit', cleanup);
  process.once('SIGINT', cleanup);
  process.once('SIGTERM', cleanup);

  if (options.open !== false && !options.noOpen) {
    openUrlInDefaultBrowser(url, { spawn: options._spawnBrowser || options.spawnBrowser, env: options.env });
  }

  return {
    ok: true,
    reused: false,
    port: allocatedPort,
    pid: process.pid,
    baseUrl,
    url,
    csrfToken,
    server,
    close: cleanup
  };
}

module.exports = {
  DEFAULT_CLI_UI_PORT,
  MAX_POST_BODY_BYTES,
  CSRF_HEADER_NAME,
  isLoopbackHostHeader,
  isLoopbackOrigin,
  validateMutationRequest,
  safeRepeat,
  stripAnsiSequences,
  isFullwidthCodePoint,
  getTerminalDisplayWidth,
  clearTerminalWidthCache,
  getTerminalWidthCacheStats,
  truncateTerminalText,
  padTerminalCell,
  renderTerminalProgressBar,
  formatTerminalTable,
  renderCliTerminalDashboard,
  getCliUiLockFilePath,
  computeUsageCacheHitRate,
  readRunningUiServer,
  writeRunningUiServer,
  clearRunningUiServer,
  getCliSessionTimeline,
  renderDashboardHtml,
  openUrlInDefaultBrowser,
  startCliUiServer
};
