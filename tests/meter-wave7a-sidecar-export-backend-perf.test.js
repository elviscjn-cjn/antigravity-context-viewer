'use strict';

/**
 * Wave 7A 后端专项回归测试：
 * 1. Windows 保留设备名（CON.md / aux.json / LPT1.html / COM1~COM9 / LPT1~LPT9）、末尾空格/句点及 Emoji 代理对边界截断净化；
 * 2. 2,000 轮大对话导出线性吞吐、完整性与临时文件原子重命名 / 确定性关闭句柄；
 * 3. Sidecar HTTP/RPC 与 MCP Entry 只读并发 Single-Flight 合并、写操作不合并且写后即时失效与防陈旧回填；
 * 4. Sidecar 与 MCP Entry 在 SIGINT/SIGTERM 及父进程 stdin 关闭时的定时器、监听器与子服务句柄回收。
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { PassThrough } = require('node:stream');
const { spawn } = require('node:child_process');
const { pathToFileURL } = require('node:url');

const ROOT = path.resolve(__dirname, '..');
const {
  isWindowsReservedName,
  truncateUtfSafe,
  sanitizeExportFilename,
  sanitizeExportTargetFilename,
  sanitizeExportOutputPath,
  writeExportFileAtomically,
  buildStructuredTurnsFromSteps,
  renderTranscriptMarkdown,
  renderTranscriptHtml,
  exportSessionTranscriptAsync
} = require('../lib/meter-session-export');

function makeTempDir(prefix = 'ag-w7a-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function hasLoneSurrogate(str) {
  for (let i = 0; i < str.length; i += 1) {
    const c = str.charCodeAt(i);
    if (c >= 0xD800 && c <= 0xDBFF) {
      if (i + 1 >= str.length) return true;
      const next = str.charCodeAt(i + 1);
      if (next < 0xDC00 || next > 0xDFFF) return true;
      i += 1;
    } else if (c >= 0xDC00 && c <= 0xDFFF) {
      return true;
    }
  }
  return false;
}

test('W7-A 1: Windows 保留设备名 (含 CON.md / aux.json / LPT1.html)、非法字符与末尾空格/句点严格净化', () => {
  const fixedDate = new Date('2026-12-21T08:00:00Z');
  const reservedCases = [
    'CON',
    'PRN',
    'AUX',
    'NUL',
    'CON.md',
    'aux.json',
    'LPT1.html',
    'com9.tar.gz',
    'lpt9 .pdf',
    'prn...md'
  ];

  for (const name of reservedCases) {
    assert.equal(isWindowsReservedName(name), true, `应识别为 Windows 保留设备名: ${name}`);

    const safeSuggested = sanitizeExportFilename(name, fixedDate, 'md');
    assert.equal(isWindowsReservedName(safeSuggested), false, `sanitizeExportFilename 不得输出保留名: ${safeSuggested}`);
    assert.equal(safeSuggested, 'antigravity-session-2026-12-21.md');

    const safeTarget = sanitizeExportTargetFilename(name, { defaultExt: 'md' });
    assert.equal(isWindowsReservedName(safeTarget), false, `sanitizeExportTargetFilename 不得输出保留名: ${safeTarget}`);
    assert.equal(/[\s.]$/.test(safeTarget), false, `净化后不得以空格或句点结尾: ${safeTarget}`);
  }

  assert.equal(sanitizeExportTargetFilename('CON.md'), 'export-CON.md');
  assert.equal(sanitizeExportTargetFilename('aux.json'), 'export-aux.json');
  assert.equal(sanitizeExportTargetFilename('LPT1.html'), 'export-LPT1.html');
  assert.equal(sanitizeExportTargetFilename('report\x00\x1f<>:"/\\|?*.md . . '), 'report-.md');
  assert.equal(sanitizeExportTargetFilename('   ...   ', { defaultExt: 'html' }), 'antigravity-session.html');

  const baseDir = path.join(os.tmpdir(), 'w7a-path-check');
  const cleanedPath = sanitizeExportOutputPath(path.join(baseDir, 'LPT1.html'), { defaultExt: 'html' });
  assert.equal(path.dirname(cleanedPath), path.resolve(baseDir));
  assert.equal(path.basename(cleanedPath), 'export-LPT1.html');
});

test('W7-A 2: UTF-8 多字节字符与 4 字节 Emoji 代理对边界安全截断，无孤立代理乱码', () => {
  const fixedDate = new Date('2026-12-21T08:00:00Z');

  // 71 个 ASCII + 4 字节 Emoji（第 72 个码元恰好落在高代理上）
  const boundaryTitle = `${'a'.repeat(71)}🚀tail`;
  const truncated = truncateUtfSafe(boundaryTitle, 72, 180);
  assert.equal(truncated, 'a'.repeat(71), '72 码元边界处遇到代理对应整字符回退，不得劈断 Emoji');
  assert.equal(hasLoneSurrogate(truncated), false);

  const safeName1 = sanitizeExportFilename(boundaryTitle, fixedDate, 'md');
  assert.equal(hasLoneSurrogate(safeName1), false);
  assert.equal(Buffer.from(safeName1, 'utf8').toString('utf8'), safeName1);
  assert.equal(safeName1, `${'a'.repeat(71)}-2026-12-21.md`);

  // 纯 4 字节 Emoji 超长标题与含零宽连接符序列
  const emojiFlood = '🚀🔥🧪🌟'.repeat(30);
  const safeName2 = sanitizeExportFilename(emojiFlood, fixedDate, 'html');
  assert.equal(hasLoneSurrogate(safeName2), false, '连续 Emoji 截断后不得产生孤立代理');
  assert.equal(Buffer.from(safeName2, 'utf8').toString('utf8'), safeName2);
  assert.ok(Buffer.byteLength(safeName2, 'utf8') <= 220, 'UTF-8 字节长度应受控在跨平台安全上限内');

  // 含已损坏孤立代理输入时应自动剔除
  const brokenInput = `ok\uD83Dbad\uDE80end\uD83D`;
  const repaired = truncateUtfSafe(brokenInput, 72, 180);
  assert.equal(repaired, 'okbadend');
  assert.equal(hasLoneSurrogate(repaired), false);

  // 中文超长标题按 UTF-8 字节边界安全截断，不超单文件名 255 字节上限
  const cjkLong = '中'.repeat(100);
  const safeCjk = sanitizeExportFilename(cjkLong, fixedDate, 'md');
  assert.equal(Buffer.from(safeCjk, 'utf8').toString('utf8'), safeCjk);
  assert.ok(Buffer.byteLength(safeCjk, 'utf8') <= 210);
});

test('W7-A 3: 2,000 轮大对话导出线性构建吞吐、内容完整性与临时文件原子重命名 / 确定性句柄关闭', async (t) => {
  const tmpDir = makeTempDir('ag-w7a-2000-');
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const totalTurns = 2000;
  const steps = [];
  for (let i = 1; i <= totalTurns; i += 1) {
    steps.push({
      step_index: (i - 1) * 2 + 1,
      type: 'USER_INPUT',
      created_at: '2026-12-21T01:00:00.000Z',
      content: `<USER_REQUEST>\n第 ${i} 轮提问：核对 [文档${i}](https://example.com/doc/${i}) 与路径 file:///d:/proj/file-${i}.js#L${i}\n</USER_REQUEST>`
    });
    steps.push({
      step_index: (i - 1) * 2 + 2,
      type: 'PLANNER_RESPONSE',
      created_at: '2026-12-21T01:00:02.000Z',
      model: 'gemini-4-neon',
      content: `第 ${i} 轮回复：验证通过 https://status.example.org/item/${i} 。\n\`\`\`js\nconst turn_${i} = ${i};\n\`\`\``
    });
  }

  const parsed = buildStructuredTurnsFromSteps(steps, { sessionTitle: '2000轮压力测试会话' });
  assert.equal(parsed.totalTurns, totalTurns);

  const mdStart = Date.now();
  const mdOut = renderTranscriptMarkdown(parsed, { conversationId: 'conv-2000-bench' });
  const mdMs = Date.now() - mdStart;

  const htmlStart = Date.now();
  const htmlOut = renderTranscriptHtml(parsed, { conversationId: 'conv-2000-bench' });
  const htmlMs = Date.now() - htmlStart;

  assert.ok(mdOut.includes('## 第 1 轮'), 'Markdown 应包含第 1 轮');
  assert.ok(mdOut.includes('## 第 1000 轮'), 'Markdown 应包含第 1000 轮');
  assert.ok(mdOut.includes('## 第 2000 轮'), 'Markdown 应包含第 2000 轮');
  assert.ok(mdOut.includes('const turn_2000 = 2000;'));
  assert.ok(mdMs < 4000, `2,000 轮 Markdown 渲染应保持线性高速，实际耗时 ${mdMs}ms`);

  assert.ok(htmlOut.startsWith('<!DOCTYPE html>'));
  assert.ok(htmlOut.includes('id="turn-1"'));
  assert.ok(htmlOut.includes('id="turn-1000"'));
  assert.ok(htmlOut.includes('id="turn-2000"'));
  assert.ok(htmlOut.includes('href="https://example.com/doc/2000"'));
  assert.ok(htmlMs < 8000, `2,000 轮 HTML 渲染应保持线性高速，实际耗时 ${htmlMs}ms`);

  // 验证原子写盘确定性关闭句柄、重命名替换及异常自动清理临时文件
  let openedHandles = 0;
  let closedHandles = 0;
  let renamedPairs = [];
  const trackingFsp = {
    readFile: (...a) => fs.promises.readFile(...a),
    mkdir: (...a) => fs.promises.mkdir(...a),
    rename: async (src, dst) => {
      renamedPairs.push({ src, dst });
      return fs.promises.rename(src, dst);
    },
    unlink: (...a) => fs.promises.unlink(...a),
    open: async (filePath, flags) => {
      const fh = await fs.promises.open(filePath, flags);
      openedHandles += 1;
      return {
        writeFile: (...a) => fh.writeFile(...a),
        close: async () => {
          closedHandles += 1;
          return fh.close();
        }
      };
    }
  };

  const cid = 'w7a-atomic-export-session';
  const logsDir = path.join(tmpDir, 'brain', cid, '.system_generated', 'logs');
  fs.mkdirSync(logsDir, { recursive: true });
  fs.writeFileSync(
    path.join(logsDir, 'transcript.jsonl'),
    steps.slice(0, 20).map((s) => JSON.stringify(s)).join('\n') + '\n',
    'utf8'
  );

  // 即使调用方传入保留设备名 CON.md，也必须先净化为 export-CON.md 再原子写盘
  const res = await exportSessionTranscriptAsync(
    {
      conversationId: cid,
      format: 'md',
      outputPath: path.join(tmpDir, 'out', 'CON.md')
    },
    { appDataDir: tmpDir, fsp: trackingFsp }
  );
  assert.equal(res.ok, true);
  assert.equal(path.basename(res.savedPath), 'export-CON.md');
  assert.equal(fs.existsSync(res.savedPath), true);
  assert.equal(openedHandles, 1);
  assert.equal(closedHandles, 1, '写盘句柄必须在重命名前确定性关闭');
  assert.equal(renamedPairs.length, 1);
  assert.ok(path.basename(renamedPairs[0].src).endsWith('.tmp'));
  assert.equal(renamedPairs[0].dst, res.savedPath);
  const leftoverTmps = fs.readdirSync(path.join(tmpDir, 'out')).filter((f) => f.endsWith('.tmp'));
  assert.deepEqual(leftoverTmps, [], '原子重命名后不得残留 .tmp 文件');

  // 写入中途失败时必须关闭句柄并清理临时文件
  let failClosed = 0;
  const failingFsp = {
    mkdir: (...a) => fs.promises.mkdir(...a),
    rename: async () => { throw new Error('simulated rename failure'); },
    unlink: (...a) => fs.promises.unlink(...a),
    open: async (filePath, flags) => {
      const fh = await fs.promises.open(filePath, flags);
      return {
        writeFile: (...a) => fh.writeFile(...a),
        close: async () => {
          failClosed += 1;
          return fh.close();
        }
      };
    }
  };
  await assert.rejects(
    () => writeExportFileAtomically(path.join(tmpDir, 'out', 'fail-target.md'), 'hello', 'utf8', { fsp: failingFsp }),
    /simulated rename failure/
  );
  assert.equal(failClosed, 1, '失败路径仍需确定性关闭句柄');
  assert.deepEqual(fs.readdirSync(path.join(tmpDir, 'out')).filter((f) => f.endsWith('.tmp')), []);
});

test('W7-A 4: Sidecar HTTP/RPC 只读快照与只读路由短窗 Single-Flight 合并，写操作不合并且写后即时失效', async (t) => {
  const prevTestMode = process.env.AG_METER_TEST_MODE;
  process.env.AG_METER_TEST_MODE = '1';
  const mainMod = await import(pathToFileURL(path.join(ROOT, 'sidecars', 'panel', 'main.mjs')).href);

  // 1. 单元测试 createSingleFlightReadCache：并发合并 + 写中慢读不回填陈旧值
  let nowMs = 1000;
  const sf = mainMod.createSingleFlightReadCache({ defaultWindowMs: 500, now: () => nowMs });
  let slowReadResolve;
  let readExecs = 0;
  const slowRead1 = sf.run('k1', () => {
    readExecs += 1;
    return new Promise((resolve) => { slowReadResolve = resolve; });
  });
  const slowRead2 = sf.run('k1', () => {
    readExecs += 1;
    return Promise.resolve('should-not-run');
  });
  assert.equal(readExecs, 1, '同键并发只读请求应合并为 1 次底层执行');
  // 读仍在途时发生写操作触发 invalidate
  sf.invalidate();
  slowReadResolve('stale-v1');
  assert.deepEqual(await Promise.all([slowRead1, slowRead2]), ['stale-v1', 'stale-v1']);
  // 写后再次读取必须跳过已被 invalidate 拒绝入缓存的 stale-v1
  const fresh = await sf.run('k1', () => {
    readExecs += 1;
    return Promise.resolve('fresh-v2');
  });
  assert.equal(fresh, 'fresh-v2');
  assert.equal(readExecs, 2, '写前发起的慢读完成后不得回填污染写后缓存');

  // 2. 端到端 bootNativeSidecarRuntime 并发 /api/snapshot 与 /api/invoke 验证
  let versionCounter = 1;
  const invokeCounts = new Map();
  const mockEmbeddedHost = {
    port: 49999,
    setWindowCount() {},
    registerOrigin() {},
    getLiveInfo: () => ({ port: 49999 }),
    cdpBridgeMgr: { syncPages: async () => {} },
    stop: async () => {},
    invokeLocal: async (route, body = {}) => {
      invokeCounts.set(route, (invokeCounts.get(route) || 0) + 1);
      await new Promise((resolve) => setTimeout(resolve, 25));
      if (route === '/save-settings') {
        versionCounter += 1;
        return { ok: true, savedVersion: versionCounter, body };
      }
      return { ok: true, route, version: versionCounter, body };
    }
  };

  let launcherCalls = 0;
  let rt = null;
  t.after(async () => {
    try { if (rt) await rt.shutdown({ disposeWindows: false }); } catch { }
    if (prevTestMode === undefined) delete process.env.AG_METER_TEST_MODE;
    else process.env.AG_METER_TEST_MODE = prevTestMode;
  });

  rt = await mainMod.bootNativeSidecarRuntime({
    testMode: true,
    forceStandalone: true,
    standalonePort: 0,
    skipAutoLauncherSync: true,
    readSingleFlightWindowMs: 500,
    embeddedHost: mockEmbeddedHost,
    inspectLauncherStatusFn: async () => {
      launcherCalls += 1;
      await new Promise((resolve) => setTimeout(resolve, 25));
      return { ok: true, version: versionCounter };
    }
  });

  // 并发 6 次 /api/snapshot 只应触发 1 次各只读子接口调用
  const snaps = await Promise.all(
    Array.from({ length: 6 }, () => rt.dispatchPanelApi('/api/snapshot', {}))
  );
  assert.equal(snaps.every((s) => s.ok === true && s.accounts?.version === 1), true);
  assert.equal(invokeCounts.get('/accounts-overview'), 1, '并发 6 次快照应合并为 1 次 /accounts-overview');
  assert.equal(invokeCounts.get('/quota'), 1, '并发 6 次快照应合并为 1 次 /quota');
  assert.equal(launcherCalls, 1, '并发 6 次快照应合并为 1 次 launcher 检查');

  // 并发 4 次 /api/invoke 只读路由应合并为 1 次
  const readInvokes = await Promise.all(
    Array.from({ length: 4 }, () => rt.dispatchPanelApi('/api/invoke', { route: '/runtime-info', body: {} }))
  );
  assert.equal(readInvokes.every((r) => r.ok === true && r.version === 1), true);
  assert.equal(invokeCounts.get('/runtime-info'), 1, '并发只读 /api/invoke 必须 Single-Flight 合并');

  // 写操作 /save-settings 并发 2 次不得合并，且写后立即失效所有只读缓存
  const writes = await Promise.all([
    rt.dispatchPanelApi('/api/invoke', { route: '/save-settings', body: { a: 1 } }),
    rt.dispatchPanelApi('/api/invoke', { route: '/save-settings', body: { a: 2 } })
  ]);
  assert.equal(writes.every((w) => w.ok === true), true);
  assert.equal(invokeCounts.get('/save-settings'), 2, '写操作绝不得被 Single-Flight 合并');

  // 写后立即读取快照与 /runtime-info 必须穿透拿到最新 versionCounter (3)
  const snapAfterWrite = await rt.dispatchPanelApi('/api/snapshot', {});
  assert.equal(snapAfterWrite.accounts.version, 3, '写后只读快照必须即时失效并读取新版本');
  const runtimeAfterWrite = await rt.dispatchPanelApi('/api/invoke', { route: '/runtime-info', body: {} });
  assert.equal(runtimeAfterWrite.version, 3, '写后只读 /api/invoke 必须即时失效');
  assert.equal(invokeCounts.get('/runtime-info'), 2);
});

test('W7-A 5: MCP Entry 只读 RPC Single-Flight 合并（独立保留各请求 id）与写操作即时失效', async () => {
  const mcpMod = await import(pathToFileURL(path.join(ROOT, 'sidecars', 'panel', 'mcp-entry.mjs')).href);
  const readCache = mcpMod.createMcpReadSingleFlightCache({ windowMs: 500 });

  let stateVersion = 1;
  let quotaCalls = 0;
  let switchCalls = 0;
  const mockRemoteMcp = {
    async handleMcpJsonRpcMessage(msg) {
      if (msg.method === 'tools/call' && msg.params?.name === 'get_accounts_quota') {
        quotaCalls += 1;
        await new Promise((resolve) => setTimeout(resolve, 25));
        return { jsonrpc: '2.0', id: msg.id, result: { version: stateVersion } };
      }
      if (msg.method === 'tools/call' && msg.params?.name === 'request_account_switch') {
        switchCalls += 1;
        await new Promise((resolve) => setTimeout(resolve, 10));
        stateVersion += 1;
        return { jsonrpc: '2.0', id: msg.id, result: { switched: true, version: stateVersion } };
      }
      return { jsonrpc: '2.0', id: msg.id, result: {} };
    }
  };

  // 并发 5 个不同 id 的只读配额查询，应合并为 1 次底层调用且各自返回原 id
  const reads = await Promise.all([101, 102, 103, 104, 105].map((id) => mcpMod.dispatchMcpEntryMessage(
    { jsonrpc: '2.0', id, method: 'tools/call', params: { name: 'get_accounts_quota', arguments: {} } },
    { enableRemoteControl: true, remoteMcpModule: mockRemoteMcp, readCache }
  )));
  assert.equal(quotaCalls, 1, '并发 5 次 MCP 只读配额查询应合并为 1 次底层调用');
  assert.deepEqual(reads.map((r) => r.id), [101, 102, 103, 104, 105], '每个并发调用方必须拿到自己的 JSON-RPC id');
  assert.equal(reads.every((r) => r.result.version === 1), true);

  // 写操作 request_account_switch 并发 2 次不得合并，且写后即时失效只读缓存
  const switches = await Promise.all([201, 202].map((id) => mcpMod.dispatchMcpEntryMessage(
    { jsonrpc: '2.0', id, method: 'tools/call', params: { name: 'request_account_switch', arguments: { confirm: true, targetIndex: 2 } } },
    { enableRemoteControl: true, allowRemoteSwitch: true, remoteMcpModule: mockRemoteMcp, readCache }
  )));
  assert.equal(switchCalls, 2, 'MCP 写操作不得合并');
  assert.deepEqual(switches.map((r) => r.id), [201, 202]);

  const readAfterSwitch = await mcpMod.dispatchMcpEntryMessage(
    { jsonrpc: '2.0', id: 301, method: 'tools/call', params: { name: 'get_accounts_quota', arguments: {} } },
    { enableRemoteControl: true, remoteMcpModule: mockRemoteMcp, readCache }
  );
  assert.equal(quotaCalls, 2, '切号写操作后只读缓存必须即时失效');
  assert.equal(readAfterSwitch.result.version, 3);

  // Stdio 传输层并发只读帧同样触发 Single-Flight 并正确写回全部响应
  const inStream = new PassThrough();
  const outStream = new PassThrough();
  const outBuf = [];
  outStream.on('data', (c) => outBuf.push(c.toString('utf8')));
  const trReadCache = mcpMod.createMcpReadSingleFlightCache({ windowMs: 500 });
  const beforeTrCalls = quotaCalls;
  const tr = mcpMod.createMcpEntryTransport({
    input: inStream,
    output: outStream,
    enableRemoteControl: true,
    remoteMcpModule: mockRemoteMcp,
    readCache: trReadCache
  });
  inStream.write(`${JSON.stringify({ jsonrpc: '2.0', id: 401, method: 'tools/call', params: { name: 'get_accounts_quota', arguments: {} } })}\n`);
  inStream.write(`${JSON.stringify({ jsonrpc: '2.0', id: 402, method: 'tools/call', params: { name: 'get_accounts_quota', arguments: {} } })}\n`);
  inStream.end();
  await tr.flush();
  tr.destroy();

  const lines = outBuf.join('').trim().split(/\r?\n/).map((l) => JSON.parse(l));
  assert.equal(lines.length, 2);
  assert.deepEqual(lines.map((l) => l.id).sort((a, b) => a - b), [401, 402]);
  assert.equal(quotaCalls - beforeTrCalls, 1, 'Stdio 传输层并发只读查询应合并为 1 次执行');
});

test('W7-A 6: Sidecar 与 MCP Entry 在 SIGINT/SIGTERM 及父进程 stdin 关闭时彻底回收定时器、监听器与子服务', async () => {
  const mainMod = await import(pathToFileURL(path.join(ROOT, 'sidecars', 'panel', 'main.mjs')).href);
  const mcpMod = await import(pathToFileURL(path.join(ROOT, 'sidecars', 'panel', 'mcp-entry.mjs')).href);

  // 1. bindSidecarLifecycleSignals 响应父进程 stdin end/close 与 SIGTERM/SIGINT，且幂等清理所有监听器
  const fakeProc = new EventEmitter();
  const fakeStdin = new PassThrough();
  const events = [];
  const binding = mainMod.bindSidecarLifecycleSignals({
    proc: fakeProc,
    stdin: fakeStdin,
    watchStdin: true,
    onSignalExit: (sig) => events.push(`signal:${sig}`),
    onParentStdinClosed: (reason) => events.push(`parent:${reason}`)
  });
  assert.equal(binding.watchingStdin, true);
  fakeStdin.end();
  await new Promise((resolve) => setImmediate(resolve));
  fakeProc.emit('SIGTERM');
  assert.deepEqual(events, ['parent:stdin_end'], 'stdin 结束应只触发一次父进程断开回收');
  assert.equal(fakeProc.listenerCount('SIGTERM'), 0, '触发后应移除所有进程信号监听');
  assert.equal(fakeProc.listenerCount('SIGINT'), 0);
  assert.equal(fakeStdin.listenerCount('close'), 0);

  // 2. bindMcpEntryLifecycle 响应 SIGINT/SIGTERM 与 stdin end，确保销毁传输层且不残留监听
  const mcpProc = new EventEmitter();
  const mcpIn = new PassThrough();
  const mcpOut = new PassThrough();
  let destroyed = 0;
  let flushed = 0;
  const exitCodes = [];
  const mcpLife = mcpMod.bindMcpEntryLifecycle({
    proc: mcpProc,
    input: mcpIn,
    output: mcpOut,
    flushTimeoutMs: 200,
    transport: {
      flush: async () => { flushed += 1; },
      destroy: () => { destroyed += 1; }
    },
    exit: (code) => { exitCodes.push(code); }
  });
  mcpIn.resume();
  mcpIn.end();
  await new Promise((resolve) => setTimeout(resolve, 30));
  mcpProc.emit('SIGINT');
  assert.equal(flushed, 1);
  assert.equal(destroyed, 1);
  assert.deepEqual(exitCodes, [0]);
  assert.equal(mcpProc.listenerCount('SIGINT'), 0);
  assert.equal(mcpProc.listenerCount('SIGTERM'), 0);
  mcpLife.dispose();

  // 3. 真实子进程 E2E：父进程关闭 stdin 管道后，Sidecar 进程主动回收所有句柄并按时退出（绝不成孤儿）
  const mainUrl = pathToFileURL(path.join(ROOT, 'sidecars', 'panel', 'main.mjs')).href;
  const childScript = `
    import { bootNativeSidecarRuntime, bindSidecarLifecycleSignals, createGracefulExitController } from ${JSON.stringify(mainUrl)};
    let rt = null;
    let binding = null;
    const exitCtrl = createGracefulExitController({
      forceExitMs: 1200,
      onShutdown: async ({ disposeWindows }) => {
        binding?.dispose?.();
        if (rt) await rt.shutdown({ disposeWindows });
      }
    });
    binding = bindSidecarLifecycleSignals({
      proc: process,
      stdin: process.stdin,
      onSignalExit: () => { void exitCtrl.triggerExit(true); },
      onParentStdinClosed: () => { void exitCtrl.triggerExit(false); }
    });
    rt = await bootNativeSidecarRuntime({
      testMode: true,
      forceStandalone: true,
      standalonePort: 0,
      skipAutoLauncherSync: true
    });
    process.stdout.write('READY\\n');
  `;

  const child = spawn(process.execPath, ['--input-type=module', '-e', childScript], {
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
    env: { ...process.env, AG_METER_TEST_MODE: '1' }
  });

  let stdoutBuf = '';
  const readyPromise = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('sidecar child startup timeout')), 8000);
    child.stdout.on('data', (chunk) => {
      stdoutBuf += chunk.toString('utf8');
      if (stdoutBuf.includes('READY')) {
        clearTimeout(timer);
        resolve();
      }
    });
    child.once('exit', (code) => {
      clearTimeout(timer);
      if (!stdoutBuf.includes('READY')) reject(new Error(`sidecar child exited early: ${code}`));
    });
  });

  await readyPromise;
  const exitWait = new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      try { child.kill('SIGKILL'); } catch { }
      reject(new Error('orphan sidecar did not exit after parent stdin closed'));
    }, 5000);
    child.once('exit', (code, signal) => {
      clearTimeout(timer);
      resolve({ code, signal });
    });
  });

  // 关闭父进程 stdin 管道模拟宿主崩溃/关闭
  child.stdin.end();
  const exitRes = await exitWait;
  assert.equal(exitRes.code, 0, '父进程关闭 stdin 后 Sidecar 应以退出码 0 干净自退');
});
