'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const net = require('node:net');
const { createHash } = require('node:crypto');
const { generate } = require('./custom-generation');
const { resolveModelBrand, getBrandSvgDataUri } = require('./model-icons');

const LOCAL_HTTP_FALLBACK_KEY = 'sk-local-http';

/**
 * 判断主机名是否为本机回环地址（支持 localhost、*.localhost、[::1]/::1、0.0.0.0 与 127.0.0.0/8 全段）。
 */
function isLoopbackHost(hostname) {
  const clean = String(hostname || '').trim().replace(/^\[|\]$/g, '').toLowerCase();
  if (!clean) return false;
  if (
    clean === 'localhost' ||
    clean.endsWith('.localhost') ||
    clean === '::1' ||
    clean === '0:0:0:0:0:0:0:1' ||
    clean === '0.0.0.0'
  ) {
    return true;
  }
  return /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(clean) && net.isIPv4(clean);
}

/**
 * 判断主机名是否为合法 IPv4 或 IPv6 字面量地址（自动剥离 IPv6 方括号）。
 */
function isIpLiteralHost(hostname) {
  const clean = String(hostname || '').trim().replace(/^\[|\]$/g, '');
  if (!clean) return false;
  return net.isIP(clean) !== 0;
}

/**
 * 判断主机名是否属于本地回环、私有局域网、CGNAT 或链路本地地址（请求时跳过上游代理直连）。
 */
function isDirectLocalOrPrivateHost(hostname) {
  const clean = String(hostname || '').trim().replace(/^\[|\]$/g, '').toLowerCase();
  if (!clean) return false;
  if (isLoopbackHost(clean)) return true;
  if (net.isIPv4(clean)) {
    const parts = clean.split('.').map(Number);
    const a = parts[0];
    const b = parts[1];
    if (a === 10) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a === 169 && b === 254) return true;
    return false;
  }
  if (net.isIPv6(clean)) {
    const firstGroup = clean.split(':')[0] || '';
    if (/^(?:fc|fd)[0-9a-f]{2}$/.test(firstGroup)) return true;
    if (/^fe[89ab][0-9a-f]$/.test(firstGroup)) return true;
    const v4Mapped = clean.match(/^::ffff:(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/);
    if (v4Mapped) return isDirectLocalOrPrivateHost(v4Mapped[1]);
    const v4MappedHex = clean.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (v4MappedHex) {
      const hi = parseInt(v4MappedHex[1], 16);
      const lo = parseInt(v4MappedHex[2], 16);
      const ipv4 = `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`;
      return isDirectLocalOrPrivateHost(ipv4);
    }
    return false;
  }
  return false;
}

/**
 * 判断给定的 baseUrl 是否为当前策略允许的明文 HTTP 本地或 IP 地址（用于免密钥中转回退判断）。
 */
function isAllowedLocalHttpUrl(rawUrl, allowLanHttp = false) {
  try {
    const url = new URL(String(rawUrl || '').trim());
    if (url.protocol !== 'http:' || url.username || url.password || url.search || url.hash) return false;
    return isLoopbackHost(url.hostname) || (allowLanHttp === true && isIpLiteralHost(url.hostname));
  } catch {
    return false;
  }
}
const endpoints = new Map([
  ['responses', 'responses'],
  ['chat', 'chat/completions'],
  ['deepseek', 'chat/completions'],
  ['claude', 'messages']
]);
function resolveCustomModelsConfigPath(opts = {}) {
  if (typeof opts === 'string' && opts.trim()) return opts.trim();
  const explicit = opts && typeof opts === 'object' ? opts.customModelsFile : null;
  if (explicit && typeof explicit === 'string' && explicit.trim()) return explicit.trim();
  const envFile = String(process.env.AG_METER_CUSTOM_MODELS_FILE || process.env.AG_METER_CUSTOM_MODELS_PATH || '').trim();
  if (envFile) return envFile;
  const envState = String(process.env.AG_METER_STATE_DIR || '').trim();
  if (envState) return path.join(path.resolve(envState), 'context-viewer-models.json');
  const home = (opts && typeof opts === 'object' && opts.homeDir) ? opts.homeDir : os.homedir();
  if (
    !(opts && typeof opts === 'object' && opts.homeDir) &&
    (process.env.AG_METER_TEST_MODE === '1' || process.env.NODE_ENV === 'test' || Boolean(process.env.NODE_TEST_CONTEXT))
  ) {
    return path.join(os.tmpdir(), `ag-cv-test-models-${process.pid}.json`);
  }
  return path.join(home, '.gemini', 'config', 'context-viewer-models.json');
}
function readConfig(filename) {
  const target = filename || resolveCustomModelsConfigPath();
  try {
    const stat = fs.statSync(target);
    if (process.platform !== 'win32' && stat.mode & 0o077)
      throw Error('Use chmod 600 for model settings');
    return JSON.parse(fs.readFileSync(target, 'utf8'));
  } catch (e) {
    if (e.code === 'ENOENT') return {};
    throw e;
  }
}
const levels = { none: -1, minimal: 0, low: 1, medium: 2, high: 3, xhigh: 100, max: 100 };
const titles = { none: 'Off', minimal: 'Minimal', low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra High', max: 'Max' };
function capabilities(m) {
  const supportedMimeTypes = { 'text/plain': true, 'text/markdown': true, 'application/json': true };
  if (m.vision) for (const format of ['png','jpeg','webp','gif']) supportedMimeTypes['image/' + format] = true;
  const supportsThinking = m.thinking !== false && m.effort !== 'none' && !!(m.thinking || m.budget || m.effort);
  return {
    supportsImages: !!m.vision, supportsVideo: false, supportedMimeTypes, supportsThinking,
    ...(supportsThinking && Object.hasOwn(levels, m.effort) ? { thinkingLevel: levels[m.effort] } : {})
  };
}
function catalog(config) {
  const rows = [],
    slots = new Set(),
    ids = new Set();
  for (const p of config.providers || []) {
    if (!endpoints.has(p.protocol) || !p.id || !p.apiKey || typeof p.apiKey !== 'string')
      throw Error('Invalid provider');
    const url = new URL(p.baseUrl.replace(/\/+$/, '') + '/' + endpoints.get(p.protocol));
    const officialDeep = url.origin === 'https://api.deepseek.com';
    if (officialDeep && url.pathname === '/anthropic/messages') url.pathname='/anthropic/v1/messages';
    if (
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      !(
        url.protocol === 'https:' ||
        (url.protocol === 'http:' &&
          (isLoopbackHost(url.hostname) ||
            (p.allowLanHttp === true && isIpLiteralHost(url.hostname))))
      )
    )
      throw Error('Use HTTPS or local HTTP');
    for (const m of p.models) {
      const { slot, id, effort } = m;
      if (
        m.roles &&
        (!Array.isArray(m.roles) ||
          m.roles.some((role) => !['executor', 'orchestrator'].includes(role)))
      )
        throw Error('Invalid roles');
      for (const limit of [m.context, m.output, m.budget])
        if (limit !== undefined && (!Number.isSafeInteger(limit) || limit < 1))
          throw Error('Invalid limit');
      if (m.upstreamId != null && (typeof m.upstreamId !== 'string' || !m.upstreamId.trim())) throw Error('Invalid upstream model');
      if (m.label !== undefined && typeof m.label !== 'string') throw Error('Invalid label');
      const slug =
        'cv-' +
        createHash('sha256')
          .update(JSON.stringify([p.id, id, m.baseEffort ?? effort]))
          .digest('hex')
          .slice(0, 20);
      if (
        !Number.isInteger(slot) ||
        slot < 0 ||
        slot > 1650 ||
        slots.has(slot) ||
        ids.has(slug) ||
        typeof id !== 'string' ||
        !id.trim()
      )
        throw Error('Invalid model or duplicate slot');
      slots.add(slot);
      ids.add(slug);
      if (m.levels != null && (!Array.isArray(m.levels) ||
          m.levels.some(v => !Object.hasOwn(levels, v)) || new Set(m.levels).size !== m.levels.length))
        throw Error('Invalid thinking levels');
      if (m.levels?.length === 1) throw Error('Select at least two thinking levels');
      if (m.tools != null && typeof m.tools !== 'boolean') throw Error('Invalid tools option');
      if (m.vision != null && typeof m.vision !== 'boolean') throw Error('Invalid vision option');
      if (p.protocol === 'claude' && m.budget && m.effort) throw Error('Claude 思考预算和等级请只选一项');
      const deepseek = officialDeep || p.protocol==='deepseek' || p.preset==='deepseek' ||
        p.deepseek === true || /^(?:deepseek\/)?deepseek[-_.]/i.test(m.upstreamId || id);
      const grouped = m.levels?.length > 1;
      if (grouped && (!m.levels.includes(effort) || m.thinking === false))
        throw Error('请启用思考并将默认等级加入可选等级');
      const base = {
        ...m,
        slug,
        placeholder: 'MODEL_PLACEHOLDER_M' + slot,
        url,
        provider: p.id,
        providerName: p.name || '',
        preset: p.preset || '',
        baseUrl: p.baseUrl || '',
        brand: resolveModelBrand({
          id: m.id,
          upstreamId: m.upstreamId,
          label: m.label,
          preset: p.preset,
          providerId: p.id,
          providerName: p.name,
          baseUrl: p.baseUrl,
          protocol: p.protocol
        }) || 'custom',
        protocol: p.protocol==='deepseek'?'chat':p.protocol,
        deepseek,
        key: p.apiKey,
        active: config.enabled === true && p.enabled !== false && m.enabled !== false
      };
      if (!grouped) rows.push(base);
      else for (const level of [effort, ...m.levels.filter(v => v !== effort)]) {
        const number = level === (m.baseEffort ?? effort) ? slot : m.levelSlots?.[level];
        if (level !== (m.baseEffort ?? effort)) {
          if (!Number.isInteger(number) || number < 0 || number > 1650 || slots.has(number))
            throw Error('Invalid thinking slot');
          slots.add(number);
        }
        rows.push({ ...base, family: slug, slug: slug + '-' + level, effort: level,
          primary: level === effort, slot: number, placeholder: 'MODEL_PLACEHOLDER_M' + number });
      }
    }
  }
  return rows;
}
function createModels(config) {
  const rows = catalog(config),
    blocked = new Set(),
    attempts = new Map();
  const active = () => rows.filter((m) => m.active && !blocked.has(m.slot));
  let catalogReady = false, rolesReady = false;
  function rewrite(text, roles) {
    const data = JSON.parse(text);
    if (roles) {
      rolesReady = false;
      const flags = data.flags ?? data.experimentConfig?.experiments ?? data.experiments;
      if (!Array.isArray(flags)) return text;
      const flag = flags.find((f) => (f?.name ?? f?.keyString) === 'orchestrator-model-roles');
      if (!flag) return text;
      const k = ['stringValue', 'string_value', 'string'].find(key => typeof flag[key] === 'string');
      if (!k) return text;
      let map;
      try { map = JSON.parse(flag[k]); } catch { return text; }
      if (!map || !Array.isArray(map.orchestrators) || !Array.isArray(map.executors)) return text;
      for (const role of ['orchestrator', 'executor']) {
        const list = map[role + 's'];
        if (!Array.isArray(list)) return text;
        for (const m of active())
          if (m.roles?.includes(role) && !list.includes(m.family || m.slug)) list.push(m.family || m.slug);
      }
      flag[k] = JSON.stringify(map);
      // 阻止 language_server 在首次拉取后将 UseAICodeMendel 切换为 true：
      // 一旦切换，后续周期性 Mendel 轮询会直连 AI Code Mendel 端点绕过本地 cloudcode-proxy，导致已注入的编排器/执行器角色被覆盖消失。
      for (const mendelFlag of flags) {
        const fname = mendelFlag?.name ?? mendelFlag?.keyString;
        if (fname === 'use-aicode-mendel' || fname === 'shadow-call-aicode-mendel') {
          for (const bk of ['boolValue', 'bool_value', 'bool']) {
            if (typeof mendelFlag[bk] === 'boolean') mendelFlag[bk] = false;
          }
        }
      }
      rolesReady = true;
    } else {
      const models = data.models ?? data.availableModels ?? data.available_models;
      if (!models || typeof models !== 'object') return text;
      const native = Object.values(models);
      for (const m of rows)
        if (
          native.some(
            (v) =>
              v?.model === m.placeholder ||
              v?.model === String(1000 + m.slot) ||
              v?.model === 1000 + m.slot ||
              v?.name === 'models/' + m.placeholder
          ) ||
          Object.hasOwn(models, m.slug)
        )
          blocked.add(m.slot);
      for (const m of active()) {
        if (!m.family || Array.isArray(models)) continue;
        data.groupedModels ??= {};
        const groupIconDetails = {
          uri: getBrandSvgDataUri(m.brand || 'custom', 'light'),
          darkUri: getBrandSvgDataUri(m.brand || 'custom', 'dark')
        };
        const group = data.groupedModels[m.family] ??= {
          displayName: m.label || m.id,
          iconDetails: groupIconDetails,
          supportedThinkingLevels: []
        };
        if (m.primary) group.defaultThinkingSuffix = m.effort;
        group.supportedThinkingLevels.push({ thinkingSuffix: m.effort, thinkingDisplayName: titles[m.effort] });
        group.supportedThinkingLevels.sort((a,b) => levels[a.thinkingSuffix] - levels[b.thinkingSuffix]);
      }
      const ids = [];
      for (const m of active()) {
        ids.push(m.slug);
        const displayName = (m.label || m.id) + (m.family ? ' (' + titles[m.effort] + ')' : ''),
          maxTokens = m.context || 128000,
          maxOutputTokens = m.output || 8192;
        const iconDetails = {
          uri: getBrandSvgDataUri(m.brand || 'custom', 'light'),
          darkUri: getBrandSvgDataUri(m.brand || 'custom', 'dark')
        };
        if (Array.isArray(models))
          models.push({
            name: 'models/' + m.slug,
            displayName,
            iconDetails,
            ...capabilities(m),
            inputTokenLimit: maxTokens,
            outputTokenLimit: maxOutputTokens,
            supportedGenerationMethods: ['generateContent']
          });
        else
          models[m.slug] = {
            displayName,
            model: m.placeholder,
            maxTokens,
            maxOutputTokens,
            recommended: true,
            iconDetails,
            ...capabilities(m),
            tokenizerType: 'LLAMA_WITH_SPECIAL',
            apiProvider: 'API_PROVIDER_GOOGLE_GEMINI',
            modelProvider: 'MODEL_PROVIDER_GOOGLE'
          };
      }
      if (!ids.length) return text;
      data.agentModelSorts ??= [];
      catalogReady = true;
      let attached = false;
      for (const sort of data.agentModelSorts)
        for (const group of sort.groups || [])
          if (Array.isArray(group.modelIds)) {
            group.modelIds = [...new Set([...group.modelIds, ...ids])];
            attached = true;
          }
      if (!attached)
        data.agentModelSorts.push({ displayName: 'Custom models', groups: [{ modelIds: ids }] });
    }
    return JSON.stringify(data);
  }
  function select(body, url) {
    const urlModelMatch = url && typeof url.pathname === 'string'
      ? /^\/v1(?:beta)?\/models\/([^/:]+):/.exec(url.pathname)
      : null;
    const names = [body.model, body.modelId, body.model_id, body.request?.model, urlModelMatch ? decodeURIComponent(urlModelMatch[1]) : undefined]
      .filter((v) => v !== undefined && v !== null && String(v).trim() !== '')
      .map((v) => String(v).replace(/^models\//, ''));
    const found = rows.filter(
      (m) =>
        names.includes(m.slug) ||
        (m.primary && names.includes(m.family)) ||
        (!blocked.has(m.slot) &&
          (names.includes(m.placeholder) || names.includes(String(1000 + m.slot))))
    );
    if (
      found.length > 1 ||
      found.some((m) => !m.active || blocked.has(m.slot)) ||
      names.some((n) => n.startsWith('cv-') && !found.some((m) => m.slug === n || m.family === n))
    )
      throw Error('Unavailable model');
    return found[0];
  }
  async function route(req, res, url, connect) {
    let size = 0;
    const chunks = [];
    for await (const chunk of req) {
      if ((size += chunk.length) > 32 * 1024 * 1024) throw Error('Request too large');
      chunks.push(chunk);
    }
    const raw = Buffer.concat(chunks);
    const decoded = req.headers['content-encoding'];
    const body = JSON.parse(
      decoded === 'br'
        ? require('node:zlib').brotliDecompressSync(raw, { maxOutputLength: 33554432 })
        : decoded && decoded !== 'identity'
          ? require('node:zlib').unzipSync(raw, { maxOutputLength: 33554432 })
          : raw
    );
    const m = select(body, url);
    if (!m) return raw;
    const stream =
      url.pathname.endsWith(':streamGenerateContent') || url.searchParams.get('alt') === 'sse';
    const attempt = { state: 'pending', at: Date.now() };
    const record = { attempt };
    attempts.set(m.family || m.slug, record);
    if (m.effort) attempt.effort = m.effort;
    let stats;
    try {
      stats = await generate(m, body, stream, res, connect, (meta) => {
        if (meta && typeof meta.actualModel === 'string' && meta.actualModel.trim()) {
          attempt.actualModel = meta.actualModel.trim();
          record.actualModel = attempt.actualModel;
        }
      });
      attempt.state = res.writableEnded ? 'completed' : 'cancelled';
    } catch (err) {
      attempt.state = res.destroyed ? 'cancelled' : 'failed';
      if (Number.isInteger(err.providerStatus)) attempt.providerStatus = err.providerStatus;
      throw err;
    }
    if (stats && attempt.state === 'completed') record.usage = stats;
    return null;
  }
  return {
    enabled: rows.some((m) => m.active),
    rewrite,
    select,
    route,
    status: () =>
      rows.filter(m => !m.family || m.primary).map((m) => ({
        name: m.label || m.id,
        enabled: m.active,
        conflict: blocked.has(m.slot),
        catalogReady,
        rolesReady: rolesReady && !!m.roles?.length,
        actualModel: attempts.get(m.family || m.slug)?.actualModel || null,
        lastAttempt: attempts.get(m.family || m.slug)?.attempt,
        usage: attempts.get(m.family || m.slug)?.usage
      }))
  };
}
module.exports = { createModels, readConfig };

// Only return editable settings. Never return provider credentials to the panel.
function publicModel(model) {
  const fields = [
    'slot',
    'id',
    'label',
    'upstreamId',
    'enabled',
    'roles',
    'effort',
    'levels',
    'tools',
    'budget',
    'vision',
    'output',
    'context',
    'codex',
    'pricing',
    'thinking'
  ];
  return Object.fromEntries(
    fields.filter((key) => Object.hasOwn(model, key)).map((key) => [key, model[key]])
  );
}
function panelConfig(config) {
  return {
    enabled: config.enabled === true,
    providers: (config.providers || []).map(
      ({ id, name, preset, protocol, deepseek, baseUrl, models, enabled, allowLanHttp }) => ({
        name, preset,
        id,
        protocol: protocol==='deepseek'?'chat':protocol,
        deepseek: protocol==='deepseek' || deepseek || undefined,
        baseUrl,
        allowLanHttp,
        models: models.map(publicModel),
        enabled
      })
    )
  };
}
function sameDestination(old, next) {
  if (old.id !== next.id) return false;
  const official = ['https://api.deepseek.com','https://api.deepseek.com/v1','https://api.deepseek.com/anthropic'];
  if ([old,next].every(p=>official.includes(p.baseUrl))) return true;
  if (old.baseUrl !== next.baseUrl) return false;
  if (old.protocol==='deepseek' && next.protocol==='chat') return true;
  return old.protocol === next.protocol || (old.preset === 'openai' && next.preset === 'openai' &&
    old.baseUrl === 'https://api.openai.com/v1' && [old.protocol,next.protocol].every(x=>['chat','responses'].includes(x)));
}
module.exports.sameDestination = sameDestination;
function saveConfig(next, filename) {
  const target = filename || resolveCustomModelsConfigPath();
  const current = readConfig(target);
  const providers = new Set();
  const oldSlots = new Map();
  for (const p of current.providers || [])
    for (const m of p.models) oldSlots.set(m.slot, JSON.stringify([p.id, m.id]));
  // Reserve disabled entries and explicit slots before assigning new ones.
  const retired = new Set(current.retiredSlots || []);
  const reserved = new Set([...oldSlots.keys(), ...retired]);
  for (const p of current.providers || []) for (const m of p.models)
    for (const slot of Object.values(m.levelSlots || {})) reserved.add(slot);
  next = structuredClone(next);
  for (const p of next.providers) for (const m of p.models) {
    if (m.slot != null && reserved.has(m.slot) && !oldSlots.has(m.slot))
      throw Error('Slot already reserved');
    if (m.slot != null) reserved.add(m.slot);
  }
  let free = 1650;
  for (const p of next.providers) for (const m of p.models) {
    if (m.slot != null) continue;
    while (reserved.has(free)) free--;
    if (free < 0) throw Error('No free model slots');
    m.slot = free--;
  }
  const saved = {
    enabled: next.enabled === true,
    providers: next.providers.map((p) => {
      if (!/^[a-zA-Z0-9_-]{1,64}$/.test(p.id) || providers.has(p.id)) throw Error('Invalid ID');
      providers.add(p.id);
      const old = current.providers?.find(
        (x) => sameDestination(x,p)
      );
      const apiKey = p.apiKey || old?.apiKey;
      for (const m of p.models) {
        if(m.pricing!=null)require('./model-pricing').validate(m.pricing);
        if (oldSlots.has(m.slot) && oldSlots.get(m.slot) !== JSON.stringify([p.id, m.id]))
          throw Error('Slot already reserved');
        oldSlots.delete(m.slot);
        if (Object.keys(m).length !== Object.keys(publicModel(m)).length)
          throw Error('Unknown model option');
      }
      return {
        id: p.id,
        name: typeof p.name === 'string' ? p.name.trim().slice(0,100) : undefined,
        preset: ['openai','deepseek','claude'].includes(p.preset) ? p.preset : undefined,
        protocol: p.protocol,
        deepseek: p.deepseek===true || undefined,
        baseUrl: p.baseUrl,
        allowLanHttp: p.allowLanHttp === true,
        enabled: p.enabled,
        models: p.models.map(publicModel),
        apiKey
      };
    })
  };
  for (const p of saved.providers) for (const m of p.models) {
    const previous = current.providers?.find(x => x.id === p.id)?.models.find(x => x.slot === m.slot);
    const assigned = { ...previous?.levelSlots };
    if (m.levels?.length || previous?.baseEffort) m.baseEffort = previous?.baseEffort ?? m.effort;
    for (const level of m.levels || []) {
      if (!Object.hasOwn(levels, level)) throw Error('Invalid thinking level');
      if (level === m.baseEffort || assigned[level] != null) continue;
      while (reserved.has(free)) free--;
      if (free < 0) throw Error('No free model slots');
      assigned[level] = free;
      reserved.add(free--);
    }
    if (Object.keys(assigned).length) m.levelSlots = assigned;
  }
  if(current.retiredPricing)saved.retiredPricing=current.retiredPricing;
  // Require an explicit removal. A stale panel must not delete new models.
  for (const {provider,id,slot} of next.removed || []) {
    if (oldSlots.get(slot)!==JSON.stringify([provider,id])) throw Error('模型配置已变化，请刷新后重试');
    const previous=current.providers.find(p=>p.id===provider).models.find(m=>m.slot===slot);
    const {upstreamId,label,pricing,levelSlots,baseEffort,effort}=previous;
    const slug='cv-'+createHash('sha256').update(JSON.stringify([provider,id,baseEffort??effort])).digest('hex').slice(0,20);
    (saved.retiredPricing??=[]).push({slot,id,slug,upstreamId,label,pricing,levelSlots});
    retired.add(slot);
    for (const n of Object.values(previous.levelSlots || {})) retired.add(n);
    oldSlots.delete(slot);
  }
  if (oldSlots.size) throw Error('模型配置已变化，请刷新后重试');
  if (retired.size) saved.retiredSlots=[...retired];
  catalog(saved);
  fs.mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 });
  const tmp = target + '.' + require('node:crypto').randomUUID();
  fs.writeFileSync(tmp, JSON.stringify(saved, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
  fs.renameSync(tmp, target);
  return panelConfig(saved);
}

/**
 * 单槽位思考强度快速热更新（供原生模型选择菜单内联胶囊条直接切换）。
 */
function saveQuickEffort(slot, effort, filename) {
  const target = filename || resolveCustomModelsConfigPath();
  const slotNum = Number(slot);
  const lvl = String(effort || '').trim().toLowerCase();
  if (!Number.isInteger(slotNum) || !Object.hasOwn(levels, lvl)) {
    throw Error('Invalid quick effort parameters');
  }
  const current = readConfig(target);
  let matched = false;
  for (const p of current.providers || []) {
    for (const m of p.models || []) {
      if (Number(m.slot) === slotNum) {
        m.effort = lvl;
        if (lvl === 'none') {
          m.thinking = false;
        } else if (m.thinking === false) {
          m.thinking = true;
        }
        if (Array.isArray(m.levels) && m.levels.length > 1 && !m.levels.includes(lvl)) {
          m.levels = [...m.levels, lvl];
        }
        matched = true;
      }
    }
  }
  if (!matched) throw Error('Model slot not found');
  return saveConfig(panelConfig(current), target);
}

/**
 * 提取所有已启用外部模型的品牌与思考强度元数据，供 Preload / 渲染器即时渲染图标与思考强度条。
 */
function extractCustomModelBrandMeta(config) {
  if (!config || config.enabled !== true || !Array.isArray(config.providers)) return [];
  const out = [];
  for (const p of config.providers) {
    if (!p || p.enabled === false || !Array.isArray(p.models)) continue;
    for (const m of p.models) {
      if (!m || m.enabled === false) continue;
      const baseLabel = String(m.label || m.id || '').trim();
      if (!baseLabel) continue;
      const brand = resolveModelBrand({
        id: m.id,
        upstreamId: m.upstreamId,
        label: baseLabel,
        preset: p.preset,
        providerId: p.id,
        providerName: p.name,
        baseUrl: p.baseUrl,
        protocol: p.protocol
      }) || 'custom';
      const grouped = Array.isArray(m.levels) && m.levels.length > 1;
      const supportsEffort = Boolean(
        grouped ||
        m.thinking !== false && (
          Boolean(m.effort) ||
          p.preset === 'deepseek' ||
          p.preset === 'openai' ||
          p.preset === 'claude' ||
          /deepseek|claude|gpt-[56]|^o[134]|codex/i.test(String(m.upstreamId || m.id || ''))
        )
      );
      const quickLevels = p.preset === 'deepseek' || /deepseek/i.test(String(m.upstreamId || m.id || ''))
        ? ['none', 'low', 'high', 'max']
        : ['none', 'low', 'medium', 'high', 'max'];
      out.push({
        label: baseLabel,
        id: m.id,
        upstreamId: m.upstreamId || m.id,
        brand,
        preset: p.preset || '',
        providerId: p.id,
        providerName: p.name || '',
        baseUrl: p.baseUrl || '',
        protocol: p.protocol || '',
        slot: m.slot,
        effort: m.effort || (m.thinking === false ? 'none' : 'high'),
        levels: Array.isArray(m.levels) ? m.levels.slice() : [],
        grouped,
        supportsEffort,
        quickLevels
      });
    }
  }
  return out;
}

/**
 * 提取已启用外部模型的编排器/执行器角色 ID 列表（无启用角色时返回 null，避免不必要地包装宿主 JSON.parse）。
 */
function extractCustomRoleIds(config) {
  if (!config || config.enabled !== true) return null;
  let rows;
  try {
    rows = catalog(config);
  } catch {
    return null;
  }
  const orchestrators = [];
  const executors = [];
  for (const m of rows) {
    if (!m.active || !Array.isArray(m.roles) || !m.roles.length) continue;
    const roleId = m.family || m.slug;
    if (m.roles.includes('orchestrator') && !orchestrators.includes(roleId)) orchestrators.push(roleId);
    if (m.roles.includes('executor') && !executors.includes(roleId)) executors.push(roleId);
  }
  if (!orchestrators.length && !executors.length) return null;
  return { orchestrators, executors };
}

module.exports.resolveCustomModelsConfigPath = resolveCustomModelsConfigPath;
module.exports.panelConfig = panelConfig;
module.exports.saveConfig = saveConfig;
module.exports.saveQuickEffort = saveQuickEffort;
module.exports.extractCustomModelBrandMeta = extractCustomModelBrandMeta;
module.exports.extractCustomRoleIds = extractCustomRoleIds;
module.exports.isLoopbackHost = isLoopbackHost;
module.exports.isIpLiteralHost = isIpLiteralHost;
module.exports.isDirectLocalOrPrivateHost = isDirectLocalOrPrivateHost;
module.exports.isAllowedLocalHttpUrl = isAllowedLocalHttpUrl;
module.exports.LOCAL_HTTP_FALLBACK_KEY = LOCAL_HTTP_FALLBACK_KEY;
