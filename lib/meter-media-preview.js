'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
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

async function* mediaFileNames(folder) {
  if (process.platform !== 'win32') {
    const dir = await fs.promises.opendir(folder);
    for await (const entry of dir) if (entry.isFile()) yield entry.name;
    return;
  }

  const { spawn } = require('node:child_process');
  const systemRoot = process.env.SystemRoot;
  if (!systemRoot || !/^[a-z]:[\\/]/i.test(systemRoot)) throw new Error('directory_unavailable');
  const child = spawn(path.join(systemRoot, 'System32', 'cmd.exe'),
    ['/d', '/u', '/c', 'dir', '/b', '/a:-d-h-s-l'], {
      cwd: folder, env: { SystemRoot: systemRoot }, stdio: ['ignore', 'pipe', 'ignore'],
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

function buildSiblingSliceFromSorted(allSortedNames, current, limit, displayFolder) {
  const matchedIdx = allSortedNames.findIndex(n => sameMediaFileName(n, current));
  if (matchedIdx < 0) return null;
  const others = [];
  let truncated = false;
  for (let i = 0; i < allSortedNames.length; i++) {
    if (i === matchedIdx) continue;
    if (others.length < limit - 1) others.push(allSortedNames[i]);
    else truncated = true;
  }
  const names = [...others, current].sort(compare);
  return {
    ok: true,
    truncated,
    index: names.indexOf(current),
    items: names.map(name => ({ name, path: path.join(displayFolder, name), mime: mediaType(name) }))
  };
}

async function scanCompleteDirForCache(scanFolder) {
  const collected = [];
  for await (const name of mediaFileNames(scanFolder)) {
    if (!visibleMedia(name) || /[\\/\x00-\x1f\x7f]/.test(name)) continue;
    if (collected.length >= SIBLING_DIR_CACHE_MAX_ENTRIES) {
      return { complete: false, sortedNames: null };
    }
    collected.push(name);
  }
  collected.sort(compare);
  return { complete: true, sortedNames: collected };
}

async function listSiblingMedia(rawPath, { maxItems = 500 } = {}) {
  const target = await inspect(rawPath);
  if (!target.ok) return target;
  const limit = Number.isInteger(maxItems) ? Math.min(500, Math.max(1, maxItems)) : 500;
  const displayFolder = path.dirname(target.file);
  const scanFolder = path.dirname(target.realFile || target.file);
  const current = path.basename(target.file);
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
    const cachedRes = buildSiblingSliceFromSorted(cached.sortedNames, current, limit, displayFolder);
    if (cachedRes) {
      siblingDirCache.delete(dirKey);
      siblingDirCache.set(dirKey, cached);
      return cachedRes;
    }
  }
  if (dirKey) {
    const flightKey = `${dirKey}|${dirSig}`;
    let flight = siblingDirInFlight.get(flightKey);
    if (!flight) {
      flight = scanCompleteDirForCache(scanFolder);
      siblingDirInFlight.set(flightKey, flight);
      flight.finally(() => {
        if (siblingDirInFlight.get(flightKey) === flight) siblingDirInFlight.delete(flightKey);
      });
    }
    try {
      const scanRes = await flight;
      if (scanRes?.complete && Array.isArray(scanRes.sortedNames)) {
        siblingDirCache.delete(dirKey);
        while (siblingDirCache.size >= SIBLING_DIR_CACHE_MAX) {
          siblingDirCache.delete(siblingDirCache.keys().next().value);
        }
        siblingDirCache.set(dirKey, { atMs: Date.now(), dirSig, sortedNames: scanRes.sortedNames });
        const sliced = buildSiblingSliceFromSorted(scanRes.sortedNames, current, limit, displayFolder);
        if (!sliced) return fail('file_not_found');
        return sliced;
      }
    } catch (err) {
      if (err?.code === 'EACCES' || err?.code === 'EPERM') return fail('permission_denied');
      return fail('directory_unavailable');
    }
  }
  const names = [];
  let truncated = false;
  try {
    let found = false;
    for await (const name of mediaFileNames(scanFolder)) {
      if (!visibleMedia(name) || /[\\/\x00-\x1f\x7f]/.test(name)) continue;
      if (sameMediaFileName(name, current)) {
        found = true;
        continue;
      }
      let lo = 0;
      let hi = names.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (compare(names[mid], name) < 0) lo = mid + 1;
        else hi = mid;
      }
      if (lo < limit - 1) names.splice(lo, 0, name);
      else truncated = true;
      if (names.length >= limit) {
        names.pop();
        truncated = true;
      }
    }
    if (!found) return fail('file_not_found');
  } catch (err) {
    if (err?.code === 'EACCES' || err?.code === 'EPERM') return fail('permission_denied');
    return fail('directory_unavailable');
  }
  names.push(current);
  names.sort(compare);
  return {
    ok: true, truncated, index: names.indexOf(current),
    items: names.map(name => ({ name, path: path.join(displayFolder, name), mime: mediaType(name) }))
  };
}

const IMAGE_LIMIT = 20 * 1024 * 1024;

function hasSvgRoot(text) {
  let rest = text.trimStart();
  while (rest.startsWith('<!--') || rest.startsWith('<?xml') || /^<!doctype\s+svg(?=[\s>])/i.test(rest)) {
    const marker = rest.startsWith('<!--') ? '-->' : '>';
    const end = rest.indexOf(marker);
    if (end < 0) return false;
    rest = rest.slice(end + marker.length).trimStart();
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
      return hasSvgRoot(data.toString('utf8', 0, 8192));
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
      const isLoopback = remote === '127.0.0.1' || remote === '::ffff:127.0.0.1';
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

module.exports = { listSiblingMedia, readLocalMediaSlice, releaseMediaTicket, handleMediaRequest };
