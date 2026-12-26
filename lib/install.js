'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const { loadAsarEngine, builtinAsar, collectUnpackedPaths, getRawFs, getStateDir, getAppDataDir, isIsolatedTestPath, findAsarPath, normalizeTargetPathForCompare, computeAsarTargetKey, resolveExistingBaseBackupPath } = require('./asar-engine');
const { inspectMacAsarIntegrity, resignMacAppBundleIfNeeded, logMacBundleResignResult } = require('./macos-binary-utils');
const { discoverAntigravityCdp, createCdpClient } = require('./local-api');
const { loadModulesConfig, saveModulesConfig, acquireFileLock, cleanupStaleBundleLockFile } = require('./modules-config');
const DEFAULT_SOURCE_ROOT = (!fs.existsSync(path.join(__dirname, 'cli.js')) && fs.existsSync(path.join(__dirname, '..', 'cli.js')))
  ? path.resolve(__dirname, '..')
  : __dirname;

function resolveSourceRuntimeFile(baseDir, filename) {
  const candidates = [
    path.join(baseDir, filename),
    path.join(baseDir, 'lib', filename),
    path.join(__dirname, filename),
    path.join(baseDir, '..', filename)
  ];
  for (const cand of candidates) {
    if (fs.existsSync(cand)) return cand;
  }
  return candidates[0];
}
const {
  TAGS,
  normalizeCacheFilePath,
  sharedFileHashCache,
  computeFileSha256Cached,
  invalidateFileSha256Cache,
  cleanupStaleTempFiles,
  pruneSnapshotsDir,
  validateSyntax,
  generateProxyUtilsCode,
  generateMeterUtilsCode,
  generateMainWorldDecoratorScript,
  generateMeterPreloadCode,
  generateChinesePreloadCode,
  cleanUtilsSource,
  cleanPreloadSource,
  cleanLanguageServerSource,
  injectCustomModelsLsHook,
  injectWindowLoadHook,
  diagnoseCleanStructure,
  verifyCleanStructure
} = require('./modular-installer');

const asar = loadAsarEngine();
const defaultRawFs = getRawFs();
const sha = buffer => crypto.createHash('sha256').update(buffer).digest('hex');

function isTestRuntimeEnv() {
  return process.env.AG_METER_TEST_MODE === '1'
    || process.env.NODE_ENV === 'test'
    || Boolean(process.env.NODE_TEST_CONTEXT);
}

function canUseSharedHashCache(rawFsObj) {
  return !rawFsObj || rawFsObj === defaultRawFs || rawFsObj === fs;
}

function shaFileCached(filePath, rawFsObj = defaultRawFs) {
  const effectiveFs = rawFsObj || defaultRawFs;
  if (canUseSharedHashCache(effectiveFs)) {
    return computeFileSha256Cached(filePath, { rawFs: effectiveFs });
  }
  return sha(effectiveFs.readFileSync(filePath));
}

function shaFileUncached(filePath, rawFsObj = defaultRawFs) {
  const effectiveFs = rawFsObj || defaultRawFs;
  return computeFileSha256Cached(filePath, {
    rawFs: effectiveFs,
    bypassCache: true,
    useCache: canUseSharedHashCache(effectiveFs)
  });
}

const MAX_NEW_DOC_SCRIPT_ID_ENTRIES = 64;

function writeFileAtomicallySync(filePath, content, encoding = 'utf8') {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpFile = path.join(
    dir,
    `${path.basename(filePath)}.${process.pid}.${Date.now()}.${crypto.randomBytes(4).toString('hex')}.tmp`
  );
  try {
    if (Buffer.isBuffer(content)) {
      fs.writeFileSync(tmpFile, content);
    } else {
      fs.writeFileSync(tmpFile, content, encoding);
    }
    fs.renameSync(tmpFile, filePath);
  } finally {
    try {
      if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
    } catch { }
  }
}

function pruneNewDocScriptIdsMap(existingMap, targetKey, newIds, maxEntries = MAX_NEW_DOC_SCRIPT_ID_ENTRIES) {
  const limit = Number.isInteger(maxEntries) && maxEntries > 0 ? maxEntries : MAX_NEW_DOC_SCRIPT_ID_ENTRIES;
  const lru = new Map();
  if (existingMap && typeof existingMap === 'object' && !Array.isArray(existingMap)) {
    for (const [k, v] of Object.entries(existingMap)) {
      if (!k || k === targetKey) continue;
      if (Array.isArray(v) && v.length > 0) {
        lru.set(k, v.map(item => String(item || '')).filter(Boolean));
      }
    }
  }
  if (targetKey && Array.isArray(newIds) && newIds.length > 0) {
    lru.set(String(targetKey), newIds.map(item => String(item || '')).filter(Boolean));
  }
  while (lru.size > limit) {
    const oldestKey = lru.keys().next().value;
    if (oldestKey === undefined) break;
    lru.delete(oldestKey);
  }
  const out = {};
  for (const [k, v] of lru.entries()) {
    out[k] = v;
  }
  return out;
}

function probeTargetDirectoryWritable(targetFilePath, rawFsObj = defaultRawFs) {
  const effectiveFs = rawFsObj || defaultRawFs;
  const targetDir = path.dirname(path.resolve(String(targetFilePath)));
  const probePath = path.join(
    targetDir,
    `.ag-write-probe-${process.pid}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.tmp`
  );
  let created = false;
  try {
    if (typeof effectiveFs.writeFileSync === 'function') {
      effectiveFs.writeFileSync(probePath, '', { flag: 'wx' });
      created = true;
    } else if (typeof effectiveFs.openSync === 'function') {
      const fd = effectiveFs.openSync(probePath, 'wx');
      created = true;
      if (typeof effectiveFs.closeSync === 'function') effectiveFs.closeSync(fd);
      else fs.closeSync(fd);
    } else {
      fs.writeFileSync(probePath, '', { flag: 'wx' });
      created = true;
    }
    return { writable: true, targetDir };
  } catch (err) {
    const code = err?.code || '';
    if (code === 'EROFS' || code === 'EACCES' || code === 'EPERM') {
      const roErr = new Error(
        `目标安装目录不可写 (${targetDir}, ${code})：当前目录为只读文件系统或缺少写入权限，已在解包 app.asar 前安全中止。\n` +
        '无盘降级指引：\n' +
        '1. 免改盘实时挂载（无需修改 app.asar）：运行 `node cli.js live` 或 `node cli.js watch --live-only`；\n' +
        '2. 或使用官方原生插件模式：运行 `node cli.js install-plugin`；\n' +
        '3. 如需磁盘持久化安装，请将客户端置于可写目录或以具备写权限的账户重试。'
      );
      roErr.code = code;
      roErr.targetDirReadOnly = true;
      roErr.asarLocked = false;
      roErr.targetDir = targetDir;
      throw roErr;
    }
    throw err;
  } finally {
    if (created) {
      try {
        if (typeof effectiveFs.unlinkSync === 'function') {
          effectiveFs.unlinkSync(probePath);
        } else if (fs.existsSync(probePath)) {
          fs.unlinkSync(probePath);
        }
      } catch { }
    }
  }
}

function replaceFileAtomically(srcFile, targetFile, rawFsObj, tmpSuffix) {
  const effectiveFs = rawFsObj || defaultRawFs;
  const tmpFile = path.join(path.dirname(targetFile), `${path.basename(targetFile)}.${tmpSuffix}.tmp`);
  try {
    effectiveFs.copyFileSync(srcFile, tmpFile);
    if (typeof effectiveFs.renameSync === 'function') {
      try {
        effectiveFs.renameSync(tmpFile, targetFile);
        return;
      } catch (err) {
        if (err && (err.code === 'EBUSY' || err.code === 'EPERM' || err.code === 'EACCES')) {
          throw err;
        }
        if (err && err.code === 'EXDEV') {
          effectiveFs.copyFileSync(tmpFile, targetFile);
          return;
        }
        throw err;
      }
    }
    effectiveFs.copyFileSync(tmpFile, targetFile);
  } finally {
    try {
      if (effectiveFs.existsSync(tmpFile)) effectiveFs.unlinkSync(tmpFile);
    } catch { }
  }
}

function clearAsarCache(archivePath) {
  try {
    if (asar && typeof asar.uncacheAll === 'function') asar.uncacheAll();
    if (asar && typeof asar.uncache === 'function' && archivePath) asar.uncache(archivePath);
  } catch { }
}

function extractAsarFile(archivePath, relPath) {
  clearAsarCache(archivePath);
  try {
    return builtinAsar.extractFile(archivePath, relPath);
  } catch {
    return asar.extractFile(archivePath, relPath);
  }
}

function extractAllAsar(archivePath, destDir) {
  clearAsarCache(archivePath);
  try {
    builtinAsar.extractAll(archivePath, destDir);
  } catch {
    asar.extractAll(archivePath, destDir);
  }
}

function normalizeHttpOrigin(rawOrigin) {
  if (!rawOrigin || typeof rawOrigin !== 'string') return null;
  const trimmed = rawOrigin.trim();
  if (!trimmed || trimmed.toLowerCase() === 'null') return null;
  try {
    const parsed = new URL(trimmed);
    if ((parsed.protocol === 'http:' || parsed.protocol === 'https:') && parsed.origin && parsed.origin !== 'null') {
      return parsed.origin;
    }
  } catch { }
  return null;
}

function resolveLoopbackHostFromOrigin(origin) {
  const safeOrigin = normalizeHttpOrigin(origin);
  if (!safeOrigin) return '127.0.0.1';
  try {
    const rawHost = String(new URL(safeOrigin).hostname || '').trim().toLowerCase();
    const host = rawHost.startsWith('[') && rawHost.endsWith(']') ? rawHost.slice(1, -1) : rawHost;
    if (host === '::1' || host === '0:0:0:0:0:0:0:1') return '::1';
    if (host === '127.0.0.1' || host === 'localhost') return '127.0.0.1';
  } catch { }
  return '127.0.0.1';
}

function formatLoopbackHostForUrl(host) {
  return host === '::1' ? '[::1]' : (host || '127.0.0.1');
}

function readLiveSessionJsonSafe(filePath) {
  if (!filePath || !fs.existsSync(filePath)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) ? parsed : null;
  } catch {
    return null;
  }
}

function postLiveHttpJson(port, token, routePath, origin, body = {}, timeoutMs = 2500) {
  return new Promise((resolve) => {
    try {
      const net = require('net');
      const dataStr = JSON.stringify(body || {});
      const numPort = Number(port);
      const safeOrigin = normalizeHttpOrigin(origin);
      const connectHost = resolveLoopbackHostFromOrigin(safeOrigin);
      const headers = {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(dataStr),
        ...(safeOrigin ? { 'Origin': safeOrigin } : {}),
        'X-AG-Context-Token': String(token || '')
      };
      const req = http.request({
        hostname: connectHost,
        port: numPort,
        path: routePath,
        method: 'POST',
        agent: false,
        createConnection: () => net.connect(numPort, connectHost),
        headers
      }, res => {
        const chunks = [];
        res.on('data', c => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)));
        res.on('end', () => {
          try {
            const raw = Buffer.concat(chunks).toString('utf8');
            const parsed = JSON.parse(raw || '{}');
            resolve({ statusCode: res.statusCode, ...parsed });
          } catch {
            resolve({ ok: false, statusCode: res.statusCode });
          }
        });
      });
      req.setTimeout(timeoutMs, () => { req.destroy(); resolve({ ok: false, error: 'timeout' }); });
      req.on('error', e => resolve({ ok: false, error: e.message }));
      req.end(dataStr);
    } catch (e) {
      resolve({ ok: false, error: e.message });
    }
  });
}

async function probeLiveHostRuntimeInfo(liveInfo, origin = null) {
  if (!liveInfo || !liveInfo.port || !liveInfo.token) return { ok: false, error: 'missing_live_info' };
  const probeOrigin = normalizeHttpOrigin(origin)
    || normalizeHttpOrigin(liveInfo.origin)
    || (Array.isArray(liveInfo.origins) ? liveInfo.origins.map(normalizeHttpOrigin).find(Boolean) : null)
    || null;
  if (!probeOrigin) return { ok: false, error: 'missing_origin' };
  return postLiveHttpJson(liveInfo.port, liveInfo.token, '/runtime-info', probeOrigin, {}, 2500);
}

async function shutdownLiveHostGracefully(liveInfo) {
  if (!liveInfo || !liveInfo.pid) return { ok: false, reason: 'no_pid' };
  const targetOrigin = liveInfo.origin || (Array.isArray(liveInfo.origins) && liveInfo.origins[0]) || 'https://127.0.0.1:1';
  if (liveInfo.port && liveInfo.token) {
    const res = await postLiveHttpJson(liveInfo.port, liveInfo.token, '/shutdown', targetOrigin, {}, 1200);
    if (res && res.ok) {
      await new Promise(r => setTimeout(r, 150));
      return { ok: true, method: 'http_shutdown', pid: liveInfo.pid };
    }
  }
  if (Number(liveInfo.pid) === process.pid) {
    return { ok: false, reason: 'self_pid', pid: liveInfo.pid };
  }
  try {
    process.kill(liveInfo.pid, 0);
    process.kill(liveInfo.pid);
    return { ok: true, method: 'process_kill', pid: liveInfo.pid };
  } catch {
    return { ok: true, method: 'already_exited', pid: liveInfo.pid };
  }
}

function resolveHotInjectSettingsOptions(options = {}) {
  const explicitSettingsDir = options?.settingsPath || options?.targetDir || options?.agDir || '';
  if (explicitSettingsDir) {
    return { agDir: explicitSettingsDir };
  }
  if (options?.stateDir) {
    try {
      const envAgDir = String(process.env.AG_DIR || '').trim();
      const hasEnvAgPlan = Boolean(envAgDir && fs.existsSync(path.join(envAgDir, 'custom_plan_v1.json')));
      if (!hasEnvAgPlan) {
        const resolvedState = path.resolve(options.stateDir);
        const resolvedDefaultState = path.resolve(getStateDir());
        const isIsolatedTestRun = (process.env.AG_METER_TEST_MODE === '1' || process.env.NODE_ENV === 'test') && !envAgDir;
        if (resolvedState !== resolvedDefaultState && (isIsolatedTestRun || fs.existsSync(path.join(resolvedState, 'custom_plan_v1.json')))) {
          return { agDir: resolvedState };
        }
      }
    } catch { }
  }
  return {};
}

async function tryHotInjectDetailed(options = {}) {
  const report = {
    ok: false,
    reason: null,
    windowCount: 0,
    injectedCount: 0,
    backendSource: options.backendSource || null,
    backendVersion: options.backendVersion || null,
    backendVerified: false,
    windows: []
  };
  try {
    const appData = getAppDataDir(options);

    if ((process.env.AG_METER_TEST_MODE === '1' || process.env.NODE_ENV === 'test') && !options.port && !options.appDataDir) {
      if (!isIsolatedTestPath(appData)) {
        report.reason = 'test_mode_isolated';
        return report;
      }
    }

    let targets;
    if (Array.isArray(options.targetPages) && options.targetPages.length > 0) {
      targets = options.targetPages;
    } else {
      try {
        const cdp = await discoverAntigravityCdp(options);
        targets = Array.isArray(cdp.pages) ? cdp.pages : [];
      } catch (cdpErr) {
        const msg = String(cdpErr?.message || '');
        if (msg.includes('未找到 Antigravity 主窗口')) {
          report.reason = 'no_page_targets';
        } else if (msg.includes('连接信息无效')) {
          report.reason = 'invalid_cdp_port';
        } else {
          report.reason = 'cdp_not_enabled';
        }
        return report;
      }
    }
    report.windowCount = targets.length;
    if (!targets.length) {
      report.reason = 'no_page_targets';
      return report;
    }

    const bundleRoot = options.bundleDir ? path.resolve(options.bundleDir) : DEFAULT_SOURCE_ROOT;
    let pkgVersion = null;
    try {
      const pkgPath = fs.existsSync(path.join(bundleRoot, 'package.json'))
        ? path.join(bundleRoot, 'package.json')
        : path.join(bundleRoot, '..', 'package.json');
      pkgVersion = JSON.parse(fs.readFileSync(pkgPath, 'utf8')).version || null;
    } catch { }
    const stateDir = options.stateDir ? path.resolve(String(options.stateDir)) : getStateDir(options);
    const stateLivePath = path.join(stateDir, '.live-session.json');
    const livePath = options.stateDir
      ? stateLivePath
      : (fs.existsSync(stateLivePath) ? stateLivePath : path.join(bundleRoot, '.live-session.json'));
    let liveInfo = options.liveInfo || readLiveSessionJsonSafe(livePath);
    let liveProbeOk = Boolean(options.liveVerified);
    if (liveInfo && !liveProbeOk) {
      const firstTargetOrigin = normalizeHttpOrigin(targets[0]?.url);
      const preferredProbeOrigin = normalizeHttpOrigin(liveInfo.origin)
        || (Array.isArray(liveInfo.origins) ? liveInfo.origins.map(normalizeHttpOrigin).find(Boolean) : null)
        || firstTargetOrigin;
      let probe = preferredProbeOrigin
        ? await probeLiveHostRuntimeInfo(liveInfo, preferredProbeOrigin)
        : { ok: false, error: 'missing_origin' };
      if ((!probe || !probe.ok) && firstTargetOrigin && preferredProbeOrigin !== firstTargetOrigin) {
        probe = await probeLiveHostRuntimeInfo(liveInfo, firstTargetOrigin);
      }
      if (probe && probe.ok && probe.backendVersion) {
        liveProbeOk = !pkgVersion || probe.backendVersion === pkgVersion;
        liveInfo = {
          ...liveInfo,
          version: probe.backendVersion,
          backendSource: 'live-host',
          capabilities: probe.capabilities || liveInfo.capabilities || {},
          origins: probe.origins || liveInfo.origins || [liveInfo.origin]
        };
      }
    }

    const bundle = ['meter-core.js', 'meter-renderer.js']
      .map(f => fs.readFileSync(resolveSourceRuntimeFile(bundleRoot, f), 'utf8'))
      .join('\n');

    let cachedSettings = null;
    let cachedHistory = null;
    let cachedChineseConfig = null;
    let cachedOfficialPluginState = null;
    try {
      const { collectTokenHistoryAsync, getPluginSettings } = require('./meter-collector');
      const { loadModulesConfig } = require('./modules-config');
      const settingsOpts = resolveHotInjectSettingsOptions(options);
      const settingsSnap = getPluginSettings(settingsOpts);
      if (settingsSnap && settingsSnap.ok) cachedSettings = settingsSnap;
      const modCfg = loadModulesConfig({ stateDir });
      if (modCfg?.modules?.chinese) cachedChineseConfig = modCfg.modules.chinese;
      try {
        const { readOfficialPluginEnabledState } = require('./host-guard');
        const pState = readOfficialPluginEnabledState({
          ...(options.homeDir ? { homeDir: options.homeDir } : {}),
          ...(options.pluginDir ? { pluginRoot: options.pluginDir } : {})
        });
        if (pState && typeof pState === 'object') cachedOfficialPluginState = pState;
      } catch { }
      const useFastHistoryCache = Boolean(liveInfo && liveProbeOk);
      if (!useFastHistoryCache) {
        const isolatedHistoryAgDir = (options.homeDir && !settingsOpts.agDir && !process.env.AG_DIR)
          ? path.join(path.resolve(String(options.homeDir)), '.gemini', 'antigravity')
          : null;
        const historyOpts = {
          force: true,
          ...settingsOpts,
          ...(options.stateDir ? { stateDir } : {}),
          ...(options.homeDir ? { homeDir: options.homeDir } : {}),
          ...(isolatedHistoryAgDir ? { agDir: isolatedHistoryAgDir, includeWsl: false } : {})
        };
        const historyData = await collectTokenHistoryAsync(historyOpts);
        if (historyData && !historyData.loading) cachedHistory = historyData;
      }
    } catch { }

    const createCdpClientFn = typeof options._createCdpClient === 'function' ? options._createCdpClient : createCdpClient;

    for (const target of targets) {
      const targetOrigin = normalizeHttpOrigin(target?.url);
      const winEntry = { origin: targetOrigin, injected: false, rendererVersion: null, backendSource: null, backendVersion: null, error: null };
      let cdpClient = null;
      try {
        const cdpConnectOpts = targetOrigin ? { timeoutMs: 5000, origin: targetOrigin } : { timeoutMs: 5000 };
        cdpClient = await createCdpClientFn(target.webSocketDebuggerUrl, cdpConnectOpts);
        const evalExpr = (expression, evalTimeoutMs = 6000) => cdpClient.evaluate(expression, { timeoutMs: evalTimeoutMs });

        const isRemoteTarget = Boolean(target && typeof target.title === 'string' && /\(SSH:/i.test(target.title));
        const liveCoversOrigin = Boolean(
          liveInfo &&
          liveInfo.port &&
          liveInfo.token &&
          (isRemoteTarget || (targetOrigin && (liveInfo.origin === targetOrigin || (Array.isArray(liveInfo.origins) && liveInfo.origins.includes(targetOrigin)))))
        );
        const effectiveLiveOrigin = targetOrigin || normalizeHttpOrigin(liveInfo?.origin) || null;
        if (options.clearStaleLiveBridge) {
          await evalExpr('window.__AGContextMeterLive = null;');
        } else if (liveCoversOrigin) {
          let needsCdpBridge = isRemoteTarget;
          if (!needsCdpBridge) {
            try {
              const probeOriginForHost = normalizeHttpOrigin(liveInfo?.origin)
                || (Array.isArray(liveInfo?.origins) ? liveInfo.origins.map(normalizeHttpOrigin).find(Boolean) : null)
                || effectiveLiveOrigin;
              const liveProbeHost = formatLoopbackHostForUrl(resolveLoopbackHostFromOrigin(probeOriginForHost));
              const probeBlocked = await cdpClient.evaluateValue(
                `(async () => {
                  try {
                    if (document.title && /\\(SSH:/i.test(document.title)) return true;
                    const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
                    const t = ctrl ? setTimeout(() => ctrl.abort(), 1200) : null;
                    try {
                      await fetch('http://${liveProbeHost}:${Number(liveInfo.port)}/runtime-info', { method: 'OPTIONS', ...(ctrl ? { signal: ctrl.signal } : {}) });
                      return false;
                    } catch (e) {
                      return Boolean(e && e.name !== 'AbortError');
                    } finally {
                      if (t) clearTimeout(t);
                    }
                  } catch { return false; }
                })()`,
                { timeoutMs: 2000 }
              );
              needsCdpBridge = probeBlocked === true;
            } catch { }
          }
          if (needsCdpBridge) {
            await evalExpr('window.__AGContextMeterNeedCdpBridge = true;');
            try {
              await postLiveHttpJson(liveInfo.port, liveInfo.token, '/attach-cdp-bridge', effectiveLiveOrigin, {
                id: target.id || target.webSocketDebuggerUrl,
                url: target.url,
                title: target.title || '',
                webSocketDebuggerUrl: target.webSocketDebuggerUrl,
                isRemote: true
              }, 3500);
            } catch { }
          }
          await evalExpr('window.__AGContextMeterLive=' + JSON.stringify({
            port: liveInfo.port,
            token: liveInfo.token,
            origin: effectiveLiveOrigin,
            origins: liveInfo.origins || (liveInfo.origin ? [liveInfo.origin] : []),
            version: liveInfo.version || pkgVersion || null,
            backendSource: liveInfo.backendSource || 'live-host',
            nativePlugin: Boolean(liveInfo.nativePlugin || liveInfo.backendSource === 'native-sidecar'),
            mountMode: liveInfo.mountMode || 'dual',
            capabilities: liveInfo.capabilities || null,
            verified: liveProbeOk
          }));
        }
        await evalExpr('window.__AGContextMeterHotReloadContext=' + JSON.stringify({
          expectedVersion: pkgVersion,
          rendererBuildId: getRendererBuildId(resolveSourceRuntimeFile(bundleRoot, 'meter-renderer.js')),
          source: options.source || 'cli',
          nativePlugin: Boolean(liveInfo && (liveInfo.nativePlugin || liveInfo.backendSource === 'native-sidecar')),
          hotInjectedAt: Date.now(),
          preferLiveHost: Boolean(liveCoversOrigin && (options.preferLiveHost || liveProbeOk))
        }));

        try {
          const decScript = generateMainWorldDecoratorScript();
          if (typeof cdpClient.call === 'function') {
            await cdpClient.call('Page.enable', {}, 2500).catch(() => {});
            const stateRoot = getStateDir(options);
            const idStoreFile = path.join(stateRoot, '.new-doc-script-ids.json');
            const targetKey = String(target?.id || target?.webSocketDebuggerUrl || 'default');
            let persistedMap = {};
            try {
              if (fs.existsSync(idStoreFile)) {
                const parsed = JSON.parse(fs.readFileSync(idStoreFile, 'utf8'));
                if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) persistedMap = parsed;
              }
            } catch { }
            const prevIds = await evalExpr('Array.isArray(window.__agMeterNewDocScriptIds) ? window.__agMeterNewDocScriptIds : []', 1500).catch(() => null);
            const pageIds = Array.isArray(prevIds?.result?.value) ? prevIds.result.value : [];
            const storedIds = Array.isArray(persistedMap[targetKey]) ? persistedMap[targetKey] : [];
            const oldList = Array.from(new Set([...pageIds, ...storedIds].map(v => String(v || '')).filter(Boolean)));
            for (const oldId of oldList) {
              await cdpClient.call('Page.removeScriptToEvaluateOnNewDocument', { identifier: oldId }, 1500).catch(() => {});
            }
            const added = await cdpClient.call('Page.addScriptToEvaluateOnNewDocument', { source: decScript }, 2500).catch(() => null);
            const newId = added?.identifier ? String(added.identifier) : '';
            if (newId) {
              await evalExpr(`window.__agMeterNewDocScriptIds = [${JSON.stringify(newId)}];`, 1500).catch(() => {});
              try {
                const prunedMap = pruneNewDocScriptIdsMap(
                  persistedMap,
                  targetKey,
                  [newId],
                  MAX_NEW_DOC_SCRIPT_ID_ENTRIES
                );
                writeFileAtomicallySync(idStoreFile, JSON.stringify(prunedMap, null, 2), 'utf8');
              } catch { }
            }
          }
          await evalExpr(decScript, 2500);
        } catch { }

        if (cachedSettings) {
          await evalExpr('window.__AGContextMeterSettings=' + JSON.stringify(cachedSettings));
        }
        if (cachedChineseConfig) {
          await evalExpr('window.__AGY_CHINESE_CONFIG__=' + JSON.stringify(cachedChineseConfig));
        }
        if (cachedOfficialPluginState) {
          await evalExpr('window.__AGContextMeterOfficialPluginState=' + JSON.stringify(cachedOfficialPluginState));
        }
        if (cachedHistory) {
          await evalExpr('window.__AGContextMeterHistory=' + JSON.stringify(cachedHistory));
        }

        const evalRes = await evalExpr(bundle, 8000);
        if (evalRes && !evalRes.exceptionDetails) {
          winEntry.injected = true;
          report.injectedCount++;
          try {
            const verifyRes = await evalExpr(`(async () => {
              const api = window.__AGContextMeter;
              if (!api) return null;
              if (typeof api.verifyHotReloadAndRefreshQuota === 'function') {
                return await api.verifyHotReloadAndRefreshQuota();
              }
              return {
                rendererVersion: api.version || null,
                backendStatus: typeof api.getBackendStatusForTest === 'function' ? api.getBackendStatusForTest() : null
              };
            })()`, 6500);
            const val = verifyRes?.result?.value;
            if (val && typeof val === 'object') {
              winEntry.rendererVersion = val.rendererVersion || pkgVersion;
              winEntry.backendSource = val.backendSource || val.backendStatus?.backendSource || null;
              winEntry.backendVersion = val.backendVersion || val.backendStatus?.backendVersion || null;
              winEntry.quotaRefreshed = Boolean(val.quotaOk || val.quotaAttempted);
              if (winEntry.backendVersion && (!pkgVersion || winEntry.backendVersion === pkgVersion)) {
                report.backendVerified = true;
                report.backendSource = winEntry.backendSource;
                report.backendVersion = winEntry.backendVersion;
              }
            }
          } catch { }
        } else {
          winEntry.error = evalRes?.exceptionDetails?.text || 'eval_failed';
        }
      } catch (e) {
        winEntry.error = e.message;
      } finally {
        if (cdpClient) {
          try { cdpClient.close(); } catch { }
        }
      }
      report.windows.push(winEntry);
    }
    report.ok = report.injectedCount > 0;
    if (!report.ok && !report.reason) report.reason = 'injection_failed';
    return report;
  } catch (e) {
    report.reason = e?.message || 'unknown_error';
    return report;
  }
}

async function tryHotInject(options = {}) {
  const res = await tryHotInjectDetailed(options);
  return Boolean(res && res.ok);
}

function readProcessArgvFlagValue(flagName, argv = process.argv) {
  let found = null;
  for (let i = 0; i < argv.length; i++) {
    const token = String(argv[i] ?? '');
    if (token === flagName) {
      if (i + 1 < argv.length && !String(argv[i + 1] ?? '').startsWith('-')) {
        found = argv[i + 1];
        i++;
      }
    } else if (token.startsWith(flagName + '=')) {
      const val = token.slice(flagName.length + 1);
      if (val && !val.startsWith('-')) found = val;
    }
  }
  return found;
}

async function install(options) {
  const hasExplicitOptions = options !== undefined && options !== null && typeof options === 'object';
  const opts = hasExplicitOptions ? options : {};
  const allowProcessArgv = !hasExplicitOptions || opts.readProcessArgv === true;
  if (hasExplicitOptions) {
    if (opts.path === undefined) {
      const misnamedKey = ['asarPath', 'targetPath', 'target', 'file', 'asar'].find(k => opts[k] !== undefined);
      if (misnamedKey) {
        throw new Error(`无效的安装选项字段 "${misnamedKey}"：请使用 { path: "<app.asar>" } 指定安装目标，已拒绝回落至默认宿主路径。`);
      }
    } else if (opts.path !== null && (typeof opts.path !== 'string' || !opts.path.trim())) {
      throw new Error('安装选项 path 必须为非空字符串。');
    }
  }
  const customPath = opts.path || (allowProcessArgv ? readProcessArgvFlagValue('--path') : null);
  const explicitBackup = opts.backup || (allowProcessArgv ? readProcessArgvFlagValue('--backup') : null);

  const installed = findAsarPath(customPath);
  const macIntegrity = inspectMacAsarIntegrity(installed, {
    _platform: opts._platform,
    _existsSync: opts._existsSync,
    _readFileSync: opts._readFileSync,
    _execFileSync: opts._execFileSync
  });
  const allowMacOverride = Boolean(opts.allowIntegrityOverride || (allowProcessArgv && process.argv.includes('--force-mac-asar')));
  if (
    macIntegrity.isMacAppBundle &&
    ((opts._platform || process.platform) === 'darwin' || opts.enforceMacIntegrityCheck === true)
  ) {
    if ((macIntegrity.patchRisk === 'blocked_integrity' || macIntegrity.patchRisk === 'blocked_signature') && !allowMacOverride) {
      throw new Error(
        `[macOS 完整性保护] ${macIntegrity.reason}。\n` +
        '为避免破坏官方签名或导致客户端启动闪退，默认已中止修改磁盘 app.asar。\n' +
        '推荐方案: 请改用免改盘守护模式 `node cli.js watch`。\n' +
        '（若您明确计划自行重签或在测试环境下强行注入，可追加 `--force-mac-asar` 参数或传入 `{ allowIntegrityOverride: true }`）'
      );
    }
    if (macIntegrity.patchRisk === 'unknown_signature' && !opts.silent) {
      console.warn(`macOS 预检提醒: ${macIntegrity.reason}`);
    }
  }
  const stateDir = opts.stateDir ? path.resolve(String(opts.stateDir)) : getStateDir();
  if (
    process.env.AG_METER_TEST_MODE === '1' &&
    opts.allowNonIsolatedInTest !== true &&
    (!isIsolatedTestPath(stateDir) || !isIsolatedTestPath(installed))
  ) {
    throw new Error(`测试模式禁止写入非隔离安装目标或状态目录: stateDir=${stateDir}, target=${installed}`);
  }
  const rawFsForPreflight = opts._rawFs || getRawFs();
  if (opts.skipWritableProbe !== true) {
    probeTargetDirectoryWritable(installed, rawFsForPreflight);
  }
  options = opts;
  let sourceArchive = installed;
  let previousManifest = null;
  const manifestPath = path.join(stateDir, 'installation.json');
  const legacyManifestPath = path.join(__dirname, 'installation.json');
  const activeManifestPath = fs.existsSync(manifestPath)
    ? manifestPath
    : (fs.existsSync(legacyManifestPath) ? legacyManifestPath : null);

  if (activeManifestPath) {
    try { previousManifest = JSON.parse(fs.readFileSync(activeManifestPath, 'utf8')); } catch { }
  }

  const fileLock = acquireFileLock(installed, 6000, { stateDir });

  try {
    if (explicitBackup !== undefined && explicitBackup !== null) {
      const resolvedBackup = path.resolve(String(explicitBackup).trim());
      if (!fs.existsSync(resolvedBackup) || !fs.statSync(resolvedBackup).isFile()) {
        throw new Error(`指定的 --backup 文件不存在或无效: ${resolvedBackup}`);
      }
      let bHostVer = null;
      let bUtils = null;
      try {
        bHostVer = JSON.parse(extractAsarFile(resolvedBackup, 'package.json').toString('utf8')).version;
        bUtils = extractAsarFile(resolvedBackup, 'dist/utils.js').toString('utf8');
      } catch (e) {
        throw new Error(`指定的 --backup 文件无法被解析为合法 ASAR 归档: ${e.message}`);
      }
      let tHostVer = null;
      try {
        tHostVer = JSON.parse(extractAsarFile(installed, 'package.json').toString('utf8')).version;
      } catch { }
      if (bHostVer && tHostVer && bHostVer !== tHostVer) {
        throw new Error(`指定的 --backup 宿主版本 (v${bHostVer}) 与当前目标宿主版本 (v${tHostVer}) 不匹配，拒绝跨版本还原。`);
      }
      if (bUtils.includes('installContextMeter') || bUtils.includes(TAGS.METER_UTILS_START)) {
        throw new Error('指定的 --backup 文件包含本插件修改痕迹，不能作为原版基底。');
      }
      if (!verifyCleanStructure(bUtils)) {
        throw new Error('指定的 --backup 文件的 dist/utils.js 缺少标准宿主标记或语法校验未通过。');
      }
      sourceArchive = resolvedBackup;
      console.log(`已校验并使用指定的备份文件 (${path.basename(resolvedBackup)}) 作为打包基底。`);
    }

    let inPlaceCleanedUtils = null;
    let inPlaceCleanedPreload = null;

    if (sourceArchive === installed) {
      let currentUtilsRaw = null;
      let currentPreloadRaw = null;
      let targetHostVer = null;
      try {
        currentUtilsRaw = extractAsarFile(installed, 'dist/utils.js').toString('utf8');
        currentPreloadRaw = extractAsarFile(installed, 'dist/preload.js').toString('utf8');
        targetHostVer = JSON.parse(extractAsarFile(installed, 'package.json').toString('utf8')).version;
      } catch (e) {
        throw new Error(`无法解析当前目标 ASAR 内容: ${e.message}`);
      }

      const hasPluginTrace = currentUtilsRaw.includes('installContextMeter') ||
        currentUtilsRaw.includes(TAGS.METER_UTILS_START) ||
        currentUtilsRaw.includes(TAGS.PROXY_START) ||
        currentPreloadRaw.includes(TAGS.CHINESE_START);

      if (!hasPluginTrace) {
        sourceArchive = installed;
      } else {
        const isKnownInstallation = Boolean(
          previousManifest &&
          previousManifest.installed &&
          normalizeTargetPathForCompare(previousManifest.installed) === normalizeTargetPathForCompare(installed)
        );

        if (!isKnownInstallation && !explicitBackup) {
          throw new Error(
            '当前 ASAR 包含未知的补丁修改痕迹且哈希不匹配安装记录，且结构无法安全解构或本地未找到通过校验的官方原版备份。为保护宿主文件安全，已安全中止安装。\n' +
            '可执行的恢复路径：\n' +
            '1. 若您持有官方原版备份文件，请使用 --backup <path-to-clean-base.asar> 指定；\n' +
            '2. 或重新运行 Antigravity 官方安装程序执行修复以恢复纯净 ASAR，随后重新安装本插件。'
          );
        }

        const potentialCleanUtils = cleanUtilsSource(currentUtilsRaw);
        const potentialCleanPreload = cleanPreloadSource(currentPreloadRaw);

        if (verifyCleanStructure(potentialCleanUtils)) {
          inPlaceCleanedUtils = potentialCleanUtils;
          inPlaceCleanedPreload = potentialCleanPreload;
          sourceArchive = installed;
          console.log('检测到旧补丁记录，已原位移除旧插件挂载并保留宿主原有修改与构建内容。');
        } else {
          let matchedBackup = null;
          if (previousManifest) {
            const isSameTarget = Boolean(previousManifest.installed && normalizeTargetPathForCompare(previousManifest.installed) === normalizeTargetPathForCompare(installed));
            if (isSameTarget) {
              if (previousManifest.backup && fs.existsSync(previousManifest.backup) && shaFileCached(previousManifest.backup, fs) === previousManifest.originalSha256) {
                matchedBackup = previousManifest.backup;
              } else if (previousManifest.previousInstalledBackup && fs.existsSync(previousManifest.previousInstalledBackup) && shaFileCached(previousManifest.previousInstalledBackup, fs) === previousManifest.previousInstalledSha256) {
                matchedBackup = previousManifest.previousInstalledBackup;
              }
              if (matchedBackup) {
                let bVer = null;
                let bClean = false;
                try {
                  bVer = JSON.parse(extractAsarFile(matchedBackup, 'package.json').toString('utf8')).version;
                  const bUtils = extractAsarFile(matchedBackup, 'dist/utils.js').toString('utf8');
                  bClean = verifyCleanStructure(bUtils);
                } catch { }
                if (bVer && targetHostVer && bVer === targetHostVer && bClean) {
                  sourceArchive = matchedBackup;
                  console.log(`已使用与当前宿主版本 (v${bVer}) 匹配的原版备份 (${path.basename(matchedBackup)}) 重新安装。`);
                }
              }
            }
          }

          if (sourceArchive === installed) {
            throw new Error(
              '当前 ASAR 包含未知的补丁修改痕迹且哈希不匹配安装记录，且结构无法安全解构或本地未找到通过校验的官方原版备份。为保护宿主文件安全，已安全中止安装。\n' +
              '可执行的恢复路径：\n' +
              '1. 若您持有官方原版备份文件，请使用 --backup <path-to-clean-base.asar> 指定；\n' +
              '2. 或重新运行 Antigravity 官方安装程序执行修复以恢复纯净 ASAR，随后重新安装本插件。'
            );
          }
        }
      }
    }

    const modulesConfig = loadModulesConfig({ stateDir });
    if (options.modules) {
      if (options.modules.meter) Object.assign(modulesConfig.modules.meter, options.modules.meter);
      if (options.modules.chinese) {
        Object.assign(modulesConfig.modules.chinese, options.modules.chinese);
        if (options.modules.chinese.language === undefined && typeof options.modules.chinese.enabled === 'boolean') {
          modulesConfig.modules.chinese.language = options.modules.chinese.enabled ? 'zh-CN' : 'en';
        }
      }
      if (options.modules.proxy) Object.assign(modulesConfig.modules.proxy, options.modules.proxy);
    }
    if (allowProcessArgv) {
      if (process.argv.includes('--enable-chinese')) {
        modulesConfig.modules.chinese.enabled = true;
        modulesConfig.modules.chinese.language = 'zh-CN';
      }
      if (process.argv.includes('--disable-chinese')) {
        modulesConfig.modules.chinese.enabled = false;
        modulesConfig.modules.chinese.language = 'en';
      }
      if (process.argv.includes('--enable-proxy')) modulesConfig.modules.proxy.enabled = true;
      if (process.argv.includes('--disable-proxy')) modulesConfig.modules.proxy.enabled = false;
      const argvProxyUrl = readProcessArgvFlagValue('--proxy-url');
      if (argvProxyUrl) {
        modulesConfig.modules.proxy.proxyUrl = argvProxyUrl;
      }
    }
    const version = JSON.parse(extractAsarFile(sourceArchive, 'package.json').toString('utf8')).version;
    const stamp = new Date().toISOString().replace(/[:.]/g, '-') + '-' + Math.random().toString(36).slice(2, 8);
    const backupDir = path.join(stateDir, 'backups');
    const snapshotDir = path.join(backupDir, 'snapshots');
    fs.mkdirSync(snapshotDir, { recursive: true });

    const rawFs = options._rawFs || getRawFs();
    const currentInstalledSha = shaFileCached(installed, rawFs);
    const snapshotFile = path.join(snapshotDir, `app-${version}-preinstall-${stamp}-${currentInstalledSha.slice(0, 8)}.asar`);
    rawFs.copyFileSync(installed, snapshotFile);

    const resolvedBackup = resolveExistingBaseBackupPath(backupDir, version, installed, rawFs);
    const targetKey = resolvedBackup.targetKey;
    const backup = resolvedBackup.primaryPath;

    const isReadableAsar = (filePath) => {
      try {
        if (!filePath || !rawFs.existsSync(filePath)) return false;
        const pkgBuf = extractAsarFile(filePath, 'package.json');
        const pkg = JSON.parse(pkgBuf.toString('utf8'));
        return Boolean(pkg && pkg.name);
      } catch {
        return false;
      }
    };

    const sourceIsCleanHostAsar = !extractAsarFile(sourceArchive, 'dist/utils.js').toString('utf8').includes('installContextMeter');
    if (!isReadableAsar(backup)) {
      if (
        resolvedBackup.usedLegacyFallback &&
        resolvedBackup.backupPath !== backup &&
        isReadableAsar(resolvedBackup.backupPath) &&
        !extractAsarFile(resolvedBackup.backupPath, 'dist/utils.js').toString('utf8').includes('installContextMeter')
      ) {
        rawFs.copyFileSync(resolvedBackup.backupPath, backup);
      } else if (sourceArchive !== installed && isReadableAsar(sourceArchive)) {
        rawFs.copyFileSync(sourceArchive, backup);
      } else if (sourceIsCleanHostAsar) {
        rawFs.copyFileSync(sourceArchive, backup);
      }
    } else if (sourceArchive === installed && sourceIsCleanHostAsar) {
      const backupSha = shaFileCached(backup, rawFs);
      if (backupSha !== currentInstalledSha) {
        rawFs.copyFileSync(sourceArchive, backup);
        invalidateFileSha256Cache(backup);
      }
    }

    const staging = path.join(os.tmpdir(), `ag-context-meter-pkg-${stamp}`);
    const packed = path.join(os.tmpdir(), `ag-context-meter-${stamp}.asar`);

    try {
      fs.mkdirSync(staging, { recursive: true });
      clearAsarCache(sourceArchive);
      extractAllAsar(sourceArchive, staging);

      let cleanUtils = cleanUtilsSource(inPlaceCleanedUtils || extractAsarFile(sourceArchive, 'dist/utils.js').toString('utf8'));
      let cleanPreload = cleanPreloadSource(inPlaceCleanedPreload || extractAsarFile(sourceArchive, 'dist/preload.js').toString('utf8'));

      const cleanDiag = diagnoseCleanStructure(cleanUtils);
      if (!cleanDiag.ok) {
        throw new Error(`清洗后的 utils.js 结构校验未通过 (Unexpected createWindow/setupNodeWrapper) [stage=${cleanDiag.stage}]: ${cleanDiag.reason}，中止写入以保护宿主环境。`);
      }

      let finalUtils = cleanUtils;
      let finalPreload = cleanPreload;

      const isPureMeterOnly = Boolean(options.pureMeterOnly || (allowProcessArgv && process.argv.includes('--pure-meter-only')));

      const shouldInjectProxy = !isPureMeterOnly && options.injectProxy !== false && (
        modulesConfig.modules.proxy.enabled || options.injectProxy === true
      );
      if (shouldInjectProxy) {
        const proxyCode = generateProxyUtilsCode(modulesConfig.modules.proxy);
        finalUtils = proxyCode + '\n' + finalUtils;
      }

      if (modulesConfig.modules.meter.enabled) {
        const meterUtils = generateMeterUtilsCode();
        finalUtils = finalUtils
          .replace('"use strict";', () => `"use strict";\n${meterUtils.headerProxyHook}`)
          .replace('function setupNodeWrapper(env) {', () => `function setupNodeWrapper(env) {${meterUtils.nodeWrapperHook}`)
          .replace("titleBarStyle: 'hidden',", () => `titleBarStyle: 'hidden',${meterUtils.menuBarOption}`);
        finalUtils = injectWindowLoadHook(finalUtils, meterUtils.windowLoadHook);

        const hubGuardSig = 'async function invokeWindowLoadUrl(win, url) {';
        if (finalUtils.split(hubGuardSig).length === 2 && !finalUtils.includes('resolveStaleHubUrlBeforeLoad')) {
          finalUtils = finalUtils.replace(hubGuardSig, () => hubGuardSig + meterUtils.hubUrlGuard);
        }

        const createWinSig = 'function createWindow(url, storageManager, options) {';
        if (finalUtils.includes(createWinSig) && !finalUtils.includes('__agDefaultStorageManager')) {
          finalUtils = finalUtils.replace(createWinSig, createWinSig + meterUtils.storageFallback);
        }
        if (finalUtils.includes('wins[0].focus();') && !finalUtils.includes('ensureMeterInjected(wins[0]')) {
          finalUtils = finalUtils.replace('wins[0].focus();', 'wins[0].focus();' + meterUtils.focusHook);
        }
        if (finalUtils.includes('createWindow(`${constants_1.WINDOW_ORIGIN}:${port}/`);') && !finalUtils.includes('ensureMeterInjected(_mWin')) {
          finalUtils = finalUtils.replace('createWindow(`${constants_1.WINDOW_ORIGIN}:${port}/`);', 'const _mWin = createWindow(`${constants_1.WINDOW_ORIGIN}:${port}/`);' + meterUtils.createHook);
        }

        finalPreload += generateMeterPreloadCode();
      }

      const shouldInjectChinese = !isPureMeterOnly && (modulesConfig.modules.chinese.enabled ||
        modulesConfig.modules.chinese.brandTitle !== 'english' || options.injectChinese === true);
      if (shouldInjectChinese) {
        const homeDir = os.homedir();
        const localAppDir = process.platform === 'win32'
          ? (process.env.LOCALAPPDATA || path.join(homeDir, 'AppData', 'Local'))
          : (process.platform === 'darwin'
            ? path.join(homeDir, 'Library', 'Application Support')
            : (process.env.XDG_STATE_HOME || path.join(homeDir, '.local', 'state')));
        const dictCandidates = [
          path.join(__dirname, 'i18n', 'zh-CN.json'),
          path.join(__dirname, 'src', 'i18n', 'zh-CN.json'),
          path.join(__dirname, 'dist', 'i18n', 'zh-CN.json'),
          path.join(__dirname, '..', 'i18n', 'zh-CN.json'),
          path.join(localAppDir, 'AntigravityContextMeter', 'i18n', 'zh-CN.json')
        ];
        const runtimeCandidates = [
          path.join(__dirname, 'i18n', 'i18n-runtime.js'),
          path.join(__dirname, 'src', 'i18n', 'i18n-runtime.js'),
          path.join(__dirname, 'dist', 'i18n', 'i18n-runtime.js'),
          path.join(__dirname, '..', 'i18n', 'i18n-runtime.js'),
          path.join(localAppDir, 'AntigravityContextMeter', 'i18n', 'i18n-runtime.js')
        ];
        const dictP = dictCandidates.find(p => fs.existsSync(p));
        const rtP = runtimeCandidates.find(p => fs.existsSync(p));
        if (dictP && rtP) {
          const dictContent = fs.readFileSync(dictP, 'utf8');
          const runtimeContent = fs.readFileSync(rtP, 'utf8');
          finalPreload += generateChinesePreloadCode(dictContent, runtimeContent);
        } else {
          throw new Error('未找到客户端汉化字典 (zh-CN.json) 或运行时脚本 (i18n-runtime.js)，拒绝在缺少必要资源时完成安装。');
        }
      }

      if (!validateSyntax(finalUtils, 'dist/utils.js')) {
        throw new Error('注入后生成的 dist/utils.js 未通过 JavaScript 语法编译断言，中止写入以保护宿主安全。');
      }
      if (!validateSyntax(finalPreload, 'dist/preload.js')) {
        throw new Error('注入后生成的 dist/preload.js 未通过 JavaScript 语法编译断言，中止写入以保护宿主安全。');
      }

      fs.writeFileSync(path.join(staging, 'dist', 'utils.js'), finalUtils, 'utf8');
      fs.writeFileSync(path.join(staging, 'dist', 'preload.js'), finalPreload, 'utf8');

      let patchedLanguageServer = false;
      const lsFilePath = path.join(staging, 'dist', 'languageServer.js');
      if (modulesConfig.modules.meter.enabled && fs.existsSync(lsFilePath)) {
        try {
          const rawLs = fs.readFileSync(lsFilePath, 'utf8');
          const lsRes = injectCustomModelsLsHook(rawLs);
          if (lsRes && lsRes.injected && typeof lsRes.source === 'string') {
            fs.writeFileSync(lsFilePath, lsRes.source, 'utf8');
            patchedLanguageServer = true;
          }
        } catch {
          patchedLanguageServer = false;
        }
      }

      const { PROJECT_VERSION } = require('./modules-config');
      const pkgVersion = PROJECT_VERSION;

      for (const file of additions) {
        const srcP = resolveSourceRuntimeFile(DEFAULT_SOURCE_ROOT, file);
        if (fs.existsSync(srcP) && !fs.statSync(srcP).isDirectory()) {
          if (file === 'modules-config.js' && pkgVersion) {
            const rawModCfg = fs.readFileSync(srcP, 'utf8');
            const syncedModCfg = rawModCfg.replace(
              /const FALLBACK_PROJECT_VERSION = '[^']*';/,
              `const FALLBACK_PROJECT_VERSION = '${String(pkgVersion).replace(/'/g, '')}';`
            );
            fs.writeFileSync(path.join(staging, 'dist', file), syncedModCfg, 'utf8');
          } else {
            fs.copyFileSync(srcP, path.join(staging, 'dist', file));
          }
        } else {
          const inStaging = path.join(staging, 'dist', file);
          if (!fs.existsSync(inStaging)) {
            throw new Error(`缺少必需的模块依赖文件: ${file}，拒绝生成不完整的 ASAR 归档！`);
          }
        }
      }

      const i18nSrcDir = [
        path.join(__dirname, 'i18n'),
        path.join(DEFAULT_SOURCE_ROOT, 'i18n')
      ].find(p => fs.existsSync(p));
      if (i18nSrcDir) {
        const i18nDstDir = path.join(staging, 'dist', 'i18n');
        fs.mkdirSync(i18nDstDir, { recursive: true });
        for (const item of ['zh-CN.json', 'i18n-runtime.js']) {
          const itemP = path.join(i18nSrcDir, item);
          if (fs.existsSync(itemP)) fs.copyFileSync(itemP, path.join(i18nDstDir, item));
        }
      }

      const rehydrateScriptsToPack = ['rehydrate_after_compact.py', 'empty_response_guard.py', 'silent_turn_nudge.py'];
      for (const rhScriptName of rehydrateScriptsToPack) {
        const rehydrateSrcCandidates = [
          path.join(__dirname, 'rehydrate', rhScriptName),
          path.join(__dirname, 'dist', 'rehydrate', rhScriptName),
          path.join(__dirname, '..', 'rehydrate', rhScriptName)
        ];
        const rehydrateSrcP = rehydrateSrcCandidates.find(p => fs.existsSync(p));
        if (rehydrateSrcP) {
          const rehydrateDstDir = path.join(staging, 'dist', 'rehydrate');
          fs.mkdirSync(rehydrateDstDir, { recursive: true });
          fs.copyFileSync(rehydrateSrcP, path.join(rehydrateDstDir, rhScriptName));
        }
      }

      const autoguardSrcCandidates = [
        path.join(__dirname, 'autoguard', 'auto_guard_hook.js'),
        path.join(__dirname, 'dist', 'autoguard', 'auto_guard_hook.js'),
        path.join(__dirname, '..', 'autoguard', 'auto_guard_hook.js')
      ];
      const autoguardSrcP = autoguardSrcCandidates.find(p => fs.existsSync(p));
      if (autoguardSrcP) {
        const autoguardDstDir = path.join(staging, 'dist', 'autoguard');
        fs.mkdirSync(autoguardDstDir, { recursive: true });
        fs.copyFileSync(autoguardSrcP, path.join(autoguardDstDir, 'auto_guard_hook.js'));
      }

      fs.writeFileSync(path.join(staging, 'dist', 'meter-manifest.json'), JSON.stringify({
        version: pkgVersion,
        hostVersion: version,
        updatedAt: new Date().toISOString()
      }, null, 2), 'utf8');

      const originalEntries = asar.listPackage(sourceArchive);
      const unpackedPaths = collectUnpackedPaths(asar, sourceArchive);
      if (unpackedPaths.size > 0) {
        await builtinAsar.createPackageWithOptions(staging, packed, { unpackedPaths });
      } else {
        await builtinAsar.createPackageWithOptions(staging, packed, {});
      }

      let verified = 0;
      const allowedChanges = [
        'dist/utils.js',
        'dist/preload.js',
        ...(patchedLanguageServer ? ['dist/languageServer.js'] : []),
        'dist/meter-manifest.json',
        'dist/i18n/zh-CN.json',
        'dist/i18n/i18n-runtime.js',
        'dist/rehydrate/rehydrate_after_compact.py',
        'dist/rehydrate/empty_response_guard.py',
        'dist/rehydrate/silent_turn_nudge.py',
        'dist/autoguard/auto_guard_hook.js',
        ...additions.map(f => 'dist/' + f)
      ].map(p => path.normalize(p));
      for (const file of originalEntries) {
        const name = path.normalize(file.slice(1));
        let before = null;
        let after = null;
        try { before = asar.statFile(sourceArchive, name); } catch {}
        try { after = asar.statFile(packed, name); } catch {}
        if (!before || before.files || before.link) continue;
        if (!after) throw new Error(`Target missing file after pack: ${name}`);
        if (!!before.unpacked !== !!after.unpacked) throw new Error(`Unpack flag changed: ${name}`);
        const isAllowed =
          allowedChanges.includes(name) ||
          name.startsWith('dist' + path.sep + 'i18n' + path.sep) ||
          name.startsWith('dist' + path.sep + 'rehydrate' + path.sep) ||
          name.startsWith('dist' + path.sep + 'autoguard' + path.sep) ||
          name.startsWith('dist' + path.sep + 'assets' + path.sep);
        if (!isAllowed) {
          if (!before.unpacked) {
            if (sha(asar.extractFile(sourceArchive, name)) !== sha(asar.extractFile(packed, name))) {
              throw new Error(`Unexpected file change: ${name}`);
            }
          } else {
            let bBuf = null;
            let aBuf = null;
            try { bBuf = builtinAsar.extractFile(sourceArchive, name); } catch {}
            try { aBuf = builtinAsar.extractFile(packed, name); } catch {}
            if (bBuf && aBuf && sha(bBuf) !== sha(aBuf)) {
              throw new Error(`Unexpected unpacked file change: ${name}`);
            }
          }
        }
        verified++;
      }

      const isSameTargetManifest = Boolean(
        previousManifest?.installed &&
        normalizeTargetPathForCompare(previousManifest.installed) === normalizeTargetPathForCompare(installed)
      );
      const isSameTargetAndVersion = Boolean(isSameTargetManifest && previousManifest?.version && previousManifest.version === version);
      const previousInstalledBackup = (isSameTargetAndVersion && previousManifest?.previousInstalledBackup && fs.existsSync(previousManifest.previousInstalledBackup))
        ? previousManifest.previousInstalledBackup
        : path.join(backupDir, `pre-meter-${version}-${targetKey}.asar`);

      if (isReadableAsar(backup) && (!isReadableAsar(previousInstalledBackup) || (sourceArchive === installed && sourceIsCleanHostAsar))) {
        try {
          rawFs.copyFileSync(backup, previousInstalledBackup);
          invalidateFileSha256Cache(previousInstalledBackup);
        } catch { }
      }
      const previousInstalledSha256 = isReadableAsar(previousInstalledBackup) ? shaFileCached(previousInstalledBackup, rawFs) : null;
      const origSha = isReadableAsar(backup) ? shaFileCached(backup, rawFs) : (previousInstalledSha256 || previousManifest?.originalSha256);

      const prevBackupsByVersion = (isSameTargetManifest && previousManifest?.backupsByVersion && typeof previousManifest.backupsByVersion === 'object')
        ? { ...previousManifest.backupsByVersion }
        : {};
      if (version && isReadableAsar(backup)) {
        prevBackupsByVersion[version] = {
          backup,
          sha256: origSha,
          recordedAt: new Date().toISOString()
        };
      }

      const prevTargets = (previousManifest?.targets && typeof previousManifest.targets === 'object')
        ? { ...previousManifest.targets }
        : {};
      const patchedSha256 = shaFileUncached(packed, rawFs);
      const nowInstalledIso = new Date().toISOString();
      prevTargets[targetKey] = {
        targetKey,
        installed,
        version,
        meterVersion: pkgVersion,
        backup,
        previousInstalledBackup,
        previousInstalledSha256,
        originalSha256: origSha,
        patchedSha256,
        backupsByVersion: prevBackupsByVersion,
        installedAt: nowInstalledIso,
        updatedAt: nowInstalledIso,
        uninstalled: false,
        restoredAt: null
      };

      const manifest = {
        meterVersion: pkgVersion,
        version,
        installed,
        installerDir: DEFAULT_SOURCE_ROOT,
        cliPath: path.join(DEFAULT_SOURCE_ROOT, 'cli.js'),
        backup,
        previousInstalledBackup,
        previousInstalledSha256,
        originalSha256: origSha,
        patchedSha256,
        originalFilesVerified: verified,
        added: additions.map(f => 'dist/' + f),
        modified: patchedLanguageServer ? ['dist/utils.js', 'dist/preload.js', 'dist/languageServer.js'] : ['dist/utils.js', 'dist/preload.js'],
        installedAt: nowInstalledIso,
        uninstalled: false,
        restoredAt: null,
        enabledModules: Object.entries(modulesConfig.modules).filter(([, v]) => v.enabled).map(([k]) => k),
        backupsByVersion: prevBackupsByVersion,
        targets: prevTargets,
        ...(macIntegrity.isMacAppBundle ? { macAsarIntegrity: macIntegrity } : {})
      };

      let installCommitted = false;
      let targetModified = false;
      let replacedManifest = false;
      const priorManifestBytes = fs.existsSync(manifestPath) ? fs.readFileSync(manifestPath) : null;
      const installedBaseName = path.basename(installed);
      const installedDir = path.dirname(installed);
      cleanupStaleTempFiles(installedDir, {
        prefixes: [`${installedBaseName}.ag-install-`, `${installedBaseName}.ag-install-rollback-`],
        suffix: '.tmp',
        rawFs
      });
      cleanupStaleTempFiles(os.tmpdir(), {
        prefixes: ['ag-context-meter-tmp-'],
        suffix: '.asar',
        rawFs
      });
      const tempReplacement = path.join(installedDir, `${installedBaseName}.ag-install-${stamp}.tmp`);

      try {
        rawFs.copyFileSync(packed, tempReplacement);
        if (shaFileUncached(tempReplacement, rawFs) !== manifest.patchedSha256) {
          throw new Error('Packed temporary file checksum mismatch; aborting before touching target.');
        }

        try {
          if (typeof rawFs.renameSync === 'function') {
            try {
              rawFs.renameSync(tempReplacement, installed);
              targetModified = true;
            } catch (renameErr) {
              if (renameErr && renameErr.code === 'EXDEV') {
                targetModified = true;
                rawFs.copyFileSync(tempReplacement, installed);
              } else {
                throw renameErr;
              }
            }
          } else {
            targetModified = true;
            rawFs.copyFileSync(tempReplacement, installed);
          }
          invalidateFileSha256Cache(installed);
          clearAsarCache(installed);
        } catch (err) {
          if (err && (err.code === 'EBUSY' || err.code === 'EPERM' || err.code === 'EACCES')) {
            const lockErr = new Error(`无法写入目标文件 (${installed})：文件正被运行中的 Antigravity 锁定。请先完全退出 Antigravity 客户端后再运行！`);
            lockErr.code = err.code;
            lockErr.asarLocked = true;
            throw lockErr;
          }
          throw err;
        } finally {
          try { if (rawFs.existsSync(tempReplacement)) rawFs.unlinkSync(tempReplacement); } catch { }
        }

        if (shaFileUncached(installed, rawFs) !== manifest.patchedSha256) {
          throw new Error('Installed checksum mismatch');
        }

        const extractedLauncher = extractAsarFile(installed, 'dist/meter-cli-launcher.js').toString('utf8');
        const localLauncherCandidates = [
          path.join(__dirname, 'meter-cli-launcher.js'),
          path.join(__dirname, '..', 'meter-cli-launcher.js')
        ];
        const localLauncherPath = localLauncherCandidates.find(p => fs.existsSync(p));
        const installedLauncherSha = sha(Buffer.from(extractedLauncher, 'utf8'));
        if (localLauncherPath) {
          const localLauncherSha = shaFileCached(localLauncherPath, fs);
          if (installedLauncherSha !== localLauncherSha) {
            throw new Error(`ASAR 内 meter-cli-launcher.js 哈希核验失败 (ASAR: ${installedLauncherSha}, Local: ${localLauncherSha})`);
          }
        }
        if (extractedLauncher.includes("spawnSync('powershell.exe'") || extractedLauncher.includes('timeout: 8000')) {
          throw new Error('ASAR 内仍然残留旧版同步 PowerShell 启动逻辑，拒绝完成安装！');
        }
        if (!extractedLauncher.includes('0.8.4-helper-v2')) {
          throw new Error('ASAR 内未包含最新的 LAUNCHER_VERSION 标识，拒绝完成安装！');
        }

        const extractedMain = extractAsarFile(installed, 'dist/meter-main.js').toString('utf8');
        const localMainCandidates = [
          path.join(__dirname, 'meter-main.js'),
          path.join(__dirname, '..', 'meter-main.js')
        ];
        const localMainPath = localMainCandidates.find(p => fs.existsSync(p));
        const installedMainSha = sha(Buffer.from(extractedMain, 'utf8'));
        if (localMainPath) {
          const localMainSha = shaFileCached(localMainPath, fs);
          if (installedMainSha !== localMainSha) {
            throw new Error(`ASAR 内 meter-main.js 哈希核验失败 (ASAR: ${installedMainSha}, Local: ${localMainSha})`);
          }
        }

        let helperSha = null;
        let builtHelperTempDir = null;
        const effectiveHelperPlatform = options._platform || process.platform;
        if (effectiveHelperPlatform === 'win32') {
          let netfxReady = true;
          const { checkNetFramework45Available } = require('./meter-cli-launcher');
          try {
            const netfxCheck = typeof options._checkNetFx === 'function'
              ? options._checkNetFx()
              : checkNetFramework45Available({
                _platform: options._platform,
                _queryRegistry: options._queryRegistry,
                _execFileSync: options._execFileSync,
                _env: options._env
              });
            netfxReady = Boolean(netfxCheck && netfxCheck.available);
          } catch {
            netfxReady = false;
          }
          if (!netfxReady) {
            try {
              const staleHelper = path.join(stateDir, 'cli-window-helper.exe');
              if (fs.existsSync(staleHelper)) fs.unlinkSync(staleHelper);
            } catch { }
            if (!options.silent) {
              console.log('未检测到可用的 .NET Framework 4.5+ 运行时，已跳过 cli-window-helper.exe 部署，CLI 将自动使用标准控制台启动.');
            }
          } else {
            try {
              const helperCandidates = [
                path.join(__dirname, 'scripts', 'cli-window-helper.exe'),
                path.join(__dirname, '..', 'scripts', 'cli-window-helper.exe'),
                path.join(stateDir, 'cli-window-helper.exe'),
                path.join(path.dirname(installed), 'bin', 'cli-window-helper.exe')
              ];
              let helperSrc = null;
              if (!options.customAsarPath && !isIsolatedTestPath(installed)) {
                const csSrc = [
                  path.join(DEFAULT_SOURCE_ROOT, 'scripts', 'cli-window-helper.cs'),
                  path.join(__dirname, 'scripts', 'cli-window-helper.cs')
                ].find(p => fs.existsSync(p));
                if (csSrc) {
                  try {
                    const packModPath = fs.existsSync(path.join(DEFAULT_SOURCE_ROOT, 'scripts', 'package-release.js'))
                      ? path.join(DEFAULT_SOURCE_ROOT, 'scripts', 'package-release.js')
                      : './scripts/package-release';
                    const { ensureWindowsHelper } = require(packModPath);
                    const built = ensureWindowsHelper({ rootDir: DEFAULT_SOURCE_ROOT });
                    if (built?.helperPath && fs.existsSync(built.helperPath)) {
                      helperSrc = built.helperPath;
                      builtHelperTempDir = built.tempDir || null;
                    }
                  } catch { }
                }
              }
              if (!helperSrc) {
                helperSrc = helperCandidates.find(p => fs.existsSync(p));
              }
              if (helperSrc) {
                helperSha = shaFileCached(helperSrc, fs);
                const deployedHelperPath = path.join(stateDir, 'cli-window-helper.exe');
                if (deployedHelperPath !== helperSrc) {
                  fs.copyFileSync(helperSrc, deployedHelperPath);
                }
                const deployedSha = shaFileUncached(deployedHelperPath, fs);
                if (deployedSha !== helperSha) {
                  throw new Error(`部署的 helper 哈希不一致 (目标: ${deployedSha}, 源: ${helperSha})`);
                }
                const resBinDir = path.join(path.dirname(installed), 'bin');
                if (fs.existsSync(resBinDir)) {
                  try {
                    fs.copyFileSync(helperSrc, path.join(resBinDir, 'cli-window-helper.exe'));
                  } catch { }
                }
              }
            } finally {
              if (builtHelperTempDir) {
                try { fs.rmSync(builtHelperTempDir, { recursive: true, force: true }); } catch { }
              }
            }
          }
        }

        manifest.verifiedLauncherSha256 = installedLauncherSha;
        manifest.verifiedMainSha256 = installedMainSha;
        manifest.helperSha256 = helperSha;
        let nativeInstallRes = { ok: true, skipped: true, sha256: null };
        try {
          const { installNativeBinary } = require('./native-bin');
          nativeInstallRes = installNativeBinary({
            sourceRoot: DEFAULT_SOURCE_ROOT,
            stateDir,
            platform: effectiveHelperPlatform
          });
        } catch { }
        manifest.nativeSha256 = nativeInstallRes?.sha256 || null;
        manifest.nativeSkipped = Boolean(nativeInstallRes?.skipped);
        manifest.verifiedAt = new Date().toISOString();

        cleanupStaleBundleLockFile(installed);
        const macResign = resignMacAppBundleIfNeeded(installed, macIntegrity, {
          _platform: options._platform,
          _existsSync: options._existsSync,
          _execFileSync: options._execFileSync,
          skipMacResign: options.skipMacResign,
          codesignBin: options.codesignBin
        });
        if (macResign.attempted) {
          manifest.macResign = macResign;
          logMacBundleResignResult(macResign, { silent: options.silent });
        }

        writeFileAtomicallySync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');
        replacedManifest = true;
        saveModulesConfig(modulesConfig, { stateDir });

        installCommitted = true;
        try {
          pruneSnapshotsDir(snapshotDir, { maxKeep: options.maxSnapshots, keepPath: snapshotFile, rawFs });
        } catch { }
        const installedRendererBuildId = getRendererBuildId(path.join(__dirname, 'meter-renderer.js'));
        let guardSyncResult = null;
        try {
          const { syncLiveRuntimeBundle, cleanupUpgradeLedgerBackups } = require('./meter-collector');
          syncLiveRuntimeBundle(DEFAULT_SOURCE_ROOT, { version: manifest.meterVersion, stateDir });
          if (!options.customAsarPath && !isIsolatedTestPath(installed)) {
            cleanupUpgradeLedgerBackups({ keep: 1, stateDir });
          }
        } catch { }
        try {
          const { syncGuardStateAfterInstall, refreshActiveTargetGuardAfterInstall, enableHostGuard, appendGuardDiagnosticLog } = require('./host-guard');
          const effPlatform = options._platform || options.platform || process.platform;
          guardSyncResult = syncGuardStateAfterInstall({
            stateDir,
            targetKey,
            targetPath: installed,
            hostVersion: version,
            meterVersion: manifest.meterVersion,
            asarSha256: manifest.patchedSha256,
            diskRendererBuildId: installedRendererBuildId
          });
          const hostGuardDisabledByEnv = process.env.AG_HOST_GUARD_DISABLED === '1';
          let refreshRes = null;
          if (options.skipGuardRefresh !== true && !hostGuardDisabledByEnv) {
            refreshRes = await refreshActiveTargetGuardAfterInstall({
              stateDir,
              platform: effPlatform,
              isNativePlugin: false,
              targetKey,
              asarPath: installed,
              sourceDir: DEFAULT_SOURCE_ROOT,
              hostVersion: version,
              meterVersion: manifest.meterVersion,
              asarSha256: manifest.patchedSha256,
              diskRendererBuildId: installedRendererBuildId,
              exec: options.exec,
              nodePath: options.nodePath,
              registerAutostart: options.registerAutostart,
              spawnDaemon: options.spawnDaemon,
              verifyDaemonStartup: options.verifyDaemonStartup,
              allowNonIsolatedInTest: options.allowNonIsolatedInTest,
              allowRealDaemonRestartInTest: options.allowRealDaemonRestartInTest,
              skipRuntimeSync: true,
              _spawnDaemon: options._spawnDaemon,
              ...(typeof options._execFileSync === 'function' ? { _execFileSync: options._execFileSync } : {})
            });
            guardSyncResult = { ...guardSyncResult, refresh: refreshRes };
            if (refreshRes && refreshRes.ok === false) {
              appendGuardDiagnosticLog(stateDir, {
                event: 'install_guard_refresh_failed',
                targetKey,
                hostVersion: version,
                status: 'recovery_failed',
                reason: refreshRes.error || refreshRes.detail?.error || 'guard_start_failed'
              });
            }
          }
          const allowAutoEnableHostGuard = effPlatform !== 'darwin'
            && !hostGuardDisabledByEnv
            && ((!isTestRuntimeEnv() && !isIsolatedTestPath(installed) && options.skipGuardRefresh !== true) || options.autoEnableHostGuard === true)
            && modulesConfig?.modules?.hostGuard?.disabledBy !== 'user';
          if (allowAutoEnableHostGuard && (refreshRes?.reason === 'no_active_target_daemon' || modulesConfig?.modules?.hostGuard?.enabled !== true)) {
            const autoEnableRes = await enableHostGuard({
              stateDir,
              platform: effPlatform,
              asarPath: installed,
              sourceDir: DEFAULT_SOURCE_ROOT,
              isNativePlugin: false,
              ...(options.homeDir ? { homeDir: options.homeDir } : {}),
              ...(typeof options.exec === 'function' ? { exec: options.exec } : {}),
              ...(options.nodePath ? { nodePath: options.nodePath } : {}),
              ...(options.registerAutostart !== undefined ? { registerAutostart: options.registerAutostart } : {}),
              ...(options.spawnDaemon !== undefined ? { spawnDaemon: options.spawnDaemon } : {}),
              ...(options.verifyDaemonStartup !== undefined ? { verifyDaemonStartup: options.verifyDaemonStartup } : {}),
              ...(options.allowNonIsolatedInTest !== undefined ? { allowNonIsolatedInTest: options.allowNonIsolatedInTest } : {}),
              ...(typeof options._spawnDaemon === 'function' ? { _spawnDaemon: options._spawnDaemon } : {}),
              ...(typeof options._execFileSync === 'function' ? { _execFileSync: options._execFileSync } : {}),
              skipRuntimeSync: true
            });
            guardSyncResult = { ...guardSyncResult, autoEnable: autoEnableRes };
          }
        } catch (guardErr) {
          const errMsg = guardErr?.message || String(guardErr);
          guardSyncResult = {
            ok: false,
            error: errMsg,
            refresh: { ok: false, refreshed: false, error: errMsg }
          };
          try {
            const { appendGuardDiagnosticLog } = require('./host-guard');
            appendGuardDiagnosticLog(stateDir, {
              event: 'install_guard_sync_exception',
              targetKey,
              hostVersion: version,
              status: 'recovery_failed',
              reason: errMsg
            });
          } catch {}
        }
        let pluginRegistration = null;
        if (options.skipPluginRegistration !== true) {
          try {
            pluginRegistration = registerAntigravityPlugin({
              sourceDir: DEFAULT_SOURCE_ROOT,
              pluginDir: options.pluginDir,
              homeDir: options.homeDir
            });
          } catch (regErr) {
            pluginRegistration = {
              registered: false,
              error: regErr?.message || String(regErr)
            };
          }
        }
        manifest.pluginRegistration = pluginRegistration;
        if (guardSyncResult) {
          manifest.guardSync = guardSyncResult;
        }
        try {
          writeFileAtomicallySync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');
        } catch { }
        const effectiveHotInjectOptions = {
          stateDir,
          ...(options.homeDir ? { homeDir: options.homeDir } : {}),
          ...(options.pluginDir ? { pluginDir: options.pluginDir } : {}),
          ...(options.appDataDir ? { appDataDir: options.appDataDir } : {}),
          ...(options.hotInjectOptions && typeof options.hotInjectOptions === 'object' ? options.hotInjectOptions : {})
        };
        const hotInjectFn = typeof options._tryHotInjectDetailed === 'function'
          ? options._tryHotInjectDetailed
          : tryHotInjectDetailed;
        const hotInjectReport = options.noHotInject
          ? { ok: false, reason: 'skipped_by_option', windowCount: 0, injectedCount: 0, windows: [] }
          : await hotInjectFn(effectiveHotInjectOptions);
        return { ...manifest, liveInjected: hotInjectReport.ok, hotInjectReport };
      } catch (err) {

        if (!installCommitted && (targetModified || replacedManifest) && rawFs.existsSync(snapshotFile)) {
          try {
            replaceFileAtomically(snapshotFile, installed, rawFs, `ag-install-rollback-${stamp}`);
            invalidateFileSha256Cache(installed);
            clearAsarCache(installed);
            if (replacedManifest) {
              if (priorManifestBytes) writeFileAtomicallySync(manifestPath, priorManifestBytes);
              else fs.rmSync(manifestPath, { force: true });
            }
            console.error(`安装过程异常中断，已自动从改写前快照还原目标文件: ${installed}`);
          } catch (rollbackErr) {
            console.error(`快照回滚失败: ${rollbackErr.message}`);
          }
        }
        throw err;
      }
    } finally {
      try { fs.rmSync(staging, { recursive: true, force: true }); } catch { }
      try { rawFs.rmSync(packed, { force: true }); } catch { }
      try { fs.rmSync(packed + '.unpacked', { recursive: true, force: true }); } catch { }
    }
  } finally {
    fileLock.release();
  }
}

const MAX_BUILD_ID_CACHE_ENTRIES = 64;
const _hostCoreBuildCache = new Map();
const _watchBundleBuildCache = new Map();

function setBoundedMapEntry(map, key, value, maxEntries = MAX_BUILD_ID_CACHE_ENTRIES) {
  if (map.has(key)) {
    map.delete(key);
  } else if (map.size >= maxEntries) {
    const oldestKey = map.keys().next().value;
    if (oldestKey !== undefined) map.delete(oldestKey);
  }
  map.set(key, value);
}

const additions = [
  'asar-engine.js',
  'modules-config.js',
  'launch-proxy-probe.js',
  'modular-installer.js',
  'host-recovery.js',
  'host-guard.js',
  'autostart.js',
  'install.js',
  'restore.js',
  'live-i18n.js',
  'meter-main.js',
  'meter-core.js',
  'meter-renderer.js',
  'meter-collector.js',
  'meter-storage.js',
  'meter-proxy.js',
  'cloudcode-proxy.js',
  'custom-generation.js',
  'model-pricing.js',
  'provider-catalog.js',
  'custom-models.js',
  'model-icons.js',
  'role-picker.js',
  'swarm-native-bridge.js',
  'meter-cli-launcher.js',
  'meter-cli-monitor.js',
  'meter-cli-adapter.js',
  'meter-cli-companion.js',
  'meter-cli-ui.js',
  'meter-context-unlock.js',
  'meter-enhance.js',
  'meter-rehydrate.js',
  'native-bin.js',
  'meter-autoguard.js',
  'meter-accounts.js',
  'meter-webhook.js',
  'meter-mcp.js',
  'meter-config-sync.js',
  'meter-task-quota.js',
  'meter-quota-ledger.js',
  'meter-next-prompt.js',
  'meter-quota-autostart.js',
  'meter-step-translator.js',
  'meter-github-http.js',
  'meter-star-badge.js',
  'meter-community-submit.js',
  'meter-metrics-spec.js',
  'meter-session-batch.js',
  'meter-session-bookmarks.js',
  'meter-sidebar-decorations.js',
  'meter-session-storage-stats.js',
  'meter-session-search-index.js',
  'meter-session-export.js',
  'meter-ledger-export.js',
  'meter-file-reveal.js',
  'meter-workspace-fs.js',
  'meter-media-preview.js',
  'macos-binary-utils.js',
  'wsl-bridge-utils.js',
  'local-api.js',
  'attachment_scan.py'
];
const INSTALL_PACK_ADDITIONS = additions;

const HOST_CORE_BASE_FILES = [
  'cli.js',
  'ide-bridge.js',
  'launcher-config.js',
  'live-host.js',
  'native-plugin-installer.js',
  'package.json',
  'runtime-check.js'
];

const HOST_CORE_BUILD_FILES = Array.from(new Set([
  ...HOST_CORE_BASE_FILES,
  ...INSTALL_PACK_ADDITIONS.filter(f => f.endsWith('.js') && f !== 'meter-renderer.js')
])).sort();

const WATCH_BUNDLE_BUILD_FILES = Array.from(new Set([
  ...HOST_CORE_BUILD_FILES,
  ...INSTALL_PACK_ADDITIONS.filter(f => f.endsWith('.js')),
  'rehydrate/rehydrate_after_compact.py',
  'rehydrate/empty_response_guard.py',
  'rehydrate/silent_turn_nudge.py',
  'autoguard/auto_guard_hook.js'
])).sort();

function getRendererBuildId(filePath = null) {
  try {
    const targetPath = filePath ? path.resolve(String(filePath)) : path.join(__dirname, 'meter-renderer.js');
    return computeFileSha256Cached(targetPath, { rawFs: fs }).slice(0, 12);
  } catch {
    return null;
  }
}

function getHostCoreBuildId(baseDir = null) {
  try {
    const resolvedRoot = path.resolve(String(baseDir || DEFAULT_SOURCE_ROOT));
    const cacheKey = normalizeCacheFilePath(resolvedRoot);
    const statParts = [];
    const existingPaths = [];
    for (const f of HOST_CORE_BUILD_FILES) {
      const p = [
        path.join(resolvedRoot, f),
        path.join(resolvedRoot, 'lib', f),
        path.join(resolvedRoot, '..', f)
      ].find(cand => fs.existsSync(cand));
      if (!p) continue;
      try {
        const st = fs.statSync(p);
        statParts.push(`${f}:${normalizeCacheFilePath(p)}:${st.size}:${st.mtimeMs}`);
        existingPaths.push([f, p]);
      } catch { }
    }
    const statSig = statParts.join('|');
    const cached = _hostCoreBuildCache.get(cacheKey);
    if (cached && cached.statSig === statSig) {
      setBoundedMapEntry(_hostCoreBuildCache, cacheKey, cached);
      return cached.hash;
    }
    const h = crypto.createHash('sha256');
    for (const [f, p] of existingPaths) {
      h.update(f + ':').update(fs.readFileSync(p));
    }
    const hash = h.digest('hex').slice(0, 12);
    setBoundedMapEntry(_hostCoreBuildCache, cacheKey, { statSig, hash });
    return hash;
  } catch {
    return null;
  }
}

function getWatchBundleBuildId(baseDir = null) {
  try {
    const resolvedRoot = path.resolve(String(baseDir || DEFAULT_SOURCE_ROOT));
    const cacheKey = normalizeCacheFilePath(resolvedRoot);
    const statParts = [];
    const existingPaths = [];
    for (const f of WATCH_BUNDLE_BUILD_FILES) {
      const p = [
        path.join(resolvedRoot, f),
        path.join(resolvedRoot, 'lib', f),
        path.join(resolvedRoot, '..', f)
      ].find(cand => fs.existsSync(cand));
      if (!p) continue;
      try {
        const st = fs.statSync(p);
        statParts.push(`${f}:${normalizeCacheFilePath(p)}:${st.size}:${st.mtimeMs}`);
        existingPaths.push([f, p]);
      } catch { }
    }
    const statSig = statParts.join('|');
    const cached = _watchBundleBuildCache.get(cacheKey);
    if (cached && cached.statSig === statSig) {
      setBoundedMapEntry(_watchBundleBuildCache, cacheKey, cached);
      return cached.hash;
    }

    const h = crypto.createHash('sha256');
    for (const [f, p] of existingPaths) {
      h.update(f + ':').update(fs.readFileSync(p));
    }
    const hash = h.digest('hex').slice(0, 12);
    setBoundedMapEntry(_watchBundleBuildCache, cacheKey, { statSig, hash });
    return hash;
  } catch {
    return null;
  }
}

function clearBuildIdCaches({ resetStats = false } = {}) {
  _hostCoreBuildCache.clear();
  _watchBundleBuildCache.clear();
  sharedFileHashCache.clear({ resetStats });
}

function getFileHashCacheStats() {
  return {
    ...sharedFileHashCache.getStats(),
    hostCoreEntries: _hostCoreBuildCache.size,
    watchBundleEntries: _watchBundleBuildCache.size
  };
}

if (require.main === module) {
  install()
    .then(manifest => console.log(JSON.stringify(manifest, null, 2)))
    .catch(error => {
      console.error(String(error.stack || error.message).slice(0, 2000));
      process.exitCode = 1;
    });
}

const PLUGIN_MANAGED_MARKER_FILE = '.managed-by-context-meter';

function normalizeDirForCompare(dirPath, platform = process.platform) {
  const resolved = path.resolve(String(dirPath || ''));
  return platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function isPathInsideDir(baseDir, candidatePath, platform = process.platform) {
  const normBase = normalizeDirForCompare(baseDir, platform);
  const normCand = normalizeDirForCompare(candidatePath, platform);
  if (normCand === normBase) return false;
  const prefix = normBase.endsWith(path.sep) ? normBase : normBase + path.sep;
  return normCand.startsWith(prefix);
}

function registerAntigravityPlugin(options = {}) {
  const platform = options.platform || process.platform;
  const sourceDir = path.resolve(String(options.sourceDir || DEFAULT_SOURCE_ROOT));
  const homeDir = options.homeDir || os.homedir();
  const pluginDirRaw = options.pluginDir
    || process.env.AG_METER_PLUGIN_DIR
    || path.join(homeDir, '.gemini', 'config', 'plugins', 'context-viewer');
  const pluginDir = path.resolve(String(pluginDirRaw));

  if (normalizeDirForCompare(sourceDir, platform) === normalizeDirForCompare(pluginDir, platform)) {
    return {
      registered: true,
      skippedSameDir: true,
      pluginDir
    };
  }

  const hasGitDir = fs.existsSync(path.join(pluginDir, '.git'));
  const hasPkgJson = fs.existsSync(path.join(pluginDir, 'package.json'));
  if (fs.existsSync(pluginDir) && (hasGitDir || hasPkgJson)) {
    let existingVersion = null;
    try {
      const existingManifest = JSON.parse(fs.readFileSync(path.join(pluginDir, 'plugin.json'), 'utf8'));
      if (existingManifest && typeof existingManifest.version === 'string') {
        existingVersion = existingManifest.version.trim();
      }
    } catch { }
    const verLabel = existingVersion || '旧版本';
    const backupDir = `${pluginDir}.backup-${verLabel}`;
    const manualMigrationCommand = platform === 'win32'
      ? `Rename-Item -Path "${pluginDir}" -NewName "${path.basename(backupDir)}"; node "${path.join(sourceDir, 'cli.js')}" install`
      : `mv "${pluginDir}" "${backupDir}" && node "${path.join(sourceDir, 'cli.js')}" install`;
    return {
      registered: false,
      skipped: true,
      repoProtected: true,
      reason: 'repo_occupied_protected',
      pluginDir,
      existingVersion,
      warning: `插件注册目录被旧源码仓库占用，客户端列表版本将停留在 ${verLabel}`,
      manualMigrationCommand
    };
  }

  const manifestSrcPath = path.join(sourceDir, 'plugin.json');
  if (!fs.existsSync(manifestSrcPath)) {
    return {
      registered: false,
      reason: 'source_plugin_json_missing',
      pluginDir,
      error: `未找到插件清单文件: ${manifestSrcPath}`
    };
  }

  let manifestObj = null;
  try {
    manifestObj = JSON.parse(fs.readFileSync(manifestSrcPath, 'utf8'));
  } catch (err) {
    return {
      registered: false,
      reason: 'source_plugin_json_invalid',
      pluginDir,
      error: `插件清单 JSON 解析失败: ${err?.message || err}`
    };
  }

  const copiedFiles = [];
  fs.mkdirSync(pluginDir, { recursive: true });
  const manifestDstPath = path.join(pluginDir, 'plugin.json');
  writeFileAtomicallySync(manifestDstPath, fs.readFileSync(manifestSrcPath));
  copiedFiles.push('plugin.json');

  const logoRel = typeof manifestObj?.logo === 'string' ? manifestObj.logo.trim() : '';
  let logoCopied = false;
  if (logoRel) {
    if (path.isAbsolute(logoRel) || logoRel.split(/[\\/]+/).includes('..')) {
      return {
        registered: false,
        reason: 'logo_path_out_of_bounds',
        pluginDir,
        error: `plugin.json 中的 logo 路径非法越界: ${logoRel}`
      };
    }
    const logoSrc = path.resolve(sourceDir, logoRel);
    const logoDst = path.resolve(pluginDir, logoRel);
    if (!isPathInsideDir(sourceDir, logoSrc, platform) || !isPathInsideDir(pluginDir, logoDst, platform)) {
      return {
        registered: false,
        reason: 'logo_path_out_of_bounds',
        pluginDir,
        error: `plugin.json 中的 logo 路径越界: ${logoRel}`
      };
    }
    if (!fs.existsSync(logoSrc)) {
      return {
        registered: false,
        reason: 'logo_source_missing',
        pluginDir,
        error: `未找到插件图标文件: ${logoSrc}`
      };
    }
    writeFileAtomicallySync(logoDst, fs.readFileSync(logoSrc));
    copiedFiles.push(logoRel.replace(/\\/g, '/'));
    logoCopied = true;
  }

  const hostCoreBuildId = getHostCoreBuildId(sourceDir);
  const watchBundleBuildId = getWatchBundleBuildId(sourceDir);
  let managed = false;
  if (!fs.existsSync(path.join(pluginDir, '.git')) && !fs.existsSync(path.join(pluginDir, 'package.json'))) {
    const markerPath = path.join(pluginDir, PLUGIN_MANAGED_MARKER_FILE);
    const markerPayload = {
      managedBy: 'antigravity-context-viewer',
      version: String(manifestObj?.version || ''),
      hostCoreBuildId,
      watchBundleBuildId,
      registeredAt: new Date().toISOString()
    };
    writeFileAtomicallySync(markerPath, JSON.stringify(markerPayload, null, 2) + '\n', 'utf8');
    copiedFiles.push(PLUGIN_MANAGED_MARKER_FILE);
    managed = true;
  }

  return {
    registered: true,
    managed,
    pluginDir,
    version: String(manifestObj?.version || ''),
    displayName: String(manifestObj?.displayName || ''),
    hostCoreBuildId,
    watchBundleBuildId,
    logoCopied,
    files: copiedFiles
  };
}

module.exports = {
  install,
  registerAntigravityPlugin,
  findAsarPath,
  tryHotInject,
  tryHotInjectDetailed,
  resolveHotInjectSettingsOptions,
  probeLiveHostRuntimeInfo,
  shutdownLiveHostGracefully,
  postLiveHttpJson,
  normalizeHttpOrigin,
  resolveLoopbackHostFromOrigin,
  readLiveSessionJsonSafe,
  readProcessArgvFlagValue,
  writeFileAtomicallySync,
  pruneNewDocScriptIdsMap,
  probeTargetDirectoryWritable,
  MAX_NEW_DOC_SCRIPT_ID_ENTRIES,
  INSTALL_PACK_ADDITIONS,
  HOST_CORE_BUILD_FILES,
  WATCH_BUNDLE_BUILD_FILES,
  extractAsarFile,
  getRendererBuildId,
  getHostCoreBuildId,
  getWatchBundleBuildId,
  clearBuildIdCaches,
  getFileHashCacheStats
};
