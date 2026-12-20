'use strict';

/**
 * 启动期代理健康探测 CLI（复用 modules-config.js 的 probeProxyForLaunch / testProxyHealth）
 * 退出码：
 *   0 -> 代理可用（继续使用代理）
 *   2 -> 代理不可用（跳过本次启动代理，不修改用户保存的配置）
 */

const path = require('path');
const { probeProxyForLaunch } = require('./modules-config');
const { redactProxyUrl } = require('./meter-proxy');

function parseArg(argv, flag) {
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === flag && i + 1 < argv.length) return argv[i + 1];
    if (a.startsWith(flag + '=')) return a.slice(flag.length + 1);
  }
  return '';
}

async function runLaunchProxyProbe(argv = process.argv.slice(2), deps = {}) {
  const probeFn = typeof deps.probeProxyForLaunch === 'function' ? deps.probeProxyForLaunch : probeProxyForLaunch;
  const proxyUrl = parseArg(argv, '--url');
  const maxWaitRaw = parseArg(argv, '--max-wait');
  const statusFile = parseArg(argv, '--status-file');
  const stateDir = parseArg(argv, '--state-dir');
  const entry = parseArg(argv, '--entry') || 'launcher';

  const maxWaitMs = Number.isFinite(Number(maxWaitRaw)) && Number(maxWaitRaw) >= 200
    ? Math.min(5000, Math.round(Number(maxWaitRaw)))
    : 5000;
  const hardTimeoutMs = Number.isFinite(Number(deps.hardTimeoutMs)) && Number(deps.hardTimeoutMs) >= 50
    ? Math.round(Number(deps.hardTimeoutMs))
    : Math.max(maxWaitMs + 1500, 2000);

  if (!proxyUrl || !proxyUrl.trim()) {
    return {
      exitCode: 2,
      payload: { useProxy: false, bypassed: true, reason: 'proxy_url_empty' }
    };
  }

  const trimmedUrl = proxyUrl.trim();
  const startedAt = Date.now();
  let deadlineTimer = null;
  try {
    const probePromise = Promise.resolve().then(() => probeFn(trimmedUrl, {
      maxWaitMs,
      statusFile: statusFile ? path.resolve(statusFile) : undefined,
      stateDir: stateDir ? path.resolve(stateDir) : undefined,
      entry,
      allowNonIsolatedInTest: true
    })).catch(() => ({
      useProxy: false,
      bypassed: true,
      reason: 'proxy_probe_error'
    }));
    const timeoutPromise = new Promise((resolve) => {
      deadlineTimer = setTimeout(() => {
        resolve({
          useProxy: false,
          bypassed: true,
          reason: 'proxy_probe_timeout',
          proxyUrlRedacted: redactProxyUrl(trimmedUrl),
          suggestedProxyUrl: null,
          attempts: 1,
          elapsedMs: Math.max(1, Date.now() - startedAt)
        });
      }, hardTimeoutMs);
      if (typeof deadlineTimer.unref === 'function') deadlineTimer.unref();
    });
    const res = await Promise.race([probePromise, timeoutPromise]);
    const payload = {
      useProxy: Boolean(res?.useProxy),
      bypassed: Boolean(res?.bypassed),
      reason: res?.reason || null,
      proxyUrlRedacted: res?.proxyUrlRedacted ? redactProxyUrl(res.proxyUrlRedacted) : null,
      suggestedProxyUrl: res?.suggestedProxyUrl ? redactProxyUrl(res.suggestedProxyUrl) : null,
      attempts: res?.attempts || 1,
      elapsedMs: res?.elapsedMs || 0
    };
    return { exitCode: payload.useProxy ? 0 : 2, payload };
  } catch {
    return {
      exitCode: 2,
      payload: { useProxy: false, bypassed: true, reason: 'proxy_probe_error' }
    };
  } finally {
    if (deadlineTimer) {
      clearTimeout(deadlineTimer);
      deadlineTimer = null;
    }
  }
}

async function main() {
  const { exitCode, payload } = await runLaunchProxyProbe(process.argv.slice(2));
  process.stdout.write(JSON.stringify(payload) + '\n');
  process.exitCode = exitCode;
}

if (require.main === module) {
  main().catch(() => {
    process.stdout.write(JSON.stringify({ useProxy: false, bypassed: true, reason: 'proxy_probe_error' }) + '\n');
    process.exitCode = 2;
  });
}

module.exports = {
  parseArg,
  runLaunchProxyProbe
};
