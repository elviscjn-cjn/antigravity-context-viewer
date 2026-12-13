#!/usr/bin/env node
/**
 * 轻量 MCP Stdio 保活入口 (sidecars/panel/mcp-entry.mjs)
 * 职责：
 * 1. `tools/list` 返回空数组 `[]`，不向模型暴露工具定义；
 * 2. 在 Antigravity Desktop 上检测到 Sidecar 租约存活时保持静默保活；
 * 3. 当用户在 Customizations 中关闭插件开关导致 `stdin` 结束时，及时退出并释放资源。
 */

import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const PANEL_DIR = dirname(fileURLToPath(import.meta.url));
const PLUGIN_ROOT = resolve(PANEL_DIR, '..', '..');
const resolvePluginModule = (filename) => {
  const flatPath = join(PLUGIN_ROOT, filename);
  if (existsSync(flatPath)) return flatPath;
  const libPath = join(PLUGIN_ROOT, 'lib', filename);
  return existsSync(libPath) ? libPath : flatPath;
};
const { getStateDir } = require(resolvePluginModule('asar-engine.js'));
const { PROJECT_VERSION } = require(resolvePluginModule('modules-config.js'));

const LEASE_TTL_MS = 12_000;
const SUPPORTED_PROTOCOL_VERSIONS = new Set([
  '2025-11-25',
  '2025-06-18',
  '2025-03-26',
  '2024-11-05'
]);

export function isProcessAlive(pid) {
  const n = Number(pid);
  if (!Number.isInteger(n) || n <= 0) return false;
  try {
    process.kill(n, 0);
    return true;
  } catch (err) {
    return err?.code === 'EPERM';
  }
}

export function isSidecarLeaseActive({ leasePath = '', nowMs = Date.now(), isAliveFn = isProcessAlive } = {}) {
  const targetPath = leasePath || join(getStateDir(), '.sidecar-lease.json');
  try {
    if (!existsSync(targetPath)) return false;
    const data = JSON.parse(readFileSync(targetPath, 'utf8'));
    if (!data || data.role !== 'sidecar') return false;
    const pid = Number(data.pid || 0);
    if (!Number.isInteger(pid) || pid <= 0 || pid === process.pid) return false;
    const age = nowMs - Number(data.updatedAtMs || 0);
    if (!(age >= 0 && age < LEASE_TTL_MS)) return false;
    return Boolean(isAliveFn(pid));
  } catch {
    return false;
  }
}

export function handleMcpJsonRpcMessage(msg) {
  if (!msg || typeof msg !== 'object') return null;
  const { id, method, params } = msg;
  const hasId = id !== undefined && id !== null;

  if (method === 'initialize') {
    const requested = typeof params?.protocolVersion === 'string' ? params.protocolVersion : '';
    const protocolVersion = SUPPORTED_PROTOCOL_VERSIONS.has(requested) ? requested : '2025-03-26';
    return hasId ? {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion,
        capabilities: { tools: {} },
        serverInfo: {
          name: 'context-meter-host',
          version: PROJECT_VERSION
        }
      }
    } : null;
  }

  if (method === 'notifications/initialized' || method === 'notifications/cancelled') {
    return null;
  }

  if (method === 'ping') {
    return hasId ? { jsonrpc: '2.0', id, result: {} } : null;
  }

  if (method === 'tools/list') {
    return hasId ? { jsonrpc: '2.0', id, result: { tools: [] } } : null;
  }

  if (method === 'resources/list') {
    return hasId ? { jsonrpc: '2.0', id, result: { resources: [] } } : null;
  }

  if (method === 'prompts/list') {
    return hasId ? { jsonrpc: '2.0', id, result: { prompts: [] } } : null;
  }

  if (hasId) {
    return {
      jsonrpc: '2.0',
      id,
      error: { code: -32601, message: `Method not found: ${String(method || '')}` }
    };
  }
  return null;
}

const isDirectExecution = (() => {
  if (!process.argv[1]) return false;
  try {
    return resolve(fileURLToPath(import.meta.url)).toLowerCase() === resolve(process.argv[1]).toLowerCase();
  } catch {
    return false;
  }
})();

if (isDirectExecution) {
  let buffer = '';
  const writeMsg = (obj) => {
    if (!obj) return;
    process.stdout.write(`${JSON.stringify(obj)}\n`);
  };

  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (chunk) => {
    buffer += chunk;
    let newlineIdx;
    while ((newlineIdx = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, newlineIdx).trim();
      buffer = buffer.slice(newlineIdx + 1);
      if (!line) continue;
      try {
        const msg = JSON.parse(line);
        writeMsg(handleMcpJsonRpcMessage(msg));
      } catch {
        writeMsg({
          jsonrpc: '2.0',
          id: null,
          error: { code: -32700, message: 'Parse error' }
        });
      }
    }
  });

  const gracefulExit = () => {
    process.exit(0);
  };
  process.stdin.on('end', gracefulExit);
  process.stdin.on('close', gracefulExit);
  process.once('SIGTERM', gracefulExit);
  process.once('SIGINT', gracefulExit);
}
