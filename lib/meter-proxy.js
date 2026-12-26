'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');

const DEFAULT_NO_PROXY = 'localhost,127.0.0.1,::1,127.0.0.0/8,10.0.0.0/8,192.168.0.0/16,172.16.0.0/12,100.64.0.0/10,169.254.0.0/16,<local>';

function normalizeRuntimeProxyUrl(rawUrl) {
  const normalized = normalizeProxyUrl(rawUrl);
  if (!normalized) return '';
  return normalized.replace(/^socks5h:\/\//i, 'socks5://');
}

function formatChromiumBypassList(rawBypass) {
  const raw = String(rawBypass ?? '').trim();
  if (!raw) return '';
  const tokens = raw
    .split(/[,;\s]+/)
    .map(s => s.trim())
    .filter(Boolean)
    .filter(s => s.toLowerCase() !== '<-loopback>');
  const seen = new Set(tokens.map(s => s.toLowerCase()));
  for (const mustBypass of ['localhost', '127.0.0.1', '::1']) {
    if (!seen.has(mustBypass)) {
      tokens.unshift(mustBypass);
      seen.add(mustBypass);
    }
  }
  return tokens.join(';');
}

function formatEnvNoProxy(rawBypass) {
  const raw = String(rawBypass ?? '').trim();
  if (!raw) return '';
  const tokens = raw
    .split(/[,;\s]+/)
    .map(s => s.trim())
    .filter(Boolean)
    .filter(s => s.toLowerCase() !== '<-loopback>');
  const seen = new Set(tokens.map(s => s.toLowerCase()));
  for (const mustBypass of ['localhost', '127.0.0.1', '::1']) {
    if (!seen.has(mustBypass)) {
      tokens.unshift(mustBypass);
      seen.add(mustBypass);
    }
  }
  return tokens.join(',');
}

const SYSTEM_PROXY_CACHE_TTL_MS = 60000;
const SYSTEM_PROXY_PROBE_TIMEOUT_MS = 2000;
let cachedSystemProxyEntry = null;
let systemProxyRefreshInFlight = null;
let systemProxyRefreshGeneration = 0;

function normalizeSystemProxyCandidate(raw, fallbackScheme = 'http') {
  const s = String(raw || '').trim();
  if (!s) return null;
  const withScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(s) ? s : `${fallbackScheme}://${s}`;
  const checked = parseAndValidateProxyUrl(withScheme);
  return checked.ok ? normalizeRuntimeProxyUrl(checked.value) : null;
}

function parseWin32SystemProxyOutput(rawOut) {
  const out = String(rawOut || '');
  const enableMatch = out.match(/^\s*ProxyEnable\s+REG_DWORD\s+(?:0x([0-9a-f]+)|(\d+))/im);
  const enabled = enableMatch
    ? (enableMatch[1] ? parseInt(enableMatch[1], 16) : parseInt(enableMatch[2], 10)) === 1
    : false;
  const serverMatch = out.match(/^\s*ProxyServer\s+REG_SZ\s+(.+)$/im);
  const overrideMatch = out.match(/^\s*ProxyOverride\s+REG_SZ\s+(.+)$/im);
  const winNoProxy = overrideMatch && overrideMatch[1] ? formatEnvNoProxy(overrideMatch[1].trim()) : '';
  if (enabled && serverMatch && serverMatch[1]) {
    const rawServer = serverMatch[1].trim();
    if (rawServer.includes('=')) {
      const pairs = rawServer.split(';').map(x => x.trim()).filter(Boolean);
      const map = {};
      for (const pair of pairs) {
        const eq = pair.indexOf('=');
        if (eq > 0) map[pair.slice(0, eq).trim().toLowerCase()] = pair.slice(eq + 1).trim();
      }
      const picked = map.https || map.http || map.socks || map.socks5 || '';
      const scheme = (!map.https && !map.http && (map.socks || map.socks5)) ? 'socks5' : 'http';
      const url = normalizeSystemProxyCandidate(picked, scheme);
      if (url) return { detected: true, source: 'win32_registry', proxyUrl: url, noProxy: winNoProxy };
    } else {
      const url = normalizeSystemProxyCandidate(rawServer, 'http');
      if (url) return { detected: true, source: 'win32_registry', proxyUrl: url, noProxy: winNoProxy };
    }
  }
  return null;
}

function parseDarwinSystemProxyOutput(rawOut) {
  const out = String(rawOut || '');
  const readField = (key) => {
    const m = out.match(new RegExp(`^\\s*${key}\\s*:\\s*(.+)$`, 'm'));
    return m ? m[1].trim() : '';
  };
  const macExceptions = [];
  const excBlock = out.match(/ExceptionsList\s*:\s*<array>\s*\{([\s\S]*?)\}/m);
  if (excBlock && excBlock[1]) {
    const itemRe = /^\s*\d+\s*:\s*(.+)$/gm;
    let mItem;
    while ((mItem = itemRe.exec(excBlock[1])) !== null) {
      const val = String(mItem[1] || '').trim();
      if (val) macExceptions.push(val);
    }
  }
  const macNoProxy = macExceptions.length ? formatEnvNoProxy(macExceptions.join(',')) : '';
  if (readField('HTTPSEnable') === '1' && readField('HTTPSProxy') && readField('HTTPSPort')) {
    const url = normalizeSystemProxyCandidate(`${readField('HTTPSProxy')}:${readField('HTTPSPort')}`, 'http');
    if (url) return { detected: true, source: 'darwin_scutil', proxyUrl: url, noProxy: macNoProxy };
  }
  if (readField('HTTPEnable') === '1' && readField('HTTPProxy') && readField('HTTPPort')) {
    const url = normalizeSystemProxyCandidate(`${readField('HTTPProxy')}:${readField('HTTPPort')}`, 'http');
    if (url) return { detected: true, source: 'darwin_scutil', proxyUrl: url, noProxy: macNoProxy };
  }
  if (readField('SOCKSEnable') === '1' && readField('SOCKSProxy') && readField('SOCKSPort')) {
    const url = normalizeSystemProxyCandidate(`${readField('SOCKSProxy')}:${readField('SOCKSPort')}`, 'socks5');
    if (url) return { detected: true, source: 'darwin_scutil', proxyUrl: url, noProxy: macNoProxy };
  }
  return null;
}

function detectEnvSystemProxy(env) {
  const safeEnv = env || process.env || {};
  const envCand = safeEnv.HTTPS_PROXY || safeEnv.https_proxy || safeEnv.HTTP_PROXY || safeEnv.http_proxy || safeEnv.ALL_PROXY || safeEnv.all_proxy || '';
  const fromEnv = normalizeSystemProxyCandidate(envCand, 'http');
  const envNoProxy = String(safeEnv.NO_PROXY || safeEnv.no_proxy || '').trim();
  if (fromEnv) {
    return { detected: true, source: 'env', proxyUrl: fromEnv, noProxy: envNoProxy ? formatEnvNoProxy(envNoProxy) : '' };
  }
  return { detected: false, source: null, proxyUrl: null, noProxy: '' };
}

function getSystemProxyProbeCommand(platform) {
  if (platform === 'win32') {
    return {
      bin: 'reg.exe',
      args: ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings'],
      parse: parseWin32SystemProxyOutput
    };
  }
  if (platform === 'darwin') {
    return {
      bin: 'scutil',
      args: ['--proxy'],
      parse: parseDarwinSystemProxyOutput
    };
  }
  return null;
}

function execSystemProxyCommandAsync(execFileFn, bin, args, timeoutMs) {
  return new Promise((resolve) => {
    let settled = false;
    let child = null;
    const finish = (out) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(String(out || ''));
    };
    const timer = setTimeout(() => {
      try { child?.kill?.(); } catch { }
      finish('');
    }, timeoutMs);
    if (typeof timer.unref === 'function') timer.unref();
    try {
      child = execFileFn(
        bin,
        args,
        { encoding: 'utf8', timeout: timeoutMs, windowsHide: true, maxBuffer: 512 * 1024 },
        (err, stdout) => {
          if (err) {
            finish('');
            return;
          }
          finish(stdout);
        }
      );
    } catch {
      finish('');
    }
  });
}

function refreshSystemProxyCacheAsync(options = {}) {
  const hasCustomEnvOrPlatform = Boolean(options.platform) || Boolean(options.env);
  const hasCustomExec = typeof options.execFile === 'function';
  const useSharedSlot = options.updateCache === true || (!hasCustomEnvOrPlatform && !hasCustomExec && options.bypassCache !== true);
  if (useSharedSlot && systemProxyRefreshInFlight && options.force !== true) {
    return systemProxyRefreshInFlight;
  }

  const platform = options.platform || process.platform;
  const env = options.env || process.env;
  const execFileFn = hasCustomExec ? options.execFile : require('child_process').execFile;
  const timeoutMs = Number.isFinite(Number(options.timeoutMs)) && Number(options.timeoutMs) > 0
    ? Math.min(10000, Math.round(Number(options.timeoutMs)))
    : SYSTEM_PROXY_PROBE_TIMEOUT_MS;
  const probeSpec = getSystemProxyProbeCommand(platform);
  const generation = systemProxyRefreshGeneration;

  const task = (async () => {
    let parsed = null;
    if (probeSpec) {
      try {
        const out = await execSystemProxyCommandAsync(execFileFn, probeSpec.bin, probeSpec.args, timeoutMs);
        if (out) parsed = probeSpec.parse(out);
      } catch { }
    }
    const result = parsed || detectEnvSystemProxy(env);
    if (useSharedSlot && generation === systemProxyRefreshGeneration) {
      const atMs = Number.isFinite(Number(options.nowMs)) ? Number(options.nowMs) : Date.now();
      cachedSystemProxyEntry = { atMs, result: { ...result } };
    }
    return { ...result };
  })();

  if (useSharedSlot) {
    systemProxyRefreshInFlight = task;
    task.finally(() => {
      if (systemProxyRefreshInFlight === task) {
        systemProxyRefreshInFlight = null;
      }
    });
  }

  return task;
}

function resetSystemProxyCacheForTest() {
  systemProxyRefreshGeneration += 1;
  cachedSystemProxyEntry = null;
  systemProxyRefreshInFlight = null;
}

async function ensureSystemProxyDetectedAsync(options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const emptyResult = { detected: false, source: null, proxyUrl: null, noProxy: '' };
  if (
    opts.useProxy === false
    || opts.allowSystemProxyFallback === false
    || opts.offlineOnly === true
    || typeof opts.fetchImpl === 'function'
    || typeof opts.fetch === 'function'
    || typeof opts.resolveProxy === 'function'
  ) {
    return emptyResult;
  }
  const env = (opts.env && typeof opts.env === 'object') ? opts.env : (process.env || {});
  const isTestIsolation = (
    env.AG_METER_TEST_MODE === '1'
    || env.NODE_ENV === 'test'
    || Boolean(env.NODE_TEST_CONTEXT)
  );
  const hasInjectedAsyncProbe = typeof opts.execFile === 'function';
  if (isTestIsolation && !hasInjectedAsyncProbe && opts.allowSystemProxyProbeInTest !== true) {
    return cachedSystemProxyEntry ? { ...cachedSystemProxyEntry.result } : emptyResult;
  }
  const nowMs = Number.isFinite(Number(opts.nowMs)) ? Number(opts.nowMs) : Date.now();
  if (cachedSystemProxyEntry !== null && opts.force !== true) {
    const ageMs = nowMs - cachedSystemProxyEntry.atMs;
    if (ageMs >= 0 && ageMs < SYSTEM_PROXY_CACHE_TTL_MS) {
      return { ...cachedSystemProxyEntry.result };
    }
  }
  return await refreshSystemProxyCacheAsync({
    ...opts,
    updateCache: opts.updateCache !== false
  });
}

function detectSystemProxy(options = {}) {
  const hasCustomSyncExec = typeof options.execFileSync === 'function';
  const hasCustomAsyncExec = typeof options.execFile === 'function';
  const isCustomContext = Boolean(options.platform) || Boolean(options.env) || hasCustomSyncExec || options.bypassCache === true;
  const isDefaultHotPath = !isCustomContext;
  const nowMs = Number.isFinite(Number(options.nowMs)) ? Number(options.nowMs) : Date.now();
  const env = options.env || process.env;

  if (options.preferCachedSystemProxy === true && !hasCustomSyncExec && options.bypassCache !== true && cachedSystemProxyEntry) {
    const ageMs = nowMs - cachedSystemProxyEntry.atMs;
    if (ageMs >= 0 && ageMs < SYSTEM_PROXY_CACHE_TTL_MS) {
      return { ...cachedSystemProxyEntry.result };
    }
  }

  if (isDefaultHotPath && options.allowSyncProbe !== true) {
    if (cachedSystemProxyEntry) {
      const ageMs = nowMs - cachedSystemProxyEntry.atMs;
      if (ageMs < 0 || ageMs >= SYSTEM_PROXY_CACHE_TTL_MS) {
        void refreshSystemProxyCacheAsync({
          execFile: hasCustomAsyncExec ? options.execFile : undefined,
          timeoutMs: options.timeoutMs,
          nowMs: Number.isFinite(Number(options.nowMs)) ? nowMs : undefined,
          updateCache: true
        }).catch(() => { });
      }
      return { ...cachedSystemProxyEntry.result };
    }
    if (!systemProxyRefreshInFlight) {
      void refreshSystemProxyCacheAsync({
        execFile: hasCustomAsyncExec ? options.execFile : undefined,
        timeoutMs: options.timeoutMs,
        nowMs: Number.isFinite(Number(options.nowMs)) ? nowMs : undefined,
        updateCache: true
      }).catch(() => { });
    }
    return detectEnvSystemProxy(env);
  }

  const platform = options.platform || process.platform;
  const execFileSyncFn = hasCustomSyncExec
    ? options.execFileSync
    : require('child_process').execFileSync;
  const timeoutMs = Number.isFinite(Number(options.timeoutMs)) && Number(options.timeoutMs) > 0
    ? Math.min(10000, Math.round(Number(options.timeoutMs)))
    : SYSTEM_PROXY_PROBE_TIMEOUT_MS;

  const cacheAndReturn = (res) => {
    if (isDefaultHotPath) {
      cachedSystemProxyEntry = { atMs: nowMs, result: { ...res } };
    }
    return res;
  };

  try {
    const probeSpec = getSystemProxyProbeCommand(platform);
    if (probeSpec) {
      const out = String(execFileSyncFn(probeSpec.bin, probeSpec.args, {
        encoding: 'utf8',
        timeout: timeoutMs,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'ignore']
      }) || '');
      const parsed = probeSpec.parse(out);
      if (parsed) return cacheAndReturn(parsed);
    }
  } catch { }

  return cacheAndReturn(detectEnvSystemProxy(env));
}

function resolveEffectiveProxyForRequest(options = {}) {
  if (options.useProxy === false) {
    return { enabled: false, httpProxy: null, noProxy: '', proxySource: 'disabled', strict: false };
  }
  const explicitProxy = options.proxyUrl ? normalizeProxyUrl(options.proxyUrl) : '';
  if (explicitProxy) {
    return {
      enabled: true,
      httpProxy: explicitProxy,
      noProxy: options.noProxy ?? DEFAULT_NO_PROXY,
      proxySource: 'explicit_proxy',
      strict: true
    };
  }
  const pluginCfg = detectProxyConfig(options.proxyConfigOptions || {});
  if (pluginCfg && pluginCfg.enabled && pluginCfg.httpProxy) {
    return {
      enabled: true,
      httpProxy: pluginCfg.httpProxy,
      noProxy: pluginCfg.noProxy ?? DEFAULT_NO_PROXY,
      proxySource: 'plugin_config',
      strict: true
    };
  }
  if (options.allowSystemProxyFallback === false) {
    return { enabled: false, httpProxy: null, noProxy: '', proxySource: 'direct', strict: false };
  }
  const env = options.env || process.env;
  const standaloneCfg = readStandaloneProxyEnvironment(env);
  if (standaloneCfg && standaloneCfg.enabled && standaloneCfg.httpProxy) {
    return {
      enabled: true,
      httpProxy: standaloneCfg.httpProxy,
      noProxy: standaloneCfg.noProxy || DEFAULT_NO_PROXY,
      proxySource: 'standalone_no_tun_env',
      strict: true
    };
  }
  const envCand = env.HTTPS_PROXY || env.https_proxy || env.HTTP_PROXY || env.http_proxy || env.ALL_PROXY || env.all_proxy || '';
  if (envCand && String(envCand).trim()) {
    const withScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(String(envCand).trim())
      ? String(envCand).trim()
      : `http://${String(envCand).trim()}`;
    const checked = parseAndValidateProxyUrl(withScheme);
    if (checked.ok) {
      const envNoProxy = String(env.NO_PROXY || env.no_proxy || '').trim();
      return {
        enabled: true,
        httpProxy: normalizeRuntimeProxyUrl(checked.value),
        noProxy: envNoProxy ? formatEnvNoProxy(envNoProxy) : DEFAULT_NO_PROXY,
        proxySource: 'env_proxy',
        strict: false
      };
    }
  }
  const sysProxy = detectSystemProxy(options.systemProxyOptions || {
    platform: options.platform,
    env: options.env,
    execFileSync: options.execFileSync,
    ...(typeof options.execFile === 'function' ? { execFile: options.execFile } : {}),
    ...(typeof options.allowSyncProbe === 'boolean' ? { allowSyncProbe: options.allowSyncProbe } : {})
  });
  if (sysProxy && sysProxy.detected && sysProxy.proxyUrl) {
    return {
      enabled: true,
      httpProxy: sysProxy.proxyUrl,
      noProxy: sysProxy.noProxy || DEFAULT_NO_PROXY,
      proxySource: sysProxy.source === 'env' ? 'env_proxy' : 'system_proxy',
      strict: false
    };
  }
  return { enabled: false, httpProxy: null, noProxy: '', proxySource: 'direct', strict: false };
}

function parseAndValidateProxyUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string' || !rawUrl.trim()) {
    return { ok: false, errorCode: 'proxy_url_empty', error: '代理地址不能为空（示例：http://127.0.0.1:7897）' };
  }
  const trimmed = normalizeProxyUrl(rawUrl);
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed)) {
    return { ok: false, errorCode: 'proxy_url_invalid_format', error: '代理地址格式错误，请使用 http://127.0.0.1:7897 或 127.0.0.1:7897 格式' };
  }
  try {
    const u = new URL(trimmed);
    const validProto = ['http:', 'https:', 'socks5:', 'socks5h:'].includes(u.protocol);
    if (!validProto || !u.hostname) {
      return { ok: false, errorCode: 'proxy_url_invalid_protocol', error: '代理地址格式错误，需包含有效协议(http/https/socks5)与主机名' };
    }
    if ((u.pathname && u.pathname !== '/') || u.search || u.hash) {
      return { ok: false, errorCode: 'proxy_url_host_port_only', error: '代理地址格式错误，请仅填写协议、主机与端口' };
    }
    const afterProto = trimmed.slice(u.protocol.length + 2);
    const authority = afterProto.split(/[/?#]/)[0];
    const hostPort = authority.includes('@') ? authority.split('@').pop() : authority;
    const colonIdx = hostPort.startsWith('[') ? hostPort.indexOf(']:') : hostPort.lastIndexOf(':');
    let portNum;
    let hasExplicitPort = false;
    if (colonIdx !== -1) {
      const explicitPort = hostPort.startsWith('[') ? hostPort.slice(colonIdx + 2) : hostPort.slice(colonIdx + 1);
      if (!/^\d+$/.test(explicitPort)) {
        return { ok: false, errorCode: 'proxy_url_invalid_port', error: '代理地址格式错误，需包含有效协议(http/https/socks5)与端口(1-65535)' };
      }
      portNum = Number(explicitPort);
      hasExplicitPort = true;
    } else {
      portNum = u.protocol === 'https:' ? 443 : (u.protocol.startsWith('socks') ? 1080 : 80);
    }
    if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
      return { ok: false, errorCode: 'proxy_url_invalid_port', error: '代理地址格式错误，需包含有效协议(http/https/socks5)与端口(1-65535)' };
    }
    const authPart = u.username
      ? `${u.username}${u.password ? `:${u.password}` : ''}@`
      : '';
    const canonicalValue = `${u.protocol}//${authPart}${u.hostname}${hasExplicitPort ? `:${portNum}` : ''}`;
    return {
      ok: true,
      value: canonicalValue,
      protocol: u.protocol,
      hostname: u.hostname,
      port: portNum,
      username: u.username || '',
      password: u.password || '',
      isSocks: u.protocol === 'socks5:' || u.protocol === 'socks5h:'
    };
  } catch {
    return { ok: false, errorCode: 'proxy_url_invalid_format', error: '代理地址格式错误，请检查协议、主机与端口' };
  }
}

function ipToUint32(ip) {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let num = 0;
  for (const p of parts) {
    if (!/^\d+$/.test(p)) return null;
    const n = Number(p);
    if (n < 0 || n > 255) return null;
    num = ((num << 8) | n) >>> 0;
  }
  return num;
}

function stripIpv6ZoneId(raw) {
  const clean = stripHostBrackets(String(raw || '').trim());
  const pctIdx = clean.indexOf('%');
  if (pctIdx > 0 && clean.includes(':')) {
    return clean.slice(0, pctIdx);
  }
  return clean;
}

function ipv6BytesToBigInt(bytes) {
  let val = 0n;
  for (let i = 0; i < 16; i += 1) {
    val = (val << 8n) | BigInt(bytes[i]);
  }
  return val;
}

function extractMappedIpv4Uint32(ipv6Bytes) {
  if (!ipv6Bytes || ipv6Bytes.length !== 16) return null;
  for (let i = 0; i < 10; i += 1) {
    if (ipv6Bytes[i] !== 0) return null;
  }
  if (ipv6Bytes[10] !== 0xff || ipv6Bytes[11] !== 0xff) return null;
  return (((ipv6Bytes[12] << 24) >>> 0) | (ipv6Bytes[13] << 16) | (ipv6Bytes[14] << 8) | ipv6Bytes[15]) >>> 0;
}

function ipv4Uint32ToMappedIpv6BigInt(v4) {
  return (0xffffn << 32n) | BigInt(v4 >>> 0);
}

function matchIpv6Cidr(ipBigInt, netBigInt, prefix) {
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > 128) return false;
  if (prefix === 0) return true;
  const shift = BigInt(128 - prefix);
  return (ipBigInt >> shift) === (netBigInt >> shift);
}

function expandShorthandIpv4Address(rawIp) {
  const clean = String(rawIp || '').trim();
  if (!clean || clean.includes(':')) return null;
  const parts = clean.split('.');
  if (parts.length < 1 || parts.length > 4) return null;
  const normalizedParts = [];
  for (const part of parts) {
    if (!/^\d+$/.test(part) || part.length > 3) return null;
    const num = Number(part);
    if (!Number.isInteger(num) || num < 0 || num > 255) return null;
    normalizedParts.push(String(num));
  }
  while (normalizedParts.length < 4) {
    normalizedParts.push('0');
  }
  return normalizedParts.join('.');
}

function parseCidrEntry(rawEntry) {
  const token = String(rawEntry ?? '').trim().toLowerCase();
  if (!token) return null;
  const slashIdx = token.indexOf('/');
  if (slashIdx <= 0 || token.indexOf('/', slashIdx + 1) !== -1) return null;
  const rawNet = token.slice(0, slashIdx).trim();
  const prefixStr = token.slice(slashIdx + 1).trim();
  if (!rawNet || !/^\d+$/.test(prefixStr)) return null;
  const prefix = Number(prefixStr);
  const cleanNet = stripIpv6ZoneId(stripHostBrackets(rawNet));
  if (!cleanNet) return null;

  if (!cleanNet.includes(':')) {
    if (!Number.isInteger(prefix) || prefix < 0 || prefix > 32) return null;
    const expandedIp = expandShorthandIpv4Address(cleanNet);
    if (!expandedIp) return null;
    const ipNum = ipToUint32(expandedIp);
    if (ipNum === null) return null;
    const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
    const netUint32 = (ipNum & mask) >>> 0;
    return {
      family: 'ipv4',
      version: 4,
      ip: expandedIp,
      prefix,
      cidr: `${expandedIp}/${prefix}`,
      ipUint32: ipNum,
      netUint32,
      maskUint32: mask
    };
  }

  if (!Number.isInteger(prefix) || prefix < 0 || prefix > 128) return null;
  const v6Bytes = parseIpv6ToBytes(cleanNet);
  if (!v6Bytes) return null;
  const netBigInt = ipv6BytesToBigInt(v6Bytes);
  return {
    family: 'ipv6',
    version: 6,
    ip: cleanNet,
    prefix,
    cidr: `${cleanNet}/${prefix}`,
    bytes: v6Bytes,
    netBigInt
  };
}

function matchesRightWildcardPattern(host, hostV4, hostV6BigInt, cleanPattern) {
  if (!cleanPattern || !cleanPattern.includes('*') || cleanPattern.includes(':')) return false;
  const segments = cleanPattern.split('.');
  if (segments.length < 2) return false;
  const firstWildIdx = segments.indexOf('*');
  if (firstWildIdx < 1) return false;
  for (let i = 0; i < firstWildIdx; i += 1) {
    if (!segments[i] || segments[i].includes('*')) return false;
  }
  for (let i = firstWildIdx; i < segments.length; i += 1) {
    if (segments[i] !== '*') return false;
  }
  const prefixSegments = segments.slice(0, firstWildIdx);
  const wildCount = segments.length - firstWildIdx;
  const allNumericPrefix = prefixSegments.every(seg => /^\d+$/.test(seg));

  if (allNumericPrefix) {
    if (prefixSegments.length < 1 || prefixSegments.length > 3 || segments.length > 4) return false;
    const expectedOctets = [];
    for (const seg of prefixSegments) {
      if (seg.length > 3) return false;
      const num = Number(seg);
      if (!Number.isInteger(num) || num < 0 || num > 255) return false;
      expectedOctets.push(num);
    }
    if (hostV4 === null) return false;
    const hostOctets = [
      (hostV4 >>> 24) & 0xff,
      (hostV4 >>> 16) & 0xff,
      (hostV4 >>> 8) & 0xff,
      hostV4 & 0xff
    ];
    for (let i = 0; i < expectedOctets.length; i += 1) {
      if (hostOctets[i] !== expectedOctets[i]) return false;
    }
    return true;
  }

  for (const seg of prefixSegments) {
    if (!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(seg)) return false;
  }
  if (hostV4 !== null || hostV6BigInt !== null) return false;
  const hostSegments = host.split('.');
  if (hostSegments.length < prefixSegments.length + wildCount) return false;
  if (hostSegments.some(seg => !seg)) return false;
  for (let i = 0; i < prefixSegments.length; i += 1) {
    if (hostSegments[i] !== prefixSegments[i]) return false;
  }
  return true;
}

function matchesNoProxy(hostname, noProxyList) {
  const rawHost = stripHostBrackets(String(hostname || '').trim()).toLowerCase();
  const host = stripIpv6ZoneId(rawHost);
  if (!host) return false;
  const raw = String(noProxyList || '').trim();
  if (!raw) return false;

  const hostV4Direct = ipToUint32(host);
  const hostV6Bytes = hostV4Direct === null ? parseIpv6ToBytes(host) : null;
  const hostV6BigInt = hostV6Bytes
    ? ipv6BytesToBigInt(hostV6Bytes)
    : (hostV4Direct !== null ? ipv4Uint32ToMappedIpv6BigInt(hostV4Direct) : null);
  const hostV4 = hostV4Direct !== null ? hostV4Direct : extractMappedIpv4Uint32(hostV6Bytes);

  const tokens = raw.split(/[,;\s]+/).map(s => s.trim().toLowerCase()).filter(Boolean);
  for (const token of tokens) {
    if (token === '*') return true;
    if (token === '<local>' || token === '<-loopback>') {
      if (
        !host.includes('.')
        || host === 'localhost'
        || host === '127.0.0.1'
        || host === '::1'
        || hostV6BigInt === 1n
        || (hostV4 !== null && (hostV4 >>> 24) === 127)
      ) {
        return true;
      }
      continue;
    }
    if (token.includes('/')) {
      const parsedCidr = parseCidrEntry(token);
      if (!parsedCidr) continue;
      if (parsedCidr.version === 4) {
        if (hostV4 !== null && ((hostV4 & parsedCidr.maskUint32) >>> 0) === parsedCidr.netUint32) {
          return true;
        }
        continue;
      }
      if (parsedCidr.version === 6 && hostV6BigInt !== null) {
        if (matchIpv6Cidr(hostV6BigInt, parsedCidr.netBigInt, parsedCidr.prefix)) return true;
      }
      continue;
    }
    let pattern = token;
    if (pattern.startsWith('[')) {
      const closeBracketIdx = pattern.indexOf(']');
      if (closeBracketIdx > 1) {
        pattern = pattern.slice(1, closeBracketIdx);
      } else {
        pattern = pattern.replace(/^\[|\]$/g, '');
      }
    } else {
      const colonIdx = pattern.lastIndexOf(':');
      if (colonIdx > 0 && pattern.indexOf(':') === colonIdx && /^\d+$/.test(pattern.slice(colonIdx + 1))) {
        pattern = pattern.slice(0, colonIdx);
      }
    }
    const cleanPattern = stripIpv6ZoneId(pattern);
    const patV4 = ipToUint32(cleanPattern);
    if (patV4 !== null) {
      if (hostV4 !== null && hostV4 === patV4) return true;
      continue;
    }
    const patV6Bytes = parseIpv6ToBytes(cleanPattern);
    if (patV6Bytes !== null) {
      if (hostV6BigInt !== null && hostV6BigInt === ipv6BytesToBigInt(patV6Bytes)) return true;
      continue;
    }
    if (cleanPattern.includes('*') && !cleanPattern.startsWith('*.')) {
      if (matchesRightWildcardPattern(host, hostV4, hostV6BigInt, cleanPattern)) return true;
      continue;
    }
    if (pattern.startsWith('*.')) pattern = pattern.slice(1);
    if (pattern.includes('*')) continue;
    if (pattern.startsWith('.')) {
      if (host === pattern.slice(1) || host.endsWith(pattern)) return true;
    } else if (host === pattern || host.endsWith('.' + pattern)) {
      return true;
    }
  }
  return false;
}

function getProxyCandidatePaths(customPath = null, options = {}) {
  const candidates = [];
  const env = options.env || process.env;
  const platform = options.platform || process.platform;
  const home = options.homeDir || os.homedir();
  if (env.ANTIGRAVITY_PROXY_CONFIG) {
    candidates.push(path.resolve(env.ANTIGRAVITY_PROXY_CONFIG));
  }
  if (customPath && typeof customPath === 'string') {
    candidates.push(path.resolve(customPath));
  }
  if (env.AG_METER_STATE_DIR) {
    const resolvedState = path.resolve(env.AG_METER_STATE_DIR);
    candidates.push(
      path.join(resolvedState, 'modules.json'),
      path.join(resolvedState, 'proxy.json')
    );
  }
  const localBase = env.LOCALAPPDATA || (platform === 'win32'
    ? path.join(home, 'AppData', 'Local')
    : platform === 'darwin'
      ? path.join(home, 'Library', 'Application Support')
      : (env.XDG_STATE_HOME || path.join(home, '.local', 'state')));

  candidates.push(
    path.join(localBase, 'AntigravityContextMeter', 'modules.json'),
    path.join(localBase, 'AntigravityContextMeter', 'proxy.json'),
    path.join(localBase, 'AntigravityProxyNoTun', 'config.json')
  );
  if (platform !== 'win32' && platform !== 'darwin') {
    const xdgConfigBase = env.XDG_CONFIG_HOME || path.join(home, '.config');
    if (xdgConfigBase !== localBase) {
      candidates.push(
        path.join(xdgConfigBase, 'AntigravityContextMeter', 'modules.json'),
        path.join(xdgConfigBase, 'AntigravityContextMeter', 'proxy.json'),
        path.join(xdgConfigBase, 'AntigravityProxyNoTun', 'config.json')
      );
    }
  }

  return candidates;
}

function normalizeProxyUrl(rawUrl) {
  let s = String(rawUrl || '').trim();
  if (!s) return '';
  const knownProtoMatch = s.match(/^(https?|socks5h?):\/*([^\s/].*)$/i);
  if (knownProtoMatch) {
    s = `${knownProtoMatch[1].toLowerCase()}://${knownProtoMatch[2]}`;
  } else if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(s)) {
    const noProtoHostPort = /^(?:[^@\s/:]+(?::[^@\s/]*)?@)?(?:\[[0-9a-fA-F:]+\]|[A-Za-z0-9.-]+):(\d+)\/?$/;
    if (noProtoHostPort.test(s)) {
      const atIdx = s.lastIndexOf('@');
      const hp = atIdx >= 0 ? s.slice(atIdx + 1) : s;
      const hostPart = hp.startsWith('[') ? hp.slice(0, hp.indexOf(']') + 1) : hp.slice(0, hp.lastIndexOf(':'));
      if (hostPart.toLowerCase() === 'localhost' || hostPart.startsWith('[') || hostPart.includes('.')) {
        s = `http://${s}`;
      }
    }
  }
  return s.replace(/^([a-zA-Z0-9+.-]+:\/\/[^/?#]+)\/+$/, '$1');
}

function detectProxyConfig(options = {}) {
  const candidates = options.candidates || getProxyCandidatePaths(options.configPath, options);
  const fsImpl = options.fs || fs;

  for (const cfgPath of candidates) {
    try {
      if (!fsImpl.existsSync(cfgPath)) continue;
      const content = fsImpl.readFileSync(cfgPath, 'utf8');
      if (!content || !content.trim()) {
        if (path.basename(cfgPath) === 'modules.json') {
          return { detected: true, enabled: false, configPath: cfgPath, parseError: 'empty_file' };
        }
        continue;
      }
      const cfg = JSON.parse(content);
      if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg)) {
        if (path.basename(cfgPath) === 'modules.json') {
          return { detected: true, enabled: false, configPath: cfgPath, parseError: 'invalid_schema' };
        }
        continue;
      }
      const isUnified = path.basename(cfgPath) === 'modules.json';
      if (isUnified && (!cfg.modules || typeof cfg.modules !== 'object' || Array.isArray(cfg.modules))) {
        return { detected: true, enabled: false, configPath: cfgPath, parseError: 'invalid_modules_schema' };
      }
      const proxyNode = (cfg.modules && cfg.modules.proxy && typeof cfg.modules.proxy === 'object' && !Array.isArray(cfg.modules.proxy))
        ? cfg.modules.proxy
        : (isUnified ? null : cfg);

      if (!proxyNode) {
        return { detected: true, enabled: false, configPath: cfgPath, parseError: 'invalid_proxy_schema' };
      }

      if (proxyNode.enabled === false) {
        return {
          detected: true,
          enabled: false,
          configPath: cfgPath
        };
      }

      if (isUnified && proxyNode.enabled !== true) {
        return {
          detected: true,
          enabled: false,
          configPath: cfgPath
        };
      }

      const httpProxy = normalizeProxyUrl(proxyNode.httpProxy || proxyNode.proxyUrl || '');
      if (!httpProxy) {
        if (isUnified) return { detected: true, enabled: false, configPath: cfgPath, parseError: 'missing_proxy_url' };
        continue;
      }

      const rawNoProxy = proxyNode.noProxy !== undefined ? proxyNode.noProxy : proxyNode.bypassList;
      const noProxy = (rawNoProxy !== undefined && rawNoProxy !== null)
        ? String(rawNoProxy).trim()
        : DEFAULT_NO_PROXY;
      const allProxy = normalizeProxyUrl(proxyNode.allProxy || httpProxy) || httpProxy;

      return {
        detected: true,
        enabled: true,
        configPath: cfgPath,
        httpProxy,
        allProxy,
        noProxy
      };
    } catch (e) {
      if (path.basename(cfgPath) === 'modules.json') {
        return { detected: true, enabled: false, configPath: cfgPath, parseError: e?.message || 'parse_error' };
      }
      continue;
    }
  }

  return {
    detected: false,
    enabled: false,
    configPath: null
  };
}

function applyProxyEnvironment(targetEnv = process.env, options = {}) {
  const detected = readStandaloneProxyEnvironment(options.launchEnv || process.env) || detectProxyConfig(options);
  if (!detected.enabled || !detected.httpProxy) {
    return targetEnv;
  }

  const runtimeHttpProxy = normalizeRuntimeProxyUrl(detected.httpProxy);
  const runtimeAllProxy = normalizeRuntimeProxyUrl(detected.allProxy || detected.httpProxy);
  const effectiveNoProxy = detected.noProxy !== undefined && detected.noProxy !== null
    ? formatEnvNoProxy(detected.noProxy)
    : null;
  const override = Boolean(options && options.overrideExisting);

  if (override && targetEnv && targetEnv !== process.env) {
    const managedLower = new Set(['http_proxy', 'https_proxy', 'all_proxy', 'no_proxy']);
    for (const existingKey of Object.keys(targetEnv)) {
      if (managedLower.has(existingKey.toLowerCase()) && existingKey !== existingKey.toUpperCase() && existingKey !== existingKey.toLowerCase()) {
        delete targetEnv[existingKey];
      }
    }
  }

  for (const k of ['HTTP_PROXY', 'http_proxy', 'HTTPS_PROXY', 'https_proxy']) {
    if (override || !targetEnv[k]) targetEnv[k] = runtimeHttpProxy;
  }

  if (runtimeAllProxy) {
    for (const k of ['ALL_PROXY', 'all_proxy']) {
      if (override || !targetEnv[k]) targetEnv[k] = runtimeAllProxy;
    }
  }

  if (effectiveNoProxy !== null) {
    for (const k of ['NO_PROXY', 'no_proxy']) {
      if (effectiveNoProxy) {
        if (override || !targetEnv[k]) targetEnv[k] = effectiveNoProxy;
      } else if (override) {
        delete targetEnv[k];
      }
    }
  }

  if (override) {
    targetEnv.NODE_USE_ENV_PROXY = '1';
  }

  return targetEnv;
}

function readStandaloneProxyEnvironment(env) {
  if (env.AG_METER_NO_TUN_LAUNCH !== '1') return null;
  const httpProxy = normalizeProxyUrl(env.HTTPS_PROXY || env.HTTP_PROXY);
  if (!httpProxy) return null;
  return { enabled: true, httpProxy, allProxy: httpProxy, noProxy: env.NO_PROXY || '' };
}

function buildCliProxyEnv(baseEnv = process.env, options = {}) {
  const env = { ...baseEnv };
  delete env.ELECTRON_RUN_AS_NODE;

  applyProxyEnvironment(env, options);

  delete env.NO_COLOR;
  env.TERM = 'xterm-256color';
  env.COLORTERM = 'truecolor';

  return env;
}

function isLoopbackHost(hostname) {
  const h = String(hostname || '').trim().replace(/^\[|\]$/g, '').toLowerCase();
  if (!h) return false;
  if (h === 'localhost' || h.endsWith('.localhost') || h === '127.0.0.1' || h === '::1' || h === '0:0:0:0:0:0:0:1' || h === '0.0.0.0') {
    return true;
  }
  const net = require('net');
  if (/^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(h) && net.isIPv4(h)) {
    return true;
  }
  const ipv6Bytes = parseIpv6ToBytes(h);
  if (ipv6Bytes && ipv6Bytes.length === 16) {
    let first10Zero = true;
    for (let i = 0; i < 10; i += 1) {
      if (ipv6Bytes[i] !== 0) {
        first10Zero = false;
        break;
      }
    }
    if (first10Zero) {
      if (ipv6Bytes[10] === 0xff && ipv6Bytes[11] === 0xff && ipv6Bytes[12] === 0x7f) {
        return true;
      }
      if (
        ipv6Bytes[10] === 0 && ipv6Bytes[11] === 0
        && ipv6Bytes[12] === 0 && ipv6Bytes[13] === 0
        && ipv6Bytes[14] === 0 && ipv6Bytes[15] === 1
      ) {
        return true;
      }
    }
  }
  return false;
}

const SOCKS5_HANDSHAKE_MAX_BUFFER_BYTES = 4096;

function stripHostBrackets(hostname) {
  const s = String(hostname || '').trim();
  if (s.startsWith('[') && s.endsWith(']')) {
    return s.slice(1, -1);
  }
  return s;
}

function safeDecodePercent(value) {
  const raw = String(value || '');
  if (!raw.includes('%')) return raw;
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw.replace(/(?:%[0-9a-fA-F]{2})+/g, (seq) => {
      try {
        return decodeURIComponent(seq);
      } catch {
        return seq.replace(/%[0-9a-fA-F]{2}/g, (single) => {
          try {
            return decodeURIComponent(single);
          } catch {
            return single;
          }
        });
      }
    });
  }
}

function parseIpv6ToBytes(ipv6Str) {
  const net = require('net');
  const raw = stripHostBrackets(ipv6Str);
  if (net.isIP(raw) !== 6) return null;
  let normalized = raw.toLowerCase();
  const lastColon = normalized.lastIndexOf(':');
  if (lastColon >= 0 && normalized.slice(lastColon + 1).includes('.')) {
    const ipv4Tail = normalized.slice(lastColon + 1);
    if (!net.isIPv4(ipv4Tail)) return null;
    const octets = ipv4Tail.split('.').map(Number);
    const hi = ((octets[0] << 8) | octets[1]).toString(16);
    const lo = ((octets[2] << 8) | octets[3]).toString(16);
    normalized = `${normalized.slice(0, lastColon + 1)}${hi}:${lo}`;
  }
  const doubleColonParts = normalized.split('::');
  if (doubleColonParts.length > 2) return null;
  let groups;
  if (doubleColonParts.length === 2) {
    const left = doubleColonParts[0] ? doubleColonParts[0].split(':') : [];
    const right = doubleColonParts[1] ? doubleColonParts[1].split(':') : [];
    const missing = 8 - (left.length + right.length);
    if (missing < 1) return null;
    groups = [...left, ...new Array(missing).fill('0'), ...right];
  } else {
    groups = normalized.split(':');
    if (groups.length !== 8) return null;
  }
  const buf = Buffer.allocUnsafe(16);
  for (let i = 0; i < 8; i++) {
    const g = groups[i];
    if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
    buf.writeUInt16BE(parseInt(g, 16), i * 2);
  }
  return buf;
}

function formatHostPortForHttpConnect(hostname, port) {
  const net = require('net');
  const cleanHost = stripHostBrackets(hostname);
  if (net.isIP(cleanHost) === 6) {
    return `[${cleanHost}]:${port}`;
  }
  return `${cleanHost}:${port}`;
}

function createProxyAbortError(signal) {
  const reason = signal && signal.reason;
  const msg = reason instanceof Error && reason.message
    ? reason.message
    : (typeof reason === 'string' && reason.trim() ? reason.trim() : 'Request aborted');
  const err = new Error(msg);
  err.name = 'AbortError';
  err.code = 'ABORT_ERR';
  return err;
}

function openSocks5Tunnel(proxyParsed, targetHost, targetPort, timeoutMs, signal = null) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(createProxyAbortError(signal));
      return;
    }
    const net = require('net');
    const proxyHost = stripHostBrackets(proxyParsed.hostname);
    const cleanTargetHost = stripHostBrackets(targetHost);
    const socket = net.connect({ host: proxyHost, port: proxyParsed.port });
    let settled = false;
    let stage = 'greeting';
    let recvBuf = Buffer.alloc(0);

    const onAbort = () => {
      fail(createProxyAbortError(signal));
    };

    const timer = setTimeout(() => {
      fail(new Error(`SOCKS5 代理握手超时 (${proxyHost}:${proxyParsed.port}, ${timeoutMs}ms)`));
    }, timeoutMs);
    if (typeof timer.unref === 'function') timer.unref();

    if (signal && typeof signal.addEventListener === 'function') {
      signal.addEventListener('abort', onAbort, { once: true });
    }

    function cleanupListeners() {
      clearTimeout(timer);
      if (signal && typeof signal.removeEventListener === 'function') {
        signal.removeEventListener('abort', onAbort);
      }
      socket.removeListener('connect', onConnect);
      socket.removeListener('data', onData);
      socket.removeListener('error', onError);
      socket.removeListener('end', onClose);
      socket.removeListener('close', onClose);
    }

    function fail(err) {
      if (settled) return;
      settled = true;
      cleanupListeners();
      socket.once('error', () => { });
      try { socket.destroy(); } catch { }
      reject(err);
    }

    function succeed(leftover) {
      if (settled) {
        socket.once('error', () => { });
        try { socket.destroy(); } catch { }
        return;
      }
      settled = true;
      cleanupListeners();
      if (leftover && leftover.length > 0) {
        socket.unshift(leftover);
      }
      resolve(socket);
    }

    function sendConnectRequest() {
      stage = 'connect';
      const portBuf = Buffer.allocUnsafe(2);
      portBuf.writeUInt16BE(Number(targetPort) || 443, 0);
      let addrPart;
      if (net.isIPv4(cleanTargetHost)) {
        const octets = cleanTargetHost.split('.').map(n => Number(n));
        addrPart = Buffer.from([0x01, ...octets]);
      } else if (net.isIP(cleanTargetHost) === 6) {
        const ipv6Buf = parseIpv6ToBytes(cleanTargetHost);
        if (!ipv6Buf || ipv6Buf.length !== 16) {
          return fail(new Error(`SOCKS5 目标 IPv6 地址非法: ${cleanTargetHost}`));
        }
        addrPart = Buffer.concat([Buffer.from([0x04]), ipv6Buf]);
      } else {
        const hostBuf = Buffer.from(String(cleanTargetHost), 'utf8');
        if (hostBuf.length === 0 || hostBuf.length > 255) {
          return fail(new Error(`SOCKS5 目标主机名长度非法: ${cleanTargetHost}`));
        }
        addrPart = Buffer.concat([Buffer.from([0x03, hostBuf.length]), hostBuf]);
      }
      const reqPacket = Buffer.concat([Buffer.from([0x05, 0x01, 0x00]), addrPart, portBuf]);
      socket.write(reqPacket);
    }

    function onConnect() {
      try {
        const hasAuth = Boolean(proxyParsed.username || proxyParsed.password);
        const greeting = hasAuth
          ? Buffer.from([0x05, 0x02, 0x00, 0x02])
          : Buffer.from([0x05, 0x01, 0x00]);
        socket.write(greeting);
      } catch (err) {
        fail(err);
      }
    }

    function onData(chunk) {
      try {
        if (recvBuf.length + chunk.length > SOCKS5_HANDSHAKE_MAX_BUFFER_BYTES) {
          return fail(new Error(`SOCKS5 代理握手响应超出缓冲上限 (${SOCKS5_HANDSHAKE_MAX_BUFFER_BYTES} 字节)`));
        }
        recvBuf = recvBuf.length ? Buffer.concat([recvBuf, chunk]) : chunk;
        while (!settled) {
          if (stage === 'greeting') {
            if (recvBuf.length < 2) return;
            const ver = recvBuf[0];
            const method = recvBuf[1];
            recvBuf = recvBuf.subarray(2);
            if (ver !== 0x05) {
              return fail(new Error(`SOCKS5 代理版本响应异常: 0x${ver.toString(16)}`));
            }
            if (method === 0x00) {
              sendConnectRequest();
              continue;
            }
            if (method === 0x02) {
              stage = 'auth';
              const uBuf = Buffer.from(safeDecodePercent(proxyParsed.username || ''), 'utf8');
              const pBuf = Buffer.from(safeDecodePercent(proxyParsed.password || ''), 'utf8');
              if (uBuf.length > 255 || pBuf.length > 255) {
                return fail(new Error('SOCKS5 认证用户名或密码过长'));
              }
              const authPacket = Buffer.concat([
                Buffer.from([0x01, uBuf.length]),
                uBuf,
                Buffer.from([pBuf.length]),
                pBuf
              ]);
              socket.write(authPacket);
              continue;
            }
            return fail(new Error(`SOCKS5 代理拒绝认证协商 (method=0x${method.toString(16)})`));
          }

          if (stage === 'auth') {
            if (recvBuf.length < 2) return;
            const authVer = recvBuf[0];
            const status = recvBuf[1];
            recvBuf = recvBuf.subarray(2);
            if (authVer !== 0x01 || status !== 0x00) {
              return fail(new Error(`SOCKS5 代理用户名密码认证失败 (status=${status})`));
            }
            sendConnectRequest();
            continue;
          }

          if (stage === 'connect') {
            if (recvBuf.length < 4) return;
            const ver = recvBuf[0];
            const rep = recvBuf[1];
            const atyp = recvBuf[3];
            if (ver !== 0x05) {
              return fail(new Error(`SOCKS5 响应版本异常: 0x${ver.toString(16)}`));
            }
            if (rep !== 0x00) {
              return fail(new Error(`SOCKS5 代理 CONNECT 失败 (reply=0x${rep.toString(16)})`));
            }
            let totalReplyLen = 0;
            if (atyp === 0x01) totalReplyLen = 4 + 4 + 2;
            else if (atyp === 0x04) totalReplyLen = 4 + 16 + 2;
            else if (atyp === 0x03) {
              if (recvBuf.length < 5) return;
              totalReplyLen = 4 + 1 + recvBuf[4] + 2;
            } else {
              return fail(new Error(`SOCKS5 响应地址类型未知: 0x${atyp.toString(16)}`));
            }
            if (recvBuf.length < totalReplyLen) return;
            const leftover = recvBuf.subarray(totalReplyLen);
            succeed(leftover);
            return;
          }
          return;
        }
      } catch (err) {
        fail(err);
      }
    }

    function onError(err) {
      fail(new Error(`SOCKS5 代理连接失败: ${err?.message || String(err)}`));
    }
    function onClose() {
      fail(new Error('SOCKS5 代理连接在握手完成前意外关闭'));
    }

    socket.on('connect', onConnect);
    socket.on('data', onData);
    socket.on('error', onError);
    socket.on('end', onClose);
    socket.on('close', onClose);
  });
}

function openHttpConnectTunnel(proxyParsed, targetHost, targetPort, timeoutMs, proxyTlsOpts = {}) {
  return new Promise((resolve, reject) => {
    const signal = proxyTlsOpts && proxyTlsOpts.signal ? proxyTlsOpts.signal : null;
    if (signal?.aborted) {
      reject(createProxyAbortError(signal));
      return;
    }
    const http = require('http');
    const https = require('https');
    const httpMod = proxyParsed.protocol === 'https:' ? https : http;
    let settled = false;
    const proxyHost = stripHostBrackets(proxyParsed.hostname);
    const connectTarget = formatHostPortForHttpConnect(targetHost, targetPort);
    const reqHeaders = { Host: connectTarget };
    if (proxyParsed.username || proxyParsed.password) {
      const cred = `${safeDecodePercent(proxyParsed.username || '')}:${safeDecodePercent(proxyParsed.password || '')}`;
      reqHeaders['Proxy-Authorization'] = `Basic ${Buffer.from(cred, 'utf8').toString('base64')}`;
    }
    const connectOpts = {
      host: proxyHost,
      port: proxyParsed.port,
      method: 'CONNECT',
      path: connectTarget,
      headers: reqHeaders
    };
    if (proxyParsed.protocol === 'https:') {
      if (proxyTlsOpts.ca) connectOpts.ca = proxyTlsOpts.ca;
      if (typeof proxyTlsOpts.rejectUnauthorized === 'boolean') {
        connectOpts.rejectUnauthorized = proxyTlsOpts.rejectUnauthorized;
      }
    }

    const connectReq = httpMod.request({ ...connectOpts, agent: false });
    let boundSocket = null;
    const destroySock = (sock) => {
      if (!sock || sock.destroyed) return;
      try { sock.once('error', () => { }); } catch { }
      try { sock.destroy(); } catch { }
    };
    const onAbort = () => {
      finishErr(createProxyAbortError(signal));
    };
    const cleanup = () => {
      clearTimeout(timer);
      if (signal && typeof signal.removeEventListener === 'function') {
        signal.removeEventListener('abort', onAbort);
      }
      connectReq.removeListener('socket', onSocket);
      connectReq.removeListener('connect', onConnect);
      connectReq.removeListener('error', onError);
      connectReq.removeListener('close', onClose);
    };
    const finishErr = (err, extraSocket) => {
      if (settled) {
        destroySock(extraSocket);
        return;
      }
      settled = true;
      cleanup();
      connectReq.on('error', () => { });
      try { connectReq.destroy(); } catch { }
      destroySock(extraSocket);
      destroySock(boundSocket);
      destroySock(connectReq.socket);
      reject(err);
    };
    const timer = setTimeout(() => {
      finishErr(new Error(`HTTP 代理 CONNECT 超时 (${timeoutMs}ms)`));
    }, timeoutMs);
    if (typeof timer.unref === 'function') timer.unref();
    if (signal && typeof signal.addEventListener === 'function') {
      signal.addEventListener('abort', onAbort, { once: true });
    }

    const onSocket = (sock) => {
      boundSocket = sock;
      if (settled) destroySock(sock);
    };
    const onConnect = (res, socket, head) => {
      if (settled) {
        destroySock(socket);
        try { res?.destroy?.(); } catch { }
        return;
      }
      if (res.statusCode === 200) {
        settled = true;
        cleanup();
        if (head && head.length > 0) {
          try { socket.unshift(head); } catch { }
        }
        resolve(socket);
      } else {
        try { res?.destroy?.(); } catch { }
        finishErr(new Error(`HTTP 代理 CONNECT 失败: HTTP ${res.statusCode}`), socket);
      }
    };
    const onError = (err) => {
      finishErr(new Error(`HTTP 代理连接失败: ${err?.message || String(err)}`));
    };
    const onClose = () => {
      if (!settled) {
        finishErr(new Error('HTTP 代理连接在 CONNECT 完成前关闭'));
      }
    };

    connectReq.on('socket', onSocket);
    connectReq.on('connect', onConnect);
    connectReq.on('error', onError);
    connectReq.on('close', onClose);
    connectReq.setTimeout(timeoutMs, () => {
      finishErr(new Error(`HTTP 代理 CONNECT 超时 (${timeoutMs}ms)`));
    });
    connectReq.end();
  });
}

function probeLocalProxySocket(proxyUrl, options = {}) {
  const startedAt = Date.now();
  const checked = parseAndValidateProxyUrl(proxyUrl);
  if (!checked.ok) {
    return Promise.resolve({
      ok: false,
      reachable: false,
      latencyMs: 0,
      protocol: null,
      errorCode: checked.errorCode || 'proxy_url_invalid_format',
      error: checked.error || '代理地址无效'
    });
  }
  const net = require('net');
  const proxyHost = stripHostBrackets(checked.hostname);
  const timeoutMs = Number.isFinite(Number(options.timeoutMs)) && Number(options.timeoutMs) > 0
    ? Math.min(15000, Math.round(Number(options.timeoutMs)))
    : 1500;
  const signal = options.signal || null;
  const connectFn = typeof options._connect === 'function'
    ? options._connect
    : (checked.protocol === 'https:'
      ? (opts) => require('tls').connect({
        ...opts,
        ...(net.isIP(proxyHost) ? {} : { servername: proxyHost }),
        rejectUnauthorized: options.rejectUnauthorized ?? false
      })
      : (opts) => net.connect(opts));

  return new Promise((resolve) => {
    let settled = false;
    let socket = null;
    let timer = null;

    const cleanup = () => {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      if (signal && typeof signal.removeEventListener === 'function') {
        signal.removeEventListener('abort', onAbort);
      }
      if (socket) {
        socket.removeListener('connect', onConnected);
        socket.removeListener('secureConnect', onConnected);
        socket.removeListener('error', onError);
        socket.removeListener('close', onClose);
        socket.removeListener('timeout', onTimeout);
        try { socket.once('error', () => { }); } catch { }
        try { socket.destroy(); } catch { }
      }
    };

    const finish = (result) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve({
        ...result,
        protocol: checked.protocol,
        latencyMs: Math.max(0, Date.now() - startedAt)
      });
    };

    const onAbort = () => {
      finish({ ok: false, reachable: false, errorCode: 'proxy_probe_aborted', error: '代理探测已取消' });
    };
    const onTimeout = () => {
      finish({ ok: false, reachable: false, errorCode: 'proxy_probe_timeout', error: `代理端口连接超时 (${timeoutMs}ms)` });
    };
    const onConnected = () => {
      finish({ ok: true, reachable: true, errorCode: null, error: null });
    };
    const onError = (err) => {
      finish({
        ok: false,
        reachable: false,
        errorCode: err?.code || 'proxy_probe_error',
        error: sanitizeDiagnosticErrorText(err)
      });
    };
    const onClose = () => {
      if (!settled) {
        finish({ ok: false, reachable: false, errorCode: 'proxy_probe_closed', error: '代理探测连接提前关闭' });
      }
    };

    if (signal?.aborted) {
      onAbort();
      return;
    }
    if (signal && typeof signal.addEventListener === 'function') {
      signal.addEventListener('abort', onAbort, { once: true });
    }

    timer = setTimeout(onTimeout, timeoutMs);
    if (typeof timer.unref === 'function') timer.unref();

    try {
      socket = connectFn({ host: proxyHost, port: checked.port });
    } catch (err) {
      onError(err);
      return;
    }
    if (typeof socket.setTimeout === 'function') {
      socket.setTimeout(timeoutMs, onTimeout);
    }
    const connectEvent = checked.protocol === 'https:' ? 'secureConnect' : 'connect';
    socket.once(connectEvent, onConnected);
    socket.once('error', onError);
    socket.once('close', onClose);
  });
}

function classifyRequestTimeoutPhase(err, usedProxyTunnel) {
  const msg = String(err?.message || '').toLowerCase();
  const code = String(err?.code || '').toUpperCase();
  if (/proxy_tunnel|connect 失败|代理.*超时|socks5/i.test(msg)) {
    return 'proxy_tunnel_connect';
  }
  if (usedProxyTunnel && (/请求超时/.test(msg) || code === 'ETIMEDOUT')) {
    return 'tls_or_response';
  }
  if (code === 'ETIMEDOUT' || code === 'ECONNREFUSED' || /connect etimedout|connect econnrefused/i.test(msg)) {
    return 'tcp_connect';
  }
  if (/请求超时|timeout|aborted|socket hang up|econnreset/i.test(msg)) {
    return 'tls_or_response';
  }
  return null;
}

function sanitizeDiagnosticErrorText(err) {
  const msg = String(err?.message || err || '请求失败');
  return msg
    .replace(/([a-zA-Z0-9+.-]+:\/\/)([^/@\s]+@)/g, '$1')
    .replace(/(code|access_token|refresh_token|id_token|client_secret|authorization)=([^&\s"']+)/gi, '$1=<REDACTED>')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer <REDACTED>');
}

function requestWithProxyTunnel(urlStr, options = {}) {
  return new Promise((resolve, reject) => {
    try {
      const http = require('http');
      const https = require('https');
      const net = require('net');
      const tls = require('tls');
      const startMs = Date.now();
      const timeoutMs = Number(options.timeoutMs) || 15000;
      const deadlineMs = startMs + timeoutMs;
      const maxBytes = Number.isFinite(options.maxBytes) && options.maxBytes > 0 ? options.maxBytes : (4 * 1024 * 1024);
      const parsedUrl = new URL(urlStr);
      const cleanTargetHost = stripHostBrackets(parsedUrl.hostname);
      const isHttps = parsedUrl.protocol === 'https:';
      const targetPort = Number(parsedUrl.port) || (isHttps ? 443 : 80);
      const stage = options.stage || 'request';
      const signal = options.signal || null;

      const proxyInfo = resolveEffectiveProxyForRequest(options);
      const loopback = isLoopbackHost(parsedUrl.hostname);
      const pluginProxyConfigured = Boolean(!loopback && proxyInfo && proxyInfo.enabled && proxyInfo.httpProxy);
      const bypassMatched = loopback
        ? true
        : (pluginProxyConfigured ? Boolean(matchesNoProxy(parsedUrl.hostname, proxyInfo.noProxy)) : false);
      const parsedProxy = pluginProxyConfigured && !bypassMatched
        ? parseAndValidateProxyUrl(proxyInfo.httpProxy)
        : null;
      const willUseProxyTunnel = Boolean(pluginProxyConfigured && !bypassMatched);
      const strictProxyMode = Boolean(proxyInfo && proxyInfo.strict);

      const diag = {
        stage,
        targetHost: parsedUrl.hostname,
        targetPort,
        proxySource: loopback
          ? 'loopback_direct'
          : (willUseProxyTunnel ? (proxyInfo.proxySource || 'plugin_config') : (bypassMatched ? 'plugin_bypass' : (options.useProxy === false ? 'disabled' : 'direct'))),
        proxyProtocol: parsedProxy?.ok ? parsedProxy.protocol : 'direct',
        proxyEndpoint: (pluginProxyConfigured && !bypassMatched) ? redactProxyUrl(proxyInfo.httpProxy) : null,
        bypassMatched,
        timeoutPhase: null,
        durationMs: 0,
        httpStatus: null,
        errorCode: null
      };

      let settled = false;
      let activeAbortCleanup = null;

      const cleanupSignalListener = () => {
        if (signal && typeof signal.removeEventListener === 'function') {
          signal.removeEventListener('abort', onExternalAbort);
        }
      };

      const finishReject = (err) => {
        if (settled) return;
        settled = true;
        cleanupSignalListener();
        diag.durationMs = Date.now() - startMs;
        diag.timeoutPhase = diag.timeoutPhase || classifyRequestTimeoutPhase(err, willUseProxyTunnel);
        diag.errorCode = err?.code || diag.timeoutPhase || 'REQUEST_FAILED';
        const wrapped = (err instanceof Error) ? err : new Error(String(err || '请求失败'));
        if (!wrapped.diagnostics) wrapped.diagnostics = { ...diag };
        if (diag.stage && !wrapped.stage) wrapped.stage = diag.stage;
        if (diag.targetHost && !wrapped.targetHost) wrapped.targetHost = diag.targetHost;
        reject(wrapped);
      };

      const onExternalAbort = () => {
        const abortErr = createProxyAbortError(signal);
        if (typeof activeAbortCleanup === 'function') {
          try { activeAbortCleanup(abortErr); } catch { }
        }
        finishReject(abortErr);
      };

      if (signal?.aborted) {
        onExternalAbort();
        return;
      }
      if (signal && typeof signal.addEventListener === 'function') {
        signal.addEventListener('abort', onExternalAbort, { once: true });
      }

      const doRequest = (tunnelSocket) => {
        if (settled || signal?.aborted) {
          if (tunnelSocket && !tunnelSocket.destroyed) {
            try { tunnelSocket.once('error', () => { }); } catch { }
            try { tunnelSocket.destroy(); } catch { }
          }
          if (!settled) onExternalAbort();
          return;
        }
        let tunnelAgent = null;
        let activeReq = null;
        let activeRes = null;
        let totalTimer = null;
        const clearTotalTimer = () => {
          if (totalTimer) {
            clearTimeout(totalTimer);
            totalTimer = null;
          }
        };
        const destroyTunnelSocket = () => {
          if (tunnelSocket && !tunnelSocket.destroyed) {
            try { tunnelSocket.once('error', () => { }); } catch { }
            try { tunnelSocket.destroy(); } catch { }
          }
        };
        const cleanupOnFailure = (errForReq) => {
          clearTotalTimer();
          try { activeReq?.setTimeout?.(0); } catch { }
          try { activeRes?.destroy?.(); } catch { }
          try { activeReq?.socket?.once?.('error', () => { }); activeReq?.socket?.destroy?.(); } catch { }
          try { activeReq?.destroy?.(errForReq); } catch { }
          destroyTunnelSocket();
          if (tunnelAgent && typeof tunnelAgent.destroy === 'function') {
            try { tunnelAgent.destroy(); } catch { }
          }
        };
        activeAbortCleanup = (abortErr) => {
          cleanupOnFailure(abortErr);
        };

        const remainingMs = deadlineMs - Date.now();
        if (remainingMs <= 0) {
          cleanupOnFailure();
          const timeoutErr = new Error(`请求超时 (${cleanTargetHost}, ${timeoutMs}ms)`);
          timeoutErr.code = 'ETIMEDOUT';
          return finishReject(timeoutErr);
        }

        try {
          const method = String(options.method || 'GET').toUpperCase();
          const headers = Object.assign({}, options.headers || {});
          const bodyBuf = options.body !== undefined && options.body !== null
            ? (Buffer.isBuffer(options.body) ? options.body : Buffer.from(String(options.body), 'utf8'))
            : null;
          if (bodyBuf && !Object.keys(headers).some(k => k.toLowerCase() === 'content-length')) {
            headers['Content-Length'] = bodyBuf.length;
          }

          const reqOpts = {
            hostname: cleanTargetHost,
            port: targetPort,
            path: `${parsedUrl.pathname}${parsedUrl.search}`,
            method,
            headers
          };
          if (isHttps) {
            if (options.ca) reqOpts.ca = options.ca;
            if (typeof options.rejectUnauthorized === 'boolean') reqOpts.rejectUnauthorized = options.rejectUnauthorized;
          }
          const transport = isHttps ? https : http;
          if (tunnelSocket) {
            tunnelAgent = new transport.Agent({ keepAlive: false });
            tunnelAgent.createConnection = () => {
              if (!isHttps) return tunnelSocket;
              const tlsOpts = { socket: tunnelSocket };
              if (!net.isIP(cleanTargetHost)) tlsOpts.servername = cleanTargetHost;
              if (options.ca) tlsOpts.ca = options.ca;
              if (typeof options.rejectUnauthorized === 'boolean') tlsOpts.rejectUnauthorized = options.rejectUnauthorized;
              return tls.connect(tlsOpts);
            };
            reqOpts.agent = tunnelAgent;
          }
          const req = transport.request(reqOpts, (res) => {
            activeRes = res;
            diag.httpStatus = res.statusCode || null;
            const chunks = [];
            let totalBytes = 0;
            let oversized = false;
            res.on('data', (chunk) => {
              totalBytes += chunk.length;
              if (totalBytes > maxBytes) {
                if (!oversized) {
                  oversized = true;
                  try { res.destroy(); } catch { }
                  try { req.destroy(); } catch { }
                  cleanupOnFailure();
                  finishReject(new Error(`响应体超出大小限制 (>${maxBytes} 字节)`));
                }
                return;
              }
              chunks.push(chunk);
            });
            res.on('end', () => {
              clearTotalTimer();
              if (settled || oversized) return;
              if (res.complete === false || res.aborted) {
                cleanupOnFailure();
                return finishReject(new Error('响应流未完整结束'));
              }
              settled = true;
              activeAbortCleanup = null;
              cleanupSignalListener();
              if (tunnelAgent && typeof tunnelAgent.destroy === 'function') {
                try { tunnelAgent.destroy(); } catch { }
              }
              destroyTunnelSocket();
              diag.durationMs = Date.now() - startMs;
              const rawBuf = Buffer.concat(chunks);
              const text = options.binary ? '' : rawBuf.toString('utf8');
              let json = null;
              if (!options.binary) {
                try { json = text ? JSON.parse(text) : null; } catch { }
              }
              resolve({
                ok: res.statusCode >= 200 && res.statusCode < 300,
                status: res.statusCode,
                headers: res.headers,
                text,
                json,
                ...(options.binary ? { buffer: rawBuf } : {}),
                diagnostics: { ...diag }
              });
            });
            res.on('close', () => {
              destroyTunnelSocket();
              if (!settled && !res.complete) {
                cleanupOnFailure();
                finishReject(new Error('响应流在完成前关闭'));
              }
            });
            res.on('aborted', () => {
              if (!settled) {
                cleanupOnFailure();
                finishReject(new Error('响应流在完成前中断'));
              }
            });
            res.on('error', (err) => {
              cleanupOnFailure();
              finishReject(err);
            });
          });
          activeReq = req;

          const abortByTimeout = () => {
            if (settled) return;
            const timeoutErr = new Error(`请求超时 (${cleanTargetHost}, ${timeoutMs}ms)`);
            timeoutErr.code = 'ETIMEDOUT';
            finishReject(timeoutErr);
            cleanupOnFailure(timeoutErr);
          };

          totalTimer = setTimeout(abortByTimeout, remainingMs);
          if (typeof totalTimer.unref === 'function') totalTimer.unref();

          req.setTimeout(remainingMs, abortByTimeout);
          req.on('error', (err) => {
            cleanupOnFailure();
            finishReject(err);
          });
          if (bodyBuf && bodyBuf.length > 0) {
            req.write(bodyBuf);
          }
          req.end();
        } catch (err) {
          cleanupOnFailure();
          finishReject(err);
        }
      };

      if (willUseProxyTunnel) {
        if (!parsedProxy || !parsedProxy.ok) {
          return finishReject(new Error(`代理配置无效: ${parsedProxy?.error || '无法解析代理地址'}`));
        }
        const tunnelTimeoutMs = Math.max(1, deadlineMs - Date.now());
        const tunnelPromise = (parsedProxy.protocol === 'socks5:' || parsedProxy.protocol === 'socks5h:')
          ? openSocks5Tunnel(parsedProxy, cleanTargetHost, targetPort, tunnelTimeoutMs, signal)
          : openHttpConnectTunnel(parsedProxy, cleanTargetHost, targetPort, tunnelTimeoutMs, {
            ca: options.proxyCa || options.ca,
            rejectUnauthorized: options.proxyRejectUnauthorized,
            signal
          });
        tunnelPromise.then(
          (socket) => {
            if (settled || signal?.aborted) {
              if (socket && !socket.destroyed) {
                try { socket.once('error', () => { }); } catch { }
                try { socket.destroy(); } catch { }
              }
              if (!settled) onExternalAbort();
              return;
            }
            doRequest(socket);
          },
          (err) => {
            if (settled || signal?.aborted || err?.code === 'ABORT_ERR' || err?.name === 'AbortError') {
              finishReject(err?.code === 'ABORT_ERR' ? err : createProxyAbortError(signal));
              return;
            }
            const errMsg = String(err?.message || '');
            const isLocalProxyUnreachable = !strictProxyMode && /ECONNREFUSED|ENOTFOUND|EHOSTUNREACH|EADDRNOTAVAIL|连接失败|握手完成前意外关闭/i.test(errMsg);
            if (isLocalProxyUnreachable) {
              diag.proxyFallbackFrom = diag.proxySource;
              diag.proxySource = 'direct_fallback';
              diag.proxyProtocol = 'direct';
              diag.proxyEndpoint = null;
              doRequest(null);
              return;
            }
            diag.timeoutPhase = 'proxy_tunnel_connect';
            finishReject(err);
          }
        );
        return;
      }

      doRequest(null);
    } catch (err) {
      reject(err);
    }
  });
}

function normalizeBypassListForCompare(rawVal) {
  return String(rawVal || '')
    .split(/[,;\s]+/)
    .map(s => s.trim().toLowerCase())
    .map(s => (s === '<local>' ? '<-loopback>' : s))
    .filter(Boolean)
    .join(',');
}

function redactProxyUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  try {
    const u = new URL(normalizeProxyUrl(rawUrl));
    if (!u.protocol || !u.host) return null;
    return `${u.protocol}//${u.host}`;
  } catch {
    return String(rawUrl).replace(/\/\/[^/@\s]+@/, '//') || null;
  }
}

function assertSingleLineSafe(value, fieldName) {
  const s = String(value ?? '');
  if (/[\r\n\0]/.test(s)) {
    throw new Error(`${fieldName} 包含非法控制字符（换行或空字节）`);
  }
  return s;
}

function resolveAntigravityExecutable(options = {}) {
  const platform = options.platform || process.platform;
  const fsImpl = options.fs || fs;
  const env = options.env || process.env;
  const home = options.homeDir || os.homedir();
  const pathMod = platform === 'win32' ? path.win32 : path.posix;

  if (options.exePath && typeof options.exePath === 'string') {
    const raw = options.exePath.trim();
    if (!raw) return null;
    if (fsImpl.existsSync(raw)) return raw;
    const p = pathMod.resolve(raw);
    return fsImpl.existsSync(p) ? p : null;
  }

  const candidates = [];
  if (options.asarPath && typeof options.asarPath === 'string') {
    const resDir = pathMod.dirname(pathMod.resolve(options.asarPath.trim()));
    if (platform === 'win32') {
      candidates.push(pathMod.resolve(resDir, '..', 'Antigravity.exe'));
    } else if (platform === 'darwin') {
      candidates.push(pathMod.resolve(resDir, '..', 'MacOS', 'Antigravity'));
    } else {
      candidates.push(pathMod.resolve(resDir, '..', 'antigravity'));
    }
  }

  if (platform === 'win32') {
    const localAppData = env.LOCALAPPDATA || pathMod.join(home, 'AppData', 'Local');
    const programFiles = env.ProgramFiles || 'C:\\Program Files';
    candidates.push(
      pathMod.join(localAppData, 'Programs', 'antigravity', 'Antigravity.exe'),
      pathMod.join(programFiles, 'antigravity', 'Antigravity.exe'),
      pathMod.join(programFiles, 'Google Antigravity', 'Antigravity.exe')
    );
  } else if (platform === 'darwin') {
    candidates.push(
      '/Applications/Antigravity.app/Contents/MacOS/Antigravity',
      pathMod.join(home, 'Applications', 'Antigravity.app', 'Contents', 'MacOS', 'Antigravity')
    );
  } else {
    const { collectLinuxOptSubpaths } = require('./asar-engine');
    candidates.push(
      ...collectLinuxOptSubpaths([['antigravity'], ['Antigravity']], { homeDir: home, fs: fsImpl, path: pathMod }),
      '/opt/antigravity/antigravity',
      '/opt/Antigravity/antigravity',
      '/usr/lib/antigravity/antigravity',
      '/usr/bin/antigravity',
      pathMod.join(home, '.local', 'bin', 'antigravity')
    );
  }

  for (const cand of candidates) {
    if (fsImpl.existsSync(cand)) return cand;
  }
  return null;
}

function isProxyLaunchHostRunning(exePath, { platform = process.platform, run = require('child_process').execFileSync } = {}) {
  try {
    if (platform === 'win32') {
      const script = [
        "$target = $env:AG_METER_PROXY_TARGET",
        "$active = Get-CimInstance Win32_Process -Filter \"Name = 'Antigravity.exe'\" | Where-Object { $_.ExecutablePath -eq $target -and $_.CommandLine -notmatch '(^|\\s)--type=' }",
        "if ($active) { 'running' }"
      ].join('\n');
      return String(run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
        env: { ...process.env, AG_METER_PROXY_TARGET: path.win32.normalize(exePath) },
        encoding: 'utf8', windowsHide: true, timeout: 6000, stdio: ['ignore', 'pipe', 'ignore']
      })).trim() === 'running';
    }
    const commands = run('ps', ['-ww', '-U', String(process.getuid()), '-o', 'command='], {
      encoding: 'utf8', timeout: 3000, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore']
    }).split('\n');
    return commands.some(command => command === exePath || (command.startsWith(`${exePath} `) && !/\s--type=/.test(command)));
  } catch {
    return false;
  }
}

function buildHostProxyLaunchSpec(options = {}) {
  const detected = detectProxyConfig(options.proxyConfigOptions || {});
  const rawUrl = options.proxyUrl !== undefined && options.proxyUrl !== null && String(options.proxyUrl).trim()
    ? String(options.proxyUrl).trim()
    : (detected.httpProxy || '');
  const checked = parseAndValidateProxyUrl(rawUrl);
  if (!checked.ok) {
    throw new Error(checked.error || '请提供有效的本地代理地址（例如 http://127.0.0.1:7897）');
  }
  const proxyUrl = assertSingleLineSafe(checked.value, 'proxyUrl');
  const runtimeProxyUrl = assertSingleLineSafe(normalizeRuntimeProxyUrl(proxyUrl), 'proxyUrl');
  const chromiumProxyUrl = runtimeProxyUrl;
  const rawBypass = options.noProxy !== undefined && options.noProxy !== null
    ? String(options.noProxy).trim()
    : (detected.noProxy !== undefined && detected.noProxy !== null ? String(detected.noProxy).trim() : DEFAULT_NO_PROXY);
  const noProxy = assertSingleLineSafe(formatEnvNoProxy(rawBypass), 'noProxy');
  const chromiumBypass = assertSingleLineSafe(formatChromiumBypassList(rawBypass), 'noProxy');

  const env = Object.assign({}, options.baseEnv || process.env);
  delete env.ELECTRON_RUN_AS_NODE;
  for (const k of ['HTTP_PROXY', 'http_proxy', 'HTTPS_PROXY', 'https_proxy', 'ALL_PROXY', 'all_proxy']) {
    env[k] = runtimeProxyUrl;
  }
  if (noProxy) {
    env.NO_PROXY = noProxy;
    env.no_proxy = noProxy;
  } else {
    delete env.NO_PROXY;
    delete env.no_proxy;
  }
  env.NODE_USE_ENV_PROXY = '1';
  env.AG_METER_NO_TUN_LAUNCH = '1';

  const args = [`--proxy-server=${chromiumProxyUrl}`];
  if (chromiumBypass) args.push(`--proxy-bypass-list=${chromiumBypass}`);
  if (Array.isArray(options.extraArgs)) {
    for (const a of options.extraArgs) {
      if (typeof a === 'string' && a.length > 0) args.push(a);
    }
  }

  return { proxyUrl, runtimeProxyUrl, chromiumProxyUrl, noProxy, chromiumBypass, env, args };
}

function vbsString(val) {
  const parts = assertSingleLineSafe(val, 'vbsString').split(/([^\x20-\x7e])/).filter(Boolean);
  return parts.map(part => /^[\x20-\x7e]+$/.test(part)
    ? `"${part.replace(/"/g, '""')}"`
    : `ChrW(&H${part.charCodeAt(0).toString(16).padStart(4, '0')})`).join(' & ') || '""';
}

function escapePosixSingleQuote(val) {
  return `'${assertSingleLineSafe(val, 'shellArg').replace(/'/g, "'\\''")}'`;
}

function generateWindowsNoTunVbs({ exePath, proxyUrl, noProxy, recoverCliPath = null, probeScriptPath = null, statusFilePath = null, probeRuntimeExe = null }) {
  const checked = parseAndValidateProxyUrl(proxyUrl);
  if (!checked.ok) throw new Error(checked.error || '无效的代理地址');
  if (!exePath || typeof exePath !== 'string' || !exePath.trim()) {
    throw new Error('缺少 Antigravity.exe 路径');
  }
  const runtimeProxy = normalizeRuntimeProxyUrl(checked.value);
  const safeExe = vbsString(exePath.trim());
  const safeProbeRuntime = vbsString((typeof probeRuntimeExe === 'string' && probeRuntimeExe.trim()) ? probeRuntimeExe.trim() : exePath.trim());
  const safeProxy = vbsString(runtimeProxy);
  const safeChromium = vbsString(runtimeProxy);
  const rawBypass = noProxy !== undefined && noProxy !== null ? String(noProxy).trim() : DEFAULT_NO_PROXY;
  const bypass = formatEnvNoProxy(rawBypass);
  const chromiumBypass = formatChromiumBypassList(rawBypass);
  const safeBypass = vbsString(bypass);
  const safeChromiumBypass = vbsString(chromiumBypass);
  const resolvedProbeScript = (typeof probeScriptPath === 'string' && probeScriptPath.trim())
    ? probeScriptPath.trim()
    : path.join(__dirname, 'launch-proxy-probe.js');
  const safeProbeScript = vbsString(resolvedProbeScript);
  const safeStatusFile = (typeof statusFilePath === 'string' && statusFilePath.trim())
    ? vbsString(statusFilePath.trim())
    : '""';
  const safeRecoverCli = (typeof recoverCliPath === 'string' && recoverCliPath.trim())
    ? vbsString(recoverCliPath.trim())
    : '';
  const recoverBlock = safeRecoverCli
    ? [
      `recoverCli = ${safeRecoverCli}`,
      'If fso.FileExists(recoverCli) Then',
      '  On Error Resume Next',
      '  shell.Run "node """ & recoverCli & """ recover --silent", 0, True',
      '  On Error GoTo 0',
      'End If'
    ]
    : [];

  return [
    'Option Explicit',
    'Dim proxyUrl, chromiumProxy, noProxy, chromiumBypass, exePath, probeRuntime, probeScript, statusFile, recoverCli, fso, shell, env, cmd, probeCmd, probeRc, useProxy, i, arg, delayMs, extraArgs',
    'Dim wmi, appProcess',
    `proxyUrl = ${safeProxy}`,
    `chromiumProxy = ${safeChromium}`,
    `noProxy = ${safeBypass}`,
    `chromiumBypass = ${safeChromiumBypass}`,
    `exePath = ${safeExe}`,
    `probeRuntime = ${safeProbeRuntime}`,
    `probeScript = ${safeProbeScript}`,
    `statusFile = ${safeStatusFile}`,
    'Set fso = CreateObject("Scripting.FileSystemObject")',
    'Set shell = CreateObject("WScript.Shell")',
    'delayMs = 0',
    'extraArgs = ""',
    'i = 0',
    'Do While i < WScript.Arguments.Count',
    '  arg = WScript.Arguments(i)',
    '  If LCase(arg) = "--delay" And (i + 1) < WScript.Arguments.Count Then',
    '    If IsNumeric(WScript.Arguments(i + 1)) Then delayMs = CLng(WScript.Arguments(i + 1))',
    '    i = i + 2',
    '  Else',
    '    extraArgs = extraArgs & " """ & Replace(arg, """", """""") & """"',
    '    i = i + 1',
    '  End If',
    'Loop',
    'If delayMs > 0 Then WScript.Sleep delayMs',
    'If Not fso.FileExists(exePath) Then',
    '  MsgBox "Antigravity.exe not found:" & vbCrLf & exePath, vbExclamation, "Antigravity No-TUN Launcher"',
    '  WScript.Quit 1',
    'End If',
    'On Error Resume Next',
    'Set wmi = GetObject("winmgmts:root\\cimv2")',
    'For Each appProcess In wmi.ExecQuery("SELECT ExecutablePath, CommandLine FROM Win32_Process WHERE Name = ""Antigravity.exe""")',
    '  If LCase(appProcess.ExecutablePath) = LCase(exePath) And InStr(1, appProcess.CommandLine, "--type=", 1) = 0 Then',
    '    MsgBox "Quit Antigravity completely, then start it with this launcher.", vbExclamation, "Antigravity No-TUN Launcher"',
    '    WScript.Quit 2',
    '  End If',
    'Next',
    'On Error GoTo 0',
    ...recoverBlock,
    'Set env = shell.Environment("PROCESS")',
    'useProxy = False',
    'probeRc = 127',
    'If Len(probeScript) > 0 And fso.FileExists(probeScript) Then',
    '  On Error Resume Next',
    '  env("ELECTRON_RUN_AS_NODE") = "1"',
    '  probeCmd = """" & probeRuntime & """ """ & probeScript & """ --url """ & proxyUrl & """ --max-wait 5000 --entry windows-standalone"',
    '  If Len(statusFile) > 0 Then probeCmd = probeCmd & " --status-file """ & statusFile & """"',
    '  probeRc = shell.Run(probeCmd, 0, True)',
    '  If Err.Number <> 0 Then',
    '    probeRc = 127',
    '    Err.Clear',
    '  End If',
    '  On Error GoTo 0',
    '  If probeRc = 0 Then useProxy = True',
    'End If',
    'On Error Resume Next',
    'env.Remove("ELECTRON_RUN_AS_NODE")',
    'env.Remove("NODE_OPTIONS")',
    'env.Remove("NODE_CHANNEL_FD")',
    'env.Remove("NODE_CHANNEL_SERIALIZATION_MODE")',
    'env.Remove("NODE_UNIQUE_ID")',
    'On Error GoTo 0',
    'If useProxy Then',
    '  env("HTTP_PROXY") = proxyUrl',
    '  env("http_proxy") = proxyUrl',
    '  env("HTTPS_PROXY") = proxyUrl',
    '  env("https_proxy") = proxyUrl',
    '  env("ALL_PROXY") = proxyUrl',
    '  env("all_proxy") = proxyUrl',
    bypass ? '  env("NO_PROXY") = noProxy' : '  On Error Resume Next: env.Remove("NO_PROXY"): On Error GoTo 0',
    bypass ? '  env("no_proxy") = noProxy' : '  On Error Resume Next: env.Remove("no_proxy"): On Error GoTo 0',
    '  env("NODE_USE_ENV_PROXY") = "1"',
    '  env("AG_METER_NO_TUN_LAUNCH") = "1"',
    '  On Error Resume Next: env.Remove("AG_METER_PROXY_BYPASSED"): env.Remove("AG_METER_PROXY_BYPASS_REASON"): On Error GoTo 0',
    '  cmd = """" & exePath & """ --proxy-server=""" & chromiumProxy & """"',
    ...(chromiumBypass ? ['  cmd = cmd & " --proxy-bypass-list=""" & chromiumBypass & """"'] : []),
    'Else',
    '  If env("AG_METER_NO_TUN_LAUNCH") = "1" Then',
    '    On Error Resume Next',
    '    env.Remove("HTTP_PROXY"): env.Remove("http_proxy"): env.Remove("HTTPS_PROXY"): env.Remove("https_proxy")',
    '    env.Remove("ALL_PROXY"): env.Remove("all_proxy"): env.Remove("NO_PROXY"): env.Remove("no_proxy")',
    '    env.Remove("NODE_USE_ENV_PROXY"): env.Remove("AG_METER_NO_TUN_LAUNCH")',
    '    On Error GoTo 0',
    '  End If',
    '  env("AG_METER_PROXY_BYPASSED") = "1"',
    '  If probeRc <> 2 Then env("AG_METER_PROXY_BYPASS_REASON") = "proxy_probe_unavailable"',
    '  cmd = """" & exePath & """"',
    'End If',
    'cmd = cmd & extraArgs',
    'shell.Run cmd, 1, False',
    ''
  ].join('\r\n');
}

function generatePosixNoTunLauncher({ exePath, proxyUrl, noProxy, recoverCliPath = null, cdpPort = 58321, probeScriptPath = null, statusFilePath = null }) {
  const checked = parseAndValidateProxyUrl(proxyUrl);
  if (!checked.ok) throw new Error(checked.error || '无效的代理地址');
  if (!exePath || typeof exePath !== 'string' || !exePath.trim()) {
    throw new Error('缺少 Antigravity 可执行文件路径');
  }
  const runtimeProxy = normalizeRuntimeProxyUrl(checked.value);
  const chromiumProxy = runtimeProxy;
  const rawBypass = noProxy !== undefined && noProxy !== null ? String(noProxy).trim() : DEFAULT_NO_PROXY;
  const bypass = formatEnvNoProxy(rawBypass);
  const chromiumBypass = formatChromiumBypassList(rawBypass);
  const resolvedProbeScript = (typeof probeScriptPath === 'string' && probeScriptPath.trim())
    ? probeScriptPath.trim()
    : path.join(__dirname, 'launch-proxy-probe.js');
  const resolvedStatusFile = (typeof statusFilePath === 'string' && statusFilePath.trim()) ? statusFilePath.trim() : '';
  const recoverLine = (typeof recoverCliPath === 'string' && recoverCliPath.trim())
    ? `if command -v node >/dev/null 2>&1 && [ -f ${escapePosixSingleQuote(recoverCliPath.trim())} ]; then node ${escapePosixSingleQuote(recoverCliPath.trim())} recover --silent >/dev/null 2>&1 || true; fi`
    : null;
  const lines = [
    '#!/bin/sh',
    'set -eu',
    'unset ELECTRON_RUN_AS_NODE NODE_OPTIONS NODE_CHANNEL_FD NODE_CHANNEL_SERIALIZATION_MODE NODE_UNIQUE_ID',
    `TARGET_BIN=${escapePosixSingleQuote(exePath.trim())}`,
    `if ps -ww -U "$(id -u)" -o command= 2>/dev/null | AG_METER_TARGET="$TARGET_BIN" awk '`,
    '  BEGIN { target = ENVIRON["AG_METER_TARGET"] }',
    '  $0 == target || (index($0, target " ") == 1 && $0 !~ / --type=/) { found = 1 }',
    "  END { exit !found }'; then",
    '  echo "Quit Antigravity completely, then start it with this launcher." >&2',
    '  exit 2',
    'fi',
    ...(recoverLine ? [recoverLine] : []),
    'AG_PROXY_USE=0',
    'AG_PROBE_RC=127',
    `AG_PROBE_SCRIPT=${escapePosixSingleQuote(resolvedProbeScript)}`,
    `AG_STATUS_FILE=${escapePosixSingleQuote(resolvedStatusFile)}`,
    `AG_PROXY_URL=${escapePosixSingleQuote(runtimeProxy)}`,
    'if [ -f "$AG_PROBE_SCRIPT" ]; then',
    '  if [ -x "$TARGET_BIN" ]; then',
    '    AG_PROBE_RC=0',
    '    if [ -n "$AG_STATUS_FILE" ]; then ELECTRON_RUN_AS_NODE=1 "$TARGET_BIN" "$AG_PROBE_SCRIPT" --url "$AG_PROXY_URL" --max-wait 5000 --status-file "$AG_STATUS_FILE" --entry posix-standalone >/dev/null 2>&1 || AG_PROBE_RC=$?; else ELECTRON_RUN_AS_NODE=1 "$TARGET_BIN" "$AG_PROBE_SCRIPT" --url "$AG_PROXY_URL" --max-wait 5000 --entry posix-standalone >/dev/null 2>&1 || AG_PROBE_RC=$?; fi',
    '  fi',
    '  if [ "$AG_PROBE_RC" -ne 0 ] && [ "$AG_PROBE_RC" -ne 2 ] && command -v node >/dev/null 2>&1; then',
    '    AG_PROBE_RC=0',
    '    if [ -n "$AG_STATUS_FILE" ]; then node "$AG_PROBE_SCRIPT" --url "$AG_PROXY_URL" --max-wait 5000 --status-file "$AG_STATUS_FILE" --entry posix-standalone >/dev/null 2>&1 || AG_PROBE_RC=$?; else node "$AG_PROBE_SCRIPT" --url "$AG_PROXY_URL" --max-wait 5000 --entry posix-standalone >/dev/null 2>&1 || AG_PROBE_RC=$?; fi',
    '  fi',
    '  if [ "$AG_PROBE_RC" -eq 0 ]; then AG_PROXY_USE=1; fi',
    'fi',
    'unset ELECTRON_RUN_AS_NODE NODE_OPTIONS NODE_CHANNEL_FD NODE_CHANNEL_SERIALIZATION_MODE NODE_UNIQUE_ID',
    'if [ "$AG_PROXY_USE" = "1" ]; then',
    `  export HTTP_PROXY=${escapePosixSingleQuote(runtimeProxy)}`,
    `  export http_proxy=${escapePosixSingleQuote(runtimeProxy)}`,
    `  export HTTPS_PROXY=${escapePosixSingleQuote(runtimeProxy)}`,
    `  export https_proxy=${escapePosixSingleQuote(runtimeProxy)}`,
    `  export ALL_PROXY=${escapePosixSingleQuote(runtimeProxy)}`,
    `  export all_proxy=${escapePosixSingleQuote(runtimeProxy)}`,
    bypass ? `  export NO_PROXY=${escapePosixSingleQuote(bypass)}` : '  unset NO_PROXY',
    bypass ? `  export no_proxy=${escapePosixSingleQuote(bypass)}` : '  unset no_proxy',
    '  export NODE_USE_ENV_PROXY=1',
    '  export AG_METER_NO_TUN_LAUNCH=1',
    '  unset AG_METER_PROXY_BYPASSED AG_METER_PROXY_BYPASS_REASON',
    chromiumBypass
      ? `  exec ${escapePosixSingleQuote(exePath.trim())} --proxy-server=${escapePosixSingleQuote(chromiumProxy)} --proxy-bypass-list=${escapePosixSingleQuote(chromiumBypass)} --remote-debugging-port=${escapePosixSingleQuote(String(cdpPort))} "$@"`
      : `  exec ${escapePosixSingleQuote(exePath.trim())} --proxy-server=${escapePosixSingleQuote(chromiumProxy)} --remote-debugging-port=${escapePosixSingleQuote(String(cdpPort))} "$@"`,
    'else',
    '  if [ "${AG_METER_NO_TUN_LAUNCH:-}" = "1" ]; then unset HTTP_PROXY http_proxy HTTPS_PROXY https_proxy ALL_PROXY all_proxy NO_PROXY no_proxy NODE_USE_ENV_PROXY AG_METER_NO_TUN_LAUNCH; fi',
    '  export AG_METER_PROXY_BYPASSED=1',
    '  if [ "$AG_PROBE_RC" -ne 2 ]; then export AG_METER_PROXY_BYPASS_REASON=proxy_probe_unavailable; fi',
    `  exec ${escapePosixSingleQuote(exePath.trim())} --remote-debugging-port=${escapePosixSingleQuote(String(cdpPort))} "$@"`,
    'fi',
    ''
  ];
  return lines.join('\n');
}

function createStandaloneNoTunLauncher(options = {}) {
  const platform = options.platform || process.platform;
  const fsImpl = options.fs || fs;
  const exePath = resolveAntigravityExecutable({ ...options, platform, fs: fsImpl });
  if (!exePath) {
    throw new Error('未检测到 Antigravity 可执行文件，请通过 --path 指定 app.asar 或安装路径');
  }
  const spec = buildHostProxyLaunchSpec(options);
  const { getStateDir } = require('./asar-engine');
  const outDir = options.outDir ? path.resolve(options.outDir) : (options.stateDir ? path.resolve(options.stateDir) : getStateDir());
  fsImpl.mkdirSync(outDir, { recursive: true });

  const scriptName = platform === 'win32' ? 'launch-antigravity-no-tun.vbs' : 'launch-antigravity-no-tun.sh';
  const launcherPath = path.join(outDir, scriptName);
  const probeScriptPath = options.probeScriptPath || path.join(__dirname, 'launch-proxy-probe.js');
  const statusFilePath = options.statusFilePath || path.join(options.stateDir ? path.resolve(options.stateDir) : getStateDir(), 'launch-proxy-status.json');
  const content = platform === 'win32'
    ? generateWindowsNoTunVbs({ exePath, proxyUrl: spec.proxyUrl, noProxy: spec.noProxy, recoverCliPath: options.recoverCliPath || null, probeScriptPath, statusFilePath, probeRuntimeExe: options.probeRuntimeExe || null })
    : generatePosixNoTunLauncher({ exePath, proxyUrl: spec.proxyUrl, noProxy: spec.noProxy, recoverCliPath: options.recoverCliPath || null, cdpPort: options.cdpPort || 58321, probeScriptPath, statusFilePath });

  const tmpPath = `${launcherPath}.${process.pid}.${Date.now()}.tmp`;
  fsImpl.writeFileSync(tmpPath, content, 'utf8');
  if (platform !== 'win32' && typeof fsImpl.chmodSync === 'function') {
    fsImpl.chmodSync(tmpPath, 0o755);
  }
  fsImpl.renameSync(tmpPath, launcherPath);

  let shortcutPath = null;
  if (platform === 'win32' && options.createShortcut !== false) {
    const rawName = String(options.shortcutName || 'Antigravity (No-TUN)').replace(/[<>:"/\\|?*\r\n\0]/g, '').trim() || 'Antigravity (No-TUN)';
    const lnkFileName = rawName.toLowerCase().endsWith('.lnk') ? rawName : `${rawName}.lnk`;
    const execFileSyncFn = options._execFileSync || require('child_process').execFileSync;
    const psScript = [
      '$ErrorActionPreference = "Stop"',
      '$desk = if ($env:AG_DESKTOP_DIR) { $env:AG_DESKTOP_DIR } else { [Environment]::GetFolderPath("Desktop") }',
      '$lnk = Join-Path $desk $env:AG_LNK_NAME',
      '$sh = New-Object -ComObject WScript.Shell',
      '$sc = $sh.CreateShortcut($lnk)',
      '$sc.TargetPath = "$env:WINDIR\\System32\\wscript.exe"',
      '$sc.Arguments = "`"$($env:AG_VBS_PATH)`""',
      '$sc.WorkingDirectory = $env:AG_WORK_DIR',
      '$sc.IconLocation = "$($env:AG_EXE_PATH),0"',
      '$sc.Description = $env:AG_DESC',
      '$sc.Save()',
      '[Console]::Out.Write($lnk)'
    ].join('\n');
    const out = execFileSyncFn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', psScript], {
      encoding: 'utf8',
      timeout: 10000,
      windowsHide: true,
      env: Object.assign({}, process.env, {
        AG_DESKTOP_DIR: options.desktopDir ? String(options.desktopDir) : '',
        AG_LNK_NAME: lnkFileName,
        AG_VBS_PATH: launcherPath,
        AG_EXE_PATH: exePath,
        AG_WORK_DIR: path.win32.dirname(exePath),
        AG_DESC: `Launch Antigravity via ${redactProxyUrl(spec.proxyUrl) || 'local proxy'} (No-TUN)`
      })
    });
    shortcutPath = String(out || '').trim() || null;
  } else if (platform === 'darwin' && options.createShortcut !== false) {
    const rawName = String(options.shortcutName || 'Antigravity (No-TUN)').replace(/[<>:"/\\|?*\r\n\0]/g, '').trim() || 'Antigravity (No-TUN)';
    const appDir = options.appDir ? path.resolve(options.appDir) : path.join(os.homedir(), 'Applications');
    const appName = rawName.toLowerCase().endsWith('.app') ? rawName : `${rawName}.app`;
    const bundleName = appName.replace(/\.app$/i, '');
    const appPath = path.join(appDir, appName);
    const contentsDir = path.join(appPath, 'Contents');
    const macosDir = path.join(contentsDir, 'MacOS');
    const resourcesDir = path.join(contentsDir, 'Resources');
    const execName = 'launch-antigravity-no-tun';
    const appExecPath = path.join(macosDir, execName);
    const plistPath = path.join(contentsDir, 'Info.plist');
    const iconDest = path.join(resourcesDir, 'AppIcon.icns');

    fsImpl.mkdirSync(macosDir, { recursive: true });
    fsImpl.mkdirSync(resourcesDir, { recursive: true });

    const escapeXml = (s) => String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
    let pkgVer = '1.0.60';
    try { pkgVer = String(require('./package.json').version || '1.0.60'); } catch {
      try { pkgVer = String(require('../package.json').version || '1.0.60'); } catch { }
    }
    const bundleVer = String(options.version || pkgVer).trim() || '1.0.60';

    const plistContent = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
      '<plist version="1.0">',
      '<dict>',
      '  <key>CFBundleDevelopmentRegion</key>',
      '  <string>en</string>',
      '  <key>CFBundleDisplayName</key>',
      `  <string>${escapeXml(bundleName)}</string>`,
      '  <key>CFBundleExecutable</key>',
      `  <string>${execName}</string>`,
      '  <key>CFBundleIconFile</key>',
      '  <string>AppIcon</string>',
      '  <key>CFBundleIdentifier</key>',
      '  <string>com.elviscjn.antigravity-context-meter.no-tun</string>',
      '  <key>CFBundleInfoDictionaryVersion</key>',
      '  <string>6.0</string>',
      '  <key>CFBundleName</key>',
      `  <string>${escapeXml(bundleName)}</string>`,
      '  <key>CFBundlePackageType</key>',
      '  <string>APPL</string>',
      '  <key>CFBundleShortVersionString</key>',
      `  <string>${escapeXml(bundleVer)}</string>`,
      '  <key>CFBundleVersion</key>',
      `  <string>${escapeXml(bundleVer)}</string>`,
      '  <key>LSMinimumSystemVersion</key>',
      '  <string>12.0</string>',
      '  <key>LSUIElement</key>',
      '  <true/>',
      '  <key>NSHighResolutionCapable</key>',
      '  <true/>',
      '</dict>',
      '</plist>',
      ''
    ].join('\n');
    fsImpl.writeFileSync(plistPath, plistContent, 'utf8');

    const localCliEntry = path.join(__dirname, 'cli.js');
    const parentCliEntry = path.resolve(__dirname, '..', 'cli.js');
    const defaultCliEntry = fsImpl.existsSync(localCliEntry)
      ? localCliEntry
      : (fsImpl.existsSync(parentCliEntry) ? parentCliEntry : localCliEntry);
    const cliEntryPath = (typeof options.recoverCliPath === 'string' && options.recoverCliPath.trim())
      ? options.recoverCliPath.trim()
      : defaultCliEntry;
    const cdpPort = Number(options.cdpPort) || 58321;
    const nodeExecPath = options.nodePath || process.execPath || 'node';
    const launcherLogPath = path.join(os.homedir(), 'Library', 'Logs', 'antigravity-context-meter-no-tun.log');
    const wrapperScript = [
      '#!/bin/sh',
      'set -u',
      'export PATH="/opt/homebrew/bin:/usr/local/bin:$HOME/.local/bin:$HOME/.local/node/bin:/usr/bin:/bin:/usr/sbin:/sbin:${PATH:-}"',
      `SCRIPT_PATH=${escapePosixSingleQuote(launcherPath)}`,
      `CLI_PATH=${escapePosixSingleQuote(cliEntryPath)}`,
      `NODE_BIN=${escapePosixSingleQuote(nodeExecPath)}`,
      `LOG_FILE=${escapePosixSingleQuote(launcherLogPath)}`,
      'mkdir -p "$(dirname "$LOG_FILE")" 2>/dev/null || true',
      'if [ ! -x "$NODE_BIN" ]; then',
      '  for cand in /opt/homebrew/bin/node /usr/local/bin/node "$HOME/.local/bin/node" "$HOME/.local/bin/node22" "$HOME/.local/node/bin/node" "$(command -v node 2>/dev/null || true)"; do',
      '    if [ -n "$cand" ] && [ -x "$cand" ]; then NODE_BIN="$cand"; break; fi',
      '  done',
      'fi',
      'if [ -x "$NODE_BIN" ] && [ -f "$CLI_PATH" ]; then',
      `  out=$("$NODE_BIN" "$CLI_PATH" launcher:run --port ${cdpPort} --no-tun --no-relaunch 2>&1)`,
      '  rc=$?',
      '  printf \'[%s] %s\\n\' "$(date \'+%Y-%m-%d %H:%M:%S\')" "$out" >> "$LOG_FILE"',
      '  if [ "$rc" -eq 0 ]; then',
      '    exit 0',
      '  fi',
      '  printf \'%s\\n\' "$out" >&2',
      '  /usr/bin/osascript -e \'display alert "Antigravity (No-TUN)" message "检测到旧 Antigravity 宿主未携带免 TUN 或看板调试参数，请先完全退出 Antigravity（Cmd + Q），再重新点击 Antigravity (No-TUN) 启动." as informational\' >/dev/null 2>&1 || true',
      '  exit "$rc"',
      'fi',
      'if [ ! -f "$SCRIPT_PATH" ]; then',
      '  /usr/bin/osascript -e \'display alert "Antigravity (No-TUN)" message "未找到免 TUN 启动脚本，请重新运行 node cli.js proxy:launcher." as critical\' >/dev/null 2>&1 || true',
      '  exit 1',
      'fi',
      'nohup /bin/sh "$SCRIPT_PATH" "$@" >/dev/null 2>&1 </dev/null &',
      'exit 0',
      ''
    ].join('\n');
    fsImpl.writeFileSync(appExecPath, wrapperScript, 'utf8');
    if (typeof fsImpl.chmodSync === 'function') {
      fsImpl.chmodSync(appExecPath, 0o755);
    }

    const hostResourcesDir = path.resolve(path.dirname(exePath), '..', 'Resources');
    const iconCandidates = Array.from(new Set([
      path.join(hostResourcesDir, 'icon.icns'),
      path.join(hostResourcesDir, 'electron.icns'),
      path.join(hostResourcesDir, 'AppIcon.icns'),
      '/Applications/Antigravity.app/Contents/Resources/icon.icns',
      '/Applications/Antigravity.app/Contents/Resources/electron.icns',
      '/Applications/Antigravity.app/Contents/Resources/AppIcon.icns'
    ]));
    for (const cand of iconCandidates) {
      try {
        if (fsImpl.existsSync(cand)) {
          fsImpl.copyFileSync(cand, iconDest);
          break;
        }
      } catch { }
    }

    const execFileSyncFn = options._execFileSync || require('child_process').execFileSync;
    try { execFileSyncFn('xattr', ['-dr', 'com.apple.quarantine', appPath], { stdio: 'ignore', timeout: 5000, windowsHide: true }); } catch { }
    if (options.sign !== false) {
      try { execFileSyncFn('codesign', ['--force', '--sign', '-', appPath], { stdio: 'ignore', timeout: 10000, windowsHide: true }); } catch { }
    }
    shortcutPath = appPath;
  }

  return {
    ok: true,
    platform,
    exePath,
    launcherPath,
    shortcutPath,
    proxyUrl: spec.proxyUrl,
    chromiumProxyUrl: spec.chromiumProxyUrl,
    noProxy: spec.noProxy
  };
}

const blockedLanProxyHosts = new Set();

function isLanOrPrivateProxyHost(hostname) {
  const h = String(hostname || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!h || isLoopbackHost(h)) return false;
  if (h.endsWith('.local')) return true;
  const net = require('net');
  if (net.isIPv4(h)) {
    const parts = h.split('.').map(Number);
    const a = parts[0];
    const b = parts[1];
    if (a === 10) return true;
    if (a === 192 && b === 168) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }
  if (net.isIPv6(h)) {
    const firstGroup = h.split(':')[0] || '';
    if (/^(?:fc|fd)[0-9a-f]{2}$/.test(firstGroup)) return true;
    if (/^fe[89ab][0-9a-f]$/.test(firstGroup)) return true;
  }
  return false;
}

function isMacLocalNetworkBlockError(err, options = {}) {
  const platform = options._platform || process.platform;
  if (platform !== 'darwin') return false;
  const code = String(err?.code || '').toUpperCase();
  if (code === 'EHOSTUNREACH' || code === 'ENETUNREACH' || code === 'EPERM' || code === 'EACCES') {
    return true;
  }
  const msg = String(err?.message || '');
  return /\b(?:EHOSTUNREACH|ENETUNREACH|EPERM|EACCES)\b|no route to host/i.test(msg);
}

function markLanProxyHostBlocked(hostname) {
  const h = String(hostname || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (h) blockedLanProxyHosts.add(h);
}

function isLanProxyHostBlocked(hostname) {
  const h = String(hostname || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  return Boolean(h && blockedLanProxyHosts.has(h));
}

function resetLanProxyHostBlockedForTest() {
  blockedLanProxyHosts.clear();
}

function getElectronNetModule(options = {}) {
  if (options && options._electronNet && typeof options._electronNet.request === 'function') {
    return options._electronNet;
  }
  if (!process.versions || !process.versions.electron || process.type !== 'browser') {
    return null;
  }
  try {
    const electron = require('electron');
    if (electron && electron.net && typeof electron.net.request === 'function') {
      if (electron.app && typeof electron.app.isReady === 'function' && !electron.app.isReady()) {
        return null;
      }
      return electron.net;
    }
  } catch {}
  return null;
}

const ELECTRON_NET_SKIP_REQ_HEADERS = new Set([
  'host',
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'proxy-connection',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'content-length',
  'accept-encoding'
]);

function requestViaElectronNet(targetUrl, options = {}) {
  const netMod = getElectronNetModule(options);
  if (!netMod) {
    return Promise.reject(Object.assign(new Error('electron.net is unavailable'), { code: 'ELECTRON_NET_UNAVAILABLE' }));
  }
  const { PassThrough } = require('stream');
  const urlStr = typeof targetUrl === 'string' ? targetUrl : String(targetUrl);
  const method = String(options.method || 'GET').toUpperCase();
  const timeoutMs = Number(options.timeoutMs || 0);
  const signal = options.signal || null;

  return new Promise((resolve, reject) => {
    let settled = false;
    let reqAborted = false;
    let timer = null;
    let eReq = null;
    let pass = null;
    let cleanupReqStream = null;

    const clearTimer = () => {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
    };

    const onAbort = () => {
      reqAborted = true;
      clearTimer();
      if (typeof cleanupReqStream === 'function') {
        try { cleanupReqStream(); } catch { }
      }
      const abortErr = Object.assign(new Error('Request aborted'), { code: 'ABORT_ERR', name: 'AbortError' });
      try { eReq?.abort?.(); } catch {}
      if (!settled) {
        settled = true;
        reject(abortErr);
      } else if (pass && !pass.destroyed) {
        pass.destroy();
      }
    };

    if (signal?.aborted) {
      onAbort();
      return;
    }
    if (signal && typeof signal.addEventListener === 'function') {
      signal.addEventListener('abort', onAbort, { once: true });
    }

    const cleanupSignal = () => {
      if (signal && typeof signal.removeEventListener === 'function') {
        signal.removeEventListener('abort', onAbort);
      }
    };

    try {
      eReq = netMod.request({
        method,
        url: urlStr,
        useSessionCookies: false
      });
    } catch (initErr) {
      cleanupSignal();
      reject(initErr);
      return;
    }

    const headers = options.headers || {};
    for (const [k, v] of Object.entries(headers)) {
      if (v === undefined || v === null) continue;
      const lower = String(k).toLowerCase();
      if (ELECTRON_NET_SKIP_REQ_HEADERS.has(lower)) continue;
      try {
        if (Array.isArray(v)) {
          eReq.setHeader(k, v.join(', '));
        } else {
          eReq.setHeader(k, String(v));
        }
      } catch {}
    }

    const armIdleTimer = () => {
      clearTimer();
      if (timeoutMs <= 0) return;
      timer = setTimeout(() => {
        reqAborted = true;
        if (typeof cleanupReqStream === 'function') {
          try { cleanupReqStream(); } catch { }
        }
        const timeoutErr = Object.assign(new Error('electron.net request timeout'), { code: 'ETIMEDOUT' });
        try { eReq.abort(); } catch {}
        cleanupSignal();
        if (!settled) {
          settled = true;
          reject(timeoutErr);
        } else if (pass && !pass.destroyed) {
          pass.destroy(timeoutErr);
        }
      }, timeoutMs);
      if (typeof timer.unref === 'function') timer.unref();
    };

    armIdleTimer();

    eReq.on('response', (eRes) => {
      if (settled) {
        clearTimer();
        if (typeof cleanupReqStream === 'function') {
          try { cleanupReqStream(); } catch { }
        }
        try { eReq.abort(); } catch {}
        return;
      }
      const rawHeaders = eRes.headers || {};
      const normHeaders = {};
      for (const [k, v] of Object.entries(rawHeaders)) {
        const lower = String(k).toLowerCase();
        if (lower === 'content-encoding' || lower === 'content-length' || lower === 'transfer-encoding') continue;
        if (lower === 'set-cookie') {
          const list = Array.isArray(v) ? v.map(String) : [String(v)];
          normHeaders[lower] = Array.isArray(normHeaders[lower]) ? normHeaders[lower].concat(list) : list;
        } else {
          normHeaders[lower] = Array.isArray(v) ? (v.length === 1 ? v[0] : v) : v;
        }
      }

      const passOpts = Number.isFinite(Number(options.highWaterMark)) && Number(options.highWaterMark) > 0
        ? { highWaterMark: Math.floor(Number(options.highWaterMark)) }
        : undefined;
      pass = new PassThrough(passOpts);
      pass.statusCode = Number(eRes.statusCode || 502);
      pass.statusMessage = String(eRes.statusMessage || '');
      pass.headers = normHeaders;
      let resEnded = false;
      let resPaused = false;
      const resumeUpstreamRes = () => {
        if (!resPaused) return;
        resPaused = false;
        if (!resEnded && !pass.destroyed && typeof eRes.resume === 'function') {
          try { eRes.resume(); } catch {}
        }
      };
      pass.on('drain', resumeUpstreamRes);

      const origDestroy = pass.destroy.bind(pass);
      pass.destroy = (err) => {
        reqAborted = true;
        clearTimer();
        cleanupSignal();
        if (typeof cleanupReqStream === 'function') {
          try { cleanupReqStream(); } catch { }
        }
        pass.removeListener('drain', resumeUpstreamRes);
        if (!resEnded) {
          try { eReq.abort(); } catch {}
        }
        return origDestroy(err);
      };

      armIdleTimer();

      eRes.on('data', (chunk) => {
        if (pass.destroyed) return;
        armIdleTimer();
        const canContinue = pass.write(chunk);
        if (canContinue === false && typeof eRes.pause === 'function') {
          resPaused = true;
          try { eRes.pause(); } catch {}
        }
      });
      eRes.on('end', () => {
        resEnded = true;
        clearTimer();
        cleanupSignal();
        pass.removeListener('drain', resumeUpstreamRes);
        if (!pass.destroyed) pass.end();
      });
      eRes.on('error', (err) => {
        clearTimer();
        cleanupSignal();
        pass.removeListener('drain', resumeUpstreamRes);
        if (!pass.destroyed) pass.destroy(err);
      });
      eRes.on('aborted', () => {
        clearTimer();
        cleanupSignal();
        pass.removeListener('drain', resumeUpstreamRes);
        if (!pass.destroyed) pass.destroy(Object.assign(new Error('Upstream response aborted'), { code: 'ECONNRESET' }));
      });

      if (!settled) {
        settled = true;
        resolve(pass);
      }
    });

    eReq.on('error', (err) => {
      reqAborted = true;
      clearTimer();
      cleanupSignal();
      if (typeof cleanupReqStream === 'function') {
        try { cleanupReqStream(); } catch { }
      }
      if (!settled) {
        settled = true;
        reject(err);
      } else if (pass && !pass.destroyed) {
        pass.destroy(err);
      }
    });

    if (options.reqStream && typeof options.reqStream.on === 'function') {
      const reqStream = options.reqStream;
      let reqStreamEnded = false;
      let reqStreamPaused = false;
      const removeEmitterListener = (emitter, event, fn) => {
        if (!emitter || !fn) return;
        if (typeof emitter.removeListener === 'function') {
          emitter.removeListener(event, fn);
        } else if (typeof emitter.off === 'function') {
          emitter.off(event, fn);
        }
      };
      const resumeReqStream = () => {
        if (!reqStreamPaused) return;
        reqStreamPaused = false;
        if (!reqAborted && !reqStreamEnded && typeof reqStream.resume === 'function') {
          try { reqStream.resume(); } catch {}
        }
      };
      const onReqStreamData = (chunk) => {
        if (reqAborted || reqStreamEnded) return;
        try {
          armIdleTimer();
          const ok = eReq.write(chunk);
          if (ok === false && typeof reqStream.pause === 'function') {
            reqStreamPaused = true;
            reqStream.pause();
          }
        } catch {}
      };
      const detachReqStreamListeners = () => {
        removeEmitterListener(eReq, 'drain', resumeReqStream);
        removeEmitterListener(reqStream, 'data', onReqStreamData);
        removeEmitterListener(reqStream, 'end', onReqStreamEnd);
        removeEmitterListener(reqStream, 'error', onReqStreamError);
      };
      function onReqStreamEnd() {
        if (reqAborted || reqStreamEnded) return;
        reqStreamEnded = true;
        detachReqStreamListeners();
        try { eReq.end(); } catch {}
      }
      function onReqStreamError(err) {
        reqStreamEnded = true;
        detachReqStreamListeners();
        try { eReq.abort(); } catch {}
        if (!settled) {
          settled = true;
          cleanupSignal();
          clearTimer();
          reject(err);
        }
      }
      cleanupReqStream = () => {
        reqStreamEnded = true;
        reqStreamPaused = false;
        detachReqStreamListeners();
        if (typeof reqStream.pause === 'function') {
          try { reqStream.pause(); } catch {}
        }
      };
      if (typeof eReq.on === 'function') {
        eReq.on('drain', resumeReqStream);
      }
      reqStream.on('data', onReqStreamData);
      reqStream.on('end', onReqStreamEnd);
      reqStream.on('error', onReqStreamError);
      if (typeof reqStream.resume === 'function') {
        reqStream.resume();
      }
    } else if (options.body !== undefined && options.body !== null) {
      eReq.end(options.body);
    } else {
      eReq.end();
    }
  });
}

module.exports = {
  DEFAULT_NO_PROXY,
  SYSTEM_PROXY_CACHE_TTL_MS,
  redactProxyUrl,
  normalizeProxyUrl,
  normalizeRuntimeProxyUrl,
  formatChromiumBypassList,
  formatEnvNoProxy,
  detectSystemProxy,
  ensureSystemProxyDetectedAsync,
  refreshSystemProxyCacheAsync,
  resetSystemProxyCacheForTest,
  resolveEffectiveProxyForRequest,
  normalizeBypassListForCompare,
  parseAndValidateProxyUrl,
  parseCidrEntry,
  matchesNoProxy,
  isLoopbackHost,
  isLanOrPrivateProxyHost,
  isMacLocalNetworkBlockError,
  markLanProxyHostBlocked,
  isLanProxyHostBlocked,
  resetLanProxyHostBlockedForTest,
  getElectronNetModule,
  requestViaElectronNet,
  openSocks5Tunnel,
  openHttpConnectTunnel,
  probeLocalProxySocket,
  classifyRequestTimeoutPhase,
  sanitizeDiagnosticErrorText,
  requestWithProxyTunnel,
  getProxyCandidatePaths,
  detectProxyConfig,
  applyProxyEnvironment,
  buildCliProxyEnv,
  resolveAntigravityExecutable,
  isProxyLaunchHostRunning,
  buildHostProxyLaunchSpec,
  generateWindowsNoTunVbs,
  generatePosixNoTunLauncher,
  createStandaloneNoTunLauncher
};
