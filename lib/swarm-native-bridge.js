'use strict';

/**
 * Antigravity Swarm 冷启动底层状态探测与 Sidecar 直连桥接模块 (swarm-native-bridge.js)
 *
 * 职责：
 * 1. 直接读取会话底层磁盘目录（<appDataDir>/brain/<convId>/.system_generated/swarm/）判定当前会话是否使用过 Swarm，
 *    无需用户先手动点击右侧官方插件栏；
 * 2. 在 Electron 主进程通过 Language Server 的 GetSidecars RPC 发现已运行的 swarm/swarm_board sidecar，
 *    并幂等写入 customScheme.extensionAuthorities（绝不清空已有映射），原生唤醒 plugin://<authority>/ 路由。
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const https = require('node:https');

const SWARM_DISK_CACHE_TTL_MS = 2000;
const swarmDiskCache = new Map();

/**
 * 校验 conversationId 格式，严格阻止路径穿越。
 */
function sanitizeConversationId(rawId) {
  const id = String(rawId || '').trim();
  if (!id || id.length > 160) return '';
  if (id.includes('..') || id.includes('/') || id.includes('\\') || id.includes('\0')) return '';
  if (!/^[a-zA-Z0-9._-]{4,160}$/.test(id)) return '';
  return id;
}

/**
 * 判断子路径是否严格位于父目录内（防路径穿越）。
 */
function isPathInsideDir(parentDir, childPath) {
  try {
    const resolvedParent = path.resolve(parentDir);
    const resolvedChild = path.resolve(childPath);
    const rel = path.relative(resolvedParent, resolvedChild);
    return Boolean(rel && !rel.startsWith('..') && !path.isAbsolute(rel));
  } catch {
    return false;
  }
}

/**
 * 解析用于扫描 Swarm 磁盘状态的候选 appDataDirs（严格支持测试沙箱隔离）。
 */
function resolveSwarmAppDataDirs(options = {}) {
  const dirs = [];
  const pushDir = (p) => {
    const clean = String(p || '').trim();
    if (!clean) return;
    const resolved = path.resolve(clean);
    if (!dirs.includes(resolved)) dirs.push(resolved);
  };

  if (Array.isArray(options.appDataDirs) && options.appDataDirs.length > 0) {
    for (const d of options.appDataDirs) pushDir(d);
    return dirs;
  }
  if (typeof options.appDataDirs === 'string' && options.appDataDirs.trim()) {
    for (const part of options.appDataDirs.split(/[;,]/)) pushDir(part);
    return dirs;
  }
  if (typeof options.appDataDir === 'string' && options.appDataDir.trim()) {
    pushDir(options.appDataDir);
    return dirs;
  }

  const envSandbox = String(process.env.AG_METER_SWARM_APP_DATA_DIR || '').trim();
  if (envSandbox) {
    for (const part of envSandbox.split(/[;,]/)) pushDir(part);
    return dirs;
  }

  if (options.activeAppDataDir) pushDir(options.activeAppDataDir);
  const home = options.homeDir || os.homedir();
  if (home) {
    pushDir(path.join(home, '.gemini', 'antigravity'));
    pushDir(path.join(home, '.gemini', 'antigravity-cli'));
  }
  return dirs;
}

function safeReadJson(filePath) {
  try {
    if (!fs.existsSync(filePath)) return null;
    const stat = fs.statSync(filePath);
    if (!stat.isFile() || stat.size > 4 * 1024 * 1024) return null;
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

function countJsonlLines(filePath) {
  try {
    if (!fs.existsSync(filePath)) return 0;
    const stat = fs.statSync(filePath);
    if (!stat.isFile() || stat.size === 0 || stat.size > 8 * 1024 * 1024) return 0;
    const raw = fs.readFileSync(filePath, 'utf8');
    let count = 0;
    for (const line of raw.split(/\r?\n/)) {
      if (line.trim()) count += 1;
    }
    return count;
  } catch {
    return 0;
  }
}

function extractMembersArray(membersData) {
  if (!membersData || typeof membersData !== 'object') return [];
  if (Array.isArray(membersData)) return membersData;
  if (Array.isArray(membersData.members)) return membersData.members;
  if (membersData.members && typeof membersData.members === 'object') {
    return Object.entries(membersData.members).map(([name, val]) => ({
      name,
      ...(val && typeof val === 'object' ? val : {})
    }));
  }
  return [];
}

function buildSwarmBoardSummary(swarmDir) {
  const membersData = safeReadJson(path.join(swarmDir, 'members.json'));
  const swarmMeta = safeReadJson(path.join(swarmDir, 'swarm.json'));
  const boardFile = path.join(swarmDir, 'board.jsonl');
  const membersList = extractMembersArray(membersData);
  const messageCount = countJsonlLines(boardFile);
  const title = String(
    swarmMeta?.title ||
    swarmMeta?.name ||
    membersData?.title ||
    membersData?.swarm_title ||
    ''
  ).trim();
  const compactMembers = membersList.slice(0, 16).map((m) => ({
    name: String(m?.name || m?.role || m?.id || '').trim() || 'worker',
    status: String(m?.status || m?.state || 'active').trim(),
    model: String(m?.model || '').trim(),
    conversationId: String(m?.conversation_id || m?.conversationId || '').trim()
  }));
  return {
    title: title || 'Swarm',
    memberCount: membersList.length,
    messageCount,
    members: compactMembers
  };
}

function hasSwarmMarkerFiles(swarmDir) {
  try {
    if (!fs.existsSync(swarmDir)) return false;
    const stat = fs.statSync(swarmDir);
    if (!stat.isDirectory()) return false;
    return (
      fs.existsSync(path.join(swarmDir, 'members.json')) ||
      fs.existsSync(path.join(swarmDir, 'swarm.json')) ||
      fs.existsSync(path.join(swarmDir, 'board.jsonl'))
    );
  } catch {
    return false;
  }
}

function collectCandidateSwarmRoots(brainDir) {
  const roots = [];
  let topEntries = [];
  try {
    if (!fs.existsSync(brainDir)) return roots;
    topEntries = fs.readdirSync(brainDir, { withFileTypes: true });
  } catch {
    return roots;
  }
  for (const ent of topEntries) {
    if (!ent.isDirectory() || ent.name.startsWith('.')) continue;
    if (ent.name === 'v1') {
      const v1Dir = path.join(brainDir, 'v1');
      let realms = [];
      try { realms = fs.readdirSync(v1Dir, { withFileTypes: true }); } catch { realms = []; }
      for (const realm of realms) {
        if (!realm.isDirectory() || realm.name.startsWith('.')) continue;
        const realmDir = path.join(v1Dir, realm.name);
        let actors = [];
        try { actors = fs.readdirSync(realmDir, { withFileTypes: true }); } catch { actors = []; }
        for (const actor of actors) {
          if (!actor.isDirectory() || actor.name.startsWith('.')) continue;
          const actorDir = path.join(realmDir, actor.name);
          let convs = [];
          try { convs = fs.readdirSync(actorDir, { withFileTypes: true }); } catch { convs = []; }
          for (const conv of convs) {
            if (!conv.isDirectory() || conv.name.startsWith('.')) continue;
            const swarmDir = path.join(actorDir, conv.name, '.system_generated', 'swarm');
            if (hasSwarmMarkerFiles(swarmDir)) {
              roots.push({ swarmId: conv.name, swarmDir });
            }
          }
        }
      }
      continue;
    }
    const swarmDir = path.join(brainDir, ent.name, '.system_generated', 'swarm');
    if (hasSwarmMarkerFiles(swarmDir)) {
      roots.push({ swarmId: ent.name, swarmDir });
    }
  }
  return roots;
}

/**
 * 功能 A：直接从底层磁盘检查目标 conversationId 是否存在 Swarm 编队。
 */
function inspectConversationSwarmDiskState(options = {}) {
  const convId = sanitizeConversationId(options.conversationId);
  const appDataDirs = resolveSwarmAppDataDirs(options);
  if (!convId) {
    return {
      ok: true,
      conversationId: '',
      hasSwarm: false,
      swarmId: null,
      member: null,
      boardSummary: null
    };
  }

  const cacheKey = `${convId}|${appDataDirs.join(';')}`;
  const now = Date.now();
  if (!options.force) {
    const hit = swarmDiskCache.get(cacheKey);
    if (hit && (now - hit.at) < SWARM_DISK_CACHE_TTL_MS) {
      return hit.value;
    }
  }

  let result = {
    ok: true,
    conversationId: convId,
    hasSwarm: false,
    swarmId: null,
    member: null,
    boardSummary: null
  };

  for (const appDir of appDataDirs) {
    const brainDir = path.join(appDir, 'brain');
    if (!fs.existsSync(brainDir)) continue;

    // 1. 直接匹配 <brain>/<convId>/.system_generated/swarm
    const directConvDir = path.join(brainDir, convId);
    if (isPathInsideDir(brainDir, directConvDir)) {
      const directSwarmDir = path.join(directConvDir, '.system_generated', 'swarm');
      if (hasSwarmMarkerFiles(directSwarmDir)) {
        result = {
          ok: true,
          conversationId: convId,
          hasSwarm: true,
          swarmId: convId,
          member: 'coordinator',
          boardSummary: buildSwarmBoardSummary(directSwarmDir)
        };
        break;
      }
    }

    // 2. 检查 v1/<realm>/<actor>/<convId> 与其他 swarm 的 worker 成员列表
    const roots = collectCandidateSwarmRoots(brainDir);
    for (const root of roots) {
      if (root.swarmId === convId) {
        result = {
          ok: true,
          conversationId: convId,
          hasSwarm: true,
          swarmId: root.swarmId,
          member: 'coordinator',
          boardSummary: buildSwarmBoardSummary(root.swarmDir)
        };
        break;
      }
      const membersData = safeReadJson(path.join(root.swarmDir, 'members.json'));
      const members = extractMembersArray(membersData);
      const matchedMember = members.find((m) => {
        const cid = String(m?.conversation_id || m?.conversationId || '').trim();
        return cid && cid === convId;
      });
      if (matchedMember) {
        result = {
          ok: true,
          conversationId: convId,
          hasSwarm: true,
          swarmId: root.swarmId,
          member: String(matchedMember.name || matchedMember.role || 'worker'),
          boardSummary: buildSwarmBoardSummary(root.swarmDir)
        };
        break;
      }
    }
    if (result.hasSwarm) break;
  }

  swarmDiskCache.set(cacheKey, { at: now, value: result });
  if (swarmDiskCache.size > 128) {
    const firstKey = swarmDiskCache.keys().next().value;
    if (firstKey) swarmDiskCache.delete(firstKey);
  }
  return result;
}

/**
 * 校验本机 loopback sidecar baseUrl 并规范化为标准 origin + '/'。
 */
function normalizeLoopbackSidecarBaseUrl(rawUrl, fallbackPort = 0) {
  let candidate = String(rawUrl || '').trim();
  if (!candidate && Number.isInteger(Number(fallbackPort)) && Number(fallbackPort) > 0) {
    candidate = `http://127.0.0.1:${Number(fallbackPort)}/`;
  }
  if (!candidate) return null;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:') return null;
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (host !== '127.0.0.1' && host !== 'localhost') return null;
    const port = Number(parsed.port);
    if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
    return `${parsed.protocol}//${host}:${port}/`;
  } catch {
    return null;
  }
}

/**
 * 提取 sidecar baseUrl 中携带的网关鉴权查询串（如 ?token=<UI_TOKEN>），
 * 供 plugin://<authority>/<search> 首次导航向 per-sidecar gateway 完成鉴权与 Cookie 握手。
 */
function extractLoopbackSidecarAuthSearch(rawUrl) {
  const candidate = String(rawUrl || '').trim();
  if (!candidate || !candidate.includes('?')) return '';
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:') return '';
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (host !== '127.0.0.1' && host !== 'localhost') return '';
    const cleanParams = new URLSearchParams();
    for (const [k, v] of parsed.searchParams.entries()) {
      if (k === 'conversationId' || k === 'theme') continue;
      cleanParams.append(k, v);
    }
    const qs = cleanParams.toString();
    return qs ? `?${qs}` : '';
  } catch {
    return '';
  }
}

/**
 * 按官方 remoteSidecars.js 公式计算 plugin:// authority：
 * `${sidecarId.replace(/\//g, '--')}-${webPort}`.toLowerCase()
 */
function computeSidecarAuthority(sidecarId, webPort) {
  const id = String(sidecarId || '').trim();
  const port = Number(webPort);
  if (!id || !Number.isInteger(port) || port < 1 || port > 65535) return '';
  return `${id.replace(/\//g, '--')}-${port}`.toLowerCase();
}

function postJsonLoopback(port, pathname, headers, bodyText, timeoutMs = 2500, useHttps = false) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const done = (err, val) => {
      if (settled) return;
      settled = true;
      if (err) reject(err);
      else resolve(val);
    };
    const transport = useHttps ? https : http;
    const req = transport.request({
      hostname: '127.0.0.1',
      port: Number(port),
      path: pathname,
      method: 'POST',
      agent: false,
      ...(useHttps ? { rejectUnauthorized: false } : {}),
      headers: {
        ...headers,
        'content-length': String(Buffer.byteLength(bodyText))
      }
    }, (res) => {
      const chunks = [];
      let total = 0;
      res.on('data', (chunk) => {
        total += chunk.length;
        if (total <= 4 * 1024 * 1024) chunks.push(chunk);
      });
      res.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8');
        if (res.statusCode && res.statusCode >= 200 && res.statusCode < 300) {
          try {
            done(null, JSON.parse(raw || '{}'));
          } catch (parseErr) {
            done(parseErr);
          }
        } else {
          done(new Error(`GetSidecars HTTP ${res.statusCode || 0}`));
        }
      });
      res.on('error', (err) => done(err));
    });
    req.setTimeout(Math.max(300, Number(timeoutMs) || 2500), () => {
      req.destroy(new Error('GetSidecars timeout'));
    });
    req.on('error', (err) => done(err));
    req.end(bodyText);
  });
}

/**
 * 功能 B：主动调用 Language Server GetSidecars 发现 swarm/swarm_board sidecar，
 * 并在 Electron 主进程幂等注册 customScheme.extensionAuthorities（严禁 clear）。
 */
async function discoverAndRegisterNativeSwarmSidecar(options = {}) {
  const emptyResult = {
    sidecarFound: false,
    sidecarId: null,
    authority: null,
    pluginUrl: null,
    baseUrl: null,
    webPort: null,
    registeredInCustomScheme: false
  };

  let lsPort = Number(options.lsPort || 0);
  let lsUseHttps = Boolean(options.lsUseHttps);
  let lsCsrfToken = String(options.lsCsrfToken || '').trim();

  if (!(lsPort > 0) && typeof options.senderUrl === 'string' && options.senderUrl.trim()) {
    try {
      const su = new URL(options.senderUrl.trim());
      if ((su.protocol === 'http:' || su.protocol === 'https:') && (su.hostname === '127.0.0.1' || su.hostname === 'localhost') && Number(su.port) > 0) {
        lsPort = Number(su.port);
        lsUseHttps = su.protocol === 'https:';
      }
    } catch { }
  }

  if (!(lsPort > 0) || !lsCsrfToken) {
    const lsMod = options.languageServerModule || (() => {
      try { return require('./languageServer'); } catch { return null; }
    })();
    if (lsMod && typeof lsMod === 'object') {
      try {
        if (!(lsPort > 0) && typeof lsMod.getLsBaseUrl === 'function') {
          const bu = String(lsMod.getLsBaseUrl() || '').trim();
          if (bu) {
            const parsed = new URL(bu);
            if (Number(parsed.port) > 0) {
              lsPort = Number(parsed.port);
              lsUseHttps = parsed.protocol === 'https:';
            }
          }
        }
        if (!(lsPort > 0) && typeof lsMod.getLsPort === 'function') {
          lsPort = Number(lsMod.getLsPort() || 0);
        }
        if (!lsCsrfToken && typeof lsMod.getLsCsrfToken === 'function') {
          lsCsrfToken = String(lsMod.getLsCsrfToken() || '').trim();
        }
      } catch { }
    }
  }

  if (!(lsPort > 0) || !lsCsrfToken) {
    const abMod = options.authBootstrapModule || (() => {
      try { return require('./authBootstrap'); } catch { return null; }
    })();
    if (abMod && typeof abMod === 'object') {
      try {
        if (!(lsPort > 0) && typeof abMod.getActiveLsBaseUrl === 'function') {
          const bu = String(abMod.getActiveLsBaseUrl() || '').trim();
          if (bu) {
            const parsed = new URL(bu);
            if (Number(parsed.port) > 0) {
              lsPort = Number(parsed.port);
              lsUseHttps = parsed.protocol === 'https:';
            }
          }
        }
        if (!lsCsrfToken && typeof abMod.getActiveLsCsrfToken === 'function') {
          lsCsrfToken = String(abMod.getActiveLsCsrfToken() || '').trim();
        }
      } catch { }
    }
  }

  const isTestMode = Boolean(
    process.env.AG_METER_TEST_MODE === '1' ||
    process.env.NODE_ENV === 'test' ||
    process.env.NODE_TEST_CONTEXT
  );

  if (!(lsPort > 0) && (!isTestMode || typeof options.localApiConnect === 'function')) {
    try {
      const connectFn = typeof options.localApiConnect === 'function'
        ? options.localApiConnect
        : require('./local-api').connect;
      const api = await connectFn({ useSidecarEnv: true });
      if (api) {
        if (Number(api.port) > 0) {
          lsPort = Number(api.port);
          lsUseHttps = api.https === true || String(api.protocol || '').startsWith('https');
        }
        if (!lsCsrfToken && api.csrf) lsCsrfToken = String(api.csrf).trim();
        if (!lsCsrfToken && api.csrfToken) lsCsrfToken = String(api.csrfToken).trim();
      }
    } catch { }
  }

  if (!Number.isInteger(lsPort) || lsPort < 1 || lsPort > 65535) {
    return emptyResult;
  }

  let data = null;
  try {
    const headers = {
      'content-type': 'application/json',
      'connect-protocol-version': '1',
      ...(lsCsrfToken ? { 'x-codeium-csrf-token': lsCsrfToken } : {})
    };
    if (typeof options.fetchFn === 'function') {
      const resp = await options.fetchFn(
        `http://127.0.0.1:${lsPort}/exa.language_server_pb.LanguageServerService/GetSidecars`,
        { method: 'POST', headers, body: '{}' }
      );
      if (resp && typeof resp.json === 'function') {
        data = await resp.json();
      } else if (resp && typeof resp === 'object') {
        data = resp;
      }
    } else {
      data = await postJsonLoopback(
        lsPort,
        '/exa.language_server_pb.LanguageServerService/GetSidecars',
        headers,
        '{}',
        options.timeoutMs || 2500,
        lsUseHttps
      );
    }
  } catch {
    return emptyResult;
  }

  const sidecars = Array.isArray(data?.sidecars)
    ? data.sidecars
    : (Array.isArray(data?.sidecar_infos) ? data.sidecar_infos : []);
  if (!sidecars.length) return emptyResult;

  const cs = options.customSchemeModule !== undefined
    ? options.customSchemeModule
    : (() => {
      try { return require('./customScheme'); } catch { return null; }
    })();

  let registeredInCustomScheme = false;
  let swarmHit = null;

  for (const sc of sidecars) {
    if (!sc || typeof sc !== 'object') continue;
    const scId = String(sc.sidecarId || sc.sidecar_id || sc.id || '').trim();
    const rawWebPort = Number(sc.webPort ?? sc.web_port ?? sc.port ?? 0);
    const rawBaseUrl = String(sc.baseUrl || sc.base_url || sc.url || '').trim();
    const normalizedBase = normalizeLoopbackSidecarBaseUrl(rawBaseUrl, rawWebPort);
    if (!scId || !normalizedBase) continue;
    let effectiveWebPort = rawWebPort;
    if (!(effectiveWebPort > 0)) {
      try { effectiveWebPort = Number(new URL(normalizedBase).port); } catch { }
    }
    const authority = computeSidecarAuthority(scId, effectiveWebPort);
    if (!authority) continue;

    // 幂等注册进 Electron 主进程 customScheme.extensionAuthorities（绝不调用 .clear()）
    if (cs && cs.extensionAuthorities instanceof Map) {
      if (!cs.extensionAuthorities.has(authority)) {
        cs.extensionAuthorities.set(authority, normalizedBase);
      }
      registeredInCustomScheme = true;
    }

    const isExactSwarm = scId.toLowerCase() === 'swarm/swarm_board';
    const isSwarmPrefix = /^swarm(\/|$)/i.test(scId);
    if (isExactSwarm || (!swarmHit && isSwarmPrefix)) {
      const authSearch = extractLoopbackSidecarAuthSearch(rawBaseUrl);
      swarmHit = {
        sidecarFound: true,
        sidecarId: scId,
        authority,
        pluginUrl: `plugin://${authority}/${authSearch}`,
        baseUrl: `${normalizedBase}${authSearch}`,
        webPort: effectiveWebPort,
        registeredInCustomScheme
      };
    }
  }

  if (swarmHit) {
    swarmHit.registeredInCustomScheme = registeredInCustomScheme;
    return swarmHit;
  }
  return { ...emptyResult, registeredInCustomScheme };
}

/**
 * 统一入口：组合底层磁盘状态判定与 Sidecar 发现/主进程协议注册。
 */
async function getSwarmSessionStatus(options = {}) {
  const disk = inspectConversationSwarmDiskState(options);
  const skipSidecar = options.skipSidecarDiscovery === true
    || (!disk.hasSwarm && options.discoverSidecarWhenEmpty !== true);
  const sidecar = skipSidecar
    ? {
      sidecarFound: false,
      sidecarId: null,
      authority: null,
      pluginUrl: null,
      baseUrl: null,
      webPort: null,
      registeredInCustomScheme: false
    }
    : await discoverAndRegisterNativeSwarmSidecar(options);

  return {
    ok: true,
    conversationId: disk.conversationId,
    hasSwarm: disk.hasSwarm,
    swarmId: disk.swarmId,
    member: disk.member,
    boardSummary: disk.boardSummary,
    sidecarFound: sidecar.sidecarFound,
    sidecarId: sidecar.sidecarId,
    authority: sidecar.authority,
    pluginUrl: sidecar.pluginUrl,
    baseUrl: sidecar.baseUrl,
    webPort: sidecar.webPort,
    registeredInCustomScheme: sidecar.registeredInCustomScheme
  };
}

function clearSwarmDiskCacheForTest() {
  swarmDiskCache.clear();
}

module.exports = {
  sanitizeConversationId,
  resolveSwarmAppDataDirs,
  computeSidecarAuthority,
  normalizeLoopbackSidecarBaseUrl,
  inspectConversationSwarmDiskState,
  discoverAndRegisterNativeSwarmSidecar,
  getSwarmSessionStatus,
  clearSwarmDiskCacheForTest
};
