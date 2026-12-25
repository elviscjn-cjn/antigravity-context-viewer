'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const net = require('node:net');
const crypto = require('node:crypto');
const {
  isUncPath,
  normalizeWinPathForCompare,
  sameLocalPath,
  resolveLocalPathSafe,
  parseLocalFileTarget,
  probeLocalHtmlRisk
} = require('./meter-file-reveal');

const MAX_EDIT_FILE_BYTES = 1024 * 1024;
const MAX_READ_PREVIEW_BYTES = 2 * 1024 * 1024;
const BINARY_SNIFF_BYTES = 8 * 1024;
const MAX_HTML_PREVIEW_TICKETS = 16;
const HTML_PREVIEW_TICKET_TTL_MS = 30 * 60 * 1000;
const HTML_PREVIEW_IDLE_CLOSE_DELAY_MS = 1500;
const SENSITIVE_DIR_SEGMENTS = new Set(['.ssh', '.aws', '.gnupg', '.kube', '.azure']);
const SENSITIVE_EXACT_FILENAMES = new Set([
  '.env',
  '.npmrc',
  '.netrc',
  '_netrc',
  '.pypirc',
  '.git-credentials',
  '.pgpass',
  '.my.cnf',
  '.htpasswd',
  '.vault-token',
  '.dockercfg',
  '.s3cfg',
  '.boto',
  'id_rsa',
  'id_ed25519',
  'id_ecdsa',
  'id_dsa',
  '.live-session.json',
  '.cli-ui-server.json',
  'remote-control-instances.json',
  '.claude.json',
  '.credentials.json',
  'credentials.json',
  'oauth_creds.json',
  'google_accounts.json',
  'config-sync-settings.json',
  'application_default_credentials.json',
  'accounts_v1.json',
  'config_sync_v1.json',
  'custom_plan_v1.json',
  'key4.db',
  'logins.json'
]);
const SENSITIVE_PRIVATE_KEY_NAME_RE = /^id_(?:rsa|ed25519|ecdsa|dsa)(?:\.(?!pub$).+)?$/i;
const SENSITIVE_FILE_EXT_RE = /\.(?:pem|key|p12|pfx|ppk|jks|keystore|kdbx|ovpn)$/i;
const SENSITIVE_ACV_CREDENTIAL_JSON_RE = /^(?:\.live-session|\.cli-ui-server|remote-control-instances|accounts_v1|config_sync_v1|custom_plan_v1|config-sync-settings|oauth_creds|google_accounts|application_default_credentials|\.claude|\.credentials|credentials)\.json(?:\..+)?$/i;
const SENSITIVE_GH_HOSTS_NAME_RE = /^hosts\.ya?ml(?:\..+)?$/i;
const SENSITIVE_OAUTH_TOKEN_NAME_RE = /oauth[-_]?token/i;
const SENSITIVE_VSCDB_NAME_RE = /^state\.vscdb(?:$|[.-])/i;
const SENSITIVE_BROWSER_STORE_NAME_RE = /^(?:cookies|login data|login data for account|web data)(?:-(?:journal|wal|shm))?$|^cookies\.sqlite(?:-(?:journal|wal|shm))?$/i;
const TRANSIENT_RENAME_ERROR_CODES = new Set(['EPERM', 'EBUSY', 'EACCES']);
const RENAME_RETRY_DELAYS_MS = [15, 30, 60, 100, 150];
const ATOMIC_SLEEP_BUF = typeof SharedArrayBuffer === 'function' ? new Int32Array(new SharedArrayBuffer(4)) : null;

function sleepSyncBrief(ms) {
  const delay = Math.max(1, Math.min(500, Math.floor(Number(ms) || 15)));
  if (ATOMIC_SLEEP_BUF && typeof Atomics?.wait === 'function') {
    try {
      Atomics.wait(ATOMIC_SLEEP_BUF, 0, 0, delay);
      return;
    } catch { }
  }
  const end = Date.now() + delay;
  while (Date.now() < end) { }
}

function renameWithTransientRetrySync(srcPath, destPath, options = {}) {
  const fsImpl = options.fsImpl || fs;
  const renameFn = typeof options.renameSync === 'function' ? options.renameSync : fsImpl.renameSync.bind(fsImpl);
  const sleepFn = typeof options.sleepSync === 'function' ? options.sleepSync : sleepSyncBrief;
  const maxRetries = Math.max(0, Math.min(8, Number.isInteger(options.maxRetries) ? options.maxRetries : RENAME_RETRY_DELAYS_MS.length));
  const retryDelays = Array.isArray(options.retryDelaysMs) && options.retryDelaysMs.length
    ? options.retryDelaysMs
    : RENAME_RETRY_DELAYS_MS;
  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    try {
      renameFn(srcPath, destPath);
      return { ok: true, attempts: attempt + 1 };
    } catch (err) {
      const code = String(err?.code || '').toUpperCase();
      if (!TRANSIENT_RENAME_ERROR_CODES.has(code) || attempt >= maxRetries) {
        throw err;
      }
      sleepFn(retryDelays[attempt] || retryDelays[retryDelays.length - 1] || 150);
    }
  }
}
const HTML_PREVIEW_MIME = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.cjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.bmp': 'image/bmp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.ogv': 'video/ogg',
  '.ogg': 'audio/ogg',
  '.oga': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.flac': 'audio/flac',
  '.wav': 'audio/wav',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.map': 'application/json; charset=utf-8'
});
const WINDOWS_RESERVED_NAME_RE = /^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i;
const ILLEGAL_NAME_CHARS_RE = /[<>:"/\\|?*\x00-\x1f\x7f]/;

let htmlPreviewServer = null;
let htmlPreviewPort = 0;
let htmlPreviewServerPromise = null;
let htmlPreviewReapTimer = null;
let htmlPreviewIdleCloseTimer = null;
let htmlPreviewActiveRequests = 0;
let htmlPreviewPendingTicketCreations = 0;
const htmlPreviewTickets = new Map();

function isSensitiveLocalPath(targetPath, platform = process.platform) {
  if (typeof targetPath !== 'string' || !targetPath.trim()) return false;
  const norm = normalizeWinPathForCompare(targetPath, platform);
  if (!norm) return false;
  const segments = norm.split(/[\\/]+/).filter(Boolean);
  if (!segments.length) return false;
  const lowerSegments = segments.map((s) => s.toLowerCase());
  const dirSegments = lowerSegments.slice(0, -1);
  for (let i = 0; i < dirSegments.length; i++) {
    const seg = dirSegments[i];
    if (SENSITIVE_DIR_SEGMENTS.has(seg)) return true;
    if (seg === '.config' && (lowerSegments[i + 1] === 'gcloud' || lowerSegments[i + 1] === 'gh')) return true;
    if (seg === 'antigravity-cli' && lowerSegments[i + 1] === 'profiles') return true;
    if ((seg === 'gh' || seg === 'github cli') && SENSITIVE_GH_HOSTS_NAME_RE.test(lowerSegments[i + 1] || '')) return true;
  }
  const baseName = lowerSegments[lowerSegments.length - 1];
  if (SENSITIVE_DIR_SEGMENTS.has(baseName)) return true;
  if (SENSITIVE_EXACT_FILENAMES.has(baseName)) return true;
  if (baseName.startsWith('.env.')) return true;
  if (SENSITIVE_PRIVATE_KEY_NAME_RE.test(baseName)) return true;
  if (SENSITIVE_FILE_EXT_RE.test(baseName)) return true;
  if (SENSITIVE_ACV_CREDENTIAL_JSON_RE.test(baseName)) return true;
  if (SENSITIVE_OAUTH_TOKEN_NAME_RE.test(baseName)) return true;
  if (SENSITIVE_VSCDB_NAME_RE.test(baseName)) return true;
  if (SENSITIVE_BROWSER_STORE_NAME_RE.test(baseName)) return true;
  if (baseName === 'config.json' && dirSegments.includes('.docker')) return true;
  return false;
}

function resolveOutsideReadOnlyFileSafe(rawPath, options = {}) {
  const fsImpl = options.fsImpl || fs;
  const platform = options.platform || process.platform;
  const literalPath = !/^file:/i.test(String(rawPath || ''));
  const parsed = parseLocalFileTarget(rawPath, { platform, literalPath });
  if (parsed.ok && !parsed.isUnc && isSensitiveLocalPath(parsed.localPath, platform)) {
    return { ok: false, errorCode: 'sensitive_path_blocked' };
  }
  const localCheck = resolveLocalPathSafe(rawPath, {
    fsImpl,
    platform,
    mustExist: true,
    allowAncestorJunction: true,
    allowLeafSymlink: false,
    requireDirectory: false,
    literalPath
  });
  if (!localCheck.ok) {
    return { ok: false, errorCode: localCheck.errorCode || 'path_not_found' };
  }
  if (isSensitiveLocalPath(localCheck.inputPath, platform) || isSensitiveLocalPath(localCheck.realPath, platform)) {
    return { ok: false, errorCode: 'sensitive_path_blocked' };
  }
  const localStat = localCheck.stat || fsImpl.statSync(localCheck.realPath);
  if (!localStat?.isFile?.()) {
    return { ok: false, errorCode: 'not_a_file' };
  }
  return { ok: true, realPath: localCheck.realPath, stat: localStat };
}

function detectUtf16BomEncoding(buf, byteLen = buf ? buf.length : 0) {
  if (!Buffer.isBuffer(buf) || byteLen < 2) return '';
  if (buf[0] === 0xff && buf[1] === 0xfe) {
    if (byteLen >= 4 && buf[2] === 0x00 && buf[3] === 0x00) return '';
    return 'utf-16le';
  }
  if (buf[0] === 0xfe && buf[1] === 0xff) {
    return 'utf-16be';
  }
  return '';
}

function sliceUtf16SafePayloadBuffer(payloadBuf, encoding, truncated) {
  if (!Buffer.isBuffer(payloadBuf) || payloadBuf.length === 0) return Buffer.alloc(0);
  const evenLen = payloadBuf.length & ~1;
  if (evenLen === 0) return Buffer.alloc(0);
  let safeSlice = evenLen === payloadBuf.length ? payloadBuf : payloadBuf.subarray(0, evenLen);
  if (truncated && safeSlice.length >= 2) {
    const b0 = safeSlice[safeSlice.length - 2];
    const b1 = safeSlice[safeSlice.length - 1];
    const lastUnit = encoding === 'utf-16le' ? (b0 | (b1 << 8)) : ((b0 << 8) | b1);
    if (lastUnit >= 0xd800 && lastUnit <= 0xdbff) {
      safeSlice = safeSlice.subarray(0, safeSlice.length - 2);
    }
  }
  return safeSlice;
}

function inspectAndDecodeWorkspaceTextBuffer(buf, bytesRead, truncated) {
  const rawSlice = buf.subarray(0, bytesRead);
  const utf16Encoding = detectUtf16BomEncoding(rawSlice, bytesRead);
  if (utf16Encoding) {
    if (!truncated && (bytesRead % 2 !== 0)) {
      return { isBinary: true, content: '', encoding: '' };
    }
    const sniffEnd = Math.min(bytesRead, BINARY_SNIFF_BYTES) & ~1;
    for (let i = 2; i + 1 < sniffEnd; i += 2) {
      if (rawSlice[i] === 0 && rawSlice[i + 1] === 0) {
        return { isBinary: true, content: '', encoding: '' };
      }
    }
    const payload = sliceUtf16SafePayloadBuffer(rawSlice.subarray(2), utf16Encoding, truncated);
    const decoder = new TextDecoder(utf16Encoding, { ignoreBOM: true });
    return {
      isBinary: false,
      content: decoder.decode(payload),
      encoding: utf16Encoding
    };
  }
  const sniffEnd = Math.min(bytesRead, BINARY_SNIFF_BYTES);
  for (let i = 0; i < sniffEnd; i++) {
    if (rawSlice[i] === 0) {
      return { isBinary: true, content: '', encoding: '' };
    }
  }
  const contentBuf = truncated ? sliceUtf8SafeBuffer(rawSlice) : rawSlice;
  return {
    isBinary: false,
    content: contentBuf.toString('utf8'),
    encoding: 'utf-8'
  };
}

function decodeHtmlSampleSlice(sampleBuf, utf16Encoding = '') {
  if (!Buffer.isBuffer(sampleBuf) || sampleBuf.length === 0) return '';
  const enc = utf16Encoding || detectUtf16BomEncoding(sampleBuf, sampleBuf.length);
  if (enc) {
    const hasBomPrefix = (enc === 'utf-16le' && sampleBuf.length >= 2 && sampleBuf[0] === 0xff && sampleBuf[1] === 0xfe)
      || (enc === 'utf-16be' && sampleBuf.length >= 2 && sampleBuf[0] === 0xfe && sampleBuf[1] === 0xff);
    const body = hasBomPrefix ? sampleBuf.subarray(2) : sampleBuf;
    const safeBody = sliceUtf16SafePayloadBuffer(body, enc, true);
    return new TextDecoder(enc, { ignoreBOM: true }).decode(safeBody);
  }
  return sampleBuf.toString('utf8');
}

function detectHtmlSpaShellFromFd(fd, sizeBytes, fsImpl = fs, preReadHeadBuf = null) {
  try {
    const sampleSize = Math.min(sizeBytes, 32 * 1024);
    let headRaw = null;
    if (Buffer.isBuffer(preReadHeadBuf) && preReadHeadBuf.length >= sampleSize) {
      headRaw = preReadHeadBuf.subarray(0, sampleSize);
    } else {
      const headBuf = Buffer.alloc(sampleSize);
      const headRead = sampleSize > 0 ? fsImpl.readSync(fd, headBuf, 0, sampleSize, 0) : 0;
      headRaw = headBuf.subarray(0, headRead);
    }
    const detectedEnc = detectUtf16BomEncoding(headRaw, headRaw.length);
    const headText = decodeHtmlSampleSlice(headRaw, detectedEnc);
    let tailText = '';
    if (sizeBytes > sampleSize) {
      let tailLen = Math.min(32 * 1024, sizeBytes - sampleSize);
      if (detectedEnc && ((sizeBytes - tailLen) % 2 !== 0)) {
        tailLen = Math.max(0, tailLen - 1);
      }
      if (tailLen > 0) {
        let tailRaw = null;
        if (Buffer.isBuffer(preReadHeadBuf) && preReadHeadBuf.length >= sizeBytes) {
          tailRaw = preReadHeadBuf.subarray(sizeBytes - tailLen, sizeBytes);
        } else {
          const tailBuf = Buffer.alloc(tailLen);
          const tailRead = fsImpl.readSync(fd, tailBuf, 0, tailLen, sizeBytes - tailLen);
          tailRaw = tailBuf.subarray(0, tailRead);
        }
        tailText = decodeHtmlSampleSlice(tailRaw, detectedEnc);
      }
    }
    const combined = `${headText}\n${tailText}`;
    const hasScript = /<script\b/i.test(combined);
    if (!hasScript) return false;
    if (/<script\b[^>]*\btype\s*=\s*["']?module["']?/i.test(combined)) return true;
    if (/<(?:div|main|section)\b[^>]*\bid\s*=\s*["'](?:root|app|__next|__nuxt|svelte)["'][^>]*>\s*<\/(?:div|main|section)>/i.test(combined)) {
      return true;
    }
    if (sizeBytes > 512 * 1024 && hasScript) {
      const bodyMatch = combined.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i);
      if (!bodyMatch) return true;
      const stripped = bodyMatch[1]
        .replace(/<script\b[\s\S]*?<\/script>/gi, '')
        .replace(/<style\b[\s\S]*?<\/style>/gi, '')
        .replace(/<noscript\b[\s\S]*?<\/noscript>/gi, '')
        .replace(/<[^>]+>/g, '')
        .trim();
      if (stripped.length < 40) return true;
    }
    return false;
  } catch {
    return false;
  }
}

let htmlPreviewCloseDeferredUntilIdle = false;

function clearHtmlPreviewTimers() {
  htmlPreviewCloseDeferredUntilIdle = false;
  if (htmlPreviewReapTimer) {
    clearTimeout(htmlPreviewReapTimer);
    htmlPreviewReapTimer = null;
  }
  if (htmlPreviewIdleCloseTimer) {
    clearTimeout(htmlPreviewIdleCloseTimer);
    htmlPreviewIdleCloseTimer = null;
  }
}

function closeHtmlPreviewServerIfIdle() {
  if (
    htmlPreviewTickets.size > 0
    || htmlPreviewActiveRequests > 0
    || htmlPreviewServerPromise
    || htmlPreviewPendingTicketCreations > 0
  ) {
    return false;
  }
  if (!htmlPreviewServer) {
    clearHtmlPreviewTimers();
    htmlPreviewPort = 0;
    return false;
  }
  clearHtmlPreviewTimers();
  const srv = htmlPreviewServer;
  htmlPreviewServer = null;
  htmlPreviewPort = 0;
  try { srv.closeAllConnections?.(); } catch { }
  try { srv.close(); } catch { }
  return true;
}

function scheduleHtmlPreviewIdleClose(delayMs = HTML_PREVIEW_IDLE_CLOSE_DELAY_MS) {
  if (htmlPreviewIdleCloseTimer) {
    clearTimeout(htmlPreviewIdleCloseTimer);
    htmlPreviewIdleCloseTimer = null;
  }
  if (!htmlPreviewServer || htmlPreviewTickets.size > 0) return;
  const safeDelay = Math.max(0, Number(delayMs) || 0);
  htmlPreviewIdleCloseTimer = setTimeout(() => {
    htmlPreviewIdleCloseTimer = null;
    pruneHtmlPreviewTickets(Date.now(), { deferServerClose: true });
    if (!closeHtmlPreviewServerIfIdle() && htmlPreviewServer && htmlPreviewTickets.size === 0 && htmlPreviewActiveRequests > 0) {
      htmlPreviewCloseDeferredUntilIdle = true;
    }
  }, safeDelay);
  try { htmlPreviewIdleCloseTimer.unref(); } catch { }
}

function scheduleHtmlPreviewReapTimer(now = Date.now()) {
  if (htmlPreviewReapTimer) {
    clearTimeout(htmlPreviewReapTimer);
    htmlPreviewReapTimer = null;
  }
  if (htmlPreviewTickets.size === 0) return;
  let earliestExpiry = Infinity;
  for (const rec of htmlPreviewTickets.values()) {
    const ttl = Number(rec?.ttlMs) > 0 ? Number(rec.ttlMs) : HTML_PREVIEW_TICKET_TTL_MS;
    const exp = (rec?.lastUsedAt || rec?.createdAt || now) + ttl;
    if (exp < earliestExpiry) earliestExpiry = exp;
  }
  if (!Number.isFinite(earliestExpiry)) return;
  const delayMs = Math.max(10, earliestExpiry - now + 5);
  htmlPreviewReapTimer = setTimeout(() => {
    htmlPreviewReapTimer = null;
    pruneHtmlPreviewTickets(Date.now());
  }, delayMs);
  try { htmlPreviewReapTimer.unref(); } catch { }
}

function pruneHtmlPreviewTickets(now = Date.now(), { deferServerClose = false } = {}) {
  let expiredCount = 0;
  for (const [tok, rec] of htmlPreviewTickets.entries()) {
    const ttl = Number(rec?.ttlMs) > 0 ? Number(rec.ttlMs) : HTML_PREVIEW_TICKET_TTL_MS;
    if (!rec || (now - (rec.lastUsedAt || rec.createdAt || 0)) > ttl) {
      htmlPreviewTickets.delete(tok);
      expiredCount += 1;
    }
  }
  while (htmlPreviewTickets.size > MAX_HTML_PREVIEW_TICKETS) {
    const oldestKey = htmlPreviewTickets.keys().next().value;
    if (oldestKey === undefined) break;
    htmlPreviewTickets.delete(oldestKey);
  }
  if (htmlPreviewTickets.size === 0) {
    if (htmlPreviewReapTimer) {
      clearTimeout(htmlPreviewReapTimer);
      htmlPreviewReapTimer = null;
    }
    if (expiredCount > 0 && !deferServerClose) {
      closeHtmlPreviewServerIfIdle();
    }
  } else {
    scheduleHtmlPreviewReapTimer(now);
  }
  return expiredCount;
}

function lookupHtmlPreviewTicketSafe(candidateToken, { deferServerClose = false } = {}) {
  if (typeof candidateToken !== 'string' || !/^[a-f0-9]{32,64}$/i.test(candidateToken)) return null;
  pruneHtmlPreviewTickets(Date.now(), { deferServerClose });
  const candBuf = Buffer.from(candidateToken, 'utf8');
  for (const [tok, rec] of htmlPreviewTickets.entries()) {
    const tokBuf = Buffer.from(tok, 'utf8');
    if (tokBuf.length === candBuf.length && crypto.timingSafeEqual(tokBuf, candBuf)) {
      htmlPreviewTickets.delete(tok);
      rec.lastUsedAt = Date.now();
      htmlPreviewTickets.set(tok, rec);
      scheduleHtmlPreviewReapTimer(rec.lastUsedAt);
      return rec;
    }
  }
  return null;
}

function buildLoopbackHtmlPreviewCsp(allowScripts) {
  if (allowScripts) {
    return "default-src 'self' data: blob:; style-src 'self' 'unsafe-inline' data: blob:; img-src 'self' data: blob:; media-src 'self' data: blob:; font-src 'self' data: blob:; script-src 'self' 'unsafe-inline' 'unsafe-eval' blob: data:; worker-src 'self' blob:; connect-src 'self' data: blob:; form-action 'none'; base-uri 'self';";
  }
  return "default-src 'self' data: blob:; style-src 'self' 'unsafe-inline' data: blob:; img-src 'self' data: blob:; media-src 'self' data: blob:; font-src 'self' data: blob:; object-src 'none'; script-src 'none'; connect-src 'none'; form-action 'none'; base-uri 'self';";
}

function isLoopbackAddress(rawAddr) {
  if (typeof rawAddr !== 'string') return false;
  const addr = rawAddr.trim().toLowerCase();
  if (!addr) return false;
  if (net.isIPv4(addr)) {
    return addr.startsWith('127.');
  }
  if (!net.isIPv6(addr)) return false;
  if (addr === '::1') return true;
  const mappedV4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(addr);
  if (mappedV4) {
    return net.isIPv4(mappedV4[1]) && mappedV4[1].startsWith('127.');
  }
  const mappedHex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(addr);
  if (mappedHex) {
    const hi = parseInt(mappedHex[1], 16);
    return ((hi >> 8) & 0xff) === 127;
  }
  const parts = addr.split('::');
  if (parts.length > 2) return false;
  const left = parts[0] ? parts[0].split(':') : [];
  const right = parts.length === 2 && parts[1] ? parts[1].split(':') : [];
  const missing = parts.length === 2 ? 8 - (left.length + right.length) : 0;
  if (missing < 0 || left.length + right.length + missing !== 8) return false;
  const full = [...left, ...Array(missing).fill('0'), ...right];
  if (full.some((seg) => !/^[0-9a-f]{1,4}$/.test(seg))) return false;
  const nums = full.map((seg) => parseInt(seg, 16));
  if (nums[0] === 0 && nums[1] === 0 && nums[2] === 0 && nums[3] === 0 && nums[4] === 0 && nums[5] === 0 && nums[6] === 0 && nums[7] === 1) {
    return true;
  }
  if (nums[0] === 0 && nums[1] === 0 && nums[2] === 0 && nums[3] === 0 && nums[4] === 0 && nums[5] === 0xffff) {
    return ((nums[6] >> 8) & 0xff) === 127;
  }
  return false;
}

function isAllowedLoopbackHostHeader(rawHost, expectedPort = 0) {
  if (typeof rawHost !== 'string') return false;
  const host = rawHost.trim().toLowerCase();
  if (!host || /[\s/\\@#?]/.test(host)) return false;
  let hostPart = '';
  let portPart = '';
  if (host.startsWith('[')) {
    const closeIdx = host.indexOf(']');
    if (closeIdx <= 1) return false;
    hostPart = host.slice(0, closeIdx + 1);
    const rest = host.slice(closeIdx + 1);
    if (rest) {
      if (!rest.startsWith(':')) return false;
      portPart = rest.slice(1);
    }
  } else {
    const colonIdx = host.indexOf(':');
    if (colonIdx >= 0) {
      if (host.indexOf(':', colonIdx + 1) >= 0) return false;
      hostPart = host.slice(0, colonIdx);
      portPart = host.slice(colonIdx + 1);
    } else {
      hostPart = host;
    }
  }
  if (hostPart !== '127.0.0.1' && hostPart !== 'localhost' && hostPart !== '[::1]') {
    return false;
  }
  if (expectedPort > 0) {
    return portPart === String(expectedPort);
  }
  if (!portPart) return true;
  if (!/^\d{1,5}$/.test(portPart)) return false;
  const portNum = Number(portPart);
  return portNum >= 1 && portNum <= 65535;
}

function parseSingleByteRangePart(partSpec, totalSize) {
  const trimmed = String(partSpec || '').trim();
  if (!trimmed) return { validSyntax: false, satisfiable: false, start: 0, end: -1 };
  const suffixMatch = /^-(\d+)$/.exec(trimmed);
  if (suffixMatch) {
    const suffixLen = Number(suffixMatch[1]);
    if (!Number.isSafeInteger(suffixLen)) return { validSyntax: false, satisfiable: false, start: 0, end: -1 };
    if (suffixLen <= 0 || totalSize <= 0) return { validSyntax: true, satisfiable: false, start: 0, end: -1 };
    const start = Math.max(0, totalSize - suffixLen);
    return { validSyntax: true, satisfiable: true, start, end: totalSize - 1 };
  }
  const rangeMatch = /^(\d+)-(\d*)$/.exec(trimmed);
  if (!rangeMatch) return { validSyntax: false, satisfiable: false, start: 0, end: -1 };
  const start = Number(rangeMatch[1]);
  if (!Number.isSafeInteger(start)) return { validSyntax: false, satisfiable: false, start: 0, end: -1 };
  if (rangeMatch[2] === '') {
    if (totalSize <= 0 || start >= totalSize) return { validSyntax: true, satisfiable: false, start: 0, end: -1 };
    return { validSyntax: true, satisfiable: true, start, end: totalSize - 1 };
  }
  const rawEnd = Number(rangeMatch[2]);
  if (!Number.isSafeInteger(rawEnd) || start > rawEnd) {
    return { validSyntax: false, satisfiable: false, start: 0, end: -1 };
  }
  if (totalSize <= 0 || start >= totalSize) {
    return { validSyntax: true, satisfiable: false, start: 0, end: -1 };
  }
  return { validSyntax: true, satisfiable: true, start, end: Math.min(rawEnd, totalSize - 1) };
}

function parseHttpByteRangeHeader(rawRangeHeader, totalSize) {
  if (typeof rawRangeHeader !== 'string' || !rawRangeHeader.trim()) {
    return { kind: 'none' };
  }
  const unitMatch = /^bytes=(.*)$/i.exec(rawRangeHeader.trim());
  if (!unitMatch) {
    return { kind: 'none' };
  }
  const spec = unitMatch[1].trim();
  if (!spec) {
    return { kind: 'unsatisfiable' };
  }
  if (spec.includes(',')) {
    const parts = spec.split(',');
    let anySatisfiable = false;
    for (const part of parts) {
      const parsedPart = parseSingleByteRangePart(part, totalSize);
      if (!parsedPart.validSyntax) return { kind: 'unsatisfiable' };
      if (parsedPart.satisfiable) anySatisfiable = true;
    }
    return anySatisfiable ? { kind: 'none' } : { kind: 'unsatisfiable' };
  }
  const single = parseSingleByteRangePart(spec, totalSize);
  if (!single.validSyntax || !single.satisfiable) {
    return { kind: 'unsatisfiable' };
  }
  return { kind: 'partial', start: single.start, end: single.end };
}

function handleHtmlPreviewHttpRequest(req, res) {
  htmlPreviewActiveRequests += 1;
  let shouldCloseAfterResponse = false;
  let requestSettled = false;
  const onRequestDone = () => {
    if (requestSettled) return;
    requestSettled = true;
    htmlPreviewActiveRequests = Math.max(0, htmlPreviewActiveRequests - 1);
    if (htmlPreviewActiveRequests === 0) {
      const now = Date.now();
      pruneHtmlPreviewTickets(now, { deferServerClose: true });
      if (htmlPreviewTickets.size === 0) {
        if (shouldCloseAfterResponse || htmlPreviewCloseDeferredUntilIdle || !htmlPreviewIdleCloseTimer) {
          setImmediate(() => closeHtmlPreviewServerIfIdle());
        }
      } else if (!htmlPreviewReapTimer) {
        scheduleHtmlPreviewReapTimer(now);
      }
    }
  };
  res.once('finish', onRequestDone);
  res.once('close', onRequestDone);

  const sendErr = (status, msg) => {
    try {
      res.writeHead(status, {
        'Content-Type': 'text/plain; charset=utf-8',
        'X-Content-Type-Options': 'nosniff',
        'Origin-Agent-Cluster': '?1',
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer'
      });
      res.end(msg);
    } catch { }
  };
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    sendErr(405, 'Method Not Allowed');
    return;
  }
  const remoteAddr = String(req.socket?.remoteAddress || '');
  if (!isLoopbackAddress(remoteAddr)) {
    sendErr(403, 'Forbidden');
    return;
  }
  const rawHost = String(req.headers?.host || '').trim().toLowerCase();
  if (!isAllowedLoopbackHostHeader(rawHost, htmlPreviewPort)) {
    sendErr(403, 'Forbidden');
    return;
  }
  let parsedUrl = null;
  try { parsedUrl = new URL(req.url || '/', 'http://127.0.0.1'); } catch { sendErr(400, 'Bad Request'); return; }
  const m = parsedUrl.pathname.match(/^\/preview\/([a-f0-9]{32,64})\/(.*)$/i);
  if (!m) { sendErr(404, 'Not Found'); return; }

  const hadTicketsBeforeLookup = htmlPreviewTickets.size > 0;
  const ticket = lookupHtmlPreviewTicketSafe(m[1], { deferServerClose: true });
  if (!ticket) {
    if (hadTicketsBeforeLookup && htmlPreviewTickets.size === 0) {
      shouldCloseAfterResponse = true;
    }
    sendErr(404, 'Preview ticket expired or invalid');
    return;
  }

  let relDecoded = '';
  try { relDecoded = decodeURIComponent(m[2] || ''); } catch { sendErr(400, 'Bad Path'); return; }
  if (!relDecoded) relDecoded = ticket.entryName;
  if (relDecoded.includes('\0') || relDecoded.includes('\\') || relDecoded.startsWith('/')) {
    sendErr(403, 'Forbidden');
    return;
  }
  const rawSegments = relDecoded.split('/').filter(Boolean);
  if (rawSegments.some((s) => s === '..')) {
    sendErr(403, 'Forbidden');
    return;
  }
  const segments = rawSegments.filter((s) => s !== '.');
  if (!segments.length || segments.some((s) => s.toLowerCase() === '.git')) {
    sendErr(403, 'Forbidden');
    return;
  }

  let segCursor = ticket.baseDir;
  for (const seg of segments) {
    segCursor = path.join(segCursor, seg);
    let segStat;
    try { segStat = fs.lstatSync(segCursor); } catch { sendErr(404, 'Not Found'); return; }
    if (segStat.isSymbolicLink()) {
      sendErr(403, 'Forbidden');
      return;
    }
  }

  const candidatePath = path.join(ticket.baseDir, ...segments);
  const checked = resolveLocalPathSafe(candidatePath, {
    mustExist: true,
    allowAncestorJunction: true,
    allowLeafSymlink: false,
    requireDirectory: false,
    literalPath: true
  });
  if (!checked.ok || !checked.realPath || !isSameOrDescendant(checked.realPath, ticket.baseDir, process.platform)) {
    sendErr(403, 'Forbidden');
    return;
  }
  const relRealParts = path.relative(ticket.baseDir, checked.realPath).split(/[\\/]+/).filter(Boolean);
  if (relRealParts.some((s) => {
    const low = s.toLowerCase();
    return low === '.git' || low === '.ssh' || low === '.aws' || low === '.gnupg' || low === '.kube';
  })) {
    sendErr(403, 'Forbidden');
    return;
  }
  const baseLower = path.basename(checked.realPath).toLowerCase();
  if (
    isSensitiveLocalPath(checked.realPath, process.platform)
    || baseLower === '.env'
    || baseLower.startsWith('.env.')
    || baseLower === 'id_rsa'
    || baseLower === 'id_ed25519'
    || /\.(?:pem|key|p12|pfx|kdbx|sqlite|sqlite3|db|token)$/i.test(baseLower)
  ) {
    sendErr(403, 'Forbidden');
    return;
  }
  if (ticket.singleFileOnly && !sameLocalPath(checked.realPath, ticket.realPath, process.platform)) {
    sendErr(403, 'Forbidden');
    return;
  }
  let st = null;
  try { st = fs.statSync(checked.realPath); } catch { sendErr(404, 'Not Found'); return; }
  if (!st.isFile()) { sendErr(403, 'Forbidden'); return; }

  const ext = path.extname(checked.realPath).toLowerCase();
  const mime = HTML_PREVIEW_MIME[ext] || 'application/octet-stream';
  const isEntryHtml = sameLocalPath(checked.realPath, ticket.realPath, process.platform) || ext === '.html' || ext === '.htm';
  const isActiveMarkupAsset = ext === '.svg' || ext === '.xml';
  const supportsByteRanges = !isEntryHtml && !isActiveMarkupAsset;
  const allowScripts = ticket.allowScripts === true && parsedUrl.searchParams.get('scripts') !== '0';

  const headers = {
    'Content-Type': mime,
    'Content-Length': String(st.size),
    'X-Content-Type-Options': 'nosniff',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'Origin-Agent-Cluster': '?1',
    'Referrer-Policy': 'no-referrer',
    'Cache-Control': 'no-store'
  };
  if (isEntryHtml) {
    headers['Content-Security-Policy'] = buildLoopbackHtmlPreviewCsp(allowScripts);
  } else if (isActiveMarkupAsset) {
    headers['Content-Security-Policy'] = buildLoopbackHtmlPreviewCsp(false);
  }
  if (supportsByteRanges) {
    headers['Accept-Ranges'] = 'bytes';
    const rangeResult = parseHttpByteRangeHeader(req.headers?.range, st.size);
    if (rangeResult.kind === 'unsatisfiable') {
      res.writeHead(416, {
        'Content-Type': 'text/plain; charset=utf-8',
        'Content-Length': '0',
        'Content-Range': `bytes */${st.size}`,
        'Accept-Ranges': 'bytes',
        'X-Content-Type-Options': 'nosniff',
        'Cross-Origin-Resource-Policy': 'same-origin',
        'Origin-Agent-Cluster': '?1',
        'Referrer-Policy': 'no-referrer',
        'Cache-Control': 'no-store'
      });
      res.end();
      return;
    }
    if (rangeResult.kind === 'partial') {
      const chunkBytes = rangeResult.end - rangeResult.start + 1;
      headers['Content-Length'] = String(chunkBytes);
      headers['Content-Range'] = `bytes ${rangeResult.start}-${rangeResult.end}/${st.size}`;
      res.writeHead(206, headers);
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      const rangeStream = fs.createReadStream(checked.realPath, { start: rangeResult.start, end: rangeResult.end });
      rangeStream.on('error', () => {
        try { if (!res.writableEnded) res.destroy(); } catch { }
      });
      res.on('close', () => {
        if (!res.writableEnded) {
          try { rangeStream.destroy(); } catch { }
        }
      });
      rangeStream.pipe(res);
      return;
    }
  }
  res.writeHead(200, headers);
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  const stream = fs.createReadStream(checked.realPath);
  stream.on('error', () => {
    try { if (!res.writableEnded) res.destroy(); } catch { }
  });
  res.on('close', () => {
    if (!res.writableEnded) {
      try { stream.destroy(); } catch { }
    }
  });
  stream.pipe(res);
}

async function ensureHtmlPreviewServer() {
  if (htmlPreviewIdleCloseTimer) {
    clearTimeout(htmlPreviewIdleCloseTimer);
    htmlPreviewIdleCloseTimer = null;
  }
  if (htmlPreviewServer && htmlPreviewPort > 0) return htmlPreviewPort;
  if (htmlPreviewServerPromise) return htmlPreviewServerPromise;
  htmlPreviewServerPromise = new Promise((resolve, reject) => {
    const srv = http.createServer(handleHtmlPreviewHttpRequest);
    srv.once('error', (err) => {
      htmlPreviewServerPromise = null;
      reject(err);
    });
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      htmlPreviewServer = srv;
      htmlPreviewPort = Number(addr?.port || 0);
      htmlPreviewServerPromise = null;
      try { srv.unref(); } catch { }
      resolve(htmlPreviewPort);
    });
  });
  return htmlPreviewServerPromise;
}

async function createHtmlPreviewTicket(rawPath, options = {}) {
  const fsImpl = options.fsImpl || fs;
  const platform = options.platform || process.platform;
  const pathMod = platform === 'win32' ? path.win32 : path.posix;
  const allowLocalReadOnly = options.allowLocalReadOnly !== false;
  const roots = collectRegisteredWorkspaceRoots({
    ...options,
    workspaceRoots: options.workspaceRoots,
    workspaceRoot: options.workspaceRoot
  });
  let resolved = resolvePathInWorkspace(rawPath, { ...options, _resolvedRoots: roots, mustExist: true });
  if (!resolved.ok && allowLocalReadOnly && (resolved.errorCode === 'outside_workspace' || resolved.errorCode === 'no_workspace_root')) {
    const outsideCheck = resolveOutsideReadOnlyFileSafe(rawPath, { fsImpl, platform });
    if (!outsideCheck.ok) return { ok: false, errorCode: outsideCheck.errorCode };
    resolved = { ok: true, realPath: outsideCheck.realPath, isFile: true, stat: outsideCheck.stat };
  }
  if (!resolved.ok) return { ok: false, errorCode: resolved.errorCode };
  if (!resolved.isFile) return { ok: false, errorCode: 'not_a_file' };

  const entryName = pathMod.basename(resolved.realPath);
  const ext = pathMod.extname(entryName).toLowerCase();
  if (ext !== '.html' && ext !== '.htm') {
    return { ok: false, errorCode: 'unsupported_preview_type' };
  }

  let htmlSpaDetected = false;
  const sizeBytes = Number(resolved.stat?.size || 0);
  let fd = null;
  try {
    fd = fsImpl.openSync(resolved.realPath, 'r');
    htmlSpaDetected = detectHtmlSpaShellFromFd(fd, sizeBytes, fsImpl);
  } catch { } finally {
    if (fd !== null) try { fsImpl.closeSync(fd); } catch { }
  }

  htmlPreviewPendingTicketCreations += 1;
  let port = 0;
  try {
    port = await ensureHtmlPreviewServer();
    const baseDir = pathMod.dirname(resolved.realPath);
    const singleFileOnly = isUnsafeWorkspaceRoot(baseDir, platform, {
      fsImpl,
      homeDir: options.homeDir,
      tmpDir: options.tmpDir,
      unsafeRoots: options.unsafeRoots
    });
    const allowScripts = options.allowScripts === true;
    const rawTtl = Number(options.ticketTtlMs ?? options.ttlMs);
    const ttlMs = Number.isFinite(rawTtl) && rawTtl > 0
      ? Math.max(10, Math.min(HTML_PREVIEW_TICKET_TTL_MS, Math.floor(rawTtl)))
      : HTML_PREVIEW_TICKET_TTL_MS;
    const token = crypto.randomBytes(24).toString('hex');
    const now = Date.now();
    if (htmlPreviewIdleCloseTimer) {
      clearTimeout(htmlPreviewIdleCloseTimer);
      htmlPreviewIdleCloseTimer = null;
    }
    htmlPreviewCloseDeferredUntilIdle = false;
    htmlPreviewTickets.set(token, {
      token,
      realPath: resolved.realPath,
      baseDir,
      entryName,
      sizeBytes,
      allowScripts,
      singleFileOnly,
      ttlMs,
      createdAt: now,
      lastUsedAt: now
    });
    pruneHtmlPreviewTickets(now);

    const origin = `http://127.0.0.1:${port}`;
    const url = `${origin}/preview/${token}/${encodeURIComponent(entryName)}`;
    return {
      ok: true,
      token,
      origin,
      url,
      realPath: resolved.realPath,
      sizeBytes,
      htmlSpaDetected,
      allowScripts,
      singleFileOnly
    };
  } finally {
    htmlPreviewPendingTicketCreations = Math.max(0, htmlPreviewPendingTicketCreations - 1);
  }
}

function releaseHtmlPreviewTicket(token) {
  if (typeof token !== 'string' || !token.trim()) return { ok: true, released: false };
  const existed = htmlPreviewTickets.delete(token.trim());
  if (htmlPreviewTickets.size === 0) {
    if (htmlPreviewReapTimer) {
      clearTimeout(htmlPreviewReapTimer);
      htmlPreviewReapTimer = null;
    }
    scheduleHtmlPreviewIdleClose();
  } else {
    scheduleHtmlPreviewReapTimer();
  }
  return { ok: true, released: existed };
}

function getHtmlPreviewTicketCount() {
  pruneHtmlPreviewTickets();
  return htmlPreviewTickets.size;
}

function isHtmlPreviewServerRunning() {
  return Boolean(htmlPreviewServer && htmlPreviewServer.listening && htmlPreviewPort > 0);
}

function closeHtmlPreviewServer() {
  clearHtmlPreviewTimers();
  htmlPreviewTickets.clear();
  if (htmlPreviewServer) {
    try { htmlPreviewServer.closeAllConnections?.(); } catch { }
    try { htmlPreviewServer.close(); } catch { }
    htmlPreviewServer = null;
  }
  htmlPreviewPort = 0;
  htmlPreviewServerPromise = null;
}

function validateWorkspaceEntryName(rawName) {
  if (typeof rawName !== 'string') return { ok: false, errorCode: 'invalid_name' };
  const name = rawName.trim();
  if (!name || name !== rawName) return { ok: false, errorCode: 'invalid_name' };
  if (name === '.' || name === '..') return { ok: false, errorCode: 'invalid_name' };
  if (ILLEGAL_NAME_CHARS_RE.test(name)) return { ok: false, errorCode: 'invalid_name' };
  if (/[\s.]$/.test(name)) return { ok: false, errorCode: 'invalid_name' };
  if (WINDOWS_RESERVED_NAME_RE.test(name)) return { ok: false, errorCode: 'reserved_name' };
  if (name.length > 240 || Buffer.byteLength(name, 'utf8') > 250) return { ok: false, errorCode: 'path_too_long' };
  return { ok: true, name };
}

function isSameOrDescendant(candidate, ancestor, platform = process.platform) {
  const nc = normalizeWinPathForCompare(candidate, platform);
  const na = normalizeWinPathForCompare(ancestor, platform);
  if (!nc || !na) return false;
  if (nc === na) return true;
  const sep = platform === 'win32' ? '\\' : '/';
  const prefix = na.endsWith(sep) ? na : na + sep;
  return nc.startsWith(prefix);
}

function isProtectedWorkspacePath(realPath, realRoot, platform = process.platform) {
  if (sameLocalPath(realPath, realRoot, platform)) return true;
  const pathMod = platform === 'win32' ? path.win32 : path.posix;
  const gitRoot = pathMod.join(realRoot, '.git');
  return isSameOrDescendant(realPath, gitRoot, platform);
}

function resolveRealPathBestEffort(p, fsImpl = fs, platform = process.platform) {
  if (typeof p !== 'string' || !p.trim()) return '';
  try {
    let out = typeof fsImpl.realpathSync?.native === 'function'
      ? fsImpl.realpathSync.native(p)
      : (typeof fsImpl.realpathSync === 'function' ? fsImpl.realpathSync(p) : '');
    if (platform === 'win32' && typeof out === 'string' && /^\\\\\?\\[A-Za-z]:[\\/]/.test(out)) {
      out = out.slice(4);
    }
    return out || '';
  } catch {
    return '';
  }
}

function isUnsafeWorkspaceRoot(realPath, platform = process.platform, options = {}) {
  const fsImpl = options?.fsImpl || fs;
  const norm = normalizeWinPathForCompare(realPath, platform);
  if (!norm) return true;
  const resolvedInput = resolveRealPathBestEffort(realPath, fsImpl, platform);
  const resolvedInputNorm = normalizeWinPathForCompare(resolvedInput, platform);
  const inputNorms = resolvedInputNorm && resolvedInputNorm !== norm ? [norm, resolvedInputNorm] : [norm];
  const pathMod = platform === 'win32' ? path.win32 : path.posix;
  for (const n of inputNorms) {
    const parsedRoot = normalizeWinPathForCompare(pathMod.parse(n).root, platform);
    if (parsedRoot && n === parsedRoot) return true;
  }
  const matchesExactOrReal = (candidateDir) => {
    if (typeof candidateDir !== 'string' || !candidateDir.trim()) return false;
    const rawNorm = normalizeWinPathForCompare(candidateDir, platform);
    if (rawNorm && inputNorms.includes(rawNorm)) return true;
    const realCand = resolveRealPathBestEffort(candidateDir, fsImpl, platform);
    const realNorm = normalizeWinPathForCompare(realCand, platform);
    return Boolean(realNorm && inputNorms.includes(realNorm));
  };
  const matchesSubtreeOrReal = (candidateDir) => {
    if (typeof candidateDir !== 'string' || !candidateDir.trim()) return false;
    if (inputNorms.some((n) => isSameOrDescendant(n, candidateDir, platform))) return true;
    const realCand = resolveRealPathBestEffort(candidateDir, fsImpl, platform);
    return Boolean(realCand && inputNorms.some((n) => isSameOrDescendant(n, realCand, platform)));
  };
  try {
    const rawHome = typeof options?.homeDir === 'string' && options.homeDir.trim()
      ? options.homeDir.trim()
      : os.homedir();
    if (matchesExactOrReal(rawHome)) return true;
    for (const sens of ['.ssh', '.aws', '.gnupg', '.kube']) {
      if (rawHome && matchesSubtreeOrReal(pathMod.join(rawHome, sens))) return true;
    }
    if (platform === 'win32' && rawHome) {
      if (matchesSubtreeOrReal(pathMod.join(rawHome, 'AppData', 'Roaming', 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup'))) return true;
    }
    const homeParent = rawHome ? pathMod.dirname(rawHome) : '';
    const homeRoot = rawHome ? pathMod.parse(rawHome).root : '';
    if (homeParent && homeParent !== rawHome && normalizeWinPathForCompare(homeParent, platform) !== normalizeWinPathForCompare(homeRoot, platform)) {
      if (matchesExactOrReal(homeParent)) return true;
    }
  } catch { }
  try {
    const rawTmp = typeof options?.tmpDir === 'string' && options.tmpDir.trim()
      ? options.tmpDir.trim()
      : os.tmpdir();
    if (matchesExactOrReal(rawTmp)) return true;
  } catch { }
  if (Array.isArray(options?.unsafeRoots)) {
    for (const dir of options.unsafeRoots) {
      if (matchesSubtreeOrReal(dir)) return true;
    }
  }
  if (platform === 'win32') {
    const forbiddenExactWinDirs = ['C:\\Users', process.env.TEMP, process.env.TMP].filter(Boolean);
    for (const dir of new Set(forbiddenExactWinDirs)) {
      if (matchesExactOrReal(dir)) return true;
    }
    const forbiddenWinDirs = [
      process.env.SystemRoot,
      process.env.WINDIR,
      'C:\\Windows',
      process.env.ProgramFiles,
      process.env['ProgramFiles(x86)'],
      process.env.ProgramData,
      'C:\\ProgramData',
      'C:\\Program Files',
      'C:\\Program Files (x86)'
    ].filter(Boolean);
    for (const dir of new Set(forbiddenWinDirs)) {
      if (matchesSubtreeOrReal(dir)) return true;
    }
    return false;
  }
  const forbiddenExactPosixDirs = ['/Users', '/home', '/root', '/tmp', '/private/tmp', '/var', '/private/var'];
  for (const dir of forbiddenExactPosixDirs) {
    if (matchesExactOrReal(dir)) return true;
  }
  const forbiddenPosixDirs = [
    '/etc', '/private/etc', '/usr', '/bin', '/sbin', '/lib', '/lib64',
    '/boot', '/dev', '/proc', '/sys', '/System', '/Library',
    '/run', '/var/run', '/var/log', '/private/var/run', '/private/var/log'
  ];
  for (const dir of forbiddenPosixDirs) {
    if (matchesSubtreeOrReal(dir)) return true;
  }
  return false;
}

function collectRegisteredWorkspaceRoots(options = {}) {
  const fsImpl = options.fsImpl || fs;
  const platform = options.platform || process.platform;
  const rawList = [];

  if (Array.isArray(options.workspaceRoots)) {
    for (const r of options.workspaceRoots) if (typeof r === 'string' && r.trim()) rawList.push(r.trim());
  }
  if (typeof options.workspaceRoot === 'string' && options.workspaceRoot.trim()) {
    rawList.push(options.workspaceRoot.trim());
  }

  if (rawList.length === 0 && options.useCollectorRoots !== false) {
    try {
      const collector = require('./meter-collector');
      if (typeof collector.discoverActiveWorkspaceRoots === 'function') {
        for (const r of collector.discoverActiveWorkspaceRoots() || []) {
          if (typeof r === 'string' && r.trim()) rawList.push(r.trim());
        }
      }
    } catch { }
  }

  const seen = new Set();
  const resolved = [];
  for (const raw of rawList) {
    const res = resolveLocalPathSafe(raw, {
      fsImpl,
      platform,
      mustExist: true,
      allowAncestorJunction: true,
      allowLeafSymlink: true,
      requireDirectory: true,
      literalPath: !/^file:/i.test(raw)
    });
    if (!res.ok || !res.realPath) continue;
    if (isUnsafeWorkspaceRoot(res.realPath, platform, options)) continue;
    const key = normalizeWinPathForCompare(res.realPath, platform);
    if (seen.has(key)) continue;
    seen.add(key);
    resolved.push({ input: raw, realPath: res.realPath });
  }
  resolved.sort((a, b) => b.realPath.length - a.realPath.length);
  return resolved;
}

function resolvePathInWorkspace(rawTarget, options = {}) {
  const fsImpl = options.fsImpl || fs;
  const platform = options.platform || process.platform;
  const mustExist = options.mustExist !== false;
  const roots = options._resolvedRoots || collectRegisteredWorkspaceRoots(options);

  if (typeof rawTarget !== 'string' || !rawTarget.trim()) {
    return { ok: false, errorCode: 'invalid_path' };
  }
  if (isUncPath(rawTarget)) {
    return { ok: false, errorCode: 'unc_blocked' };
  }
  if (roots.length === 0) {
    return { ok: false, errorCode: 'no_workspace_root' };
  }

  const parsed = parseLocalFileTarget(rawTarget, {
    platform,
    literalPath: !/^file:/i.test(rawTarget)
  });
  if (!parsed.ok || parsed.isUnc) {
    return { ok: false, errorCode: parsed.isUnc ? 'unc_blocked' : 'invalid_path' };
  }

  const pathMod = platform === 'win32' || /^[A-Za-z]:[\\/]/.test(parsed.localPath) ? path.win32 : path.posix;

  let matchedRoot = null;
  let relativeWithinRoot = null;
  for (const r of roots) {
    if (isSameOrDescendant(parsed.localPath, r.realPath, platform)) {
      matchedRoot = r;
      relativeWithinRoot = pathMod.relative(r.realPath, parsed.localPath);
      break;
    }
    const parsedRootInput = parseLocalFileTarget(r.input, { platform, literalPath: !/^file:/i.test(r.input) });
    if (parsedRootInput.ok && isSameOrDescendant(parsed.localPath, parsedRootInput.localPath, platform)) {
      matchedRoot = r;
      relativeWithinRoot = pathMod.relative(parsedRootInput.localPath, parsed.localPath);
      break;
    }
  }

  if (!matchedRoot) {
    const parsedRoot = pathMod.parse(parsed.localPath).root;
    const rawParts = parsed.localPath.slice(parsedRoot.length).split(/[\\/]+/).filter(Boolean);
    let prefix = parsedRoot;
    let bestPrefixMatch = null;
    for (let i = 0; i <= rawParts.length; i++) {
      if (i > 0) prefix = pathMod.join(prefix, rawParts[i - 1]);
      const prefixCheck = resolveLocalPathSafe(prefix, {
        fsImpl,
        platform,
        mustExist: true,
        allowAncestorJunction: true,
        allowLeafSymlink: true,
        requireDirectory: true,
        literalPath: true
      });
      if (!prefixCheck.ok) {
        if (prefixCheck.errorCode === 'unc_blocked') {
          return { ok: false, errorCode: 'unc_blocked' };
        }
        break;
      }
      for (const r of roots) {
        if (sameLocalPath(prefixCheck.realPath, r.realPath, platform)) {
          bestPrefixMatch = { root: r, suffixParts: rawParts.slice(i) };
          break;
        }
      }

      if (bestPrefixMatch) {
        const hasDeeperRoot = roots.some(r => r !== bestPrefixMatch.root && isSameOrDescendant(r.realPath, bestPrefixMatch.root.realPath, platform));
        if (!hasDeeperRoot) break;
      }
    }
    if (!bestPrefixMatch) {
      return { ok: false, errorCode: 'outside_workspace' };
    }
    matchedRoot = bestPrefixMatch.root;
    relativeWithinRoot = bestPrefixMatch.suffixParts.join(pathMod.sep);
  }

  const relParts = relativeWithinRoot ? relativeWithinRoot.split(/[\\/]+/).filter(Boolean) : [];
  if (relParts.some(seg => seg === '..' || seg === '.')) {
    return { ok: false, errorCode: 'outside_workspace' };
  }

  let cursor = matchedRoot.realPath;
  let exists = true;
  let finalStat = null;
  for (let i = 0; i < relParts.length; i++) {
    cursor = pathMod.join(cursor, relParts[i]);
    const colonCheckPath = platform === 'win32' && /^\\\\\?\\[A-Za-z]:\\/.test(cursor) ? cursor.slice(4) : cursor;
    if (platform === 'win32' && colonCheckPath.slice(2).includes(':')) {
      return { ok: false, errorCode: 'invalid_path' };
    }
    let lst;
    try {
      lst = fsImpl.lstatSync(cursor);
    } catch (err) {
      if (!mustExist && (err?.code === 'ENOENT' || err?.code === 'ENOTDIR')) {
        exists = false;
        for (let j = i; j < relParts.length; j++) {
          if (ILLEGAL_NAME_CHARS_RE.test(relParts[j])) return { ok: false, errorCode: 'invalid_name' };
        }
        cursor = pathMod.join(matchedRoot.realPath, ...relParts);
        break;
      }
      return { ok: false, errorCode: err?.code === 'EACCES' || err?.code === 'EPERM' ? 'permission_denied' : 'path_not_found' };
    }
    if (lst.isSymbolicLink()) {
      return { ok: false, errorCode: 'symlink_escape' };
    }
    if (i === relParts.length - 1) finalStat = lst;
  }

  if (relParts.length === 0) {
    try { finalStat = fsImpl.lstatSync(matchedRoot.realPath); }
    catch { return { ok: false, errorCode: 'path_not_found' }; }
  }

  let finalRealPath = cursor;
  if (exists) {
    const verified = resolveLocalPathSafe(cursor, {
      fsImpl,
      platform,
      mustExist: true,
      allowAncestorJunction: true,
      allowLeafSymlink: false,
      rootFence: matchedRoot.realPath
    });
    if (!verified.ok) {
      return {
        ok: false,
        errorCode: verified.errorCode === 'symlink_unsafe' ? 'symlink_escape' : (verified.errorCode || 'outside_workspace')
      };
    }
    finalRealPath = verified.realPath;
    if (!finalStat) finalStat = verified.stat;
  }

  return {
    ok: true,
    realPath: finalRealPath,
    workspaceRoot: matchedRoot.realPath,
    relativePath: relParts.join('/'),
    exists,
    isDirectory: Boolean(finalStat?.isDirectory?.()),
    isFile: Boolean(finalStat?.isFile?.()),
    stat: finalStat
  };
}

function classifyFsError(err, fallback = 'fs_error') {
  const code = String(err?.code || '').toUpperCase();
  if (code === 'ENAMETOOLONG') return 'path_too_long';
  if (code === 'EACCES' || code === 'EPERM' || code === 'EROFS') return 'permission_denied';
  if (code === 'EBUSY' || code === 'EAGAIN' || code === 'ETXTBSY' || code === 'EMFILE' || code === 'ENFILE') return 'file_locked';
  if (code === 'ENOSPC' || code === 'EDQUOT') return 'disk_full';
  if (code === 'ENOENT' || code === 'ENOTDIR') return 'path_not_found';
  if (code === 'EEXIST') return 'already_exists';
  return fallback;
}

function buildFsErrorPayload(err, fallback = 'fs_error') {
  const errorCode = err?.acvCode || classifyFsError(err, fallback);
  const osCode = typeof err?.code === 'string' && err.code.trim() ? err.code.trim().toUpperCase() : '';
  return osCode ? { ok: false, errorCode, osCode } : { ok: false, errorCode };
}

function lstatExistsSync(p, fsImpl = fs) {
  try {
    fsImpl.lstatSync(p);
    return true;
  } catch {
    return false;
  }
}

function pickNonCollidingCopyPath(destDir, baseName, fsImpl = fs, platform = process.platform) {
  const pathMod = platform === 'win32' ? path.win32 : path.posix;
  const direct = pathMod.join(destDir, baseName);
  if (!lstatExistsSync(direct, fsImpl)) return direct;
  const dot = baseName.lastIndexOf('.');
  const stem = dot > 0 ? baseName.slice(0, dot) : baseName;
  const ext = dot > 0 ? baseName.slice(dot) : '';
  for (let i = 1; i <= 500; i++) {
    const candidate = pathMod.join(destDir, `${stem} (${i})${ext}`);
    if (!lstatExistsSync(candidate, fsImpl)) return candidate;
  }
  return pathMod.join(destDir, `${stem} (${Date.now()})${ext}`);
}

function sliceUtf8SafeBuffer(buf) {
  if (!buf || !buf.length) return buf;
  let end = buf.length;
  let back = 0;
  while (end > 0 && back < 4 && (buf[end - 1] & 0xc0) === 0x80) {
    end -= 1;
    back += 1;
  }
  if (end === 0) return buf;
  const lead = buf[end - 1];
  const expectedLen = (lead & 0x80) === 0 ? 1
    : (lead & 0xe0) === 0xc0 ? 2
    : (lead & 0xf0) === 0xe0 ? 3
    : (lead & 0xf8) === 0xf0 ? 4
    : 1;
  const actualLen = buf.length - (end - 1);
  if (actualLen < expectedLen) return buf.subarray(0, end - 1);
  return buf;
}

function copyTreeSafeSync(srcReal, destReal, realRoot, fsImpl = fs, platform = process.platform, depth = 0, created = null) {
  if (depth > 64) throw Object.assign(new Error('copy_depth_exceeded'), { code: 'ELOOP' });
  const pathMod = platform === 'win32' ? path.win32 : path.posix;
  const lst = fsImpl.lstatSync(srcReal);
  if (lst.isSymbolicLink()) throw Object.assign(new Error('symlink_escape'), { acvCode: 'symlink_escape' });
  if (lst.isFile()) {
    fsImpl.copyFileSync(srcReal, destReal, fs.constants.COPYFILE_EXCL);
    if (Array.isArray(created)) created.push({ path: destReal, isDir: false });
    return;
  }
  if (!lst.isDirectory()) return;
  fsImpl.mkdirSync(destReal);
  if (Array.isArray(created)) created.push({ path: destReal, isDir: true });
  for (const entry of fsImpl.readdirSync(srcReal, { withFileTypes: true })) {
    const childSrc = pathMod.join(srcReal, entry.name);
    const childDst = pathMod.join(destReal, entry.name);
    const childStat = fsImpl.lstatSync(childSrc);
    if (childStat.isSymbolicLink()) throw Object.assign(new Error('symlink_escape'), { acvCode: 'symlink_escape' });
    if (isProtectedWorkspacePath(childSrc, realRoot, platform)) continue;
    copyTreeSafeSync(childSrc, childDst, realRoot, fsImpl, platform, depth + 1, created);
  }
}

function rollbackCreatedCopyPaths(created, fsImpl = fs) {
  if (!Array.isArray(created) || !created.length) return;
  for (let i = created.length - 1; i >= 0; i--) {
    const entry = created[i];
    try {
      if (entry.isDir) fsImpl.rmdirSync(entry.path);
      else fsImpl.unlinkSync(entry.path);
    } catch { }
  }
}

function readWorkspaceFile(payload = {}, options = {}) {
  const fsImpl = options.fsImpl || fs;
  const platform = options.platform || process.platform;
  const rawPath = typeof payload === 'string' ? payload : (payload?.path || payload?.uri || '');
  const allowLocalReadOnly = Boolean(payload && typeof payload === 'object' && payload.allowLocalReadOnly === true)
    || options.allowLocalReadOnly === true;
  const roots = collectRegisteredWorkspaceRoots({
    ...options,
    workspaceRoots: Array.isArray(payload?.workspaceRoots) ? payload.workspaceRoots : options.workspaceRoots,
    workspaceRoot: typeof payload?.workspaceRoot === 'string' ? payload.workspaceRoot : options.workspaceRoot
  });
  let resolved = resolvePathInWorkspace(rawPath, { ...options, _resolvedRoots: roots, mustExist: true });
  let readOnlyOutsideWorkspace = false;
  if (!resolved.ok && allowLocalReadOnly && (resolved.errorCode === 'outside_workspace' || resolved.errorCode === 'no_workspace_root')) {
    const outsideCheck = resolveOutsideReadOnlyFileSafe(rawPath, { fsImpl, platform });
    if (!outsideCheck.ok) {
      return { ok: false, errorCode: outsideCheck.errorCode };
    }
    readOnlyOutsideWorkspace = true;
    resolved = {
      ok: true,
      realPath: outsideCheck.realPath,
      workspaceRoot: '',
      relativePath: '',
      exists: true,
      isDirectory: false,
      isFile: true,
      stat: outsideCheck.stat
    };
  }
  if (!resolved.ok) return { ok: false, errorCode: resolved.errorCode };
  if (!resolved.isFile) return { ok: false, errorCode: 'not_a_file' };

  const pathMod = platform === 'win32' ? path.win32 : path.posix;
  const name = pathMod.basename(resolved.realPath);
  const ext = pathMod.extname(name).toLowerCase();
  const sizeBytes = Number(resolved.stat?.size || 0);
  const mtimeMs = Number(resolved.stat?.mtimeMs || 0);

  let htmlRisk = null;
  if (ext === '.html' || ext === '.htm') {
    try { htmlRisk = probeLocalHtmlRisk(resolved.realPath, { fs: fsImpl, platform, literalPath: true }); } catch { }
  }

  const truncated = sizeBytes > MAX_EDIT_FILE_BYTES;
  const maxRead = Math.min(sizeBytes, MAX_EDIT_FILE_BYTES);
  let fd = null;
  try {
    fd = fsImpl.openSync(resolved.realPath, 'r');
    const buf = maxRead > 0 ? Buffer.allocUnsafe(maxRead) : Buffer.alloc(0);
    let bytesRead = 0;
    while (bytesRead < maxRead) {
      const n = fsImpl.readSync(fd, buf, bytesRead, maxRead - bytesRead, bytesRead);
      if (!n) break;
      bytesRead += n;
    }
    const decoded = inspectAndDecodeWorkspaceTextBuffer(buf, bytesRead, truncated);
    if (decoded.isBinary) {
      return {
        ok: true,
        realPath: resolved.realPath,
        workspaceRoot: resolved.workspaceRoot,
        relativePath: resolved.relativePath,
        name,
        ext,
        sizeBytes,
        mtimeMs,
        isBinary: true,
        truncated: false,
        editable: false,
        content: '',
        htmlRisk
      };
    }
    const rawSlice = buf.subarray(0, bytesRead);
    const htmlSpaDetected = (ext === '.html' || ext === '.htm') ? detectHtmlSpaShellFromFd(fd, sizeBytes, fsImpl, rawSlice) : false;
    return {
      ok: true,
      realPath: resolved.realPath,
      workspaceRoot: resolved.workspaceRoot,
      relativePath: resolved.relativePath,
      name,
      ext,
      sizeBytes,
      mtimeMs,
      isBinary: false,
      truncated,
      editable: !readOnlyOutsideWorkspace && !truncated && !isProtectedWorkspacePath(resolved.realPath, resolved.workspaceRoot, platform),
      readOnlyOutsideWorkspace,
      content: decoded.content,
      htmlRisk,
      htmlSpaDetected
    };
  } catch (err) {
    return { ok: false, errorCode: classifyFsError(err, 'read_failed') };
  } finally {
    if (fd !== null) try { fsImpl.closeSync(fd); } catch { }
  }
}

function writeWorkspaceFile(payload = {}, options = {}) {
  const fsImpl = options.fsImpl || fs;
  const platform = options.platform || process.platform;
  const rawPath = payload?.path || payload?.uri || '';
  const content = payload?.content;
  if (typeof content !== 'string') return { ok: false, errorCode: 'invalid_content' };
  const byteLength = Buffer.byteLength(content, 'utf8');
  if (byteLength > MAX_EDIT_FILE_BYTES) return { ok: false, errorCode: 'file_too_large', maxBytes: MAX_EDIT_FILE_BYTES };

  const roots = collectRegisteredWorkspaceRoots({
    ...options,
    workspaceRoots: Array.isArray(payload?.workspaceRoots) ? payload.workspaceRoots : options.workspaceRoots,
    workspaceRoot: typeof payload?.workspaceRoot === 'string' ? payload.workspaceRoot : options.workspaceRoot
  });
  const resolved = resolvePathInWorkspace(rawPath, { ...options, _resolvedRoots: roots, mustExist: true });
  if (!resolved.ok) return { ok: false, errorCode: resolved.errorCode };
  if (!resolved.isFile) return { ok: false, errorCode: 'not_a_file' };
  if (isProtectedWorkspacePath(resolved.realPath, resolved.workspaceRoot, platform)) {
    return { ok: false, errorCode: 'protected_path' };
  }

  const currentMtimeMs = Number(resolved.stat?.mtimeMs || 0);
  const hasExpected = typeof payload?.expectedMtimeMs === 'number' && Number.isFinite(payload.expectedMtimeMs) && payload.expectedMtimeMs >= 0;
  if (payload?.forceOverwrite !== true) {
    if (!hasExpected) {
      return {
        ok: false,
        errorCode: 'missing_expected_mtime',
        currentMtimeMs
      };
    }
    if (Math.abs(currentMtimeMs - payload.expectedMtimeMs) > 1) {
      return {
        ok: false,
        errorCode: 'conflict_mtime',
        currentMtimeMs,
        expectedMtimeMs: payload.expectedMtimeMs
      };
    }
  }

  const pathMod = platform === 'win32' ? path.win32 : path.posix;
  const dir = pathMod.dirname(resolved.realPath);
  const tmpName = `.acv-edit-${process.pid}-${crypto.randomBytes(6).toString('hex')}.tmp`;
  const tmpPath = pathMod.join(dir, tmpName);
  const preserveMode = platform !== 'win32' && typeof resolved.stat?.mode === 'number'
    ? (resolved.stat.mode & 0o777)
    : null;
  try {
    const writeOpts = preserveMode !== null
      ? { encoding: 'utf8', flag: 'wx', mode: preserveMode }
      : { encoding: 'utf8', flag: 'wx' };
    fsImpl.writeFileSync(tmpPath, content, writeOpts);
    if (preserveMode !== null && typeof fsImpl.chmodSync === 'function') {
      try { fsImpl.chmodSync(tmpPath, preserveMode); } catch { }
    }
    renameWithTransientRetrySync(tmpPath, resolved.realPath, {
      fsImpl,
      sleepSync: options.sleepSync,
      maxRetries: options.renameMaxRetries,
      retryDelaysMs: options.renameRetryDelaysMs
    });
    const nextStat = fsImpl.statSync(resolved.realPath);
    return {
      ok: true,
      realPath: resolved.realPath,
      relativePath: resolved.relativePath,
      mtimeMs: Number(nextStat.mtimeMs || Date.now()),
      sizeBytes: Number(nextStat.size || byteLength)
    };
  } catch (err) {
    try {
      if (typeof fsImpl.unlinkSync === 'function') fsImpl.unlinkSync(tmpPath);
    } catch { }
    return { ok: false, errorCode: classifyFsError(err, 'write_failed') };
  }
}

async function handleWorkspaceFsAction(payload = {}, options = {}) {
  const fsImpl = options.fsImpl || fs;
  const platform = options.platform || process.platform;
  const pathMod = platform === 'win32' ? path.win32 : path.posix;
  const action = typeof payload?.action === 'string' ? payload.action.trim() : '';
  const roots = collectRegisteredWorkspaceRoots({
    ...options,
    workspaceRoots: Array.isArray(payload?.workspaceRoots) ? payload.workspaceRoots : options.workspaceRoots,
    workspaceRoot: typeof payload?.workspaceRoot === 'string' ? payload.workspaceRoot : options.workspaceRoot
  });

  if (action === 'verifyPath') {
    const rawTarget = payload?.path || payload?.uri || '';
    const relFallback = typeof payload?.relativePath === 'string' ? payload.relativePath.trim() : '';
    if (rawTarget) {
      const r = resolvePathInWorkspace(rawTarget, { ...options, _resolvedRoots: roots, mustExist: true });
      if (!r.ok) return { ok: false, errorCode: r.errorCode };
      return {
        ok: true,
        realPath: r.realPath,
        workspaceRoot: r.workspaceRoot,
        relativePath: r.relativePath,
        isDirectory: r.isDirectory,
        isFile: r.isFile,
        name: pathMod.basename(r.realPath),
        protected: isProtectedWorkspacePath(r.realPath, r.workspaceRoot, platform)
      };
    }
    if (relFallback && roots.length > 0) {
      for (const root of roots) {
        const joined = pathMod.join(root.realPath, relFallback);
        const r = resolvePathInWorkspace(joined, { ...options, _resolvedRoots: [root], mustExist: true });
        if (r.ok) {
          return {
            ok: true,
            realPath: r.realPath,
            workspaceRoot: r.workspaceRoot,
            relativePath: r.relativePath,
            isDirectory: r.isDirectory,
            isFile: r.isFile,
            name: pathMod.basename(r.realPath),
            protected: isProtectedWorkspacePath(r.realPath, r.workspaceRoot, platform)
          };
        }
      }
    }
    return { ok: false, errorCode: 'path_not_found' };
  }

  if (action === 'createFile' || action === 'createFolder') {
    const parentRes = resolvePathInWorkspace(payload?.parentDir || payload?.dir || '', { ...options, _resolvedRoots: roots, mustExist: true });
    if (!parentRes.ok) return { ok: false, errorCode: parentRes.errorCode };
    if (!parentRes.isDirectory) return { ok: false, errorCode: 'not_a_directory' };
    if (isProtectedWorkspacePath(parentRes.realPath, parentRes.workspaceRoot, platform) && !sameLocalPath(parentRes.realPath, parentRes.workspaceRoot, platform)) {
      return { ok: false, errorCode: 'protected_path' };
    }
    const nameCheck = validateWorkspaceEntryName(payload?.name);
    if (!nameCheck.ok) return { ok: false, errorCode: nameCheck.errorCode };
    if (nameCheck.name.toLowerCase() === '.git') return { ok: false, errorCode: 'protected_path' };
    const destPath = pathMod.join(parentRes.realPath, nameCheck.name);
    const destCheck = resolvePathInWorkspace(destPath, { ...options, _resolvedRoots: [ { input: parentRes.workspaceRoot, realPath: parentRes.workspaceRoot } ], mustExist: false });
    if (!destCheck.ok) return { ok: false, errorCode: destCheck.errorCode };
    if (destCheck.exists) return { ok: false, errorCode: 'already_exists' };
    try {
      if (action === 'createFolder') fsImpl.mkdirSync(destPath);
      else fsImpl.writeFileSync(destPath, '', { encoding: 'utf8', flag: 'wx' });
      return {
        ok: true,
        action,
        realPath: destPath,
        relativePath: destCheck.relativePath,
        isDirectory: action === 'createFolder',
        name: nameCheck.name
      };
    } catch (err) {
      return buildFsErrorPayload(err, 'create_failed');
    }
  }

  if (action === 'rename') {
    const srcRes = resolvePathInWorkspace(payload?.path || '', { ...options, _resolvedRoots: roots, mustExist: true });
    if (!srcRes.ok) return { ok: false, errorCode: srcRes.errorCode };
    if (isProtectedWorkspacePath(srcRes.realPath, srcRes.workspaceRoot, platform)) {
      return { ok: false, errorCode: 'protected_path' };
    }
    const nameCheck = validateWorkspaceEntryName(payload?.newName);
    if (!nameCheck.ok) return { ok: false, errorCode: nameCheck.errorCode };
    if (nameCheck.name.toLowerCase() === '.git') return { ok: false, errorCode: 'protected_path' };
    const parentDir = pathMod.dirname(srcRes.realPath);
    const destPath = pathMod.join(parentDir, nameCheck.name);
    if (sameLocalPath(srcRes.realPath, destPath, platform) && pathMod.basename(srcRes.realPath) === nameCheck.name) {
      return { ok: true, action: 'rename', unchanged: true, oldPath: srcRes.realPath, realPath: destPath, relativePath: srcRes.relativePath, name: nameCheck.name };
    }
    const destCheck = resolvePathInWorkspace(destPath, { ...options, _resolvedRoots: [{ input: srcRes.workspaceRoot, realPath: srcRes.workspaceRoot }], mustExist: false });
    if (!destCheck.ok) return { ok: false, errorCode: destCheck.errorCode };
    if (destCheck.exists && !sameLocalPath(srcRes.realPath, destPath, platform)) {
      return { ok: false, errorCode: 'already_exists' };
    }
    try {
      fsImpl.renameSync(srcRes.realPath, destPath);
      return {
        ok: true,
        action: 'rename',
        oldPath: srcRes.realPath,
        realPath: destPath,
        relativePath: destCheck.relativePath,
        name: nameCheck.name,
        isDirectory: srcRes.isDirectory
      };
    } catch (err) {
      return buildFsErrorPayload(err, 'rename_failed');
    }
  }

  if (action === 'copy' || action === 'move') {
    const srcPaths = Array.isArray(payload?.paths) ? payload.paths : (payload?.sourcePath ? [payload.sourcePath] : []);
    if (!srcPaths.length) return { ok: false, errorCode: 'invalid_path' };
    const destDirRes = resolvePathInWorkspace(payload?.destDir || '', { ...options, _resolvedRoots: roots, mustExist: true });
    if (!destDirRes.ok) return { ok: false, errorCode: destDirRes.errorCode };
    if (!destDirRes.isDirectory) return { ok: false, errorCode: 'not_a_directory' };
    if (isProtectedWorkspacePath(destDirRes.realPath, destDirRes.workspaceRoot, platform)
        && !sameLocalPath(destDirRes.realPath, destDirRes.workspaceRoot, platform)) {
      return { ok: false, errorCode: 'protected_path' };
    }

    const resolvedSources = [];
    for (const rawSrc of srcPaths) {
      const srcRes = resolvePathInWorkspace(rawSrc, { ...options, _resolvedRoots: roots, mustExist: true });
      if (!srcRes.ok) return { ok: false, errorCode: srcRes.errorCode };
      if (isProtectedWorkspacePath(srcRes.realPath, srcRes.workspaceRoot, platform)) {
        return { ok: false, errorCode: 'protected_path' };
      }
      if (srcRes.isDirectory && isSameOrDescendant(destDirRes.realPath, srcRes.realPath, platform)) {
        return { ok: false, errorCode: 'self_nesting_blocked' };
      }
      const baseName = pathMod.basename(srcRes.realPath);
      if (baseName.toLowerCase() === '.git') {
        return { ok: false, errorCode: 'protected_path' };
      }
      resolvedSources.push({ srcRes, baseName });
    }

    const filteredSources = [];
    const seenSrcKeys = new Set();
    const movedDirPaths = action === 'move'
      ? resolvedSources.filter(x => x.srcRes.isDirectory).map(x => x.srcRes.realPath)
      : [];
    for (const entry of resolvedSources) {
      const srcKey = normalizeWinPathForCompare(entry.srcRes.realPath, platform);
      if (action === 'move') {
        if (seenSrcKeys.has(srcKey)) continue;
        const coveredByParent = movedDirPaths.some(
          dirP => !sameLocalPath(dirP, entry.srcRes.realPath, platform) && isSameOrDescendant(entry.srcRes.realPath, dirP, platform)
        );
        if (coveredByParent) continue;
        seenSrcKeys.add(srcKey);
      }
      filteredSources.push(entry);
    }

    const planned = [];
    const seenMoveTargets = new Set();
    for (const { srcRes, baseName } of filteredSources) {
      if (action === 'move') {
        const targetPath = pathMod.join(destDirRes.realPath, baseName);
        if (isProtectedWorkspacePath(targetPath, destDirRes.workspaceRoot, platform)) {
          return { ok: false, errorCode: 'protected_path' };
        }
        const unchanged = sameLocalPath(srcRes.realPath, targetPath, platform);
        if (!unchanged) {
          const targetKey = normalizeWinPathForCompare(targetPath, platform);
          if (seenMoveTargets.has(targetKey)) return { ok: false, errorCode: 'already_exists' };
          seenMoveTargets.add(targetKey);
          const targetCheck = resolvePathInWorkspace(targetPath, { ...options, _resolvedRoots: [{ input: destDirRes.workspaceRoot, realPath: destDirRes.workspaceRoot }], mustExist: false });
          if (!targetCheck.ok) return { ok: false, errorCode: targetCheck.errorCode };
          if (targetCheck.exists) return { ok: false, errorCode: 'already_exists' };
        }
        planned.push({ srcRes, baseName, targetPath, unchanged });
      } else {
        planned.push({ srcRes, baseName });
      }
    }

    const results = [];
    for (const item of planned) {
      const { srcRes, baseName } = item;
      if (action === 'copy') {
        const targetPath = pickNonCollidingCopyPath(destDirRes.realPath, baseName, fsImpl, platform);
        if (isProtectedWorkspacePath(targetPath, destDirRes.workspaceRoot, platform)) {
          return { ok: false, errorCode: 'protected_path' };
        }
        const created = [];
        try {
          copyTreeSafeSync(srcRes.realPath, targetPath, srcRes.workspaceRoot, fsImpl, platform, 0, created);
          results.push({ oldPath: srcRes.realPath, realPath: targetPath, name: pathMod.basename(targetPath), isDirectory: srcRes.isDirectory });
        } catch (err) {
          rollbackCreatedCopyPaths(created, fsImpl);
          return buildFsErrorPayload(err, 'copy_failed');
        }
      } else {
        const { targetPath, unchanged } = item;
        if (unchanged) {
          results.push({ oldPath: srcRes.realPath, realPath: targetPath, name: baseName, unchanged: true, isDirectory: srcRes.isDirectory });
          continue;
        }
        try {
          fsImpl.renameSync(srcRes.realPath, targetPath);
          results.push({ oldPath: srcRes.realPath, realPath: targetPath, name: baseName, isDirectory: srcRes.isDirectory });
        } catch (err) {
          if (err?.code === 'EXDEV' && srcRes.isFile) {
            let copiedTarget = false;
            try {
              fsImpl.copyFileSync(srcRes.realPath, targetPath, fs.constants.COPYFILE_EXCL);
              copiedTarget = true;
              const srcSt = fsImpl.statSync(srcRes.realPath);
              const dstSt = fsImpl.statSync(targetPath);
              if (srcSt.size !== dstSt.size) {
                try { fsImpl.unlinkSync(targetPath); } catch { }
                return { ok: false, errorCode: 'move_failed', osCode: 'EXDEV' };
              }
              fsImpl.unlinkSync(srcRes.realPath);
              results.push({ oldPath: srcRes.realPath, realPath: targetPath, name: baseName, isDirectory: false });
            } catch (exErr) {
              if (copiedTarget) {
                try { if (lstatExistsSync(targetPath, fsImpl)) fsImpl.unlinkSync(targetPath); } catch { }
              }
              return buildFsErrorPayload(exErr, 'move_failed');
            }
          } else if (err?.code === 'EXDEV') {
            return { ok: false, errorCode: 'cross_device_unsupported', osCode: 'EXDEV' };
          } else {
            return buildFsErrorPayload(err, 'move_failed');
          }
        }
      }
    }
    return { ok: true, action, items: results };
  }

  if (action === 'trash') {
    const srcRes = resolvePathInWorkspace(payload?.path || '', { ...options, _resolvedRoots: roots, mustExist: true });
    if (!srcRes.ok) return { ok: false, errorCode: srcRes.errorCode };
    if (isProtectedWorkspacePath(srcRes.realPath, srcRes.workspaceRoot, platform)) {
      return { ok: false, errorCode: 'protected_path' };
    }
    if (srcRes.isDirectory && payload?.confirmed !== true) {
      let childCount = 0;
      try { childCount = fsImpl.readdirSync(srcRes.realPath).length; } catch { }
      if (childCount > 0) {
        return { ok: false, errorCode: 'confirm_non_empty_dir', needsConfirm: true, isDirectory: true, childCount };
      }
    }
    const trashFn = typeof options.trashItem === 'function'
      ? options.trashItem
      : (typeof options.electronShell?.trashItem === 'function' ? options.electronShell.trashItem.bind(options.electronShell) : null);
    if (!trashFn) {
      return { ok: false, errorCode: 'trash_unavailable' };
    }
    try {
      await trashFn(srcRes.realPath);
      return {
        ok: true,
        action: 'trash',
        realPath: srcRes.realPath,
        relativePath: srcRes.relativePath,
        isDirectory: srcRes.isDirectory
      };
    } catch {
      return { ok: false, errorCode: 'trash_unavailable' };
    }
  }

  if (action === 'readFile') return readWorkspaceFile(payload, options);
  if (action === 'writeFile') return writeWorkspaceFile(payload, options);
  if (action === 'createHtmlPreviewTicket') {
    return createHtmlPreviewTicket(payload?.path || payload?.uri || '', {
      ...options,
      workspaceRoots: Array.isArray(payload?.workspaceRoots) ? payload.workspaceRoots : options.workspaceRoots,
      workspaceRoot: typeof payload?.workspaceRoot === 'string' ? payload.workspaceRoot : options.workspaceRoot,
      allowLocalReadOnly: payload?.allowLocalReadOnly !== false,
      allowScripts: payload?.allowScripts === true
    });
  }
  if (action === 'releaseHtmlPreviewTicket') {
    return releaseHtmlPreviewTicket(payload?.token || '');
  }

  return { ok: false, errorCode: 'unsupported_action' };
}

module.exports = {
  MAX_EDIT_FILE_BYTES,
  MAX_READ_PREVIEW_BYTES,
  MAX_HTML_PREVIEW_TICKETS,
  validateWorkspaceEntryName,
  isSameOrDescendant,
  isProtectedWorkspacePath,
  isUnsafeWorkspaceRoot,
  isSensitiveLocalPath,
  isLoopbackAddress,
  isAllowedLoopbackHostHeader,
  collectRegisteredWorkspaceRoots,
  resolvePathInWorkspace,
  readWorkspaceFile,
  writeWorkspaceFile,
  handleWorkspaceFsAction,
  createHtmlPreviewTicket,
  releaseHtmlPreviewTicket,
  getHtmlPreviewTicketCount,
  isHtmlPreviewServerRunning,
  closeHtmlPreviewServer
};
