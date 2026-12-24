'use strict';

/**
 * CloudCode 本地透明反代与上下文窗口覆写模块 (cloudcode-proxy.js)
 * 职责：
 * 1. 在 127.0.0.1 随机端口起本地 HTTP 代理，通过 Language Server 的 SetCloudCodeURL RPC 透明转发至上游；
 * 2. 拦截 `/v1internal:fetchAvailableModels` 响应，按用户配置的模型上下文上限动态改写 `CASCADE_USE_EXPERIMENT_CHECKPOINTER` 实验参数；
 * 3. 其余请求保持流式透传并复用本地或系统代理隧道，关闭或退出时还原原始上游地址，阻止回环与跨源 SSRF。
 */

const crypto = require('crypto');
const { execFile } = require('child_process');
const http = require('http');
const https = require('https');
const tls = require('tls');
const zlib = require('zlib');
const { connect, discoverLiveDaemonHubs } = require('./local-api');
const { isIsolatedTestPath } = require('./asar-engine');
const { isLoopbackHost, isDirectLocalOrPrivateHost } = require('./custom-models');
const {
  resolveEffectiveProxyForRequest,
  matchesNoProxy,
  isLanOrPrivateProxyHost,
  isMacLocalNetworkBlockError,
  markLanProxyHostBlocked,
  isLanProxyHostBlocked,
  getElectronNetModule,
  requestViaElectronNet,
  openSocks5Tunnel,
  openHttpConnectTunnel
} = require('./meter-proxy');

const DEFAULT_UPSTREAM_CLOUDCODE_URL = 'https://daily-cloudcode-pa.googleapis.com';
const CHECKPOINTER_KEY = 'CASCADE_USE_EXPERIMENT_CHECKPOINTER';
const CHECKPOINTER_PREFIX = `${CHECKPOINTER_KEY}/`;
const CHECKPOINT_VARIANT_KEY = 'checkpoint-variant';
const MIN_CONTEXT_LIMIT = 32000;
const MAX_CONTEXT_LIMIT = 2000000;
const MIN_OUTPUT_RESERVE = 40000;
const DEFAULT_CONTEXT_OVERRIDE_SPEC = 'dynamic';
const MAX_INTERCEPT_BYTES = 16 * 1024 * 1024;
const TRANSIENT_FAILURE_WINDOW_MS = 60 * 1000;
const TRANSIENT_FAILURE_THRESHOLD = 2;
const DEFAULT_RESTORE_RETRY_ATTEMPTS = 3;
const DEFAULT_RESTORE_RETRY_DELAY_MS = 150;
const DEFAULT_BOOT_RETRY_DELAYS_MS = [2500, 5000];
const DEFAULT_POST_AUTH_REBIND_DELAY_MS = 1500;
const DEFAULT_POST_AUTH_REBIND_COOLDOWN_MS = 20000;
const DEFAULT_TRAFFIC_STALE_AFTER_MS = 7 * 60 * 1000;
const EXTERNAL_HOST_PROXY_CACHE_TTL_MS = 5000;
const externalHostProxyProbeCache = new Map();

/**
 * 从 language_server 命令行解析静态挂载的本地回环 --cloud_code_endpoint 参数。
 * 兼容 `--cloud_code_endpoint http://127.0.0.1:53954`、`--cloud_code_endpoint=http://127.0.0.1:53954` 及引号包裹写法。
 */
function parseLoopbackCloudCodeEndpointFromCommandLine(cmdLine) {
  const raw = String(cmdLine || '');
  if (!raw || !raw.includes('--cloud_code_endpoint')) return null;
  const match = raw.match(/--cloud_code_endpoint(?:=|\s+)(?:"([^"]+)"|'([^']+)'|([^\s"']+))/i);
  if (!match) return null;
  const candidate = String(match[1] || match[2] || match[3] || '').trim();
  if (!candidate) return null;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (!isLoopbackHost(parsed.hostname)) return null;
    const portNum = Number(parsed.port);
    if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) return null;
    return {
      url: `${parsed.protocol}//${parsed.hostname}:${portNum}`,
      port: portNum
    };
  } catch {
    return null;
  }
}

function extractPortFromAddressLike(rawAddr) {
  const s = String(rawAddr || '').trim();
  if (!s || s === 'test.invalid') return null;
  try {
    const u = new URL(/^https?:\/\//i.test(s) ? s : `http://${s}`);
    const p = Number(u.port);
    return Number.isInteger(p) && p >= 1 && p <= 65535 ? p : null;
  } catch {
    return null;
  }
}

async function inspectPidsCommandLines(pids = [], options = {}) {
  const cleanPids = Array.from(new Set((Array.isArray(pids) ? pids : []).map(Number).filter((n) => Number.isInteger(n) && n > 0)));
  const out = new Map();
  if (cleanPids.length === 0) return out;
  const platform = options.platform || process.platform;
  const timeoutMs = Number.isFinite(Number(options.timeoutMs)) ? Math.max(500, Number(options.timeoutMs)) : 2500;
  if (platform === 'win32') {
    const filter = cleanPids.map((pid) => `ProcessId=${pid}`).join(' OR ');
    const psScript = `Get-CimInstance Win32_Process -Filter "${filter}" | Select-Object ProcessId, CommandLine | ConvertTo-Json -Compress`;
    return await new Promise((resolve) => {
      execFile(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', psScript],
        { timeout: timeoutMs, windowsHide: true, maxBuffer: 512 * 1024 },
        (err, stdout) => {
          if (!err && stdout && stdout.trim()) {
            try {
              const parsed = JSON.parse(stdout.trim());
              const rows = Array.isArray(parsed) ? parsed : [parsed];
              for (const row of rows) {
                const pid = Number(row?.ProcessId);
                if (Number.isInteger(pid) && typeof row?.CommandLine === 'string' && row.CommandLine.trim()) {
                  out.set(pid, row.CommandLine.trim());
                }
              }
            } catch { }
          }
          resolve(out);
        }
      );
    });
  }
  return await new Promise((resolve) => {
    execFile(
      'ps',
      ['-o', 'pid=,args=', '-p', cleanPids.join(',')],
      { timeout: timeoutMs, windowsHide: true, maxBuffer: 512 * 1024 },
      (err, stdout) => {
        if (!err && stdout) {
          for (const line of stdout.split(/\r?\n/)) {
            const m = line.match(/^\s*(\d+)\s+(.*)$/);
            if (m) {
              const pid = Number(m[1]);
              if (Number.isInteger(pid) && m[2]) out.set(pid, m[2].trim());
            }
          }
        }
        resolve(out);
      }
    );
  });
}

async function listLanguageServerProcessCommandLines(options = {}) {
  const platform = options.platform || process.platform;
  const timeoutMs = Number.isFinite(Number(options.timeoutMs)) ? Math.max(500, Number(options.timeoutMs)) : 2500;
  const out = new Map();
  if (platform === 'win32') {
    const psScript = "Get-CimInstance Win32_Process -Filter \"Name LIKE 'language_server%'\" | Select-Object ProcessId, CommandLine | ConvertTo-Json -Compress";
    return await new Promise((resolve) => {
      execFile(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', psScript],
        { timeout: timeoutMs, windowsHide: true, maxBuffer: 512 * 1024 },
        (err, stdout) => {
          if (!err && stdout && stdout.trim()) {
            try {
              const parsed = JSON.parse(stdout.trim());
              const rows = Array.isArray(parsed) ? parsed : [parsed];
              for (const row of rows) {
                const pid = Number(row?.ProcessId);
                if (Number.isInteger(pid) && typeof row?.CommandLine === 'string' && row.CommandLine.trim()) {
                  out.set(pid, row.CommandLine.trim());
                }
              }
            } catch { }
          }
          resolve(out);
        }
      );
    });
  }
  return await new Promise((resolve) => {
    execFile(
      'ps',
      ['-eo', 'pid=,args='],
      { timeout: timeoutMs, windowsHide: true, maxBuffer: 1024 * 1024 },
      (err, stdout) => {
        if (!err && stdout) {
          for (const line of stdout.split(/\r?\n/)) {
            const m = line.match(/^\s*(\d+)\s+(.*)$/);
            if (m && /language_server/i.test(m[2])) {
              const pid = Number(m[1]);
              if (Number.isInteger(pid)) out.set(pid, m[2].trim());
            }
          }
        }
        resolve(out);
      }
    );
  });
}

/**
 * 探测当前 Sidecar / live-host 所连接的宿主 language_server 进程命令行是否已包含
 * 静态 `--cloud_code_endpoint http://127.0.0.1:<port>`（且该端口非本反代自身端口）。
 * 若已由宿主 app.asar 主进程反代接管，则返回 externalManaged=true，调用方应礼让不发 SetCloudCodeURL。
 */
async function detectExternalHostCloudCodeEndpoint(options = {}) {
  const selfPort = Number(options.selfPort) > 0 ? Number(options.selfPort) : 0;
  const env = options.env || process.env;
  const targetPort = extractPortFromAddressLike(
    options.targetOrigin || options.lsAddress || env?.ANTIGRAVITY_LS_ADDRESS || ''
  );
  const hasInjectedInspectors = Boolean(
    typeof options.discoverLiveDaemonHubsFn === 'function'
    || typeof options.inspectProcessCommandLinesFn === 'function'
    || typeof options.listLanguageServerCommandLinesFn === 'function'
  );
  const inIsolatedTest = Boolean(
    process.env.AG_METER_TEST_MODE === '1'
    || process.env.NODE_ENV === 'test'
    || process.env.NODE_TEST_CONTEXT
    || isIsolatedTestPath(process.env.AG_METER_STATE_DIR)
    || isIsolatedTestPath(process.env.APPDATA)
  );
  if (inIsolatedTest && !hasInjectedInspectors && !options.daemonDir && !options.homeDir) {
    return { externalManaged: false, endpoint: null, port: null, pid: null };
  }

  const cacheKey = `${targetPort || 'any'}:${selfPort}`;
  const useCache = !hasInjectedInspectors && options.force !== true;
  if (useCache) {
    const hit = externalHostProxyProbeCache.get(cacheKey);
    if (hit && (Date.now() - hit.at) < EXTERNAL_HOST_PROXY_CACHE_TTL_MS) {
      return { ...hit.value };
    }
  }

  const saveAndReturn = (val) => {
    if (useCache) {
      externalHostProxyProbeCache.set(cacheKey, { at: Date.now(), value: val });
      if (externalHostProxyProbeCache.size > 16) {
        const oldest = externalHostProxyProbeCache.keys().next().value;
        if (oldest !== undefined) externalHostProxyProbeCache.delete(oldest);
      }
    }
    return val;
  };

  try {
    const discoverHubs = typeof options.discoverLiveDaemonHubsFn === 'function'
      ? options.discoverLiveDaemonHubsFn
      : discoverLiveDaemonHubs;
    const rawHubs = discoverHubs({
      ...(options.daemonDir ? { daemonDir: options.daemonDir } : {}),
      ...(options.homeDir ? { homeDir: options.homeDir } : {}),
      ...(typeof options.isPidAlive === 'function' ? { isPidAlive: options.isPidAlive } : {})
    });
    const hubs = Array.isArray(rawHubs) ? rawHubs : [];

    const matchedPids = [];
    const fallbackPids = [];
    for (const h of hubs) {
      const pid = Number(h?.pid);
      if (!Number.isInteger(pid) || pid <= 0) continue;
      if (targetPort && (Number(h.httpsPort) === targetPort || Number(h.httpPort) === targetPort)) {
        if (!matchedPids.includes(pid)) matchedPids.push(pid);
      } else if (!fallbackPids.includes(pid)) {
        fallbackPids.push(pid);
      }
    }

    const inspectCmds = typeof options.inspectProcessCommandLinesFn === 'function'
      ? options.inspectProcessCommandLinesFn
      : ((pids) => inspectPidsCommandLines(pids, {
          platform: options.platform,
          timeoutMs: options.timeoutMs || 2500
        }));

    const checkCmdMap = (cmdMap, pidOrder, requirePortMatchInCmd = false) => {
      if (!(cmdMap instanceof Map)) return null;
      const ordered = Array.isArray(pidOrder) && pidOrder.length > 0 ? pidOrder : Array.from(cmdMap.keys());
      for (const pid of ordered) {
        const cmd = cmdMap.get(pid);
        if (!cmd) continue;
        if (requirePortMatchInCmd && targetPort) {
          const portRegex = new RegExp(`(?:--(?:https?_port|extension_server_port|port)(?:=|\\s+)|(?:127\\.0\\.0\\.1|localhost):)${targetPort}\\b`, 'i');
          if (!portRegex.test(cmd)) continue;
        }
        const parsed = parseLoopbackCloudCodeEndpointFromCommandLine(cmd);
        if (parsed && parsed.port > 0 && parsed.port !== selfPort) {
          return {
            externalManaged: true,
            endpoint: parsed.url,
            port: parsed.port,
            pid
          };
        }
      }
      return null;
    };

    if (matchedPids.length > 0) {
      const cmdMap = await inspectCmds(matchedPids);
      const hit = checkCmdMap(cmdMap, matchedPids, false);
      if (hit) return saveAndReturn(hit);
      // 精确匹配到目标 LS PID 但其命令行并无外部回环 --cloud_code_endpoint，直接确认未接管
      if (cmdMap instanceof Map && matchedPids.some((pid) => Boolean(cmdMap.get(pid)))) {
        return saveAndReturn({ externalManaged: false, endpoint: null, port: null, pid: null });
      }
    }

    if (!targetPort && fallbackPids.length > 0) {
      const cmdMap = await inspectCmds(fallbackPids);
      const hit = checkCmdMap(cmdMap, fallbackPids, false);
      if (hit) return saveAndReturn(hit);
    }

    // 兜底：冷启动第 1~2 秒 daemon/*.json 尚未落盘时，直接检索存活 language_server 命令行
    const listLsCmds = typeof options.listLanguageServerCommandLinesFn === 'function'
      ? options.listLanguageServerCommandLinesFn
      : ((!hasInjectedInspectors && !inIsolatedTest) ? listLanguageServerProcessCommandLines : null);
    if (typeof listLsCmds === 'function') {
      const lsMap = await listLsCmds(options);
      // 若仅有一条带固定回环 --cloud_code_endpoint 的桌面宿主 LS，或命令行端口精确匹配目标 LS 端口，则命中礼让
      const strictHit = checkCmdMap(lsMap, null, Boolean(targetPort));
      if (strictHit) return saveAndReturn(strictHit);
      if (lsMap instanceof Map) {
        const hostFixedHits = [];
        for (const [pid, cmd] of lsMap.entries()) {
          const parsed = parseLoopbackCloudCodeEndpointFromCommandLine(cmd);
          if (parsed && parsed.port > 0 && parsed.port !== selfPort && /--app_data_dir(?:=|\s+)antigravity\b/i.test(cmd)) {
            hostFixedHits.push({ externalManaged: true, endpoint: parsed.url, port: parsed.port, pid });
          }
        }
        if (hostFixedHits.length === 1) {
          return saveAndReturn(hostFixedHits[0]);
        }
      }
    }
  } catch { }

  return saveAndReturn({ externalManaged: false, endpoint: null, port: null, pid: null });
}
const CERT_UNTRUSTED_CODES = new Set([
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
  'SELF_SIGNED_CERT_IN_CHAIN',
  'DEPTH_ZERO_SELF_SIGNED_CERT',
  'UNABLE_TO_GET_ISSUER_CERT',
  'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
  'CERT_HAS_EXPIRED',
  'CERT_NOT_YET_VALID',
  'ERR_TLS_CERT_ALTNAME_INVALID',
  'CERT_UNTRUSTED',
  'CERT_REVOKED'
]);
const HOP_BY_HOP_HEADERS = new Set([
  'connection',
  'keep-alive',
  'proxy-connection',
  'proxy-authorization',
  'te',
  'trailer',
  'upgrade'
]);

/**
 * 将上游网络/证书/状态码异常归一化为脱敏结构化分类（绝不包含令牌与请求正文）
 */
function classifyCloudCodeUpstreamError(err, httpStatus = null) {
  if (Number.isInteger(httpStatus) && httpStatus > 0) {
    if (httpStatus >= 500 && httpStatus <= 599) {
      return {
        code: 'upstream_http_error',
        httpStatus,
        message: `上游返回错误 (HTTP ${httpStatus})`
      };
    }
    return null;
  }
  const errCode = String(err?.code || '').trim().toUpperCase();
  const rawMsg = String(err?.message || '').trim();
  const lower = rawMsg.toLowerCase();
  if (
    CERT_UNTRUSTED_CODES.has(errCode) ||
    /self[- ]signed|unable to verify|unable to get local issuer|certificate|cert_has_expired|altname|tls/i.test(lower)
  ) {
    return {
      code: 'cert_untrusted',
      httpStatus: null,
      message: '上游 TLS 证书不受 Node 信任（例如透明代理使用了自签根证书）'
    };
  }
  if (
    errCode === 'ETIMEDOUT' ||
    errCode === 'ESOCKETTIMEDOUT' ||
    errCode === 'UND_ERR_CONNECT_TIMEOUT' ||
    /timed?\s*out|超时/i.test(lower)
  ) {
    return {
      code: 'timeout',
      httpStatus: null,
      message: '连接上游超时'
    };
  }
  const safeCode = /^[A-Z0-9_]{2,40}$/.test(errCode) ? errCode : '';
  return {
    code: 'connect_failed',
    httpStatus: null,
    message: safeCode ? `无法连接到上游服务 (${safeCode})` : '无法连接到上游服务'
  };
}

function isValidUpstreamCloudCodeUrl(rawUrl, { allowHttp = false, allowLoopback = false } = {}) {
  try {
    const parsed = new URL(String(rawUrl || '').trim());
    if (parsed.protocol !== 'https:' && !(allowHttp && parsed.protocol === 'http:')) return false;
    if (!allowLoopback && isLoopbackHost(parsed.hostname)) return false;
    return Boolean(parsed.hostname);
  } catch {
    return false;
  }
}

/**
 * 解析单条上下文上限规则契约：
 * - 'dynamic' | 'auto'            -> { kind: 'dynamic', canonical: 'dynamic' }
 * - '<10~100>%' (如 '95%')        -> { kind: 'percent', percent: 95, canonical: '95%' }
 * - 整数或 K/M 简写 (如 '512K')    -> { kind: 'fixed', tokens: 512000, canonical: 512000 }
 * 不符合契约的输入返回 null。
 */
function parseContextOverrideSpec(rawVal) {
  if (typeof rawVal === 'number') {
    if (Number.isSafeInteger(rawVal) && rawVal >= MIN_CONTEXT_LIMIT && rawVal <= MAX_CONTEXT_LIMIT) {
      return { kind: 'fixed', tokens: rawVal, canonical: rawVal };
    }
    return null;
  }
  if (typeof rawVal !== 'string') return null;
  const trimmed = rawVal.trim();
  if (!trimmed) return null;

  const lower = trimmed.toLowerCase();
  if (lower === 'dynamic' || lower === 'auto') {
    return { kind: 'dynamic', canonical: 'dynamic' };
  }

  const pctMatch = lower.match(/^(\d+(?:\.\d+)?)%$/);
  if (pctMatch) {
    const pct = Number(pctMatch[1]);
    if (Number.isFinite(pct) && pct >= 10 && pct <= 100) {
      const cleanPct = Number(pct.toFixed(2));
      return { kind: 'percent', percent: cleanPct, canonical: `${cleanPct}%` };
    }
    return null;
  }

  const unitMatch = lower.replace(/[,\s_]/g, '').match(/^(\d+(?:\.\d+)?)(k|m)?$/);
  if (unitMatch) {
    const base = Number(unitMatch[1]);
    const unit = unitMatch[2] || '';
    const mult = unit === 'm' ? 1000000 : (unit === 'k' ? 1000 : 1);
    const tokens = Math.round(base * mult);
    if (Number.isSafeInteger(tokens) && tokens >= MIN_CONTEXT_LIMIT && tokens <= MAX_CONTEXT_LIMIT) {
      return { kind: 'fixed', tokens, canonical: tokens };
    }
  }
  return null;
}

function normalizeContextOverrides(rawRules) {
  const clean = {};
  if (!rawRules || typeof rawRules !== 'object' || Array.isArray(rawRules)) return clean;
  for (const [k, v] of Object.entries(rawRules)) {
    const key = String(k || '').trim();
    if (!key || key.length > 140) continue;
    const spec = parseContextOverrideSpec(v);
    if (spec) {
      clean[key] = spec.canonical;
    }
  }
  return clean;
}

function matchOverrideRule(rules, candidates = []) {
  const ruleKeys = Object.keys(rules || {});
  if (ruleKeys.length === 0) return null;
  for (const raw of candidates) {
    const c = String(raw || '').trim();
    if (!c) continue;
    if (Object.prototype.hasOwnProperty.call(rules, c)) {
      return { value: rules[c], isWildcard: c === '*' };
    }
    const lower = c.toLowerCase();
    for (const rk of ruleKeys) {
      if (rk === '*') continue;
      const rLow = rk.toLowerCase();
      if (rLow === lower || (rLow.startsWith('model:') && lower.includes(rLow.slice(6)))) {
        return { value: rules[rk], isWildcard: false };
      }
    }
  }
  if (Object.prototype.hasOwnProperty.call(rules, '*')) {
    return { value: rules['*'], isWildcard: true };
  }
  return null;
}

function computeModelDynamicCeiling(modelInfo) {
  const maxTokens = Number(modelInfo?.maxTokens ?? modelInfo?.max_tokens ?? 0);
  if (!Number.isFinite(maxTokens) || maxTokens <= 0) return 0;
  const rawOutput = Number(modelInfo?.maxOutputTokens ?? modelInfo?.max_output_tokens ?? 0);
  const maxOutput = Number.isFinite(rawOutput) && rawOutput > 0 ? rawOutput : 0;
  const reserve = Math.max(maxOutput, MIN_OUTPUT_RESERVE);
  return maxTokens > reserve ? Math.floor(maxTokens - reserve) : 0;
}

/**
 * 按模型物理窗口元数据 (maxTokens / maxOutputTokens) 求值单模型的上下文上限：
 * - dynamic：取可用输入窗口上界 C_dyn = maxTokens - max(maxOutputTokens, 40000)
 * - percent：取 floor(C_dyn * p / 100)，在各尺寸模型上保留一致的分词估算与压缩提示余量
 * - fixed：取指定值，并在模型上报了物理窗口时以 C_dyn 封顶避免违反后端校验约束
 * 若动态/比例策略缺失模型 maxTokens 元数据，返回 null 跳过该模型，不猜测窗口大小。
 */
function resolveModelContextLimit(ruleValue, modelInfo) {
  const spec = parseContextOverrideSpec(ruleValue);
  if (!spec) return null;

  const rawMaxTokens = Number(modelInfo?.maxTokens ?? modelInfo?.max_tokens ?? 0);
  const hasModelMaxTokens = Number.isFinite(rawMaxTokens) && rawMaxTokens > 0;
  const ceiling = computeModelDynamicCeiling(modelInfo);
  if (spec.kind === 'dynamic') {
    return ceiling >= MIN_CONTEXT_LIMIT ? ceiling : null;
  }
  if (spec.kind === 'percent') {
    if (ceiling < MIN_CONTEXT_LIMIT) return null;
    const scaled = Math.floor((ceiling * spec.percent) / 100);
    return scaled >= MIN_CONTEXT_LIMIT ? scaled : null;
  }
  if (hasModelMaxTokens && ceiling < MIN_CONTEXT_LIMIT) return null;
  const limit = ceiling >= MIN_CONTEXT_LIMIT ? Math.min(spec.tokens, ceiling) : spec.tokens;
  return Number.isSafeInteger(limit) && limit >= MIN_CONTEXT_LIMIT ? limit : null;
}

function patchCheckpointerJsonString(rawJsonStr, limit) {
  const limitStr = String(limit);
  if (typeof rawJsonStr === 'string' && rawJsonStr.trim()) {
    try {
      const parsed = JSON.parse(rawJsonStr);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const alreadySame = (
          String(parsed.max_token_limit || '') === limitStr &&
          parsed.maxTokenLimit === undefined &&
          parsed.maxTokens === undefined &&
          parsed.checkpointThreshold === undefined
        );
        if (alreadySame) {
          return { changed: false, value: rawJsonStr };
        }
        delete parsed.maxTokenLimit;
        delete parsed.maxTokens;
        delete parsed.checkpointThreshold;
        parsed.max_token_limit = limitStr;
        return { changed: true, value: JSON.stringify(parsed) };
      }
    } catch { }
  }
  return { changed: true, value: JSON.stringify({ max_token_limit: limitStr }) };
}

const REWRITE_MODELS_CACHE_MAX = 12;
const REWRITE_MODELS_CACHE_TTL_MS = 5 * 60 * 1000;
const rewriteModelsPayloadCache = new Map();

/**
 * 改写 `/v1internal:fetchAvailableModels` 响应体中的模型级实验上下文上限配置。
 * 对齐 Language Server 真实契约：
 * - 挂载路径：`models[key].modelExperiments.experiments[flagKey] = { stringValue }`
 * - 内层结构：`CheckpointConfig` JSON (`max_token_limit`)，保留原有 `strategy` / `token_threshold` 等字段
 * - 同步覆盖 `sharedModelExperiments` 引用的变体键与 `checkpoint-variant` 指定键，并从 `ignoreExperimentNames` 中移除屏蔽项
 * - 遵守 `ValidateCheckpointConfigForModelInfo` 上界约束：不超过该模型 `maxTokens - max(maxOutputTokens, 40000)`
 */
function rewriteFetchAvailableModelsPayload(rawText, overrides) {
  if (typeof rawText !== 'string' || !rawText) return { modified: false, text: rawText };
  if (!overrides || typeof overrides !== 'object' || Array.isArray(overrides)) {
    return { modified: false, text: rawText };
  }
  const rules = normalizeContextOverrides(overrides);
  const ruleKeys = Object.keys(rules);
  if (ruleKeys.length === 0) return { modified: false, text: rawText };
  if (!rawText.includes('models') && !rawText.includes('\\u')) {
    return { modified: false, text: rawText };
  }

  const rulesSig = ruleKeys
    .slice()
    .sort()
    .map((k) => `${k}=${rules[k]}`)
    .join('&');
  const payloadSha1 = crypto.createHash('sha1').update(rawText).digest('hex');
  const cacheKey = `${rawText.length}:${payloadSha1}:${rulesSig}`;
  const nowMs = Date.now();
  const cached = rewriteModelsPayloadCache.get(cacheKey);
  if (cached && cached.expiresAt > nowMs) {
    return {
      modified: cached.modified,
      text: cached.modified ? cached.text : rawText
    };
  }

  const storeCacheResult = (isModified, outText) => {
    if (rewriteModelsPayloadCache.has(cacheKey)) {
      rewriteModelsPayloadCache.delete(cacheKey);
    } else if (rewriteModelsPayloadCache.size >= REWRITE_MODELS_CACHE_MAX) {
      const oldestKey = rewriteModelsPayloadCache.keys().next().value;
      if (oldestKey !== undefined) rewriteModelsPayloadCache.delete(oldestKey);
    }
    rewriteModelsPayloadCache.set(cacheKey, {
      modified: isModified,
      text: isModified ? outText : '',
      expiresAt: nowMs + REWRITE_MODELS_CACHE_TTL_MS
    });
    return { modified: isModified, text: isModified ? outText : rawText };
  };

  let data;
  try {
    data = JSON.parse(rawText);
  } catch {
    return { modified: false, text: rawText };
  }
  if (!data || typeof data !== 'object' || !data.models || typeof data.models !== 'object') {
    return storeCacheResult(false, rawText);
  }

  const sharedMap = (data.sharedModelExperiments && typeof data.sharedModelExperiments === 'object')
    ? data.sharedModelExperiments
    : {};
  let modified = false;

  for (const [modelKey, modelInfo] of Object.entries(data.models)) {
    if (!modelInfo || typeof modelInfo !== 'object') continue;
    const matched = matchOverrideRule(rules, [
      modelKey,
      modelInfo.model,
      modelInfo.modelId,
      modelInfo.beyondModelInfo?.modelId,
      modelInfo.vertexModelId,
      modelInfo.displayName
    ]);
    if (!matched) continue;

    const limit = resolveModelContextLimit(matched.value, modelInfo);
    if (!limit) continue;

    if (!modelInfo.modelExperiments || typeof modelInfo.modelExperiments !== 'object' || Array.isArray(modelInfo.modelExperiments)) {
      modelInfo.modelExperiments = {};
    }
    if (
      !modelInfo.modelExperiments.experiments ||
      typeof modelInfo.modelExperiments.experiments !== 'object' ||
      Array.isArray(modelInfo.modelExperiments.experiments)
    ) {
      modelInfo.modelExperiments.experiments = {};
    }
    const expMap = modelInfo.modelExperiments.experiments;

    const keysToPatch = new Map();
    const collectCheckpointerKeys = (srcExperiments) => {
      if (!srcExperiments || typeof srcExperiments !== 'object') return;
      for (const [k, v] of Object.entries(srcExperiments)) {
        if (k === CHECKPOINTER_KEY || k.startsWith(CHECKPOINTER_PREFIX)) {
          keysToPatch.set(k, typeof v?.stringValue === 'string' ? v.stringValue : '');
        }
      }
    };

    const sharedIds = Array.isArray(modelInfo.modelExperimentIds) ? modelInfo.modelExperimentIds : [];
    for (const sharedId of sharedIds) {
      collectCheckpointerKeys(sharedMap[sharedId]?.experiments);
    }
    collectCheckpointerKeys(expMap);

    if (!keysToPatch.has(CHECKPOINTER_KEY)) {
      keysToPatch.set(CHECKPOINTER_KEY, '');
    }

    let variantName = typeof expMap[CHECKPOINT_VARIANT_KEY]?.stringValue === 'string'
      ? expMap[CHECKPOINT_VARIANT_KEY].stringValue.trim()
      : '';
    if (!variantName) {
      for (const sharedId of sharedIds) {
        const sv = sharedMap[sharedId]?.experiments?.[CHECKPOINT_VARIANT_KEY]?.stringValue;
        if (typeof sv === 'string' && sv.trim()) {
          variantName = sv.trim();
          break;
        }
      }
    }
    if (variantName) {
      const variantKey = `${CHECKPOINTER_PREFIX}${variantName}`;
      if (!keysToPatch.has(variantKey)) {
        keysToPatch.set(variantKey, '');
      }
    }

    for (const [k, prevJson] of keysToPatch.entries()) {
      const patched = patchCheckpointerJsonString(prevJson, limit);
      if (patched.changed || expMap[k]?.stringValue !== patched.value) {
        expMap[k] = { stringValue: patched.value };
        modified = true;
      }
    }

    if (Array.isArray(modelInfo.ignoreExperimentNames)) {
      const filtered = modelInfo.ignoreExperimentNames.filter(
        (name) => name !== CHECKPOINTER_KEY && !String(name || '').startsWith(CHECKPOINTER_PREFIX)
      );
      if (filtered.length !== modelInfo.ignoreExperimentNames.length) {
        modelInfo.ignoreExperimentNames = filtered;
        modified = true;
      }
    }
  }

  return modified ? storeCacheResult(true, JSON.stringify(data)) : storeCacheResult(false, rawText);
}

function decodeContentBuffer(buf, contentEncoding) {
  const enc = String(contentEncoding || '').trim().toLowerCase();
  if (!enc || enc === 'identity') return buf;
  if (enc === 'gzip' || enc === 'x-gzip') return zlib.gunzipSync(buf);
  if (enc === 'deflate') return zlib.inflateSync(buf);
  if (enc === 'br' && typeof zlib.brotliDecompressSync === 'function') return zlib.brotliDecompressSync(buf);
  return null;
}

function encodeContentBuffer(buf, contentEncoding) {
  const enc = String(contentEncoding || '').trim().toLowerCase();
  if (!enc || enc === 'identity') return buf;
  if (enc === 'gzip' || enc === 'x-gzip') return zlib.gzipSync(buf);
  if (enc === 'deflate') return zlib.deflateSync(buf);
  if (enc === 'br' && typeof zlib.brotliCompressSync === 'function') return zlib.brotliCompressSync(buf);
  return buf;
}

/**
 * 为上游连接打开免 TUN 或系统代理隧道（如未配置或目标命中 NO_PROXY 则返回 null 走直连）
 */
async function openUpstreamProxySocket(targetUrl, proxyOptions = {}) {
  if (isLoopbackHost(targetUrl.hostname)) return null;
  // 若目标地址本身就是局域网 IP（如自建局域网模型服务 http://192.168.31.6:3002/v1），且该局域网主机已被 macOS 本地网络拦截，
  // 即使命中 NO_PROXY 也不能回退到必报 EHOSTUNREACH 的主进程直连，直接切 electron.net
  if (
    proxyOptions?.allowElectronNetFallback === true &&
    isLanOrPrivateProxyHost(targetUrl.hostname) &&
    isLanProxyHostBlocked(targetUrl.hostname) &&
    getElectronNetModule(proxyOptions)
  ) {
    return { __electronNetFallback: true, proxyHost: targetUrl.hostname };
  }
  // 本地私有局域网、CGNAT 与链路本地 IP 自动直连，不将内网中转请求发往外网上游代理
  if (isDirectLocalOrPrivateHost(targetUrl.hostname)) return null;
  const resolved = resolveEffectiveProxyForRequest(proxyOptions);
  if (!resolved || !resolved.enabled || !resolved.httpProxy) return null;
  if (resolved.noProxy && matchesNoProxy(targetUrl.hostname, resolved.noProxy)) return null;

  let proxyParsed;
  try {
    proxyParsed = new URL(resolved.httpProxy);
  } catch {
    return null;
  }
  const selfPort = Number(proxyOptions?.selfPort || 0);
  const proxyPort = Number(proxyParsed.port) || (proxyParsed.protocol === 'https:' ? 443 : 80);
  // 防止系统代理或环境变量指回本机上下文代理自身端口，造成两层自循环代理
  if (selfPort > 0 && isLoopbackHost(proxyParsed.hostname) && proxyPort === selfPort) {
    return null;
  }
  const targetPort = Number(targetUrl.port) || (targetUrl.protocol === 'https:' ? 443 : 80);
  const canElectronNetFallback = Boolean(
    proxyOptions?.allowElectronNetFallback === true &&
    isLanOrPrivateProxyHost(proxyParsed.hostname) &&
    getElectronNetModule(proxyOptions)
  );
  if (canElectronNetFallback && isLanProxyHostBlocked(proxyParsed.hostname)) {
    return { __electronNetFallback: true, proxyHost: proxyParsed.hostname };
  }
  const handshakeTimeoutMs = Number(proxyOptions?.handshakeTimeoutMs) > 0
    ? Number(proxyOptions.handshakeTimeoutMs)
    : 12000;
  try {
    const rawSocket = (proxyParsed.protocol === 'socks5:' || proxyParsed.protocol === 'socks5h:' || proxyParsed.protocol === 'socks:')
      ? await openSocks5Tunnel(proxyParsed, targetUrl.hostname, targetPort, handshakeTimeoutMs)
      : await openHttpConnectTunnel(proxyParsed, targetUrl.hostname, targetPort, handshakeTimeoutMs);

    if (targetUrl.protocol === 'https:') {
      const isTestMode = Boolean(
        process.env.AG_METER_TEST_MODE === '1' ||
        process.env.NODE_ENV === 'test' ||
        process.env.NODE_TEST_CONTEXT
      );
      const testCa = isTestMode && proxyOptions && proxyOptions.tlsCaForTest
        ? proxyOptions.tlsCaForTest
        : undefined;
      return await new Promise((resolve, reject) => {
        let settled = false;
        const tlsSocket = tls.connect({
          socket: rawSocket,
          servername: targetUrl.hostname,
          rejectUnauthorized: true,
          ...(testCa ? { ca: testCa } : {})
        });
        const cleanupHandshake = () => {
          clearTimeout(tlsTimer);
          tlsSocket.removeListener('secureConnect', onSecureConnect);
          tlsSocket.removeListener('error', onTlsError);
          tlsSocket.removeListener('close', onTlsClose);
          rawSocket.removeListener('error', onTlsError);
        };
        const failHandshake = (err) => {
          if (settled) return;
          settled = true;
          cleanupHandshake();
          if (!tlsSocket.destroyed) {
            try { tlsSocket.destroy(); } catch { }
          }
          if (!rawSocket.destroyed) {
            try { rawSocket.destroy(); } catch { }
          }
          reject(err);
        };
        const onSecureConnect = () => {
          if (settled) return;
          settled = true;
          cleanupHandshake();
          resolve(tlsSocket);
        };
        const onTlsError = (err) => {
          failHandshake(err || new Error('TLS handshake failed'));
        };
        const onTlsClose = () => {
          const closeErr = new Error('TLS handshake closed before completion');
          closeErr.code = 'ECONNRESET';
          failHandshake(closeErr);
        };
        const tlsTimer = setTimeout(() => {
          const timeoutErr = new Error(`TLS handshake timeout (${handshakeTimeoutMs}ms)`);
          timeoutErr.code = 'ETIMEDOUT';
          failHandshake(timeoutErr);
        }, handshakeTimeoutMs);
        tlsTimer.unref?.();
        tlsSocket.once('secureConnect', onSecureConnect);
        tlsSocket.once('error', onTlsError);
        tlsSocket.once('close', onTlsClose);
        rawSocket.once('error', onTlsError);
      });
    }
    return rawSocket;
  } catch (err) {
    if (canElectronNetFallback && isMacLocalNetworkBlockError(err, proxyOptions)) {
      markLanProxyHostBlocked(proxyParsed.hostname);
      return { __electronNetFallback: true, proxyHost: proxyParsed.hostname };
    }
    if (resolved.strict) throw err;
    return null;
  }
}

/**
 * 为已建立的代理隧道套接字构造一次性 Agent。
 * Node.js 在 agent: false 时会新建默认 Agent 并忽略 reqOpts.createConnection，导致绕过代理隧道回退直连。
 * 强制单次消费保护，避免同一个一次性 tunneledSocket 被意外重复复用。
 */
function createTunneledRequestAgent(transport, tunneledSocket) {
  const tunnelAgent = new transport.Agent({ keepAlive: false, proxyEnv: {} });
  let consumed = false;
  tunnelAgent.createConnection = (_options, callback) => {
    if (consumed) {
      const err = new Error('tunneled_socket_already_consumed');
      err.code = 'ERR_TUNNELED_SOCKET_CONSUMED';
      if (typeof callback === 'function') {
        callback(err);
        return null;
      }
      throw err;
    }
    consumed = true;
    return tunneledSocket;
  };
  const origDestroy = tunnelAgent.destroy.bind(tunnelAgent);
  tunnelAgent.destroy = () => {
    if (tunneledSocket && typeof tunneledSocket.destroy === 'function' && !tunneledSocket.destroyed) {
      try { tunneledSocket.destroy(); } catch { }
    }
    return origDestroy();
  };
  return tunnelAgent;
}

function createCloudCodeContextProxy(options = {}) {
  const allowLoopbackUpstream = Boolean(
    options.allowLoopbackUpstreamForTest === true &&
    (process.env.AG_METER_TEST_MODE === '1' || process.env.NODE_ENV === 'test' || process.env.NODE_TEST_CONTEXT)
  );
  const probeTimeoutMs = Number(options.probeTimeoutMs) > 0 ? Number(options.probeTimeoutMs) : 5000;
  const requestTimeoutMs = Number(options.requestTimeoutMs) > 0 ? Number(options.requestTimeoutMs) : 30000;
  const restoreRetryAttempts = Number.isInteger(options.restoreRetryAttempts) && options.restoreRetryAttempts >= 1
    ? Math.min(options.restoreRetryAttempts, 6)
    : DEFAULT_RESTORE_RETRY_ATTEMPTS;
  const restoreRetryDelayMs = Number.isFinite(Number(options.restoreRetryDelayMs)) && Number(options.restoreRetryDelayMs) >= 0
    ? Number(options.restoreRetryDelayMs)
    : DEFAULT_RESTORE_RETRY_DELAY_MS;
  const postAuthRebindDelayMs = Number.isFinite(Number(options.postAuthRebindDelayMs)) && Number(options.postAuthRebindDelayMs) >= 0
    ? Number(options.postAuthRebindDelayMs)
    : DEFAULT_POST_AUTH_REBIND_DELAY_MS;
  const postAuthRebindCooldownMs = Number.isFinite(Number(options.postAuthRebindCooldownMs)) && Number(options.postAuthRebindCooldownMs) >= 0
    ? Number(options.postAuthRebindCooldownMs)
    : DEFAULT_POST_AUTH_REBIND_COOLDOWN_MS;
  const trafficStaleAfterMs = Number.isFinite(Number(options.trafficStaleAfterMs)) && Number(options.trafficStaleAfterMs) >= 0
    ? Number(options.trafficStaleAfterMs)
    : DEFAULT_TRAFFIC_STALE_AFTER_MS;
  const maxInterceptBytes = (allowLoopbackUpstream && Number(options.maxInterceptBytesForTest) > 0)
    ? Math.floor(Number(options.maxInterceptBytesForTest))
    : MAX_INTERCEPT_BYTES;
  const { createModels } = require('./custom-models');
  let custom = createModels(options.customModels || {});
  let server = null;
  let port = 0;
  let enabled = false;
  let autoRebind = Boolean(options.autoRebind === true);
  let lsPointingToLocalProxy = false;
  let boundLsEndpoint = null;
  let lastBoundAt = 0;
  let lastProxyActivityAt = 0;
  let lastAutoRebindAt = 0;
  let lastHealthCheckAt = 0;
  let ensureBindInFlight = null;
  let proxyRequestSeq = 0;
  let lastModelsRequestSeq = 0;
  let activeGenerateRequests = 0;
  let bindGeneration = 0;
  let lastBindRpcOptions = null;
  let postAuthRebindTimer = null;
  let postAuthRebindTargetSeq = 0;
  let deferredPostAuthRebind = false;
  let consecutiveStaleRebinds = 0;
  let autoRebindCount = 0;
  let overrides = normalizeContextOverrides(options.overrides);
  let upstreamUrl = isValidUpstreamCloudCodeUrl(options.upstreamUrl, {
    allowHttp: allowLoopbackUpstream,
    allowLoopback: allowLoopbackUpstream
  })
    ? String(options.upstreamUrl).replace(/\/+$/, '')
    : DEFAULT_UPSTREAM_CLOUDCODE_URL;
  let lastAppliedAt = null;
  let lastError = null;
  let lastErrorCode = null;
  let lastErrorHttpStatus = null;
  let lastErrorAt = null;
  let autoDisabled = false;
  let autoDisabledAt = null;
  let restoreFailed = false;
  let lastRestoreError = null;
  let bootRetryPending = false;
  let bootRetryAttempt = 0;
  let bootRetryMaxAttempts = 0;
  let bootRetryTimer = null;
  let bootRetryWaitResolver = null;
  let bootRetrySeq = 0;
  let rewriteCount = 0;
  let consecutiveTransientFailures = 0;
  let lastTransientFailureAt = 0;
  let fallbackInProgress = false;
  let yieldedToHostProxy = false;
  let hostManagedEndpoint = null;
  const defaultYieldToHostFixedProxy = options.yieldToHostFixedProxy === true;
  let onAutoDisableCb = typeof options.onAutoDisable === 'function' ? options.onAutoDisable : null;
  const activeUpstreamReqs = new Set();
  const directHttpAgent = new http.Agent({
    keepAlive: true,
    keepAliveMsecs: 15000,
    maxSockets: 64,
    maxFreeSockets: 16,
    timeout: 60000,
    proxyEnv: {}
  });
  const directHttpsAgent = new https.Agent({
    keepAlive: true,
    keepAliveMsecs: 15000,
    maxSockets: 64,
    maxFreeSockets: 16,
    timeout: 60000,
    proxyEnv: {}
  });
  const selectDirectAgent = (transport) => (transport === https ? directHttpsAgent : directHttpAgent);

  const isTargetModelsPath = (reqUrl) => /\/v1internal:fetchAvailableModels(?:\?|$)/i.test(String(reqUrl || ''));
  const isLoadCodeAssistPath = (reqUrl) => /\/v1internal:loadCodeAssist(?:\?|$)/i.test(String(reqUrl || ''));
  const isGeneralModelsListPath = (reqUrl) => /^\/v1(?:beta)?\/models(?:\?|$)/i.test(String(reqUrl || ''));
  const isGeneratePath = (pathname) =>
    /^\/v1internal:(?:streamGenerateContent|generateContent)$/.test(pathname) ||
    /^\/v1(?:beta)?\/models\/[^/]+:(?:streamGenerateContent|generateContent)$/.test(pathname);

  function cancelPendingPostAuthRebind() {
    if (postAuthRebindTimer) {
      clearTimeout(postAuthRebindTimer);
      postAuthRebindTimer = null;
    }
    postAuthRebindTargetSeq = 0;
    deferredPostAuthRebind = false;
  }

  function rememberBindRpcOptions(rpcOptions) {
    if (!rpcOptions || typeof rpcOptions !== 'object') return;
    const next = {};
    if (rpcOptions.connectOptions && typeof rpcOptions.connectOptions === 'object') {
      next.connectOptions = { ...rpcOptions.connectOptions };
    } else if (rpcOptions.api && typeof rpcOptions.api.rpc === 'function') {
      next.api = rpcOptions.api;
    }
    if (rpcOptions.refreshModelCatalog !== undefined) {
      next.refreshModelCatalog = rpcOptions.refreshModelCatalog;
    }
    if (rpcOptions.yieldToHostFixedProxy !== undefined) {
      next.yieldToHostFixedProxy = rpcOptions.yieldToHostFixedProxy;
    }
    if (typeof rpcOptions.detectExternalHostCloudCodeEndpointFn === 'function') {
      next.detectExternalHostCloudCodeEndpointFn = rpcOptions.detectExternalHostCloudCodeEndpointFn;
    }
    if (Object.keys(next).length > 0) {
      lastBindRpcOptions = next;
    }
  }

  async function checkHostFixedProxyYield(rpcOptions = {}) {
    const shouldCheck = Boolean(
      defaultYieldToHostFixedProxy
      || rpcOptions?.yieldToHostFixedProxy === true
      || rpcOptions?.connectOptions?.useSidecarEnv === true
    );
    if (!shouldCheck || rpcOptions?.yieldToHostFixedProxy === false) {
      return null;
    }
    const detector = typeof rpcOptions?.detectExternalHostCloudCodeEndpointFn === 'function'
      ? rpcOptions.detectExternalHostCloudCodeEndpointFn
      : (typeof options.detectExternalHostCloudCodeEndpointFn === 'function'
        ? options.detectExternalHostCloudCodeEndpointFn
        : detectExternalHostCloudCodeEndpoint);
    try {
      const targetOrigin = rpcOptions?.api?.origin
        || rpcOptions?.connectOptions?.origin
        || rpcOptions?.targetOrigin
        || '';
      const res = await detector({
        targetOrigin,
        selfPort: port || 0,
        lsAddress: rpcOptions?.lsAddress || options.lsAddress || process.env.ANTIGRAVITY_LS_ADDRESS || ''
      });
      if (res && res.externalManaged === true && res.endpoint && Number(res.port) !== Number(port || 0)) {
        yieldedToHostProxy = true;
        hostManagedEndpoint = String(res.endpoint);
        cancelPendingPostAuthRebind();
        return {
          externalManaged: true,
          endpoint: hostManagedEndpoint,
          port: Number(res.port) || null,
          pid: res.pid || null
        };
      }
      yieldedToHostProxy = false;
      hostManagedEndpoint = null;
    } catch { }
    return null;
  }

  function recordCloudCodeUrlSync(isBindingLocalProxy, rpcOptions) {
    bindGeneration += 1;
    cancelPendingPostAuthRebind();
    if (isBindingLocalProxy) {
      lastBoundAt = Date.now();
      rememberBindRpcOptions(rpcOptions);
    } else {
      lastBoundAt = 0;
      consecutiveStaleRebinds = 0;
    }
  }

  function triggerPostAuthRebindIfEligible(expectedGen, targetSeq) {
    if (
      expectedGen !== bindGeneration
      || !autoRebind
      || !enabled
      || !lsPointingToLocalProxy
      || lastBoundAt <= 0
      || !server
      || port <= 0
      || fallbackInProgress
    ) {
      return;
    }
    if (proxyRequestSeq > targetSeq) return;
    if (lastBoundAt > 0 && (Date.now() - lastBoundAt) < postAuthRebindCooldownMs) return;
    void ensureLanguageServerBound({
      ...(lastBindRpcOptions || {}),
      force: true,
      minIntervalMs: 0,
      rebindReason: 'post_load_code_assist'
    }).catch(() => {});
  }

  /**
   * Antigravity 2.42+ 的周期性 AuthClient 校验会在 /v1internal:loadCodeAssist 返回后立即调用
   * UpdateEndpointURL，把动态 SetCloudCodeURL 绑定静默重置回官方直连且不重启 LS。
   * 响应结束后短暂观察：若随后无其他流量再抵达代理，且已过绑定冷却窗口，则安全重绑一次；
   * 若正处于流式生成中，推迟到当前生成结束再重绑，避免打断活跃对话。
   */
  function schedulePostLoadCodeAssistRebind() {
    if (
      !autoRebind
      || !enabled
      || !lsPointingToLocalProxy
      || lastBoundAt <= 0
      || !server
      || port <= 0
      || fallbackInProgress
    ) {
      return;
    }
    const now = Date.now();
    if (lastBoundAt > 0 && (now - lastBoundAt) < postAuthRebindCooldownMs) {
      return;
    }
    cancelPendingPostAuthRebind();
    const expectedGen = bindGeneration;
    const targetSeq = proxyRequestSeq;
    postAuthRebindTargetSeq = targetSeq;
    postAuthRebindTimer = setTimeout(() => {
      postAuthRebindTimer = null;
      if (expectedGen !== bindGeneration || proxyRequestSeq > targetSeq) {
        postAuthRebindTargetSeq = 0;
        return;
      }
      if (activeGenerateRequests > 0) {
        deferredPostAuthRebind = true;
        return;
      }
      postAuthRebindTargetSeq = 0;
      triggerPostAuthRebindIfEligible(expectedGen, targetSeq);
    }, postAuthRebindDelayMs);
    postAuthRebindTimer.unref?.();
  }

  function maybeFlushDeferredPostAuthRebind() {
    if (!deferredPostAuthRebind || activeGenerateRequests > 0) return;
    const targetSeq = postAuthRebindTargetSeq;
    const expectedGen = bindGeneration;
    deferredPostAuthRebind = false;
    postAuthRebindTargetSeq = 0;
    triggerPostAuthRebindIfEligible(expectedGen, targetSeq);
  }

  function cancelBootRestore() {
    bootRetrySeq += 1;
    if (bootRetryTimer) {
      clearTimeout(bootRetryTimer);
      bootRetryTimer = null;
    }
    if (bootRetryWaitResolver) {
      const resolveWait = bootRetryWaitResolver;
      bootRetryWaitResolver = null;
      resolveWait();
    }
    bootRetryPending = false;
  }

  async function restoreUpstreamWithRetry(rpcOptions = {}) {
    let lastErr = null;
    for (let attempt = 1; attempt <= restoreRetryAttempts; attempt += 1) {
      try {
        await callSetCloudCodeUrl(upstreamUrl, rpcOptions);
        lsPointingToLocalProxy = false;
        boundLsEndpoint = null;
        restoreFailed = false;
        lastRestoreError = null;
        return { ok: true, attempts: attempt };
      } catch (err) {
        lastErr = err;
        if (attempt < restoreRetryAttempts && restoreRetryDelayMs > 0) {
          await new Promise((r) => {
            const t = setTimeout(r, restoreRetryDelayMs);
            t.unref?.();
          });
        }
      }
    }
    const safeMsg = String(lastErr?.message || 'SetCloudCodeURL 切回原地址失败').slice(0, 200);
    restoreFailed = true;
    lastRestoreError = safeMsg;
    return { ok: false, attempts: restoreRetryAttempts, error: safeMsg };
  }

  async function triggerAutoFallback(errorInfo) {
    if (fallbackInProgress || !enabled) return;
    fallbackInProgress = true;
    cancelBootRestore();
    bindGeneration += 1;
    cancelPendingPostAuthRebind();
    const now = Date.now();
    enabled = false;
    autoDisabled = true;
    autoDisabledAt = now;
    consecutiveTransientFailures = 0;
    lastTransientFailureAt = 0;
    lastError = errorInfo?.message || '上游请求失败，已自动停用并恢复原地址';
    lastErrorCode = errorInfo?.code || 'connect_failed';
    lastErrorHttpStatus = errorInfo?.httpStatus || null;
    lastErrorAt = now;
    const restoreRes = await restoreUpstreamWithRetry();
    if (restoreRes.ok) {
      try {
        await stop({ restoreUpstream: false });
      } catch { }
    } else {
      // 切回原地址失败时保留本地代理继续透明转发，避免客户端指向已关闭的端口
      lastError = `${lastError}；切回原地址失败（${restoreRes.error}），已保留本地代理继续转发`;
    }
    if (typeof onAutoDisableCb === 'function') {
      try {
        await onAutoDisableCb({
          error: lastError,
          errorCode: lastErrorCode,
          httpStatus: lastErrorHttpStatus,
          upstreamUrl,
          disabledAt: now,
          restoreFailed: !restoreRes.ok,
          restoreError: restoreRes.ok ? null : restoreRes.error
        });
      } catch { }
    }
    fallbackInProgress = false;
  }

  function recordModelsRequestFailure(errorInfo, { clientAborted = false } = {}) {
    if (clientAborted || !errorInfo || !enabled) return;
    const now = Date.now();
    lastError = errorInfo.message;
    lastErrorCode = errorInfo.code;
    lastErrorHttpStatus = errorInfo.httpStatus || null;
    lastErrorAt = now;
    // A startup endpoint is owned by the host and must survive network outages.
    // When custom external models are enabled, never self-disable the local proxy on transient upstream errors.
    if (options.fixedEndpoint || custom.enabled) return;
    if (errorInfo.code !== 'cert_untrusted') {
      if (!lastTransientFailureAt || (now - lastTransientFailureAt) > TRANSIENT_FAILURE_WINDOW_MS) {
        consecutiveTransientFailures = 0;
      }
      consecutiveTransientFailures += 1;
      lastTransientFailureAt = now;
      if (consecutiveTransientFailures < TRANSIENT_FAILURE_THRESHOLD) {
        return;
      }
      consecutiveTransientFailures = 0;
      lastTransientFailureAt = 0;
    }
    setImmediate(() => {
      void triggerAutoFallback(errorInfo);
    });
  }

  async function probeUpstream({ targetUpstream = upstreamUrl, timeoutMs = probeTimeoutMs } = {}) {
    let parsed;
    try {
      parsed = new URL('/v1internal:fetchAvailableModels', String(targetUpstream || upstreamUrl).replace(/\/+$/, ''));
    } catch {
      return { ok: false, errorCode: 'connect_failed', httpStatus: null, error: '无法连接到上游服务' };
    }
    const isHttps = parsed.protocol === 'https:';
    const targetPortNum = Number(parsed.port) || (isHttps ? 443 : 80);
    let tunneledSocket = null;
    try {
      tunneledSocket = await openUpstreamProxySocket(parsed, {
        ...(options.proxyOptions || {}),
        allowElectronNetFallback: true,
        selfPort: server?.address?.()?.port || 0
      });
    } catch (proxyErr) {
      const info = classifyCloudCodeUpstreamError(proxyErr);
      return { ok: false, errorCode: info.code, httpStatus: info.httpStatus, error: info.message };
    }
    if (tunneledSocket && tunneledSocket.__electronNetFallback) {
      try {
        const res = await requestViaElectronNet(parsed, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: '{}',
          timeoutMs,
          _electronNet: options.proxyOptions?._electronNet
        });
        const status = Number(res.statusCode || 0);
        res.resume();
        return await new Promise((resolve) => {
          res.once('end', () => {
            if (status >= 500 && status <= 599) {
              const info = classifyCloudCodeUpstreamError(null, status);
              resolve({ ok: false, errorCode: info.code, httpStatus: status, error: info.message });
            } else {
              resolve({ ok: true, httpStatus: status });
            }
          });
          res.once('error', (resErr) => {
            const info = classifyCloudCodeUpstreamError(resErr);
            resolve({ ok: false, errorCode: info.code, httpStatus: null, error: info.message });
          });
        });
      } catch (err) {
        const info = classifyCloudCodeUpstreamError(err);
        return { ok: false, errorCode: info.code, httpStatus: null, error: info.message };
      }
    }
    const transport = isHttps ? https : http;
    const payload = '{}';
    return await new Promise((resolve) => {
      let settled = false;
      let probeRes = null;
      const done = (result) => {
        if (settled) return;
        settled = true;
        clearTimeout(probeTimer);
        if (!result.ok) {
          if (probeRes && !probeRes.destroyed) {
            try { probeRes.destroy(); } catch { }
          }
          if (!req.destroyed) {
            try { req.destroy(); } catch { }
          }
          if (tunneledSocket && !tunneledSocket.destroyed) {
            try { tunneledSocket.destroy(); } catch { }
          }
        }
        resolve(result);
      };
      const req = transport.request({
        hostname: parsed.hostname,
        port: targetPortNum,
        path: `${parsed.pathname}${parsed.search}`,
        method: 'POST',
        agent: tunneledSocket ? createTunneledRequestAgent(transport, tunneledSocket) : false,
        headers: {
          Host: parsed.host,
          'Content-Type': 'application/json',
          'Content-Length': String(Buffer.byteLength(payload)),
          Connection: 'close'
        },
        ...(isHttps ? { rejectUnauthorized: true } : {})
      }, (res) => {
        probeRes = res;
        const status = Number(res.statusCode || 0);
        res.resume();
        res.once('end', () => {
          if (status >= 500 && status <= 599) {
            const info = classifyCloudCodeUpstreamError(null, status);
            done({ ok: false, errorCode: info.code, httpStatus: status, error: info.message });
          } else {
            done({ ok: true, httpStatus: status });
          }
        });
        res.once('error', (resErr) => {
          const info = classifyCloudCodeUpstreamError(resErr);
          done({ ok: false, errorCode: info.code, httpStatus: null, error: info.message });
        });
      });
      const triggerProbeTimeout = () => {
        const timeoutErr = new Error('probe_timeout');
        timeoutErr.code = 'ETIMEDOUT';
        req.destroy(timeoutErr);
      };
      const probeTimer = setTimeout(triggerProbeTimeout, timeoutMs);
      probeTimer.unref?.();
      req.setTimeout(timeoutMs, triggerProbeTimeout);
      req.on('error', (err) => {
        if (tunneledSocket && !tunneledSocket.destroyed) {
          try { tunneledSocket.destroy(); } catch { }
        }
        const info = classifyCloudCodeUpstreamError(err);
        done({ ok: false, errorCode: info.code, httpStatus: null, error: info.message });
      });
      req.end(payload);
    });
  }

  const handleRequest = async (clientReq, clientRes) => {
    // 异步建立上游代理隧道前先暂停可读流，防止 POST 请求体在握手期间丢失
    clientReq.pause();
    const rawPath = String(clientReq.url || '/');
    // 拦截带协议头的完整 URL 或协议相对路径，防止跨源 SSRF 与自环代理
    if (!rawPath.startsWith('/') || rawPath.startsWith('//')) {
      clientRes.writeHead(400, { 'Content-Type': 'application/json' });
      clientRes.end(JSON.stringify({ error: 'invalid_relative_request_path' }));
      return;
    }

    let expectedUpstream;
    let targetUrl;
    try {
      const generalApi = options.fixedEndpoint && !rawPath.startsWith('/v1internal:');
      expectedUpstream = new URL(generalApi ? 'https://generativelanguage.googleapis.com' : upstreamUrl);
      targetUrl = new URL(rawPath, expectedUpstream);
    } catch {
      clientRes.writeHead(400, { 'Content-Type': 'application/json' });
      clientRes.end(JSON.stringify({ error: 'invalid_upstream_url' }));
      return;
    }

    if (targetUrl.origin !== expectedUpstream.origin) {
      clientRes.writeHead(403, { 'Content-Type': 'application/json' });
      clientRes.end(JSON.stringify({ error: 'cross_origin_proxy_blocked' }));
      return;
    }

    // 防止指向自身监听端口造成递归自环
    const targetPortNum = Number(targetUrl.port) || (targetUrl.protocol === 'https:' ? 443 : 80);
    if (isLoopbackHost(targetUrl.hostname) && port > 0 && targetPortNum === port) {
      clientRes.writeHead(508, { 'Content-Type': 'application/json' });
      clientRes.end(JSON.stringify({ error: 'proxy_loop_detected' }));
      return;
    }

    const isHttps = targetUrl.protocol === 'https:';
    const reqHeaders = {};
    for (const [k, v] of Object.entries(clientReq.headers || {})) {
      const lower = k.toLowerCase();
      if (HOP_BY_HOP_HEADERS.has(lower) || lower === 'host') continue;
      reqHeaders[k] = v;
    }
    reqHeaders.host = targetUrl.host;

    const isModelsReq = isTargetModelsPath(targetUrl.pathname + targetUrl.search);
    const isLoadCodeAssistReq = isLoadCodeAssistPath(targetUrl.pathname + targetUrl.search);
    const isGeneralModelsList = clientReq.method === 'GET' && isGeneralModelsListPath(targetUrl.pathname + targetUrl.search);
    const isGenerateReq = isGeneratePath(targetUrl.pathname);
    const roles = targetUrl.pathname === '/v1internal:listExperiments';
    let loadCodeAssistStartSeq = 0;
    if (enabled) {
      lastProxyActivityAt = Date.now();
      proxyRequestSeq += 1;
      if (isLoadCodeAssistReq) loadCodeAssistStartSeq = proxyRequestSeq;
      if (isModelsReq) lastModelsRequestSeq = proxyRequestSeq;
      consecutiveStaleRebinds = 0;
      if (!isLoadCodeAssistReq && (postAuthRebindTimer || deferredPostAuthRebind) && proxyRequestSeq > postAuthRebindTargetSeq) {
        // loadCodeAssist 结束后仍有后续请求抵达本地代理，说明 LS 未被重置回官方直连，取消待执行重绑
        cancelPendingPostAuthRebind();
      }
    }
    let generateTracked = false;
    const beginGenerate = () => {
      if (!generateTracked && isGenerateReq) {
        generateTracked = true;
        activeGenerateRequests += 1;
      }
    };
    const endGenerate = () => {
      if (generateTracked) {
        generateTracked = false;
        activeGenerateRequests = Math.max(0, activeGenerateRequests - 1);
        if (activeGenerateRequests === 0) {
          maybeFlushDeferredPostAuthRebind();
        }
      }
    };
    beginGenerate();
    const shouldIntercept = enabled && ((isModelsReq && Object.keys(overrides).length > 0)
      || (custom.enabled && (isModelsReq || isGeneralModelsList || roles)));
    let replay;
    if (enabled && custom.enabled && clientReq.method === 'POST' && isGenerateReq) {
      try {
        replay = await custom.route(clientReq, clientRes, targetUrl, async (url, transport) => {
          if (Number(url.port) === port) throw Error('Proxy loop');
          const socket = await openUpstreamProxySocket(url, {
            ...(options.proxyOptions || {}),
            allowElectronNetFallback: true,
            selfPort: port
          });
          if (socket && socket.__electronNetFallback) {
            return {
              useElectronNet: true,
              request: (reqUrl, reqOpts) => requestViaElectronNet(reqUrl, {
                ...(reqOpts || {}),
                _electronNet: options.proxyOptions?._electronNet
              }),
              destroy: () => {}
            };
          }
          return socket
            ? createTunneledRequestAgent(transport, socket)
            : selectDirectAgent(transport);
        });
        if (!replay) {
          endGenerate();
          return;
        }
      } catch {
        endGenerate();
        if (clientRes.headersSent) clientRes.destroy();
        else if (!clientRes.destroyed) {
          clientRes.writeHead(502, { 'Content-Type': 'application/json' });
          clientRes.end(JSON.stringify({ error: { message: 'Custom model request failed', code: 502 } }));
        }
        return;
      }
    }
    let clientAborted = false;
    let loadCodeAssistSucceeded = false;
    let tunneledSocket = null;
    let upstreamReq = null;
    let upstreamRes = null;
    let modelsTimeoutTimer = null;
    let activeHandle = null;
    let resourcesCleaned = false;
    let failureHandled = false;

    const clearModelsTimer = () => {
      if (modelsTimeoutTimer) {
        clearTimeout(modelsTimeoutTimer);
        modelsTimeoutTimer = null;
      }
    };

    const detachActiveHandle = () => {
      if (activeHandle) {
        activeUpstreamReqs.delete(activeHandle);
        activeHandle = null;
      }
    };

    const destroyUpstreamNow = (err) => {
      clearModelsTimer();
      detachActiveHandle();
      if (upstreamReq && !upstreamReq.destroyed) {
        try { err ? upstreamReq.destroy(err) : upstreamReq.destroy(); } catch { }
      }
      if (upstreamRes && !upstreamRes.destroyed) {
        try { upstreamRes.destroy(); } catch { }
      }
      if (tunneledSocket && !tunneledSocket.__electronNetFallback && !tunneledSocket.destroyed) {
        try { tunneledSocket.destroy(); } catch { }
      }
    };

    const finalizeRequestCleanup = () => {
      if (resourcesCleaned) return;
      resourcesCleaned = true;
      clearModelsTimer();
      detachActiveHandle();
      clientReq.removeListener('aborted', onClientAborted);
      clientReq.removeListener('error', onClientReqError);
      clientRes.removeListener('close', onClientResClose);
      clientRes.removeListener('finish', onClientResFinish);
      clientRes.removeListener('error', onClientResError);
      endGenerate();
    };

    const onClientAborted = () => {
      clientAborted = true;
      destroyUpstreamNow();
      finalizeRequestCleanup();
    };
    const onClientReqError = () => {
      if (!clientRes.writableEnded) {
        clientAborted = true;
        destroyUpstreamNow();
      }
    };
    const onClientResClose = () => {
      if (!clientRes.writableEnded) {
        clientAborted = true;
        destroyUpstreamNow();
      }
      finalizeRequestCleanup();
    };
    const onClientResFinish = () => {
      finalizeRequestCleanup();
      if (loadCodeAssistSucceeded && !clientAborted) {
        if (loadCodeAssistStartSeq > 0 && lastModelsRequestSeq > loadCodeAssistStartSeq) {
          // loadCodeAssist 等待上游期间已有并发 fetchAvailableModels 经由本地代理发出，视为正常成对刷新，跳过重绑
          return;
        }
        schedulePostLoadCodeAssistRebind();
      }
    };
    const onClientResError = () => {
      clientAborted = true;
      destroyUpstreamNow();
      finalizeRequestCleanup();
    };

    clientReq.on('aborted', onClientAborted);
    clientReq.on('error', onClientReqError);
    clientRes.on('close', onClientResClose);
    clientRes.on('finish', onClientResFinish);
    clientRes.on('error', onClientResError);

    try {
      tunneledSocket = await openUpstreamProxySocket(targetUrl, {
        ...(options.proxyOptions || {}),
        allowElectronNetFallback: true,
        selfPort: server?.address?.()?.port || 0
      });
    } catch (proxyErr) {
      finalizeRequestCleanup();
      if (clientAborted) return;
      const info = classifyCloudCodeUpstreamError(proxyErr);
      lastError = info.message;
      lastErrorCode = info.code;
      lastErrorHttpStatus = info.httpStatus;
      lastErrorAt = Date.now();
      if (isModelsReq) recordModelsRequestFailure(info, { clientAborted });
      if (!clientRes.headersSent && !clientRes.destroyed) {
        clientRes.writeHead(502, { 'Content-Type': 'application/json' });
        clientRes.end(JSON.stringify({ error: 'cloudcode_proxy_tunnel_error', errorCode: info.code, detail: info.message }));
      }
      return;
    }

    if (clientAborted || clientRes.destroyed || clientRes.writableEnded) {
      destroyUpstreamNow();
      finalizeRequestCleanup();
      return;
    }

    const onUpstreamResponse = (resObj) => {
      upstreamRes = resObj;
      upstreamRes.once('end', clearModelsTimer);
      upstreamRes.once('close', () => {
        clearModelsTimer();
        detachActiveHandle();
      });
      if (clientAborted || clientRes.destroyed || clientRes.writableEnded) {
        destroyUpstreamNow();
        finalizeRequestCleanup();
        return;
      }
      const outHeaders = {};
      for (const [k, v] of Object.entries(upstreamRes.headers || {})) {
        if (!HOP_BY_HOP_HEADERS.has(k.toLowerCase())) outHeaders[k] = v;
      }
      const statusCode = Number(upstreamRes.statusCode || 502);
      if (isLoadCodeAssistReq && statusCode >= 200 && statusCode < 300) {
        loadCodeAssistSucceeded = true;
      }
      if (isModelsReq) {
        const httpErrInfo = classifyCloudCodeUpstreamError(null, statusCode);
        if (httpErrInfo) {
          recordModelsRequestFailure(httpErrInfo, { clientAborted });
        } else {
          consecutiveTransientFailures = 0;
          lastTransientFailureAt = 0;
          if (enabled) {
            lastError = null;
            lastErrorCode = null;
            lastErrorHttpStatus = null;
            lastErrorAt = null;
          }
        }
      }
      // 无论是否拦截响应体，均先挂载上游流 error 监听，防止非拦截 SSE 流在中止/断流时触发未捕获异常
      upstreamRes.on('error', (resErr) => {
        clearModelsTimer();
        detachActiveHandle();
        if (clientAborted || failureHandled) {
          if (clientAborted) {
            try { clientRes.destroy(); } catch { }
          }
          return;
        }
        failureHandled = true;
        const info = classifyCloudCodeUpstreamError(resErr);
        lastError = info.message;
        lastErrorCode = info.code;
        lastErrorHttpStatus = info.httpStatus;
        lastErrorAt = Date.now();
        if (isModelsReq) recordModelsRequestFailure(info, { clientAborted });
        if (!clientRes.headersSent && !clientRes.destroyed) {
          const statusOut = info.code === 'timeout' ? 504 : 502;
          clientRes.writeHead(statusOut, { 'Content-Type': 'application/json' });
          clientRes.end(JSON.stringify({ error: 'cloudcode_proxy_stream_error', errorCode: info.code, detail: info.message }));
        } else {
          try { clientRes.destroy(resErr); } catch { }
        }
      });

      if (!shouldIntercept || statusCode !== 200) {
        clearModelsTimer();
        clientRes.writeHead(statusCode, outHeaders);
        upstreamRes.pipe(clientRes);
        return;
      }

      const chunks = [];
      let totalBytes = 0;
      let streamingBypass = false;
      let waitingForBypassDrain = false;

      const onBypassClientDrain = () => {
        waitingForBypassDrain = false;
        if (clientAborted || clientRes.destroyed || upstreamRes.destroyed) return;
        try { upstreamRes.resume?.(); } catch { }
      };

      const pauseUpstreamForBackpressure = () => {
        if (waitingForBypassDrain || clientAborted || clientRes.destroyed || upstreamRes.destroyed) return;
        waitingForBypassDrain = true;
        try { upstreamRes.pause?.(); } catch { }
        clientRes.once('drain', onBypassClientDrain);
      };

      const cleanupBypassDrainListener = () => {
        if (waitingForBypassDrain) {
          waitingForBypassDrain = false;
          try { clientRes.removeListener('drain', onBypassClientDrain); } catch { }
        }
        try { upstreamRes.removeListener('close', cleanupBypassDrainListener); } catch { }
        try { upstreamRes.removeListener('error', cleanupBypassDrainListener); } catch { }
        try { clientRes.removeListener('close', cleanupBypassDrainListener); } catch { }
        try { clientRes.removeListener('error', cleanupBypassDrainListener); } catch { }
      };

      upstreamRes.once('close', cleanupBypassDrainListener);
      upstreamRes.once('error', cleanupBypassDrainListener);
      clientRes.once('close', cleanupBypassDrainListener);
      clientRes.once('error', cleanupBypassDrainListener);

      upstreamRes.on('data', (chunk) => {
        if (clientAborted || clientRes.destroyed) {
          cleanupBypassDrainListener();
          destroyUpstreamNow();
          return;
        }
        if (streamingBypass) {
          if (!clientRes.write(chunk)) pauseUpstreamForBackpressure();
          return;
        }
        totalBytes += chunk.length;
        if (totalBytes > maxInterceptBytes) {
          streamingBypass = true;
          clearModelsTimer();
          clientRes.writeHead(upstreamRes.statusCode || 200, outHeaders);
          let needsDrain = false;
          for (const prev of chunks) {
            if (!clientRes.write(prev)) needsDrain = true;
          }
          chunks.length = 0;
          if (!clientRes.write(chunk)) needsDrain = true;
          if (needsDrain) pauseUpstreamForBackpressure();
          return;
        }
        chunks.push(chunk);
      });

      upstreamRes.on('end', () => {
        clearModelsTimer();
        cleanupBypassDrainListener();
        if (clientAborted || clientRes.destroyed) {
          finalizeRequestCleanup();
          return;
        }
        if (streamingBypass) {
          clientRes.end();
          return;
        }
        const rawBuf = Buffer.concat(chunks);
        chunks.length = 0;
        try {
          const enc = upstreamRes.headers['content-encoding'];
          const decoded = decodeContentBuffer(rawBuf, enc);
          if (!decoded) {
            clientRes.writeHead(upstreamRes.statusCode || 200, outHeaders);
            clientRes.end(rawBuf);
            return;
          }
          const source = decoded.toString('utf8');
          const rewritten = (roles || isGeneralModelsList)
            ? { modified: false, text: source }
            : rewriteFetchAvailableModelsPayload(source, overrides);
          if (custom.enabled) {
            rewritten.text = custom.rewrite(rewritten.text, roles);
            rewritten.modified = rewritten.text !== source;
          }
          if (!rewritten.modified) {
            clientRes.writeHead(upstreamRes.statusCode || 200, outHeaders);
            clientRes.end(rawBuf);
            return;
          }
          rewriteCount += 1;
          const finalBuf = encodeContentBuffer(Buffer.from(rewritten.text, 'utf8'), enc);
          delete outHeaders['content-length'];
          delete outHeaders['transfer-encoding'];
          outHeaders['content-length'] = String(finalBuf.length);
          clientRes.writeHead(upstreamRes.statusCode || 200, outHeaders);
          clientRes.end(finalBuf);
        } catch {
          clientRes.writeHead(upstreamRes.statusCode || 200, outHeaders);
          clientRes.end(rawBuf);
        }
      });
    };

    if (tunneledSocket && tunneledSocket.__electronNetFallback) {
      const abortCtrl = new AbortController();
      activeHandle = {
        destroy: () => {
          abortCtrl.abort();
          if (upstreamRes && !upstreamRes.destroyed) {
            try { upstreamRes.destroy(); } catch { }
          }
        }
      };
      activeUpstreamReqs.add(activeHandle);
      const onElectronClientAbort = () => abortCtrl.abort();
      clientReq.once('aborted', onElectronClientAbort);
      clientRes.once('close', () => {
        if (!clientRes.writableEnded) abortCtrl.abort();
      });
      try {
        const eRes = await requestViaElectronNet(targetUrl, {
          method: clientReq.method,
          headers: reqHeaders,
          body: replay || undefined,
          reqStream: replay ? undefined : clientReq,
          timeoutMs: isModelsReq ? requestTimeoutMs : 0,
          signal: abortCtrl.signal,
          _electronNet: options.proxyOptions?._electronNet
        });
        onUpstreamResponse(eRes);
      } catch (err) {
        detachActiveHandle();
        clearModelsTimer();
        if (clientAborted || failureHandled) return;
        failureHandled = true;
        const info = classifyCloudCodeUpstreamError(err);
        lastError = info.message;
        lastErrorCode = info.code;
        lastErrorHttpStatus = info.httpStatus;
        lastErrorAt = Date.now();
        if (isModelsReq) recordModelsRequestFailure(info, { clientAborted });
        if (!clientRes.headersSent && !clientRes.destroyed) {
          const statusOut = info.code === 'timeout' ? 504 : 502;
          clientRes.writeHead(statusOut, { 'Content-Type': 'application/json' });
          clientRes.end(JSON.stringify({ error: 'cloudcode_proxy_upstream_error', errorCode: info.code, detail: info.message }));
        }
      } finally {
        clientReq.removeListener('aborted', onElectronClientAbort);
      }
      return;
    }

    const transport = isHttps ? https : http;
    const reqOpts = {
      hostname: targetUrl.hostname,
      port: targetPortNum,
      path: `${targetUrl.pathname}${targetUrl.search}`,
      method: clientReq.method,
      headers: reqHeaders,
      agent: tunneledSocket ? createTunneledRequestAgent(transport, tunneledSocket) : selectDirectAgent(transport),
      ...(isHttps ? { rejectUnauthorized: true } : {})
    };

    upstreamReq = transport.request(reqOpts, onUpstreamResponse);
    activeHandle = { destroy: () => destroyUpstreamNow() };
    activeUpstreamReqs.add(activeHandle);
    upstreamReq.once('close', () => {
      clearModelsTimer();
      detachActiveHandle();
    });

    if (isModelsReq) {
      const triggerModelsTimeout = () => {
        clearModelsTimer();
        const timeoutErr = new Error('CloudCode fetchAvailableModels 请求超时');
        timeoutErr.code = 'ETIMEDOUT';
        destroyUpstreamNow(timeoutErr);
      };
      modelsTimeoutTimer = setTimeout(triggerModelsTimeout, requestTimeoutMs);
      modelsTimeoutTimer.unref?.();
      upstreamReq.setTimeout(requestTimeoutMs, triggerModelsTimeout);
    }

    upstreamReq.on('error', (err) => {
      clearModelsTimer();
      detachActiveHandle();
      if (tunneledSocket && !tunneledSocket.__electronNetFallback && !tunneledSocket.destroyed) {
        try { tunneledSocket.destroy(); } catch { }
      }
      if (clientAborted || failureHandled) return;
      failureHandled = true;
      const info = classifyCloudCodeUpstreamError(err);
      lastError = info.message;
      lastErrorCode = info.code;
      lastErrorHttpStatus = info.httpStatus;
      lastErrorAt = Date.now();
      if (isModelsReq) recordModelsRequestFailure(info, { clientAborted });
      if (!clientRes.headersSent && !clientRes.destroyed) {
        const statusOut = info.code === 'timeout' ? 504 : 502;
        clientRes.writeHead(statusOut, { 'Content-Type': 'application/json' });
        clientRes.end(JSON.stringify({ error: 'cloudcode_proxy_upstream_error', errorCode: info.code, detail: info.message }));
      }
    });

    if (replay) upstreamReq.end(replay);
    else clientReq.pipe(upstreamReq);
    clientReq.resume();
  };

  async function callSetCloudCodeUrl(targetUrl, rpcOptions = {}) {
    const cleanUrl = String(targetUrl || '').trim();
    if (!cleanUrl || !isValidUpstreamCloudCodeUrl(cleanUrl, { allowHttp: true, allowLoopback: true })) {
      throw new Error('SetCloudCodeURL 目标地址无效');
    }
    const isBindingLocalProxy = Boolean(port > 0 && cleanUrl === `http://127.0.0.1:${port}`);
    if (typeof options.setCloudCodeUrlFn === 'function') {
      const out = await options.setCloudCodeUrlFn(cleanUrl);
      boundLsEndpoint = isBindingLocalProxy ? 'custom-fn' : null;
      recordCloudCodeUrlSync(isBindingLocalProxy, rpcOptions);
      return out;
    }
    const api = rpcOptions.api || await connect(rpcOptions.connectOptions || {});
    if (!api || typeof api.rpc !== 'function') {
      throw new Error('Language Server RPC 通道尚未就绪');
    }
    const res = await api.rpc('SetCloudCodeURL', { url: cleanUrl });
    boundLsEndpoint = isBindingLocalProxy
      ? String(api.origin || api.baseUrl || api.url || api.port || 'attached')
      : null;
    recordCloudCodeUrlSync(isBindingLocalProxy, rpcOptions);
    try {
      await api.rpc('GetMendelFlags', {});
    } catch { }
    // 启用外部模型并绑定至本地反代后主动请求强制刷新 UserStatus / 模型目录，确保外部模型无需手动点刷新立即浮现
    if (isBindingLocalProxy && custom.enabled && rpcOptions.refreshModelCatalog !== false) {
      try {
        await api.rpc('GetUserStatus', { forceRefresh: true });
      } catch { }
    }
    return res;
  }

  async function start() {
    if (server && port > 0) return { ok: true, port, localUrl: `http://127.0.0.1:${port}` };
    return await new Promise((resolve, reject) => {
      const srv = http.createServer((req, res) => {
        void handleRequest(req, res);
      });
      srv.on('error', reject);
      srv.listen(0, '127.0.0.1', () => {
        server = srv;
        port = srv.address().port;
        resolve({ ok: true, port, localUrl: `http://127.0.0.1:${port}` });
      });
    });
  }

  async function closeServerOnly() {
    cancelPendingPostAuthRebind();
    activeGenerateRequests = 0;
    for (const r of activeUpstreamReqs) {
      try { r.destroy(); } catch { }
    }
    activeUpstreamReqs.clear();
    try { directHttpAgent.destroy(); } catch { }
    try { directHttpsAgent.destroy(); } catch { }
    if (server) {
      const closing = server;
      server = null;
      port = 0;
      await new Promise((resolve) => {
        closing.close(() => resolve());
        if (typeof closing.closeAllConnections === 'function') {
          try { closing.closeAllConnections(); } catch { }
        }
      });
    }
  }

  async function applyConfig({
    enabled: nextEnabled,
    overrides: nextOverrides,
    autoRebind: nextAutoRebind,
    upstreamUrl: nextUpstream,
    syncLs = true,
    skipProbe = false,
    rpcOptions = {},
    isBootRestore = false,
    isAttemptCancelled = null
  } = {}) {
    const bootCancelled = () => Boolean(
      isBootRestore && typeof isAttemptCancelled === 'function' && isAttemptCancelled()
    );
    if (bootCancelled()) {
      return { ok: false, cancelled: true };
    }
    if (!isBootRestore) {
      cancelBootRestore();
    }
    if (nextAutoRebind !== undefined) {
      autoRebind = Boolean(nextAutoRebind);
      if (!autoRebind) {
        cancelPendingPostAuthRebind();
        consecutiveStaleRebinds = 0;
      }
    }
    const normalizedNextOverrides = nextOverrides !== undefined
      ? normalizeContextOverrides(nextOverrides)
      : null;
    if (!isBootRestore && normalizedNextOverrides !== null) {
      overrides = normalizedNextOverrides;
    }
    const candidateUpstream = (nextUpstream && isValidUpstreamCloudCodeUrl(nextUpstream, {
      allowHttp: allowLoopbackUpstream,
      allowLoopback: allowLoopbackUpstream
    }))
      ? String(nextUpstream).replace(/\/+$/, '')
      : upstreamUrl;
    const wasPointingToLocal = Boolean(lsPointingToLocalProxy || (enabled && server && port > 0));

    if (!nextEnabled && custom.enabled) overrides = {};
    if (!nextEnabled && !custom.enabled) {
      bindGeneration += 1;
      cancelPendingPostAuthRebind();
      yieldedToHostProxy = false;
      hostManagedEndpoint = null;
      upstreamUrl = candidateUpstream;
      enabled = false;
      autoDisabled = false;
      autoDisabledAt = null;
      consecutiveTransientFailures = 0;
      lastTransientFailureAt = 0;
      if (syncLs) {
        const restoreRes = await restoreUpstreamWithRetry(rpcOptions);
        if (restoreRes.ok) {
          await stop({ restoreUpstream: false });
          lastError = null;
          lastErrorCode = null;
          lastErrorHttpStatus = null;
          lastErrorAt = null;
        } else if (server && port > 0 && wasPointingToLocal) {
          lastError = `切回原地址失败（${restoreRes.error}），已保留本地代理继续转发`;
          lastErrorCode = 'connect_failed';
          lastErrorAt = Date.now();
        } else {
          await stop({ restoreUpstream: false });
          lastError = restoreRes.error;
        }
      } else {
        await stop({ restoreUpstream: false });
      }
      lastAppliedAt = Date.now();
      return getStatus();
    }

    if (syncLs && (isBootRestore || rpcOptions?.yieldToHostFixedProxy === true || defaultYieldToHostFixedProxy)) {
      const hostYield = await checkHostFixedProxyYield(rpcOptions);
      if (hostYield && hostYield.externalManaged) {
        return {
          ...getStatus(),
          ok: true,
          skipped: true,
          yieldedToHostProxy: true,
          hostManagedEndpoint: hostYield.endpoint,
          reason: 'host_fixed_proxy_attached'
        };
      }
    }

    let probeWarning = null;
    if (!skipProbe) {
      const probe = await probeUpstream({ targetUpstream: candidateUpstream });
      // 等待上游探测期间若被用户操作或退出取消，直接放弃以免覆写最新状态
      if (bootCancelled()) {
        return { ok: false, cancelled: true };
      }
      if (!probe.ok) {
        if (custom.enabled) {
          // 启用外部模型时第三方接口独立直连，不因 Google 上游瞬时超时或离线网络阻断本地外部模型反代挂载
          probeWarning = probe;
        } else {
          lastError = probe.error;
          lastErrorCode = probe.errorCode;
          lastErrorHttpStatus = probe.httpStatus || null;
          lastErrorAt = Date.now();
          consecutiveTransientFailures = 0;
          lastTransientFailureAt = 0;
          autoDisabled = Boolean(isBootRestore);
          autoDisabledAt = isBootRestore ? Date.now() : null;
          enabled = false;
          if (wasPointingToLocal) {
            if (syncLs) {
              const restoreRes = await restoreUpstreamWithRetry(rpcOptions);
              if (restoreRes.ok) {
                await stop({ restoreUpstream: false, cancelBoot: !isBootRestore });
              } else {
                lastError = `${probe.error}；切回原地址失败（${restoreRes.error}），已保留本地代理继续转发`;
              }
            } else {
              await stop({ restoreUpstream: false, cancelBoot: !isBootRestore });
            }
          }
          return {
            ...getStatus(),
            ok: false,
            error: lastError,
            errorCode: probe.errorCode,
            httpStatus: probe.httpStatus || null
          };
        }
      }
    }

    const started = await start();
    if (bootCancelled()) {
      if (!enabled) {
        await closeServerOnly();
      }
      return { ok: false, cancelled: true };
    }
    if (nextEnabled && normalizedNextOverrides !== null) {
      overrides = normalizedNextOverrides;
    }
    upstreamUrl = candidateUpstream;
    enabled = true;
    consecutiveTransientFailures = 0;
    lastTransientFailureAt = 0;
    autoDisabled = false;
    autoDisabledAt = null;
    restoreFailed = false;
    lastRestoreError = null;
    lastAppliedAt = Date.now();
    lastError = probeWarning ? probeWarning.error : null;
    lastErrorCode = probeWarning ? probeWarning.errorCode : null;
    lastErrorHttpStatus = probeWarning ? (probeWarning.httpStatus || null) : null;
    lastErrorAt = probeWarning ? Date.now() : null;
    if (syncLs) {
      try {
        await callSetCloudCodeUrl(started.localUrl, rpcOptions);
        if (bootCancelled()) {
          // RPC 飞行期间被取消时，按当前最新状态收敛客户端地址，避免后到响应覆盖用户操作
          if (!enabled) {
            await restoreUpstreamWithRetry(rpcOptions);
            await closeServerOnly();
          } else if (server && port > 0) {
            const desiredLocalUrl = `http://127.0.0.1:${port}`;
            if (desiredLocalUrl !== started.localUrl) {
              try { await callSetCloudCodeUrl(desiredLocalUrl, rpcOptions); } catch { }
            }
          }
          return { ok: false, cancelled: true };
        }
        lsPointingToLocalProxy = true;
      } catch (err) {
        if (bootCancelled()) {
          if (!enabled) {
            await closeServerOnly();
          }
          return { ok: false, cancelled: true };
        }
        lastError = err.message;
        lastErrorCode = 'connect_failed';
        lastErrorAt = Date.now();
        if (isBootRestore) {
          autoDisabled = true;
          autoDisabledAt = Date.now();
        }
        if (!wasPointingToLocal) {
          // 启动恢复内部失败清理保留当前重试序号，以便按计划继续下一次尝试
          await stop({ restoreUpstream: false, cancelBoot: !isBootRestore });
        } else {
          enabled = false;
        }
        return { ...getStatus(), ok: false, error: err.message, errorCode: 'connect_failed' };
      }
    }
    return { ...getStatus(), ok: true };
  }

  function startBootRestore({
    overrides: bootOverrides,
    autoRebind: bootAutoRebind,
    upstreamUrl: bootUpstream,
    syncLs = true,
    rpcOptions = {},
    retryDelaysMs = DEFAULT_BOOT_RETRY_DELAYS_MS,
    isCancelled = null
  } = {}) {
    cancelBootRestore();
    const seq = bootRetrySeq;
    const delays = Array.isArray(retryDelaysMs)
      ? retryDelaysMs.map(n => Math.max(0, Number(n) || 0)).slice(0, 5)
      : DEFAULT_BOOT_RETRY_DELAYS_MS.slice();
    bootRetryMaxAttempts = 1 + delays.length;
    bootRetryAttempt = 0;

    const cancelled = () => seq !== bootRetrySeq || (typeof isCancelled === 'function' && Boolean(isCancelled()));

    const promise = (async () => {
      for (let idx = 0; idx <= delays.length; idx += 1) {
        if (cancelled()) {
          bootRetryPending = false;
          return { ok: false, cancelled: true };
        }
        if (idx > 0) {
          bootRetryPending = true;
          const waitMs = delays[idx - 1];
          await new Promise((resolveWait) => {
            bootRetryWaitResolver = resolveWait;
            bootRetryTimer = setTimeout(() => {
              bootRetryTimer = null;
              bootRetryWaitResolver = null;
              resolveWait();
            }, waitMs);
            bootRetryTimer.unref?.();
          });
          if (cancelled()) {
            bootRetryPending = false;
            return { ok: false, cancelled: true };
          }
        }
        bootRetryAttempt = idx + 1;
        let res;
        try {
          res = await applyConfig({
            enabled: true,
            overrides: bootOverrides,
            ...(bootAutoRebind !== undefined ? { autoRebind: bootAutoRebind } : {}),
            upstreamUrl: bootUpstream,
            syncLs,
            rpcOptions,
            isBootRestore: true,
            isAttemptCancelled: cancelled
          });
        } catch (err) {
          if (cancelled()) {
            bootRetryPending = false;
            return { ok: false, cancelled: true };
          }
          const info = classifyCloudCodeUpstreamError(err);
          lastError = info.message;
          lastErrorCode = info.code;
          lastErrorHttpStatus = info.httpStatus;
          lastErrorAt = Date.now();
          autoDisabled = true;
          autoDisabledAt = Date.now();
          res = { ok: false, errorCode: info.code, error: info.message };
        }
        if (res?.cancelled || cancelled()) {
          bootRetryPending = false;
          return { ok: false, cancelled: true };
        }
        if (res && res.ok) {
          bootRetryPending = false;
          return res;
        }
        const retryable = res && (res.errorCode === 'connect_failed' || res.errorCode === 'timeout');
        if (!retryable || idx === delays.length) {
          bootRetryPending = false;
          return res || { ok: false };
        }
        bootRetryPending = true;
      }
      bootRetryPending = false;
      return { ok: false };
    })();

    return {
      promise,
      cancel: () => {
        if (seq === bootRetrySeq) cancelBootRestore();
      }
    };
  }

  async function stop({ restoreUpstream = true, rpcOptions = {}, cancelBoot = true } = {}) {
    bindGeneration += 1;
    cancelPendingPostAuthRebind();
    if (cancelBoot !== false) {
      cancelBootRestore();
    }
    if (restoreUpstream && server && port > 0) {
      await restoreUpstreamWithRetry(rpcOptions);
    }
    await closeServerOnly();
    enabled = false;
    lsPointingToLocalProxy = false;
    boundLsEndpoint = null;
    lastBoundAt = 0;
    lastProxyActivityAt = 0;
    lastHealthCheckAt = 0;
    lastModelsRequestSeq = 0;
    lastBindRpcOptions = null;
    consecutiveStaleRebinds = 0;
    return { ok: true, stopped: true };
  }

  /**
   * 幂等巡检并自愈当前活跃 Language Server 的本地代理绑定与外部模型目录缓存：
   * - 处理客户端切换账号、休眠唤醒、Language Server 重启换端口，以及 Antigravity 2.42+ 周期性鉴权静默重置 CloudCodeURL 的问题；
   * - 同时覆盖外部自定义模型与纯上下文上限代理；在健康且近期已巡检时免除多余 connect() 与 RPC 开销。
   */
  async function ensureLanguageServerBound(rpcOptions = {}) {
    if (!custom.enabled && !enabled) {
      if (yieldedToHostProxy) {
        const hostYield = await checkHostFixedProxyYield(rpcOptions);
        if (hostYield && hostYield.externalManaged) {
          return {
            ok: true,
            skipped: true,
            rebound: false,
            yieldedToHostProxy: true,
            hostManagedEndpoint: hostYield.endpoint,
            reason: 'host_fixed_proxy_attached'
          };
        }
      }
      return { ok: true, skipped: true, reason: 'inactive' };
    }
    if (ensureBindInFlight) return await ensureBindInFlight;
    rememberBindRpcOptions(rpcOptions);
    const minIntervalMs = Number.isFinite(Number(rpcOptions.minIntervalMs))
      ? Math.max(0, Number(rpcOptions.minIntervalMs))
      : 10000;
    const now = Date.now();
    const task = (async () => {
      try {
        const hostYield = await checkHostFixedProxyYield(rpcOptions);
        if (hostYield && hostYield.externalManaged) {
          return {
            ok: true,
            skipped: true,
            rebound: false,
            yieldedToHostProxy: true,
            hostManagedEndpoint: hostYield.endpoint,
            reason: 'host_fixed_proxy_attached'
          };
        }
        if (custom.enabled && (!enabled || !server || port <= 0)) {
          if (rpcOptions.force !== true && (now - lastAutoRebindAt) < minIntervalMs) {
            return { ok: false, throttled: true };
          }
          lastAutoRebindAt = now;
          return await applyConfig({
            enabled: true,
            overrides,
            syncLs: true,
            skipProbe: true,
            rpcOptions
          });
        }
        if (!server || port <= 0) return { ok: false, reason: 'server_not_running' };
        const localUrl = `http://127.0.0.1:${port}`;
        const catalogPending = custom.enabled && custom.status().some((m) => m.enabled && !m.catalogReady);
        const effectiveStaleMs = Number.isFinite(Number(rpcOptions.trafficStaleAfterMs))
          ? Math.max(0, Number(rpcOptions.trafficStaleAfterMs))
          : (trafficStaleAfterMs * Math.min(4, 2 ** Math.min(consecutiveStaleRebinds, 2)));
        const lastFreshAt = Math.max(lastBoundAt, lastProxyActivityAt);
        const trafficStale = Boolean(
          autoRebind
          && enabled
          && lsPointingToLocalProxy
          && lastBoundAt > 0
          && activeGenerateRequests === 0
          && effectiveStaleMs > 0
          && lastFreshAt > 0
          && (now - lastFreshAt) >= effectiveStaleMs
        );
        if (typeof options.setCloudCodeUrlFn === 'function') {
          if (!lsPointingToLocalProxy || catalogPending || trafficStale || rpcOptions.force === true) {
            if (!trafficStale && rpcOptions.force !== true && lsPointingToLocalProxy && (now - lastAutoRebindAt) < minIntervalMs) {
              return { ok: true, throttled: true, localUrl };
            }
            lastAutoRebindAt = now;
            await callSetCloudCodeUrl(localUrl, rpcOptions);
            lsPointingToLocalProxy = true;
            autoRebindCount += 1;
            if (trafficStale && !catalogPending && rpcOptions.force !== true) {
              consecutiveStaleRebinds += 1;
            }
            return { ok: true, rebound: true, catalogPending, trafficStale, localUrl };
          }
          return { ok: true, rebound: false, localUrl };
        }
        if (
          !rpcOptions.api
          && rpcOptions.force !== true
          && lsPointingToLocalProxy
          && !catalogPending
          && !trafficStale
          && (now - lastHealthCheckAt) < minIntervalMs
        ) {
          return { ok: true, rebound: false, throttled: true, localUrl };
        }
        lastHealthCheckAt = now;
        const api = rpcOptions.api || await connect(rpcOptions.connectOptions || {});
        if (!api || typeof api.rpc !== 'function') {
          return { ok: false, reason: 'ls_not_ready' };
        }
        const curEndpoint = String(api.origin || api.baseUrl || api.url || api.port || 'attached');
        const endpointChanged = Boolean(boundLsEndpoint && curEndpoint && curEndpoint !== boundLsEndpoint);
        if (!lsPointingToLocalProxy || endpointChanged || catalogPending || trafficStale || rpcOptions.force === true) {
          if (!endpointChanged && !trafficStale && rpcOptions.force !== true && lsPointingToLocalProxy && (now - lastAutoRebindAt) < minIntervalMs) {
            return { ok: true, throttled: true, localUrl };
          }
          lastAutoRebindAt = now;
          await callSetCloudCodeUrl(localUrl, { ...rpcOptions, api });
          lsPointingToLocalProxy = true;
          autoRebindCount += 1;
          if (trafficStale && !endpointChanged && !catalogPending && rpcOptions.force !== true) {
            consecutiveStaleRebinds += 1;
          }
          return { ok: true, rebound: true, endpointChanged, catalogPending, trafficStale, localUrl };
        }
        return { ok: true, rebound: false, localUrl };
      } catch (err) {
        return { ok: false, error: err?.message || 'rebind_failed' };
      }
    })();
    ensureBindInFlight = task;
    try {
      return await task;
    } finally {
      if (ensureBindInFlight === task) ensureBindInFlight = null;
    }
  }

  function setAutoRebind(nextVal) {
    autoRebind = Boolean(nextVal);
    if (!autoRebind) {
      cancelPendingPostAuthRebind();
      consecutiveStaleRebinds = 0;
    }
    return autoRebind;
  }

  function updateCustomModels(config = {}) {
    const prevState = typeof custom?.getRuntimeState === 'function' ? custom.getRuntimeState() : null;
    const next = createModels(config, prevState);
    custom = next;
    return next.status();
  }

  function getStatus() {
    const runtimeState = typeof custom?.getRuntimeState === 'function' ? custom.getRuntimeState() : null;
    return {
      ok: true,
      enabled,
      autoRebind,
      customModels: custom.status(),
      subagentRouting: typeof custom?.getSubagentRouting === 'function'
        ? custom.getSubagentRouting()
        : { mode: 'default', targetModelId: '', slotOverrides: {} },
      lastSubagentRoute: runtimeState?.lastSubagentRoute || null,
      languageServerConnected: enabled && lsPointingToLocalProxy,
      boundLsEndpoint,
      lastBoundAt: lastBoundAt || null,
      lastProxyActivityAt: lastProxyActivityAt || null,
      autoRebindCount,
      running: Boolean(server && port > 0),
      port: port || null,
      localUrl: port > 0 ? `http://127.0.0.1:${port}` : null,
      upstreamUrl,
      overrides: { ...overrides },
      rewriteCount,
      lastAppliedAt,
      lastError,
      lastErrorCode,
      lastErrorHttpStatus,
      lastErrorAt,
      autoDisabled,
      autoDisabledAt,
      restoreFailed,
      lastRestoreError,
      bootRetryPending,
      bootRetryAttempt,
      bootRetryMaxAttempts,
      yieldedToHostProxy,
      hostManagedEndpoint
    };
  }

  function setOnAutoDisable(fn) {
    onAutoDisableCb = typeof fn === 'function' ? fn : null;
  }

  return {
    start,
    stop,
    probeUpstream,
    applyConfig,
    setAutoRebind,
    ensureLanguageServerBound,
    startBootRestore,
    cancelBootRestore,
    getStatus,
    updateCustomModels,
    setOnAutoDisable
  };
}

let sharedProxyInstance = null;

function getSharedCloudCodeProxy(options = {}) {
  if (!sharedProxyInstance) {
    sharedProxyInstance = createCloudCodeContextProxy(options);
  } else if (options && Object.prototype.hasOwnProperty.call(options, 'customModels')) {
    try {
      sharedProxyInstance.updateCustomModels?.(options.customModels || {});
    } catch {
      // Keep the previous validated model snapshot if a concurrent config read is invalid.
    }
  }
  return sharedProxyInstance;
}

module.exports = {
  DEFAULT_UPSTREAM_CLOUDCODE_URL,
  DEFAULT_CONTEXT_OVERRIDE_SPEC,
  CHECKPOINTER_KEY,
  classifyCloudCodeUpstreamError,
  isValidUpstreamCloudCodeUrl,
  parseLoopbackCloudCodeEndpointFromCommandLine,
  detectExternalHostCloudCodeEndpoint,
  openUpstreamProxySocket,
  createTunneledRequestAgent,
  parseContextOverrideSpec,
  resolveModelContextLimit,
  normalizeContextOverrides,
  rewriteFetchAvailableModelsPayload,
  createCloudCodeContextProxy,
  getSharedCloudCodeProxy
};
