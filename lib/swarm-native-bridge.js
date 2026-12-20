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
const SWARM_BRAIN_INDEX_MAX_DIRS = 32;
const SWARM_LINE_SCAN_CHUNK_BYTES = 64 * 1024;
const swarmDiskCache = new Map();
const swarmBrainIndexCache = new Map();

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
  let fd = null;
  try {
    if (!fs.existsSync(filePath)) return 0;
    const stat = fs.statSync(filePath);
    if (!stat.isFile() || stat.size === 0 || stat.size > 32 * 1024 * 1024) return 0;
    fd = fs.openSync(filePath, 'r');
    const buf = Buffer.allocUnsafe(Math.min(stat.size, SWARM_LINE_SCAN_CHUNK_BYTES));
    let count = 0;
    let lineHasNonWhitespace = false;
    let offset = 0;
    while (offset < stat.size) {
      const toRead = Math.min(buf.length, stat.size - offset);
      const n = fs.readSync(fd, buf, 0, toRead, offset);
      if (!n || n <= 0) break;
      offset += n;
      for (let i = 0; i < n; i++) {
        const b = buf[i];
        if (b === 0x0A) {
          if (lineHasNonWhitespace) {
            count += 1;
            lineHasNonWhitespace = false;
          }
        } else if (b !== 0x20 && b !== 0x09 && b !== 0x0D) {
          lineHasNonWhitespace = true;
        }
      }
    }
    if (lineHasNonWhitespace) count += 1;
    return count;
  } catch {
    return 0;
  } finally {
    if (fd !== null) {
      try { fs.closeSync(fd); } catch {}
    }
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

function getOrBuildBrainSwarmIndex(brainDir, nowMs, force = false) {
  const resolvedBrainDir = path.resolve(brainDir);
  let dirMtimeMs = 0;
  try {
    const st = fs.statSync(resolvedBrainDir);
    if (!st.isDirectory()) return null;
    dirMtimeMs = Number(st.mtimeMs) || 0;
  } catch {
    swarmBrainIndexCache.delete(resolvedBrainDir);
    return null;
  }

  if (!force) {
    const cached = swarmBrainIndexCache.get(resolvedBrainDir);
    if (cached && cached.dirMtimeMs === dirMtimeMs && (nowMs - cached.at) < SWARM_DISK_CACHE_TTL_MS) {
      return cached;
    }
  }

  const roots = collectCandidateSwarmRoots(resolvedBrainDir);
  const coordinatorByConvId = new Map();
  const memberByConvId = new Map();

  for (const root of roots) {
    if (root.swarmId && !coordinatorByConvId.has(root.swarmId)) {
      coordinatorByConvId.set(root.swarmId, root);
    }
    const membersData = safeReadJson(path.join(root.swarmDir, 'members.json'));
    const members = extractMembersArray(membersData);
    for (const m of members) {
      const cid = String(m?.conversation_id || m?.conversationId || '').trim();
      if (cid && !memberByConvId.has(cid)) {
        memberByConvId.set(cid, {
          swarmId: root.swarmId,
          swarmDir: root.swarmDir,
          member: String(m?.name || m?.role || 'worker')
        });
      }
    }
  }

  const indexEntry = {
    at: nowMs,
    dirMtimeMs,
    coordinatorByConvId,
    memberByConvId
  };
  if (swarmBrainIndexCache.has(resolvedBrainDir)) {
    swarmBrainIndexCache.delete(resolvedBrainDir);
  } else if (swarmBrainIndexCache.size >= SWARM_BRAIN_INDEX_MAX_DIRS) {
    const oldest = swarmBrainIndexCache.keys().next().value;
    if (oldest !== undefined) swarmBrainIndexCache.delete(oldest);
  }
  swarmBrainIndexCache.set(resolvedBrainDir, indexEntry);
  return indexEntry;
}

/**
 * 基于 Map 预索引在 O(N + M) 线性时间内构建百节点级 Swarm 父子拓扑与消息关联图。
 */
function buildSwarmTopology(input = {}, options = {}) {
  const swarmId = String(input?.swarmId || input?.id || '').trim() || 'swarm';
  const title = String(input?.title || input?.name || 'Swarm').trim() || 'Swarm';
  const rawMembers = Array.isArray(input?.members) ? input.members : extractMembersArray(input?.members);
  const rawSessions = Array.isArray(input?.sessions) ? input.sessions : [];
  const rawMessages = Array.isArray(input?.messages) ? input.messages : [];
  const rawParentLinks = Array.isArray(input?.parentLinks) ? input.parentLinks : [];

  const nodeById = new Map();
  const nodeIdByName = new Map();
  const registerNameAlias = (rawName, nodeId) => {
    const clean = String(rawName || '').trim().toLowerCase();
    if (clean && !nodeIdByName.has(clean)) {
      nodeIdByName.set(clean, nodeId);
    }
  };

  const ensureNode = (rawId, defaults = {}) => {
    const id = String(rawId || '').trim();
    if (!id) return null;
    let node = nodeById.get(id);
    if (!node) {
      node = {
        id,
        conversationId: id,
        name: String(defaults.name || id).trim() || id,
        role: String(defaults.role || 'worker').trim() || 'worker',
        status: String(defaults.status || 'active').trim() || 'active',
        model: String(defaults.model || '').trim(),
        parentId: defaults.parentId ? String(defaults.parentId).trim() : null,
        spawnedBy: defaults.spawnedBy ? String(defaults.spawnedBy).trim() : null,
        totalTokens: Number(defaults.totalTokens || 0) || 0,
        updatedAtMs: Number(defaults.updatedAtMs || 0) || 0,
        depth: 0,
        sentCount: 0,
        receivedCount: 0,
        lastMessageAtMs: 0,
        childIds: []
      };
      nodeById.set(id, node);
    }
    return node;
  };

  let coordinatorId = String(input?.coordinatorId || '').trim() || null;
  if (coordinatorId) {
    const coord = ensureNode(coordinatorId, { name: 'coordinator', role: 'coordinator', status: 'active' });
    if (coord) {
      registerNameAlias('coordinator', coord.id);
      registerNameAlias(coord.name, coord.id);
    }
  }

  // 1. O(N) 归并成员列表
  for (let i = 0; i < rawMembers.length; i++) {
    const m = rawMembers[i];
    if (!m || typeof m !== 'object') continue;
    const rawName = String(m.name || m.role || m.id || `worker-${i + 1}`).trim();
    const convId = String(m.conversation_id || m.conversationId || m.id || rawName).trim();
    if (!convId) continue;
    const role = String(m.role || (rawName.toLowerCase() === 'coordinator' ? 'coordinator' : 'worker')).trim();
    const isCoordinator = role.toLowerCase() === 'coordinator' || rawName.toLowerCase() === 'coordinator';
    if (!coordinatorId && isCoordinator) coordinatorId = convId;

    const node = ensureNode(convId, { name: rawName, role });
    if (rawName) node.name = rawName;
    if (role) node.role = role;
    if (m.status || m.state) node.status = String(m.status || m.state).trim();
    if (m.model) node.model = String(m.model).trim();
    const parentRaw = m.parentConversationId || m.parent_conversation_id || m.parentId || m.parent_id;
    if (parentRaw && !node.parentId) node.parentId = String(parentRaw).trim();
    const spawnedByRaw = m.spawnedBy || m.spawned_by || m.addedBy || m.added_by;
    if (spawnedByRaw && !node.spawnedBy) node.spawnedBy = String(spawnedByRaw).trim();
    const tok = Number(m.totalTokens ?? m.tokens ?? 0);
    if (Number.isFinite(tok) && tok > node.totalTokens) node.totalTokens = tok;
    const upd = Number(m.updatedAtMs ?? m.updatedAt ?? 0);
    if (Number.isFinite(upd) && upd > node.updatedAtMs) node.updatedAtMs = upd;

    registerNameAlias(rawName, node.id);
    if (m.id) registerNameAlias(m.id, node.id);
  }

  // 2. O(N) 归并会话运行态
  for (let i = 0; i < rawSessions.length; i++) {
    const s = rawSessions[i];
    if (!s || typeof s !== 'object') continue;
    const convId = String(s.conversationId || s.conversation_id || s.id || '').trim();
    if (!convId) continue;
    const node = ensureNode(convId, {
      name: s.name || s.title || s.role || convId,
      role: s.role || 'worker'
    });
    if (s.status || s.state) node.status = String(s.status || s.state).trim();
    if (s.model) node.model = String(s.model).trim();
    const parentRaw = s.parentConversationId || s.parent_conversation_id || s.parentId || s.parent_id;
    if (parentRaw && !node.parentId) node.parentId = String(parentRaw).trim();
    const tok = Number(s.totalTokens ?? s.usedTokens ?? s.tokens ?? 0);
    if (Number.isFinite(tok) && tok > node.totalTokens) node.totalTokens = tok;
    const upd = Number(s.updatedAtMs ?? s.lastActiveMs ?? s.updatedAt ?? 0);
    if (Number.isFinite(upd) && upd > node.updatedAtMs) node.updatedAtMs = upd;
    if (s.name) registerNameAlias(s.name, node.id);
  }

  // 3. O(L) 应用显式父子连边
  for (let i = 0; i < rawParentLinks.length; i++) {
    const link = rawParentLinks[i];
    if (!link || typeof link !== 'object') continue;
    const childId = String(link.childId || link.childConversationId || link.child || '').trim();
    const parentId = String(link.parentId || link.parentConversationId || link.parent || '').trim();
    if (!childId || !parentId || childId === parentId) continue;
    const childNode = nodeById.get(childId);
    if (childNode) childNode.parentId = parentId;
  }

  if (!coordinatorId && nodeById.size > 0) {
    coordinatorId = nodeIdByName.get('coordinator') || nodeById.keys().next().value || null;
  }

  const resolveRefToNodeId = (rawRef) => {
    const clean = String(rawRef || '').trim();
    if (!clean) return null;
    if (nodeById.has(clean)) return clean;
    const byName = nodeIdByName.get(clean.toLowerCase());
    return byName || null;
  };

  // 4. O(N) 建立父子邻接表并执行无环 BFS 深度计算
  const childrenByParentMap = new Map();
  const rootIds = [];
  let orphanCount = 0;

  for (const node of nodeById.values()) {
    if (node.id === coordinatorId) {
      node.parentId = null;
      rootIds.push(node.id);
      continue;
    }
    let resolvedParent = resolveRefToNodeId(node.parentId) || resolveRefToNodeId(node.spawnedBy);
    if (resolvedParent === node.id) resolvedParent = null;
    if (!resolvedParent && coordinatorId && coordinatorId !== node.id && options.attachUnparentedToCoordinator !== false) {
      resolvedParent = coordinatorId;
    }
    node.parentId = resolvedParent;
    if (resolvedParent && nodeById.has(resolvedParent)) {
      let arr = childrenByParentMap.get(resolvedParent);
      if (!arr) {
        arr = [];
        childrenByParentMap.set(resolvedParent, arr);
      }
      arr.push(node.id);
    } else {
      orphanCount += 1;
      rootIds.push(node.id);
    }
  }

  for (const [pId, kids] of childrenByParentMap.entries()) {
    const pNode = nodeById.get(pId);
    if (pNode) pNode.childIds = kids;
  }

  const visited = new Set();
  const queue = [];
  let qHead = 0;
  let maxDepth = 0;
  for (const rid of rootIds) {
    if (visited.has(rid)) continue;
    visited.add(rid);
    const rNode = nodeById.get(rid);
    if (rNode) {
      rNode.depth = 0;
      queue.push(rNode);
    }
  }

  // 防环兜底：若有孤立环未触达，将环内首节点提升为根并断开入边
  for (const node of nodeById.values()) {
    if (!visited.has(node.id)) {
      node.parentId = null;
      node.depth = 0;
      orphanCount += 1;
      rootIds.push(node.id);
      visited.add(node.id);
      queue.push(node);
    }
    while (qHead < queue.length) {
      const cur = queue[qHead++];
      if (cur.depth > maxDepth) maxDepth = cur.depth;
      const kids = cur.childIds;
      for (let i = 0; i < kids.length; i++) {
        const cid = kids[i];
        if (visited.has(cid)) continue;
        visited.add(cid);
        const childNode = nodeById.get(cid);
        if (childNode) {
          childNode.depth = cur.depth + 1;
          queue.push(childNode);
        }
      }
    }
  }

  // 5. O(M) 单遍消息关联与通信边聚合
  const edgeMap = new Map();
  let linkedMessageCount = 0;
  const recordEdge = (fromId, toId, tsMs) => {
    if (!fromId || !toId || fromId === toId) return;
    const key = `${fromId}\0${toId}`;
    let edge = edgeMap.get(key);
    if (!edge) {
      edge = { from: fromId, to: toId, count: 0, lastAtMs: 0 };
      edgeMap.set(key, edge);
    }
    edge.count += 1;
    if (tsMs > edge.lastAtMs) edge.lastAtMs = tsMs;
  };

  for (let i = 0; i < rawMessages.length; i++) {
    const msg = rawMessages[i];
    if (!msg || typeof msg !== 'object') continue;
    const rawTs = msg.timestampMs ?? msg.ts ?? msg.timestamp ?? msg.createdAt ?? 0;
    const tsMs = typeof rawTs === 'number' && Number.isFinite(rawTs)
      ? rawTs
      : (typeof rawTs === 'string' ? (Date.parse(rawTs) || 0) : 0);

    const senderId = resolveRefToNodeId(msg.senderId || msg.sender || msg.from || msg.author || msg.member);
    if (senderId) {
      const sNode = nodeById.get(senderId);
      if (sNode) {
        sNode.sentCount += 1;
        if (tsMs > sNode.lastMessageAtMs) sNode.lastMessageAtMs = tsMs;
      }
    }

    const recipients = [];
    const pushRecipient = (r) => {
      const resolved = resolveRefToNodeId(r);
      if (resolved) recipients.push(resolved);
    };
    if (msg.recipientId || msg.recipient || msg.to) {
      pushRecipient(msg.recipientId || msg.recipient || msg.to);
    }
    if (Array.isArray(msg.mentions)) {
      for (let j = 0; j < msg.mentions.length; j++) pushRecipient(msg.mentions[j]);
    }
    if (Array.isArray(msg.recipients)) {
      for (let j = 0; j < msg.recipients.length; j++) pushRecipient(msg.recipients[j]);
    }

    if (senderId || recipients.length > 0) linkedMessageCount += 1;
    const seenRecip = recipients.length > 1 ? new Set() : null;
    for (let j = 0; j < recipients.length; j++) {
      const rid = recipients[j];
      if (seenRecip) {
        if (seenRecip.has(rid)) continue;
        seenRecip.add(rid);
      }
      const rNode = nodeById.get(rid);
      if (rNode) {
        rNode.receivedCount += 1;
        if (tsMs > rNode.lastMessageAtMs) rNode.lastMessageAtMs = tsMs;
      }
      if (senderId) recordEdge(senderId, rid, tsMs);
    }
  }

  const nodes = Array.from(nodeById.values());
  const edges = Array.from(edgeMap.values());
  const childrenByParent = {};
  for (const [k, v] of childrenByParentMap.entries()) {
    childrenByParent[k] = v;
  }

  return {
    swarmId,
    title,
    coordinatorId,
    nodeCount: nodes.length,
    edgeCount: edges.length,
    messageCount: rawMessages.length,
    linkedMessageCount,
    orphanCount,
    maxDepth,
    roots: rootIds,
    nodes,
    childrenByParent,
    edges
  };
}

function loadSwarmTopologyFromDisk(swarmDir, options = {}) {
  const membersData = safeReadJson(path.join(swarmDir, 'members.json'));
  const swarmMeta = safeReadJson(path.join(swarmDir, 'swarm.json'));
  const boardFile = path.join(swarmDir, 'board.jsonl');
  const messages = [];
  const maxMessages = Number.isFinite(Number(options.maxMessages)) && Number(options.maxMessages) > 0
    ? Math.floor(Number(options.maxMessages))
    : 5000;
  try {
    if (fs.existsSync(boardFile)) {
      const stat = fs.statSync(boardFile);
      if (stat.isFile() && stat.size > 0 && stat.size <= 16 * 1024 * 1024) {
        const raw = fs.readFileSync(boardFile, 'utf8');
        const lines = raw.split(/\r?\n/);
        for (let i = 0; i < lines.length && messages.length < maxMessages; i++) {
          const line = lines[i].trim();
          if (!line) continue;
          try {
            const parsed = JSON.parse(line);
            if (parsed && typeof parsed === 'object') messages.push(parsed);
          } catch { }
        }
      }
    }
  } catch { }

  return buildSwarmTopology({
    swarmId: options.swarmId || swarmMeta?.id || path.basename(path.dirname(path.dirname(swarmDir))),
    title: swarmMeta?.title || swarmMeta?.name || membersData?.title || 'Swarm',
    coordinatorId: options.coordinatorId || swarmMeta?.coordinatorId || swarmMeta?.coordinator_id || null,
    members: extractMembersArray(membersData),
    messages
  }, options);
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

    // 2. 使用目录级 Map 预索引 O(1) 反查 v1/<realm>/<actor>/<convId> 与各 swarm worker 成员
    const brainIndex = getOrBuildBrainSwarmIndex(brainDir, now, options.force === true);
    if (!brainIndex) continue;

    const coordHit = brainIndex.coordinatorByConvId.get(convId);
    if (coordHit) {
      result = {
        ok: true,
        conversationId: convId,
        hasSwarm: true,
        swarmId: coordHit.swarmId,
        member: 'coordinator',
        boardSummary: buildSwarmBoardSummary(coordHit.swarmDir)
      };
      break;
    }

    const memberHit = brainIndex.memberByConvId.get(convId);
    if (memberHit) {
      result = {
        ok: true,
        conversationId: convId,
        hasSwarm: true,
        swarmId: memberHit.swarmId,
        member: memberHit.member,
        boardSummary: buildSwarmBoardSummary(memberHit.swarmDir)
      };
      break;
    }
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
  swarmBrainIndexCache.clear();
}

module.exports = {
  sanitizeConversationId,
  resolveSwarmAppDataDirs,
  computeSidecarAuthority,
  normalizeLoopbackSidecarBaseUrl,
  inspectConversationSwarmDiskState,
  discoverAndRegisterNativeSwarmSidecar,
  getSwarmSessionStatus,
  buildSwarmTopology,
  loadSwarmTopologyFromDisk,
  clearSwarmDiskCacheForTest
};
