'use strict';

/**
 * 启动期代理健康探测 CLI（复用 modules-config.js 的 probeProxyForLaunch / testProxyHealth）
 * 退出码：
 *   0 -> 代理可用（继续使用代理）
 *   2 -> 代理不可用（跳过本次启动代理，不修改用户保存的配置）
 */

const path = require('path');
const { probeProxyForLaunch } = require('./modules-config');

function parseArg(argv, flag) {
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === flag && i + 1 < argv.length) return argv[i + 1];
    if (a.startsWith(flag + '=')) return a.slice(flag.length + 1);
  }
  return '';
}

async function main() {
  const argv = process.argv.slice(2);
  const proxyUrl = parseArg(argv, '--url');
  const maxWaitRaw = parseArg(argv, '--max-wait');
  const statusFile = parseArg(argv, '--status-file');
  const stateDir = parseArg(argv, '--state-dir');
  const entry = parseArg(argv, '--entry') || 'launcher';

  const maxWaitMs = Number.isFinite(Number(maxWaitRaw)) && Number(maxWaitRaw) >= 200
    ? Math.min(5000, Math.round(Number(maxWaitRaw)))
    : 5000;

  if (!proxyUrl || !proxyUrl.trim()) {
    process.stdout.write(JSON.stringify({ useProxy: false, bypassed: true, reason: 'proxy_url_empty' }) + '\n');
    process.exitCode = 2;
    return;
  }

  const res = await probeProxyForLaunch(proxyUrl.trim(), {
    maxWaitMs,
    statusFile: statusFile ? path.resolve(statusFile) : undefined,
    stateDir: stateDir ? path.resolve(stateDir) : undefined,
    entry,
    allowNonIsolatedInTest: true
  });

  // Output only redacted status fields; never print raw credentials.
  process.stdout.write(JSON.stringify({
    useProxy: Boolean(res.useProxy),
    bypassed: Boolean(res.bypassed),
    reason: res.reason || null,
    proxyUrlRedacted: res.proxyUrlRedacted || null,
    suggestedProxyUrl: res.suggestedProxyUrl || null,
    attempts: res.attempts || 1,
    elapsedMs: res.elapsedMs || 0
  }) + '\n');
  process.exitCode = res.useProxy ? 0 : 2;
}

main().catch(() => {
  process.stdout.write(JSON.stringify({ useProxy: false, bypassed: true, reason: 'proxy_probe_error' }) + '\n');
  process.exitCode = 2;
});
