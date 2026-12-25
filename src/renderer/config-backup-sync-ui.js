(function (rootScope) {
  'use strict';

  const VALID_PROVIDERS = new Set(['folder', 'gist', 'webdav']);
  const MAX_VISIBLE_SNAPSHOTS = 10;

  const SVG_ICONS = Object.freeze({
    archive: '<svg class="ag-cbs-ico" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="4" rx="1.2"/><path d="M5 8v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8"/><line x1="10" y1="12" x2="14" y2="12"/></svg>',
    download: '<svg class="ag-cbs-ico" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>',
    upload: '<svg class="ag-cbs-ico" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>',
    copy: '<svg class="ag-cbs-ico" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
    lock: '<svg class="ag-cbs-ico" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>',
    eye: '<svg class="ag-cbs-ico" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6z"/><circle cx="12" cy="12" r="2.6"/></svg>',
    eyeOff: '<svg class="ag-cbs-ico" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.94 17.94A10.9 10.9 0 0 1 12 19c-6.5 0-10-7-10-7a18.5 18.5 0 0 1 5.06-5.94"/><path d="M9.9 4.24A10.6 10.6 0 0 1 12 4c6.5 0 10 7 10 7a18.5 18.5 0 0 1-2.16 3.19"/><line x1="2" y1="2" x2="22" y2="22"/></svg>',
    folder: '<svg class="ag-cbs-ico" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>',
    gist: '<svg class="ag-cbs-ico" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="8 8 4 12 8 16"/><polyline points="16 8 20 12 16 16"/><line x1="14" y1="5" x2="10" y2="19"/></svg>',
    server: '<svg class="ag-cbs-ico" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="6" rx="1.5"/><rect x="3" y="14" width="18" height="6" rx="1.5"/><line x1="7" y1="7" x2="7.01" y2="7"/><line x1="7" y1="17" x2="7.01" y2="17"/></svg>',
    cloud: '<svg class="ag-cbs-ico" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.5 19H7a4.5 4.5 0 0 1-.5-8.97A6 6 0 0 1 18.2 9a3.8 3.8 0 0 1-.7 10z"/></svg>',
    sync: '<svg class="ag-cbs-ico" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/></svg>',
    plug: '<svg class="ag-cbs-ico" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22v-5"/><path d="M9 8V2"/><path d="M15 8V2"/><path d="M18 8v5a6 6 0 0 1-12 0V8z"/></svg>',
    save: '<svg class="ag-cbs-ico" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/></svg>',
    history: '<svg class="ag-cbs-ico" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><polyline points="3 3 3 8 8 8"/><polyline points="12 7 12 12 15 14"/></svg>',
    chevron: '<svg class="ag-cbs-ico ag-cbs-chevron" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>',
    smartphone: '<svg class="ag-cbs-ico" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="6" y="2.5" width="12" height="19" rx="2.4"/><line x1="12" y1="18" x2="12.01" y2="18"/></svg>',
    check: '<svg class="ag-cbs-ico" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>'
  });

  const SECTION_I18N_MAP = Object.freeze({
    settings: 'cfgSync.section.settings',
    uiPreferences: 'cfgSync.section.settings',
    modulesConfig: 'cfgSync.section.modulesConfig',
    userMetadata: 'cfgSync.section.userMetadata',
    externalModels: 'cfgSync.section.externalModels',
    customModels: 'cfgSync.section.externalModels',
    themes: 'cfgSync.section.customThemes',
    customThemes: 'cfgSync.section.customThemes',
    colors: 'cfgSync.section.customThemes',
    accounts: 'cfgSync.section.accounts',
    credentials: 'cfgSync.section.accounts',
    webhook: 'cfgSync.section.webhook',
    webhookNotification: 'cfgSync.section.webhook'
  });

  const SNAPSHOT_REASON_I18N_MAP = Object.freeze({
    import: 'cfgSync.snapReasonImport',
    'pre-import': 'cfgSync.snapReasonImport',
    pre_import: 'cfgSync.snapReasonImport',
    pull: 'cfgSync.snapReasonPull',
    'pre-pull': 'cfgSync.snapReasonPull',
    pre_pull: 'cfgSync.snapReasonPull',
    restore: 'cfgSync.snapReasonRestore',
    'pre-restore': 'cfgSync.snapReasonRestore',
    pre_restore: 'cfgSync.snapReasonRestore',
    manual: 'cfgSync.snapReasonManual'
  });

  function formatParams(str, params) {
    if (!params || typeof params !== 'object') return String(str || '');
    return String(str || '').replace(/\{(\w+)\}/g, (_, k) => (
      params[k] !== undefined && params[k] !== null ? String(params[k]) : `{${k}}`
    ));
  }

  function escapeHtml(raw) {
    return String(raw ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function resolveGlobalTranslator(tFn) {
    if (typeof tFn === 'function') return tFn;
    if (typeof t === 'function') return t;
    if (rootScope && typeof rootScope.__AG_T__ === 'function') return rootScope.__AG_T__;
    if (typeof window !== 'undefined' && typeof window.__AG_T__ === 'function') return window.__AG_T__;
    return null;
  }

  function tr(tFn, key, params) {
    const fn = resolveGlobalTranslator(tFn);
    if (typeof fn === 'function') {
      try {
        const res = fn(key, params);
        if (typeof res === 'string' && res) {
          return formatParams(res, params);
        }
      } catch { }
    }
    return formatParams(key, params);
  }

  function byId(root, id) {
    if (!root || !id) return null;
    if (typeof root.getElementById === 'function') {
      const hit = root.getElementById(id);
      if (hit) return hit;
    }
    if (typeof root.querySelector === 'function') {
      return root.querySelector('#' + id);
    }
    return null;
  }

  function formatBytesCompact(rawBytes) {
    const n = Number(rawBytes);
    if (!Number.isFinite(n) || n <= 0) return '0 B';
    if (n < 1024) return Math.round(n) + ' B';
    if (n < 1024 * 1024) return (n / 1024).toFixed(1).replace(/\.0$/, '') + ' KB';
    return (n / (1024 * 1024)).toFixed(2).replace(/\.00$/, '') + ' MB';
  }

  function formatTimestamp(rawVal, localeHint) {
    if (!rawVal) return '--';
    const d = rawVal instanceof Date ? rawVal : new Date(rawVal);
    if (Number.isNaN(d.getTime())) return String(rawVal);
    try {
      return new Intl.DateTimeFormat(localeHint || undefined, {
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false
      }).format(d);
    } catch {
      return d.toISOString().slice(0, 16).replace('T', ' ');
    }
  }

  function normalizeProvider(raw) {
    const clean = String(raw || '').trim().toLowerCase();
    return VALID_PROVIDERS.has(clean) ? clean : 'folder';
  }

  function normalizeSectionsSummary(rawSummary) {
    const items = [];
    const resolveObjectCount = (obj) => {
      if (obj.count !== undefined && obj.count !== null && obj.count !== '' && typeof obj.count !== 'boolean') {
        const direct = Number(obj.count);
        if (Number.isFinite(direct)) return { hasCount: true, count: Math.max(0, direct) };
      }
      if (Array.isArray(obj.keys)) {
        return { hasCount: true, count: obj.keys.length };
      }
      let hasCounterField = false;
      let total = 0;
      for (const [ck, cv] of Object.entries(obj)) {
        if (!/Count$/.test(ck)) continue;
        if (typeof cv === 'boolean' || cv === null || cv === undefined || cv === '') continue;
        const num = Number(cv);
        if (Number.isFinite(num)) {
          hasCounterField = true;
          if (num > 0) total += num;
        }
      }
      if (hasCounterField) {
        return { hasCount: true, count: total };
      }
      return { hasCount: false, count: null };
    };
    if (Array.isArray(rawSummary)) {
      for (const item of rawSummary) {
        if (!item) continue;
        if (typeof item === 'string') {
          items.push({ key: item, count: null, included: true });
        } else if (typeof item === 'object') {
          const key = String(item.key || item.section || item.name || '').trim();
          if (!key) continue;
          if (item.present === false || item.included === false) continue;
          const cntInfo = resolveObjectCount(item);
          if (cntInfo.hasCount && cntInfo.count <= 0 && item.present !== true) continue;
          items.push({
            key,
            count: cntInfo.hasCount && cntInfo.count > 0 ? cntInfo.count : null,
            included: true
          });
        }
      }
      return items;
    }
    if (rawSummary && typeof rawSummary === 'object') {
      for (const [k, v] of Object.entries(rawSummary)) {
        if (v === false || v === null || v === undefined || typeof v === 'boolean') continue;
        if (typeof v === 'number') {
          if (!Number.isFinite(v) || v <= 0) continue;
          items.push({ key: k, count: v, included: true });
        } else if (typeof v === 'object') {
          if (v.present === false || v.included === false) continue;
          const cntInfo = resolveObjectCount(v);
          if (cntInfo.hasCount && cntInfo.count <= 0 && v.present !== true) continue;
          items.push({
            key: k,
            count: cntInfo.hasCount && cntInfo.count > 0 ? cntInfo.count : null,
            included: true
          });
        }
      }
    }
    return items;
  }

  function normalizeValidPort(rawPort) {
    const portNum = Number(rawPort);
    return Number.isInteger(portNum) && portNum >= 1 && portNum <= 65535 ? portNum : 0;
  }

  function formatLoopbackHostForUrl(rawHost) {
    const clean = String(rawHost == null ? '' : rawHost).trim();
    if (!clean) return '';
    const unbracketed = (clean.startsWith('[') && clean.endsWith(']'))
      ? clean.slice(1, -1).trim()
      : clean;
    if (!unbracketed) return '';
    const lower = unbracketed.toLowerCase();
    if (lower === '::1' || lower === '0:0:0:0:0:0:0:1') return '[::1]';
    if (lower === 'localhost') return 'localhost';
    if (/^127\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/.test(lower)) {
      return lower;
    }
    return '';
  }

  function normalizeBareIpv6LoopbackUrl(rawUrl) {
    const clean = String(rawUrl == null ? '' : rawUrl).trim().replace(/\/+$/, '');
    if (!clean) return '';
    const bareMatch = clean.match(/^(https?):\/\/(::1|0:0:0:0:0:0:0:1):(\d+)(?:\/.*)?$/i);
    if (!bareMatch) return clean;
    const validPort = normalizeValidPort(bareMatch[3]);
    if (!validPort) return '';
    return bareMatch[1].toLowerCase() + '://[::1]:' + String(validPort);
  }

  function normalizeLoopbackHttpBase(rawCandidate, fallbackPort = 0) {
    const preNormalized = normalizeBareIpv6LoopbackUrl(rawCandidate);
    if (!preNormalized) return '';
    try {
      const parsed = new URL(preNormalized);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
      if (parsed.username || parsed.password) return '';
      const formattedHost = formatLoopbackHostForUrl(parsed.hostname);
      if (!formattedHost) return '';
      const explicitPort = parsed.port ? normalizeValidPort(parsed.port) : 0;
      const effectivePort = explicitPort || normalizeValidPort(fallbackPort);
      if (!effectivePort) return '';
      return parsed.protocol + '//' + formattedHost + ':' + String(effectivePort);
    } catch {
      return '';
    }
  }

  function createConfigBackupSyncTransport(options = {}) {
    const win = options.window || (typeof window !== 'undefined' ? window : null);
    const g = options.globalScope || rootScope || (typeof globalThis !== 'undefined' ? globalThis : null);
    const customFetch = typeof options.fetch === 'function'
      ? options.fetch
      : (win && typeof win.sidecar?.fetch === 'function'
        ? win.sidecar.fetch.bind(win.sidecar)
        : (typeof fetch === 'function' ? fetch : null));

    const resolveSidecarToken = () => {
      if (typeof options.sidecarToken === 'string' && options.sidecarToken) return options.sidecarToken;
      if (win && typeof win.__ANTIGRAVITY_SIDECAR_TOKEN__ === 'string' && win.__ANTIGRAVITY_SIDECAR_TOKEN__) {
        return win.__ANTIGRAVITY_SIDECAR_TOKEN__;
      }
      if (win && win.__ANTIGRAVITY_SIDECAR_CONFIG__ && typeof win.__ANTIGRAVITY_SIDECAR_CONFIG__.token === 'string' && win.__ANTIGRAVITY_SIDECAR_CONFIG__.token) {
        return win.__ANTIGRAVITY_SIDECAR_CONFIG__.token;
      }
      if (g && g.__ANTIGRAVITY_SIDECAR_CONFIG__ && typeof g.__ANTIGRAVITY_SIDECAR_CONFIG__.token === 'string' && g.__ANTIGRAVITY_SIDECAR_CONFIG__.token) {
        return g.__ANTIGRAVITY_SIDECAR_CONFIG__.token;
      }
      if (typeof globalThis !== 'undefined' && globalThis.__ANTIGRAVITY_SIDECAR_CONFIG__ && typeof globalThis.__ANTIGRAVITY_SIDECAR_CONFIG__.token === 'string' && globalThis.__ANTIGRAVITY_SIDECAR_CONFIG__.token) {
        return globalThis.__ANTIGRAVITY_SIDECAR_CONFIG__.token;
      }
      try {
        const search = (win && typeof win.__ANTIGRAVITY_SIDECAR_SEARCH__ === 'string')
          ? win.__ANTIGRAVITY_SIDECAR_SEARCH__
          : (win && win.location && typeof win.location.search === 'string' ? win.location.search : '');
        if (search) {
          const params = new URLSearchParams(search.startsWith('?') ? search : '?' + search);
          const tok = params.get('token');
          if (tok) return tok;
        }
      } catch { }
      return '';
    };

    const isSidecarRuntime = () => {
      if (options.sidecarMode === true) return true;
      if (options.sidecarMode === false) return false;
      if (win && win.sidecar && typeof win.sidecar.fetch === 'function') return true;
      if (win && typeof win.__ANTIGRAVITY_SIDECAR_TOKEN__ === 'string' && win.__ANTIGRAVITY_SIDECAR_TOKEN__) return true;
      if (win && win.__ANTIGRAVITY_SIDECAR_CONFIG__ && typeof win.__ANTIGRAVITY_SIDECAR_CONFIG__.token === 'string' && win.__ANTIGRAVITY_SIDECAR_CONFIG__.token) return true;
      if (g && g.__ANTIGRAVITY_SIDECAR_CONFIG__ && typeof g.__ANTIGRAVITY_SIDECAR_CONFIG__.token === 'string' && g.__ANTIGRAVITY_SIDECAR_CONFIG__.token) return true;
      if (typeof globalThis !== 'undefined' && globalThis.__ANTIGRAVITY_SIDECAR_CONFIG__ && typeof globalThis.__ANTIGRAVITY_SIDECAR_CONFIG__.token === 'string' && globalThis.__ANTIGRAVITY_SIDECAR_CONFIG__.token) return true;
      return false;
    };

    const resolveHttpBase = () => {
      if (typeof options.baseUrl === 'string' && options.baseUrl.trim()) {
        const normalizedBase = normalizeBareIpv6LoopbackUrl(options.baseUrl);
        return {
          baseUrl: normalizedBase || options.baseUrl.trim().replace(/\/+$/, ''),
          token: String(options.token || '')
        };
      }
      const live = (win && win.__AGContextMeterLive) || (g && g.__AGContextMeterLive) || null;
      if (win && typeof win.__AGContextMeterBaseUrl === 'string' && win.__AGContextMeterBaseUrl.trim()) {
        const normalizedBase = normalizeBareIpv6LoopbackUrl(win.__AGContextMeterBaseUrl);
        return {
          baseUrl: normalizedBase || win.__AGContextMeterBaseUrl.trim().replace(/\/+$/, ''),
          token: String(options.token || live?.token || '')
        };
      }
      if (live && typeof live === 'object') {
        const liveToken = String(options.token || live.token || '');
        const validPort = normalizeValidPort(live.port);
        for (const candidate of [live.origin, live.httpBase, live.baseUrl]) {
          if (typeof candidate !== 'string' || !candidate.trim()) continue;
          const loopbackBase = normalizeLoopbackHttpBase(candidate, validPort);
          if (loopbackBase) {
            return { baseUrl: loopbackBase, token: liveToken };
          }
        }
        if (validPort) {
          const rawHost = String(live.host || live.hostname || '').trim();
          const formattedHost = rawHost ? formatLoopbackHostForUrl(rawHost) : '';
          return {
            baseUrl: 'http://' + (formattedHost || '127.0.0.1') + ':' + String(validPort),
            token: liveToken
          };
        }
      }
      return { baseUrl: '', token: String(options.token || '') };
    };

    async function request(route, body = {}) {
      const cleanRoute = String(route || '').startsWith('/') ? String(route) : '/' + String(route || '');
      const payload = body && typeof body === 'object' ? body : {};

      if (typeof options.request === 'function') {
        return await Promise.resolve(options.request(cleanRoute, payload));
      }

      if (isSidecarRuntime() && customFetch) {
        const headers = { 'Content-Type': 'application/json' };
        const st = resolveSidecarToken();
        if (st) headers['x-sidecar-token'] = st;
        const sidecarInvokeUrl = (typeof options.sidecarInvokeUrl === 'string' && options.sidecarInvokeUrl)
          ? options.sidecarInvokeUrl
          : '/api/invoke';
        const resp = await customFetch(sidecarInvokeUrl, {
          method: 'POST',
          headers,
          body: JSON.stringify({ route: cleanRoute, body: payload })
        });
        let data = null;
        try { data = resp && typeof resp.json === 'function' ? await resp.json() : null; } catch { }
        if (!resp || !resp.ok) {
          return {
            ok: false,
            httpStatus: resp ? resp.status : 0,
            error: (data && data.error) || ('HTTP ' + String(resp ? resp.status : 0))
          };
        }
        return data || { ok: false, error: 'EMPTY_RESPONSE' };
      }

      const hostTransport = (g && g.__AGContextMeterHostTransport) || (win && win.__AGContextMeterHostTransport) || null;
      if (hostTransport && typeof hostTransport.invoke === 'function') {
        return await Promise.resolve(hostTransport.invoke(cleanRoute, payload));
      }

      const api = (win && win.contextMeterAPI) || (g && g.contextMeterAPI) || (typeof globalThis !== 'undefined' ? globalThis.contextMeterAPI : null);
      const hasIpcBackupSync = Boolean(api && typeof api.configBackupSync === 'function');
      const invokeIpcBackupSync = async () => await Promise.resolve(api.configBackupSync(cleanRoute, payload));

      const httpInfo = resolveHttpBase();
      if (customFetch && httpInfo.baseUrl) {
        const headers = { 'Content-Type': 'application/json' };
        if (httpInfo.token) headers['X-AG-Context-Token'] = httpInfo.token;
        try {
          const resp = await customFetch(httpInfo.baseUrl + cleanRoute, {
            method: 'POST',
            headers,
            body: JSON.stringify(payload)
          });
          let data = null;
          try { data = resp && typeof resp.json === 'function' ? await resp.json() : null; } catch { }
          if (resp && resp.status === 404 && hasIpcBackupSync) {
            return await invokeIpcBackupSync();
          }
          if (!resp || !resp.ok) {
            return {
              ok: false,
              httpStatus: resp ? resp.status : 0,
              error: (data && data.error) || ('HTTP ' + String(resp ? resp.status : 0))
            };
          }
          return data || { ok: false, error: 'EMPTY_RESPONSE' };
        } catch (err) {
          if (hasIpcBackupSync) {
            return await invokeIpcBackupSync();
          }
          throw err;
        }
      }

      if (hasIpcBackupSync) {
        return await invokeIpcBackupSync();
      }

      if (typeof postLiveHttpEndpoint === 'function') {
        return await Promise.resolve(postLiveHttpEndpoint(cleanRoute, payload));
      }

      return { ok: false, code: 'BRIDGE_UNAVAILABLE', error: 'BRIDGE_UNAVAILABLE' };
    }

    async function saveRemoteSettings(patch = {}) {
      if (typeof options.saveSettings === 'function') {
        return await Promise.resolve(options.saveSettings(patch));
      }
      if (win && win.contextMeterAPI && typeof win.contextMeterAPI.saveSettings === 'function') {
        return await Promise.resolve(win.contextMeterAPI.saveSettings(patch));
      }
      const res = await request('/save-settings', patch);
      if (res && !res.ok && res.httpStatus === 404) {
        return await request('/settings', patch);
      }
      return res;
    }

    return {
      request,
      saveRemoteSettings
    };
  }

  function triggerJsonDownload(fileName, jsonText, options = {}) {
    if (typeof options.downloadBlob === 'function') {
      options.downloadBlob(fileName, jsonText);
      return true;
    }
    const doc = options.document || (typeof document !== 'undefined' ? document : null);
    const urlApi = options.URL || (typeof URL !== 'undefined' ? URL : null);
    const BlobCtor = options.Blob || (typeof Blob !== 'undefined' ? Blob : null);
    if (!doc || !urlApi || typeof urlApi.createObjectURL !== 'function' || typeof BlobCtor !== 'function') {
      return false;
    }
    const blob = new BlobCtor([String(jsonText || '{}')], { type: 'application/json;charset=utf-8' });
    const href = urlApi.createObjectURL(blob);
    try {
      const a = doc.createElement('a');
      a.href = href;
      a.download = String(fileName || 'antigravity-config-backup.json');
      a.style.display = 'none';
      if (doc.body && typeof doc.body.appendChild === 'function') {
        doc.body.appendChild(a);
        if (typeof a.click === 'function') a.click();
        if (typeof a.remove === 'function') a.remove();
        else if (a.parentNode) a.parentNode.removeChild(a);
      } else if (typeof a.click === 'function') {
        a.click();
      }
      return true;
    } finally {
      try {
        if (typeof urlApi.revokeObjectURL === 'function') urlApi.revokeObjectURL(href);
      } catch { }
    }
  }

  async function copyTextToClipboard(text, options = {}) {
    const content = String(text ?? '');
    if (typeof options.copyText === 'function') {
      const out = await Promise.resolve(options.copyText(content));
      return out !== false;
    }
    const nav = options.navigator || (typeof navigator !== 'undefined' ? navigator : null);
    if (nav && nav.clipboard && typeof nav.clipboard.writeText === 'function') {
      try {
        await nav.clipboard.writeText(content);
        return true;
      } catch { }
    }
    const doc = options.document || (typeof document !== 'undefined' ? document : null);
    if (doc && doc.body && typeof doc.createElement === 'function' && typeof doc.execCommand === 'function') {
      try {
        const ta = doc.createElement('textarea');
        ta.value = content;
        ta.setAttribute('readonly', 'true');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        ta.style.pointerEvents = 'none';
        doc.body.appendChild(ta);
        ta.select();
        const ok = Boolean(doc.execCommand('copy'));
        ta.remove();
        return ok;
      } catch { }
    }
    return false;
  }

  async function readFileAsText(file, options = {}) {
    if (!file) return '';
    if (typeof options.readFileText === 'function') {
      return String(await Promise.resolve(options.readFileText(file)));
    }
    if (typeof file.text === 'function') {
      return String(await file.text());
    }
    if (typeof file.content === 'string') {
      return file.content;
    }
    const ReaderCtor = options.FileReader || (typeof FileReader !== 'undefined' ? FileReader : null);
    if (typeof ReaderCtor === 'function') {
      return await new Promise((resolve, reject) => {
        const reader = new ReaderCtor();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(reader.error || new Error('FILE_READ_ERROR'));
        reader.readAsText(file, 'utf-8');
      });
    }
    return '';
  }

  function buildConfigBackupSyncCss() {
    return `
/* =========================================================
 * 配置备份、跨设备云同步与 Remote Control MCP 联动样式
 * 深浅双色自适应 · 零紫色 · 零内嵌双滚动条 · 1.6px 单色 SVG
 * ========================================================= */
#ag-ns-sec-config-sync {
  --ag-cbs-surface: var(--ag-ns-surface, #16181d);
  --ag-cbs-inset: var(--ag-ns-bg-inset, rgba(255, 255, 255, 0.032));
  --ag-cbs-border: var(--ag-ns-border-card, rgba(255, 255, 255, 0.10));
  --ag-cbs-divider: var(--ag-ns-border-divider, rgba(255, 255, 255, 0.08));
  --ag-cbs-control-border: var(--ag-ns-border-control, rgba(255, 255, 255, 0.14));
  --ag-cbs-fg: var(--ag-ns-text-primary, #f4f4f6);
  --ag-cbs-fg-sub: var(--ag-ns-text-secondary, #d4d4d8);
  --ag-cbs-muted: var(--ag-ns-text-muted, #94a3b8);
  --ag-cbs-sky: #38bdf8;
  --ag-cbs-sky-bg: rgba(56, 189, 248, 0.13);
  --ag-cbs-sky-border: rgba(56, 189, 248, 0.34);
  --ag-cbs-emerald: #34d399;
  --ag-cbs-emerald-bg: rgba(16, 185, 129, 0.13);
  --ag-cbs-emerald-border: rgba(16, 185, 129, 0.34);
  --ag-cbs-amber: #fbbf24;
  --ag-cbs-amber-bg: rgba(245, 158, 11, 0.13);
  --ag-cbs-amber-border: rgba(245, 158, 11, 0.32);
  --ag-cbs-danger: #f87171;
  --ag-cbs-danger-bg: rgba(239, 68, 68, 0.13);
  --ag-cbs-danger-border: rgba(239, 68, 68, 0.34);
  --ag-cbs-seg-track: rgba(255, 255, 255, 0.045);
  --ag-cbs-seg-active-bg: rgba(56, 189, 248, 0.15);
  --ag-cbs-seg-active-fg: #e0f2fe;
  --ag-cbs-seg-active-border: rgba(56, 189, 248, 0.42);
  --ag-cbs-btn-primary-bg: #0284c7;
  --ag-cbs-btn-primary-hover: #0369a1;
  --ag-cbs-btn-primary-fg: #ffffff;
  overflow: visible;
}

:host([data-theme="light"]:not([data-panel-tone="dark"])) #ag-ns-sec-config-sync,
:host([data-panel-tone="light"]) #ag-ns-sec-config-sync,
.ag-ns-page[data-theme="light"] #ag-ns-sec-config-sync,
.ag-ns-page[data-panel-tone="light"] #ag-ns-sec-config-sync,
#ag-ns-sec-config-sync[data-theme="light"] {
  --ag-cbs-surface: var(--ag-ns-surface, #ffffff);
  --ag-cbs-inset: rgba(15, 23, 42, 0.028);
  --ag-cbs-border: var(--ag-ns-border-card, #e2e8f0);
  --ag-cbs-divider: var(--ag-ns-border-divider, #e8edf3);
  --ag-cbs-control-border: var(--ag-ns-border-control, #cbd5e1);
  --ag-cbs-fg: var(--ag-ns-text-primary, #0f172a);
  --ag-cbs-fg-sub: var(--ag-ns-text-secondary, #334155);
  --ag-cbs-muted: var(--ag-ns-text-muted, #64748b);
  --ag-cbs-sky: #0284c7;
  --ag-cbs-sky-bg: rgba(2, 132, 199, 0.09);
  --ag-cbs-sky-border: rgba(2, 132, 199, 0.28);
  --ag-cbs-emerald: #059669;
  --ag-cbs-emerald-bg: rgba(5, 150, 105, 0.09);
  --ag-cbs-emerald-border: rgba(5, 150, 105, 0.28);
  --ag-cbs-amber: #b45309;
  --ag-cbs-amber-bg: rgba(217, 119, 6, 0.09);
  --ag-cbs-amber-border: rgba(217, 119, 6, 0.28);
  --ag-cbs-danger: #dc2626;
  --ag-cbs-danger-bg: rgba(220, 38, 38, 0.08);
  --ag-cbs-danger-border: rgba(220, 38, 38, 0.28);
  --ag-cbs-seg-track: rgba(15, 23, 42, 0.045);
  --ag-cbs-seg-active-bg: #ffffff;
  --ag-cbs-seg-active-fg: #0369a1;
  --ag-cbs-seg-active-border: rgba(2, 132, 199, 0.36);
  --ag-cbs-btn-primary-bg: #0284c7;
  --ag-cbs-btn-primary-hover: #0369a1;
  --ag-cbs-btn-primary-fg: #ffffff;
}

.ag-cbs-ico {
  flex-shrink: 0;
  display: inline-block;
  vertical-align: middle;
}

.ag-cbs-card {
  display: flex;
  flex-direction: column;
  overflow: visible;
}

.ag-cbs-block {
  padding: 14px 16px;
  border-top: 1px solid var(--ag-cbs-divider);
  display: flex;
  flex-direction: column;
  gap: 11px;
  overflow: visible;
}

.ag-cbs-block:first-child {
  border-top: none;
}

.ag-cbs-block-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}

.ag-cbs-block-title-wrap {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.ag-cbs-block-icon {
  width: 26px;
  height: 26px;
  border-radius: 7px;
  border: 1px solid var(--ag-cbs-border);
  background: var(--ag-cbs-inset);
  color: var(--ag-cbs-sky);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.ag-cbs-block-title {
  font-size: 13.5px;
  font-weight: 500;
  color: var(--ag-cbs-fg);
  line-height: 1.35;
}

.ag-cbs-block-desc {
  margin-top: 2px;
  font-size: 12px;
  color: var(--ag-cbs-muted);
  line-height: 1.45;
}

.ag-cbs-check-row {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 9px 11px;
  border-radius: 9px;
  border: 1px solid var(--ag-cbs-border);
  background: var(--ag-cbs-inset);
  cursor: pointer;
  user-select: none;
}

.ag-cbs-check-row input[type="checkbox"] {
  appearance: none;
  -webkit-appearance: none;
  position: relative;
  margin: 2px 0 0 0;
  width: 15px;
  height: 15px;
  border-radius: 4px;
  border: 1px solid var(--ag-cbs-control-border);
  background: var(--ag-ns-bg-input, transparent);
  cursor: pointer;
  flex-shrink: 0;
  display: inline-grid;
  place-content: center;
  transition: background-color 130ms ease, border-color 130ms ease, transform 110ms ease;
}

.ag-cbs-check-row input[type="checkbox"]:hover:not(:disabled) {
  border-color: var(--ag-cbs-sky-border);
}

.ag-cbs-check-row input[type="checkbox"]:active:not(:disabled) {
  transform: scale(0.94);
}

.ag-cbs-check-row input[type="checkbox"]:checked {
  background: var(--ag-cbs-btn-primary-bg);
  border-color: var(--ag-cbs-btn-primary-bg);
}

.ag-cbs-check-row input[type="checkbox"]:checked::after {
  content: "";
  width: 8px;
  height: 4.5px;
  border-left: 1.7px solid var(--ag-cbs-btn-primary-fg);
  border-bottom: 1.7px solid var(--ag-cbs-btn-primary-fg);
  transform: rotate(-45deg) translate(0.5px, -0.5px);
}

.ag-cbs-check-row input[type="checkbox"]:focus-visible {
  outline: 2px solid var(--ag-cbs-sky);
  outline-offset: 2px;
}

.ag-cbs-check-main {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.ag-cbs-check-title {
  font-size: 12.5px;
  color: var(--ag-cbs-fg);
  line-height: 1.35;
}

.ag-cbs-check-hint {
  font-size: 11.5px;
  color: var(--ag-cbs-muted);
  line-height: 1.4;
}

.ag-cbs-field {
  display: flex;
  flex-direction: column;
  gap: 5px;
  min-width: 0;
}

.ag-cbs-field-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

@media (max-width: 560px) {
  .ag-cbs-field-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}

.ag-cbs-field-label-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.ag-cbs-field-label {
  font-size: 12px;
  color: var(--ag-cbs-fg-sub);
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.ag-cbs-input-wrap {
  position: relative;
  display: flex;
  align-items: center;
  width: 100%;
}

.ag-cbs-input {
  width: 100%;
  min-width: 0;
  height: 32px;
  padding: 0 10px;
  border-radius: 8px;
  border: 1px solid var(--ag-cbs-control-border);
  background: var(--ag-ns-bg-input, transparent);
  color: var(--ag-cbs-fg);
  font-family: inherit;
  font-size: 12.5px;
  box-sizing: border-box;
  outline: none;
  transition: border-color 140ms ease, box-shadow 140ms ease;
}

.ag-cbs-input.has-eye {
  padding-inline-end: 34px;
}

.ag-cbs-input:focus {
  outline: none;
  box-shadow: none;
  border-color: var(--ag-cbs-fg-sub);
}

.ag-cbs-eye-btn {
  position: absolute;
  inset-inline-end: 4px;
  width: 26px;
  height: 26px;
  padding: 0;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--ag-cbs-muted);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: color 130ms ease, background-color 130ms ease, transform 110ms ease;
}

.ag-cbs-eye-btn:hover {
  color: var(--ag-cbs-fg);
  background: var(--ag-cbs-inset);
}

.ag-cbs-eye-btn:active:not(:disabled) {
  transform: scale(0.97);
}

.ag-cbs-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.ag-cbs-btn {
  appearance: none;
  height: 31px;
  padding: 0 12px;
  border-radius: 999px;
  border: 1px solid var(--ag-cbs-control-border);
  background: var(--ag-ns-bg-btn, rgba(255, 255, 255, 0.05));
  color: var(--ag-cbs-fg);
  font-family: inherit;
  font-size: 12px;
  font-weight: 450;
  line-height: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  cursor: pointer;
  white-space: nowrap;
  outline: none;
  transition:
    background-color 130ms ease,
    border-color 130ms ease,
    color 130ms ease,
    transform 110ms ease;
}

.ag-cbs-btn:hover:not(:disabled) {
  background: var(--ag-ns-bg-btn-hover, rgba(255, 255, 255, 0.10));
  border-color: var(--ag-cbs-sky-border);
}

.ag-cbs-btn:active:not(:disabled) {
  transform: scale(0.97);
}

.ag-cbs-btn:focus-visible,
.ag-cbs-seg-btn:focus-visible,
.ag-cbs-collapse-btn:focus-visible {
  outline: 2px solid var(--ag-cbs-sky);
  outline-offset: 2px;
}

.ag-cbs-btn:disabled {
  opacity: 0.48;
  cursor: not-allowed;
}

.ag-cbs-btn.is-primary {
  background: var(--ag-cbs-btn-primary-bg);
  border-color: var(--ag-cbs-btn-primary-bg);
  color: var(--ag-cbs-btn-primary-fg);
}

.ag-cbs-btn.is-primary:hover:not(:disabled) {
  background: var(--ag-cbs-btn-primary-hover);
  border-color: var(--ag-cbs-btn-primary-hover);
}

.ag-cbs-btn.is-compact {
  height: 27px;
  padding: 0 10px;
  font-size: 11.5px;
}

.ag-cbs-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 8px;
  border-radius: 999px;
  border: 1px solid var(--ag-cbs-border);
  background: var(--ag-cbs-inset);
  color: var(--ag-cbs-fg-sub);
  font-size: 11px;
  line-height: 1.4;
  white-space: nowrap;
}

.ag-cbs-pill[hidden] {
  display: none !important;
}

.ag-cbs-pill.is-sky {
  color: var(--ag-cbs-sky);
  background: var(--ag-cbs-sky-bg);
  border-color: var(--ag-cbs-sky-border);
}

.ag-cbs-pill.is-ok {
  color: var(--ag-cbs-emerald);
  background: var(--ag-cbs-emerald-bg);
  border-color: var(--ag-cbs-emerald-border);
}

.ag-cbs-pill.is-warn {
  color: var(--ag-cbs-amber);
  background: var(--ag-cbs-amber-bg);
  border-color: var(--ag-cbs-amber-border);
}

/* 导入预览面板 */
.ag-cbs-preview-box {
  padding: 12px;
  border-radius: 10px;
  border: 1px solid var(--ag-cbs-sky-border);
  background: var(--ag-cbs-inset);
  display: flex;
  flex-direction: column;
  gap: 9px;
}

.ag-cbs-preview-box[hidden] {
  display: none !important;
}

.ag-cbs-preview-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.ag-cbs-preview-title {
  font-size: 12.5px;
  font-weight: 500;
  color: var(--ag-cbs-fg);
}

.ag-cbs-preview-meta {
  font-size: 11.5px;
  color: var(--ag-cbs-muted);
  font-variant-numeric: tabular-nums;
}

.ag-cbs-preview-tags {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.ag-cbs-preview-sections {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.ag-cbs-sec-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 9px;
  border-radius: 7px;
  border: 1px solid var(--ag-cbs-border);
  background: var(--ag-cbs-surface);
  color: var(--ag-cbs-fg-sub);
  font-size: 11.5px;
  font-variant-numeric: tabular-nums;
}

/* 三段式同步渠道胶囊切换 */
.ag-cbs-seg {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 4px;
  padding: 3px;
  border-radius: 10px;
  border: 1px solid var(--ag-cbs-border);
  background: var(--ag-cbs-seg-track);
}

@media (max-width: 580px) {
  .ag-cbs-seg {
    grid-template-columns: minmax(0, 1fr);
  }
}

.ag-cbs-seg-btn {
  appearance: none;
  min-height: 32px;
  padding: 5px 10px;
  border-radius: 8px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--ag-cbs-muted);
  font-family: inherit;
  font-size: 12px;
  font-weight: 450;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  cursor: pointer;
  text-align: center;
  line-height: 1.25;
  transition:
    background-color 140ms ease,
    border-color 140ms ease,
    color 140ms ease,
    transform 110ms ease;
}

.ag-cbs-seg-btn:hover:not(:disabled) {
  color: var(--ag-cbs-fg);
}

.ag-cbs-seg-btn:active:not(:disabled) {
  transform: scale(0.97);
}

.ag-cbs-seg-btn.is-active,
.ag-cbs-seg-btn[aria-selected="true"] {
  background: var(--ag-cbs-seg-active-bg);
  border-color: var(--ag-cbs-seg-active-border);
  color: var(--ag-cbs-seg-active-fg);
}

.ag-cbs-provider-pane {
  display: flex;
  flex-direction: column;
  gap: 9px;
  padding: 11px 12px;
  border-radius: 10px;
  border: 1px solid var(--ag-cbs-border);
  background: var(--ag-cbs-inset);
}

.ag-cbs-provider-pane[hidden] {
  display: none !important;
}

/* 自动同步单行开关 */
.ag-cbs-inline-switch-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 9px 11px;
  border-radius: 9px;
  border: 1px solid var(--ag-cbs-border);
  background: var(--ag-cbs-inset);
}

/* 最近同步时间状态栏 */
.ag-cbs-statusbar {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 11px;
  border-radius: 8px;
  border: 1px solid var(--ag-cbs-border);
  background: var(--ag-cbs-inset);
  font-size: 11.5px;
  color: var(--ag-cbs-muted);
  font-variant-numeric: tabular-nums;
  line-height: 1.45;
}

.ag-cbs-dot {
  width: 7px;
  height: 7px;
  border-radius: 999px;
  background: var(--ag-cbs-muted);
  flex-shrink: 0;
}

.ag-cbs-dot[data-tone="ok"] {
  background: var(--ag-cbs-emerald);
}

.ag-cbs-dot[data-tone="busy"] {
  background: var(--ag-cbs-sky);
}

.ag-cbs-dot[data-tone="error"] {
  background: var(--ag-cbs-danger);
}

/* 通用状态反馈条 */
.ag-cbs-feedback {
  padding: 8px 11px;
  border-radius: 8px;
  border: 1px solid var(--ag-cbs-border);
  background: var(--ag-cbs-inset);
  color: var(--ag-cbs-fg-sub);
  font-size: 12px;
  line-height: 1.45;
}

.ag-cbs-feedback[hidden] {
  display: none !important;
}

.ag-cbs-feedback[data-tone="ok"] {
  color: var(--ag-cbs-emerald);
  background: var(--ag-cbs-emerald-bg);
  border-color: var(--ag-cbs-emerald-border);
}

.ag-cbs-feedback[data-tone="busy"] {
  color: var(--ag-cbs-sky);
  background: var(--ag-cbs-sky-bg);
  border-color: var(--ag-cbs-sky-border);
}

.ag-cbs-feedback[data-tone="error"] {
  color: var(--ag-cbs-danger);
  background: var(--ag-cbs-danger-bg);
  border-color: var(--ag-cbs-danger-border);
}

/* 区块三：本地安全快照折叠区（零内嵌滚动条，自然撑开外层滚动区） */
.ag-cbs-collapse-btn {
  appearance: none;
  width: 100%;
  padding: 0;
  border: none;
  background: transparent;
  color: inherit;
  font-family: inherit;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  cursor: pointer;
  text-align: start;
  transition: transform 110ms ease;
}

.ag-cbs-collapse-btn:active {
  transform: scale(0.99);
}

.ag-cbs-collapse-right {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--ag-cbs-sky);
  font-size: 12px;
  flex-shrink: 0;
}

.ag-cbs-collapse-btn[aria-expanded="true"] .ag-cbs-chevron {
  transform: rotate(180deg);
}

.ag-cbs-chevron {
  transition: transform 160ms ease;
}

.ag-cbs-snap-body {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding-top: 4px;
  overflow: visible;
}

.ag-cbs-snap-body[hidden] {
  display: none !important;
}

.ag-cbs-snap-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  overflow: visible;
}

.ag-cbs-snap-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  padding: 8px 11px;
  border-radius: 9px;
  border: 1px solid var(--ag-cbs-border);
  background: var(--ag-cbs-inset);
}

.ag-cbs-snap-info {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.ag-cbs-snap-top {
  display: flex;
  align-items: center;
  gap: 7px;
  flex-wrap: wrap;
  font-size: 12px;
  color: var(--ag-cbs-fg);
}

.ag-cbs-snap-meta {
  font-size: 11px;
  color: var(--ag-cbs-muted);
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-variant-numeric: tabular-nums;
}

/* 区块四：手机端 Remote Control MCP 双开关 */
.ag-cbs-remote-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.ag-cbs-remote-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  padding: 10px 12px;
  border-radius: 10px;
  border: 1px solid var(--ag-cbs-border);
  background: var(--ag-cbs-inset);
  cursor: pointer;
  transition: border-color 130ms ease, background-color 130ms ease;
}

.ag-cbs-remote-row:hover {
  border-color: var(--ag-cbs-sky-border);
}

.ag-cbs-remote-row .ag-ns-switch:active:not(:disabled) {
  transform: scale(0.97);
}

.ag-ns-page[dir="rtl"] .ag-cbs-input {
  direction: ltr;
  unicode-bidi: isolate;
}

@media (prefers-reduced-motion: reduce) {
  #ag-ns-sec-config-sync * {
    transition: none !important;
  }
}
`.trim();
  }

  function buildConfigBackupSyncCardHtml(opts = {}) {
    const tFn = resolveGlobalTranslator(opts.t);
    const tx = (k, p) => escapeHtml(tr(tFn, k, p));

    return `
  <div id="ag-ns-sec-config-sync" class="ag-ns-group" data-section-id="settings-config-sync-card" data-ag-ns-subpage="updates" data-ag-ns-flat-tab="about" hidden>
    <h2 class="ag-ns-group-title" data-i18n="cfgSync.secTitle">${tx('cfgSync.secTitle')}</h2>
    <div class="ag-ns-card ag-cbs-card">
      <!-- 区块一：一键备份导出与导入 -->
      <div id="ag-cbs-block-backup" class="ag-cbs-block">
        <div class="ag-cbs-block-head">
          <div class="ag-cbs-block-title-wrap">
            <span class="ag-cbs-block-icon">${SVG_ICONS.archive}</span>
            <div>
              <div class="ag-cbs-block-title" data-i18n="cfgSync.blockBackupTitle">${tx('cfgSync.blockBackupTitle')}</div>
              <div class="ag-cbs-block-desc" data-i18n="cfgSync.blockBackupDesc">${tx('cfgSync.blockBackupDesc')}</div>
            </div>
          </div>
        </div>

        <label class="ag-cbs-check-row" for="ag-cbs-chk-include-creds">
          <input type="checkbox" id="ag-cbs-chk-include-creds" />
          <span class="ag-cbs-check-main">
            <span class="ag-cbs-check-title" data-i18n="cfgSync.includeCredsLabel">${tx('cfgSync.includeCredsLabel')}</span>
            <span class="ag-cbs-check-hint" data-i18n="cfgSync.includeCredsHint">${tx('cfgSync.includeCredsHint')}</span>
          </span>
        </label>

        <div class="ag-cbs-field">
          <div class="ag-cbs-field-label-row">
            <label class="ag-cbs-field-label" for="ag-cbs-inp-passphrase">
              ${SVG_ICONS.lock}
              <span data-i18n="cfgSync.passphraseLabel">${tx('cfgSync.passphraseLabel')}</span>
            </label>
            <span id="ag-cbs-passphrase-saved-badge" class="ag-cbs-pill is-ok" data-i18n="cfgSync.passphraseSavedBadge" hidden>${tx('cfgSync.passphraseSavedBadge')}</span>
          </div>
          <div class="ag-cbs-input-wrap">
            <input
              type="password"
              id="ag-cbs-inp-passphrase"
              class="ag-cbs-input has-eye"
              autocomplete="new-password"
              spellcheck="false"
              data-i18n-placeholder="cfgSync.passphrasePlaceholder"
              placeholder="${tx('cfgSync.passphrasePlaceholder')}"
            />
            <button
              type="button"
              id="ag-cbs-btn-toggle-passphrase"
              class="ag-cbs-eye-btn"
              aria-pressed="false"
              data-i18n-aria="cfgSync.togglePassphraseAria"
              data-i18n-title="cfgSync.togglePassphraseAria"
              aria-label="${tx('cfgSync.togglePassphraseAria')}"
              title="${tx('cfgSync.togglePassphraseAria')}"
            >
              <span class="ag-cbs-eye-open">${SVG_ICONS.eye}</span>
              <span class="ag-cbs-eye-closed" hidden>${SVG_ICONS.eyeOff}</span>
            </button>
          </div>
        </div>

        <div class="ag-cbs-actions">
          <button type="button" id="ag-cbs-btn-export" class="ag-cbs-btn is-primary">
            ${SVG_ICONS.download}
            <span data-i18n="cfgSync.btnExportFile">${tx('cfgSync.btnExportFile')}</span>
          </button>
          <button type="button" id="ag-cbs-btn-copy-json" class="ag-cbs-btn">
            ${SVG_ICONS.copy}
            <span data-i18n="cfgSync.btnCopyJson">${tx('cfgSync.btnCopyJson')}</span>
          </button>
          <button type="button" id="ag-cbs-btn-pick-import" class="ag-cbs-btn">
            ${SVG_ICONS.upload}
            <span data-i18n="cfgSync.btnPickImport">${tx('cfgSync.btnPickImport')}</span>
          </button>
          <input type="file" id="ag-cbs-import-file" accept=".json,application/json" hidden />
        </div>

        <div id="ag-cbs-import-preview" class="ag-cbs-preview-box" hidden>
          <div class="ag-cbs-preview-head">
            <span class="ag-cbs-preview-title" data-i18n="cfgSync.previewTitle">${tx('cfgSync.previewTitle')}</span>
            <span id="ag-cbs-preview-meta" class="ag-cbs-preview-meta"></span>
          </div>
          <div id="ag-cbs-preview-tags" class="ag-cbs-preview-tags"></div>
          <div id="ag-cbs-preview-sections" class="ag-cbs-preview-sections"></div>
          <div class="ag-cbs-actions">
            <button type="button" id="ag-cbs-btn-confirm-import" class="ag-cbs-btn is-primary">
              ${SVG_ICONS.check}
              <span data-i18n="cfgSync.btnConfirmImport">${tx('cfgSync.btnConfirmImport')}</span>
            </button>
            <button type="button" id="ag-cbs-btn-reparse-preview" class="ag-cbs-btn">
              ${SVG_ICONS.sync}
              <span data-i18n="cfgSync.previewReparseBtn">${tx('cfgSync.previewReparseBtn')}</span>
            </button>
            <button type="button" id="ag-cbs-btn-cancel-import" class="ag-cbs-btn">
              <span data-i18n="cfgSync.btnCancelImport">${tx('cfgSync.btnCancelImport')}</span>
            </button>
          </div>
        </div>

        <div id="ag-cbs-backup-feedback" class="ag-cbs-feedback" role="status" aria-live="polite" hidden></div>
      </div>

      <!-- 区块二：跨设备云同步 -->
      <div id="ag-cbs-block-sync" class="ag-cbs-block">
        <div class="ag-cbs-block-head">
          <div class="ag-cbs-block-title-wrap">
            <span class="ag-cbs-block-icon">${SVG_ICONS.cloud}</span>
            <div>
              <div class="ag-cbs-block-title" data-i18n="cfgSync.blockSyncTitle">${tx('cfgSync.blockSyncTitle')}</div>
              <div class="ag-cbs-block-desc" data-i18n="cfgSync.blockSyncDesc">${tx('cfgSync.blockSyncDesc')}</div>
            </div>
          </div>
        </div>

        <div
          id="ag-cbs-provider-tabs"
          class="ag-cbs-seg"
          role="tablist"
          data-i18n-aria="cfgSync.providerAria"
          aria-label="${tx('cfgSync.providerAria')}"
        >
          <button type="button" id="ag-cbs-tab-folder" class="ag-cbs-seg-btn is-active" role="tab" aria-selected="true" tabindex="0" data-cbs-provider="folder">
            ${SVG_ICONS.folder}
            <span data-i18n="cfgSync.providerFolder">${tx('cfgSync.providerFolder')}</span>
          </button>
          <button type="button" id="ag-cbs-tab-gist" class="ag-cbs-seg-btn" role="tab" aria-selected="false" tabindex="-1" data-cbs-provider="gist">
            ${SVG_ICONS.gist}
            <span data-i18n="cfgSync.providerGist">${tx('cfgSync.providerGist')}</span>
          </button>
          <button type="button" id="ag-cbs-tab-webdav" class="ag-cbs-seg-btn" role="tab" aria-selected="false" tabindex="-1" data-cbs-provider="webdav">
            ${SVG_ICONS.server}
            <span data-i18n="cfgSync.providerWebdav">${tx('cfgSync.providerWebdav')}</span>
          </button>
        </div>

        <!-- 渠道 1：本地云盘目录 -->
        <div id="ag-cbs-pane-folder" class="ag-cbs-provider-pane" data-cbs-pane="folder">
          <div class="ag-cbs-field">
            <label class="ag-cbs-field-label" for="ag-cbs-inp-folder-path" data-i18n="cfgSync.folderPathLabel">${tx('cfgSync.folderPathLabel')}</label>
            <input
              type="text"
              id="ag-cbs-inp-folder-path"
              class="ag-cbs-input"
              autocomplete="off"
              spellcheck="false"
              data-i18n-placeholder="cfgSync.folderPathPlaceholder"
              placeholder="${tx('cfgSync.folderPathPlaceholder')}"
            />
          </div>
        </div>

        <!-- 渠道 2：GitHub 私有 Gist -->
        <div id="ag-cbs-pane-gist" class="ag-cbs-provider-pane" data-cbs-pane="gist" hidden>
          <div class="ag-cbs-field">
            <label class="ag-cbs-field-label" for="ag-cbs-inp-gist-id" data-i18n="cfgSync.gistIdLabel">${tx('cfgSync.gistIdLabel')}</label>
            <input
              type="text"
              id="ag-cbs-inp-gist-id"
              class="ag-cbs-input"
              autocomplete="off"
              spellcheck="false"
              data-i18n-placeholder="cfgSync.gistIdPlaceholder"
              placeholder="${tx('cfgSync.gistIdPlaceholder')}"
            />
          </div>
          <div class="ag-cbs-field">
            <div class="ag-cbs-field-label-row">
              <label class="ag-cbs-field-label" for="ag-cbs-inp-gist-token" data-i18n="cfgSync.gistTokenLabel">${tx('cfgSync.gistTokenLabel')}</label>
              <span id="ag-cbs-gist-reuse-badge" class="ag-cbs-pill is-sky" data-i18n="cfgSync.gistReuseBadge" hidden>${tx('cfgSync.gistReuseBadge')}</span>
            </div>
            <input
              type="password"
              id="ag-cbs-inp-gist-token"
              class="ag-cbs-input"
              autocomplete="new-password"
              spellcheck="false"
              data-i18n-placeholder="cfgSync.gistTokenPlaceholder"
              placeholder="${tx('cfgSync.gistTokenPlaceholder')}"
            />
          </div>
        </div>

        <!-- 渠道 3：WebDAV -->
        <div id="ag-cbs-pane-webdav" class="ag-cbs-provider-pane" data-cbs-pane="webdav" hidden>
          <div class="ag-cbs-field">
            <label class="ag-cbs-field-label" for="ag-cbs-inp-webdav-url" data-i18n="cfgSync.webdavUrlLabel">${tx('cfgSync.webdavUrlLabel')}</label>
            <input
              type="url"
              id="ag-cbs-inp-webdav-url"
              class="ag-cbs-input"
              autocomplete="off"
              spellcheck="false"
              data-i18n-placeholder="cfgSync.webdavUrlPlaceholder"
              placeholder="${tx('cfgSync.webdavUrlPlaceholder')}"
            />
          </div>
          <div class="ag-cbs-field-grid">
            <div class="ag-cbs-field">
              <label class="ag-cbs-field-label" for="ag-cbs-inp-webdav-user" data-i18n="cfgSync.webdavUserLabel">${tx('cfgSync.webdavUserLabel')}</label>
              <input
                type="text"
                id="ag-cbs-inp-webdav-user"
                class="ag-cbs-input"
                autocomplete="username"
                spellcheck="false"
                data-i18n-placeholder="cfgSync.webdavUserPlaceholder"
                placeholder="${tx('cfgSync.webdavUserPlaceholder')}"
              />
            </div>
            <div class="ag-cbs-field">
              <label class="ag-cbs-field-label" for="ag-cbs-inp-webdav-pass" data-i18n="cfgSync.webdavPassLabel">${tx('cfgSync.webdavPassLabel')}</label>
              <input
                type="password"
                id="ag-cbs-inp-webdav-pass"
                class="ag-cbs-input"
                autocomplete="new-password"
                spellcheck="false"
                data-i18n-placeholder="cfgSync.webdavPassPlaceholder"
                placeholder="${tx('cfgSync.webdavPassPlaceholder')}"
              />
            </div>
          </div>
        </div>

        <div id="ag-cbs-row-auto-sync" class="ag-cbs-inline-switch-row">
          <div class="ag-ns-row-text">
            <div id="ag-cbs-title-autoSync" class="ag-ns-row-title" data-i18n="cfgSync.autoSyncTitle">${tx('cfgSync.autoSyncTitle')}</div>
            <div id="ag-cbs-desc-autoSync" class="ag-ns-row-desc" data-i18n="cfgSync.autoSyncDesc">${tx('cfgSync.autoSyncDesc')}</div>
          </div>
          <button
            type="button"
            id="ag-cbs-sw-auto-sync"
            class="ag-ns-switch"
            role="switch"
            aria-checked="false"
            aria-labelledby="ag-cbs-title-autoSync"
            aria-describedby="ag-cbs-desc-autoSync"
          ></button>
        </div>

        <div class="ag-cbs-actions">
          <button type="button" id="ag-cbs-btn-save-sync" class="ag-cbs-btn is-primary">
            ${SVG_ICONS.save}
            <span data-i18n="cfgSync.btnSaveSync">${tx('cfgSync.btnSaveSync')}</span>
          </button>
          <button type="button" id="ag-cbs-btn-test-sync" class="ag-cbs-btn">
            ${SVG_ICONS.plug}
            <span data-i18n="cfgSync.btnTestSync">${tx('cfgSync.btnTestSync')}</span>
          </button>
          <button type="button" id="ag-cbs-btn-push-sync" class="ag-cbs-btn">
            ${SVG_ICONS.upload}
            <span data-i18n="cfgSync.btnPushSync">${tx('cfgSync.btnPushSync')}</span>
          </button>
          <button type="button" id="ag-cbs-btn-pull-sync" class="ag-cbs-btn">
            ${SVG_ICONS.download}
            <span data-i18n="cfgSync.btnPullSync">${tx('cfgSync.btnPullSync')}</span>
          </button>
        </div>

        <div id="ag-cbs-sync-statusbar" class="ag-cbs-statusbar">
          <span id="ag-cbs-sync-dot" class="ag-cbs-dot" data-tone="idle"></span>
          <span id="ag-cbs-sync-status-text">${tx('cfgSync.statusIdle')}</span>
        </div>

        <div id="ag-cbs-sync-feedback" class="ag-cbs-feedback" role="status" aria-live="polite" hidden></div>
      </div>

      <!-- 区块三：本地安全快照回滚（默认紧凑折叠） -->
      <div id="ag-cbs-block-snapshots" class="ag-cbs-block">
        <button
          type="button"
          id="ag-cbs-btn-toggle-snapshots"
          class="ag-cbs-collapse-btn"
          aria-expanded="false"
          aria-controls="ag-cbs-snapshots-body"
        >
          <span class="ag-cbs-block-title-wrap">
            <span class="ag-cbs-block-icon">${SVG_ICONS.history}</span>
            <span>
              <span class="ag-cbs-block-title" data-i18n="cfgSync.blockSnapTitle">${tx('cfgSync.blockSnapTitle')}</span>
              <span class="ag-cbs-block-desc" style="display:block;" data-i18n="cfgSync.blockSnapDesc">${tx('cfgSync.blockSnapDesc')}</span>
            </span>
          </span>
          <span class="ag-cbs-collapse-right">
            <span id="ag-cbs-snap-toggle-label">${tx('cfgSync.snapExpand', { count: 0 })}</span>
            ${SVG_ICONS.chevron}
          </span>
        </button>

        <div id="ag-cbs-snapshots-body" class="ag-cbs-snap-body" hidden>
          <div class="ag-cbs-actions">
            <button type="button" id="ag-cbs-btn-refresh-snapshots" data-cbs-action="refresh" data-ag-refresh-spin="true" class="ag-cbs-btn is-compact">
              ${SVG_ICONS.sync}
              <span data-i18n="cfgSync.snapRefreshBtn">${tx('cfgSync.snapRefreshBtn')}</span>
            </button>
          </div>
          <div id="ag-cbs-snapshots-list" class="ag-cbs-snap-list"></div>
          <div id="ag-cbs-snapshots-feedback" class="ag-cbs-feedback" role="status" aria-live="polite" hidden></div>
        </div>
      </div>

      <!-- 区块四：手机端 Remote Control 多账号 MCP 联动 (#242) -->
      <div id="ag-cbs-remote-mcp-card" class="ag-cbs-block">
        <div class="ag-cbs-block-head">
          <div class="ag-cbs-block-title-wrap">
            <span class="ag-cbs-block-icon">${SVG_ICONS.smartphone}</span>
            <div>
              <div class="ag-cbs-block-title" data-i18n="remoteMcp.secTitle">${tx('remoteMcp.secTitle')}</div>
              <div class="ag-cbs-block-desc" data-i18n="remoteMcp.secDesc">${tx('remoteMcp.secDesc')}</div>
            </div>
          </div>
        </div>

        <div class="ag-cbs-remote-list">
          <div id="ag-cbs-row-remote-mcp-read" class="ag-cbs-remote-row">
            <div class="ag-ns-row-text">
              <div id="ag-cbs-title-remoteControlMcpEnabled" class="ag-ns-row-title" data-i18n="remoteMcp.readToggleTitle">${tx('remoteMcp.readToggleTitle')}</div>
              <div id="ag-cbs-desc-remoteControlMcpEnabled" class="ag-ns-row-desc" data-i18n="remoteMcp.readToggleDesc">${tx('remoteMcp.readToggleDesc')}</div>
            </div>
            <button
              type="button"
              id="ag-cbs-sw-remoteControlMcpEnabled"
              class="ag-ns-switch"
              role="switch"
              aria-checked="false"
              aria-labelledby="ag-cbs-title-remoteControlMcpEnabled"
              aria-describedby="ag-cbs-desc-remoteControlMcpEnabled"
            ></button>
          </div>

          <div id="ag-cbs-row-remote-mcp-switch" class="ag-cbs-remote-row">
            <div class="ag-ns-row-text">
              <div id="ag-cbs-title-remoteControlAllowSwitch" class="ag-ns-row-title" data-i18n="remoteMcp.switchToggleTitle">${tx('remoteMcp.switchToggleTitle')}</div>
              <div id="ag-cbs-desc-remoteControlAllowSwitch" class="ag-ns-row-desc" data-i18n="remoteMcp.switchToggleDesc">${tx('remoteMcp.switchToggleDesc')}</div>
            </div>
            <button
              type="button"
              id="ag-cbs-sw-remoteControlAllowSwitch"
              class="ag-ns-switch"
              role="switch"
              aria-checked="false"
              aria-labelledby="ag-cbs-title-remoteControlAllowSwitch"
              aria-describedby="ag-cbs-desc-remoteControlAllowSwitch"
            ></button>
          </div>
        </div>

        <div id="ag-cbs-remote-mcp-feedback" class="ag-cbs-feedback" role="status" aria-live="polite" hidden></div>
      </div>
    </div>
  </div>`.trim();
  }

  function initConfigBackupSyncSettings(root, callbacks = {}) {
    if (!root) return null;
    const section = byId(root, 'ag-ns-sec-config-sync');
    if (!section) return null;
    if (section.__agCbsBound && section.__agCbsCtrl) {
      if (typeof callbacks.t === 'function') section.__agCbsCtrl.setTranslator(callbacks.t);
      return section.__agCbsCtrl;
    }
    section.__agCbsBound = true;

    const transport = createConfigBackupSyncTransport(callbacks);
    let currentT = resolveGlobalTranslator(callbacks.t);
    let currentLocale = String(callbacks.lang || 'zh-CN');
    let disposed = false;

    const state = {
      busy: false,
      provider: 'folder',
      autoSync: false,
      includeCredentials: false,
      hasEncryptionPassphrase: false,
      hasGistToken: false,
      maskedGistToken: '',
      canReuseCommunityGithubToken: false,
      hasWebdavPassword: false,
      syncDirty: false,
      syncState: {
        lastPushAt: null,
        lastPullAt: null,
        lastError: null,
        remoteUpdatedAt: null
      },
      pendingImportBundle: null,
      pendingImportPreview: null,
      snapshotsExpanded: false,
      snapshotsLoaded: false,
      snapshots: [],
      remoteControlMcpEnabled: false,
      remoteControlAllowSwitch: false,
      remoteMcpLocalOverride: {
        remoteControlMcpEnabled: null,
        remoteControlAllowSwitch: null
      },
      remoteMcpInFlight: {
        remoteControlMcpEnabled: false,
        remoteControlAllowSwitch: false
      },
      lastFeedback: {
        backup: null,
        sync: null,
        snapshots: null,
        remoteMcp: null
      }
    };

    const getDoc = () => section.ownerDocument || callbacks.document || (typeof document !== 'undefined' ? document : null);
    const getWin = () => {
      const d = getDoc();
      return (d && d.defaultView) || callbacks.window || (typeof window !== 'undefined' ? window : null);
    };
    const msg = (k, p) => tr(currentT, k, p);

    const resolveErrorMessage = (resOrErr) => {
      const code = resOrErr && typeof resOrErr === 'object' ? (resOrErr.code || resOrErr.error) : '';
      if (code === 'BRIDGE_UNAVAILABLE' || code === 'LIVE_BRIDGE_UNAVAILABLE') {
        return msg('cfgSync.err.bridgeUnavailable');
      }
      const raw = resOrErr && typeof resOrErr === 'object'
        ? String(resOrErr.error || resOrErr.message || '')
        : String(resOrErr || '');
      return msg('cfgSync.err.requestFailed', { reason: raw || 'unknown' });
    };

    const setFeedback = (boxId, stateKey, tone, textOrSpec) => {
      const box = byId(root, boxId);
      if (!textOrSpec) {
        state.lastFeedback[stateKey] = null;
        if (box) {
          box.textContent = '';
          box.hidden = true;
          box.removeAttribute?.('data-tone');
        }
        return;
      }
      const spec = typeof textOrSpec === 'string'
        ? { text: textOrSpec, tone }
        : { key: textOrSpec.key, params: textOrSpec.params || null, tone };
      state.lastFeedback[stateKey] = spec;
      if (box) {
        box.textContent = spec.key ? msg(spec.key, spec.params) : String(spec.text || '');
        box.setAttribute?.('data-tone', tone || 'idle');
        box.hidden = false;
      }
    };

    const emitSettingsRefresh = (detail) => {
      if (typeof callbacks.onSettingsImported === 'function') {
        try { callbacks.onSettingsImported(detail); } catch { }
      }
      if (typeof callbacks.onRefreshSettings === 'function') {
        try { callbacks.onRefreshSettings(detail); } catch { }
      }
      const win = getWin();
      if (win && typeof win.dispatchEvent === 'function') {
        try {
          const CEvt = typeof win.CustomEvent === 'function'
            ? win.CustomEvent
            : (typeof CustomEvent === 'function' ? CustomEvent : null);
          const ev = CEvt
            ? new CEvt('ag:config-backup-imported', { detail: detail || {} })
            : { type: 'ag:config-backup-imported', detail: detail || {} };
          win.dispatchEvent(ev);
        } catch { }
      }
    };

    const setSwitchDom = (swEl, checked) => {
      if (!swEl) return;
      const isOn = Boolean(checked);
      swEl.classList?.toggle?.('is-on', isOn);
      swEl.setAttribute?.('aria-checked', isOn ? 'true' : 'false');
    };

    const isImportPassphraseLocked = (prev) => {
      if (!prev || typeof prev !== 'object') return false;
      const unlocked = Boolean(prev.passphraseUnlocked || prev.unlocked);
      return Boolean(prev.requiresPassphrase && !unlocked);
    };

    const syncConfirmImportBtnState = () => {
      const confirmBtn = byId(root, 'ag-cbs-btn-confirm-import');
      if (!confirmBtn) return;
      const locked = isImportPassphraseLocked(state.pendingImportPreview);
      const disabled = Boolean(state.busy || locked);
      confirmBtn.disabled = disabled;
      confirmBtn.setAttribute?.('aria-disabled', disabled ? 'true' : 'false');
    };

    const setBusy = (nextBusy) => {
      state.busy = Boolean(nextBusy);
      const ids = [
        'ag-cbs-btn-export',
        'ag-cbs-btn-copy-json',
        'ag-cbs-btn-pick-import',
        'ag-cbs-btn-confirm-import',
        'ag-cbs-btn-reparse-preview',
        'ag-cbs-btn-save-sync',
        'ag-cbs-btn-test-sync',
        'ag-cbs-btn-push-sync',
        'ag-cbs-btn-pull-sync',
        'ag-cbs-btn-refresh-snapshots'
      ];
      for (const id of ids) {
        const btn = byId(root, id);
        if (!btn) continue;
        btn.disabled = state.busy;
        btn.setAttribute?.('aria-busy', state.busy ? 'true' : 'false');
      }
      syncConfirmImportBtnState();
      const restoreBtns = section.querySelectorAll ? section.querySelectorAll('[data-snapshot-restore]') : [];
      for (const rb of restoreBtns) {
        rb.disabled = state.busy;
      }
    };

    const applyProviderTabs = (provider) => {
      const next = normalizeProvider(provider);
      state.provider = next;
      const tabs = section.querySelectorAll ? section.querySelectorAll('[data-cbs-provider]') : [];
      for (const tab of tabs) {
        const active = tab.getAttribute?.('data-cbs-provider') === next;
        tab.classList?.toggle?.('is-active', active);
        tab.setAttribute?.('aria-selected', active ? 'true' : 'false');
        tab.tabIndex = active ? 0 : -1;
        tab.setAttribute?.('tabindex', active ? '0' : '-1');
      }
      const panes = section.querySelectorAll ? section.querySelectorAll('[data-cbs-pane]') : [];
      for (const pane of panes) {
        const active = pane.getAttribute?.('data-cbs-pane') === next;
        pane.hidden = !active;
      }
    };

    const renderSyncStatusBar = () => {
      const dot = byId(root, 'ag-cbs-sync-dot');
      const txtEl = byId(root, 'ag-cbs-sync-status-text');
      const st = state.syncState || {};
      const parts = [];
      if (st.lastPushAt) {
        parts.push(msg('cfgSync.statusLastPush', { time: formatTimestamp(st.lastPushAt, currentLocale) }));
      }
      if (st.lastPullAt) {
        parts.push(msg('cfgSync.statusLastPull', { time: formatTimestamp(st.lastPullAt, currentLocale) }));
      }
      if (st.remoteUpdatedAt) {
        parts.push(msg('cfgSync.statusRemoteUpdated', { time: formatTimestamp(st.remoteUpdatedAt, currentLocale) }));
      }
      if (st.lastError) {
        parts.push(msg('cfgSync.statusError', { err: String(st.lastError) }));
      }
      const tone = state.busy
        ? 'busy'
        : (st.lastError ? 'error' : (st.lastPushAt || st.lastPullAt || st.remoteUpdatedAt ? 'ok' : 'idle'));
      if (dot) dot.setAttribute?.('data-tone', tone);
      if (txtEl) {
        txtEl.textContent = parts.length > 0 ? parts.join(' · ') : msg('cfgSync.statusIdle');
      }
    };

    const syncCredentialPlaceholders = () => {
      const gistTokInp = byId(root, 'ag-cbs-inp-gist-token');
      if (gistTokInp) {
        const ph = state.hasGistToken && state.maskedGistToken
          ? msg('cfgSync.gistTokenSavedPlaceholder', { masked: state.maskedGistToken })
          : msg('cfgSync.gistTokenPlaceholder');
        gistTokInp.setAttribute?.('placeholder', ph);
        gistTokInp.placeholder = ph;
      }
      const webdavPassInp = byId(root, 'ag-cbs-inp-webdav-pass');
      if (webdavPassInp) {
        const ph = state.hasWebdavPassword
          ? msg('cfgSync.webdavPassSavedPlaceholder')
          : msg('cfgSync.webdavPassPlaceholder');
        webdavPassInp.setAttribute?.('placeholder', ph);
        webdavPassInp.placeholder = ph;
      }
      const reuseBadge = byId(root, 'ag-cbs-gist-reuse-badge');
      if (reuseBadge) reuseBadge.hidden = !state.canReuseCommunityGithubToken;
      const passSavedBadge = byId(root, 'ag-cbs-passphrase-saved-badge');
      if (passSavedBadge) passSavedBadge.hidden = !state.hasEncryptionPassphrase;
    };

    const renderImportPreview = () => {
      const box = byId(root, 'ag-cbs-import-preview');
      if (!box) return;
      if (!state.pendingImportPreview) {
        box.hidden = true;
        return;
      }
      box.hidden = false;
      const prev = state.pendingImportPreview;
      const meta = prev.meta && typeof prev.meta === 'object' ? prev.meta : {};
      const metaEl = byId(root, 'ag-cbs-preview-meta');
      if (metaEl) {
        const ver = String(meta.appVersion || meta.version || '--');
        const ts = formatTimestamp(meta.exportedAt || meta.createdAt || meta.timestamp, currentLocale);
        metaEl.textContent = msg('cfgSync.previewMeta', { version: ver, time: ts });
      }
      const tagsEl = byId(root, 'ag-cbs-preview-tags');
      const doc = getDoc();
      if (tagsEl && doc) {
        const nodes = [];
        const encPill = doc.createElement('span');
        const isEnc = Boolean(meta.encrypted || prev.encrypted);
        encPill.className = 'ag-cbs-pill ' + (isEnc ? 'is-ok' : 'is-sky');
        encPill.textContent = msg(isEnc ? 'cfgSync.previewEncryptedTag' : 'cfgSync.previewPlainTag');
        nodes.push(encPill);

        const credPill = doc.createElement('span');
        const hasCred = Boolean(meta.includesCredentials || meta.includeCredentials || meta.hasCredentials);
        credPill.className = 'ag-cbs-pill ' + (hasCred ? 'is-warn' : '');
        credPill.textContent = msg(hasCred ? 'cfgSync.previewCredsIncluded' : 'cfgSync.previewCredsExcluded');
        nodes.push(credPill);

        if (typeof tagsEl.replaceChildren === 'function') tagsEl.replaceChildren(...nodes);
        else {
          tagsEl.innerHTML = '';
          nodes.forEach((n) => tagsEl.appendChild(n));
        }
      }

      const secEl = byId(root, 'ag-cbs-preview-sections');
      if (secEl && doc) {
        const items = normalizeSectionsSummary(prev.sectionsSummary);
        const chips = items.filter((it) => it.included !== false).map((it) => {
          const chip = doc.createElement('span');
          chip.className = 'ag-cbs-sec-chip';
          const i18nKey = SECTION_I18N_MAP[it.key];
          const label = i18nKey ? msg(i18nKey) : it.key;
          const tail = it.count !== null ? (' · ' + msg('cfgSync.previewItemCount', { count: it.count })) : '';
          chip.textContent = label + tail;
          return chip;
        });
        if (typeof secEl.replaceChildren === 'function') secEl.replaceChildren(...chips);
        else {
          secEl.innerHTML = '';
          chips.forEach((c) => secEl.appendChild(c));
        }
      }

      syncConfirmImportBtnState();
    };

    const renderSnapshotToggleLabel = () => {
      const lbl = byId(root, 'ag-cbs-snap-toggle-label');
      const btn = byId(root, 'ag-cbs-btn-toggle-snapshots');
      const body = byId(root, 'ag-cbs-snapshots-body');
      if (btn) btn.setAttribute?.('aria-expanded', state.snapshotsExpanded ? 'true' : 'false');
      if (body) body.hidden = !state.snapshotsExpanded;
      if (lbl) {
        lbl.textContent = state.snapshotsExpanded
          ? msg('cfgSync.snapCollapse')
          : msg('cfgSync.snapExpand', { count: Math.min(state.snapshots.length, MAX_VISIBLE_SNAPSHOTS) });
      }
    };

    const renderSnapshotsList = () => {
      renderSnapshotToggleLabel();
      const listEl = byId(root, 'ag-cbs-snapshots-list');
      const doc = getDoc();
      if (!listEl || !doc) return;
      const visible = state.snapshots.slice(0, MAX_VISIBLE_SNAPSHOTS);
      if (visible.length === 0) {
        const empty = doc.createElement('div');
        empty.className = 'ag-cbs-block-desc';
        empty.textContent = msg('cfgSync.snapEmpty');
        if (typeof listEl.replaceChildren === 'function') listEl.replaceChildren(empty);
        else {
          listEl.innerHTML = '';
          listEl.appendChild(empty);
        }
        return;
      }
      const existingMap = new Map();
      const existingItems = listEl.querySelectorAll ? Array.from(listEl.querySelectorAll('.ag-cbs-snap-item[data-snapshot-id]')) : [];
      for (const item of existingItems) {
        const sid = item.getAttribute?.('data-snapshot-id');
        if (sid) existingMap.set(sid, item);
      }
      const rows = visible.map((snap) => {
        const sid = String(snap.id || '');
        const reasonKey = SNAPSHOT_REASON_I18N_MAP[String(snap.reason || '').toLowerCase()] || 'cfgSync.snapReasonImport';
        const reasonText = msg(reasonKey);
        const verText = snap.appVersion ? ('v' + String(snap.appVersion).replace(/^v/i, '')) : '';
        const metaText = [
          formatTimestamp(snap.createdAt, currentLocale),
          formatBytesCompact(snap.sizeBytes),
          sid
        ].filter(Boolean).join(' · ');
        const restoreText = msg('cfgSync.snapRestoreBtn');

        const reused = sid && existingMap.get(sid);
        if (reused) {
          existingMap.delete(sid);
          const topSpan = reused.querySelector?.('.ag-cbs-snap-top > span');
          if (topSpan && topSpan.textContent !== reasonText) topSpan.textContent = reasonText;
          const verPill = reused.querySelector?.('.ag-cbs-pill');
          if (verPill && verText && verPill.textContent !== verText) verPill.textContent = verText;
          const metaEl = reused.querySelector?.('.ag-cbs-snap-meta');
          if (metaEl && metaEl.textContent !== metaText) metaEl.textContent = metaText;
          const btnEl = reused.querySelector?.('[data-snapshot-restore]');
          if (btnEl) {
            btnEl.disabled = state.busy;
            if (btnEl.textContent !== restoreText) btnEl.textContent = restoreText;
          }
          return reused;
        }

        const row = doc.createElement('div');
        row.className = 'ag-cbs-snap-item';
        row.setAttribute('data-snapshot-id', sid);

        const info = doc.createElement('div');
        info.className = 'ag-cbs-snap-info';

        const top = doc.createElement('div');
        top.className = 'ag-cbs-snap-top';
        const reasonSpan = doc.createElement('span');
        reasonSpan.textContent = reasonText;
        top.appendChild(reasonSpan);

        if (verText) {
          const verPill = doc.createElement('span');
          verPill.className = 'ag-cbs-pill';
          verPill.textContent = verText;
          top.appendChild(verPill);
        }

        const meta = doc.createElement('div');
        meta.className = 'ag-cbs-snap-meta';
        meta.textContent = metaText;

        info.appendChild(top);
        info.appendChild(meta);

        const restoreBtn = doc.createElement('button');
        restoreBtn.type = 'button';
        restoreBtn.className = 'ag-cbs-btn is-compact';
        restoreBtn.disabled = state.busy;
        restoreBtn.setAttribute('data-snapshot-restore', sid);
        restoreBtn.textContent = restoreText;
        restoreBtn.addEventListener('click', () => {
          void handleRestoreSnapshot(sid);
        });

        row.appendChild(info);
        row.appendChild(restoreBtn);
        return row;
      });
      const canPatchInPlace = existingItems.length === rows.length
        && rows.every((r, idx) => existingItems[idx] === r);
      if (!canPatchInPlace) {
        if (typeof listEl.replaceChildren === 'function') listEl.replaceChildren(...rows);
        else {
          listEl.innerHTML = '';
          rows.forEach((r) => listEl.appendChild(r));
        }
      }
    };

    const applyStaticTranslationsLocally = () => {
      const textNodes = section.querySelectorAll ? section.querySelectorAll('[data-i18n]') : [];
      for (const el of textNodes) {
        const key = el.getAttribute?.('data-i18n');
        if (key) el.textContent = msg(key);
      }
      const phNodes = section.querySelectorAll ? section.querySelectorAll('[data-i18n-placeholder]') : [];
      for (const el of phNodes) {
        const key = el.getAttribute?.('data-i18n-placeholder');
        if (key) {
          const val = msg(key);
          el.setAttribute?.('placeholder', val);
          el.placeholder = val;
        }
      }
      const ariaNodes = section.querySelectorAll ? section.querySelectorAll('[data-i18n-aria]') : [];
      for (const el of ariaNodes) {
        const key = el.getAttribute?.('data-i18n-aria');
        if (key) el.setAttribute?.('aria-label', msg(key));
      }
      const titleNodes = section.querySelectorAll ? section.querySelectorAll('[data-i18n-title]') : [];
      for (const el of titleNodes) {
        const key = el.getAttribute?.('data-i18n-title');
        if (key) {
          const val = msg(key);
          el.setAttribute?.('title', val);
          el.title = val;
        }
      }
      syncCredentialPlaceholders();
      renderImportPreview();
      renderSyncStatusBar();
      renderSnapshotsList();

      const fbPairs = [
        ['ag-cbs-backup-feedback', 'backup'],
        ['ag-cbs-sync-feedback', 'sync'],
        ['ag-cbs-snapshots-feedback', 'snapshots'],
        ['ag-cbs-remote-mcp-feedback', 'remoteMcp']
      ];
      for (const [id, key] of fbPairs) {
        const spec = state.lastFeedback[key];
        if (spec && spec.key) {
          const box = byId(root, id);
          if (box && !box.hidden) box.textContent = msg(spec.key, spec.params);
        }
      }
    };

    const readPassphrase = () => {
      const inp = byId(root, 'ag-cbs-inp-passphrase');
      return inp ? String(inp.value || '') : '';
    };

    const readIncludeCredentials = () => {
      const chk = byId(root, 'ag-cbs-chk-include-creds');
      return Boolean(chk && chk.checked);
    };

    const collectSyncFormPayload = () => {
      const folderInp = byId(root, 'ag-cbs-inp-folder-path');
      const gistIdInp = byId(root, 'ag-cbs-inp-gist-id');
      const gistTokenInp = byId(root, 'ag-cbs-inp-gist-token');
      const webdavUrlInp = byId(root, 'ag-cbs-inp-webdav-url');
      const webdavUserInp = byId(root, 'ag-cbs-inp-webdav-user');
      const webdavPassInp = byId(root, 'ag-cbs-inp-webdav-pass');
      const passphrase = readPassphrase();
      const payload = {
        provider: state.provider,
        enabled: true,
        autoSync: Boolean(state.autoSync),
        includeCredentials: readIncludeCredentials(),
        folderPath: folderInp ? String(folderInp.value || '').trim() : '',
        gistId: gistIdInp ? String(gistIdInp.value || '').trim() : '',
        webdavUrl: webdavUrlInp ? String(webdavUrlInp.value || '').trim() : '',
        webdavUsername: webdavUserInp ? String(webdavUserInp.value || '').trim() : ''
      };
      const rawGistToken = gistTokenInp ? String(gistTokenInp.value || '').trim() : '';
      if (rawGistToken) payload.gistToken = rawGistToken;
      const rawWebdavPass = webdavPassInp ? String(webdavPassInp.value || '') : '';
      if (rawWebdavPass) payload.webdavPassword = rawWebdavPass;
      if (passphrase) {
        payload.encryptionPassphrase = passphrase;
        payload.passphrase = passphrase;
      }
      return payload;
    };

    const applySyncStatusPayload = (res) => {
      if (!res || typeof res !== 'object') return;
      const cfg = res.config && typeof res.config === 'object' ? res.config : null;
      if (cfg) {
        state.hasEncryptionPassphrase = Boolean(cfg.hasEncryptionPassphrase);
        state.hasGistToken = Boolean(cfg.hasGistToken);
        state.maskedGistToken = String(cfg.maskedGistToken || '');
        state.canReuseCommunityGithubToken = Boolean(cfg.canReuseCommunityGithubToken);
        state.hasWebdavPassword = Boolean(cfg.hasWebdavPassword);

        if (state.syncDirty !== true) {
          state.provider = normalizeProvider(cfg.provider);
          state.autoSync = Boolean(cfg.autoSync);
          state.includeCredentials = Boolean(cfg.includeCredentials);

          applyProviderTabs(state.provider);
          setSwitchDom(byId(root, 'ag-cbs-sw-auto-sync'), state.autoSync);
          const chk = byId(root, 'ag-cbs-chk-include-creds');
          if (chk) chk.checked = state.includeCredentials;

          const folderInp = byId(root, 'ag-cbs-inp-folder-path');
          if (folderInp && typeof cfg.folderPath === 'string') folderInp.value = cfg.folderPath;
          const gistIdInp = byId(root, 'ag-cbs-inp-gist-id');
          if (gistIdInp && typeof cfg.gistId === 'string') gistIdInp.value = cfg.gistId;
          const webdavUrlInp = byId(root, 'ag-cbs-inp-webdav-url');
          if (webdavUrlInp && typeof cfg.webdavUrl === 'string') webdavUrlInp.value = cfg.webdavUrl;
          const webdavUserInp = byId(root, 'ag-cbs-inp-webdav-user');
          if (webdavUserInp && typeof cfg.webdavUsername === 'string') webdavUserInp.value = cfg.webdavUsername;
          state.syncDirty = false;
        }
      }
      if (res.state && typeof res.state === 'object') {
        state.syncState = {
          lastPushAt: res.state.lastPushAt || null,
          lastPullAt: res.state.lastPullAt || null,
          lastError: res.state.lastError || null,
          remoteUpdatedAt: res.state.remoteUpdatedAt || null
        };
      }
      syncCredentialPlaceholders();
      renderSyncStatusBar();
    };

    async function loadSyncStatus() {
      if (disposed) return null;
      try {
        const res = await transport.request('/config-sync-status', {});
        if (disposed) return null;
        if (res && res.ok) {
          applySyncStatusPayload(res);
        }
        return res;
      } catch {
        return null;
      }
    }

    async function loadSnapshots(opts = {}) {
      if (disposed) return null;
      if (state.snapshotsRefreshing) return null;
      state.snapshotsRefreshing = true;
      const hadExistingList = Array.isArray(state.snapshots) && state.snapshots.length > 0;
      const refreshBtn = byId(root, 'ag-cbs-btn-refresh-snapshots');
      const spinOnBtn = Boolean(refreshBtn && (opts.showLoading || opts.fromButton));
      if (spinOnBtn) {
        refreshBtn.removeAttribute?.('data-refresh-error');
        refreshBtn.setAttribute?.('aria-busy', 'true');
        refreshBtn.setAttribute?.('data-ag-fb-loading', 'true');
        refreshBtn.setAttribute?.('data-ag-fb-has-spinner', 'true');
        refreshBtn.classList?.add?.('ag-fb-loading');
      }
      if (opts.showLoading && !hadExistingList) {
        setFeedback('ag-cbs-snapshots-feedback', 'snapshots', 'busy', { key: 'cfgSync.snapLoading' });
      }
      let result = null;
      const workPromise = (async () => {
        try {
          const res = await transport.request('/config-backup-snapshots', {});
          if (disposed) return null;
          if (res && res.ok) {
            state.snapshots = Array.isArray(res.snapshots) ? res.snapshots.slice(0, MAX_VISIBLE_SNAPSHOTS) : [];
            state.snapshotsLoaded = true;
            renderSnapshotsList();
            if (opts.showLoading) setFeedback('ag-cbs-snapshots-feedback', 'snapshots', 'idle', null);
          } else {
            if (spinOnBtn) refreshBtn.setAttribute?.('data-refresh-error', 'true');
            if (opts.showLoading) {
              setFeedback('ag-cbs-snapshots-feedback', 'snapshots', 'error', resolveErrorMessage(res));
            }
          }
          result = res;
          return res;
        } catch (err) {
          if (spinOnBtn) refreshBtn.setAttribute?.('data-refresh-error', 'true');
          if (opts.showLoading) {
            setFeedback('ag-cbs-snapshots-feedback', 'snapshots', 'error', resolveErrorMessage(err));
          }
          result = null;
          return { ok: false, error: err?.message || String(err || '') };
        }
      })();
      const spinPromise = (spinOnBtn && typeof globalThis !== 'undefined' && typeof globalThis.__agSpinRefreshIcon === 'function')
        ? globalThis.__agSpinRefreshIcon(refreshBtn, workPromise)
        : null;
      try {
        await workPromise;
      } finally {
        state.snapshotsRefreshing = false;
        if (!disposed && spinOnBtn) {
          refreshBtn.removeAttribute?.('aria-busy');
          refreshBtn.removeAttribute?.('data-ag-fb-loading');
          refreshBtn.removeAttribute?.('data-ag-fb-has-spinner');
          refreshBtn.classList?.remove?.('ag-fb-loading');
        }
      }
      if (spinPromise) {
        try { await spinPromise; } catch { }
      }
      return result;
    }

    async function handleExport(mode) {
      if (state.busy || disposed) return null;
      setBusy(true);
      setFeedback('ag-cbs-backup-feedback', 'backup', 'busy', { key: 'cfgSync.exporting' });
      try {
        const res = await transport.request('/config-backup-export', {
          includeCredentials: readIncludeCredentials(),
          passphrase: readPassphrase()
        });
        if (!res || !res.ok) {
          setFeedback('ag-cbs-backup-feedback', 'backup', 'error', resolveErrorMessage(res));
          return res;
        }
        const jsonText = typeof res.bundle === 'string'
          ? res.bundle
          : JSON.stringify(res.bundle || {}, null, 2);
        const fileName = String(res.fileName || 'antigravity-config-backup.json');
        if (mode === 'copy') {
          const copied = await copyTextToClipboard(jsonText, callbacks);
          if (copied) {
            setFeedback('ag-cbs-backup-feedback', 'backup', 'ok', { key: 'cfgSync.copySuccess' });
          } else {
            setFeedback('ag-cbs-backup-feedback', 'backup', 'error', { key: 'cfgSync.copyFailed' });
          }
          return { ...res, copied };
        }
        triggerJsonDownload(fileName, jsonText, { ...callbacks, document: getDoc() });
        setFeedback('ag-cbs-backup-feedback', 'backup', 'ok', {
          key: 'cfgSync.exportSuccess',
          params: { fileName }
        });
        return res;
      } catch (err) {
        setFeedback('ag-cbs-backup-feedback', 'backup', 'error', resolveErrorMessage(err));
        return { ok: false, error: err?.message || String(err) };
      } finally {
        setBusy(false);
      }
    }

    async function handlePreviewBundle(bundleObj) {
      if (state.busy || disposed || !bundleObj) return null;
      setBusy(true);
      setFeedback('ag-cbs-backup-feedback', 'backup', 'busy', { key: 'cfgSync.previewing' });
      try {
        const res = await transport.request('/config-backup-preview', {
          bundle: bundleObj,
          passphrase: readPassphrase()
        });
        if (!res || !res.ok) {
          state.pendingImportBundle = bundleObj;
          state.pendingImportPreview = {
            meta: (bundleObj && typeof bundleObj === 'object' && bundleObj.meta) ? bundleObj.meta : { encrypted: Boolean(bundleObj?.encrypted) },
            sectionsSummary: []
          };
          renderImportPreview();
          setFeedback('ag-cbs-backup-feedback', 'backup', 'error', resolveErrorMessage(res));
          return res;
        }
        state.pendingImportBundle = bundleObj;
        state.pendingImportPreview = res;
        renderImportPreview();
        if (isImportPassphraseLocked(res)) {
          setFeedback('ag-cbs-backup-feedback', 'backup', 'error', { key: 'cfgSync.previewPassphraseRequired' });
        } else {
          setFeedback('ag-cbs-backup-feedback', 'backup', 'idle', null);
        }
        return res;
      } catch (err) {
        setFeedback('ag-cbs-backup-feedback', 'backup', 'error', resolveErrorMessage(err));
        return { ok: false, error: err?.message || String(err) };
      } finally {
        setBusy(false);
      }
    }

    async function handleImportFileSelected(file) {
      if (!file || disposed) return null;
      const resetImportInput = () => {
        const fileInp = byId(root, 'ag-cbs-import-file');
        if (fileInp) fileInp.value = '';
      };
      let rawText = '';
      try {
        rawText = await readFileAsText(file, callbacks);
      } catch (err) {
        resetImportInput();
        setFeedback('ag-cbs-backup-feedback', 'backup', 'error', resolveErrorMessage(err));
        return null;
      }
      let parsed = null;
      try {
        parsed = JSON.parse(String(rawText || ''));
      } catch {
        resetImportInput();
        state.pendingImportBundle = null;
        state.pendingImportPreview = null;
        renderImportPreview();
        setFeedback('ag-cbs-backup-feedback', 'backup', 'error', { key: 'cfgSync.importInvalidJson' });
        return null;
      }
      return await handlePreviewBundle(parsed);
    }

    async function handleConfirmImport() {
      if (state.busy || disposed || !state.pendingImportBundle) return null;
      if (isImportPassphraseLocked(state.pendingImportPreview)) {
        syncConfirmImportBtnState();
        setFeedback('ag-cbs-backup-feedback', 'backup', 'error', { key: 'cfgSync.previewPassphraseRequired' });
        return { ok: false, code: 'PASSPHRASE_REQUIRED' };
      }
      setBusy(true);
      setFeedback('ag-cbs-backup-feedback', 'backup', 'busy', { key: 'cfgSync.importing' });
      try {
        const res = await transport.request('/config-backup-import', {
          bundle: state.pendingImportBundle,
          passphrase: readPassphrase(),
          includeCredentials: readIncludeCredentials()
        });
        if (!res || !res.ok) {
          setFeedback('ag-cbs-backup-feedback', 'backup', 'error', resolveErrorMessage(res));
          return res;
        }
        const appliedCount = Array.isArray(res.appliedSections)
          ? res.appliedSections.length
          : (res.appliedSections && typeof res.appliedSections === 'object' ? Object.keys(res.appliedSections).length : 0);
        state.pendingImportBundle = null;
        state.pendingImportPreview = null;
        const fileInp = byId(root, 'ag-cbs-import-file');
        if (fileInp) fileInp.value = '';
        renderImportPreview();
        setFeedback('ag-cbs-backup-feedback', 'backup', 'ok', {
          key: 'cfgSync.importSuccess',
          params: {
            count: appliedCount,
            snapshotId: String(res.snapshotId || '--')
          }
        });
        emitSettingsRefresh({ source: 'import', ...res });
        void loadSnapshots();
        void loadSyncStatus();
        return res;
      } catch (err) {
        setFeedback('ag-cbs-backup-feedback', 'backup', 'error', resolveErrorMessage(err));
        return { ok: false, error: err?.message || String(err) };
      } finally {
        setBusy(false);
      }
    }

    async function handleSaveSyncConfig(opts = {}) {
      if (disposed) return null;
      const shouldLock = opts.skipBusyLock !== true;
      if (shouldLock && state.busy) return null;
      if (shouldLock) setBusy(true);
      try {
        const payload = collectSyncFormPayload();
        const res = await transport.request('/config-sync-save', payload);
        if (!res || !res.ok) {
          setFeedback('ag-cbs-sync-feedback', 'sync', 'error', resolveErrorMessage(res));
          return res;
        }
        state.syncDirty = false;
        const gistTokInp = byId(root, 'ag-cbs-inp-gist-token');
        if (gistTokInp && payload.gistToken) gistTokInp.value = '';
        const webdavPassInp = byId(root, 'ag-cbs-inp-webdav-pass');
        if (webdavPassInp && payload.webdavPassword) webdavPassInp.value = '';
        if (res.config || res.state) {
          applySyncStatusPayload(res);
        } else {
          await loadSyncStatus();
        }
        if (!opts.silentSuccess) {
          setFeedback('ag-cbs-sync-feedback', 'sync', 'ok', { key: 'cfgSync.syncSaved' });
        }
        return res;
      } catch (err) {
        setFeedback('ag-cbs-sync-feedback', 'sync', 'error', resolveErrorMessage(err));
        return { ok: false, error: err?.message || String(err) };
      } finally {
        if (shouldLock) setBusy(false);
      }
    }

    async function handleRunSyncAction(action) {
      if (state.busy || disposed) return null;
      const cleanAction = ['test', 'push', 'pull'].includes(action) ? action : 'test';
      const busyKey = cleanAction === 'push'
        ? 'cfgSync.syncPushing'
        : (cleanAction === 'pull' ? 'cfgSync.syncPulling' : 'cfgSync.syncTesting');
      const okKey = cleanAction === 'push'
        ? 'cfgSync.syncPushOk'
        : (cleanAction === 'pull' ? 'cfgSync.syncPullOk' : 'cfgSync.syncTestOk');

      setBusy(true);
      renderSyncStatusBar();
      setFeedback('ag-cbs-sync-feedback', 'sync', 'busy', { key: busyKey });
      try {
        if (state.syncDirty) {
          const saveRes = await handleSaveSyncConfig({ skipBusyLock: true, silentSuccess: true });
          if (!saveRes || !saveRes.ok) {
            return saveRes;
          }
        }
        const runPayload = { action: cleanAction };
        const passphrase = readPassphrase();
        if (passphrase) runPayload.passphrase = passphrase;
        const res = await transport.request('/config-sync-run', runPayload);
        if (!res || !res.ok) {
          if (res && res.state) applySyncStatusPayload({ state: res.state });
          setFeedback('ag-cbs-sync-feedback', 'sync', 'error', resolveErrorMessage(res));
          return res;
        }
        if (res.state || res.config) {
          applySyncStatusPayload(res);
        } else {
          await loadSyncStatus();
        }
        setFeedback('ag-cbs-sync-feedback', 'sync', 'ok', { key: okKey });
        if (cleanAction === 'pull') {
          emitSettingsRefresh({ source: 'sync-pull', ...res });
          void loadSnapshots();
        }
        return res;
      } catch (err) {
        setFeedback('ag-cbs-sync-feedback', 'sync', 'error', resolveErrorMessage(err));
        return { ok: false, error: err?.message || String(err) };
      } finally {
        setBusy(false);
        renderSyncStatusBar();
      }
    }

    async function handleRestoreSnapshot(snapshotId) {
      if (state.busy || disposed || !snapshotId) return null;
      setBusy(true);
      setFeedback('ag-cbs-snapshots-feedback', 'snapshots', 'busy', {
        key: 'cfgSync.snapRestoring',
        params: { id: snapshotId }
      });
      try {
        const res = await transport.request('/config-backup-restore-snapshot', { snapshotId });
        if (!res || !res.ok) {
          setFeedback('ag-cbs-snapshots-feedback', 'snapshots', 'error', resolveErrorMessage(res));
          return res;
        }
        const restoredId = String(res.restoredId || snapshotId);
        setFeedback('ag-cbs-snapshots-feedback', 'snapshots', 'ok', {
          key: 'cfgSync.snapRestoredOk',
          params: { id: restoredId }
        });
        emitSettingsRefresh({ source: 'snapshot-restore', ...res });
        void loadSnapshots();
        void loadSyncStatus();
        return res;
      } catch (err) {
        setFeedback('ag-cbs-snapshots-feedback', 'snapshots', 'error', resolveErrorMessage(err));
        return { ok: false, error: err?.message || String(err) };
      } finally {
        setBusy(false);
      }
    }

    async function handleToggleRemoteMcp(fieldKey) {
      if (disposed) return null;
      if (state.remoteMcpInFlight[fieldKey]) return null;
      state.remoteMcpInFlight[fieldKey] = true;
      const isReadField = fieldKey === 'remoteControlMcpEnabled';
      const swEl = byId(root, isReadField ? 'ag-cbs-sw-remoteControlMcpEnabled' : 'ag-cbs-sw-remoteControlAllowSwitch');
      const prevVal = Boolean(state[fieldKey]);
      const nextVal = !prevVal;
      state[fieldKey] = nextVal;
      setSwitchDom(swEl, nextVal);
      swEl?.setAttribute?.('aria-busy', 'true');

      if (typeof callbacks.onSettingChange === 'function') {
        try { callbacks.onSettingChange(fieldKey, nextVal, { sourceEl: swEl }); } catch { }
      }

      const patch = {
        remoteControlMcpEnabled: Boolean(state.remoteControlMcpEnabled),
        remoteControlAllowSwitch: Boolean(state.remoteControlAllowSwitch)
      };

      try {
        const res = await transport.saveRemoteSettings(patch);
        if (res && res.ok === false) {
          state[fieldKey] = prevVal;
          setSwitchDom(swEl, prevVal);
          setFeedback('ag-cbs-remote-mcp-feedback', 'remoteMcp', 'error', {
            key: 'remoteMcp.saveErr',
            params: { reason: String(res.error || 'unknown') }
          });
          return res;
        }
        state.remoteMcpLocalOverride[fieldKey] = nextVal;
        setFeedback('ag-cbs-remote-mcp-feedback', 'remoteMcp', 'ok', { key: 'remoteMcp.saveOk' });
        return res || { ok: true };
      } catch (err) {
        state[fieldKey] = prevVal;
        setSwitchDom(swEl, prevVal);
        setFeedback('ag-cbs-remote-mcp-feedback', 'remoteMcp', 'error', {
          key: 'remoteMcp.saveErr',
          params: { reason: err?.message || String(err) }
        });
        return { ok: false, error: err?.message || String(err) };
      } finally {
        state.remoteMcpInFlight[fieldKey] = false;
        swEl?.removeAttribute?.('aria-busy');
      }
    }

    const passToggleBtn = byId(root, 'ag-cbs-btn-toggle-passphrase');
    const passInp = byId(root, 'ag-cbs-inp-passphrase');
    if (passToggleBtn && passInp) {
      passToggleBtn.addEventListener('click', () => {
        const reveal = passInp.type === 'password';
        passInp.type = reveal ? 'text' : 'password';
        passToggleBtn.setAttribute('aria-pressed', reveal ? 'true' : 'false');
        const eyeOpen = passToggleBtn.querySelector?.('.ag-cbs-eye-open');
        const eyeClosed = passToggleBtn.querySelector?.('.ag-cbs-eye-closed');
        if (eyeOpen) eyeOpen.hidden = reveal;
        if (eyeClosed) eyeClosed.hidden = !reveal;
      });
    }

    const includeCredsChk = byId(root, 'ag-cbs-chk-include-creds');
    includeCredsChk?.addEventListener?.('change', () => {
      state.includeCredentials = Boolean(includeCredsChk.checked);
      state.syncDirty = true;
    });

    byId(root, 'ag-cbs-btn-export')?.addEventListener?.('click', () => { void handleExport('file'); });
    byId(root, 'ag-cbs-btn-copy-json')?.addEventListener?.('click', () => { void handleExport('copy'); });

    const importFileInp = byId(root, 'ag-cbs-import-file');
    byId(root, 'ag-cbs-btn-pick-import')?.addEventListener?.('click', () => {
      if (importFileInp && typeof importFileInp.click === 'function') importFileInp.click();
    });
    importFileInp?.addEventListener?.('change', () => {
      const file = importFileInp.files && importFileInp.files[0];
      if (file) void handleImportFileSelected(file);
    });
    byId(root, 'ag-cbs-btn-confirm-import')?.addEventListener?.('click', () => { void handleConfirmImport(); });
    byId(root, 'ag-cbs-btn-reparse-preview')?.addEventListener?.('click', () => {
      if (state.pendingImportBundle) void handlePreviewBundle(state.pendingImportBundle);
    });
    byId(root, 'ag-cbs-btn-cancel-import')?.addEventListener?.('click', () => {
      state.pendingImportBundle = null;
      state.pendingImportPreview = null;
      if (importFileInp) importFileInp.value = '';
      renderImportPreview();
      setFeedback('ag-cbs-backup-feedback', 'backup', 'idle', null);
    });

    const providerTabs = section.querySelectorAll ? Array.from(section.querySelectorAll('[data-cbs-provider]')) : [];
    for (const tab of providerTabs) {
      tab.addEventListener('click', () => {
        const nextProvider = tab.getAttribute?.('data-cbs-provider');
        if (!nextProvider) return;
        applyProviderTabs(nextProvider);
        state.syncDirty = true;
      });
    }
    const providerTabsWrap = byId(root, 'ag-cbs-provider-tabs');
    if (providerTabsWrap && providerTabs.length > 0) {
      providerTabsWrap.addEventListener('keydown', (ev) => {
        if (!ev || ev.altKey || ev.ctrlKey || ev.metaKey) return;
        const key = String(ev.key || '');
        if (key !== 'ArrowLeft' && key !== 'ArrowRight' && key !== 'Home' && key !== 'End') return;
        let curIdx = providerTabs.indexOf(ev.target);
        if (curIdx < 0) {
          curIdx = providerTabs.findIndex((t) => t.getAttribute?.('data-cbs-provider') === state.provider);
        }
        if (curIdx < 0) curIdx = 0;
        let nextIdx = curIdx;
        if (key === 'Home') nextIdx = 0;
        else if (key === 'End') nextIdx = providerTabs.length - 1;
        else nextIdx = (curIdx + (key === 'ArrowRight' ? 1 : -1) + providerTabs.length) % providerTabs.length;
        const nextTab = providerTabs[nextIdx];
        if (!nextTab) return;
        ev.preventDefault?.();
        const nextProvider = nextTab.getAttribute?.('data-cbs-provider');
        if (nextProvider) {
          applyProviderTabs(nextProvider);
          state.syncDirty = true;
        }
        nextTab.focus?.({ preventScroll: true });
      });
    }
    const syncFieldIds = [
      'ag-cbs-inp-folder-path',
      'ag-cbs-inp-gist-id',
      'ag-cbs-inp-gist-token',
      'ag-cbs-inp-webdav-url',
      'ag-cbs-inp-webdav-user',
      'ag-cbs-inp-webdav-pass'
    ];
    for (const fid of syncFieldIds) {
      byId(root, fid)?.addEventListener?.('input', () => {
        state.syncDirty = true;
      });
    }

    const autoSyncSw = byId(root, 'ag-cbs-sw-auto-sync');
    autoSyncSw?.addEventListener?.('click', () => {
      if (state.busy) return;
      state.autoSync = !state.autoSync;
      setSwitchDom(autoSyncSw, state.autoSync);
      state.syncDirty = true;
      void handleSaveSyncConfig();
    });
    byId(root, 'ag-cbs-btn-save-sync')?.addEventListener?.('click', () => { void handleSaveSyncConfig(); });
    byId(root, 'ag-cbs-btn-test-sync')?.addEventListener?.('click', () => { void handleRunSyncAction('test'); });
    byId(root, 'ag-cbs-btn-push-sync')?.addEventListener?.('click', () => { void handleRunSyncAction('push'); });
    byId(root, 'ag-cbs-btn-pull-sync')?.addEventListener?.('click', () => { void handleRunSyncAction('pull'); });

    byId(root, 'ag-cbs-btn-toggle-snapshots')?.addEventListener?.('click', () => {
      state.snapshotsExpanded = !state.snapshotsExpanded;
      renderSnapshotToggleLabel();
      if (state.snapshotsExpanded && !state.snapshotsLoaded) {
        void loadSnapshots({ showLoading: true });
      }
    });
    byId(root, 'ag-cbs-btn-refresh-snapshots')?.addEventListener?.('click', () => {
      void loadSnapshots({ showLoading: true, fromButton: true });
    });

    const swRead = byId(root, 'ag-cbs-sw-remoteControlMcpEnabled');
    const rowRead = byId(root, 'ag-cbs-row-remote-mcp-read');
    swRead?.addEventListener?.('click', (ev) => {
      ev?.stopPropagation?.();
      void handleToggleRemoteMcp('remoteControlMcpEnabled');
    });
    rowRead?.addEventListener?.('click', (ev) => {
      if (ev?.target === swRead) return;
      void handleToggleRemoteMcp('remoteControlMcpEnabled');
    });

    const swSwitch = byId(root, 'ag-cbs-sw-remoteControlAllowSwitch');
    const rowSwitch = byId(root, 'ag-cbs-row-remote-mcp-switch');
    swSwitch?.addEventListener?.('click', (ev) => {
      ev?.stopPropagation?.();
      void handleToggleRemoteMcp('remoteControlAllowSwitch');
    });
    rowSwitch?.addEventListener?.('click', (ev) => {
      if (ev?.target === swSwitch) return;
      void handleToggleRemoteMcp('remoteControlAllowSwitch');
    });

    const ctrl = {
      setTranslator(tFn, locale) {
        if (typeof tFn === 'function') currentT = tFn;
        if (typeof locale === 'string' && locale.trim()) currentLocale = locale.trim();
        applyStaticTranslationsLocally();
      },
      syncSettings(settingsObj) {
        if (!settingsObj || typeof settingsObj !== 'object') return;
        if (typeof settingsObj.remoteControlMcpEnabled === 'boolean') {
          const ovRead = state.remoteMcpLocalOverride.remoteControlMcpEnabled;
          if (ovRead === null || settingsObj.remoteControlMcpEnabled === ovRead) {
            state.remoteMcpLocalOverride.remoteControlMcpEnabled = null;
            state.remoteControlMcpEnabled = settingsObj.remoteControlMcpEnabled;
            setSwitchDom(swRead, state.remoteControlMcpEnabled);
          }
        }
        if (typeof settingsObj.remoteControlAllowSwitch === 'boolean') {
          const ovSw = state.remoteMcpLocalOverride.remoteControlAllowSwitch;
          if (ovSw === null || settingsObj.remoteControlAllowSwitch === ovSw) {
            state.remoteMcpLocalOverride.remoteControlAllowSwitch = null;
            state.remoteControlAllowSwitch = settingsObj.remoteControlAllowSwitch;
            setSwitchDom(swSwitch, state.remoteControlAllowSwitch);
          }
        }
      },
      setTheme(isLight) {
        section.setAttribute?.('data-theme', isLight ? 'light' : 'dark');
      },
      refresh: async () => {
        const [syncRes, snapRes] = await Promise.all([loadSyncStatus(), loadSnapshots()]);
        return { syncRes, snapRes };
      },
      loadSyncStatus,
      loadSnapshots,
      handleImportFileSelected,
      handleExport,
      handleConfirmImport,
      handleSaveSyncConfig,
      handleRunSyncAction,
      handleRestoreSnapshot,
      handleToggleRemoteMcp,
      getState: () => ({
        ...state,
        syncState: { ...state.syncState },
        snapshots: state.snapshots.slice()
      }),
      dispose() {
        disposed = true;
      }
    };

    section.__agCbsCtrl = ctrl;

    if (callbacks.autoLoad !== false) {
      void loadSyncStatus();
      void loadSnapshots();
    }

    return ctrl;
  }

  function renderConfigBackupSyncSettings(root, opts = {}) {
    if (!root) return false;
    const section = byId(root, 'ag-ns-sec-config-sync');
    if (!section) return false;
    const ctrl = section.__agCbsCtrl || null;
    if (typeof opts.isLightTheme === 'boolean') {
      section.setAttribute?.('data-theme', opts.isLightTheme ? 'light' : 'dark');
    }
    if (ctrl) {
      if (opts.settings && typeof opts.settings === 'object') {
        ctrl.syncSettings(opts.settings);
      }
      ctrl.setTranslator(resolveGlobalTranslator(opts.t), opts.lang || opts.locale);
    } else if (typeof opts.t === 'function') {
      const tFn = opts.t;
      const textNodes = section.querySelectorAll ? section.querySelectorAll('[data-i18n]') : [];
      for (const el of textNodes) {
        const key = el.getAttribute?.('data-i18n');
        if (key) el.textContent = tr(tFn, key);
      }
    }
    return true;
  }

  const exportedApi = {
    VALID_PROVIDERS,
    MAX_VISIBLE_SNAPSHOTS,
    SVG_ICONS,
    SECTION_I18N_MAP,
    SNAPSHOT_REASON_I18N_MAP,
    formatBytesCompact,
    formatTimestamp,
    normalizeProvider,
    normalizeSectionsSummary,
    formatLoopbackHostForUrl,
    normalizeLoopbackHttpBase,
    createConfigBackupSyncTransport,
    triggerJsonDownload,
    copyTextToClipboard,
    readFileAsText,
    buildConfigBackupSyncCss,
    buildConfigBackupSyncCardHtml,
    initConfigBackupSyncSettings,
    renderConfigBackupSyncSettings
  };

  if (rootScope && typeof rootScope === 'object') {
    rootScope.AGConfigBackupSyncUI = exportedApi;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportedApi;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));
