#!/usr/bin/env node
/**
 * 轻量 MCP Stdio 保活与可选 Remote Control 桥接入口 (sidecars/panel/mcp-entry.mjs)
 * 职责：
 * 1. 默认保活模式：`tools/list` 返回空数组 `[]`，不向模型暴露工具定义；
 * 2. 显式开启 Remote Control 模式（`AG_METER_REMOTE_MCP=1` 或 `--remote-control`）：
 *    自动桥接至 `lib/meter-mcp.js`，提供脱敏多账号配额查询、MCP App 面板与受控切号联动（默认仍 100% 只读）；
 * 3. 当用户在 Customizations 中关闭插件开关导致 `stdin` 结束或管道断开时，及时退出并释放资源。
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

let cachedRemoteMcpModule = null;
function loadRemoteMcpModule() {
  if (cachedRemoteMcpModule) return cachedRemoteMcpModule;
  const modPath = resolvePluginModule('meter-mcp.js');
  if (!existsSync(modPath)) return null;
  cachedRemoteMcpModule = require(modPath);
  return cachedRemoteMcpModule;
}

export function isRemoteControlMcpEnabled(env = process.env, argv = process.argv) {
  const flagEnv = String(env?.AG_METER_REMOTE_MCP || '').trim().toLowerCase();
  if (flagEnv === '1' || flagEnv === 'true' || flagEnv === 'yes') return true;
  if (flagEnv === '0' || flagEnv === 'false' || flagEnv === 'no') return false;
  return Array.isArray(argv) && argv.includes('--remote-control');
}

export function isRemoteSwitchAllowed(env = process.env, argv = process.argv) {
  const flagEnv = String(env?.AG_METER_ALLOW_REMOTE_SWITCH || '').trim().toLowerCase();
  if (flagEnv === '1' || flagEnv === 'true' || flagEnv === 'yes') return true;
  if (flagEnv === '0' || flagEnv === 'false' || flagEnv === 'no') return false;
  return Array.isArray(argv) && argv.includes('--allow-remote-switch');
}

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

  if (method === 'resources/templates/list') {
    return hasId ? { jsonrpc: '2.0', id, result: { resourceTemplates: [] } } : null;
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

/**
 * 统一入口消息调度：默认保活模式返回零工具；显式开启 enableRemoteControl 时桥接至 meter-mcp.js
 */
export async function dispatchMcpEntryMessage(msg, options = {}) {
  const remoteEnabled = typeof options.enableRemoteControl === 'boolean'
    ? options.enableRemoteControl
    : isRemoteControlMcpEnabled(options.env, options.argv);
  if (remoteEnabled) {
    const remoteMod = options.remoteMcpModule || loadRemoteMcpModule();
    if (remoteMod && typeof remoteMod.handleMcpJsonRpcMessage === 'function') {
      const allowRemoteSwitch = typeof options.allowRemoteSwitch === 'boolean'
        ? options.allowRemoteSwitch
        : isRemoteSwitchAllowed(options.env, options.argv);
      return remoteMod.handleMcpJsonRpcMessage(msg, {
        ...options,
        allowRemoteSwitch
      });
    }
  }
  return handleMcpJsonRpcMessage(msg);
}

/**
 * 创建可测试的 MCP Entry Stdio 运行时（默认保活零工具；开启 Remote Control 时启用双帧 meter-mcp 传输层）
 */
export function createMcpEntryTransport(options = {}) {
  const input = options.input || process.stdin;
  const output = options.output || process.stdout;
  const remoteEnabled = typeof options.enableRemoteControl === 'boolean'
    ? options.enableRemoteControl
    : isRemoteControlMcpEnabled(options.env, options.argv);

  if (remoteEnabled) {
    const remoteMod = options.remoteMcpModule || loadRemoteMcpModule();
    if (remoteMod && typeof remoteMod.createMcpStdioTransport === 'function') {
      const allowRemoteSwitch = typeof options.allowRemoteSwitch === 'boolean'
        ? options.allowRemoteSwitch
        : isRemoteSwitchAllowed(options.env, options.argv);
      return remoteMod.createMcpStdioTransport({
        ...options,
        input,
        output,
        allowRemoteSwitch
      });
    }
  }

  let buffer = '';
  let closed = false;
  const writeMsg = (obj) => {
    if (closed || !obj) return;
    try {
      output.write(`${JSON.stringify(obj)}\n`);
    } catch {
      closed = true;
      buffer = '';
    }
  };
  const processLine = (rawLine) => {
    const line = String(rawLine || '').replace(/^\uFEFF/, '').trim();
    if (!line) return;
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
  };
  const onData = (chunk) => {
    if (closed) return;
    buffer += typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8');
    if (buffer.charCodeAt(0) === 0xfeff) buffer = buffer.slice(1);
    let newlineIdx;
    while ((newlineIdx = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, newlineIdx);
      buffer = buffer.slice(newlineIdx + 1);
      processLine(line);
    }
  };
  const onEnd = () => {
    if (closed || !buffer) return;
    const rem = buffer;
    buffer = '';
    processLine(rem);
  };
  const onError = () => {
    closed = true;
    buffer = '';
  };
  input.on('data', onData);
  input.on?.('end', onEnd);
  input.on?.('error', onError);
  output.on?.('error', onError);
  return {
    flush: () => Promise.resolve(),
    destroy() {
      closed = true;
      buffer = '';
      try { input.off?.('data', onData); } catch { }
      try { input.off?.('end', onEnd); } catch { }
      try { input.off?.('error', onError); } catch { }
      try { output.off?.('error', onError); } catch { }
    }
  };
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
  const transport = createMcpEntryTransport({
    input: process.stdin,
    output: process.stdout,
    env: process.env,
    argv: process.argv
  });
  let exiting = false;
  const finishExit = () => {
    if (exiting) return;
    exiting = true;
    try { transport.destroy?.(); } catch { }
    process.exit(0);
  };
  const gracefulExitAfterFlush = () => {
    if (exiting) return;
    const guard = setTimeout(finishExit, 3000);
    if (typeof guard.unref === 'function') guard.unref();
    Promise.resolve(transport.flush?.())
      .catch(() => { })
      .finally(() => {
        clearTimeout(guard);
        finishExit();
      });
  };
  process.stdin.on('end', gracefulExitAfterFlush);
  process.stdin.on('close', gracefulExitAfterFlush);
  process.stdout.on('error', finishExit);
  process.once('SIGTERM', finishExit);
  process.once('SIGINT', finishExit);
}
