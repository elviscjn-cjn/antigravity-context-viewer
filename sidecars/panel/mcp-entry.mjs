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

const VALID_LOG_LEVELS = new Set(['debug', 'info', 'notice', 'warning', 'error', 'critical', 'alert', 'emergency']);

function scrubEntryErrorToken(text) {
  return String(text || '')
    .replace(/\b(?:ya29\.[A-Za-z0-9._-]{8,}|1\/\/[A-Za-z0-9._-]{8,}|GOCSPX-[A-Za-z0-9._-]{6,}|sk-[A-Za-z0-9_-]{10,}|Bearer\s+[A-Za-z0-9._-]{8,})\b/gi, '[REDACTED]')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[REDACTED_EMAIL]')
    .slice(0, 120);
}

export function handleMcpJsonRpcMessage(msg) {
  if (Array.isArray(msg)) {
    if (msg.length === 0) {
      return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request: empty batch' } };
    }
    if (msg.length > 50) {
      return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request: batch size exceeds limit (50)' } };
    }
    const out = [];
    for (const item of msg) {
      const r = handleMcpJsonRpcMessage(item);
      if (r) out.push(r);
    }
    return out.length ? out : null;
  }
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

  if (method === 'logging/setLevel') {
    const lvl = typeof params?.level === 'string' ? params.level.trim().toLowerCase() : '';
    if (!VALID_LOG_LEVELS.has(lvl)) {
      return hasId ? { jsonrpc: '2.0', id, error: { code: -32602, message: 'Invalid params: unsupported logging level' } } : null;
    }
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
      error: { code: -32601, message: `Method not found: ${scrubEntryErrorToken(method)}` }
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

  const maxFrameBytes = Math.max(4096, Number(options.maxFrameBytes) || 1024 * 1024);
  const maxBufferBytes = maxFrameBytes + 4096;
  let buffer = Buffer.alloc(0);
  let detectedFraming = 'ndjson';
  let closed = false;
  const writeMsg = (obj, mode = detectedFraming) => {
    if (closed || !obj) return;
    try {
      const json = JSON.stringify(obj);
      if (mode === 'content-length') {
        const byteLen = Buffer.byteLength(json, 'utf8');
        output.write(`Content-Length: ${byteLen}\r\n\r\n${json}`);
      } else {
        output.write(`${json}\n`);
      }
    } catch {
      closed = true;
      buffer = Buffer.alloc(0);
    }
  };
  const processRawJson = (rawText, mode) => {
    const line = String(rawText || '').replace(/^\uFEFF/, '').trim();
    if (!line) return;
    try {
      const msg = JSON.parse(line);
      writeMsg(handleMcpJsonRpcMessage(msg), mode);
    } catch {
      writeMsg({
        jsonrpc: '2.0',
        id: null,
        error: { code: -32700, message: 'Parse error' }
      }, mode);
    }
  };
  const findHeaderSep = (buf) => {
    const crlf = buf.indexOf('\r\n\r\n');
    const lf = buf.indexOf('\n\n');
    if (crlf !== -1 && (lf === -1 || crlf < lf)) return { idx: crlf, len: 4 };
    if (lf !== -1) return { idx: lf, len: 2 };
    return { idx: -1, len: 0 };
  };
  const drainBuffer = () => {
    while (!closed && buffer.length > 0) {
      if (buffer.length >= 3 && buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf) {
        buffer = buffer.subarray(3);
      }
      let lead = 0;
      while (lead < buffer.length && (buffer[lead] === 0x0d || buffer[lead] === 0x0a)) lead += 1;
      if (lead > 0) buffer = buffer.subarray(lead);
      if (buffer.length === 0) break;

      const headSlice = buffer.subarray(0, Math.min(64, buffer.length)).toString('ascii');
      if (/^(Content-Length|Content-Type)\s*:/i.test(headSlice)) {
        const sep = findHeaderSep(buffer);
        if (sep.idx === -1) {
          if (buffer.length > maxBufferBytes) {
            buffer = Buffer.alloc(0);
            writeMsg({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Payload exceeds maximum frame size' } }, 'content-length');
          }
          break;
        }
        const headerText = buffer.subarray(0, sep.idx).toString('ascii');
        let parsedLen = null;
        let headerInvalid = false;
        for (const hLine of headerText.split(/\r?\n/)) {
          if (!/^Content-Length\s*:/i.test(hLine)) continue;
          const strictMatch = hLine.match(/^Content-Length\s*:\s*(\d+)\s*$/i);
          if (!strictMatch) {
            headerInvalid = true;
            break;
          }
          const val = Number(strictMatch[1]);
          if (parsedLen !== null && parsedLen !== val) {
            headerInvalid = true;
            break;
          }
          parsedLen = val;
        }
        const bodyLen = (!headerInvalid && parsedLen !== null) ? parsedLen : -1;
        if (!Number.isFinite(bodyLen) || bodyLen < 0 || bodyLen > maxFrameBytes) {
          buffer = Buffer.alloc(0);
          writeMsg({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Content-Length header' } }, 'content-length');
          break;
        }
        const totalLen = sep.idx + sep.len + bodyLen;
        if (buffer.length < totalLen) break;
        const bodyText = buffer.subarray(sep.idx + sep.len, totalLen).toString('utf8');
        buffer = buffer.subarray(totalLen);
        detectedFraming = 'content-length';
        processRawJson(bodyText, 'content-length');
        continue;
      }

      const nlIdx = buffer.indexOf(0x0a);
      if (nlIdx === -1) {
        if (buffer.length > maxFrameBytes) {
          buffer = Buffer.alloc(0);
          writeMsg({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Payload exceeds maximum frame size' } }, 'ndjson');
        }
        break;
      }
      if (nlIdx > maxFrameBytes) {
        buffer = buffer.subarray(nlIdx + 1);
        writeMsg({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Payload exceeds maximum frame size' } }, 'ndjson');
        continue;
      }
      const lineText = buffer.subarray(0, nlIdx).toString('utf8');
      buffer = buffer.subarray(nlIdx + 1);
      detectedFraming = 'ndjson';
      processRawJson(lineText, 'ndjson');
    }
  };
  const onData = (chunk) => {
    if (closed) return;
    const bufChunk = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf8');
    buffer = buffer.length ? Buffer.concat([buffer, bufChunk]) : bufChunk;
    drainBuffer();
  };
  const onEnd = () => {
    if (closed || buffer.length === 0) return;
    if (buffer.length > maxFrameBytes) {
      buffer = Buffer.alloc(0);
      writeMsg({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Payload exceeds maximum frame size' } }, detectedFraming);
      return;
    }
    const rem = buffer.toString('utf8').replace(/^\uFEFF/, '').trim();
    buffer = Buffer.alloc(0);
    if (rem && !/^(Content-Length|Content-Type)\s*:/i.test(rem)) {
      processRawJson(rem, detectedFraming);
    }
  };
  const onError = () => {
    closed = true;
    buffer = Buffer.alloc(0);
  };
  input.on('data', onData);
  input.on?.('end', onEnd);
  input.on?.('error', onError);
  output.on?.('error', onError);
  return {
    flush: () => Promise.resolve(),
    destroy() {
      closed = true;
      buffer = Buffer.alloc(0);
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
