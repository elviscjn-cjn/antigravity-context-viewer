'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFile, execFileSync, spawnSync } = require('child_process');

const MH_MAGIC_64 = 0xfeedfacf;
const FAT_MAGIC = 0xcafebabe;
const FAT_CIGAM = 0xbebafeca;
const LC_SEGMENT_64 = 0x19;
const LC_UUID = 0x1b;
const CPU_TYPE_ARM64 = 0x0100000c;
const CPU_TYPE_X86_64 = 0x01000007;

const MAX_MAC_CACHE_ENTRIES = 128;
const machoParseWeakCache = new WeakMap();
const macIntegrityCache = new Map();
const macEntitlementsCache = new Map();
const injectedFnIds = new WeakMap();
let nextInjectedFnId = 1;

function getInjectedFnId(fn) {
  if (typeof fn !== 'function') return 0;
  let id = injectedFnIds.get(fn);
  if (!id) {
    id = nextInjectedFnId++;
    injectedFnIds.set(fn, id);
  }
  return id;
}

function setBoundedMacCache(map, key, value) {
  if (map.has(key)) {
    map.delete(key);
  } else if (map.size >= MAX_MAC_CACHE_ENTRIES) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
  map.set(key, value);
}

function statMetaSignature(targetPath, statFn = fs.statSync) {
  if (!targetPath) return 'none';
  try {
    const st = statFn(targetPath);
    if (!st) return 'missing';
    return `${st.mtimeMs}:${st.size}`;
  } catch (err) {
    if (err && err.code === 'ENOENT') return 'missing';
    return 'error';
  }
}

function clearMacBinaryCaches() {
  macIntegrityCache.clear();
  macEntitlementsCache.clear();
}

function invalidateMacIntegrityCache(targetPath = null) {
  if (!targetPath) {
    clearMacBinaryCaches();
    return;
  }
  const norm = path.resolve(String(targetPath)).replace(/\\/g, '/').replace(/\/+$/, '');
  for (const key of Array.from(macIntegrityCache.keys())) {
    if (key.includes(norm)) macIntegrityCache.delete(key);
  }
  for (const key of Array.from(macEntitlementsCache.keys())) {
    if (key.startsWith(`${norm}|`)) macEntitlementsCache.delete(key);
  }
}

function isMachO64Buffer(buf) {
  return Buffer.isBuffer(buf) && buf.length >= 64 && buf.readUInt32LE(0) === MH_MAGIC_64;
}

/**
 * 解析 64 位 Mach-O 容器的 CPU 架构、段/节表、UUID 与虚拟地址映射
 * 对损坏、截断、段偏移越界或未知 Load Command 结构严格返回 null，拒绝盲目写入。
 */
function parseMachO64(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 64) return null;
  const magic = buf.readUInt32LE(0);
  if (magic === FAT_MAGIC || magic === FAT_CIGAM) return null;
  if (magic !== MH_MAGIC_64) return null;

  const cputype = buf.readUInt32LE(4);
  const arch = cputype === CPU_TYPE_ARM64 ? 'arm64' : (cputype === CPU_TYPE_X86_64 ? 'x86-64' : null);
  const ncmds = buf.readUInt32LE(16);
  const sizeofcmds = buf.readUInt32LE(20);
  if (ncmds > 4096 || 32 + sizeofcmds > buf.length) return null;

  const cmdsEnd = 32 + sizeofcmds;
  const headerDigest = crypto.createHash('sha256').update(buf.subarray(0, cmdsEnd)).digest('hex');
  const cachedEntry = machoParseWeakCache.get(buf);
  if (cachedEntry && cachedEntry.bufLen === buf.length && cachedEntry.headerDigest === headerDigest) {
    return cachedEntry.parsed;
  }

  const segments = [];
  const sections = [];
  let uuid = null;
  let hasLinkedit = false;
  let textSize = 0;

  let off = 32;
  for (let c = 0; c < ncmds; c++) {
    if (off + 8 > cmdsEnd) return null;
    const cmd = buf.readUInt32LE(off);
    const cmdsize = buf.readUInt32LE(off + 4);
    if (cmdsize < 8 || (cmdsize % 4) !== 0 || off + cmdsize > cmdsEnd) return null;

    if (cmd === LC_UUID) {
      if (cmdsize < 24) return null;
      uuid = buf.subarray(off + 8, off + 24).toString('hex');
    } else if (cmd === LC_SEGMENT_64) {
      if (cmdsize < 72) return null;
      const segname = buf.subarray(off + 8, off + 24).toString('ascii').replace(/\0.*$/, '');
      const vmaddr = buf.readBigUInt64LE(off + 24);
      const vmsize = buf.readBigUInt64LE(off + 32);
      const rawFileoff = buf.readBigUInt64LE(off + 40);
      const rawFilesize = buf.readBigUInt64LE(off + 48);
      const nsects = buf.readUInt32LE(off + 64);

      if (rawFileoff > BigInt(buf.length) || rawFilesize > BigInt(buf.length) || rawFileoff + rawFilesize > BigInt(buf.length)) {
        return null;
      }
      const fileoff = Number(rawFileoff);
      const filesize = Number(rawFilesize);

      if (nsects > 4096 || 72 + nsects * 80 > cmdsize) {
        return null;
      }

      if (segname === '__LINKEDIT') hasLinkedit = true;
      if (segname === '__TEXT') textSize = filesize;
      segments.push({ segname, vmaddr, vmsize, fileoff, filesize });

      let sectOff = off + 72;
      for (let s = 0; s < nsects; s++) {
        if (sectOff + 80 > off + cmdsize) return null;
        const sectname = buf.subarray(sectOff, sectOff + 16).toString('ascii').replace(/\0.*$/, '');
        const sectSeg = buf.subarray(sectOff + 16, sectOff + 32).toString('ascii').replace(/\0.*$/, '');
        const addr = buf.readBigUInt64LE(sectOff + 32);
        const rawSize = buf.readBigUInt64LE(sectOff + 40);
        const offset = buf.readUInt32LE(sectOff + 48);
        const flags = buf.readUInt32LE(sectOff + 64);
        const sectType = flags & 0xff;
        const isZerofill = sectType === 0x1 || sectType === 0xc; // S_ZEROFILL / S_THREAD_LOCAL_ZEROFILL
        if (!isZerofill && offset > 0 && rawSize > 0n) {
          if (BigInt(offset) + rawSize > BigInt(buf.length)) {
            return null;
          }
        }
        const size = Number(rawSize);
        sections.push({ segname: sectSeg, sectname, addr, size, offset });
        sectOff += 80;
      }
    }
    off += cmdsize;
  }

  const fileOffsetToVA = (foff) => {
    for (const s of sections) {
      if (s.size > 0 && s.offset > 0 && foff >= s.offset && foff < s.offset + s.size) {
        return s.addr + BigInt(foff - s.offset);
      }
    }
    for (const seg of segments) {
      if (seg.filesize > 0 && foff >= seg.fileoff && foff < seg.fileoff + seg.filesize) {
        return seg.vmaddr + BigInt(foff - seg.fileoff);
      }
    }
    return 0n;
  };

  const vaToFileOffset = (va) => {
    for (const s of sections) {
      if (s.size > 0 && s.offset > 0 && va >= s.addr && va < s.addr + BigInt(s.size)) {
        const foff = s.offset + Number(va - s.addr);
        return foff >= 0 && foff <= buf.length ? foff : -1;
      }
    }
    for (const seg of segments) {
      if (seg.filesize > 0 && va >= seg.vmaddr && va < seg.vmaddr + BigInt(seg.filesize)) {
        const foff = seg.fileoff + Number(va - seg.vmaddr);
        return foff >= 0 && foff <= buf.length ? foff : -1;
      }
    }
    return -1;
  };

  const buildKey = uuid
    ? `macho:${uuid}:${textSize}`
    : `macho:${arch || 'unknown'}:${textSize}`;

  const parsed = {
    format: 'Mach-O',
    arch,
    cputype,
    uuid,
    buildKey,
    hasLinkedit,
    segments,
    sections,
    fileOffsetToVA,
    vaToFileOffset
  };
  machoParseWeakCache.set(buf, { bufLen: buf.length, headerDigest, parsed });
  return parsed;
}

/**
 * 提取 Mach-O 只读数据区段范围，避免全文件扫描 __text 与 __LINKEDIT
 */
function getMachODataSearchRanges(buf) {
  const info = parseMachO64(buf);
  if (!info || !info.sections.length) return [{ start: 0, end: buf.length }];

  const targetSects = new Set(['__rodata', '__cstring', '__const', '__ustring']);
  const ranges = [];
  for (const s of info.sections) {
    if (s.size <= 0 || s.offset <= 0 || s.offset >= buf.length) continue;
    if (targetSects.has(s.sectname)) {
      ranges.push({ start: s.offset, end: Math.min(buf.length, s.offset + s.size) });
    }
  }
  return ranges.length > 0 ? ranges : [{ start: 0, end: buf.length }];
}

function extractPlistXml(rawOut) {
  const out = String(rawOut || '');
  const idx = out.indexOf('<?xml');
  if (idx !== -1) return out.slice(idx);
  const plistIdx = out.indexOf('<plist');
  if (plistIdx !== -1) return out.slice(plistIdx);
  return null;
}

function extractMachOEntitlementsXmlSync(sourcePath, options = {}) {
  if (!sourcePath || !fs.existsSync(sourcePath)) return null;
  const runSync = typeof options._execFileSync === 'function' ? options._execFileSync : execFileSync;
  const codesignBin = options.codesignBin || 'codesign';
  const normSource = path.resolve(String(sourcePath)).replace(/\\/g, '/').replace(/\/+$/, '');
  const statFn = typeof options._statSync === 'function' ? options._statSync : fs.statSync;
  const metaSig = statMetaSignature(sourcePath, statFn);
  const entCacheKey = `${normSource}|${metaSig}|${codesignBin}|${getInjectedFnId(options._execFileSync)}`;
  if (!options.noCache && metaSig !== 'missing' && metaSig !== 'error') {
    if (macEntitlementsCache.has(entCacheKey)) {
      return macEntitlementsCache.get(entCacheKey);
    }
  }
  let xml = null;
  try {
    const out = runSync(codesignBin, ['-d', '--entitlements', '-', '--xml', sourcePath], {
      encoding: 'utf8',
      timeout: 5000,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true
    });
    xml = extractPlistXml(out);
  } catch (e) {
    const fallbackOut = (e && e.stdout ? String(e.stdout) : '') + (e && e.stderr ? String(e.stderr) : '');
    xml = extractPlistXml(fallbackOut);
  }
  if (!options.noCache && metaSig !== 'missing' && metaSig !== 'error') {
    setBoundedMacCache(macEntitlementsCache, entCacheKey, xml);
  }
  return xml;
}

function extractMachOEntitlementsXmlAsync(sourcePath, options = {}) {
  if (!sourcePath || !fs.existsSync(sourcePath)) return Promise.resolve(null);
  const runAsync = typeof options._execFile === 'function' ? options._execFile : execFile;
  const codesignBin = options.codesignBin || 'codesign';
  return new Promise((resolve) => {
    runAsync(codesignBin, ['-d', '--entitlements', '-', '--xml', sourcePath], {
      encoding: 'utf8',
      timeout: 5000,
      windowsHide: true
    }, (err, stdout, stderr) => {
      const combined = String(stdout || '') + String(stderr || '');
      const xml = extractPlistXml(combined);
      if (xml) return resolve(xml);
      if (err) return resolve(null);
      resolve(null);
    });
  });
}

function resignMachOFileSync(filePath, entitlementsSourcePath = null, options = {}) {
  const runSync = typeof options._execFileSync === 'function' ? options._execFileSync : execFileSync;
  const codesignBin = options.codesignBin || 'codesign';
  const xml = extractMachOEntitlementsXmlSync(entitlementsSourcePath || filePath, options);
  let entPath = null;
  try {
    const args = ['--force', '--sign', '-', '--options', 'runtime'];
    if (xml) {
      entPath = path.join(os.tmpdir(), `ag-ent-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.plist`);
      fs.writeFileSync(entPath, xml, 'utf8');
      args.push('--entitlements', entPath);
    }
    args.push(filePath);
    runSync(codesignBin, args, { encoding: 'utf8', timeout: 30000, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    runSync(codesignBin, ['--verify', '--deep', '--strict', '--verbose=1', filePath], {
      encoding: 'utf8',
      timeout: 15000,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true
    });
    invalidateMacIntegrityCache(filePath);
    return { ok: true, entitlementsPreserved: Boolean(xml), signatureMode: 'ad-hoc' };
  } finally {
    if (entPath) {
      try { fs.unlinkSync(entPath); } catch {}
    }
  }
}

async function resignMachOFileAsync(filePath, entitlementsSourcePath = null, options = {}) {
  const runAsync = typeof options._execFile === 'function' ? options._execFile : execFile;
  const codesignBin = options.codesignBin || 'codesign';
  const xml = await extractMachOEntitlementsXmlAsync(entitlementsSourcePath || filePath, options);
  let entPath = null;
  try {
    const args = ['--force', '--sign', '-', '--options', 'runtime'];
    if (xml) {
      entPath = path.join(os.tmpdir(), `ag-ent-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.plist`);
      await fs.promises.writeFile(entPath, xml, 'utf8');
      args.push('--entitlements', entPath);
    }
    args.push(filePath);
    await new Promise((resolve, reject) => {
      runAsync(codesignBin, args, { encoding: 'utf8', timeout: 30000, windowsHide: true }, (err, _stdout, stderr) => {
        if (err) reject(new Error(stderr || err.message));
        else resolve();
      });
    });
    await new Promise((resolve, reject) => {
      runAsync(codesignBin, ['--verify', '--deep', '--strict', '--verbose=1', filePath], { encoding: 'utf8', timeout: 15000, windowsHide: true }, (err, _stdout, stderr) => {
        if (err) reject(new Error(stderr || err.message));
        else resolve();
      });
    });
    invalidateMacIntegrityCache(filePath);
    return { ok: true, entitlementsPreserved: Boolean(xml), signatureMode: 'ad-hoc' };
  } finally {
    if (entPath) {
      try { await fs.promises.unlink(entPath); } catch {}
    }
  }
}

function shouldResignMachO(buf, options = {}) {
  if (options.skipCodesign === true) return false;
  const info = parseMachO64(buf);
  if (!info) return false;
  if (options.forceCodesign === true) return true;
  if (process.platform !== 'darwin') return false;
  return Boolean(info.hasLinkedit);
}

/**
 * macOS 安全原子写盘（写入临时文件 -> 重签名并校验 -> chmod 0755 -> rename 原子切换 inode；失败则删临时文件保留原文件）
 */
function atomicWriteMachOBinarySync(targetPath, buf, options = {}) {
  const info = parseMachO64(buf);
  if (!info) {
    throw new Error('目标 Mach-O 二进制格式损坏或结构异常，拒绝写入');
  }
  const dir = path.dirname(targetPath);
  const tmpPath = path.join(dir, `${path.basename(targetPath)}.tmp_${process.pid}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`);
  let signResult = { entitlementsPreserved: false, signatureMode: 'unchanged' };
  try {
    fs.writeFileSync(tmpPath, buf);
    try { fs.chmodSync(tmpPath, 0o755); } catch {}
    if (shouldResignMachO(buf, options)) {
      signResult = resignMachOFileSync(tmpPath, options.entitlementsSourcePath || targetPath, options);
    }
    fs.renameSync(tmpPath, targetPath);
    invalidateMacIntegrityCache(targetPath);
    return signResult;
  } catch (err) {
    try { if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath); } catch {}
    throw err;
  }
}

async function atomicWriteMachOBinaryAsync(targetPath, buf, options = {}) {
  const info = parseMachO64(buf);
  if (!info) {
    throw new Error('目标 Mach-O 二进制格式损坏或结构异常，拒绝写入');
  }
  const dir = path.dirname(targetPath);
  const tmpPath = path.join(dir, `${path.basename(targetPath)}.tmp_${process.pid}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`);
  let signResult = { entitlementsPreserved: false, signatureMode: 'unchanged' };
  try {
    await fs.promises.writeFile(tmpPath, buf);
    try { await fs.promises.chmod(tmpPath, 0o755); } catch {}
    if (shouldResignMachO(buf, options)) {
      signResult = await resignMachOFileAsync(tmpPath, options.entitlementsSourcePath || targetPath, options);
    }
    await fs.promises.rename(tmpPath, targetPath);
    invalidateMacIntegrityCache(targetPath);
    return signResult;
  } catch (err) {
    try { await fs.promises.unlink(tmpPath); } catch {}
    throw err;
  }
}

function parsePsOutput(stdout) {
  const procs = [];
  const lineRe = /^\s*(\d+)\s+([A-Za-z]{3}\s+[A-Za-z]{3}\s+\d+\s+\d{2}:\d{2}:\d{2}\s+\d{4})\s+(.+?)\s*$/;
  for (const line of String(stdout || '').split(/\r?\n/)) {
    const m = line.match(lineRe);
    if (!m) continue;
    const pid = Number(m[1]);
    const parsedTime = Date.parse(m[2]);
    const comm = m[3].trim();
    if (Number.isFinite(pid) && pid > 0 && comm) {
      procs.push({
        pid,
        startTimeMs: Number.isFinite(parsedTime) ? parsedTime : null,
        path: comm
      });
    }
  }
  return procs;
}

/**
 * 精确判定进程可执行路径是否为目标 Antigravity language_server（不按宽泛名称误杀其他应用）
 */
function isExactMacLanguageServerProcess(procPath, knownTargetPaths = []) {
  if (!procPath || typeof procPath !== 'string') return false;
  const resolved = path.resolve(procPath.trim());
  if (Array.isArray(knownTargetPaths) && knownTargetPaths.length > 0) {
    for (const kt of knownTargetPaths) {
      if (kt && path.resolve(String(kt)) === resolved) return true;
    }
  }
  const norm = resolved.replace(/\\/g, '/');
  return (
    /\/[^/]*Antigravity[^/]*\.app\/Contents\/Resources\/bin\/language_server$/i.test(norm) ||
    norm.endsWith('/Contents/Resources/app/extensions/antigravity/bin/language_server_darwin_arm64') ||
    norm.endsWith('/Contents/Resources/app/extensions/antigravity/bin/language_server_darwin_x64')
  );
}

function listMacProcessesSync() {
  if (process.platform !== 'darwin') return [];
  try {
    const out = execFileSync('ps', ['-ax', '-o', 'pid=,lstart=,comm='], {
      encoding: 'utf8',
      timeout: 3000,
      env: { ...process.env, LC_ALL: 'C' },
      stdio: ['ignore', 'pipe', 'ignore'],
      windowsHide: true
    });
    return parsePsOutput(out);
  } catch {
    return [];
  }
}

function listMacProcessesAsync() {
  if (process.platform !== 'darwin') return Promise.resolve([]);
  return new Promise((resolve) => {
    execFile('ps', ['-ax', '-o', 'pid=,lstart=,comm='], {
      encoding: 'utf8',
      timeout: 3000,
      env: { ...process.env, LC_ALL: 'C' },
      windowsHide: true
    }, (err, stdout) => {
      if (err) return resolve([]);
      resolve(parsePsOutput(stdout));
    });
  });
}

/**
 * 预检 macOS .app 包的 Info.plist ElectronAsarIntegrity 与 codesign 签名状态
 * 跨平台纯 Node 实现，支持测试环境注入 _platform/_existsSync/_readFileSync/_execFileSync。
 */
function inspectMacAsarIntegrity(asarPath, options = {}) {
  const platform = options._platform || process.platform;
  const existsFn = options._existsSync || fs.existsSync;
  const readFn = options._readFileSync || ((p) => fs.readFileSync(p, 'utf8'));

  const result = {
    isMacAppBundle: false,
    appBundlePath: options.appBundlePath || null,
    plistPath: null,
    plistExists: false,
    hasAsarIntegrity: null,
    integrityAlgorithm: null,
    signatureStatus: 'not_checked',
    teamIdentifier: null,
    hardenedRuntime: null,
    patchRisk: 'safe',
    recommendedEntry: 'node cli.js install',
    reason: '非 macOS .app 结构，无需 ElectronAsarIntegrity 拦截'
  };

  if (!asarPath && !options.appBundlePath) {
    return result;
  }

  let appBundlePath = options.appBundlePath || null;
  if (appBundlePath) {
    const cleanOpt = String(appBundlePath).trim();
    appBundlePath = cleanOpt.length > 1 ? cleanOpt.replace(/[\\/]+$/, '') : cleanOpt;
  }
  if (!appBundlePath && asarPath) {
    const norm = path.resolve(String(asarPath)).replace(/\\/g, '/').replace(/\/+$/, '');
    const m = norm.match(/^(.*?\.app)\/Contents\/Resources\/app\.asar$/i);
    if (m) {
      appBundlePath = path.normalize(m[1]);
    } else if (/\.app$/i.test(norm)) {
      appBundlePath = path.normalize(norm);
    }
  }

  const isMacTarget = Boolean(appBundlePath) || platform === 'darwin' || options.forceMacInspect === true;
  if (!appBundlePath || (!isMacTarget && platform !== 'darwin')) {
    return result;
  }

  result.isMacAppBundle = true;
  result.appBundlePath = appBundlePath;
  const plistPath = path.join(appBundlePath, 'Contents', 'Info.plist');
  result.plistPath = plistPath;

  const hasVirtualFsMock = Boolean((options._existsSync || options._readFileSync) && !options._statSync);
  const canUseIntegrityCache = !hasVirtualFsMock && options.noCache !== true && options.forceRefresh !== true;
  let integrityCacheKey = null;
  if (canUseIntegrityCache) {
    const statFn = typeof options._statSync === 'function' ? options._statSync : fs.statSync;
    const normBundle = path.resolve(String(appBundlePath)).replace(/\\/g, '/').replace(/\/+$/, '');
    const effectiveAsar = (asarPath && /\.asar$/i.test(String(asarPath)))
      ? path.resolve(String(asarPath))
      : path.join(appBundlePath, 'Contents', 'Resources', 'app.asar');
    const plistMeta = statMetaSignature(plistPath, statFn);
    const asarMeta = statMetaSignature(effectiveAsar, statFn);
    const codeResMeta = statMetaSignature(path.join(appBundlePath, 'Contents', '_CodeSignature', 'CodeResources'), statFn);
    const macOsMeta = statMetaSignature(path.join(appBundlePath, 'Contents', 'MacOS'), statFn);
    const execId = getInjectedFnId(options._execFileSync);
    integrityCacheKey = `${platform}|${normBundle}|${plistMeta}|${asarMeta}|${codeResMeta}|${macOsMeta}|${execId}`;
    const cachedIntegrity = macIntegrityCache.get(integrityCacheKey);
    if (cachedIntegrity) {
      return {
        ...cachedIntegrity,
        appBundlePath,
        plistPath
      };
    }
  }

  let plistRaw = null;
  try {
    if (existsFn(plistPath)) {
      result.plistExists = true;
      plistRaw = String(readFn(plistPath, 'utf8') || '');
    }
  } catch {
    result.plistExists = false;
  }

  /**
   * 精确提取 Info.plist XML 中 <key>ElectronAsarIntegrity</key> 紧随的 <dict> 块：
   * - 空 <dict/> 或无有效子项的 <dict></dict> 判定无强制校验；
   * - 仅在该块内提取 algorithm 字段，防止误匹配 Info.plist 其他无关键。
   */
  const parseElectronAsarIntegrityFromXml = (xmlText) => {
    const s = String(xmlText || '');
    const keyMatch = s.match(/<key>\s*ElectronAsarIntegrity\s*<\/key>\s*/i);
    if (!keyMatch || keyMatch.index == null) {
      return { hasAsarIntegrity: false, integrityAlgorithm: null };
    }
    const afterKey = s.slice(keyMatch.index + keyMatch[0].length);
    if (/^<dict\s*\/>/i.test(afterKey)) {
      return { hasAsarIntegrity: false, integrityAlgorithm: null };
    }
    const dictOpen = afterKey.match(/^<dict\b[^>]*>/i);
    if (!dictOpen) {
      return { hasAsarIntegrity: true, integrityAlgorithm: 'SHA256' };
    }
    let depth = 1;
    let pos = dictOpen[0].length;
    const tagRe = /<\/?dict\b[^>]*>/gi;
    tagRe.lastIndex = pos;
    let endIdx = -1;
    let mTag;
    while ((mTag = tagRe.exec(afterKey)) !== null) {
      const token = mTag[0];
      if (/^<dict\b[^>]*\/>$/i.test(token)) continue;
      if (/^<\/dict/i.test(token)) {
        depth -= 1;
        if (depth === 0) {
          endIdx = mTag.index;
          break;
        }
      } else {
        depth += 1;
      }
    }
    const dictBody = endIdx >= 0 ? afterKey.slice(pos, endIdx) : afterKey.slice(pos);
    if (!/<key>\s*[^<\s]+/i.test(dictBody)) {
      return { hasAsarIntegrity: false, integrityAlgorithm: null };
    }
    const algM = dictBody.match(/<key>\s*algorithm\s*<\/key>\s*<string>\s*([^<\s]+)\s*<\/string>/i);
    return {
      hasAsarIntegrity: true,
      integrityAlgorithm: algM ? algM[1] : 'SHA256'
    };
  };

  if (plistRaw !== null) {
    if (plistRaw.startsWith('bplist00')) {
      result.plistFormat = 'binary';
      let convertedXml = null;
      if (platform === 'darwin' || typeof options._execFileSync === 'function') {
        const plutilOpts = { encoding: 'utf8', timeout: 3000, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true };
        try {
          const out = typeof options._execFileSync === 'function'
            ? String(options._execFileSync('plutil', ['-convert', 'xml1', '-o', '-', plistPath], plutilOpts) || '')
            : String(spawnSync('plutil', ['-convert', 'xml1', '-o', '-', plistPath], plutilOpts)?.stdout || '');
          if (out && out.includes('<plist')) convertedXml = out;
        } catch { }
      }
      if (convertedXml !== null) {
        const parsed = parseElectronAsarIntegrityFromXml(convertedXml);
        result.hasAsarIntegrity = parsed.hasAsarIntegrity;
        result.integrityAlgorithm = parsed.integrityAlgorithm;
      } else {
        result.hasAsarIntegrity = null;
      }
    } else {
      result.plistFormat = 'xml';
      const parsed = parseElectronAsarIntegrityFromXml(plistRaw);
      result.hasAsarIntegrity = parsed.hasAsarIntegrity;
      result.integrityAlgorithm = parsed.integrityAlgorithm;
    }
  } else {
    result.hasAsarIntegrity = null;
  }

  if (platform === 'darwin' || typeof options._execFileSync === 'function') {
    const args = ['-dv', '--verbose=4', appBundlePath];
    const spawnOptions = { encoding: 'utf8', timeout: 3000, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true };
    let signOut = '';
    try {
      if (options._execFileSync) {
        signOut = String(options._execFileSync('codesign', args, spawnOptions) || '');
      } else {
        const output = spawnSync('codesign', args, spawnOptions);
        signOut = `${output.stdout || ''}\n${output.stderr || ''}`;
      }
    } catch (err) {
      signOut = String(err?.stderr || err?.stdout || err?.message || '');
    }
    const teamVal = signOut.match(/^TeamIdentifier=([^\r\n]+)/m)?.[1].trim();
    result.teamIdentifier = teamVal && teamVal.toLowerCase() !== 'not set' ? teamVal : null;
    result.hardenedRuntime = /flags=0x[0-9a-f]+\([^)]*\bruntime\b[^)]*\)|Runtime Version/i.test(signOut);
    if (/not signed at all/i.test(signOut)) {
      result.signatureStatus = 'unsigned';
    } else if (/^Signature=adhoc/im.test(signOut)) {
      result.signatureStatus = 'adhoc';
    } else if (result.teamIdentifier || /^(?:Authority=|Signature=signed)/im.test(signOut)) {
      result.signatureStatus = 'signed';
    } else {
      result.signatureStatus = 'unknown';
    }
  }

  if (result.hasAsarIntegrity === true) {
    result.patchRisk = 'blocked_integrity';
    result.recommendedEntry = 'node cli.js watch';
    result.reason = `检测到 macOS ElectronAsarIntegrity (${result.integrityAlgorithm || 'SHA256'})` +
      (result.teamIdentifier ? ` 与官方签名 TeamIdentifier=${result.teamIdentifier}` : '') +
      '，直接改写 app.asar 会导致客户端启动完整性校验失败或破坏系统权限，建议使用免改盘 node cli.js watch';
  } else if (result.signatureStatus === 'signed') {
    result.patchRisk = 'blocked_signature';
    result.recommendedEntry = 'node cli.js watch';
    result.reason = '检测到 macOS 应用包签名，改写 app.asar 会破坏已签名的应用包资源，建议使用免改盘 node cli.js watch';
  } else if (result.hasAsarIntegrity === null || result.signatureStatus === 'unknown') {
    result.patchRisk = 'unknown_signature';
    result.recommendedEntry = 'node cli.js watch';
    result.reason = '无法读取 Info.plist ElectronAsarIntegrity 或 codesign 签名状态，为避免破坏 macOS 完整性校验，优先推荐使用免改盘 node cli.js watch';
  } else {
    result.patchRisk = 'safe';
    result.recommendedEntry = 'node cli.js install';
    result.reason = '未检测到 ElectronAsarIntegrity 强制校验，可执行常规安装';
  }

  if (canUseIntegrityCache && integrityCacheKey) {
    setBoundedMacCache(macIntegrityCache, integrityCacheKey, { ...result });
  }

  return result;
}

/**
 * 在 macOS .app 的 Resources/app.asar 被改写或还原后，按需重签外层 .app Bundle 并校验。
 * 若当前包体已通过 codesign --verify --deep --strict，则保持原签名不变；
 * 仅在签名因资源改动失效且原签名状态为 signed / adhoc 时，保留 entitlements 执行 ad-hoc 重签。
 */
function resignMacAppBundleIfNeeded(asarOrBundlePath, macIntegrity = null, options = {}) {
  const platform = options._platform || process.platform;
  const existsFn = options._existsSync || fs.existsSync;
  const integrity = macIntegrity || inspectMacAsarIntegrity(asarOrBundlePath, options);
  const rawAppPath = integrity?.appBundlePath ? String(integrity.appBundlePath).trim() : '';
  const appBundlePath = rawAppPath.length > 1 ? rawAppPath.replace(/[\\/]+$/, '') : (rawAppPath || null);

  if (platform !== 'darwin' || !integrity?.isMacAppBundle || !appBundlePath) {
    return { attempted: false, ok: false, skipped: true, reason: 'not_mac_app_bundle' };
  }
  if (options.skipMacResign === true) {
    return { attempted: false, ok: false, skipped: true, reason: 'skipped_by_option' };
  }
  if (integrity.signatureStatus !== 'signed' && integrity.signatureStatus !== 'adhoc') {
    return {
      attempted: false,
      ok: false,
      skipped: true,
      reason: integrity.signatureStatus === 'unsigned' ? 'unsigned' : 'unknown_signature',
      signatureStatus: integrity.signatureStatus
    };
  }
  if (typeof options._execFileSync !== 'function' && !existsFn(appBundlePath)) {
    return { attempted: false, ok: false, skipped: true, reason: 'bundle_not_found', appBundlePath };
  }

  const runSync = typeof options._execFileSync === 'function' ? options._execFileSync : execFileSync;
  const codesignBin = options.codesignBin || 'codesign';
  const xattrBin = options.xattrBin || 'xattr';
  const execOpts = { encoding: 'utf8', timeout: 30000, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true };
  const manualCmd = `codesign --force --sign - --preserve-metadata=entitlements ${quotePosixShellArg(appBundlePath)}`;
  invalidateMacIntegrityCache(appBundlePath);
  const verifyArgs = ['--verify', '--deep', '--strict', '--verbose=1', appBundlePath];
  const preserveSignArgs = ['--force', '--sign', '-', '--preserve-metadata=entitlements', appBundlePath];
  const plainSignArgs = ['--force', '--sign', '-', appBundlePath];

  try {
    runSync(codesignBin, verifyArgs, {
      ...execOpts,
      timeout: 15000
    });
    return {
      attempted: false,
      ok: true,
      alreadyValid: true,
      appBundlePath,
      previousSignatureStatus: integrity.signatureStatus,
      previousTeamIdentifier: integrity.teamIdentifier || null,
      signatureStatus: integrity.signatureStatus,
      verified: true
    };
  } catch {
    // 签名已因 app.asar 变更失效，继续执行外层 .app 重签
  }

  const recoverySteps = [];
  let activeSignArgs = preserveSignArgs;
  try {
    runSync(codesignBin, activeSignArgs, execOpts);
    runSync(codesignBin, verifyArgs, { ...execOpts, timeout: 15000 });
    return {
      attempted: true,
      ok: true,
      verified: true,
      recovered: false,
      recoverySteps,
      appBundlePath,
      previousSignatureStatus: integrity.signatureStatus,
      previousTeamIdentifier: integrity.teamIdentifier || null,
      signatureStatus: 'adhoc',
      manualCmd
    };
  } catch (err) {
    const firstMsg = String(err?.stderr || err?.message || err || '').trim();
    const isDetritus = /detritus|resource fork|finder information|subcomponent|sealed resource/i.test(firstMsg);
    const isEntErr = /entitlements|code object is not signed|no code signature/i.test(firstMsg);
    if (isDetritus || isEntErr) {
      if (isDetritus) {
        try {
          runSync(xattrBin, ['-cr', appBundlePath], { ...execOpts, timeout: 10000 });
          recoverySteps.push('cleared_xattr_detritus');
        } catch (xErr) {
          recoverySteps.push(`xattr_failed:${String(xErr?.message || xErr).slice(0, 80)}`);
        }
      }
      if (isEntErr) {
        activeSignArgs = plainSignArgs;
        recoverySteps.push('fallback_without_preserve_entitlements');
      }
      try {
        runSync(codesignBin, activeSignArgs, execOpts);
        runSync(codesignBin, verifyArgs, { ...execOpts, timeout: 15000 });
        return {
          attempted: true,
          ok: true,
          verified: true,
          recovered: true,
          recoverySteps,
          appBundlePath,
          previousSignatureStatus: integrity.signatureStatus,
          previousTeamIdentifier: integrity.teamIdentifier || null,
          signatureStatus: 'adhoc',
          manualCmd
        };
      } catch (retryErr) {
        const retryMsg = String(retryErr?.stderr || retryErr?.message || retryErr || firstMsg).trim();
        if (activeSignArgs === preserveSignArgs && /entitlements|code object is not signed|no code signature/i.test(retryMsg)) {
          recoverySteps.push('fallback_without_preserve_entitlements_after_detritus');
          try {
            runSync(codesignBin, plainSignArgs, execOpts);
            runSync(codesignBin, verifyArgs, { ...execOpts, timeout: 15000 });
            return {
              attempted: true,
              ok: true,
              verified: true,
              recovered: true,
              recoverySteps,
              appBundlePath,
              previousSignatureStatus: integrity.signatureStatus,
              previousTeamIdentifier: integrity.teamIdentifier || null,
              signatureStatus: 'adhoc',
              manualCmd
            };
          } catch (finalErr) {
            return {
              attempted: true,
              ok: false,
              verified: false,
              recovered: false,
              recoverySteps,
              appBundlePath,
              previousSignatureStatus: integrity.signatureStatus,
              previousTeamIdentifier: integrity.teamIdentifier || null,
              error: String(finalErr?.stderr || finalErr?.message || finalErr || retryMsg).trim(),
              manualCmd
            };
          }
        }
        return {
          attempted: true,
          ok: false,
          verified: false,
          recovered: false,
          recoverySteps,
          appBundlePath,
          previousSignatureStatus: integrity.signatureStatus,
          previousTeamIdentifier: integrity.teamIdentifier || null,
          error: retryMsg,
          manualCmd
        };
      }
    }
    return {
      attempted: true,
      ok: false,
      verified: false,
      recovered: false,
      recoverySteps,
      appBundlePath,
      previousSignatureStatus: integrity.signatureStatus,
      previousTeamIdentifier: integrity.teamIdentifier || null,
      error: firstMsg,
      manualCmd
    };
  }
}

function logMacBundleResignResult(resignResult, options = {}) {
  if (options.silent || !resignResult || !resignResult.attempted) return;
  if (resignResult.ok) {
    const teamNote = resignResult.previousTeamIdentifier
      ? `（原 TeamIdentifier=${resignResult.previousTeamIdentifier} 已切换为 adhoc，可能会重新提示系统权限或影响官方签名关联能力）`
      : '';
    console.log(`🔐 [macOS 重签] 已保留 entitlements 完成外层 .app ad-hoc 重签并通过 codesign 校验${teamNote}。`);
    return;
  }
  console.warn(`⚠️ [macOS 重签] 自动重签或校验未通过: ${resignResult.error}`);
  if (resignResult.manualCmd) {
    console.warn(`   👉 请手动执行: ${resignResult.manualCmd}`);
  }
}

/**
 * 解析 Node 版本号三元组（如 "v24.14.0" -> [24, 14, 0]）并比较是否满足最低版本要求
 */
function parseNodeVersionTuple(rawVersion) {
  // 剥离 shell hook 可能混入的 ANSI ESC 颜色控制序列，并从尾行起匹配合法 SemVer
  const stripped = String(rawVersion || '').replace(/\x1b\[[0-9;]*[A-Za-z]/g, '');
  const lines = stripped.split(/\r?\n/);
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const line = lines[i].trim();
    if (!line) continue;
    const m = line.match(/^v?(\d+)\.(\d+)\.(\d+)(?:[-+][^\s]*)?$/);
    if (m) return [Number(m[1]), Number(m[2]), Number(m[3])];
  }
  return null;
}

function compareNodeVersionTuples(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b)) return 0;
  for (let i = 0; i < 3; i++) {
    const diff = (Number(a[i]) || 0) - (Number(b[i]) || 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

function isElectronHostExecPath(execPath) {
  const norm = String(execPath || '').replace(/\\/g, '/').toLowerCase();
  if (!norm) return true;
  if (/\.app\/contents\/macos\//.test(norm)) return true;
  if (/(^|\/)(electron|antigravity|antigravity helper[^/]*)(\.exe)?$/.test(norm)) return true;
  return false;
}

/**
 * 将 Homebrew Cellar 版本化路径（如 /opt/homebrew/Cellar/node/24.14.0/bin/node）
 * 自动归一到同前缀稳定软链入口（如 /opt/homebrew/bin/node 或 /opt/homebrew/opt/node@22/bin/node），
 * 避免用户执行 brew upgrade 后 LaunchAgent / 启动器路径失效.
 */
function preferStableMacNodeAlias(nodePath, detectedVersion, options = {}) {
  const norm = String(nodePath || '').trim().replace(/\\/g, '/').replace(/\/+$/, '');
  const m = norm.match(/^(\/opt\/homebrew|\/usr\/local)\/Cellar\/(node(?:@\d+)?)\/[^/]+\/bin\/node$/i);
  if (!m) return { nodePath, resolvedFromCellar: null };
  const prefix = m[1];
  const formula = m[2];
  const existsFn = typeof options._existsSync === 'function' ? options._existsSync : fs.existsSync;
  const runSync = typeof options._execFileSync === 'function' ? options._execFileSync : execFileSync;

  const stableCandidates = formula.toLowerCase() === 'node'
    ? [`${prefix}/bin/node`, `${prefix}/opt/node/bin/node`]
    : [`${prefix}/opt/${formula}/bin/node`, `${prefix}/bin/node`];

  const targetTuple = parseNodeVersionTuple(detectedVersion);
  for (const stablePath of stableCandidates) {
    let exists = false;
    try { exists = Boolean(existsFn(stablePath)); } catch { exists = false; }
    if (!exists) continue;
    try {
      const out = String(runSync(stablePath, ['-v'], {
        encoding: 'utf8',
        timeout: 3000,
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true
      }) || '').trim();
      const stableTuple = parseNodeVersionTuple(out);
      const sameVer = targetTuple && stableTuple
        ? compareNodeVersionTuples(stableTuple, targetTuple) === 0
        : (Boolean(out) && out === detectedVersion);
      if (sameVer) {
        return { nodePath: stablePath, resolvedFromCellar: nodePath };
      }
    } catch { }
  }
  return { nodePath, resolvedFromCellar: null };
}

/**
 * macOS 多级独立 Node 路径探测与 `-v` 可执行性校验 (Issue #230)
 * 探测顺序：
 * 1. 当前非 Electron 宿主 `process.execPath`
 * 2. `PATH` 中全部 `node`（尊重已激活的 nvm / fnm / Volta / asdf / mise）
 * 3. 版本管理器目录扫描（nvm / fnm / Volta / asdf / mise，版本按 SemVer 降序择优）
 * 4. Homebrew (Apple Silicon / Intel) 与官方 pkg / MacPorts 兜底路径
 * 每个候选都必须通过 `node -v` 真实退出校验且版本 >= minVersion（默认 22.4.0），
 * 跳过损坏（如 dyld: Library not loaded）或过旧的 `/usr/local/bin/node`。
 */
function probeMacStandaloneNodePath(options = {}) {
  const platform = options._platform || process.platform;
  const env = options.env || process.env || {};
  const homeDir = options.homeDir || env.HOME || os.homedir();
  const existsFn = typeof options._existsSync === 'function' ? options._existsSync : fs.existsSync;
  const readdirFn = typeof options._readdirSync === 'function' ? options._readdirSync : fs.readdirSync;
  const readFileFn = typeof options._readFileSync === 'function' ? options._readFileSync : ((p) => fs.readFileSync(p, 'utf8'));
  const readlinkFn = typeof options._readlinkSync === 'function' ? options._readlinkSync : fs.readlinkSync;
  const runSync = typeof options._execFileSync === 'function' ? options._execFileSync : execFileSync;
  const minVersionStr = String(options.minVersion || '22.4.0');
  const minTuple = parseNodeVersionTuple(minVersionStr) || [22, 4, 0];
  const currentExec = options.execPath !== undefined ? options.execPath : process.execPath;

  const excludeVolatilePaths = options.excludeVolatilePaths === true;
  const isVolatileMacPath = (p) => /(?:^|\/)(?:\.cache|library\/caches|fnm_multishells|var\/folders|private\/var\/folders|tmp|temp)(?:\/|$)/i.test(String(p || '').replace(/\\/g, '/'));
  const candidates = [];
  const seen = new Set();
  const addCandidate = (p, source) => {
    const clean = String(p || '').trim();
    if (!clean) return;
    if (excludeVolatilePaths && isVolatileMacPath(clean)) return;
    const normKey = clean.replace(/\/+/g, '/');
    if (seen.has(normKey)) return;
    seen.add(normKey);
    candidates.push({ path: clean, source });
  };

  const normalizeEnvDir = (rawDir) => {
    let s = String(rawDir || '').trim();
    if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
      s = s.slice(1, -1).trim();
    }
    if (!s) return '';
    if (homeDir && (s === '~' || s.startsWith('~/'))) {
      const hPosix = String(homeDir).replace(/\\/g, '/').replace(/\/+$/, '');
      s = s === '~' ? hPosix : `${hPosix}${s.slice(1)}`;
    }
    return s.replace(/\\/g, '/');
  };

  if (env.AG_NODE_PATH) {
    const explicitNode = normalizeEnvDir(env.AG_NODE_PATH);
    // 拦截相对路径（如 ./node），仅接受绝对 POSIX 路径防止当前目录劫持
    if (explicitNode && explicitNode.startsWith('/') && !isElectronHostExecPath(explicitNode)) {
      addCandidate(explicitNode, 'env_ag_node_path');
    }
  }

  if (currentExec && !isElectronHostExecPath(currentExec)) {
    addCandidate(currentExec, 'current_exec');
  }

  const pathVar = String(env.PATH || env.Path || '');
  const sep = platform === 'win32' ? ';' : ':';
  for (const dir of pathVar.split(sep)) {
    const normDir = normalizeEnvDir(dir);
    // 严防相对 PATH 项（如 "." 或 "./bin"）导致误执行当前工作目录下的非受信 ./node
    if (!normDir || !normDir.startsWith('/')) continue;
    addCandidate(path.posix.join(normDir, 'node'), 'env_path');
  }

  if (env.NVM_BIN) {
    const normNvmBin = normalizeEnvDir(env.NVM_BIN);
    if (normNvmBin) addCandidate(path.posix.join(normNvmBin, 'node'), 'nvm_env');
  }
  if (env.FNM_MULTISHELL_PATH) {
    const normFnmMulti = normalizeEnvDir(env.FNM_MULTISHELL_PATH);
    if (normFnmMulti) addCandidate(path.posix.join(normFnmMulti, 'bin', 'node'), 'fnm_env');
  }

  const scanVersionedDir = (baseDir, buildBinPath, source, preferredAlias = '') => {
    try {
      if (!baseDir || !existsFn(baseDir)) return;
      const entries = readdirFn(baseDir);
      if (!Array.isArray(entries)) return;
      const aliasClean = String(preferredAlias || '').trim();
      const aliasExact = aliasClean ? parseNodeVersionTuple(aliasClean) : null;
      const aliasMajorMatch = aliasClean.match(/^v?(\d+)$/i);
      const aliasMajor = aliasMajorMatch ? Number(aliasMajorMatch[1]) : null;
      const parsed = entries
        .map((name) => {
          const s = String(name);
          const isPre = /^v?\d+\.\d+\.\d+-/.test(s.trim());
          return { name: s, tuple: parseNodeVersionTuple(s), isPre };
        })
        .filter((item) => item.tuple !== null)
        .sort((a, b) => {
          const diff = compareNodeVersionTuples(b.tuple, a.tuple);
          if (diff !== 0) return diff;
          if (a.isPre !== b.isPre) return a.isPre ? 1 : -1;
          return 0;
        });
      if (aliasExact || aliasMajor != null) {
        const prefList = parsed.filter((item) => (
          aliasExact
            ? compareNodeVersionTuples(item.tuple, aliasExact) === 0
            : item.tuple[0] === aliasMajor
        ));
        for (const item of prefList) {
          addCandidate(buildBinPath(baseDir, item.name), source);
        }
      }
      for (const item of parsed) {
        addCandidate(buildBinPath(baseDir, item.name), source);
      }
    } catch { }
  };

  const xdgConfigHome = env.XDG_CONFIG_HOME ? normalizeEnvDir(env.XDG_CONFIG_HOME) : '';
  const nvmDirs = Array.from(new Set([
    env.NVM_DIR ? normalizeEnvDir(env.NVM_DIR) : '',
    xdgConfigHome ? path.posix.join(xdgConfigHome.replace(/\\/g, '/'), 'nvm') : '',
    homeDir ? path.posix.join(homeDir.replace(/\\/g, '/'), '.config', 'nvm') : '',
    homeDir ? path.posix.join(homeDir.replace(/\\/g, '/'), '.nvm') : ''
  ].filter(Boolean)));
  for (const nvmDir of nvmDirs) {
    const nvmBasePosix = nvmDir.replace(/\\/g, '/');
    const resolveNvmAliasTarget = (aliasName, depth = 0) => {
      if (!aliasName || depth > 4) return '';
      const clean = String(aliasName).trim();
      if (!clean) return '';
      if (parseNodeVersionTuple(clean) || /^v?\d+$/i.test(clean)) return clean;
      if (clean.includes('..') || clean.startsWith('/')) return '';
      try {
        const aliasPath = path.posix.join(nvmBasePosix, 'alias', clean);
        if (existsFn(aliasPath)) {
          const val = String(readFileFn(aliasPath, 'utf8') || '').trim().split(/\r?\n/)[0].trim();
          if (!val || val === clean) return val;
          return resolveNvmAliasTarget(val, depth + 1) || val;
        }
      } catch { }
      return '';
    };
    const nvmDefaultAlias = resolveNvmAliasTarget('default', 0);
    scanVersionedDir(
      path.posix.join(nvmBasePosix, 'versions', 'node'),
      (b, ver) => path.posix.join(b, ver, 'bin', 'node'),
      'nvm',
      nvmDefaultAlias
    );
  }

  const xdgDataHome = env.XDG_DATA_HOME ? normalizeEnvDir(env.XDG_DATA_HOME) : '';
  const fnmDirs = Array.from(new Set([
    env.FNM_DIR ? normalizeEnvDir(env.FNM_DIR) : '',
    xdgDataHome ? path.posix.join(xdgDataHome.replace(/\\/g, '/'), 'fnm') : '',
    homeDir ? path.posix.join(homeDir.replace(/\\/g, '/'), 'Library', 'Application Support', 'fnm') : '',
    homeDir ? path.posix.join(homeDir.replace(/\\/g, '/'), '.local', 'share', 'fnm') : '',
    homeDir ? path.posix.join(homeDir.replace(/\\/g, '/'), '.fnm') : ''
  ].filter(Boolean)));
  for (const fDir of fnmDirs) {
    const fBasePosix = fDir.replace(/\\/g, '/');
    let fnmDefaultAlias = '';
    try {
      const defAliasPath = path.posix.join(fBasePosix, 'aliases', 'default');
      if (existsFn(defAliasPath)) {
        let linkTarget = '';
        try { linkTarget = String(readlinkFn(defAliasPath) || '').trim(); } catch { }
        const verFromLink = linkTarget.match(/node-versions\/([^/\\]+)/i);
        if (verFromLink && verFromLink[1]) {
          fnmDefaultAlias = verFromLink[1];
        } else {
          const directBin = path.posix.join(defAliasPath, 'bin', 'node');
          if (existsFn(directBin)) addCandidate(directBin, 'fnm_default');
        }
      }
    } catch { }
    scanVersionedDir(
      path.posix.join(fBasePosix, 'node-versions'),
      (b, ver) => path.posix.join(b, ver, 'installation', 'bin', 'node'),
      'fnm',
      fnmDefaultAlias
    );
  }

  const voltaHome = (env.VOLTA_HOME ? normalizeEnvDir(env.VOLTA_HOME) : '') || (homeDir ? path.posix.join(homeDir.replace(/\\/g, '/'), '.volta') : '');
  if (voltaHome) {
    const voltaPosix = voltaHome.replace(/\\/g, '/');
    addCandidate(path.posix.join(voltaPosix, 'bin', 'node'), 'volta');
    scanVersionedDir(
      path.posix.join(voltaPosix, 'tools', 'image', 'node'),
      (b, ver) => path.posix.join(b, ver, 'bin', 'node'),
      'volta_image'
    );
  }
  const asdfDirs = Array.from(new Set([
    env.ASDF_DATA_DIR ? normalizeEnvDir(env.ASDF_DATA_DIR) : '',
    homeDir ? path.posix.join(homeDir.replace(/\\/g, '/'), '.asdf') : ''
  ].filter(Boolean)));
  for (const aDir of asdfDirs) {
    addCandidate(path.posix.join(aDir, 'shims', 'node'), 'asdf');
    scanVersionedDir(
      path.posix.join(aDir, 'installs', 'nodejs'),
      (b, ver) => path.posix.join(b, ver, 'bin', 'node'),
      'asdf_install'
    );
  }
  const miseDirs = Array.from(new Set([
    env.MISE_DATA_DIR ? normalizeEnvDir(env.MISE_DATA_DIR) : '',
    xdgDataHome ? path.posix.join(xdgDataHome.replace(/\\/g, '/'), 'mise') : '',
    homeDir ? path.posix.join(homeDir.replace(/\\/g, '/'), '.local', 'share', 'mise') : ''
  ].filter(Boolean)));
  for (const mDir of miseDirs) {
    addCandidate(path.posix.join(mDir, 'shims', 'node'), 'mise');
    scanVersionedDir(
      path.posix.join(mDir, 'installs', 'node'),
      (b, ver) => path.posix.join(b, ver, 'bin', 'node'),
      'mise_install'
    );
  }
  const nodenvDirs = [
    env.NODENV_ROOT ? normalizeEnvDir(env.NODENV_ROOT) : '',
    homeDir ? path.posix.join(homeDir.replace(/\\/g, '/'), '.nodenv') : ''
  ].filter(Boolean);
  for (const nDir of nodenvDirs) {
    addCandidate(path.posix.join(nDir, 'shims', 'node'), 'nodenv');
    scanVersionedDir(
      path.posix.join(nDir, 'versions'),
      (b, ver) => path.posix.join(b, ver, 'bin', 'node'),
      'nodenv_version'
    );
  }
  const nPrefix = env.N_PREFIX ? normalizeEnvDir(env.N_PREFIX) : '/usr/local';
  if (nPrefix) {
    if (env.N_PREFIX) addCandidate(path.posix.join(nPrefix, 'bin', 'node'), 'n_prefix');
    scanVersionedDir(
      path.posix.join(nPrefix, 'n', 'versions', 'node'),
      (b, ver) => path.posix.join(b, ver, 'bin', 'node'),
      'n_version'
    );
  }

  const scanHomebrewKegDir = (optDir, source) => {
    try {
      if (!optDir || !existsFn(optDir)) return;
      const entries = readdirFn(optDir);
      if (!Array.isArray(entries)) return;
      const kegs = entries
        .map((name) => {
          const m = String(name).match(/^node@(\d+)$/i);
          return m ? { name: String(name), major: Number(m[1]) } : null;
        })
        .filter((item) => item && Number.isFinite(item.major))
        .sort((a, b) => b.major - a.major);
      for (const keg of kegs) {
        addCandidate(path.posix.join(optDir, keg.name, 'bin', 'node'), source);
      }
    } catch { }
  };

  addCandidate('/opt/homebrew/bin/node', 'homebrew_arm64');
  addCandidate('/opt/homebrew/opt/node/bin/node', 'homebrew_arm64_opt');
  scanHomebrewKegDir('/opt/homebrew/opt', 'homebrew_arm64_keg');
  addCandidate('/usr/local/bin/node', 'homebrew_intel_or_pkg');
  addCandidate('/usr/local/opt/node/bin/node', 'homebrew_intel_opt');
  scanHomebrewKegDir('/usr/local/opt', 'homebrew_intel_keg');
  addCandidate('/opt/local/bin/node', 'macports');

  const skippedCandidates = [];
  for (const cand of candidates) {
    let exists = false;
    try { exists = Boolean(existsFn(cand.path)); } catch { exists = false; }
    if (!exists) continue;
    try {
      const out = String(runSync(cand.path, ['-v'], {
        encoding: 'utf8',
        timeout: 3000,
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true
      }) || '').trim();
      const tuple = parseNodeVersionTuple(out);
      if (!tuple) {
        skippedCandidates.push({ path: cand.path, source: cand.source, reason: 'invalid_version_output', detail: out.slice(0, 120) });
        continue;
      }
      if (compareNodeVersionTuples(tuple, minTuple) < 0) {
        skippedCandidates.push({ path: cand.path, source: cand.source, reason: 'version_too_old', version: out, minVersion: minVersionStr });
        continue;
      }
      const cleanVersion = `v${tuple.join('.')}`;
      const stable = preferStableMacNodeAlias(cand.path, cleanVersion, { _existsSync: existsFn, _execFileSync: runSync });
      return {
        ok: true,
        nodePath: stable.nodePath,
        version: cleanVersion,
        source: cand.source,
        resolvedFromCellar: stable.resolvedFromCellar,
        skippedCandidates
      };
    } catch (err) {
      const detail = String(err?.stderr || err?.message || err || '').trim().slice(0, 180);
      skippedCandidates.push({ path: cand.path, source: cand.source, reason: 'exec_failed', detail });
    }
  }

  return {
    ok: false,
    nodePath: null,
    version: null,
    source: null,
    minVersion: minVersionStr,
    skippedCandidates
  };
}

/**
 * macOS 启动器 / `.app` 包 codesign 容错自愈重签 (Issue #230)
 * 1. 可选清理插件历史遗留入口文件（仅白名单如 Contents/MacOS/launch，绝不触碰用户文件）与脏 _CodeSignature 目录；
 * 2. 使用 `codesign --deep --force --sign -` 执行签名并通过 `--verify --deep --strict` 校验；
 * 3. 若命中扩展属性残渣（detritus / resource fork / Finder information）或子组件冲突，自动执行 `xattr -cr` 清理并重试一次。
 */
function quotePosixShellArg(raw) {
  const s = String(raw == null ? '' : raw);
  if (!/[$`"'\\\r\n]/.test(s)) return `"${s}"`;
  return `'${s.replace(/'/g, `'\\''`)}'`;
}

function resignMacAppBundleWithRecovery(appBundlePath, options = {}) {
  const platform = options._platform || process.platform;
  const existsFn = typeof options._existsSync === 'function' ? options._existsSync : fs.existsSync;
  const lstatFn = typeof options._lstatSync === 'function' ? options._lstatSync : fs.lstatSync;
  const unlinkFn = typeof options._unlinkSync === 'function' ? options._unlinkSync : fs.unlinkSync;
  const rmFn = typeof options._rmSync === 'function' ? options._rmSync : fs.rmSync;
  const runSync = typeof options._execFileSync === 'function' ? options._execFileSync : execFileSync;
  const codesignBin = options.codesignBin || 'codesign';
  const xattrBin = options.xattrBin || 'xattr';
  const execOpts = { encoding: 'utf8', timeout: 30000, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true };
  const rawBundleStr = String(appBundlePath || '').trim();
  const normalizedBundlePath = rawBundleStr.length > 1 ? rawBundleStr.replace(/[\\/]+$/, '') : rawBundleStr;
  appBundlePath = normalizedBundlePath;
  if (appBundlePath) invalidateMacIntegrityCache(appBundlePath);
  const quotedBundle = quotePosixShellArg(appBundlePath);
  const manualCmd = `xattr -cr ${quotedBundle} && codesign --deep --force --sign - ${quotedBundle}`;

  if (platform !== 'darwin') {
    return { ok: false, skipped: true, reason: 'not_darwin', recoverySteps: [], manualCmd };
  }
  if (!appBundlePath || (!options._skipExistsCheck && !existsFn(appBundlePath))) {
    return { ok: false, skipped: true, reason: 'bundle_not_found', appBundlePath, recoverySteps: [], manualCmd };
  }

  const recoverySteps = [];
  const staleEntryNames = Array.isArray(options.staleEntryNames) ? options.staleEntryNames : [];
  const activeEntryName = String(options.activeEntryName || '').trim();
  const macOsDir = path.join(appBundlePath, 'Contents', 'MacOS');
  for (const name of staleEntryNames) {
    const cleanName = String(name || '').trim();
    if (!cleanName || cleanName === activeEntryName || cleanName.includes('/') || cleanName.includes('\\') || cleanName.includes('..')) continue;
    const stalePath = path.join(macOsDir, cleanName);
    try {
      let hasStaleEntry = Boolean(existsFn(stalePath));
      if (!hasStaleEntry) {
        // fs.existsSync 对悬空坏软链返回 false，但 codesign 会因残余 symlink 报 unsealed contents，需用 lstat 兜底识别
        try { hasStaleEntry = Boolean(lstatFn(stalePath)); } catch { hasStaleEntry = false; }
      }
      if (hasStaleEntry) {
        unlinkFn(stalePath);
        recoverySteps.push(`removed_stale_entry:${cleanName}`);
      }
    } catch {
      recoverySteps.push(`stale_remove_failed:${cleanName}`);
    }
  }
  if (options.cleanCodeSignatureDir === true) {
    const sigDir = path.join(appBundlePath, 'Contents', '_CodeSignature');
    try {
      if (existsFn(sigDir)) {
        rmFn(sigDir, { recursive: true, force: true });
        recoverySteps.push('removed_stale_codesignature_dir');
      }
    } catch {
      recoverySteps.push('codesignature_remove_failed');
    }
  }

  const baseSignArgs = ['--deep', '--force', '--sign', '-', appBundlePath];
  let activeSignArgs = options.preserveEntitlements === true
    ? ['--deep', '--force', '--sign', '-', '--preserve-metadata=entitlements', appBundlePath]
    : baseSignArgs;
  const verifyArgs = ['--verify', '--deep', '--strict', '--verbose=1', appBundlePath];

  const attemptSignAndVerify = () => {
    runSync(codesignBin, activeSignArgs, execOpts);
    runSync(codesignBin, verifyArgs, { ...execOpts, timeout: 15000 });
  };

  try {
    attemptSignAndVerify();
    return {
      ok: true,
      recovered: recoverySteps.length > 0,
      verified: true,
      appBundlePath,
      recoverySteps,
      manualCmd
    };
  } catch (firstErr) {
    const firstMsg = String(firstErr?.stderr || firstErr?.message || firstErr || '').trim();
    const isEntitlementsErr = options.preserveEntitlements === true
      && /entitlements|code object is not signed|unable to build chain|no code signature/i.test(firstMsg);
    const isRecoverable = isEntitlementsErr
      || /detritus|resource fork|finder information|subcomponent|sealed resource|invalid or unsupported format/i.test(firstMsg);
    if (!isRecoverable) {
      return {
        ok: false,
        recovered: false,
        verified: false,
        appBundlePath,
        recoverySteps,
        error: firstMsg,
        manualCmd
      };
    }

    if (isEntitlementsErr) {
      activeSignArgs = baseSignArgs;
      recoverySteps.push('fallback_without_preserve_entitlements');
    } else {
      try {
        runSync(xattrBin, ['-cr', appBundlePath], { ...execOpts, timeout: 10000 });
        recoverySteps.push('cleared_xattr_detritus');
      } catch (xErr) {
        recoverySteps.push(`xattr_failed:${String(xErr?.message || xErr).slice(0, 80)}`);
      }
    }

    if (options.cleanCodeSignatureDir !== true && /sealed resource|subcomponent|invalid or unsupported format/i.test(firstMsg)) {
      const sigDirRetry = path.join(appBundlePath, 'Contents', '_CodeSignature');
      try {
        if (existsFn(sigDirRetry)) {
          rmFn(sigDirRetry, { recursive: true, force: true });
          recoverySteps.push('removed_stale_codesignature_dir_on_retry');
        }
      } catch {
        recoverySteps.push('codesignature_remove_failed_on_retry');
      }
    }

    try {
      attemptSignAndVerify();
      return {
        ok: true,
        recovered: true,
        verified: true,
        appBundlePath,
        recoverySteps,
        manualCmd
      };
    } catch (secondErr) {
      const secondMsg = String(secondErr?.stderr || secondErr?.message || secondErr || '').trim();
      const canFallbackEntitlementsNow = !isEntitlementsErr
        && options.preserveEntitlements === true
        && /entitlements|code object is not signed|unable to build chain|no code signature/i.test(secondMsg);
      if (canFallbackEntitlementsNow) {
        activeSignArgs = baseSignArgs;
        recoverySteps.push('fallback_without_preserve_entitlements_after_xattr');
        try {
          attemptSignAndVerify();
          return {
            ok: true,
            recovered: true,
            verified: true,
            appBundlePath,
            recoverySteps,
            manualCmd
          };
        } catch (thirdErr) {
          return {
            ok: false,
            recovered: false,
            verified: false,
            appBundlePath,
            recoverySteps,
            error: String(thirdErr?.stderr || thirdErr?.message || thirdErr || '').trim(),
            manualCmd
          };
        }
      }
      return {
        ok: false,
        recovered: false,
        verified: false,
        appBundlePath,
        recoverySteps,
        error: secondMsg,
        manualCmd
      };
    }
  }
}

module.exports = {
  MH_MAGIC_64,
  FAT_MAGIC,
  FAT_CIGAM,
  LC_SEGMENT_64,
  LC_UUID,
  CPU_TYPE_ARM64,
  CPU_TYPE_X86_64,
  clearMacBinaryCaches,
  invalidateMacIntegrityCache,
  isMachO64Buffer,
  parseMachO64,
  getMachODataSearchRanges,
  extractMachOEntitlementsXmlSync,
  extractMachOEntitlementsXmlAsync,
  resignMachOFileSync,
  resignMachOFileAsync,
  atomicWriteMachOBinarySync,
  atomicWriteMachOBinaryAsync,
  parsePsOutput,
  isExactMacLanguageServerProcess,
  listMacProcessesSync,
  listMacProcessesAsync,
  inspectMacAsarIntegrity,
  resignMacAppBundleIfNeeded,
  logMacBundleResignResult,
  parseNodeVersionTuple,
  compareNodeVersionTuples,
  isElectronHostExecPath,
  preferStableMacNodeAlias,
  probeMacStandaloneNodePath,
  resignMacAppBundleWithRecovery
};
