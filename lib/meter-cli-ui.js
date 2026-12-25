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
const { scanCliSessions, getSessionDetail, maskSessionId, queryCliUsage, saveCliModelContextPreference, resolveCliModelContextBudget, computeCacheHitRate } = require('./meter-cli-monitor');
const { PROJECT_VERSION, DISPLAY_VERSION, loadModulesConfig, normalizeClientLanguage } = require('./modules-config');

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

const CLI_UI_LANGUAGES = Object.freeze([
  Object.freeze({ code: 'zh-CN', label: '简体中文', rtl: false }),
  Object.freeze({ code: 'zh-TW', label: '繁體中文', rtl: false }),
  Object.freeze({ code: 'en', label: 'English', rtl: false }),
  Object.freeze({ code: 'ja', label: '日本語', rtl: false }),
  Object.freeze({ code: 'ko', label: '한국어', rtl: false }),
  Object.freeze({ code: 'es', label: 'Español', rtl: false }),
  Object.freeze({ code: 'fr', label: 'Français', rtl: false }),
  Object.freeze({ code: 'de', label: 'Deutsch', rtl: false }),
  Object.freeze({ code: 'pt-BR', label: 'Português (Brasil)', rtl: false }),
  Object.freeze({ code: 'it', label: 'Italiano', rtl: false }),
  Object.freeze({ code: 'ru', label: 'Русский', rtl: false }),
  Object.freeze({ code: 'uk', label: 'Українська', rtl: false }),
  Object.freeze({ code: 'ar', label: 'العربية', rtl: true }),
  Object.freeze({ code: 'hi', label: 'हिन्दी', rtl: false }),
  Object.freeze({ code: 'id', label: 'Bahasa Indonesia', rtl: false }),
  Object.freeze({ code: 'vi', label: 'Tiếng Việt', rtl: false }),
  Object.freeze({ code: 'th', label: 'ไทย', rtl: false }),
  Object.freeze({ code: 'tr', label: 'Türkçe', rtl: false }),
  Object.freeze({ code: 'nl', label: 'Nederlands', rtl: false }),
  Object.freeze({ code: 'pl', label: 'Polski', rtl: false }),
  Object.freeze({ code: 'nb-NO', label: 'Norsk bokmål', rtl: false }),
  Object.freeze({ code: 'es-419', label: 'Español latinoamericano', rtl: false }),
  Object.freeze({ code: 'bn', label: 'বাংলা', rtl: false }),
  Object.freeze({ code: 'cs', label: 'Čeština', rtl: false }),
  Object.freeze({ code: 'fi', label: 'Suomi', rtl: false }),
  Object.freeze({ code: 'fil', label: 'Filipino', rtl: false }),
  Object.freeze({ code: 'kk', label: 'Қазақ тілі', rtl: false }),
  Object.freeze({ code: 'ms', label: 'Melayu', rtl: false }),
  Object.freeze({ code: 'ro', label: 'Română', rtl: false }),
  Object.freeze({ code: 'si', label: 'සිංහල', rtl: false }),
  Object.freeze({ code: 'sv', label: 'Svenska', rtl: false }),
  Object.freeze({ code: 'uz', label: 'O\u2018zbek', rtl: false })
]);

const VALID_CLI_UI_LANGUAGES = new Set(CLI_UI_LANGUAGES.map((l) => l.code));
const RTL_CLI_UI_LANGUAGES = new Set(CLI_UI_LANGUAGES.filter((l) => l.rtl).map((l) => l.code));
const CLI_UI_LATAM_ES_REGIONS = new Set([
  '419', 'ar', 'bo', 'cl', 'co', 'cr', 'cu', 'do', 'ec', 'gt',
  'hn', 'mx', 'ni', 'pa', 'pe', 'pr', 'py', 'sv', 'uy', 've', 'us'
]);

function normalizeCliUiLanguage(lang) {
  if (typeof lang !== 'string') return null;
  const trimmed = lang.trim();
  if (!trimmed) return null;
  if (VALID_CLI_UI_LANGUAGES.has(trimmed)) return trimmed;
  const lower = trimmed.toLowerCase().replace(/_/g, '-');
  if (lower === 'zh-tw' || lower === 'zh-hk' || lower === 'zh-mo' || lower === 'zh-hant' || lower.startsWith('zh-hant-') || lower === 'tw') return 'zh-TW';
  if (lower === 'zh' || lower === 'zh-cn' || lower === 'zh-sg' || lower === 'zh-hans' || lower.startsWith('zh-hans-') || lower.startsWith('zh-') || lower === 'cn') return 'zh-CN';
  if (lower === 'en' || lower === 'english' || lower.startsWith('en-')) return 'en';
  if (lower === 'ja' || lower.startsWith('ja-')) return 'ja';
  if (lower === 'ko' || lower.startsWith('ko-')) return 'ko';
  if (lower === 'es-419') return 'es-419';
  if (lower.startsWith('es-')) {
    const region = lower.slice(3).split('-')[0];
    return CLI_UI_LATAM_ES_REGIONS.has(region) ? 'es-419' : 'es';
  }
  if (lower === 'es') return 'es';
  if (lower === 'fr' || lower.startsWith('fr-')) return 'fr';
  if (lower === 'de' || lower.startsWith('de-')) return 'de';
  if (lower === 'pt' || lower === 'pt-br' || lower.startsWith('pt-')) return 'pt-BR';
  if (lower === 'it' || lower.startsWith('it-')) return 'it';
  if (lower === 'ru' || lower.startsWith('ru-')) return 'ru';
  if (lower === 'uk' || lower.startsWith('uk-')) return 'uk';
  if (lower === 'ar' || lower.startsWith('ar-')) return 'ar';
  if (lower === 'hi' || lower.startsWith('hi-')) return 'hi';
  if (lower === 'id' || lower === 'in' || lower.startsWith('id-') || lower.startsWith('in-')) return 'id';
  if (lower === 'vi' || lower.startsWith('vi-')) return 'vi';
  if (lower === 'th' || lower.startsWith('th-')) return 'th';
  if (lower === 'tr' || lower.startsWith('tr-')) return 'tr';
  if (lower === 'nl' || lower.startsWith('nl-')) return 'nl';
  if (lower === 'pl' || lower.startsWith('pl-')) return 'pl';
  if (lower === 'nb' || lower === 'nb-no' || lower.startsWith('nb-') || lower === 'no' || lower.startsWith('no-')) return 'nb-NO';
  if (lower === 'bn' || lower.startsWith('bn-')) return 'bn';
  if (lower === 'cs' || lower === 'cz' || lower.startsWith('cs-')) return 'cs';
  if (lower === 'fi' || lower.startsWith('fi-')) return 'fi';
  if (lower === 'fil' || lower === 'tl' || lower.startsWith('fil-') || lower.startsWith('tl-')) return 'fil';
  if (lower === 'kk' || lower.startsWith('kk-')) return 'kk';
  if (lower === 'ms' || lower.startsWith('ms-')) return 'ms';
  if (lower === 'ro' || lower.startsWith('ro-')) return 'ro';
  if (lower === 'si' || lower.startsWith('si-')) return 'si';
  if (lower === 'sv' || lower.startsWith('sv-')) return 'sv';
  if (lower === 'uz' || lower.startsWith('uz-')) return 'uz';
  return null;
}

function resolveCliUiLanguage(options = {}) {
  const explicit = normalizeCliUiLanguage(options?.lang || options?.locale);
  if (explicit) return explicit;
  if (options?.modulesConfig && typeof options.modulesConfig === 'object') {
    const zh = options.modulesConfig.modules?.chinese;
    if (zh && typeof zh === 'object') {
      const normalized = normalizeCliUiLanguage(zh.language) || normalizeClientLanguage(zh.language, zh.enabled);
      if (normalized) return normalized;
    }
  }
  if (options?.stateDir || options?.useModulesConfig === true) {
    try {
      const cfg = loadModulesConfig({
        ...(options.stateDir ? { stateDir: options.stateDir } : {}),
        allowLegacyMigration: false
      });
      const zh = cfg?.modules?.chinese;
      if (zh && typeof zh === 'object') {
        const normalized = normalizeCliUiLanguage(zh.language) || normalizeClientLanguage(zh.language, zh.enabled);
        if (normalized) return normalized;
      }
    } catch {}
  }
  return 'en';
}

const CLI_UI_I18N = Object.freeze({
  en: Object.freeze({
    pageTitle: 'Antigravity CLI Dashboard',
    brandTitle: 'Antigravity CLI Dashboard',
    languageLabel: 'Language',
    refresh: 'Refresh',
    theme: 'Theme',
    syncLive: 'Live · {time}',
    syncLiveInit: 'Live (2s)',
    syncReconnecting: 'Reconnecting · Retry',
    syncOffline: 'Offline · Retry',
    syncTooltipLive: 'Connected. Last synced at {time}. Click to refresh now.',
    syncTooltipError: 'Sync interrupted. Click to retry immediately.',
    retryNow: 'Retry now',
    sessionsErrorWithStale: 'Unable to refresh /api/sessions ({detail}). Showing last synced sessions from {ago}.',
    sessionsErrorInitial: 'Unable to load /api/sessions ({detail}). Retrying automatically.',
    networkErrorDetail: 'Network error',
    httpErrorDetail: 'HTTP {status}',
    kpiRegionLabel: 'Key Performance Indicators',
    kpiActiveSessions: 'Active CLI Sessions',
    kpiTotalSessionsInit: 'Total: --',
    kpiTotalSessions: 'Total: {total} · Ended: {ended}',
    kpiTotalSessionsZero: 'Total: 0',
    kpiTodayTokens: 'Today Tokens',
    kpiMonthTokensInit: 'This Month: --',
    kpiMonthTokens: 'This Month: {value}',
    kpiAllTokens: 'All time: {value}',
    kpiWrites: 'Writes: {value}',
    kpiUsageError: 'Usage data unavailable ({detail})',
    kpiCacheRate: 'Cache Read Ratio',
    kpiCacheTokensInit: 'Cached Reads: --',
    kpiCacheTokens: 'Cached Reads: {value}',
    kpiSourceBreakdown: 'Source Breakdown',
    kpiSharedLedger: 'Shared local ledger',
    sectionConcurrentTitle: 'Concurrent CLI Sessions',
    sectionConcurrentSub: 'Isolated by session ID, concurrent workspaces without interference',
    searchPlaceholder: 'Search workspace, session ID, or model...',
    searchAriaLabel: 'Search workspace, session ID, or model',
    filterStatusAriaLabel: 'Filter by status',
    statusAll: 'All statuses',
    statusActive: 'Active',
    statusIdle: 'Idle',
    statusStale: 'Ended / History',
    sortAriaLabel: 'Sort sessions',
    sortRecent: 'Sort: Recent',
    sortContextDesc: 'Sort: Context Used',
    sortTokensDesc: 'Sort: Tokens',
    scanningEmpty: 'Scanning local CLI sessions...',
    noSessionsEmpty: 'No active or historical CLI sessions found. Run <code>agy</code> in your terminal to display them automatically.',
    noFilteredSessionsEmpty: 'No sessions match the current filters. Try clearing the search query or broadening the status filter.',
    sessionsCountZero: '0 / 0 sessions',
    sessionsCount: 'Showing {shown} / {total} sessions',
    filteredTotal: 'Filtered Total:',
    avgCacheHit: 'Avg Cache Hit:',
    standaloneSession: 'Standalone Session',
    unknownValue: 'Unknown',
    unknownModel: 'Unknown Model',
    noUsageYet: 'No usage yet',
    subagentTag: '(Subagent)',
    staleSyncBadge: 'Stale',
    pillActive: 'Active',
    pillIdle: 'Idle',
    pillStarted: 'Started',
    pillEnded: 'Ended',
    limitSourcePref: 'Pref',
    limitSourceSettings: 'Settings',
    contextUsedLabel: 'Context Used',
    usedLabel: 'Used:',
    limitLabel: 'Limit:',
    remainingLabel: 'Remaining:',
    totalTokensMetric: 'Total Tokens',
    cacheRatioMetric: 'Cache Read Ratio',
    turnsStepsMetric: 'Turns & Steps',
    turnsStepsValue: '{turns} turns · {steps} steps',
    speedMetric: 'Streaming Speed',
    lastActivePrefix: 'Last active:',
    btnTimeline: 'Timeline',
    btnCopyShareTitle: 'Copy direct link to this session',
    btnContextBudget: 'Context Budget',
    timeJustNow: 'just now',
    timeSecAgo: '{n}s ago',
    timeMinAgo: '{n}m ago',
    timeHrAgo: '{n}h ago',
    cliReportedUsage: 'CLI Reported: <b>{total}</b> · Cached Reads: <b>{cache}</b>',
    targetLocating: 'Locating session by exact ID: <code>{id}</code>...',
    targetCancel: 'Cancel',
    targetNotFoundTitle: 'Target session not found',
    targetReqId: 'Requested ID:',
    targetSourceLabel: 'Source:',
    targetDismiss: 'Dismiss',
    targetNotFoundFallback: 'No local transcript or ledger records found for this session.',
    targetNotFoundHint: 'Full CLI session list is preserved below without auto-selecting another session.',
    targetSourceDesktop: 'Desktop Session',
    targetSourceCli: 'CLI Session',
    targetCurrentSession: 'Targeted Session',
    targetOpenTimeline: 'View Timeline & Insights',
    targetCopyLink: 'Copy Link',
    targetRefresh: 'Refresh',
    targetClose: 'Close',
    targetContextTitle: 'Targeted Session Context ({source})',
    targetTotalPrefix: 'Total:',
    targetCacheHitPrefix: 'Cache Hit:',
    targetSpeedPrefix: 'Speed:',
    modalContextTitle: 'Configure Model Context Budget',
    modalContextTitleFor: 'Configure {model} Context Budget',
    modalModeLabel: 'Budget Mode',
    modalModeFixed: 'Fixed Token Budget',
    modalModeDefault: 'Official Default (128K)',
    modalLimitLabel: 'Context Limit (Tokens)',
    modalPresetCustom: 'Custom value...',
    modalLimitPlaceholder: 'Enter integer token count',
    modalContextHint: 'Saved immediately to shared local config. Applies on the next CLI launch or new session.',
    modalBtnClear: 'Reset to Default',
    modalBtnClearing: 'Resetting...',
    modalBtnCancel: 'Cancel',
    modalBtnSave: 'Save Budget',
    modalBtnSaving: 'Saving...',
    modalErrNoModel: 'Unable to identify the target model.',
    modalErrInvalidLimit: 'Please enter a valid positive integer token limit.',
    modalErrSaveFailed: 'Save failed: {detail}',
    modalErrClearFailed: 'Reset failed: {detail}',
    toastSaved: 'Context limit saved ({limit}). {timing}',
    toastSavedDefault: 'Context budget updated. {timing}',
    toastTimingFallback: 'Applies on next CLI session.',
    toastCleared: 'Context limit reset to default.',
    toastLinkCopied: 'Session link copied to clipboard.',
    toastLinkCopyFailed: 'Failed to copy session link to clipboard.',
    toastDismissLabel: 'Dismiss notification',
    timelineTitle: 'Request Timeline & History',
    timelineTitleFor: 'Session Timeline · {id}',
    timelineTabsAriaLabel: 'Timeline views',
    timelineTabTurns: 'Turns & Δ',
    timelineTabTiming: 'Phase Timing',
    timelineTabFiles: 'File Activity',
    timelineTabCommands: 'Commands',
    timelineTabFleet: 'Agent Fleet',
    timelineLoading: 'Loading request history...',
    timelineLoadFailed: 'Failed to load timeline: {detail}',
    timelineNoCalls: 'No recorded model calls for this session yet.',
    timelineRequestDetails: 'Request Details',
    timelineContextEvolution: 'Context Evolution: Initial <b>{initial}</b> → Latest <b>{latest}</b> {delta}',
    timelineModelSummary: 'Summary by Executed Model',
    timelineModelSummaryWithCache: 'Summary by Executed Model (incl. cache reads)',
    timelineCallsCount: '{count} calls',
    timelineConsistent: 'Verified',
    timelineTotalShort: 'Total',
    timelineDurationShort: 'Duration',
    timelineTurnHeader: 'Turn {turn} · {preview}',
    timelineMaxJump: 'Max Jump',
    timelineNoTiming: 'No phase timing metrics available for this session.',
    timelineActiveWall: 'Active Wall Time: {sec}s',
    timelineTimingCalls: '{calls} calls · {tools} tools',
    timelineTtft: 'Time to First Token (TTFT, {count} calls)',
    timelineStreaming: 'Model Streaming ({count} calls)',
    timelineToolExec: 'Tool Execution Overhead',
    timelineToolEstimated: ' (estimated)',
    timelineNoFiles: 'No file read, edit, or search activity recorded in this session.',
    timelineFilesSummary: '<b>{files}</b> files touched · Read {read} / Edit {write} / Search {search} (+{added}/-{removed} lines)',
    timelineFileRead: 'R {n}',
    timelineFileWrite: 'W {n}',
    timelineFileSearch: 'S {n}',
    timelineLinesUnit: ' lines',
    timelineNoCommands: 'No command executions recorded in this session.',
    timelineCommandsSummary: '<b>{total}</b> commands · Failed {failed} · Slow {slow} · Background {bg} (credentials redacted)',
    timelineCmdFailed: 'Failed',
    timelineCmdSlow: 'Slow',
    timelineCmdBg: 'Background',
    timelineNoFleet: 'No agent fleet attribution data available.',
    timelineFleetSummary: 'Main only <b>{main}</b> · Fleet combined <b>{combined}</b> (Dedup check: {verified})',
    timelineYes: 'Pass',
    timelineNo: 'No',
    timelineMainAgent: 'Main Session ({models})',
    timelineDefaultLabel: 'default',
    timelineSubagent: 'Subagent · {name}',
    timelineUnlinked: '{count} unlinked calls ({tokens}) preserved separately.',
    timelineCollabTitle: 'Main / Subagent Collaboration Timeline',
    timelineNodesCount: '{count} events',
    timelineTasksTitle: 'Tasks & Dispatch Records',
    timelineTasksMeta: '{count} items · Dependency DAG: unavailable from host',
    timelineNoTasks: 'No explicit task or dispatch calls recorded.',
    timelineMetaCwd: 'Workspace: {cwd} | ',
    timelineMetaSession: 'Session ID: {id}',
    timelineMetaSource: ' | Source: {source}',
    btnClose: 'Close',
    unknownError: 'Unknown error'
  }),
  'zh-CN': Object.freeze({
    pageTitle: 'Antigravity CLI 看板',
    brandTitle: 'Antigravity CLI 看板',
    languageLabel: '界面语言',
    refresh: '刷新',
    theme: '切换主题',
    syncLive: '实时同步 · {time}',
    syncLiveInit: '实时同步中 (2s)',
    syncReconnecting: '重连中 · 重试',
    syncOffline: '已离线 · 重试',
    syncTooltipLive: '连接正常，上次同步于 {time}，点击立即刷新。',
    syncTooltipError: '同步中断，点击立即重试。',
    retryNow: '立即重试',
    sessionsErrorWithStale: '无法刷新 /api/sessions ({detail})，当前保留 {ago} 的最近同步会话。',
    sessionsErrorInitial: '无法加载 /api/sessions ({detail})，正在自动重试。',
    networkErrorDetail: '网络连接失败',
    httpErrorDetail: 'HTTP {status}',
    kpiRegionLabel: '核心指标概览',
    kpiActiveSessions: '活跃 CLI 会话数',
    kpiTotalSessionsInit: '总会话: --',
    kpiTotalSessions: '总会话: {total} · 已结束: {ended}',
    kpiTotalSessionsZero: '总会话: 0',
    kpiTodayTokens: '今日总 Token',
    kpiMonthTokensInit: '本月: --',
    kpiMonthTokens: '本月: {value}',
    kpiAllTokens: '全量: {value}',
    kpiWrites: '写入: {value}',
    kpiUsageError: '用量数据暂不可用 ({detail})',
    kpiCacheRate: '整体缓存读取占比',
    kpiCacheTokensInit: '缓存读取 Token: --',
    kpiCacheTokens: '缓存读取: {value}',
    kpiSourceBreakdown: '来源分布',
    kpiSharedLedger: '共用同一权威账本',
    sectionConcurrentTitle: '并发 CLI 会话实时看板',
    sectionConcurrentSub: '按会话 ID 独立区分，相同工作目录并发互不干扰',
    searchPlaceholder: '搜索工作区、会话 ID 或模型…',
    searchAriaLabel: '搜索工作区、会话 ID 或模型',
    filterStatusAriaLabel: '按状态筛选会话',
    statusAll: '全部状态',
    statusActive: '仅看运行中',
    statusIdle: '仅看空闲',
    statusStale: '已结束/历史',
    sortAriaLabel: '会话排序方式',
    sortRecent: '排序: 最近活跃',
    sortContextDesc: '排序: 上下文占用降序',
    sortTokensDesc: '排序: 累计 Token 降序',
    scanningEmpty: '正在扫描本机 CLI 会话状态...',
    noSessionsEmpty: '当前未发现活跃或历史 CLI 会话，请在终端运行 <code>agy</code> 后自动显示。',
    noFilteredSessionsEmpty: '当前筛选条件下无匹配会话，请尝试清空关键词或放宽状态筛选。',
    sessionsCountZero: '0 / 0 会话',
    sessionsCount: '显示 {shown} / {total} 会话',
    filteredTotal: '筛选合计:',
    avgCacheHit: '平均缓存命中:',
    standaloneSession: '独立会话',
    unknownValue: '未知',
    unknownModel: '未识别模型',
    noUsageYet: '暂无用量',
    subagentTag: '(子代理)',
    staleSyncBadge: '缓存数据',
    pillActive: '运行中',
    pillIdle: '空闲',
    pillStarted: '刚启动',
    pillEnded: '已结束',
    limitSourcePref: '偏好',
    limitSourceSettings: '设置',
    contextUsedLabel: '当前会话上下文已用',
    usedLabel: '已用:',
    limitLabel: '上限:',
    remainingLabel: '剩余:',
    totalTokensMetric: '累计处理 Token',
    cacheRatioMetric: '缓存读取占比',
    turnsStepsMetric: '轮次与步数',
    turnsStepsValue: '{turns} 轮 {steps} 步',
    speedMetric: '流式速度',
    lastActivePrefix: '最后活跃:',
    btnTimeline: '时间线与历史',
    btnCopyShareTitle: '复制本会话精确链接',
    btnContextBudget: '上下文配置',
    timeJustNow: '刚刚',
    timeSecAgo: '{n} 秒前',
    timeMinAgo: '{n} 分钟前',
    timeHrAgo: '{n} 小时前',
    cliReportedUsage: 'CLI 报告总量: <b>{total}</b> · 缓存读取: <b>{cache}</b>',
    targetLocating: '正在按精确 ID 定位会话: <code>{id}</code>...',
    targetCancel: '取消定位',
    targetNotFoundTitle: '未找到目标会话详情',
    targetReqId: '请求 ID:',
    targetSourceLabel: '来源:',
    targetDismiss: '关闭提示',
    targetNotFoundFallback: '本地尚无该会话的 transcript 或账本记录。',
    targetNotFoundHint: '已保留完整 CLI 会话列表供手动查看，未替您自动选择其他会话。',
    targetSourceDesktop: '桌面会话',
    targetSourceCli: 'CLI 会话',
    targetCurrentSession: '当前定位会话',
    targetOpenTimeline: '查看时间线与 5 维洞察',
    targetCopyLink: '复制定位链接',
    targetRefresh: '刷新定位',
    targetClose: '关闭定位',
    targetContextTitle: '当前定位会话上下文 ({source})',
    targetTotalPrefix: '累计:',
    targetCacheHitPrefix: '缓存命中:',
    targetSpeedPrefix: '速度:',
    modalContextTitle: '配置模型上下文上限',
    modalContextTitleFor: '配置 {model} 上下文上限',
    modalModeLabel: '调整模式',
    modalModeFixed: '固定上限 (Fixed Token Budget)',
    modalModeDefault: '官方原版默认 (Default 128K)',
    modalLimitLabel: '上下文上限 Tokens',
    modalPresetCustom: '自定义数值...',
    modalLimitPlaceholder: '输入整数 Token 数',
    modalContextHint: '保存后立即写入共享磁盘配置，CLI 进程在下一次启动或新开会话后读取新上限。',
    modalBtnClear: '恢复默认',
    modalBtnClearing: '恢复中...',
    modalBtnCancel: '取消',
    modalBtnSave: '立即保存',
    modalBtnSaving: '保存中...',
    modalErrNoModel: '无法识别目标模型标识',
    modalErrInvalidLimit: '请输入有效的正整数 Token 上限',
    modalErrSaveFailed: '保存失败: {detail}',
    modalErrClearFailed: '清除失败: {detail}',
    toastSaved: '上下文上限已保存 ({limit})。{timing}',
    toastSavedDefault: '上下文偏好已保存至磁盘。{timing}',
    toastTimingFallback: '重启 CLI 或新开会话后生效。',
    toastCleared: '已恢复模型默认上下文上限。',
    toastLinkCopied: '已复制会话定位链接。',
    toastLinkCopyFailed: '复制会话定位链接失败，请手动复制。',
    toastDismissLabel: '关闭通知',
    timelineTitle: '请求时间线与历史',
    timelineTitleFor: '会话时间线与历史 · {id}',
    timelineTabsAriaLabel: '时间线视图切换',
    timelineTabTurns: '轮次与 Δ',
    timelineTabTiming: '阶段耗时',
    timelineTabFiles: '文件活动',
    timelineTabCommands: '命令执行',
    timelineTabFleet: 'Agent 家族',
    timelineLoading: '正在读取请求历史...',
    timelineLoadFailed: '读取时间线失败: {detail}',
    timelineNoCalls: '当前会话暂无已记录的模型调用历史。',
    timelineRequestDetails: '请求明细',
    timelineContextEvolution: '上下文演化: 首帧 <b>{initial}</b> → 最新 <b>{latest}</b> {delta}',
    timelineModelSummary: '按实际执行模型汇总',
    timelineModelSummaryWithCache: '按实际执行模型汇总（含缓存读取）',
    timelineCallsCount: '{count} 次调用',
    timelineConsistent: '守恒✓',
    timelineTotalShort: '总',
    timelineDurationShort: '耗时',
    timelineTurnHeader: '第 {turn} 轮 · {preview}',
    timelineMaxJump: '最大跃升',
    timelineNoTiming: '当前会话暂无可用的阶段耗时指标。',
    timelineActiveWall: '活跃阶段总耗时: {sec}s',
    timelineTimingCalls: '调用 {calls} 次 · 工具 {tools} 次',
    timelineTtft: '首字等待 (TTFT, {count} 次)',
    timelineStreaming: '模型流式输出 ({count} 次)',
    timelineToolExec: '工具执行开销',
    timelineToolEstimated: ' (步间估算)',
    timelineNoFiles: '当前会话暂无可识别的文件读写或搜索记录。',
    timelineFilesSummary: '共涉及 <b>{files}</b> 个文件 · 读 {read} / 改 {write} / 搜 {search} (+{added}/-{removed} 行)',
    timelineFileRead: '读 {n}',
    timelineFileWrite: '改 {n}',
    timelineFileSearch: '搜 {n}',
    timelineLinesUnit: '行',
    timelineNoCommands: '当前会话暂无命令执行记录。',
    timelineCommandsSummary: '共执行 <b>{total}</b> 条命令 · 失败 {failed} · 慢命令 {slow} · 后台 {bg} (已自动脱敏凭据)',
    timelineCmdFailed: '失败',
    timelineCmdSlow: '慢命令',
    timelineCmdBg: '后台',
    timelineNoFleet: '暂无 Agent 家族归属统计。',
    timelineFleetSummary: '主会话独占 <b>{main}</b> · 家族总计 <b>{combined}</b> (去重守恒: {verified})',
    timelineYes: '通过',
    timelineNo: '否',
    timelineMainAgent: '主会话自身 ({models})',
    timelineDefaultLabel: '默认',
    timelineSubagent: '子代理 · {name}',
    timelineUnlinked: '存在 {count} 次父级不明调用 ({tokens})，未盲目合并。',
    timelineCollabTitle: '主子协作时间线',
    timelineNodesCount: '{count} 条节点',
    timelineTasksTitle: '任务与调度记录',
    timelineTasksMeta: '{count} 条 · 任务依赖 DAG: 宿主暂未提供',
    timelineNoTasks: '暂无显式任务或调度调用。',
    timelineMetaCwd: '工作目录: {cwd} | ',
    timelineMetaSession: '会话 ID: {id}',
    timelineMetaSource: ' | 来源: {source}',
    btnClose: '关闭',
    unknownError: '未知错误'
  }),
  'zh-TW': Object.freeze({
    pageTitle: 'Antigravity CLI 儀表板',
    brandTitle: 'Antigravity CLI 儀表板',
    languageLabel: '介面語言',
    refresh: '重新整理',
    theme: '切換主題',
    syncLive: '即時同步 · {time}',
    syncLiveInit: '即時同步中 (2s)',
    syncReconnecting: '重新連線中 · 重試',
    syncOffline: '已離線 · 重試',
    syncTooltipLive: '連線正常，上次同步於 {time}，點擊立即重新整理。',
    syncTooltipError: '同步中斷，點擊立即重試。',
    retryNow: '立即重試',
    sessionsErrorWithStale: '無法重新整理 /api/sessions ({detail})，目前保留 {ago} 的最近同步工作階段。',
    sessionsErrorInitial: '無法載入 /api/sessions ({detail})，正在自動重試。',
    networkErrorDetail: '網路連線失敗',
    httpErrorDetail: 'HTTP {status}',
    kpiRegionLabel: '核心指標總覽',
    kpiActiveSessions: '活躍 CLI 工作階段',
    kpiTotalSessionsInit: '總工作階段: --',
    kpiTotalSessions: '總工作階段: {total} · 已結束: {ended}',
    kpiTotalSessionsZero: '總工作階段: 0',
    kpiTodayTokens: '今日總 Token',
    kpiMonthTokensInit: '本月: --',
    kpiMonthTokens: '本月: {value}',
    kpiAllTokens: '全量: {value}',
    kpiWrites: '寫入: {value}',
    kpiUsageError: '用量資料暫不可用 ({detail})',
    kpiCacheRate: '快取讀取佔比',
    kpiCacheTokensInit: '快取讀取: --',
    kpiCacheTokens: '快取讀取: {value}',
    kpiSourceBreakdown: '來源分佈',
    kpiSharedLedger: '共用本機帳本',
    sectionConcurrentTitle: '並行 CLI 工作階段',
    sectionConcurrentSub: '依工作階段 ID 隔離，相同工作目錄互不干擾',
    searchPlaceholder: '搜尋工作區、工作階段 ID 或模型…',
    searchAriaLabel: '搜尋工作區、工作階段 ID 或模型',
    filterStatusAriaLabel: '依狀態篩選工作階段',
    statusAll: '全部狀態',
    statusActive: '執行中',
    statusIdle: '閒置',
    statusStale: '已結束/歷史',
    sortAriaLabel: '排序方式',
    sortRecent: '排序: 最近活躍',
    sortContextDesc: '排序: 上下文使用量',
    sortTokensDesc: '排序: 累計 Token',
    scanningEmpty: '正在掃描本機 CLI 工作階段...',
    noSessionsEmpty: '目前未發現活躍或歷史 CLI 工作階段，請在終端機執行 <code>agy</code> 後自動顯示。',
    noFilteredSessionsEmpty: '目前篩選條件下無符合的工作階段。',
    sessionsCountZero: '0 / 0 工作階段',
    sessionsCount: '顯示 {shown} / {total} 工作階段',
    filteredTotal: '篩選合計:',
    avgCacheHit: '平均快取命中:',
    standaloneSession: '獨立工作階段',
    unknownValue: '未知',
    unknownModel: '未知模型',
    noUsageYet: '尚無用量',
    subagentTag: '(子代理)',
    staleSyncBadge: '快取資料',
    pillActive: '執行中',
    pillIdle: '閒置',
    pillStarted: '剛啟動',
    pillEnded: '已結束',
    limitSourcePref: '偏好',
    limitSourceSettings: '設定',
    contextUsedLabel: '上下文已用',
    usedLabel: '已用:',
    limitLabel: '上限:',
    remainingLabel: '剩餘:',
    totalTokensMetric: '累計 Token',
    cacheRatioMetric: '快取讀取佔比',
    turnsStepsMetric: '輪次與步數',
    turnsStepsValue: '{turns} 輪 {steps} 步',
    speedMetric: '串流速度',
    lastActivePrefix: '最後活躍:',
    btnTimeline: '時間線與歷史',
    btnCopyShareTitle: '複製此工作階段連結',
    btnContextBudget: '上下文設定',
    timeJustNow: '剛剛',
    timeSecAgo: '{n} 秒前',
    timeMinAgo: '{n} 分鐘前',
    timeHrAgo: '{n} 小時前',
    modalContextTitle: '設定模型上下文上限',
    modalContextTitleFor: '設定 {model} 上下文上限',
    modalModeLabel: '調整模式',
    modalModeFixed: '固定上限 (Fixed Token Budget)',
    modalModeDefault: '官方預設 (Default 128K)',
    modalLimitLabel: '上下文上限 Tokens',
    modalPresetCustom: '自訂數值...',
    modalLimitPlaceholder: '輸入整數 Token 數',
    modalContextHint: '儲存後立即寫入共享設定，下次啟動 CLI 或新開工作階段時生效。',
    modalBtnClear: '恢復預設',
    modalBtnClearing: '恢復中...',
    modalBtnCancel: '取消',
    modalBtnSave: '立即儲存',
    modalBtnSaving: '儲存中...',
    modalErrNoModel: '無法識別目標模型',
    modalErrInvalidLimit: '請輸入有效的正整數 Token 上限',
    modalErrSaveFailed: '儲存失敗: {detail}',
    modalErrClearFailed: '清除失敗: {detail}',
    toastSaved: '已儲存上下文上限 ({limit})。{timing}',
    toastSavedDefault: '已儲存上下文偏好。{timing}',
    toastTimingFallback: '將於下次 CLI 工作階段生效。',
    toastCleared: '已恢復模型預設上下文上限。',
    toastLinkCopied: '已複製工作階段連結。',
    toastLinkCopyFailed: '複製工作階段連結失敗，請手動複製。',
    toastDismissLabel: '關閉通知',
    timelineTitle: '請求時間線與歷史',
    timelineTitleFor: '工作階段時間線 · {id}',
    timelineTabsAriaLabel: '時間線分頁',
    timelineTabTurns: '輪次與 Δ',
    timelineTabTiming: '階段耗時',
    timelineTabFiles: '檔案活動',
    timelineTabCommands: '指令執行',
    timelineTabFleet: 'Agent 家族',
    timelineLoading: '正在載入請求歷史...',
    timelineLoadFailed: '載入時間線失敗: {detail}',
    timelineNoCalls: '目前工作階段尚無模型呼叫紀錄。',
    btnClose: '關閉',
    unknownError: '未知錯誤'
  })
});

const CLI_SYNC_MESSAGES = Object.freeze({
  'ja': {
    languageLabel: '言語', theme: 'テーマ', btnClose: '閉じる', refresh: '更新', retryNow: '再試行',
    syncLive: '接続中 · {time}', syncLiveInit: '接続中 (2s)', syncOffline: 'オフライン · 再試行',
    syncReconnecting: '再接続中 · 再試行', syncTooltipLive: '最終同期 · {time} · 更新', syncTooltipError: 'オフライン · 再試行',
    sessionsErrorWithStale: '/api/sessions ({detail}) · 最終同期 · {ago}', sessionsErrorInitial: '/api/sessions ({detail}) · 再接続中',
    staleSyncBadge: 'キャッシュ', kpiUsageError: '使用量を取得できません ({detail})'
  },
  'ko': {
    languageLabel: '언어', theme: '테마', btnClose: '닫기', refresh: '새로 고침', retryNow: '재시도',
    syncLive: '연결됨 · {time}', syncLiveInit: '연결됨 (2s)', syncOffline: '오프라인 · 재시도',
    syncReconnecting: '다시 연결 중 · 재시도', syncTooltipLive: '마지막 동기화 · {time} · 새로 고침', syncTooltipError: '오프라인 · 재시도',
    sessionsErrorWithStale: '/api/sessions ({detail}) · 마지막 동기화 · {ago}', sessionsErrorInitial: '/api/sessions ({detail}) · 다시 연결 중',
    staleSyncBadge: '캐시됨', kpiUsageError: '사용량을 불러올 수 없습니다 ({detail})'
  },
  'es': {
    languageLabel: 'Idioma', theme: 'Tema', btnClose: 'Cerrar', refresh: 'Actualizar', retryNow: 'Reintentar',
    syncLive: 'En línea · {time}', syncLiveInit: 'En línea (2s)', syncOffline: 'Sin conexión · Reintentar',
    syncReconnecting: 'Reconectando · Reintentar', syncTooltipLive: 'Última sincronización · {time} · Actualizar', syncTooltipError: 'Sin conexión · Reintentar',
    sessionsErrorWithStale: '/api/sessions ({detail}) · Última sincronización · {ago}', sessionsErrorInitial: '/api/sessions ({detail}) · Reconectando',
    staleSyncBadge: 'En caché', kpiUsageError: 'Uso no disponible ({detail})'
  },
  'fr': {
    languageLabel: 'Langue', theme: 'Thème', btnClose: 'Fermer', refresh: 'Actualiser', retryNow: 'Réessayer',
    syncLive: 'En ligne · {time}', syncLiveInit: 'En ligne (2s)', syncOffline: 'Hors ligne · Réessayer',
    syncReconnecting: 'Reconnexion · Réessayer', syncTooltipLive: 'Dernière synchronisation · {time} · Actualiser', syncTooltipError: 'Hors ligne · Réessayer',
    sessionsErrorWithStale: '/api/sessions ({detail}) · Dernière synchronisation · {ago}', sessionsErrorInitial: '/api/sessions ({detail}) · Reconnexion',
    staleSyncBadge: 'En cache', kpiUsageError: 'Données d’utilisation indisponibles ({detail})'
  },
  'de': {
    languageLabel: 'Sprache', theme: 'Design', btnClose: 'Schließen', refresh: 'Aktualisieren', retryNow: 'Erneut versuchen',
    syncLive: 'Online · {time}', syncLiveInit: 'Online (2s)', syncOffline: 'Offline · Erneut versuchen',
    syncReconnecting: 'Verbindungsaufbau · Erneut versuchen', syncTooltipLive: 'Zuletzt synchronisiert · {time} · Aktualisieren', syncTooltipError: 'Offline · Erneut versuchen',
    sessionsErrorWithStale: '/api/sessions ({detail}) · Zuletzt synchronisiert · {ago}', sessionsErrorInitial: '/api/sessions ({detail}) · Verbindungsaufbau',
    staleSyncBadge: 'Gespeichert', kpiUsageError: 'Verbrauchsdaten nicht verfügbar ({detail})'
  },
  'pt-BR': {
    languageLabel: 'Idioma', theme: 'Tema', btnClose: 'Fechar', refresh: 'Atualizar', retryNow: 'Tentar novamente',
    syncLive: 'Online · {time}', syncLiveInit: 'Online (2s)', syncOffline: 'Offline · Tentar novamente',
    syncReconnecting: 'Reconectando · Tentar novamente', syncTooltipLive: 'Última sincronização · {time} · Atualizar', syncTooltipError: 'Offline · Tentar novamente',
    sessionsErrorWithStale: '/api/sessions ({detail}) · Última sincronização · {ago}', sessionsErrorInitial: '/api/sessions ({detail}) · Reconectando',
    staleSyncBadge: 'Em cache', kpiUsageError: 'Dados de uso indisponíveis ({detail})'
  },
  'it': {
    languageLabel: 'Lingua', theme: 'Tema', btnClose: 'Chiudi', refresh: 'Aggiorna', retryNow: 'Riprova',
    syncLive: 'Online · {time}', syncLiveInit: 'Online (2s)', syncOffline: 'Offline · Riprova',
    syncReconnecting: 'Riconnessione · Riprova', syncTooltipLive: 'Ultima sincronizzazione · {time} · Aggiorna', syncTooltipError: 'Offline · Riprova',
    sessionsErrorWithStale: '/api/sessions ({detail}) · Ultima sincronizzazione · {ago}', sessionsErrorInitial: '/api/sessions ({detail}) · Riconnessione',
    staleSyncBadge: 'In cache', kpiUsageError: 'Dati di utilizzo non disponibili ({detail})'
  },
  'ru': {
    languageLabel: 'Язык', theme: 'Тема', btnClose: 'Закрыть', refresh: 'Обновить', retryNow: 'Повторить',
    syncLive: 'В сети · {time}', syncLiveInit: 'В сети (2s)', syncOffline: 'Нет сети · Повторить',
    syncReconnecting: 'Переподключение · Повторить', syncTooltipLive: 'Синхронизация · {time} · Обновить', syncTooltipError: 'Нет сети · Повторить',
    sessionsErrorWithStale: '/api/sessions ({detail}) · Синхронизация · {ago}', sessionsErrorInitial: '/api/sessions ({detail}) · Переподключение',
    staleSyncBadge: 'Из кеша', kpiUsageError: 'Данные об использовании недоступны ({detail})'
  },
  'uk': {
    languageLabel: 'Мова', theme: 'Тема', btnClose: 'Закрити', refresh: 'Оновити', retryNow: 'Повторити',
    syncLive: 'У мережі · {time}', syncLiveInit: 'У мережі (2s)', syncOffline: 'Поза мережею · Повторити',
    syncReconnecting: 'Повторне з’єднання · Повторити', syncTooltipLive: 'Остання синхронізація · {time} · Оновити', syncTooltipError: 'Поза мережею · Повторити',
    sessionsErrorWithStale: '/api/sessions ({detail}) · Остання синхронізація · {ago}', sessionsErrorInitial: '/api/sessions ({detail}) · Повторне з’єднання',
    staleSyncBadge: 'З кешу', kpiUsageError: 'Дані про використання недоступні ({detail})'
  },
  'ar': {
    languageLabel: 'اللغة', theme: 'السمة', btnClose: 'إغلاق', refresh: 'تحديث', retryNow: 'إعادة المحاولة',
    syncLive: 'متصل · {time}', syncLiveInit: 'متصل (2s)', syncOffline: 'غير متصل · إعادة المحاولة',
    syncReconnecting: 'جارٍ إعادة الاتصال · إعادة المحاولة', syncTooltipLive: 'آخر مزامنة · {time} · تحديث', syncTooltipError: 'غير متصل · إعادة المحاولة',
    sessionsErrorWithStale: '/api/sessions ({detail}) · آخر مزامنة · {ago}', sessionsErrorInitial: '/api/sessions ({detail}) · جارٍ إعادة الاتصال',
    staleSyncBadge: 'مخزّن مؤقتًا', kpiUsageError: 'بيانات الاستخدام غير متاحة ({detail})'
  },
  'hi': {
    languageLabel: 'भाषा', theme: 'थीम', btnClose: 'बंद करें', refresh: 'रीफ़्रेश करें', retryNow: 'फिर कोशिश करें',
    syncLive: 'ऑनलाइन · {time}', syncLiveInit: 'ऑनलाइन (2s)', syncOffline: 'ऑफ़लाइन · फिर कोशिश करें',
    syncReconnecting: 'फिर से कनेक्ट हो रहा है · फिर कोशिश करें', syncTooltipLive: 'पिछला सिंक · {time} · रीफ़्रेश करें', syncTooltipError: 'ऑफ़लाइन · फिर कोशिश करें',
    sessionsErrorWithStale: '/api/sessions ({detail}) · पिछला सिंक · {ago}', sessionsErrorInitial: '/api/sessions ({detail}) · फिर से कनेक्ट हो रहा है',
    staleSyncBadge: 'कैश में', kpiUsageError: 'उपयोग का डेटा उपलब्ध नहीं है ({detail})'
  },
  'id': {
    languageLabel: 'Bahasa', theme: 'Tema', btnClose: 'Tutup', refresh: 'Muat ulang', retryNow: 'Coba lagi',
    syncLive: 'Terhubung · {time}', syncLiveInit: 'Terhubung (2s)', syncOffline: 'Luring · Coba lagi',
    syncReconnecting: 'Menghubungkan ulang · Coba lagi', syncTooltipLive: 'Sinkronisasi terakhir · {time} · Muat ulang', syncTooltipError: 'Luring · Coba lagi',
    sessionsErrorWithStale: '/api/sessions ({detail}) · Sinkronisasi terakhir · {ago}', sessionsErrorInitial: '/api/sessions ({detail}) · Menghubungkan ulang',
    staleSyncBadge: 'Tersimpan', kpiUsageError: 'Data penggunaan tidak tersedia ({detail})'
  },
  'vi': {
    languageLabel: 'Ngôn ngữ', theme: 'Giao diện', btnClose: 'Đóng', refresh: 'Làm mới', retryNow: 'Thử lại',
    syncLive: 'Trực tuyến · {time}', syncLiveInit: 'Trực tuyến (2s)', syncOffline: 'Ngoại tuyến · Thử lại',
    syncReconnecting: 'Đang kết nối lại · Thử lại', syncTooltipLive: 'Đồng bộ lần cuối · {time} · Làm mới', syncTooltipError: 'Ngoại tuyến · Thử lại',
    sessionsErrorWithStale: '/api/sessions ({detail}) · Đồng bộ lần cuối · {ago}', sessionsErrorInitial: '/api/sessions ({detail}) · Đang kết nối lại',
    staleSyncBadge: 'Bản lưu', kpiUsageError: 'Không có dữ liệu sử dụng ({detail})'
  },
  'th': {
    languageLabel: 'ภาษา', theme: 'ธีม', btnClose: 'ปิด', refresh: 'รีเฟรช', retryNow: 'ลองอีกครั้ง',
    syncLive: 'ออนไลน์ · {time}', syncLiveInit: 'ออนไลน์ (2s)', syncOffline: 'ออฟไลน์ · ลองอีกครั้ง',
    syncReconnecting: 'กำลังเชื่อมต่อใหม่ · ลองอีกครั้ง', syncTooltipLive: 'ซิงค์ล่าสุด · {time} · รีเฟรช', syncTooltipError: 'ออฟไลน์ · ลองอีกครั้ง',
    sessionsErrorWithStale: '/api/sessions ({detail}) · ซิงค์ล่าสุด · {ago}', sessionsErrorInitial: '/api/sessions ({detail}) · กำลังเชื่อมต่อใหม่',
    staleSyncBadge: 'จากแคช', kpiUsageError: 'ไม่มีข้อมูลการใช้งาน ({detail})'
  },
  'tr': {
    languageLabel: 'Dil', theme: 'Tema', btnClose: 'Kapat', refresh: 'Yenile', retryNow: 'Tekrar dene',
    syncLive: 'Çevrimiçi · {time}', syncLiveInit: 'Çevrimiçi (2s)', syncOffline: 'Çevrimdışı · Tekrar dene',
    syncReconnecting: 'Yeniden bağlanılıyor · Tekrar dene', syncTooltipLive: 'Son eşitleme · {time} · Yenile', syncTooltipError: 'Çevrimdışı · Tekrar dene',
    sessionsErrorWithStale: '/api/sessions ({detail}) · Son eşitleme · {ago}', sessionsErrorInitial: '/api/sessions ({detail}) · Yeniden bağlanılıyor',
    staleSyncBadge: 'Önbellekte', kpiUsageError: 'Kullanım verileri alınamadı ({detail})'
  },
  'nl': {
    languageLabel: 'Taal', theme: 'Thema', btnClose: 'Sluiten', refresh: 'Vernieuwen', retryNow: 'Opnieuw proberen',
    syncLive: 'Online · {time}', syncLiveInit: 'Online (2s)', syncOffline: 'Offline · Opnieuw proberen',
    syncReconnecting: 'Opnieuw verbinden · Opnieuw proberen', syncTooltipLive: 'Laatst gesynchroniseerd · {time} · Vernieuwen', syncTooltipError: 'Offline · Opnieuw proberen',
    sessionsErrorWithStale: '/api/sessions ({detail}) · Laatst gesynchroniseerd · {ago}', sessionsErrorInitial: '/api/sessions ({detail}) · Opnieuw verbinden',
    staleSyncBadge: 'In cache', kpiUsageError: 'Gebruiksgegevens niet beschikbaar ({detail})'
  },
  'pl': {
    languageLabel: 'Język', theme: 'Motyw', btnClose: 'Zamknij', refresh: 'Odśwież', retryNow: 'Ponów próbę',
    syncLive: 'Online · {time}', syncLiveInit: 'Online (2s)', syncOffline: 'Offline · Ponów próbę',
    syncReconnecting: 'Ponowne łączenie · Ponów próbę', syncTooltipLive: 'Ostatnia synchronizacja · {time} · Odśwież', syncTooltipError: 'Offline · Ponów próbę',
    sessionsErrorWithStale: '/api/sessions ({detail}) · Ostatnia synchronizacja · {ago}', sessionsErrorInitial: '/api/sessions ({detail}) · Ponowne łączenie',
    staleSyncBadge: 'Z pamięci podręcznej', kpiUsageError: 'Brak danych o użyciu ({detail})'
  },
  'nb-NO': {
    languageLabel: 'Språk', theme: 'Tema', btnClose: 'Lukk', refresh: 'Oppdater', retryNow: 'Prøv igjen',
    syncLive: 'Tilkoblet · {time}', syncLiveInit: 'Tilkoblet (2s)', syncOffline: 'Frakoblet · Prøv igjen',
    syncReconnecting: 'Kobler til på nytt · Prøv igjen', syncTooltipLive: 'Sist synkronisert · {time} · Oppdater', syncTooltipError: 'Frakoblet · Prøv igjen',
    sessionsErrorWithStale: '/api/sessions ({detail}) · Sist synkronisert · {ago}', sessionsErrorInitial: '/api/sessions ({detail}) · Kobler til på nytt',
    staleSyncBadge: 'Bufret', kpiUsageError: 'Bruksdata er ikke tilgjengelige ({detail})'
  },
  'es-419': {
    languageLabel: 'Idioma', theme: 'Tema', btnClose: 'Cerrar', refresh: 'Actualizar', retryNow: 'Reintentar',
    syncLive: 'En vivo · {time}', syncLiveInit: 'En vivo (2s)', syncOffline: 'Sin conexión · Reintentar',
    syncReconnecting: 'Reconectando · Reintentar', syncTooltipLive: 'Última sincronización · {time} · Actualizar', syncTooltipError: 'Sin conexión · Reintentar',
    sessionsErrorWithStale: '/api/sessions ({detail}) · Última sincronización · {ago}', sessionsErrorInitial: '/api/sessions ({detail}) · Reconectando',
    staleSyncBadge: 'En caché', kpiUsageError: 'Datos de uso no disponibles ({detail})'
  },
  'bn': {
    languageLabel: 'ভাষা', theme: 'থিম', btnClose: 'বন্ধ করুন', refresh: 'রিফ্রেশ', retryNow: 'পুনরায় চেষ্টা করুন',
    syncLive: 'সংযুক্ত · {time}', syncLiveInit: 'সংযুক্ত (2s)', syncOffline: 'অফলাইন · পুনরায় চেষ্টা করুন',
    syncReconnecting: 'পুনরায় সংযোগ হচ্ছে · পুনরায় চেষ্টা করুন', syncTooltipLive: 'সর্বশেষ সিঙ্ক · {time} · রিফ্রেশ', syncTooltipError: 'অফলাইন · পুনরায় চেষ্টা করুন',
    sessionsErrorWithStale: '/api/sessions ({detail}) · সর্বশেষ সিঙ্ক · {ago}', sessionsErrorInitial: '/api/sessions ({detail}) · পুনরায় সংযোগ হচ্ছে',
    staleSyncBadge: 'ক্যাশেড', kpiUsageError: 'ব্যবহারের তথ্য উপলব্ধ নয় ({detail})'
  },
  'cs': {
    languageLabel: 'Jazyk', theme: 'Motiv', btnClose: 'Zavřít', refresh: 'Obnovit', retryNow: 'Zkusit znovu',
    syncLive: 'Připojeno · {time}', syncLiveInit: 'Připojeno (2s)', syncOffline: 'Offline · Zkusit znovu',
    syncReconnecting: 'Opětovné připojování · Zkusit znovu', syncTooltipLive: 'Naposledy synchronizováno · {time} · Obnovit', syncTooltipError: 'Offline · Zkusit znovu',
    sessionsErrorWithStale: '/api/sessions ({detail}) · Naposledy synchronizováno · {ago}', sessionsErrorInitial: '/api/sessions ({detail}) · Opětovné připojování',
    staleSyncBadge: 'V mezipaměti', kpiUsageError: 'Údaje o využití nejsou dostupné ({detail})'
  },
  'fi': {
    languageLabel: 'Kieli', theme: 'Teema', btnClose: 'Sulje', refresh: 'Päivitä', retryNow: 'Yritä uudelleen',
    syncLive: 'Yhdistetty · {time}', syncLiveInit: 'Yhdistetty (2s)', syncOffline: 'Offline · Yritä uudelleen',
    syncReconnecting: 'Yhdistetään uudelleen · Yritä uudelleen', syncTooltipLive: 'Viimeksi synkronoitu · {time} · Päivitä', syncTooltipError: 'Offline · Yritä uudelleen',
    sessionsErrorWithStale: '/api/sessions ({detail}) · Viimeksi synkronoitu · {ago}', sessionsErrorInitial: '/api/sessions ({detail}) · Yhdistetään uudelleen',
    staleSyncBadge: 'Välimuistissa', kpiUsageError: 'Käyttötiedot eivät ole saatavilla ({detail})'
  },
  'fil': {
    languageLabel: 'Wika', theme: 'Tema', btnClose: 'Isara', refresh: 'I-refresh', retryNow: 'Subukan muli',
    syncLive: 'Konektado · {time}', syncLiveInit: 'Konektado (2s)', syncOffline: 'Offline · Subukan muli',
    syncReconnecting: 'Muling kumokonekta · Subukan muli', syncTooltipLive: 'Huling na-sync · {time} · I-refresh', syncTooltipError: 'Offline · Subukan muli',
    sessionsErrorWithStale: '/api/sessions ({detail}) · Huling na-sync · {ago}', sessionsErrorInitial: '/api/sessions ({detail}) · Muling kumokonekta',
    staleSyncBadge: 'Naka-cache', kpiUsageError: 'Hindi available ang data ng paggamit ({detail})'
  },
  'kk': {
    languageLabel: 'Тіл', theme: 'Тақырып', btnClose: 'Жабу', refresh: 'Жаңарту', retryNow: 'Қайталау',
    syncLive: 'Қосулы · {time}', syncLiveInit: 'Қосулы (2s)', syncOffline: 'Офлайн · Қайталау',
    syncReconnecting: 'Қайта қосылуда · Қайталау', syncTooltipLive: 'Соңғы синхрондау · {time} · Жаңарту', syncTooltipError: 'Офлайн · Қайталау',
    sessionsErrorWithStale: '/api/sessions ({detail}) · Соңғы синхрондау · {ago}', sessionsErrorInitial: '/api/sessions ({detail}) · Қайта қосылуда',
    staleSyncBadge: 'Кэштелген', kpiUsageError: 'Пайдалану деректері қолжетімсіз ({detail})'
  },
  'ms': {
    languageLabel: 'Bahasa', theme: 'Tema', btnClose: 'Tutup', refresh: 'Segar semula', retryNow: 'Cuba semula',
    syncLive: 'Bersambung · {time}', syncLiveInit: 'Bersambung (2s)', syncOffline: 'Luar talian · Cuba semula',
    syncReconnecting: 'Menyambung semula · Cuba semula', syncTooltipLive: 'Terakhir disegerakkan · {time} · Segar semula', syncTooltipError: 'Luar talian · Cuba semula',
    sessionsErrorWithStale: '/api/sessions ({detail}) · Terakhir disegerakkan · {ago}', sessionsErrorInitial: '/api/sessions ({detail}) · Menyambung semula',
    staleSyncBadge: 'Dicache', kpiUsageError: 'Data penggunaan tidak tersedia ({detail})'
  },
  'ro': {
    languageLabel: 'Limbă', theme: 'Temă', btnClose: 'Închide', refresh: 'Reîmprospătare', retryNow: 'Reîncearcă',
    syncLive: 'Conectat · {time}', syncLiveInit: 'Conectat (2s)', syncOffline: 'Deconectat · Reîncearcă',
    syncReconnecting: 'Se reconectează · Reîncearcă', syncTooltipLive: 'Ultima sincronizare · {time} · Reîmprospătare', syncTooltipError: 'Deconectat · Reîncearcă',
    sessionsErrorWithStale: '/api/sessions ({detail}) · Ultima sincronizare · {ago}', sessionsErrorInitial: '/api/sessions ({detail}) · Se reconectează',
    staleSyncBadge: 'În cache', kpiUsageError: 'Datele de utilizare sunt indisponibile ({detail})'
  },
  'si': {
    languageLabel: 'භාෂාව', theme: 'තේමාව', btnClose: 'වසන්න', refresh: 'යාවත්කාලීන කරන්න', retryNow: 'නැවත උත්සාහ කරන්න',
    syncLive: 'සම්බන්ධයි · {time}', syncLiveInit: 'සම්බන්ධයි (2s)', syncOffline: 'නොබැඳි · නැවත උත්සාහ කරන්න',
    syncReconnecting: 'නැවත සම්බන්ධ වෙමින් · නැවත උත්සාහ කරන්න', syncTooltipLive: 'අවසන් සමමුහුර්තය · {time} · යාවත්කාලීන කරන්න', syncTooltipError: 'නොබැඳි · නැවත උත්සාහ කරන්න',
    sessionsErrorWithStale: '/api/sessions ({detail}) · අවසන් සමමුහුර්තය · {ago}', sessionsErrorInitial: '/api/sessions ({detail}) · නැවත සම්බන්ධ වෙමින්',
    staleSyncBadge: 'හැඹිලිගත', kpiUsageError: 'භාවිත දත්ත ලබාගත නොහැක ({detail})'
  },
  'sv': {
    languageLabel: 'Språk', theme: 'Tema', btnClose: 'Stäng', refresh: 'Uppdatera', retryNow: 'Försök igen',
    syncLive: 'Ansluten · {time}', syncLiveInit: 'Ansluten (2s)', syncOffline: 'Offline · Försök igen',
    syncReconnecting: 'Återansluter · Försök igen', syncTooltipLive: 'Senast synkroniserad · {time} · Uppdatera', syncTooltipError: 'Offline · Försök igen',
    sessionsErrorWithStale: '/api/sessions ({detail}) · Senast synkroniserad · {ago}', sessionsErrorInitial: '/api/sessions ({detail}) · Återansluter',
    staleSyncBadge: 'Cachad', kpiUsageError: 'Användningsdata är inte tillgängliga ({detail})'
  },
  'uz': {
    languageLabel: 'Til', theme: 'Mavzu', btnClose: 'Yopish', refresh: 'Yangilash', retryNow: 'Qayta urinish',
    syncLive: 'Ulangan · {time}', syncLiveInit: 'Ulangan (2s)', syncOffline: 'Oflayn · Qayta urinish',
    syncReconnecting: 'Qayta ulanmoqda · Qayta urinish', syncTooltipLive: 'Oxirgi sinxronlash · {time} · Yangilash', syncTooltipError: 'Oflayn · Qayta urinish',
    sessionsErrorWithStale: '/api/sessions ({detail}) · Oxirgi sinxronlash · {ago}', sessionsErrorInitial: '/api/sessions ({detail}) · Qayta ulanmoqda',
    staleSyncBadge: 'Keshlangan', kpiUsageError: 'Foydalanish ma\u2018lumotlari mavjud emas ({detail})'
  }
});

const externalLocaleOverlayCache = new Map();

function loadExternalLocaleOverlay(lang) {
  if (!lang || lang === 'en' || lang === 'zh-CN' || lang === 'zh-TW') return null;
  if (externalLocaleOverlayCache.has(lang)) return externalLocaleOverlayCache.get(lang);
  const overlay = {};
  try {
    const primaryLocalePath = path.join(__dirname, '..', 'src', 'renderer', 'locales', `${lang}.json`);
    const fallbackLocalePath = lang === 'es-419'
      ? path.join(__dirname, '..', 'src', 'renderer', 'locales', 'es.json')
      : primaryLocalePath;
    const localePath = fs.existsSync(primaryLocalePath) ? primaryLocalePath : fallbackLocalePath;
    if (fs.existsSync(localePath)) {
      const parsed = JSON.parse(fs.readFileSync(localePath, 'utf8'));
      const keys = parsed?.keys && typeof parsed.keys === 'object' ? parsed.keys : (parsed || {});
      const phrases = (parsed && typeof parsed.__phrases__ === 'object' && parsed.__phrases__)
        ? parsed.__phrases__
        : ((parsed && typeof parsed.phrases === 'object' && parsed.phrases) ? parsed.phrases : {});
      const pick = (keyCandidates, phraseCandidates) => {
        for (const k of keyCandidates) {
          if (typeof keys[k] === 'string' && keys[k].trim()) return keys[k].trim();
        }
        for (const p of phraseCandidates) {
          if (typeof phrases[p] === 'string' && phrases[p].trim()) return phrases[p].trim();
        }
        return null;
      };
      const mappings = [
        ['targetRefresh', ['reqLog.refresh', 'refresh'], ['Refresh']],
        ['targetCancel', ['personalInstructions.cancel', 'cancel'], ['Cancel']],
        ['targetClose', ['cmdPalette.close', 'close'], ['Close']],
        ['modalBtnCancel', ['personalInstructions.cancel', 'cancel'], ['Cancel']],
        ['modalBtnSave', ['compactRightPane.ctxLenSave', 'save'], ['Save']],
        ['modalBtnClear', ['models.btn.reset'], ['Reset to Default']],
        ['statusAll', ['reqLog.filterAll', 'allStatuses'], ['All']],
        ['statusActive', ['status.badge.loaded', 'active'], ['Active']],
        ['statusIdle', ['speed.pill.idle', 'idle'], ['Idle']],
        ['unknownValue', ['common.unknown'], ['Unknown']],
        ['unknownError', ['msg.unknownErr'], ['Unknown error']],
        ['networkErrorDetail', ['diag.net.amount'], ['Network error']],
        ['timelineTabFiles', ['ctxInspector.filesCardTitle'], ['File Activity']],
        ['timelineTabCommands', ['ctxInspector.commandsTitle'], ['Commands']],
        ['timelineDurationShort', ['reqLog.col.duration'], ['Duration']],
        ['timelineTotalShort', ['usageBilling.total'], ['Total']],
        ['timelineDefaultLabel', ['cli.defaultCwd'], ['default']]
      ];
      for (const [targetKey, keyList, phraseList] of mappings) {
        const found = pick(keyList, phraseList);
        if (found) overlay[targetKey] = found;
      }
    }
  } catch {}
  externalLocaleOverlayCache.set(lang, overlay);
  return overlay;
}

function getCliUiMessages(lang) {
  const resolved = normalizeCliUiLanguage(lang) || 'en';
  const base = CLI_UI_I18N.en;
  const builtin = CLI_UI_I18N[resolved] || null;
  const external = builtin ? null : loadExternalLocaleOverlay(resolved);
  const merged = Object.assign({}, base, external || {}, CLI_SYNC_MESSAGES[resolved] || {}, builtin || {});
  return {
    lang: resolved,
    dir: RTL_CLI_UI_LANGUAGES.has(resolved) ? 'rtl' : 'ltr',
    messages: merged
  };
}

function formatI18nServer(messages, key, vars) {
  let out = (messages && typeof messages[key] === 'string') ? messages[key] : (CLI_UI_I18N.en[key] || key);
  if (vars && typeof vars === 'object') {
    for (const [k, v] of Object.entries(vars)) {
      out = out.split(`{${k}}`).join(String(v ?? ''));
    }
  }
  return out;
}

function safeJsonForScript(obj) {
  return JSON.stringify(obj)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function renderDashboardHtml(initialData = {}) {
  const v = PROJECT_VERSION || '0.9.0';
  const dv = escapeHtmlServer(DISPLAY_VERSION || '0.9.0');
  const csrfToken = typeof initialData?.csrfToken === 'string' ? initialData.csrfToken : '';
  const resolvedLang = resolveCliUiLanguage({
    lang: initialData?.lang || initialData?.locale,
    stateDir: initialData?.stateDir,
    modulesConfig: initialData?.modulesConfig
  });
  const canUseStaticCache = !csrfToken && !initialData?.stateDir && !initialData?.modulesConfig;
  const htmlCacheKey = `${v}|${dv}|${resolvedLang}`;
  if (canUseStaticCache && cachedDashboardHtmlKey === htmlCacheKey && cachedDashboardHtmlValue) {
    return cachedDashboardHtmlValue;
  }
  const { dir, messages } = getCliUiMessages(resolvedLang);
  const t = (key, vars) => escapeHtmlServer(formatI18nServer(messages, key, vars));
  const langOptionsHtml = CLI_UI_LANGUAGES.map((item) => {
    const selected = item.code === resolvedLang ? ' selected' : '';
    return `<option value="${escapeHtmlServer(item.code)}"${selected}>${escapeHtmlServer(item.label)}</option>`;
  }).join('');

  const html = `<!DOCTYPE html>
<html lang="${escapeHtmlServer(resolvedLang)}" dir="${dir}">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="cli-ui-csrf-token" content="${escapeHtmlServer(csrfToken)}">
  <title>${t('pageTitle')} · ${dv}</title>
  <style>
    :root {
      --bg: #0b0e14;
      --surface: #131823;
      --card-bg: rgba(19, 24, 35, 0.92);
      --card-bg-hover: #19202e;
      --card-border: #1f2738;
      --text: #f1f5f9;
      --text-muted: #94a3b8;
      --primary: #3b82f6;
      --primary-soft: rgba(59, 130, 246, 0.14);
      --primary-glow: rgba(59, 130, 246, 0.25);
      --success: #34d399;
      --success-soft: rgba(52, 211, 153, 0.12);
      --warning: #fbbf24;
      --warning-soft: rgba(245, 158, 11, 0.12);
      --danger: #f87171;
      --danger-soft: rgba(248, 113, 113, 0.14);
      --accent: #818cf8;
      --font: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
    }
    @media (prefers-color-scheme: light) {
      :root[data-theme="auto"] {
        --bg: #f8fafc;
        --surface: #ffffff;
        --card-bg: rgba(255, 255, 255, 0.95);
        --card-bg-hover: #f1f5f9;
        --card-border: rgba(15, 23, 42, 0.1);
        --text: #0f172a;
        --text-muted: #475569;
        --primary: #0284c7;
        --primary-soft: rgba(2, 132, 199, 0.1);
        --primary-glow: rgba(2, 132, 199, 0.2);
        --success: #056044;
        --success-soft: rgba(5, 150, 105, 0.1);
        --warning: #8b3f09;
        --warning-soft: rgba(217, 119, 6, 0.12);
        --danger: #ab1b1b;
        --danger-soft: rgba(220, 38, 38, 0.1);
      }
    }
    :root[data-theme="light"] {
      --bg: #f8fafc;
      --surface: #ffffff;
      --card-bg: rgba(255, 255, 255, 0.95);
      --card-bg-hover: #f1f5f9;
      --card-border: rgba(15, 23, 42, 0.1);
      --text: #0f172a;
      --text-muted: #475569;
      --primary: #0284c7;
      --primary-soft: rgba(2, 132, 199, 0.1);
      --primary-glow: rgba(2, 132, 199, 0.2);
      --success: #056044;
      --success-soft: rgba(5, 150, 105, 0.1);
      --warning: #8b3f09;
      --warning-soft: rgba(217, 119, 6, 0.12);
      --danger: #ab1b1b;
      --danger-soft: rgba(220, 38, 38, 0.1);
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    [hidden] { display: none !important; }
    body {
      background: var(--bg);
      color: var(--text);
      font-family: var(--font);
      min-height: 100vh;
      display: flex;
      flex-direction: column;
      padding: 20px 24px 40px;
      line-height: 1.5;
      max-width: 1320px;
      margin: 0 auto;
    }
    header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 20px;
      padding-bottom: 16px;
      border-bottom: 1px solid var(--card-border);
      flex-wrap: wrap;
      gap: 14px;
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
      background: linear-gradient(135deg, #3b82f6, #2563eb);
      display: flex;
      align-items: center;
      justify-content: center;
      font-weight: 700;
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      color: #fff;
      font-size: 13px;
    }
    .brand-title {
      font-size: 18px;
      font-weight: 600;
      letter-spacing: -0.02em;
      display: inline;
    }
    .brand-badge {
      font-size: 12px;
      padding: 2px 10px;
      border-radius: 999px;
      background: var(--primary-soft);
      color: var(--primary);
      font-weight: 500;
      border: 1px solid rgba(59, 130, 246, 0.3);
      margin-inline-start: 8px;
    }
    .controls {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 10px;
    }
    .sync-badge {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      padding: 5px 12px;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 500;
      cursor: pointer;
      border: 1px solid rgba(52, 211, 153, 0.3);
      background: var(--success-soft);
      color: var(--success);
      transition: background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease;
    }
    .sync-badge:hover {
      filter: brightness(1.1);
    }
    .sync-badge.sync-reconnecting {
      background: var(--warning-soft);
      border-color: rgba(245, 158, 11, 0.35);
      color: var(--warning);
    }
    .sync-badge.sync-offline {
      background: var(--danger-soft);
      border-color: rgba(248, 113, 113, 0.4);
      color: var(--danger);
    }
    .sync-dot {
      display: inline-block;
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: currentColor;
      flex-shrink: 0;
    }
    @keyframes syncPulse {
      0%, 100% { opacity: 1; }
      50% { opacity: 0.35; }
    }
    .sync-badge.sync-reconnecting .sync-dot {
      animation: syncPulse 1.4s ease-in-out infinite;
    }
    .lang-select {
      height: 32px;
      background: var(--surface);
      border: 1px solid var(--card-border);
      color: var(--text);
      padding: 0 10px;
      border-radius: 8px;
      font-size: 12px;
      font-weight: 500;
      cursor: pointer;
    }
    .btn {
      background: var(--surface);
      border: 1px solid var(--card-border);
      color: var(--text);
      padding: 6px 12px;
      border-radius: 8px;
      font-size: 12px;
      font-weight: 500;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      transition: background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, opacity 0.15s ease;
    }
    .btn:hover:not(:disabled) {
      border-color: var(--primary);
      background: var(--card-bg-hover);
      color: var(--primary);
    }
    .btn:disabled {
      opacity: 0.55;
      cursor: not-allowed;
    }
    .btn-primary {
      background: var(--primary);
      color: #fff;
      border-color: var(--primary);
    }
    .btn-primary:hover:not(:disabled) {
      opacity: 0.92;
      background: var(--primary);
      color: #fff;
    }
    .btn-accent {
      background: var(--primary-soft);
      color: var(--primary);
      border-color: rgba(59, 130, 246, 0.32);
    }
    .btn:focus-visible, .sync-badge:focus-visible, .lang-select:focus-visible, .form-input:focus-visible, .form-select:focus-visible, .modal-tab-btn:focus-visible, .toast-dismiss:focus-visible {
      outline: 2px solid var(--primary);
      outline-offset: 2px;
    }
    .kpi-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
      gap: 16px;
      margin-bottom: 24px;
    }
    .kpi-card {
      background: var(--card-bg);
      border: 1px solid var(--card-border);
      border-radius: 12px;
      padding: 16px 18px;
    }
    .kpi-card[data-usage-error="true"] {
      border-color: rgba(245, 158, 11, 0.45);
    }
    .kpi-label {
      font-size: 12px;
      font-weight: 500;
      color: var(--text-muted);
      margin-bottom: 8px;
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    .kpi-value {
      font-size: 24px;
      font-weight: 700;
      letter-spacing: -0.02em;
    }
    .kpi-sub {
      font-size: 12px;
      color: var(--text-muted);
      margin-top: 6px;
    }
    .kpi-error-note {
      font-size: 11px;
      color: var(--warning);
      margin-top: 4px;
    }
    .section-title {
      font-size: 15px;
      font-weight: 600;
      margin-bottom: 12px;
      display: flex;
      align-items: baseline;
      flex-wrap: wrap;
      gap: 10px;
    }
    .section-subtitle {
      font-size: 12px;
      font-weight: 400;
      color: var(--text-muted);
    }
    .sync-error-banner {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 10px 14px;
      margin-bottom: 16px;
      border-radius: 10px;
      border: 1px solid rgba(245, 158, 11, 0.35);
      background: var(--warning-soft);
      color: var(--warning);
      font-size: 12px;
    }
    .sync-error-banner-text {
      display: flex;
      align-items: center;
      gap: 8px;
      min-width: 0;
      flex: 1;
    }
    .sync-banner-retry {
      border: 1px solid rgba(245, 158, 11, 0.4);
      background: rgba(245, 158, 11, 0.16);
      color: inherit;
      padding: 5px 10px;
      border-radius: 6px;
      font-size: 12px;
      font-weight: 500;
      cursor: pointer;
    }
    .sync-banner-retry:hover {
      background: rgba(245, 158, 11, 0.28);
    }
    .session-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(360px, 1fr));
      gap: 16px;
      margin-bottom: 32px;
    }
    .session-card {
      background: var(--card-bg);
      border: 1px solid var(--card-border);
      border-radius: 12px;
      padding: 18px;
      display: flex;
      flex-direction: column;
      gap: 14px;
      transition: transform 0.15s ease, border-color 0.15s ease;
      position: relative;
      overflow: hidden;
    }
    .session-card:hover {
      border-color: rgba(59, 130, 246, 0.4);
      transform: translateY(-1px);
    }
    .session-card[data-stale="true"] {
      border-color: rgba(245, 158, 11, 0.28);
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
      font-size: 15px;
      font-weight: 600;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .session-id {
      font-size: 11px;
      color: var(--text-muted);
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      margin-top: 2px;
    }
    .status-pill {
      font-size: 11px;
      padding: 2px 8px;
      border-radius: 999px;
      font-weight: 600;
      letter-spacing: 0.02em;
      white-space: nowrap;
    }
    .status-active { background: var(--success-soft); color: var(--success); border: 1px solid rgba(52, 211, 153, 0.3); }
    .status-idle { background: var(--warning-soft); color: var(--warning); border: 1px solid rgba(251, 191, 36, 0.3); }
    .status-stale { background: rgba(148, 163, 184, 0.14); color: var(--text-muted); border: 1px solid rgba(148, 163, 184, 0.3); }
    .status-started { background: var(--primary-soft); color: var(--primary); border: 1px solid rgba(59, 130, 246, 0.3); }
    .status-stale-sync {
      font-size: 10px;
      padding: 1px 6px;
      border-radius: 4px;
      font-weight: 600;
      background: var(--warning-soft);
      color: var(--warning);
      border: 1px solid rgba(245, 158, 11, 0.35);
      flex-shrink: 0;
    }
    .model-badge {
      display: inline-block;
      font-size: 12px;
      padding: 3px 9px;
      border-radius: 6px;
      background: var(--bg);
      color: var(--text);
      font-weight: 500;
      border: 1px solid var(--card-border);
    }
    .context-meter-box {
      background: rgba(0, 0, 0, 0.16);
      border: 1px solid var(--card-border);
      border-radius: 10px;
      padding: 12px 14px;
    }
    .context-header {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      margin-bottom: 8px;
    }
    .context-title {
      font-size: 12px;
      font-weight: 500;
      color: var(--text-muted);
    }
    .context-percent {
      font-size: 16px;
      font-weight: 700;
      color: var(--primary);
    }
    .progress-bar-bg {
      height: 7px;
      background: rgba(148, 163, 184, 0.15);
      border-radius: 999px;
      overflow: hidden;
      margin-bottom: 8px;
    }
    .progress-bar-fill {
      height: 100%;
      background: linear-gradient(90deg, #3b82f6, #60a5fa);
      border-radius: 999px;
      transition: width 0.3s ease;
    }
    .context-stats-row {
      display: flex;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 6px;
      font-size: 12px;
      color: var(--text-muted);
    }
    .secondary-metrics {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 8px;
      font-size: 12px;
    }
    .metric-pill {
      background: rgba(0, 0, 0, 0.12);
      border: 1px solid var(--card-border);
      border-radius: 8px;
      padding: 8px 10px;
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
      flex-wrap: wrap;
      gap: 8px;
      margin-top: auto;
      padding-top: 12px;
      border-top: 1px solid var(--card-border);
    }
    .time-hint {
      font-size: 11px;
      color: var(--text-muted);
    }
    .empty-state {
      grid-column: 1 / -1;
      text-align: center;
      padding: 48px 20px;
      color: var(--text-muted);
      border: 1px dashed var(--card-border);
      border-radius: 12px;
      margin: 8px 0;
      font-size: 13px;
    }
    .modal-overlay {
      position: fixed;
      top: 0; left: 0; right: 0; bottom: 0;
      background: rgba(0, 0, 0, 0.7);
      backdrop-filter: blur(6px);
      display: flex;
      align-items: center;
      justify-content: center;
      z-index: 1000;
      opacity: 0;
      pointer-events: none;
      transition: opacity 0.18s ease;
    }
    .modal-overlay.open {
      opacity: 1;
      pointer-events: auto;
    }
    .modal-card {
      background: var(--surface);
      border: 1px solid var(--card-border);
      border-radius: 14px;
      width: 92%;
      max-width: 500px;
      padding: 22px;
      box-shadow: 0 20px 40px rgba(0, 0, 0, 0.45);
    }
    .modal-title {
      font-size: 17px;
      font-weight: 700;
      margin-bottom: 14px;
    }
    .modal-error-alert {
      border: 1px solid rgba(248, 113, 113, 0.45);
      background: var(--danger-soft);
      color: var(--danger);
      border-radius: 8px;
      padding: 10px 12px;
      font-size: 12px;
      margin-bottom: 14px;
    }
    .form-group {
      margin-bottom: 14px;
    }
    .form-label {
      display: block;
      font-size: 12px;
      color: var(--text-muted);
      margin-bottom: 6px;
    }
    .form-input, .form-select {
      width: 100%;
      background: var(--bg);
      border: 1px solid var(--card-border);
      border-radius: 8px;
      padding: 8px 12px;
      color: var(--text);
      font-size: 13px;
    }
    .form-input:focus, .form-select:focus {
      border-color: var(--primary);
    }
    .modal-actions {
      display: flex;
      justify-content: flex-end;
      gap: 10px;
      margin-top: 18px;
    }
    .timeline-modal-card {
      max-width: 740px;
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
      padding-inline-end: 4px;
    }
    .timeline-turn-box {
      border: 1px solid var(--card-border);
      border-radius: 10px;
      padding: 10px 12px;
      background: rgba(0, 0, 0, 0.16);
    }
    .timeline-turn-hdr {
      display: flex;
      justify-content: space-between;
      gap: 8px;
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
      padding: 10px 12px;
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
      background: var(--primary-soft);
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
    .delta-chip.up { background: var(--warning-soft); color: var(--warning); }
    .delta-chip.down { background: var(--success-soft); color: var(--success); }
    .delta-chip.jump { border: 1px solid var(--danger); color: var(--danger); }
    .target-banner {
      background: linear-gradient(135deg, rgba(59, 130, 246, 0.12), rgba(129, 140, 248, 0.1));
      border: 1px solid rgba(59, 130, 246, 0.4);
      border-radius: 12px;
      padding: 14px 18px;
      margin-bottom: 18px;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .target-banner.is-warn {
      background: var(--warning-soft);
      border-color: rgba(245, 158, 11, 0.45);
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
      background: var(--primary-soft);
      color: var(--primary);
      border: 1px solid rgba(59, 130, 246, 0.35);
    }
    .source-tag.desktop {
      background: rgba(129, 140, 248, 0.18);
      color: var(--accent);
      border-color: rgba(129, 140, 248, 0.4);
    }
    .progress-bar-fill.warn { background: linear-gradient(90deg, #f59e0b, #fbbf24); }
    .progress-bar-fill.crit { background: linear-gradient(90deg, #ef4444, #f87171); }
    .cross-summary-strip {
      display: flex;
      flex-wrap: wrap;
      gap: 14px;
      font-size: 12px;
      color: var(--text-muted);
      margin-inline-start: auto;
    }
    .toast-region {
      position: fixed;
      bottom: 20px;
      inset-inline-end: 20px;
      z-index: 1200;
      display: flex;
      flex-direction: column;
      gap: 8px;
      max-width: 420px;
    }
    .toast-card {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 11px 14px;
      border-radius: 12px;
      border: 1px solid var(--card-border);
      background: var(--surface);
      color: var(--text);
      font-size: 12px;
      box-shadow: 0 12px 28px rgba(0, 0, 0, 0.42);
    }
    .toast-dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      flex-shrink: 0;
      background: var(--success);
    }
    .toast-card.toast-error .toast-dot { background: var(--danger); }
    .toast-card.toast-warn .toast-dot { background: var(--warning); }
    .toast-dismiss {
      margin-inline-start: auto;
      background: transparent;
      border: none;
      color: var(--text-muted);
      cursor: pointer;
      font-size: 16px;
      line-height: 1;
      padding: 2px 6px;
      border-radius: 4px;
    }
    .toast-dismiss:hover {
      background: var(--card-bg-hover);
      color: var(--text);
    }
    @media (prefers-reduced-motion: reduce) {
      *, *::before, *::after {
        animation-duration: 0.01ms !important;
        animation-iteration-count: 1 !important;
        transition-duration: 0.01ms !important;
        scroll-behavior: auto !important;
      }
    }
  </style>
</head>
<body>
  <header>
    <div class="brand">
      <div class="brand-icon" aria-hidden="true">&gt;_</div>
      <div>
        <h1 class="brand-title" data-i18n="brandTitle">${t('brandTitle')}</h1>
        <span class="brand-badge">${dv}</span>
      </div>
    </div>
    <div class="controls">
      <button type="button" id="auto-refresh-indicator" class="sync-badge sync-live" data-sync-state="live" aria-live="polite" title="${t('syncTooltipError')}">
        <span class="sync-dot" aria-hidden="true"></span>
        <span id="auto-refresh-label">${t('syncLiveInit')}</span>
      </button>
      <select id="lang-select" class="lang-select" aria-label="${t('languageLabel')}" data-i18n-aria-label="languageLabel">
        ${langOptionsHtml}
      </select>
      <button type="button" class="btn" id="btn-refresh" data-i18n="refresh">${t('refresh')}</button>
      <button type="button" class="btn" id="btn-toggle-theme" data-i18n="theme">${t('theme')}</button>
    </div>
  </header>

  <main>
    <section class="kpi-grid" aria-label="${t('kpiRegionLabel')}" data-i18n-aria-label="kpiRegionLabel">
      <article class="kpi-card">
        <div class="kpi-label"><span data-i18n="kpiActiveSessions">${t('kpiActiveSessions')}</span><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/></svg></div>
        <div class="kpi-value" id="kpi-active-sessions">--</div>
        <div class="kpi-sub" id="kpi-total-sessions">${t('kpiTotalSessionsInit')}</div>
      </article>
      <article class="kpi-card" id="kpi-card-usage">
        <div class="kpi-label"><span data-i18n="kpiTodayTokens">${t('kpiTodayTokens')}</span><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5v14c0 1.66 4.03 3 9 3s9-1.34 9-3V5"/><path d="M3 12c0 1.66 4.03 3 9 3s9-1.34 9-3"/></svg></div>
        <div class="kpi-value" id="kpi-today-tokens">--</div>
        <div class="kpi-sub" id="kpi-month-tokens">${t('kpiMonthTokensInit')}</div>
        <div class="kpi-error-note" id="kpi-usage-error" role="status" hidden></div>
      </article>
      <article class="kpi-card">
        <div class="kpi-label"><span data-i18n="kpiCacheRate">${t('kpiCacheRate')}</span><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg></div>
        <div class="kpi-value" id="kpi-cache-rate">--%</div>
        <div class="kpi-sub" id="kpi-cache-tokens">${t('kpiCacheTokensInit')}</div>
      </article>
      <article class="kpi-card">
        <div class="kpi-label"><span data-i18n="kpiSourceBreakdown">${t('kpiSourceBreakdown')}</span><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M18 20V10M12 20V4M6 20v-6"/></svg></div>
        <div class="kpi-value" id="kpi-source-ratio" style="font-size: 16px; line-height: 1.45;">CLI: --<br>Desktop: --</div>
        <div class="kpi-sub" data-i18n="kpiSharedLedger">${t('kpiSharedLedger')}</div>
      </article>
    </section>

    <div id="targeted-session-host"></div>

    <section aria-labelledby="concurrent-sessions-heading">
      <div class="section-title">
        <h2 id="concurrent-sessions-heading" style="font-size: inherit; font-weight: inherit;" data-i18n="sectionConcurrentTitle">${t('sectionConcurrentTitle')}</h2>
        <span class="section-subtitle" data-i18n="sectionConcurrentSub">${t('sectionConcurrentSub')}</span>
      </div>

      <div class="filter-toolbar" id="session-filter-bar">
        <input type="search" class="form-input" id="filter-session-query" placeholder="${t('searchPlaceholder')}" aria-label="${t('searchAriaLabel')}" data-i18n-placeholder="searchPlaceholder" data-i18n-aria-label="searchAriaLabel" style="flex:1;min-width:180px;">
        <select class="form-select" id="filter-session-status" aria-label="${t('filterStatusAriaLabel')}" data-i18n-aria-label="filterStatusAriaLabel">
          <option value="all" data-i18n="statusAll">${t('statusAll')}</option>
          <option value="active" data-i18n="statusActive">${t('statusActive')}</option>
          <option value="idle" data-i18n="statusIdle">${t('statusIdle')}</option>
          <option value="stale" data-i18n="statusStale">${t('statusStale')}</option>
        </select>
        <select class="form-select" id="sort-session-by" aria-label="${t('sortAriaLabel')}" data-i18n-aria-label="sortAriaLabel">
          <option value="recent" data-i18n="sortRecent">${t('sortRecent')}</option>
          <option value="context_desc" data-i18n="sortContextDesc">${t('sortContextDesc')}</option>
          <option value="tokens_desc" data-i18n="sortTokensDesc">${t('sortTokensDesc')}</option>
        </select>
        <div id="cross-session-stats" class="cross-summary-strip"></div>
        <span id="filter-session-count" style="font-size:12px;color:var(--text-muted);white-space:nowrap;">—</span>
      </div>

      <div id="session-sync-banner" class="sync-error-banner" role="status" aria-live="polite" hidden>
        <div class="sync-error-banner-text">
          <span aria-hidden="true">⚠</span>
          <span id="session-sync-banner-msg"></span>
        </div>
        <button type="button" class="sync-banner-retry" id="btn-sync-retry" data-action="retry-sync" data-i18n="retryNow">${t('retryNow')}</button>
      </div>

      <div id="session-container" class="session-grid">
        <div class="empty-state" data-i18n="scanningEmpty">${t('scanningEmpty')}</div>
      </div>
    </section>
  </main>

  <div id="context-modal" class="modal-overlay" role="dialog" aria-modal="true" aria-labelledby="modal-model-title" aria-hidden="true">
    <div class="modal-card" id="context-modal-card" tabindex="-1">
      <div class="modal-title" id="modal-model-title">${t('modalContextTitle')}</div>
      <input type="hidden" id="modal-model-id" value="">
      <div id="modal-error-alert" class="modal-error-alert" role="alert" hidden></div>
      <div class="form-group">
        <label class="form-label" for="modal-mode-select" data-i18n="modalModeLabel">${t('modalModeLabel')}</label>
        <select class="form-select" id="modal-mode-select">
          <option value="fixed" data-i18n="modalModeFixed">${t('modalModeFixed')}</option>
          <option value="default" data-i18n="modalModeDefault">${t('modalModeDefault')}</option>
        </select>
      </div>
      <div class="form-group" id="group-limit-tokens">
        <label class="form-label" for="modal-limit-input" data-i18n="modalLimitLabel">${t('modalLimitLabel')}</label>
        <select class="form-select" id="modal-preset-select" style="margin-bottom: 8px;">
          <option value="128000">128K (128,000)</option>
          <option value="256000">256K (256,000)</option>
          <option value="512000">512K (512,000)</option>
          <option value="900000">900K (900,000)</option>
          <option value="custom" data-i18n="modalPresetCustom">${t('modalPresetCustom')}</option>
        </select>
        <input type="number" class="form-input" id="modal-limit-input" placeholder="${t('modalLimitPlaceholder')}" data-i18n-placeholder="modalLimitPlaceholder" value="128000">
      </div>
      <div style="font-size: 12px; color: var(--text-muted); margin-bottom: 14px;" data-i18n="modalContextHint">${t('modalContextHint')}</div>
      <div class="modal-actions">
        <button type="button" class="btn" id="modal-btn-clear" style="margin-inline-end:auto" data-i18n="modalBtnClear">${t('modalBtnClear')}</button>
        <button type="button" class="btn" id="modal-btn-cancel" data-i18n="modalBtnCancel">${t('modalBtnCancel')}</button>
        <button type="button" class="btn btn-primary" id="modal-btn-save" data-i18n="modalBtnSave">${t('modalBtnSave')}</button>
      </div>
    </div>
  </div>

  <div id="timeline-modal" class="modal-overlay" role="dialog" aria-modal="true" aria-labelledby="timeline-modal-title" aria-hidden="true">
    <div class="modal-card timeline-modal-card" id="timeline-modal-card" tabindex="-1">
      <div class="modal-title" id="timeline-modal-title">${t('timelineTitle')}</div>
      <div id="timeline-modal-meta" style="font-size:12px;color:var(--text-muted);margin-bottom:8px"></div>
      <div class="modal-tab-bar" id="timeline-modal-tabs" role="tablist" aria-label="${t('timelineTabsAriaLabel')}" data-i18n-aria-label="timelineTabsAriaLabel">
        <button class="modal-tab-btn active" data-tab="turns" type="button" role="tab" aria-selected="true" aria-controls="timeline-modal-body" tabindex="0" data-i18n="timelineTabTurns">${t('timelineTabTurns')}</button>
        <button class="modal-tab-btn" data-tab="timing" type="button" role="tab" aria-selected="false" aria-controls="timeline-modal-body" tabindex="-1" data-i18n="timelineTabTiming">${t('timelineTabTiming')}</button>
        <button class="modal-tab-btn" data-tab="files" type="button" role="tab" aria-selected="false" aria-controls="timeline-modal-body" tabindex="-1" data-i18n="timelineTabFiles">${t('timelineTabFiles')}</button>
        <button class="modal-tab-btn" data-tab="commands" type="button" role="tab" aria-selected="false" aria-controls="timeline-modal-body" tabindex="-1" data-i18n="timelineTabCommands">${t('timelineTabCommands')}</button>
        <button class="modal-tab-btn" data-tab="fleet" type="button" role="tab" aria-selected="false" aria-controls="timeline-modal-body" tabindex="-1" data-i18n="timelineTabFleet">${t('timelineTabFleet')}</button>
      </div>
      <div id="timeline-modal-body" class="timeline-body" role="tabpanel">
        <div class="empty-state">${t('timelineLoading')}</div>
      </div>
      <div class="modal-actions">
        <button type="button" class="btn" id="timeline-btn-close" data-i18n="btnClose">${t('btnClose')}</button>
      </div>
    </div>
  </div>

  <div id="toast-region" class="toast-region" role="status" aria-live="polite" aria-atomic="true"></div>

  <script>
    const DISPLAY_VERSION_STR = ${safeJsonForScript(DISPLAY_VERSION || '0.9.0')};
    let currentLang = ${safeJsonForScript(resolvedLang)};
    let I18N = ${safeJsonForScript(messages)};

    function t(key, vars) {
      let out = (I18N && typeof I18N[key] === 'string') ? I18N[key] : key;
      if (vars && typeof vars === 'object') {
        for (const k of Object.keys(vars)) {
          out = out.split('{' + k + '}').join(String(vars[k] ?? ''));
        }
      }
      return out;
    }

    function setElText(el, text) {
      if (!el) return;
      el.innerText = text;
    }

    function formatTokens(n) {
      if (n === null || n === undefined || isNaN(n)) return t('unknownValue');
      const num = Number(n);
      if (num >= 1e9) return (num / 1e9).toFixed(2) + 'B';
      if (num >= 1e6) return (num / 1e6).toFixed(2) + 'M';
      if (num >= 1e3) return (num / 1e3).toFixed(1) + 'K';
      return String(Math.round(num));
    }

    function formatCliReportedUsage(usage) {
      return t('cliReportedUsage', {
        total: Number(usage.totalTokens).toLocaleString(),
        cache: Number(usage.cacheReadTokens).toLocaleString()
      });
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
      if (!ms) return t('unknownValue');
      const sec = Math.max(0, Math.round((Date.now() - ms) / 1000));
      if (sec < 10) return t('timeJustNow');
      if (sec < 60) return t('timeSecAgo', { n: sec });
      if (sec < 3600) return t('timeMinAgo', { n: Math.floor(sec / 60) });
      return t('timeHrAgo', { n: Math.floor(sec / 3600) });
    }

    function formatClockTime(ms) {
      if (!ms) return '';
      try {
        const d = new Date(ms);
        const hh = String(d.getHours()).padStart(2, '0');
        const mm = String(d.getMinutes()).padStart(2, '0');
        const ss = String(d.getSeconds()).padStart(2, '0');
        return hh + ':' + mm + ':' + ss;
      } catch {
        return '';
      }
    }

    function formatErrorDetail(errObj) {
      if (!errObj) return t('unknownError');
      if (errObj.status && Number(errObj.status) > 0) {
        return t('httpErrorDetail', { status: errObj.status });
      }
      if (errObj.networkError) {
        return t('networkErrorDetail');
      }
      return String(errObj.error || t('unknownError'));
    }

    async function fetchApi(endpoint) {
      try {
        const res = await fetch(endpoint);
        let data = null;
        try {
          data = await res.json();
        } catch {}
        if (res && res.ok === false) {
          return {
            ok: false,
            status: Number(res.status || 0),
            error: (data && data.error) || t('httpErrorDetail', { status: res.status || 'Error' })
          };
        }
        if (!data || typeof data !== 'object') {
          return { ok: false, status: Number(res?.status || 0), error: t('unknownError') };
        }
        return data;
      } catch (e) {
        return { ok: false, networkError: true, status: 0, error: (e && e.message) || t('networkErrorDetail') };
      }
    }

    const CLI_UI_CSRF_TOKEN = document.querySelector('meta[name="cli-ui-csrf-token"]')?.getAttribute('content') || '';
    let activeSessions = [];
    let hasLoadedSessionsOnce = false;
    let lastSessionsSyncMs = null;
    let sessionsError = null;
    let consecutiveSyncFailures = 0;
    let syncState = 'live';
    let lastTodayUsage = null;
    let lastMonthUsage = null;
    let lastAllUsage = null;
    let usageErrorState = null;
    let currentTimelineData = null;
    let currentTimelineTab = 'turns';
    let timelineRequestSeq = 0;
    let refreshTimer = null;
    let toastTimer = null;
    let loadInFlight = false;
    let pendingImmediateRefresh = false;
    let modalPending = false;
    let lastContextTriggerEl = null;
    let lastTimelineTriggerEl = null;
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
      if (currentLang) u.searchParams.set('lang', currentLang);
      return u.toString();
    }

    async function copyTextFallback(txt) {
      if (navigator?.clipboard?.writeText) {
        try {
          await navigator.clipboard.writeText(txt);
          return true;
        } catch {
          return false;
        }
      }
      let copied = false;
      let ta = null;
      try {
        ta = document.createElement('textarea');
        ta.value = txt;
        if (ta.style) {
          ta.style.position = 'fixed';
          ta.style.opacity = '0';
        }
        document.body.appendChild(ta);
        if (typeof ta.select === 'function') ta.select();
        copied = typeof document.execCommand === 'function' && document.execCommand('copy') === true;
      } catch {
        copied = false;
      } finally {
        if (ta && typeof ta.remove === 'function') {
          ta.remove();
        } else if (ta && document.body && typeof document.body.removeChild === 'function') {
          try { document.body.removeChild(ta); } catch {}
        }
      }
      return copied;
    }

    ${computeCacheHitRate.toString()}

    function dismissToast() {
      if (toastTimer !== null) {
        clearTimeout(toastTimer);
        toastTimer = null;
      }
      const region = document.getElementById('toast-region');
      if (region) region.innerHTML = '';
    }

    function showToast(message, tone = 'success') {
      const region = document.getElementById('toast-region');
      if (!region) return;
      if (toastTimer !== null) {
        clearTimeout(toastTimer);
        toastTimer = null;
      }
      const toneCls = tone === 'error' ? ' toast-error' : (tone === 'warn' ? ' toast-warn' : '');
      region.innerHTML =
        '<div class="toast-card' + toneCls + '" data-toast-tone="' + escAttr(tone) + '">' +
          '<span class="toast-dot" aria-hidden="true"></span>' +
          '<span>' + escAttr(message) + '</span>' +
          '<button type="button" class="toast-dismiss" data-action="dismiss-toast" aria-label="' + escAttr(t('toastDismissLabel')) + '">×</button>' +
        '</div>';
      toastTimer = setTimeout(() => {
        toastTimer = null;
        const r = document.getElementById('toast-region');
        if (r) r.innerHTML = '';
      }, 5000);
    }

    function updateSyncIndicator() {
      const badge = document.getElementById('auto-refresh-indicator');
      const label = document.getElementById('auto-refresh-label');
      if (!badge) return;
      const isOfflineNav = typeof navigator !== 'undefined' && navigator.onLine === false;
      let nextState = 'live';
      if (isOfflineNav || (sessionsError && consecutiveSyncFailures >= 3)) {
        nextState = 'offline';
      } else if (sessionsError) {
        nextState = 'reconnecting';
      }
      syncState = nextState;
      badge.classList.remove('sync-live', 'sync-reconnecting', 'sync-offline');
      badge.classList.add('sync-' + nextState);
      if (typeof badge.setAttribute === 'function') {
        badge.setAttribute('data-sync-state', nextState);
      }
      if (nextState === 'live') {
        const clk = formatClockTime(lastSessionsSyncMs);
        const text = clk ? t('syncLive', { time: clk }) : t('syncLiveInit');
        setElText(label || badge, text);
        if (typeof badge.setAttribute === 'function') {
          badge.setAttribute('title', clk ? t('syncTooltipLive', { time: clk }) : t('syncLiveInit'));
        }
      } else if (nextState === 'offline') {
        setElText(label || badge, t('syncOffline'));
        if (typeof badge.setAttribute === 'function') {
          badge.setAttribute('title', t('syncTooltipError'));
        }
      } else {
        setElText(label || badge, t('syncReconnecting'));
        if (typeof badge.setAttribute === 'function') {
          badge.setAttribute('title', t('syncTooltipError'));
        }
      }
    }

    function renderSyncErrorBanner() {
      const banner = document.getElementById('session-sync-banner');
      const msgEl = document.getElementById('session-sync-banner-msg');
      if (!banner) return;
      if (!sessionsError) {
        banner.hidden = true;
        if (msgEl) setElText(msgEl, '');
        return;
      }
      const detail = formatErrorDetail(sessionsError);
      const msg = hasLoadedSessionsOnce && lastSessionsSyncMs
        ? t('sessionsErrorWithStale', { detail, ago: timeAgo(lastSessionsSyncMs) })
        : t('sessionsErrorInitial', { detail });
      if (msgEl) setElText(msgEl, msg);
      banner.hidden = false;
    }

    function renderUsageKpis() {
      const todayEl = document.getElementById('kpi-today-tokens');
      const monthEl = document.getElementById('kpi-month-tokens');
      const cacheRateEl = document.getElementById('kpi-cache-rate');
      const cacheTokEl = document.getElementById('kpi-cache-tokens');
      const sourceEl = document.getElementById('kpi-source-ratio');
      const cardEl = document.getElementById('kpi-card-usage');
      const errEl = document.getElementById('kpi-usage-error');

      if (lastTodayUsage && lastTodayUsage.totals) {
        setElText(todayEl, formatTokens(lastTodayUsage.totals.totalTokens));
      } else if (usageErrorState) {
        setElText(todayEl, '--');
      }

      const periodLabels = [];
      if (lastMonthUsage?.totals) periodLabels.push(t('kpiMonthTokens', { value: formatTokens(lastMonthUsage.totals.totalTokens) }));
      if (lastAllUsage?.totals) periodLabels.push(t('kpiAllTokens', { value: formatTokens(lastAllUsage.totals.totalTokens) }));
      setElText(monthEl, periodLabels.join(' · ') || t('kpiMonthTokensInit'));

      const breakdownSrc = lastAllUsage || lastMonthUsage || lastTodayUsage;
      if (breakdownSrc && breakdownSrc.totals) {
        const cap = Math.max(0, Number(breakdownSrc.totals.cacheTokens ?? breakdownSrc.totals.cacheReadTokens ?? 0) || 0);
        const rate = computeCacheHitRate(breakdownSrc.totals);
        setElText(cacheRateEl, (rate > 0 ? rate.toFixed(1) : '0') + '%');
        const writes = breakdownSrc.totals.cacheCreationTokens ?? breakdownSrc.totals.cacheWriteTokens ?? breakdownSrc.totals.cacheCreationInputTokens;
        setElText(cacheTokEl, t('kpiCacheTokens', { value: formatTokens(cap) })
          + (writes > 0 ? ' · ' + t('kpiWrites', { value: formatTokens(writes) }) : ''));
        if (breakdownSrc.sourceBreakdown && sourceEl) {
          sourceEl.innerHTML =
            'CLI: ' + escAttr(formatTokens(breakdownSrc.sourceBreakdown.cli)) +
            '<br>Desktop: ' + escAttr(formatTokens(breakdownSrc.sourceBreakdown.desktop));
        }
      }

      if (cardEl && typeof cardEl.setAttribute === 'function') {
        cardEl.setAttribute('data-usage-error', usageErrorState ? 'true' : 'false');
      }
      if (errEl) {
        if (usageErrorState) {
          setElText(errEl, t('kpiUsageError', { detail: formatErrorDetail(usageErrorState) }));
          errEl.hidden = false;
        } else {
          setElText(errEl, '');
          errEl.hidden = true;
        }
      }
    }

    function applyStaticTranslations() {
      try {
        document.title = t('pageTitle') + ' · ' + DISPLAY_VERSION_STR;
      } catch {}
      document.querySelectorAll('[data-i18n]').forEach((el) => {
        const key = el.getAttribute('data-i18n');
        if (key) setElText(el, t(key));
      });
      document.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
        const key = el.getAttribute('data-i18n-placeholder');
        if (key && typeof el.setAttribute === 'function') el.setAttribute('placeholder', t(key));
      });
      document.querySelectorAll('[data-i18n-aria-label]').forEach((el) => {
        const key = el.getAttribute('data-i18n-aria-label');
        if (key && typeof el.setAttribute === 'function') el.setAttribute('aria-label', t(key));
      });
      updateSyncIndicator();
      renderSyncErrorBanner();
      renderUsageKpis();
      if (hasLoadedSessionsOnce) {
        const activeCount = activeSessions.filter(s => s.status === 'active' || s.status === 'started').length;
        const staleCount = activeSessions.filter(s => s.status === 'stale').length;
        setElText(document.getElementById('kpi-active-sessions'), String(activeCount));
        setElText(
          document.getElementById('kpi-total-sessions'),
          activeSessions.length === 0
            ? t('kpiTotalSessionsZero')
            : t('kpiTotalSessions', { total: activeSessions.length, ended: staleCount })
        );
        renderSessionsGrid();
      }
      renderTargetedSessionBanner();
      if (document.getElementById('timeline-modal')?.classList.contains('open') && currentTimelineData) {
        renderTimelineModalBody();
      }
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
        hostEl.innerHTML = '<div class="target-banner"><div class="target-banner-hdr"><span>' +
          t('targetLocating', { id: escAttr(targetSessionId) }) +
          '</span><button class="btn" type="button" data-action="clear-target">' + escAttr(t('targetCancel')) + '</button></div></div>';
        return;
      }
      if (!res.ok) {
        hostEl.innerHTML = \`
          <div class="target-banner is-warn" id="missing-session-alert">
            <div class="target-banner-hdr">
              <div>
                <strong>⚠ \${escAttr(t('targetNotFoundTitle'))}</strong>
                <span style="font-size:12px;color:var(--text-muted);margin-inline-start:8px;">\${escAttr(t('targetReqId'))} <code>\${escAttr(targetSessionId)}</code>\${targetSessionSource ? ' · ' + escAttr(t('targetSourceLabel')) + ' ' + escAttr(targetSessionSource) : ''}</span>
              </div>
              <button class="btn" type="button" data-action="clear-target">\${escAttr(t('targetDismiss'))}</button>
            </div>
            <div style="font-size:12px;color:var(--text-muted);">
              \${escAttr(res.error || t('targetNotFoundFallback'))} \${escAttr(t('targetNotFoundHint'))}
            </div>
          </div>\`;
        return;
      }
      const s = res;
      const pctNum = s.contextPercent !== null && Number.isFinite(Number(s.contextPercent)) ? Number(s.contextPercent) : 0;
      const pctClamped = Math.max(0, Math.min(100, pctNum));
      const pctDisplay = s.contextPercent !== null && Number.isFinite(Number(s.contextPercent)) ? escAttr(String(s.contextPercent)) + '%' : escAttr(t('unknownValue'));
      const fillCls = pctNum >= 90 ? 'crit' : (pctNum >= 75 ? 'warn' : '');
      const srcLabel = s.source === 'desktop' ? t('targetSourceDesktop') : t('targetSourceCli');
      const srcTagCls = s.source === 'desktop' ? 'source-tag desktop' : 'source-tag';
      const speed = (s.speedTokPerSec !== null && s.speedTokPerSec !== undefined) ? (escAttr(String(s.speedTokPerSec)) + ' tok/s') : '— tok/s';
      const cacheHit = s.cacheHitRate !== undefined && s.cacheHitRate !== null ? (escAttr(String(s.cacheHitRate)) + '%') : '--%';
      const modelLabel = s.modelLabel || s.model || t('unknownModel');
      const usedStr = s.contextUsedTokens !== null ? formatTokens(s.contextUsedTokens) : t('noUsageYet');
      const limitStr = s.contextLimitTokens !== null ? formatTokens(s.contextLimitTokens) : t('unknownValue');
      const remainStr = s.contextRemainingTokens !== null ? formatTokens(s.contextRemainingTokens) : t('unknownValue');
      const shareUrl = buildSessionShareUrl(s.sessionId, s.source);

      hostEl.innerHTML = \`
        <div class="target-banner" id="targeted-session-banner" data-session-id="\${escAttr(s.sessionId)}" data-source="\${escAttr(s.source)}">
          <div class="target-banner-hdr">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              <span class="\${srcTagCls}">\${escAttr(srcLabel)}</span>
              <strong style="font-size:15px;">\${escAttr(s.titlePreview || (s.cwd ? s.cwd.split(/[\\\\/]/).pop() : t('targetCurrentSession')))}</strong>
              <span style="font-family:monospace;font-size:12px;color:var(--text-muted);" title="\${escAttr(s.sessionId)}">ID: \${escAttr(s.maskedId || s.shortId)}</span>
              <span class="model-badge">\${escAttr(modelLabel)}</span>
            </div>
            <div style="display:flex;gap:6px;flex-wrap:wrap;">
              <button class="btn btn-primary" type="button" data-action="open-timeline" data-session-id="\${escAttr(s.sessionId)}" data-short-id="\${escAttr(s.shortId)}" data-cwd="\${escAttr(s.cwd || '')}" data-source="\${escAttr(s.source || '')}">\${escAttr(t('targetOpenTimeline'))}</button>
              <button class="btn" type="button" data-action="copy-share" data-share-url="\${escAttr(shareUrl)}">\${escAttr(t('targetCopyLink'))}</button>
              <button class="btn" type="button" data-action="refresh-target">\${escAttr(t('targetRefresh'))}</button>
              <button class="btn" type="button" data-action="clear-target">\${escAttr(t('targetClose'))}</button>
            </div>
          </div>
          <div class="context-meter-box" style="padding:10px 12px;">
            <div class="context-header" style="margin-bottom:6px;">
              <span class="context-title">\${escAttr(t('targetContextTitle', { source: s.contextLimitSource || t('unknownValue') }))}</span>
              <span class="context-percent" style="font-size:16px;">\${pctDisplay}</span>
            </div>
            <div class="progress-bar-bg">
              <div class="progress-bar-fill \${fillCls}" style="width: \${pctClamped}%;"></div>
            </div>
            <div class="context-stats-row">
              <span>\${escAttr(t('usedLabel'))} <b>\${escAttr(usedStr)}</b> / \${escAttr(t('limitLabel'))} <b>\${escAttr(limitStr)}</b> · \${escAttr(t('remainingLabel'))} <b>\${escAttr(remainStr)}</b></span>
              <span>\${s.cliReportedUsage ? formatCliReportedUsage(s.cliReportedUsage) : escAttr(t('targetTotalPrefix')) + ' <b>' + escAttr(formatTokens(s.sessionTotalTokens)) + '</b>'} · \${escAttr(t('targetCacheHitPrefix'))} <b>\${cacheHit}</b> · \${escAttr(t('targetSpeedPrefix'))} <b>\${speed}</b> · \${escAttr(t('turnsStepsValue', { turns: Number(s.turnCount || 0), steps: Number(s.stepCount || 0) }))}</span>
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
        setElText(document.getElementById('timeline-modal-title'), t('timelineTitleFor', { id: detail.shortId || detail.sessionId }));
        setElText(
          document.getElementById('timeline-modal-meta'),
          (detail.cwd ? t('timelineMetaCwd', { cwd: detail.cwd }) : '') +
          t('timelineMetaSession', { id: detail.sessionId }) +
          (detail.source ? t('timelineMetaSource', { source: detail.source }) : '')
        );
        currentTimelineData = detail.timeline;
        currentTimelineTab = 'turns';
        const modal = document.getElementById('timeline-modal');
        if (modal) {
          modal.classList.add('open');
          if (typeof modal.setAttribute === 'function') modal.setAttribute('aria-hidden', 'false');
        }
        renderTimelineModalBody();
      }
    }

    function renderSessionsGrid() {
      const container = document.getElementById('session-container');
      const countEl = document.getElementById('filter-session-count');
      if (!container) return;
      const q = (document.getElementById('filter-session-query')?.value || '').trim().toLowerCase();
      const statusFilter = document.getElementById('filter-session-status')?.value || 'all';
      const sortBy = document.getElementById('sort-session-by')?.value || 'recent';

      if (!Array.isArray(activeSessions) || activeSessions.length === 0) {
        if (sessionsError && !hasLoadedSessionsOnce) {
          container.innerHTML = '';
          if (countEl) setElText(countEl, '—');
          return;
        }
        container.innerHTML = '<div class="empty-state">' + t('noSessionsEmpty') + '</div>';
        if (countEl) setElText(countEl, t('sessionsCountZero'));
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

      if (countEl) setElText(countEl, t('sessionsCount', { shown: filtered.length, total: activeSessions.length }));
      const crossStatsEl = document.getElementById('cross-session-stats');
      if (crossStatsEl) {
        const sumTok = filtered.reduce((acc, item) => acc + Number(item.sessionTotalTokens || 0), 0);
        const sumInp = filtered.reduce((acc, item) => acc + Number(item.sessionInputTokens || 0), 0);
        const sumCap = filtered.reduce((acc, item) => acc + Number(item.sessionCacheTokens || 0), 0);
        const avgHit = (sumInp + sumCap) > 0 ? ((sumCap / (sumInp + sumCap)) * 100).toFixed(1) + '%' : '--%';
        crossStatsEl.innerHTML = '<span>' + escAttr(t('filteredTotal')) + ' <b>' + escAttr(formatTokens(sumTok)) + '</b></span><span>' + escAttr(t('avgCacheHit')) + ' <b>' + avgHit + '</b></span>';
      }
      if (filtered.length === 0) {
        container.innerHTML = '<div class="empty-state">' + escAttr(t('noFilteredSessionsEmpty')) + '</div>';
        return;
      }

      const isStaleSync = Boolean(sessionsError);
      container.innerHTML = filtered.map(s => {
        const cwdName = s.cwd ? String(s.cwd).split(/[\\\\/]/).pop() || String(s.cwd) : t('standaloneSession');
        const pctNum = s.contextPercent !== null && Number.isFinite(Number(s.contextPercent)) ? Number(s.contextPercent) : 0;
        const pctClamped = Math.max(0, Math.min(100, pctNum));
        const pctDisplay = s.contextPercent !== null && Number.isFinite(Number(s.contextPercent)) ? escAttr(String(s.contextPercent)) + '%' : escAttr(t('unknownValue'));
        const usedDisplay = formatTokens(s.contextUsedTokens);
        const limitDisplay = formatTokens(s.contextLimitTokens);
        const remainDisplay = s.contextRemainingTokens !== null ? formatTokens(s.contextRemainingTokens) : (s.contextLimitTokens && s.contextUsedTokens !== null ? formatTokens(Math.max(0, s.contextLimitTokens - s.contextUsedTokens)) : t('unknownValue'));
        const safeStatus = (s.status === 'active' || s.status === 'idle' || s.status === 'started' || s.status === 'stale') ? s.status : 'stale';
        const statusClass = 'status-' + safeStatus;
        const statusLabel = safeStatus === 'active' ? t('pillActive') : (safeStatus === 'idle' ? t('pillIdle') : (safeStatus === 'started' ? t('pillStarted') : t('pillEnded')));
        const modelLabel = s.modelLabel || s.model || t('unknownModel');
        const turns = Number(s.turnCount || 0);
        const steps = Number(s.stepCount || s.requestCount || 0);
        const speed = (s.speedTokPerSec !== null && s.speedTokPerSec !== undefined) ? (escAttr(String(s.speedTokPerSec)) + ' tok/s') : '— tok/s';
        const cacheHit = s.cacheHitRate !== undefined && s.cacheHitRate !== null ? (escAttr(String(s.cacheHitRate)) + '%') : '--%';
        const limitSrcLabel = s.contextLimitSource ? (String(s.contextLimitSource).startsWith('per_model_pref') ? t('limitSourcePref') : (s.contextLimitSource === 'cli_settings_contextWindow' ? t('limitSourceSettings') : String(s.contextLimitSource))) : t('unknownValue');
        const fillCls = pctNum >= 90 ? 'crit' : (pctNum >= 75 ? 'warn' : '');
        const shareUrl = buildSessionShareUrl(s.sessionId, 'cli');
        const safeContextLimit = Number.isFinite(Number(s.contextLimitTokens)) && Number(s.contextLimitTokens) > 0 ? Math.round(Number(s.contextLimitTokens)) : 128000;
        const staleTagHtml = isStaleSync ? '<span class="status-stale-sync">' + escAttr(t('staleSyncBadge')) + '</span>' : '';

        return \`
          <article class="session-card" data-session-id="\${escAttr(s.sessionId)}" data-stale="\${isStaleSync ? 'true' : 'false'}">
            <div class="session-header">
              <div class="session-title-group">
                <div class="session-workspace" title="\${escAttr(s.cwd || s.sessionId)}">
                  <span>\${escAttr(cwdName)}</span>
                  \${staleTagHtml}
                </div>
                <div class="session-id">ID: \${escAttr(s.shortId)} \${s.isSubagent ? escAttr(t('subagentTag')) : ''}</div>
              </div>
              <span class="status-pill \${statusClass}">\${escAttr(statusLabel)}</span>
            </div>

            <div>
              <span class="model-badge">\${escAttr(modelLabel)}</span>
            </div>

            <div class="context-meter-box">
              <div class="context-header">
                <span class="context-title">\${escAttr(t('contextUsedLabel'))}</span>
                <span class="context-percent">\${pctDisplay}</span>
              </div>
              <div class="progress-bar-bg">
                <div class="progress-bar-fill \${fillCls}" style="width: \${pctClamped}%;"></div>
              </div>
              <div class="context-stats-row">
                <span>\${escAttr(t('usedLabel'))} <b>\${escAttr(usedDisplay)}</b> / \${escAttr(t('limitLabel'))} <b>\${escAttr(limitDisplay)}</b> <span style="opacity:0.7">(\${escAttr(limitSrcLabel)})</span></span>
                <span>\${escAttr(t('remainingLabel'))} <b>\${escAttr(remainDisplay)}</b></span>
              </div>
            </div>

            <div class="secondary-metrics">
              <div class="metric-pill">
                <div class="metric-pill-label">\${escAttr(t('totalTokensMetric'))}</div>
                <div class="metric-pill-val">\${escAttr(formatTokens(s.sessionTotalTokens))}</div>
              </div>
              <div class="metric-pill">
                <div class="metric-pill-label">\${escAttr(t('cacheRatioMetric'))}</div>
                <div class="metric-pill-val">\${cacheHit}</div>
              </div>
              <div class="metric-pill">
                <div class="metric-pill-label">\${escAttr(t('turnsStepsMetric'))}</div>
                <div class="metric-pill-val">\${escAttr(t('turnsStepsValue', { turns, steps }))}</div>
              </div>
              <div class="metric-pill">
                <div class="metric-pill-label">\${escAttr(t('speedMetric'))}</div>
                <div class="metric-pill-val">\${speed}</div>
              </div>
            </div>

            <div class="session-footer">
              <span class="time-hint">\${escAttr(t('lastActivePrefix'))} \${escAttr(timeAgo(s.lastActiveMs))}</span>
              <div style="display:flex;gap:6px;flex-wrap:wrap;">
                <button class="btn" type="button" data-action="open-timeline" data-session-id="\${escAttr(s.sessionId)}" data-short-id="\${escAttr(s.shortId)}" data-cwd="\${escAttr(s.cwd || '')}" data-source="cli">
                  \${escAttr(t('btnTimeline'))}
                </button>
                <button class="btn" type="button" title="\${escAttr(t('btnCopyShareTitle'))}" aria-label="\${escAttr(t('btnCopyShareTitle'))}" data-action="copy-share" data-share-url="\${escAttr(shareUrl)}">🔗</button>
                <button class="btn btn-accent" type="button" data-action="open-context" data-model-id="\${escAttr(s.model || s.modelLabel || '')}" data-model-label="\${escAttr(s.modelLabel || s.model || '')}" data-context-limit="\${safeContextLimit}">
                  \${escAttr(t('btnContextBudget'))}
                </button>
              </div>
            </div>
          </article>
        \`;
      }).join('');
    }

    async function loadData() {
      const [sessionsRes, todayUsageRes, monthUsageRes, usageAllRes] = await Promise.all([
        fetchApi('/api/sessions'),
        fetchApi('/api/usage?period=today'),
        fetchApi('/api/usage?period=month'),
        fetchApi('/api/usage'),
        targetSessionId ? loadTargetedSession() : Promise.resolve(null)
      ]);

      let nextUsageErr = null;
      if (usageAllRes?.ok && usageAllRes.totals) {
        lastAllUsage = usageAllRes;
      } else if (usageAllRes) {
        nextUsageErr = usageAllRes;
      }
      if (todayUsageRes && todayUsageRes.ok && todayUsageRes.totals) {
        lastTodayUsage = todayUsageRes;
      } else if (usageAllRes?.ok && (usageAllRes.todayTotals || usageAllRes.periods?.today?.totals)) {
        lastTodayUsage = { totals: usageAllRes.todayTotals || usageAllRes.periods.today.totals };
      } else if (todayUsageRes) {
        nextUsageErr = todayUsageRes;
      }
      if (monthUsageRes && monthUsageRes.ok && monthUsageRes.totals) {
        lastMonthUsage = monthUsageRes;
      } else if (usageAllRes?.ok && (usageAllRes.monthTotals || usageAllRes.periods?.month?.totals)) {
        lastMonthUsage = { totals: usageAllRes.monthTotals || usageAllRes.periods.month.totals };
      } else if (monthUsageRes && !nextUsageErr) {
        nextUsageErr = monthUsageRes;
      }
      usageErrorState = nextUsageErr;
      renderUsageKpis();

      if (!sessionsRes || !sessionsRes.ok) {
        consecutiveSyncFailures += 1;
        sessionsError = sessionsRes || { ok: false, networkError: true, error: t('networkErrorDetail') };
        updateSyncIndicator();
        renderSyncErrorBanner();
        if (hasLoadedSessionsOnce && activeSessions.length > 0) {
          renderSessionsGrid();
        } else if (!hasLoadedSessionsOnce) {
          renderSessionsGrid();
        }
        return;
      }

      consecutiveSyncFailures = 0;
      sessionsError = null;
      hasLoadedSessionsOnce = true;
      lastSessionsSyncMs = Date.now();
      updateSyncIndicator();
      renderSyncErrorBanner();

      activeSessions = Array.isArray(sessionsRes.sessions) ? sessionsRes.sessions : [];
      if (activeSessions.length === 0) {
        setElText(document.getElementById('kpi-active-sessions'), '0');
        setElText(document.getElementById('kpi-total-sessions'), t('kpiTotalSessionsZero'));
        renderSessionsGrid();
        return;
      }

      const activeCount = activeSessions.filter(s => s.status === 'active' || s.status === 'started').length;
      const staleCount = activeSessions.filter(s => s.status === 'stale').length;
      setElText(document.getElementById('kpi-active-sessions'), String(activeCount));
      setElText(document.getElementById('kpi-total-sessions'), t('kpiTotalSessions', { total: activeSessions.length, ended: staleCount }));
      renderSessionsGrid();
    }

    function fmtDeltaChip(d, isMaxJump = false) {
      if (d === null || d === undefined || isNaN(d)) return '';
      const cls = d > 0 ? (isMaxJump ? 'up jump' : 'up') : (d < 0 ? 'down' : '');
      const sign = d > 0 ? '+' : (d < 0 ? '-' : '');
      const jumpTag = isMaxJump ? (' ' + escAttr(t('timelineMaxJump'))) : '';
      return '<span class="delta-chip ' + cls + '">Δ ' + sign + escAttr(formatTokens(Math.abs(d))) + jumpTag + '</span>';
    }

    function syncTimelineTabAria() {
      document.querySelectorAll('#timeline-modal-tabs .modal-tab-btn').forEach(btn => {
        const isActive = btn.getAttribute('data-tab') === currentTimelineTab;
        btn.classList.toggle('active', isActive);
        if (typeof btn.setAttribute === 'function') {
          btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
          btn.setAttribute('tabindex', isActive ? '0' : '-1');
        }
      });
    }

    function renderTimelineModalBody() {
      const bodyEl = document.getElementById('timeline-modal-body');
      if (!bodyEl) return;
      const data = currentTimelineData;
      syncTimelineTabAria();
      if (!data || !data.ok) {
        bodyEl.innerHTML = '<div class="empty-state">' + escAttr(t('timelineLoadFailed', { detail: data?.error || t('unknownError') })) + '</div>';
        return;
      }

      if (currentTimelineTab === 'turns') {
        const turns = Array.isArray(data.turns) && data.turns.length > 0
          ? data.turns
          : (Array.isArray(data.calls) && data.calls.length > 0 ? [{ turnIndex: 1, preview: t('timelineRequestDetails'), calls: data.calls }] : []);
        if (turns.length === 0) {
          bodyEl.innerHTML = '<div class="empty-state">' + escAttr(t('timelineNoCalls')) + '</div>';
          return;
        }
        const deltaSum = data.contextDeltaSummary;
        const deltaHdr = (deltaSum && deltaSum.latestContextTokens != null)
          ? '<div class="timeline-turn-box" style="padding:8px 12px;font-size:12px;color:var(--text-muted)">' +
            t('timelineContextEvolution', {
              initial: escAttr(formatTokens(deltaSum.initialContextTokens)),
              latest: escAttr(formatTokens(deltaSum.latestContextTokens)),
              delta: fmtDeltaChip(deltaSum.netDeltaTokens)
            }) + '</div>'
          : '';
        const mbList = Array.isArray(data.modelBreakdown) ? data.modelBreakdown : [];
        const mbTot = data.sessionTokenTotals;
        const cliUsage = data.cliReportedUsage;
        const cliUsageHtml = cliUsage ? '<div class="timeline-turn-box">' + formatCliReportedUsage(cliUsage) + '</div>' : '';
        const mbHtml = mbList.length > 0
          ? '<div class="timeline-turn-box">' +
            '<div class="timeline-turn-hdr"><span>' + escAttr(cliUsage ? t('timelineModelSummaryWithCache') : t('timelineModelSummary')) + '</span><span>' + (mbTot ? (escAttr(t('timelineCallsCount', { count: mbTot.callCount })) + ' · ' + escAttr(formatTokens(mbTot.totalTokens)) + (mbTot.isConsistent ? ' · ' + escAttr(t('timelineConsistent')) : '')) : '') + '</span></div>' +
            mbList.map(m => '<div class="timeline-call-row"><span><b>' + escAttr(m.modelLabel || m.modelKey || t('unknownModel')) + '</b> (' + escAttr(t('timelineCallsCount', { count: m.callCount })) + ' · ' + (m.pct ?? 0) + '%)</span><span>In ' + escAttr(formatTokens(m.inputTokens)) + ' / Cache ' + escAttr(formatTokens(m.cacheReadTokens)) + ' / Out ' + escAttr(formatTokens(m.outputTokens)) + ' · ' + escAttr(t('timelineTotalShort')) + ' <b>' + escAttr(formatTokens(m.totalTokens)) + '</b></span></div>').join('') +
            '</div>'
          : '';
        bodyEl.innerHTML = cliUsageHtml + deltaHdr + mbHtml + turns.map(turn => {
          const rows = (turn.calls || []).map(c => {
            const modelName = escAttr(c.attributedModelLabel || c.modelLabel || (c.model && !/^unknown$/i.test(c.model) ? c.model : '') || t('unknownModel'));
            const speedVal = c.streamingTps ?? c.speedTokPerSec ?? c.tps;
            const speedTxt = speedVal != null ? (speedVal + ' tok/s') : '—';
            const durTxt = c.durationSec != null ? (c.durationSec + 's') : '—';
            const tsTxt = c.created_at ? escAttr(String(c.created_at).replace('T', ' ').slice(0, 19)) : '—';
            const dBadge = fmtDeltaChip(c.deltaFromPrevStep, Boolean(c.isMaxContextJump));
            return '<div class="timeline-call-row">' +
              '<span><b>' + modelName + '</b> (Step ' + (c.stepIndex ?? '?') + ') ' + dBadge + '</span>' +
              '<span>In ' + escAttr(formatTokens(c.inputTokens)) + ' / Cache ' + escAttr(formatTokens(c.cacheReadTokens)) + ' / Out ' + escAttr(formatTokens(c.outputTokens)) + '</span>' +
              '<span>' + escAttr(t('timelineDurationShort')) + ' ' + durTxt + ' · ' + speedTxt + ' · ' + tsTxt + '</span>' +
              '</div>';
          }).join('');
          const turnDelta = fmtDeltaChip(turn.deltaFromPrevTurn);
          return '<div class="timeline-turn-box">' +
            '<div class="timeline-turn-hdr"><span>' + escAttr(t('timelineTurnHeader', { turn: turn.turnIndex, preview: (turn.preview || '').slice(0, 48) })) + ' ' + turnDelta + '</span><span>' + escAttr(t('timelineCallsCount', { count: (turn.calls || []).length })) + '</span></div>' +
            rows +
            '</div>';
        }).join('');
        return;
      }

      if (currentTimelineTab === 'timing') {
        const tm = data.timingSummary;
        if (!tm || tm.activeWallSec <= 0) {
          bodyEl.innerHTML = '<div class="empty-state">' + escAttr(t('timelineNoTiming')) + '</div>';
          return;
        }
        bodyEl.innerHTML = '<div class="timeline-turn-box">' +
          '<div class="timeline-turn-hdr"><span>' + escAttr(t('timelineActiveWall', { sec: tm.activeWallSec })) + '</span><span>' + escAttr(t('timelineTimingCalls', { calls: tm.durationCount, tools: tm.toolExecCount })) + '</span></div>' +
          '<div class="timeline-call-row"><span>' + escAttr(t('timelineTtft', { count: tm.ttftCount })) + '</span><b>' + tm.totalTtftSec + 's (' + tm.ttftPct + '%)</b></div>' +
          '<div class="timeline-call-row"><span>' + escAttr(t('timelineStreaming', { count: tm.streamingCount })) + '</span><b>' + tm.totalStreamingSec + 's (' + tm.streamingPct + '%)</b></div>' +
          '<div class="timeline-call-row"><span>' + escAttr(t('timelineToolExec')) + (tm.toolExecEstimated ? escAttr(t('timelineToolEstimated')) : '') + '</span><b>' + tm.totalToolExecSec + 's (' + tm.toolExecPct + '%)</b></div>' +
          '</div>';
        return;
      }

      if (currentTimelineTab === 'files') {
        const files = Array.isArray(data.fileActivities) ? data.fileActivities : [];
        const fsSum = data.fileActivitySummary || {};
        if (files.length === 0) {
          bodyEl.innerHTML = '<div class="empty-state">' + escAttr(t('timelineNoFiles')) + '</div>';
          return;
        }
        bodyEl.innerHTML = '<div class="timeline-turn-box" style="font-size:12px;">' +
          t('timelineFilesSummary', {
            files: fsSum.uniqueFiles || files.length,
            read: fsSum.readCount || 0,
            write: fsSum.writeCount || 0,
            search: fsSum.searchCount || 0,
            added: fsSum.totalAddedLines || 0,
            removed: fsSum.totalRemovedLines || 0
          }) + '</div>' +
          files.slice(0, 80).map(f => {
            const ops = [
              f.readCount ? t('timelineFileRead', { n: f.readCount }) : '',
              f.writeCount ? t('timelineFileWrite', { n: f.writeCount }) : '',
              f.searchCount ? t('timelineFileSearch', { n: f.searchCount }) : ''
            ].filter(Boolean).join(' · ');
            const linesTxt = (f.addedLines || f.removedLines) ? (' · +' + f.addedLines + '/-' + f.removedLines + t('timelineLinesUnit')) : '';
            const turnTxt = Array.isArray(f.turnNumbers) && f.turnNumbers.length ? ('T' + f.turnNumbers.join(',')) : '';
            return '<div class="timeline-call-row"><span title="' + escAttr(f.path) + '"><b>' + escAttr(f.basename) + '</b> <span style="opacity:0.7">' + escAttr(f.path) + '</span></span><span>' + escAttr(ops + linesTxt + (turnTxt ? ' · ' + turnTxt : '')) + '</span></div>';
          }).join('');
        return;
      }

      if (currentTimelineTab === 'commands') {
        const cmds = Array.isArray(data.commandExecutions) ? data.commandExecutions : [];
        const cs = data.commandSummary || {};
        if (cmds.length === 0) {
          bodyEl.innerHTML = '<div class="empty-state">' + escAttr(t('timelineNoCommands')) + '</div>';
          return;
        }
        bodyEl.innerHTML = '<div class="timeline-turn-box" style="font-size:12px;">' +
          t('timelineCommandsSummary', {
            total: cs.totalCount || cmds.length,
            failed: cs.failedCount || 0,
            slow: cs.slowCount || 0,
            bg: cs.backgroundCount || 0
          }) + '</div>' +
          cmds.slice().reverse().slice(0, 80).map(c => {
            const flags = [
              c.status === 'failed' ? t('timelineCmdFailed') : '',
              c.isSlow ? t('timelineCmdSlow') : '',
              c.isBackground ? t('timelineCmdBg') : ''
            ].filter(Boolean).join('/');
            return '<div class="timeline-call-row"><span><b>[' + escAttr(c.program) + ']</b> <code>' + escAttr(c.command) + '</code></span><span>' + escAttr((flags ? flags + ' · ' : '') + (c.durationSec != null ? c.durationSec + 's · ' : '') + (c.turnNumber != null ? 'T' + c.turnNumber + ' ' : '') + 'S' + (c.stepIndex ?? '?')) + '</span></div>';
          }).join('');
        return;
      }

      if (currentTimelineTab === 'fleet') {
        const fleet = data.agentFleetSummary;
        if (!fleet || !fleet.mainAgent) {
          bodyEl.innerHTML = '<div class="empty-state">' + escAttr(t('timelineNoFleet')) + '</div>';
          return;
        }
        const m = fleet.mainAgent;
        const mainHtml = '<div class="timeline-turn-box"><div class="timeline-turn-hdr"><span>' + escAttr(t('timelineMainAgent', { models: (m.models || []).join(', ') || t('timelineDefaultLabel') })) + '</span><span>' + escAttr(t('timelineCallsCount', { count: m.callCount })) + ' · ' + escAttr(formatTokens(m.totalTokens)) + '</span></div></div>';
        const subHtml = (fleet.subagents || []).map(sa =>
          '<div class="timeline-turn-box"><div class="timeline-turn-hdr"><span>' + escAttr(t('timelineSubagent', { name: sa.type || sa.role || sa.childCid })) + (sa.confidence ? ' (' + escAttr(sa.confidence) + ')' : '') + '</span><span>' + escAttr(t('timelineCallsCount', { count: sa.callCount })) + ' · ' + escAttr(formatTokens(sa.totalTokens)) + '</span></div></div>'
        ).join('');
        const unlinkedHtml = fleet.unlinkedCount > 0 ? '<div class="timeline-turn-box" style="font-size:12px;">' + escAttr(t('timelineUnlinked', { count: fleet.unlinkedCount, tokens: formatTokens(fleet.unlinkedTotalTokens) })) + '</div>' : '';
        const collabList = Array.isArray(fleet.collaborationTimeline) ? fleet.collaborationTimeline : [];
        const collabHtml = collabList.length > 0
          ? '<div class="timeline-turn-box"><div class="timeline-turn-hdr"><span>' + escAttr(t('timelineCollabTitle')) + '</span><span>' + escAttr(t('timelineNodesCount', { count: collabList.length })) + '</span></div>' +
            collabList.slice(0, 40).map(ev => '<div class="timeline-call-row"><span>Step ' + (ev.stepIndex ?? '?') + ' · [' + escAttr(ev.role || ev.kind) + '] ' + escAttr(ev.detail || '') + '</span><span>' + escAttr(ev.modelLabel || '') + '</span></div>').join('') + '</div>'
          : '';
        const tasks = Array.isArray(fleet.taskEvents) ? fleet.taskEvents : [];
        const taskHtml = '<div class="timeline-turn-box"><div class="timeline-turn-hdr"><span>' + escAttr(t('timelineTasksTitle')) + '</span><span>' + escAttr(t('timelineTasksMeta', { count: tasks.length })) + '</span></div>' +
          (tasks.length > 0 ? tasks.slice(0, 30).map(te => '<div class="timeline-call-row"><span>Step ' + (te.stepIndex ?? '?') + ' · [' + escAttr(te.toolName) + '] ' + escAttr(te.summary || '') + '</span><span>' + escAttr(te.status || 'completed') + '</span></div>').join('') : '<div style="font-size:12px;color:var(--text-muted)">' + escAttr(t('timelineNoTasks')) + '</div>') +
          '</div>';
        bodyEl.innerHTML = '<div class="timeline-turn-box" style="font-size:12px;">' +
          t('timelineFleetSummary', {
            main: escAttr(formatTokens(fleet.mainOnlyTotalTokens)),
            combined: escAttr(formatTokens(fleet.fleetCombinedTotalTokens)),
            verified: escAttr(fleet.dedupVerified ? t('timelineYes') : t('timelineNo'))
          }) + '</div>' + mainHtml + subHtml + unlinkedHtml + collabHtml + taskHtml;
      }
    }

    function restoreFocus(el) {
      if (el && typeof el.focus === 'function') {
        try { el.focus(); } catch {}
      }
    }

    function showModalError(msg) {
      const alertEl = document.getElementById('modal-error-alert');
      if (!alertEl) return;
      if (!msg) {
        setElText(alertEl, '');
        alertEl.hidden = true;
        return;
      }
      setElText(alertEl, msg);
      alertEl.hidden = false;
    }

    function setContextModalPending(isPending, action) {
      modalPending = isPending;
      const saveBtn = document.getElementById('modal-btn-save');
      const clearBtn = document.getElementById('modal-btn-clear');
      const cancelBtn = document.getElementById('modal-btn-cancel');
      const card = document.getElementById('context-modal-card');
      if (saveBtn) {
        saveBtn.disabled = isPending;
        setElText(saveBtn, isPending && action === 'save' ? t('modalBtnSaving') : t('modalBtnSave'));
      }
      if (clearBtn) {
        clearBtn.disabled = isPending;
        setElText(clearBtn, isPending && action === 'clear' ? t('modalBtnClearing') : t('modalBtnClear'));
      }
      if (cancelBtn) {
        cancelBtn.disabled = isPending;
      }
      if (card && typeof card.setAttribute === 'function') {
        card.setAttribute('aria-busy', isPending ? 'true' : 'false');
      }
    }

    function closeTimelineModal() {
      timelineRequestSeq += 1;
      const modal = document.getElementById('timeline-modal');
      if (modal) {
        modal.classList.remove('open');
        if (typeof modal.setAttribute === 'function') modal.setAttribute('aria-hidden', 'true');
      }
      const prev = lastTimelineTriggerEl;
      lastTimelineTriggerEl = null;
      restoreFocus(prev);
    }

    function closeContextModal() {
      if (modalPending) return;
      const modal = document.getElementById('context-modal');
      if (modal) {
        modal.classList.remove('open');
        if (typeof modal.setAttribute === 'function') modal.setAttribute('aria-hidden', 'true');
      }
      showModalError('');
      const prev = lastContextTriggerEl;
      lastContextTriggerEl = null;
      restoreFocus(prev);
    }

    async function openTimelineModal(sessionId, shortId, cwd, src, triggerEl) {
      lastTimelineTriggerEl = triggerEl || document.activeElement || null;
      const reqSeq = ++timelineRequestSeq;
      setElText(document.getElementById('timeline-modal-title'), t('timelineTitleFor', { id: shortId || sessionId }));
      setElText(
        document.getElementById('timeline-modal-meta'),
        (cwd ? t('timelineMetaCwd', { cwd }) : '') +
        t('timelineMetaSession', { id: sessionId }) +
        (src ? t('timelineMetaSource', { source: src }) : '')
      );
      const bodyEl = document.getElementById('timeline-modal-body');
      if (bodyEl) bodyEl.innerHTML = '<div class="empty-state">' + escAttr(t('timelineLoading')) + '</div>';
      currentTimelineData = null;
      currentTimelineTab = 'turns';
      syncTimelineTabAria();
      const modal = document.getElementById('timeline-modal');
      if (modal) {
        modal.classList.add('open');
        if (typeof modal.setAttribute === 'function') modal.setAttribute('aria-hidden', 'false');
      }
      const firstTab = document.querySelector('#timeline-modal-tabs .modal-tab-btn[data-tab="turns"]');
      restoreFocus(firstTab || document.getElementById('timeline-modal-card'));

      const qs = 'sessionId=' + encodeURIComponent(sessionId) + (src ? ('&source=' + encodeURIComponent(src)) : '');
      const data = await fetchApi('/api/session-timeline?' + qs);
      if (reqSeq !== timelineRequestSeq) return;
      if (!document.getElementById('timeline-modal')?.classList.contains('open')) return;
      currentTimelineData = data;
      renderTimelineModalBody();
    }

    function openContextModal(modelId, modelLabel, currentLimit, triggerEl) {
      lastContextTriggerEl = triggerEl || document.activeElement || null;
      setElText(document.getElementById('modal-model-title'), t('modalContextTitleFor', { model: modelLabel || modelId || t('unknownModel') }));
      const modelIdEl = document.getElementById('modal-model-id');
      if (modelIdEl) modelIdEl.value = modelId;
      const limitEl = document.getElementById('modal-limit-input');
      if (limitEl) limitEl.value = currentLimit || 128000;
      showModalError('');
      setContextModalPending(false, null);
      const modal = document.getElementById('context-modal');
      if (modal) {
        modal.classList.add('open');
        if (typeof modal.setAttribute === 'function') modal.setAttribute('aria-hidden', 'false');
      }
      restoreFocus(document.getElementById('modal-mode-select') || document.getElementById('context-modal-card'));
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
          btn.dataset.source || '',
          btn
        );
      } else if (action === 'copy-share') {
        const shareUrl = btn.dataset.shareUrl || '';
        return copyTextFallback(shareUrl).then((copied) => {
          showToast(t(copied ? 'toastLinkCopied' : 'toastLinkCopyFailed'), copied ? 'success' : 'error');
          return copied;
        });
      } else if (action === 'open-context') {
        const lim = Number(btn.dataset.contextLimit);
        openContextModal(
          btn.dataset.modelId || '',
          btn.dataset.modelLabel || '',
          Number.isFinite(lim) && lim > 0 ? lim : 128000,
          btn
        );
      } else if (action === 'refresh-target') {
        loadTargetedSession();
      } else if (action === 'clear-target') {
        clearTargetedSession();
      } else if (action === 'retry-sync') {
        runLoadCycle();
      } else if (action === 'dismiss-toast') {
        dismissToast();
      }
    }

    document.getElementById('session-container')?.addEventListener('click', handleDelegatedActionClick);
    document.getElementById('targeted-session-host')?.addEventListener('click', handleDelegatedActionClick);
    document.getElementById('session-sync-banner')?.addEventListener('click', handleDelegatedActionClick);
    document.getElementById('toast-region')?.addEventListener('click', handleDelegatedActionClick);

    document.getElementById('context-modal')?.addEventListener('click', (e) => {
      if (e.target && e.target.id === 'context-modal') closeContextModal();
    });
    document.getElementById('timeline-modal')?.addEventListener('click', (e) => {
      if (e.target && e.target.id === 'timeline-modal') closeTimelineModal();
    });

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

    const timelineTabBtns = Array.from(document.querySelectorAll('#timeline-modal-tabs .modal-tab-btn'));
    timelineTabBtns.forEach((btn, idx) => {
      btn.addEventListener('click', () => {
        currentTimelineTab = btn.getAttribute('data-tab') || 'turns';
        renderTimelineModalBody();
      });
      btn.addEventListener('keydown', (e) => {
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft' && e.key !== 'Home' && e.key !== 'End') return;
        e.preventDefault();
        let nextIdx = idx;
        if (e.key === 'ArrowRight') nextIdx = (idx + 1) % timelineTabBtns.length;
        else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + timelineTabBtns.length) % timelineTabBtns.length;
        else if (e.key === 'Home') nextIdx = 0;
        else if (e.key === 'End') nextIdx = timelineTabBtns.length - 1;
        const target = timelineTabBtns[nextIdx];
        if (target) {
          currentTimelineTab = target.getAttribute('data-tab') || 'turns';
          renderTimelineModalBody();
          restoreFocus(target);
        }
      });
    });

    document.getElementById('timeline-btn-close').onclick = closeTimelineModal;
    document.getElementById('modal-btn-cancel').onclick = closeContextModal;

    document.getElementById('modal-preset-select').onchange = (e) => {
      if (e.target.value !== 'custom') {
        document.getElementById('modal-limit-input').value = e.target.value;
      }
    };

    async function submitContextMutation(payload, actionType) {
      showModalError('');
      setContextModalPending(true, actionType);
      try {
        const response = await fetch('/api/context-set', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-CLI-UI-CSRF-Token': CLI_UI_CSRF_TOKEN
          },
          body: JSON.stringify(payload)
        });
        let data = null;
        try {
          data = await response.json();
        } catch {}
        if (response && response.ok === false) {
          const detail = (data && data.error) || t('httpErrorDetail', { status: response.status || 'Error' });
          showModalError(t(actionType === 'clear' ? 'modalErrClearFailed' : 'modalErrSaveFailed', { detail }));
          return false;
        }
        if (data && data.ok) {
          setContextModalPending(false, null);
          closeContextModal();
          if (actionType === 'clear') {
            showToast(t('toastCleared'), 'success');
          } else {
            const timing = data.effectiveTiming?.explanation || t('toastTimingFallback');
            const toastMsg = payload.mode === 'fixed' && payload.limitTokens
              ? t('toastSaved', { limit: formatTokens(payload.limitTokens), timing })
              : t('toastSavedDefault', { timing });
            showToast(toastMsg, 'success');
          }
          runLoadCycle();
          return true;
        }
        const detail = (data && data.error) || t('unknownError');
        showModalError(t(actionType === 'clear' ? 'modalErrClearFailed' : 'modalErrSaveFailed', { detail }));
        return false;
      } catch (err) {
        const detail = (err && err.message) || t('networkErrorDetail');
        showModalError(t(actionType === 'clear' ? 'modalErrClearFailed' : 'modalErrSaveFailed', { detail }));
        return false;
      } finally {
        if (modalPending) setContextModalPending(false, null);
      }
    }

    document.getElementById('modal-btn-save').onclick = async () => {
      if (modalPending) return;
      const modelId = (document.getElementById('modal-model-id')?.value || '').trim();
      const mode = document.getElementById('modal-mode-select')?.value || 'fixed';
      const limit = Number(document.getElementById('modal-limit-input')?.value);
      if (!modelId) {
        showModalError(t('modalErrNoModel'));
        return;
      }
      if (mode === 'fixed' && (!Number.isFinite(limit) || !(limit > 0) || !Number.isInteger(limit))) {
        showModalError(t('modalErrInvalidLimit'));
        return;
      }
      await submitContextMutation({ model: modelId, mode, limitTokens: limit, syncCliSettings: false }, 'save');
    };

    document.getElementById('modal-btn-clear').onclick = async () => {
      if (modalPending) return;
      const modelId = (document.getElementById('modal-model-id')?.value || '').trim();
      if (!modelId) {
        showModalError(t('modalErrNoModel'));
        return;
      }
      await submitContextMutation({ model: modelId, clear: true, syncCliSettings: false }, 'clear');
    };

    async function switchLanguage(nextLang) {
      if (!nextLang) return;
      const res = await fetchApi('/api/i18n?lang=' + encodeURIComponent(nextLang));
      if (!res || !res.ok || !res.messages) return;
      currentLang = res.lang || nextLang;
      I18N = res.messages;
      if (typeof document.documentElement?.setAttribute === 'function') {
        document.documentElement.setAttribute('lang', currentLang);
        document.documentElement.setAttribute('dir', res.dir || 'ltr');
      }
      try { localStorage.setItem('ag_cli_ui_lang', currentLang); } catch {}
      try {
        const nextUrl = new URL(window.location.href);
        nextUrl.searchParams.set('lang', currentLang);
        window.history.replaceState({}, '', nextUrl.toString());
      } catch {}
      applyStaticTranslations();
    }

    document.getElementById('lang-select')?.addEventListener('change', (e) => {
      switchLanguage(e.target.value);
    });

    const syncIndicatorEl = document.getElementById('auto-refresh-indicator');
    if (syncIndicatorEl) {
      syncIndicatorEl.onclick = () => runLoadCycle();
    }

    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('offline', () => {
        if (!sessionsError) {
          sessionsError = { ok: false, networkError: true, status: 0, error: t('networkErrorDetail') };
        }
        updateSyncIndicator();
        renderSyncErrorBanner();
      });
      window.addEventListener('online', () => {
        runLoadCycle();
      });
    }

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

        if (pathname === '/api/i18n') {
          const requestedLang = reqUrl.searchParams.get('lang');
          const resolved = requestedLang
            ? normalizeCliUiLanguage(requestedLang)
            : resolveCliUiLanguage({ lang: options.lang, stateDir, useModulesConfig: true });
          const bundle = getCliUiMessages(resolved);
          res.writeHead(200, {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store'
          });
          res.end(JSON.stringify({ ok: true, ...bundle }));
          return;
        }

        if (pathname === '/' || pathname === '/index.html') {
          const lang = resolveCliUiLanguage({
            lang: reqUrl.searchParams.get('lang') || options.lang,
            stateDir,
            useModulesConfig: true
          });
          res.writeHead(200, {
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'no-store'
          });
          res.end(renderDashboardHtml({ csrfToken, lang }));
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
  CLI_UI_LANGUAGES,
  normalizeCliUiLanguage,
  resolveCliUiLanguage,
  getCliUiMessages,
  renderDashboardHtml,
  openUrlInDefaultBrowser,
  startCliUiServer
};
