'use strict';

/**
 * 插件内社区 Issue / PR 直提后端服务模块 (lib/meter-community-submit.js)
 *
 * 核心职责：
 * 1. 静默探测本机 GitHub CLI (`gh`) 可执行文件与登录状态（60s 内存缓存，所有子进程显式启用 windowsHide: true）；
 * 2. 支持双通道直发官方仓库 GitHub Issue 与 Pull Request：
 *    - 优先使用用户显式传入的 githubToken 或本地设置保存的可选 communityGithubPat，走 GitHub REST API（自动兼容 meter-proxy）；
 *    - 其次使用本机已登录 gh CLI，通过 execFile 参数数组与临时正文文件直发，杜绝命令注入，发送完毕立即清理临时文件；
 *    - 当两者均不可用或调用失败时，返回结构化 fallbackWeb: true 供前端携带已填标题与正文跳转网页预填页；
 * 3. 严格校验标题、正文、Fork 分支格式，自动补齐脱敏环境签名、Issue 类型前缀与 PR 验收任务清单 (- [x])。
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const http = require('node:http');
const https = require('node:https');
const { execFile } = require('node:child_process');

const COMMUNITY_REPO_OWNER = 'elviscjn-cjn';
const COMMUNITY_REPO_NAME = 'antigravity-context-viewer';
const COMMUNITY_REPO_FULL = `${COMMUNITY_REPO_OWNER}/${COMMUNITY_REPO_NAME}`;
const COMMUNITY_REPO_URL = `https://github.com/${COMMUNITY_REPO_FULL}`;
const COMMUNITY_DEFAULT_API_BASE = 'https://api.github.com';
const COMMUNITY_USER_AGENT = 'Antigravity-Context-Viewer';

const GH_STATUS_CACHE_TTL_MS = 60 * 1000;
const GH_STATUS_TIMEOUT_MS = 4000;
const GH_SUBMIT_TIMEOUT_MS = 15000;
const API_SUBMIT_TIMEOUT_MS = 15000;
const MAX_API_RESPONSE_BYTES = 2 * 1024 * 1024;

const TITLE_MIN_LEN = 3;
const TITLE_MAX_LEN = 200;
const BODY_MIN_LEN = 3;
const BODY_MAX_LEN = 15000;

const GITHUB_LOGIN_RE = /^[a-z\d](?:[a-z\d]|-(?=[a-z\d])){0,38}$/i;
const SAFE_PR_HEAD_RE = /^[A-Za-z0-9_.-]+:[A-Za-z0-9_./-]+$/;
const SAFE_PR_BASE_RE = /^[A-Za-z0-9_.-][A-Za-z0-9_./-]*$/;
const SENSITIVE_LEAK_RE = /(?:[A-Za-z]:\\|\/(?:Users|home|var|etc|mnt|Volumes)\/|[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+|gh[pousr]_[A-Za-z0-9_]{8,}|github_pat_[A-Za-z0-9_]{12,}|Bearer\s+[A-Za-z0-9._-]{8,}|sk-[A-Za-z0-9]{8,}|eyJ[A-Za-z0-9_-]{8,})/i;
const CHECKLIST_ITEM_RE = /^\s*-\s*\[[ xX]\]\s+\S/m;

const ISSUE_CATEGORY_PREFIX = Object.freeze({
  feedback: '[Feedback]',
  bug: '[Bug]',
  feature: '[Feature]'
});

const PR_DEFAULT_CHECKLIST_LINES = Object.freeze([
  'Read `AGENTS.md` and `CONTRIBUTING.md`, confirming changes match repository conventions',
  'Added or updated automated tests in `tests/*.test.js` and verified locally',
  'Verified i18n, theme contrast, build output, and clean checks where applicable'
]);

let ghCapabilityCache = {
  checkedAt: 0,
  key: '',
  ghAvailable: false,
  ghAuthenticated: false,
  ghLogin: '',
  ghPath: ''
};

/**
 * 清空本机 gh 就绪探测的内存缓存（供测试或主动刷新使用）。
 */
function clearCommunitySubmitCapabilityCache() {
  ghCapabilityCache = {
    checkedAt: 0,
    key: '',
    ghAvailable: false,
    ghAuthenticated: false,
    ghLogin: '',
    ghPath: ''
  };
}

/**
 * 校验并规范化可选 GitHub PAT（拒绝换行与空白）。
 * @param {unknown} raw
 * @returns {string}
 */
function sanitizeGithubToken(raw) {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length < 10 || trimmed.length > 300) return '';
  if (/[\s\r\n\0]/.test(trimmed)) return '';
  return trimmed;
}

/**
 * 对错误消息进行脱敏，避免泄露本机路径或 Token。
 * @param {unknown} text
 * @param {string} [tokenToMask]
 * @returns {string}
 */
function redactErrorMessage(text, tokenToMask = '') {
  let msg = String(text || '').replace(/[\r\n]+/g, ' ').trim();
  if (!msg) return '';
  if (tokenToMask) {
    msg = msg.split(tokenToMask).join('[REDACTED]');
  }
  msg = msg
    .replace(/(?:gh[pousr]_[A-Za-z0-9_]+|github_pat_[A-Za-z0-9_]+)/gi, '[REDACTED_TOKEN]')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]');
  return msg.slice(0, 320);
}

/**
 * 归一化平台名称为公开通用标签，不泄露主机名或本机路径。
 */
function normalizePlatformName(rawPlatform) {
  let raw = typeof rawPlatform === 'string' ? rawPlatform.trim() : '';
  if (!raw && typeof process !== 'undefined' && process && typeof process.platform === 'string') {
    raw = process.platform;
  }
  const low = raw.toLowerCase();
  if (!low) return 'Unknown';
  if (low.includes('win')) return 'Windows';
  if (low.includes('mac') || low.includes('darwin') || low.includes('os x')) return 'macOS';
  if (low.includes('linux') || low.includes('x11') || low.includes('ubuntu') || low.includes('debian') || low.includes('fedora')) return 'Linux';
  if (low.includes('web') || low.includes('browser')) return 'Web';
  return 'Unknown';
}

function sanitizeVersion(rawVersion) {
  const raw = String(rawVersion || '').trim().replace(/^v/i, '');
  if (!raw || SENSITIVE_LEAK_RE.test(raw)) return 'unknown';
  const cleaned = raw.replace(/[^0-9A-Za-z._-]/g, '').slice(0, 32);
  if (!cleaned || !/^\d/.test(cleaned)) return 'unknown';
  return cleaned;
}

function sanitizeRuntimeMode(rawMode) {
  const raw = String(rawMode || '').trim();
  if (!raw || SENSITIVE_LEAK_RE.test(raw)) return 'desktop';
  const tokens = raw
    .split(/[|,/]+/)
    .map((seg) => seg.trim().toLowerCase().replace(/[^a-z0-9._ -]/g, '').replace(/\s+/g, '-'))
    .filter((seg) => seg && seg.length <= 24 && !/(?:token|secret|password|passwd|email|user|home|path|key|cookie|auth)/i.test(seg));
  if (!tokens.length) return 'desktop';
  return tokens.slice(0, 2).join('/');
}

/**
 * 提取并脱敏运行环境元信息（仅保留公开的 version / runtimeMode / platform）。
 * @param {object} [meta]
 * @returns {{ version: string, runtimeMode: string, platform: string }}
 */
function sanitizeRuntimeMeta(meta = {}) {
  const src = (meta && typeof meta === 'object') ? meta : {};
  return {
    version: sanitizeVersion(src.version),
    runtimeMode: sanitizeRuntimeMode(src.runtimeMode),
    platform: normalizePlatformName(src.platform)
  };
}

/**
 * 生成公开脱敏的环境签名行，并在正文中尚未包含时附加到末尾。
 */
function buildSanitizedEnvSignature(meta = {}) {
  const clean = sanitizeRuntimeMeta(meta);
  return `<!-- Environment: Antigravity Context Viewer v${clean.version} | Mode: ${clean.runtimeMode} | Platform: ${clean.platform} -->\n\n_Environment: v${clean.version} | ${clean.runtimeMode} | ${clean.platform}_`;
}

function appendEnvSignatureIfMissing(body, meta = {}) {
  const cleanBody = String(body || '').trim();
  const cleanMeta = sanitizeRuntimeMeta(meta);
  const compactTag = `v${cleanMeta.version} | ${cleanMeta.runtimeMode} | ${cleanMeta.platform}`;
  if (cleanBody.includes(compactTag) || /<!--\s*Environment:\s*Antigravity Context Viewer/i.test(cleanBody)) {
    return cleanBody;
  }
  const sig = buildSanitizedEnvSignature(cleanMeta);
  return `${cleanBody}\n\n---\n${sig}`;
}

/**
 * 格式化 Issue 最终标题（校验长度并在缺少 [...] 前缀时按分类补齐前缀）。
 */
function formatIssueTitle(rawTitle, category = 'feedback') {
  const normalized = String(rawTitle || '').replace(/[\r\n\0]+/g, ' ').trim();
  if (normalized.length < TITLE_MIN_LEN || normalized.length > TITLE_MAX_LEN) {
    return { ok: false, reason: 'invalid_title', title: '' };
  }
  const catKey = Object.prototype.hasOwnProperty.call(ISSUE_CATEGORY_PREFIX, String(category || '').trim().toLowerCase())
    ? String(category).trim().toLowerCase()
    : 'feedback';
  const prefix = ISSUE_CATEGORY_PREFIX[catKey];
  if (/^\[[^\]\r\n]{1,24}\]\s*/.test(normalized)) {
    return { ok: true, category: catKey, title: normalized.slice(0, TITLE_MAX_LEN) };
  }
  const combined = `${prefix} ${normalized}`;
  return { ok: true, category: catKey, title: combined.slice(0, TITLE_MAX_LEN) };
}

/**
 * 校验 PR head 分支规格（格式 owner:branch，禁止以 - 开头及 .. 穿越）。
 */
function validatePrHeadSpec(rawHead) {
  const trimmed = String(rawHead || '').trim();
  if (!trimmed || trimmed.length > 160) {
    return { ok: false, reason: 'invalid_head', head: '' };
  }
  if (trimmed.startsWith('-') || trimmed.includes('..') || /[\s\r\n\0`$|;&<>'"\\]/.test(trimmed)) {
    return { ok: false, reason: 'invalid_head', head: '' };
  }
  if (!SAFE_PR_HEAD_RE.test(trimmed)) {
    return { ok: false, reason: 'invalid_head', head: '' };
  }
  const colonIdx = trimmed.indexOf(':');
  const owner = trimmed.slice(0, colonIdx);
  const branch = trimmed.slice(colonIdx + 1);
  if (
    !owner || !branch
    || owner.startsWith('-') || owner.endsWith('-')
    || branch.startsWith('-') || branch.startsWith('/') || branch.endsWith('/')
    || branch.includes('//')
  ) {
    return { ok: false, reason: 'invalid_head', head: '' };
  }
  return { ok: true, head: trimmed, owner, branch };
}

/**
 * 校验 PR 目标基准分支名称（默认 main，禁止以 - 开头及 ..）。
 */
function validatePrBaseSpec(rawBase = 'main') {
  const trimmed = String(rawBase === undefined || rawBase === null || rawBase === '' ? 'main' : rawBase).trim();
  if (!trimmed || trimmed.length > 80) {
    return { ok: false, reason: 'invalid_base', base: '' };
  }
  if (trimmed.startsWith('-') || trimmed.startsWith('/') || trimmed.endsWith('/') || trimmed.includes('..') || trimmed.includes('//')) {
    return { ok: false, reason: 'invalid_base', base: '' };
  }
  if (!SAFE_PR_BASE_RE.test(trimmed)) {
    return { ok: false, reason: 'invalid_base', base: '' };
  }
  return { ok: true, base: trimmed };
}

/**
 * 若 PR 正文尚未包含 Markdown 任务清单 (- [x] / - [ ])，自动在末尾补充规范验收清单。
 */
function ensurePrChecklistInBody(body, checklistConfirmed = true) {
  const cleanBody = String(body || '').trim();
  if (CHECKLIST_ITEM_RE.test(cleanBody)) {
    return cleanBody;
  }
  const mark = checklistConfirmed === false ? ' ' : 'x';
  const checklistBlock = [
    '## Checklist',
    '',
    ...PR_DEFAULT_CHECKLIST_LINES.map((line) => `- [${mark}] ${line}`)
  ].join('\n');
  return `${cleanBody}\n\n${checklistBlock}`;
}

/**
 * 在 PATH 与跨平台常见安装路径探测本机 gh 可执行文件。
 * @param {object} [options]
 * @returns {{ found: boolean, path: string|null }}
 */
function findGhExecutable(options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const fsImpl = opts.fs || fs;

  if (typeof opts.ghPath === 'string' && opts.ghPath.trim()) {
    const custom = opts.ghPath.trim();
    if (opts.skipPathExistsCheck === true) {
      return { found: true, path: custom };
    }
    try {
      if (fsImpl.existsSync(custom) && fsImpl.statSync(custom).isFile()) {
        return { found: true, path: custom };
      }
    } catch { }
    return { found: false, path: null };
  }

  const env = opts.env || process.env || {};
  const platform = opts.platform || process.platform;
  const pathSep = platform === 'win32' ? ';' : ':';
  const binNames = platform === 'win32' ? ['gh.exe', 'gh.cmd', 'gh'] : ['gh'];

  const pathEnv = String(env.PATH || env.Path || '');
  for (const dir of pathEnv.split(pathSep)) {
    const cleanDir = dir.trim().replace(/^"|"$/g, '');
    if (!cleanDir) continue;
    for (const bn of binNames) {
      const candidate = path.join(cleanDir, bn);
      try {
        if (fsImpl.existsSync(candidate) && fsImpl.statSync(candidate).isFile()) {
          return { found: true, path: candidate };
        }
      } catch { }
    }
  }

  const localAppData = String(env.LOCALAPPDATA || '').trim();
  const extraCandidates = platform === 'win32'
    ? [
      'D:\\Tools\\gh\\bin\\gh.exe',
      'C:\\Program Files\\GitHub CLI\\gh.exe',
      'C:\\Program Files (x86)\\GitHub CLI\\gh.exe',
      ...(localAppData ? [path.join(localAppData, 'Programs', 'GitHub CLI', 'gh.exe')] : [])
    ]
    : [
      '/opt/homebrew/bin/gh',
      '/usr/local/bin/gh',
      '/usr/bin/gh'
    ];

  for (const candidate of extraCandidates) {
    try {
      if (fsImpl.existsSync(candidate) && fsImpl.statSync(candidate).isFile()) {
        return { found: true, path: candidate };
      }
    } catch { }
  }

  return { found: false, path: null };
}

/**
 * 通过参数数组执行 gh CLI（严禁使用 shell 拼接，强制启用 windowsHide: true）。
 */
async function runGhExecAsync(args, options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const timeoutMs = Math.max(500, Math.min(30000, Number(opts.timeoutMs) || GH_STATUS_TIMEOUT_MS));

  if (typeof opts.ghRunner === 'function') {
    try {
      const res = await opts.ghRunner(args, { timeoutMs, windowsHide: true });
      if (typeof res === 'string') {
        return { ok: true, stdout: res, stderr: '', code: 0 };
      }
      if (res && typeof res === 'object') {
        const ok = res.ok !== undefined ? Boolean(res.ok) : Number(res.code ?? 0) === 0;
        return {
          ok,
          stdout: String(res.stdout ?? ''),
          stderr: String(res.stderr ?? ''),
          code: Number.isFinite(Number(res.code)) ? Number(res.code) : (ok ? 0 : 1)
        };
      }
      return { ok: false, stdout: '', stderr: 'invalid_runner_result', code: 1 };
    } catch (err) {
      return { ok: false, stdout: '', stderr: err?.message || 'gh_runner_failed', code: 1 };
    }
  }

  const ghBin = typeof opts.resolvedGhPath === 'string' && opts.resolvedGhPath.trim()
    ? opts.resolvedGhPath.trim()
    : findGhExecutable(opts).path;

  if (!ghBin) {
    return { ok: false, stdout: '', stderr: 'gh_not_found', code: 127 };
  }

  return await new Promise((resolve) => {
    try {
      execFile(
        ghBin,
        args,
        { timeout: timeoutMs, windowsHide: true, maxBuffer: 1024 * 1024 },
        (err, stdout, stderr) => {
          if (err) {
            resolve({
              ok: false,
              stdout: String(stdout || ''),
              stderr: String(stderr || err.message || ''),
              code: Number.isFinite(Number(err.code)) ? Number(err.code) : 1
            });
            return;
          }
          resolve({
            ok: true,
            stdout: String(stdout || ''),
            stderr: String(stderr || ''),
            code: 0
          });
        }
      );
    } catch (err) {
      resolve({ ok: false, stdout: '', stderr: err?.message || 'exec_failed', code: 1 });
    }
  });
}

function parseGhAuthStatusLogin(output) {
  const text = String(output || '');
  const patterns = [
    /Logged in to\s+\S+\s+account\s+([A-Za-z0-9-]+)\b/i,
    /Logged in to\s+\S+\s+as\s+([A-Za-z0-9-]+)\b/i
  ];
  for (const re of patterns) {
    const m = re.exec(text);
    if (m && m[1] && GITHUB_LOGIN_RE.test(m[1].trim())) {
      return m[1].trim();
    }
  }
  return '';
}

function readSavedTokenSafely(options = {}) {
  if (typeof options.readSavedToken === 'function') {
    try {
      return sanitizeGithubToken(options.readSavedToken());
    } catch {
      return '';
    }
  }
  return '';
}

/**
 * 接口 1：探测本机 GitHub 直提能力（gh 可用性与登录状态缓存 60s，hasSavedToken 实时读取）。
 */
async function getCommunitySubmitCapability(options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const nowMs = Number.isFinite(Number(opts.nowMs)) ? Number(opts.nowMs) : Date.now();
  const hasSavedToken = Boolean(readSavedTokenSafely(opts));
  const hasCustomRunner = typeof opts.ghRunner === 'function';
  const allowCache = !hasCustomRunner || typeof opts.cacheKey === 'string';
  const cacheKey = String(opts.cacheKey || opts.ghPath || 'default');

  if (
    allowCache
    && opts.force !== true
    && opts.bypassCache !== true
    && ghCapabilityCache.key === cacheKey
    && ghCapabilityCache.checkedAt > 0
    && (nowMs - ghCapabilityCache.checkedAt) >= 0
    && (nowMs - ghCapabilityCache.checkedAt) < GH_STATUS_CACHE_TTL_MS
  ) {
    return {
      ok: true,
      ghAvailable: ghCapabilityCache.ghAvailable,
      ghAuthenticated: ghCapabilityCache.ghAuthenticated,
      ghLogin: ghCapabilityCache.ghLogin,
      hasSavedToken,
      ready: Boolean(ghCapabilityCache.ghAuthenticated || hasSavedToken),
      fromCache: true
    };
  }

  const found = hasCustomRunner
    ? { found: opts.ghAvailable !== false, path: opts.ghPath || 'gh' }
    : findGhExecutable(opts);

  if (!found.found) {
    if (allowCache) {
      ghCapabilityCache = {
        checkedAt: nowMs,
        key: cacheKey,
        ghAvailable: false,
        ghAuthenticated: false,
        ghLogin: '',
        ghPath: ''
      };
    }
    return {
      ok: true,
      ghAvailable: false,
      ghAuthenticated: false,
      ghLogin: '',
      hasSavedToken,
      ready: hasSavedToken,
      fromCache: false
    };
  }

  let ghAuthenticated = false;
  let ghLogin = '';

  const apiUserRes = await runGhExecAsync(['api', 'user', '--jq', '.login'], {
    ...opts,
    resolvedGhPath: found.path,
    timeoutMs: opts.timeoutMs ?? GH_STATUS_TIMEOUT_MS
  });
  const firstLine = String(apiUserRes.stdout || '').trim().split(/\r?\n/)[0]?.trim() || '';
  if (apiUserRes.ok && GITHUB_LOGIN_RE.test(firstLine)) {
    ghAuthenticated = true;
    ghLogin = firstLine;
  } else {
    const authStatusRes = await runGhExecAsync(['auth', 'status'], {
      ...opts,
      resolvedGhPath: found.path,
      timeoutMs: opts.timeoutMs ?? GH_STATUS_TIMEOUT_MS
    });
    const combinedOut = `${authStatusRes.stdout || ''}\n${authStatusRes.stderr || ''}`;
    const parsedLogin = parseGhAuthStatusLogin(combinedOut);
    if (authStatusRes.ok || parsedLogin) {
      ghAuthenticated = true;
      ghLogin = parsedLogin;
    }
  }

  if (allowCache) {
    ghCapabilityCache = {
      checkedAt: nowMs,
      key: cacheKey,
      ghAvailable: true,
      ghAuthenticated,
      ghLogin,
      ghPath: found.path || ''
    };
  }

  return {
    ok: true,
    ghAvailable: true,
    ghAuthenticated,
    ghLogin,
    hasSavedToken,
    ready: Boolean(ghAuthenticated || hasSavedToken),
    fromCache: false
  };
}

function normalizeApiBaseUrl(raw) {
  const s = typeof raw === 'string' && raw.trim() ? raw.trim() : COMMUNITY_DEFAULT_API_BASE;
  return s.replace(/\/+$/, '');
}

function resolveProxyForGithubHost(hostname, options = {}) {
  try {
    const proxyMod = require('./meter-proxy');
    if (proxyMod.isLoopbackHost && proxyMod.isLoopbackHost(hostname)) return null;
    if (typeof proxyMod.resolveEffectiveProxyForRequest === 'function') {
      const eff = proxyMod.resolveEffectiveProxyForRequest({
        useProxy: options.useProxy !== false
      });
      if (eff && eff.enabled && eff.httpProxy) {
        if (typeof proxyMod.matchesNoProxy === 'function' && proxyMod.matchesNoProxy(hostname, eff.noProxy)) {
          return null;
        }
        const parsed = proxyMod.parseAndValidateProxyUrl(eff.httpProxy);
        if (parsed && parsed.ok) {
          return { parsed, strict: Boolean(eff.strict), proxyMod };
        }
      }
    }
  } catch { }
  return null;
}

/**
 * 通过 Node https / http（自动兼容 meter-proxy 隧道）或注入 fetchImpl 调用 GitHub REST API POST。
 */
async function requestGithubApiPostAsync(apiPath, bodyObj, token, options = {}) {
  const apiBase = normalizeApiBaseUrl(options.apiBaseUrl);
  const urlStr = `${apiBase}${apiPath.startsWith('/') ? apiPath : `/${apiPath}`}`;
  const jsonPayload = JSON.stringify(bodyObj || {});
  const timeoutMs = Math.max(1000, Math.min(30000, Number(options.timeoutMs) || API_SUBMIT_TIMEOUT_MS));

  const headers = {
    'Accept': 'application/vnd.github+json',
    'Authorization': `Bearer ${token}`,
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': COMMUNITY_USER_AGENT,
    'Content-Type': 'application/json; charset=utf-8'
  };

  if (typeof options.fetchImpl === 'function') {
    try {
      const resp = await options.fetchImpl(urlStr, {
        method: 'POST',
        headers,
        body: jsonPayload,
        timeoutMs
      });
      if (!resp || typeof resp !== 'object') {
        return { ok: false, status: 0, data: null, error: 'empty_response' };
      }
      const status = Number(resp.status ?? resp.statusCode ?? 0) || 0;
      let data = null;
      if (resp.data !== undefined) {
        data = resp.data;
      } else if (typeof resp.json === 'function') {
        try { data = await resp.json(); } catch { data = null; }
      } else if (typeof resp.text === 'function') {
        try {
          const txt = await resp.text();
          data = txt ? JSON.parse(txt) : null;
        } catch { data = null; }
      } else if (typeof resp.body === 'string') {
        try { data = resp.body ? JSON.parse(resp.body) : null; } catch { data = null; }
      }
      return { ok: status >= 200 && status < 300, status, data, error: null };
    } catch (err) {
      return { ok: false, status: 0, data: null, error: redactErrorMessage(err?.message || 'fetch_failed', token) };
    }
  }

  let parsedUrl;
  try {
    parsedUrl = new URL(urlStr);
  } catch {
    return { ok: false, status: 0, data: null, error: 'invalid_url' };
  }

  const isHttps = parsedUrl.protocol === 'https:';
  const transportMod = isHttps ? https : http;
  const payloadBuf = Buffer.from(jsonPayload, 'utf8');
  headers['Content-Length'] = String(payloadBuf.length);

  let tunnelSocket = null;
  if (options.useProxy !== false && isHttps) {
    const proxyInfo = resolveProxyForGithubHost(parsedUrl.hostname, options);
    if (proxyInfo && proxyInfo.parsed) {
      try {
        const targetPort = Number(parsedUrl.port) || 443;
        if (proxyInfo.parsed.isSocks && typeof proxyInfo.proxyMod.openSocks5Tunnel === 'function') {
          tunnelSocket = await proxyInfo.proxyMod.openSocks5Tunnel(proxyInfo.parsed, parsedUrl.hostname, targetPort, timeoutMs);
        } else if (typeof proxyInfo.proxyMod.openHttpConnectTunnel === 'function') {
          tunnelSocket = await proxyInfo.proxyMod.openHttpConnectTunnel(proxyInfo.parsed, parsedUrl.hostname, targetPort, timeoutMs);
        }
      } catch (tunnelErr) {
        if (proxyInfo.strict) {
          return { ok: false, status: 0, data: null, error: redactErrorMessage(tunnelErr?.message || 'proxy_tunnel_failed', token) };
        }
        tunnelSocket = null;
      }
    }
  }

  return await new Promise((resolve) => {
    let settled = false;
    const finish = (val) => {
      if (settled) return;
      settled = true;
      resolve(val);
    };

    const reqOptions = {
      protocol: parsedUrl.protocol,
      hostname: parsedUrl.hostname,
      port: parsedUrl.port ? Number(parsedUrl.port) : (isHttps ? 443 : 80),
      path: `${parsedUrl.pathname}${parsedUrl.search}`,
      method: 'POST',
      headers,
      timeout: timeoutMs
    };

    if (tunnelSocket) {
      reqOptions.socket = tunnelSocket;
      reqOptions.agent = false;
      if (isHttps) reqOptions.servername = parsedUrl.hostname;
    }

    let req;
    try {
      req = transportMod.request(reqOptions, (res) => {
        const chunks = [];
        let totalBytes = 0;
        let oversized = false;
        res.on('data', (chunk) => {
          if (oversized) return;
          totalBytes += chunk.length;
          if (totalBytes > MAX_API_RESPONSE_BYTES) {
            oversized = true;
            try { req.destroy(); } catch { }
            finish({ ok: false, status: Number(res.statusCode || 0), data: null, error: 'response_too_large' });
            return;
          }
          chunks.push(chunk);
        });
        res.on('end', () => {
          if (oversized) return;
          const status = Number(res.statusCode || 0);
          const rawText = Buffer.concat(chunks).toString('utf8');
          let data = null;
          if (rawText.trim()) {
            try { data = JSON.parse(rawText); } catch { data = null; }
          }
          finish({ ok: status >= 200 && status < 300, status, data, error: null });
        });
        res.on('error', (err) => {
          finish({ ok: false, status: Number(res.statusCode || 0), data: null, error: redactErrorMessage(err?.message || 'response_error', token) });
        });
      });
    } catch (err) {
      try { tunnelSocket?.destroy?.(); } catch { }
      finish({ ok: false, status: 0, data: null, error: redactErrorMessage(err?.message || 'request_init_failed', token) });
      return;
    }

    req.setTimeout(timeoutMs, () => {
      try { req.destroy(new Error('timeout')); } catch { }
      finish({ ok: false, status: 0, data: null, error: 'timeout' });
    });
    req.on('error', (err) => {
      finish({ ok: false, status: 0, data: null, error: redactErrorMessage(err?.message || 'network_error', token) });
    });
    req.end(payloadBuf);
  });
}

function classifyGithubApiError(res, tokenToMask = '') {
  const status = Number(res?.status || 0);
  const apiMsg = typeof res?.data?.message === 'string' ? res.data.message : '';
  const firstSubErr = Array.isArray(res?.data?.errors) && res.data.errors[0]
    ? (res.data.errors[0].message || res.data.errors[0].code || '')
    : '';
  const detail = redactErrorMessage([apiMsg, firstSubErr, res?.error].filter(Boolean).join(' · '), tokenToMask);

  if (status === 401) return { reason: 'auth_failed', message: detail || 'GitHub token authentication failed' };
  if (status === 403 || status === 429) return { reason: 'rate_limited_or_forbidden', message: detail || 'GitHub API permission denied or rate limited' };
  if (status === 422) return { reason: 'validation_failed', message: detail || 'GitHub rejected the submission parameters' };
  if (status === 404) return { reason: 'not_found', message: detail || 'Target repository or branch was not found' };
  if (status === 0) return { reason: 'network_error', message: detail || 'Network request to GitHub failed' };
  return { reason: 'api_error', message: detail || `GitHub API returned HTTP ${status}` };
}

function createTempMarkdownFile(prefix, content, options = {}) {
  const tmpDir = typeof options.tmpDir === 'string' && options.tmpDir.trim()
    ? options.tmpDir.trim()
    : os.tmpdir();
  fs.mkdirSync(tmpDir, { recursive: true });
  const rand = crypto.randomBytes(8).toString('hex');
  const filePath = path.join(tmpDir, `${prefix}-${process.pid}-${Date.now()}-${rand}.md`);
  fs.writeFileSync(filePath, String(content || ''), { encoding: 'utf8', mode: 0o600 });
  return filePath;
}

function removeFileQuietly(filePath) {
  if (!filePath) return;
  try {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch { }
}

function extractCreatedUrl(output, kind) {
  const text = String(output || '');
  const seg = kind === 'pr' ? 'pull' : 'issues';
  const exactRe = new RegExp(`https://github\\.com/${COMMUNITY_REPO_OWNER}/${COMMUNITY_REPO_NAME}/${seg}/(\\d+)`, 'i');
  const m1 = exactRe.exec(text);
  if (m1) {
    return {
      url: m1[0],
      number: Number(m1[1])
    };
  }
  const genericRe = new RegExp(`https://github\\.com/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+/${seg}/(\\d+)`, 'i');
  const m2 = genericRe.exec(text);
  if (m2) {
    return {
      url: m2[0],
      number: Number(m2[1])
    };
  }
  return null;
}

function maybePersistToken(payload, options) {
  if (!options || typeof options.writeSavedToken !== 'function') return;
  if (payload?.clearSavedToken === true) {
    try { options.writeSavedToken(''); } catch { }
    return;
  }
  if (payload?.saveToken === true) {
    const clean = sanitizeGithubToken(payload?.githubToken);
    if (clean) {
      try { options.writeSavedToken(clean); } catch { }
    }
  }
}

/**
 * 接口 2：插件内直接提交 GitHub Issue（优先 githubToken / 本地保存 PAT -> 其次本机 gh CLI -> 兜底返回 fallbackWeb）。
 */
async function submitCommunityIssue(payload = {}, options = {}) {
  const bodyObj = (payload && typeof payload === 'object') ? payload : {};
  const opts = (options && typeof options === 'object') ? options : {};

  const titleCheck = formatIssueTitle(bodyObj.title, bodyObj.category);
  if (!titleCheck.ok) {
    return {
      ok: false,
      fallbackWeb: false,
      reason: 'invalid_title',
      message: `Title must be between ${TITLE_MIN_LEN} and ${TITLE_MAX_LEN} characters.`
    };
  }

  const trimmedBody = String(bodyObj.body || '').trim();
  if (trimmedBody.length < BODY_MIN_LEN || trimmedBody.length > BODY_MAX_LEN) {
    return {
      ok: false,
      fallbackWeb: false,
      reason: 'invalid_body',
      message: `Body must be between ${BODY_MIN_LEN} and ${BODY_MAX_LEN} characters.`
    };
  }

  const finalTitle = titleCheck.title;
  const finalBody = appendEnvSignatureIfMissing(trimmedBody, bodyObj.runtimeMeta || {});

  maybePersistToken(bodyObj, opts);

  const explicitToken = sanitizeGithubToken(bodyObj.githubToken);
  const savedToken = explicitToken ? '' : readSavedTokenSafely(opts);
  const effectiveToken = explicitToken || savedToken;

  if (effectiveToken) {
    const apiRes = await requestGithubApiPostAsync(
      `/repos/${COMMUNITY_REPO_OWNER}/${COMMUNITY_REPO_NAME}/issues`,
      { title: finalTitle, body: finalBody },
      effectiveToken,
      opts
    );
    if (apiRes.ok && apiRes.data && apiRes.data.html_url) {
      return {
        ok: true,
        channel: 'github-api',
        issueNumber: Number(apiRes.data.number) || null,
        issueUrl: String(apiRes.data.html_url),
        finalTitle
      };
    }
    const errInfo = classifyGithubApiError(apiRes, effectiveToken);
    return {
      ok: false,
      fallbackWeb: true,
      channel: 'github-api',
      reason: errInfo.reason,
      message: errInfo.message,
      status: apiRes.status || 0
    };
  }

  const cap = await getCommunitySubmitCapability({
    ...opts,
    force: opts.forceGhDetect === true
  });
  if (!cap.ghAvailable || !cap.ghAuthenticated) {
    return {
      ok: false,
      fallbackWeb: true,
      reason: cap.ghAvailable ? 'gh_not_authenticated' : 'gh_unavailable',
      message: cap.ghAvailable
        ? 'GitHub CLI is installed but not logged in.'
        : 'Neither GitHub CLI login nor a personal access token is available.'
    };
  }

  let tmpBodyPath = null;
  try {
    tmpBodyPath = createTempMarkdownFile('acv-issue-body', finalBody, opts);
    const foundGh = typeof opts.ghRunner === 'function' ? { path: 'gh' } : findGhExecutable(opts);
    const args = [
      'issue',
      'create',
      '--repo',
      COMMUNITY_REPO_FULL,
      '--title',
      finalTitle,
      '--body-file',
      tmpBodyPath
    ];
    const execRes = await runGhExecAsync(args, {
      ...opts,
      resolvedGhPath: foundGh.path || undefined,
      timeoutMs: opts.submitTimeoutMs ?? GH_SUBMIT_TIMEOUT_MS
    });
    if (execRes.ok) {
      const parsed = extractCreatedUrl(`${execRes.stdout}\n${execRes.stderr}`, 'issue');
      if (parsed) {
        return {
          ok: true,
          channel: 'gh-cli',
          issueNumber: parsed.number,
          issueUrl: parsed.url,
          finalTitle
        };
      }
      return {
        ok: false,
        fallbackWeb: true,
        channel: 'gh-cli',
        reason: 'gh_parse_url_failed',
        message: redactErrorMessage(execRes.stdout || execRes.stderr || 'Unable to parse created Issue URL')
      };
    }
    return {
      ok: false,
      fallbackWeb: true,
      channel: 'gh-cli',
      reason: 'gh_submit_failed',
      message: redactErrorMessage(execRes.stderr || execRes.stdout || 'gh issue create failed')
    };
  } catch (err) {
    return {
      ok: false,
      fallbackWeb: true,
      channel: 'gh-cli',
      reason: 'gh_submit_exception',
      message: redactErrorMessage(err?.message || 'gh issue create failed')
    };
  } finally {
    removeFileQuietly(tmpBodyPath);
  }
}

/**
 * 接口 3：插件内直接提交 GitHub Pull Request（自动校验 head/base、补齐 - [x] 清单与脱敏环境签名）。
 */
async function submitCommunityPr(payload = {}, options = {}) {
  const bodyObj = (payload && typeof payload === 'object') ? payload : {};
  const opts = (options && typeof options === 'object') ? options : {};

  const normalizedTitle = String(bodyObj.title || '').replace(/[\r\n\0]+/g, ' ').trim();
  if (normalizedTitle.length < TITLE_MIN_LEN || normalizedTitle.length > TITLE_MAX_LEN) {
    return {
      ok: false,
      fallbackWeb: false,
      reason: 'invalid_title',
      message: `PR title must be between ${TITLE_MIN_LEN} and ${TITLE_MAX_LEN} characters.`
    };
  }

  const headCheck = validatePrHeadSpec(bodyObj.head);
  if (!headCheck.ok) {
    return {
      ok: false,
      fallbackWeb: false,
      reason: 'invalid_head',
      message: 'PR head branch must use format <github-user>:<branch> without leading dashes or invalid characters.'
    };
  }

  const baseCheck = validatePrBaseSpec(bodyObj.base);
  if (!baseCheck.ok) {
    return {
      ok: false,
      fallbackWeb: false,
      reason: 'invalid_base',
      message: 'Invalid base branch name.'
    };
  }

  const trimmedBody = String(bodyObj.body || '').trim();
  if (trimmedBody.length < BODY_MIN_LEN || trimmedBody.length > BODY_MAX_LEN) {
    return {
      ok: false,
      fallbackWeb: false,
      reason: 'invalid_body',
      message: `PR description must be between ${BODY_MIN_LEN} and ${BODY_MAX_LEN} characters.`
    };
  }

  const checklistConfirmed = bodyObj.checklistConfirmed !== false;
  const bodyWithChecklist = ensurePrChecklistInBody(trimmedBody, checklistConfirmed);
  const finalBody = appendEnvSignatureIfMissing(bodyWithChecklist, bodyObj.runtimeMeta || {});
  const finalTitle = normalizedTitle;
  const safeHead = headCheck.head;
  const safeBase = baseCheck.base;

  maybePersistToken(bodyObj, opts);

  const explicitToken = sanitizeGithubToken(bodyObj.githubToken);
  const savedToken = explicitToken ? '' : readSavedTokenSafely(opts);
  const effectiveToken = explicitToken || savedToken;

  if (effectiveToken) {
    const apiRes = await requestGithubApiPostAsync(
      `/repos/${COMMUNITY_REPO_OWNER}/${COMMUNITY_REPO_NAME}/pulls`,
      {
        title: finalTitle,
        head: safeHead,
        base: safeBase,
        body: finalBody
      },
      effectiveToken,
      opts
    );
    if (apiRes.ok && apiRes.data && apiRes.data.html_url) {
      return {
        ok: true,
        channel: 'github-api',
        prNumber: Number(apiRes.data.number) || null,
        prUrl: String(apiRes.data.html_url),
        finalTitle
      };
    }
    const errInfo = classifyGithubApiError(apiRes, effectiveToken);
    return {
      ok: false,
      fallbackWeb: true,
      channel: 'github-api',
      reason: errInfo.reason,
      message: errInfo.message,
      status: apiRes.status || 0
    };
  }

  const cap = await getCommunitySubmitCapability({
    ...opts,
    force: opts.forceGhDetect === true
  });
  if (!cap.ghAvailable || !cap.ghAuthenticated) {
    return {
      ok: false,
      fallbackWeb: true,
      reason: cap.ghAvailable ? 'gh_not_authenticated' : 'gh_unavailable',
      message: cap.ghAvailable
        ? 'GitHub CLI is installed but not logged in.'
        : 'Neither GitHub CLI login nor a personal access token is available.'
    };
  }

  let tmpBodyPath = null;
  try {
    tmpBodyPath = createTempMarkdownFile('acv-pr-body', finalBody, opts);
    const foundGh = typeof opts.ghRunner === 'function' ? { path: 'gh' } : findGhExecutable(opts);
    const args = [
      'pr',
      'create',
      '--repo',
      COMMUNITY_REPO_FULL,
      '--base',
      safeBase,
      '--head',
      safeHead,
      '--title',
      finalTitle,
      '--body-file',
      tmpBodyPath
    ];
    const execRes = await runGhExecAsync(args, {
      ...opts,
      resolvedGhPath: foundGh.path || undefined,
      timeoutMs: opts.submitTimeoutMs ?? GH_SUBMIT_TIMEOUT_MS
    });
    if (execRes.ok) {
      const parsed = extractCreatedUrl(`${execRes.stdout}\n${execRes.stderr}`, 'pr');
      if (parsed) {
        return {
          ok: true,
          channel: 'gh-cli',
          prNumber: parsed.number,
          prUrl: parsed.url,
          finalTitle
        };
      }
      return {
        ok: false,
        fallbackWeb: true,
        channel: 'gh-cli',
        reason: 'gh_parse_url_failed',
        message: redactErrorMessage(execRes.stdout || execRes.stderr || 'Unable to parse created PR URL')
      };
    }
    return {
      ok: false,
      fallbackWeb: true,
      channel: 'gh-cli',
      reason: 'gh_submit_failed',
      message: redactErrorMessage(execRes.stderr || execRes.stdout || 'gh pr create failed')
    };
  } catch (err) {
    return {
      ok: false,
      fallbackWeb: true,
      channel: 'gh-cli',
      reason: 'gh_submit_exception',
      message: redactErrorMessage(err?.message || 'gh pr create failed')
    };
  } finally {
    removeFileQuietly(tmpBodyPath);
  }
}

module.exports = {
  COMMUNITY_REPO_OWNER,
  COMMUNITY_REPO_NAME,
  COMMUNITY_REPO_FULL,
  COMMUNITY_REPO_URL,
  COMMUNITY_DEFAULT_API_BASE,
  GH_STATUS_CACHE_TTL_MS,
  GH_STATUS_TIMEOUT_MS,
  ISSUE_CATEGORY_PREFIX,
  clearCommunitySubmitCapabilityCache,
  sanitizeGithubToken,
  redactErrorMessage,
  normalizePlatformName,
  sanitizeRuntimeMeta,
  buildSanitizedEnvSignature,
  appendEnvSignatureIfMissing,
  formatIssueTitle,
  validatePrHeadSpec,
  validatePrBaseSpec,
  ensurePrChecklistInBody,
  findGhExecutable,
  runGhExecAsync,
  parseGhAuthStatusLogin,
  getCommunitySubmitCapability,
  requestGithubApiPostAsync,
  submitCommunityIssue,
  submitCommunityPr
};
