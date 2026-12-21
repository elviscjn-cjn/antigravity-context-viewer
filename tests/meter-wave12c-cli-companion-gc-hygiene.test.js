'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const companion = require('../lib/meter-cli-companion');
const adapter = require('../lib/meter-cli-adapter');

const ROOT_DIR = path.resolve(__dirname, '..');

function makeTempDir(prefix = 'acv-w12c-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('W12-C 1: pruneDeadProcessRegistryEntries 自动回收过期死 PID、保留宽限期内近期记录并剔除畸形条目', () => {
  const now = 1_760_000_000_000;
  const ttl = companion.DEFAULT_DEAD_PID_TTL_MS;
  assert.equal(ttl, 5 * 60 * 1000);

  const reg = {
    '1001': { pid: 1001, sessionId: 'dead-expired-1', cwd: '/repo/a', updatedAt: now - ttl - 1000 },
    '1002': { pid: 1002, sessionId: 'dead-no-ts', cwd: '/repo/b' },
    '1003': { pid: 1003, sessionId: 'dead-grace-recent', cwd: '/repo/c', updatedAt: now - 60_000 },
    '2001': { pid: 2001, sessionId: 'alive-old', cwd: '/repo/d', updatedAt: now - 24 * 60 * 60 * 1000 },
    'bad-key': { pid: 0, sessionId: 'invalid-key', updatedAt: now },
    '3001': { pid: 3001, sessionId: '   ', updatedAt: now }
  };

  const aliveSet = new Set([2001]);
  const res = companion.pruneDeadProcessRegistryEntries(reg, {
    now,
    deadTtlMs: ttl,
    isPidAliveFn: (pid) => aliveSet.has(pid)
  });

  assert.equal(res.changed, true);
  assert.equal(res.removedDead, 2, '超过 5 分钟的死进程与缺失时间戳的死进程必须被回收');
  assert.equal(res.removedInvalid, 2, '非法键或空 sessionId 脏条目必须被剔除');
  assert.equal(res.evictedOverflow, 0);
  assert.equal(res.kept, 2);
  assert.equal(res.registry['1001'], undefined);
  assert.equal(res.registry['1002'], undefined);
  assert.equal(res.registry['bad-key'], undefined);
  assert.equal(res.registry['3001'], undefined);
  assert.equal(res.registry['1003']?.sessionId, 'dead-grace-recent', '宽限期内的近期退出记录应保留');
  assert.equal(res.registry['2001']?.sessionId, 'alive-old', '存活 PID 不受年龄阈值影响');

  // 再次对已干净结果执行清理，应返回 changed: false
  const second = companion.pruneDeadProcessRegistryEntries(res.registry, {
    now,
    deadTtlMs: ttl,
    isPidAliveFn: (pid) => aliveSet.has(pid)
  });
  assert.equal(second.changed, false);
  assert.equal(second.removedDead, 0);
  assert.equal(second.kept, 2);
});

test('W12-C 2: 存活 PID 即使超龄也严格保留，并在真实进程注册表写入中免遭误删', (t) => {
  const tmpDir = makeTempDir('acv-w12c-alive-');
  t.after(() => {
    companion.clearCompanionCaches();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  companion.clearCompanionCaches();
  const now = Date.now();
  const regPath = path.join(tmpDir, '.cli-process-sessions.json');
  const seed = {
    [String(process.pid)]: {
      pid: process.pid,
      sessionId: 'sess-current-alive',
      cwd: tmpDir,
      updatedAt: now - 48 * 60 * 60 * 1000
    },
    '2147483601': {
      pid: 2147483601,
      sessionId: 'sess-dead-old',
      cwd: tmpDir,
      updatedAt: now - 10 * 60 * 1000
    }
  };
  fs.writeFileSync(regPath, JSON.stringify(seed, null, 2) + '\n', 'utf8');

  const recRes = companion.recordProcessSessionBinding({
    pid: 2147483602,
    sessionId: 'sess-new-peer',
    cwd: tmpDir,
    stateDir: tmpDir,
    now
  });

  assert.equal(recRes.ok, true);
  assert.equal(recRes.written, true);
  assert.equal(recRes.removedDead, 1);

  const after = companion.readProcessRegistry(tmpDir);
  assert.equal(after[String(process.pid)]?.sessionId, 'sess-current-alive', '当前真实存活进程必须严格保留');
  assert.equal(after['2147483601'], undefined, '超过 5 分钟的死 PID 必须已回收');
  assert.equal(after['2147483602']?.sessionId, 'sess-new-peer');
});

test('W12-C 3: 注册表容量上限保护 (默认 128) 优先保留受保护 PID 与所有存活 PID 并按更新时间淘汰最旧条目', () => {
  assert.equal(companion.DEFAULT_REGISTRY_MAX_ENTRIES, 128);
  const now = 1_760_000_000_000;
  const reg = {};
  const aliveSet = new Set();

  // 写入 10 个非常老但存活的 PID
  for (let i = 1; i <= 10; i++) {
    const pid = 10000 + i;
    aliveSet.add(pid);
    reg[String(pid)] = {
      pid,
      sessionId: `alive-${i}`,
      cwd: '/work/alive',
      updatedAt: now - 86_400_000 - i * 1000
    };
  }

  // 写入 160 个未超过 5 分钟阈值的近期已退出 PID
  for (let i = 1; i <= 160; i++) {
    const pid = 20000 + i;
    reg[String(pid)] = {
      pid,
      sessionId: `recent-dead-${i}`,
      cwd: '/work/dead',
      updatedAt: now - (160 - i) * 1000
    };
  }

  const pruned = companion.pruneDeadProcessRegistryEntries(reg, {
    now,
    deadTtlMs: companion.DEFAULT_DEAD_PID_TTL_MS,
    maxEntries: 128,
    isPidAliveFn: (pid) => aliveSet.has(pid),
    protectPid: 20001
  });

  assert.equal(pruned.changed, true);
  assert.equal(pruned.kept, 128);
  assert.equal(pruned.evictedOverflow, 42);

  // 所有 10 个存活 PID 和受保护 PID 全部保留
  for (const pid of aliveSet) {
    assert.ok(pruned.registry[String(pid)], `存活 PID ${pid} 不得被容量上限误淘汰`);
  }
  assert.ok(pruned.registry['20001'], 'protectPid 必须被优先保留');

  // 最新的近期条目保留，最旧的未受保护死条目被淘汰
  assert.ok(pruned.registry['20160'], '最新的近期记录应被保留');
  assert.equal(pruned.registry['20002'], undefined, '最旧的未受保护死记录应优先被淘汰');
});

test('W12-C 4: 清理或重复更新未改变注册表内容时严格跳过无谓磁盘重写', (t) => {
  const tmpDir = makeTempDir('acv-w12c-noop-write-');
  t.after(() => {
    companion.clearCompanionCaches();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  companion.clearCompanionCaches();
  const baseNow = 1_760_000_000_000;
  const regPath = path.join(tmpDir, '.cli-process-sessions.json');

  // 首次写入落盘
  const first = companion.recordProcessSessionBinding({
    pid: process.pid,
    sessionId: 'sess-stable-1',
    cwd: tmpDir,
    stateDir: tmpDir,
    now: baseNow
  });
  assert.equal(first.ok, true);
  assert.equal(first.written, true);

  // 将文件 mtime 回拨 30 秒，便于精准验证后续是否发生实际写盘
  const past = new Date(Date.now() - 30_000);
  fs.utimesSync(regPath, past, past);
  companion.clearCompanionCaches();
  const mtimeBefore = fs.statSync(regPath).mtimeMs;

  // 1. 相同绑定在续期窗口内再次调用，无死进程需要清理 -> 跳过写盘
  const second = companion.recordProcessSessionBinding({
    pid: process.pid,
    sessionId: 'sess-stable-1',
    cwd: tmpDir,
    stateDir: tmpDir,
    now: baseNow + 5_000
  });
  assert.equal(second.ok, true);
  assert.equal(second.written, false, '未改变注册表内容时必须跳过磁盘重写');
  assert.equal(fs.statSync(regPath).mtimeMs, mtimeBefore);

  // 2. 删除不存在的 PID 且无过期死条目 -> 跳过写盘
  const rmNoop = companion.removeProcessSessionBinding(99999999, {
    stateDir: tmpDir,
    now: baseNow + 6_000
  });
  assert.equal(rmNoop.ok, true);
  assert.equal(rmNoop.written, false);
  assert.equal(fs.statSync(regPath).mtimeMs, mtimeBefore);

  // 3. writeProcessRegistryAtomic 写入等价对象 -> 跳过写盘
  const curObj = companion.readProcessRegistry(tmpDir);
  const atomicNoop = companion.writeProcessRegistryAtomic(regPath, curObj, {
    now: baseNow + 6_000
  });
  assert.equal(atomicNoop.written, false);
  assert.equal(fs.statSync(regPath).mtimeMs, mtimeBefore);
});

test('W12-C 5: readTailJsonlRecordsSync 对空文件、空白/BOM、不存在文件与非法路径零崩溃确定性返回', (t) => {
  const tmpDir = makeTempDir('acv-w12c-tail-empty-');
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  // 1. 空文件
  const emptyPath = path.join(tmpDir, 'empty.jsonl');
  fs.writeFileSync(emptyPath, '', 'utf8');
  const emptyRes = adapter.readTailJsonlRecordsSync(emptyPath);
  assert.equal(emptyRes.ok, true);
  assert.deepEqual(emptyRes.records, []);
  assert.equal(emptyRes.latest, null);
  assert.equal(emptyRes.stats.fileSize, 0);
  assert.equal(emptyRes.stats.validLines, 0);
  assert.equal(emptyRes.stats.corruptLines, 0);

  // 2. 仅空白行文件
  const blankPath = path.join(tmpDir, 'blank.jsonl');
  fs.writeFileSync(blankPath, '   \r\n\n\t  \n', 'utf8');
  const blankRes = adapter.readTailJsonlRecordsSync(blankPath);
  assert.equal(blankRes.ok, true);
  assert.deepEqual(blankRes.records, []);
  assert.equal(blankRes.latest, null);
  assert.equal(blankRes.stats.totalLines, 0);

  // 3. 带 UTF-8 BOM 首行的有效记录
  const bomPath = path.join(tmpDir, 'bom.jsonl');
  fs.writeFileSync(bomPath, '\uFEFF{"sessionId":"bom-ok","usedTokens":42}\n', 'utf8');
  const bomRes = adapter.readTailJsonlRecordsSync(bomPath);
  assert.equal(bomRes.ok, true);
  assert.equal(bomRes.latest?.sessionId, 'bom-ok');
  assert.equal(bomRes.latest?.usedTokens, 42);

  // 4. 非法路径与不存在文件均零崩溃返回确定性结构
  for (const badPath of [null, undefined, '', '   ', 12345, path.join(tmpDir, 'missing.jsonl')]) {
    const res = adapter.readTailJsonlRecordsSync(badPath, null);
    assert.equal(res.ok, false);
    assert.deepEqual(res.records, []);
    assert.equal(res.latest, null);
    assert.equal(typeof res.error, 'string');
    assert.ok(res.stats && typeof res.stats.fileSize === 'number');
  }
});

test('W12-C 6: readTailJsonlRecordsSync 对超长无换行损坏单行、超长中间畸形行与深层嵌套垃圾零崩溃容错', (t) => {
  const tmpDir = makeTempDir('acv-w12c-tail-malformed-');
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  // 1. 整个文件只有一条 220KB 且无任何换行符的损坏单行（大于 maxBytes=16KB）
  const singleHugePath = path.join(tmpDir, 'single-huge-corrupt.jsonl');
  fs.writeFileSync(singleHugePath, '{"broken":"' + 'A'.repeat(220 * 1024), 'utf8');
  const res1 = adapter.readTailJsonlRecordsSync(singleHugePath, { maxBytes: 16 * 1024 });
  assert.equal(res1.ok, true);
  assert.deepEqual(res1.records, []);
  assert.equal(res1.latest, null);
  assert.equal(res1.stats.truncated, true);
  assert.equal(res1.stats.droppedPartialHead, true);
  assert.equal(res1.stats.oversizedLines, 1);
  assert.equal(res1.stats.corruptLines, 1);

  // 2. 未截断文件中夹杂超过 maxLineChars 的超长损坏行、极深嵌套行与二进制 NUL 脏行，仍准确提取邻近有效行
  const mixedPath = path.join(tmpDir, 'mixed-corrupt.jsonl');
  const hugeLine = '{"corrupt_huge":"' + 'Z'.repeat(20 * 1024);
  const deepNested = '['.repeat(12000) + ']'.repeat(12000);
  const nulLine = '{"bad":\u0000\u0001\u0002}';
  const content = [
    JSON.stringify({ sessionId: 'ok-1', usedTokens: 100 }),
    hugeLine,
    deepNested,
    nulLine,
    JSON.stringify({ sessionId: 'ok-2', usedTokens: 256 })
  ].join('\n') + '\n';
  fs.writeFileSync(mixedPath, content, 'utf8');

  const res2 = adapter.readTailJsonlRecordsSync(mixedPath, {
    maxBytes: 128 * 1024,
    maxLineChars: 4096
  });
  assert.equal(res2.ok, true);
  assert.equal(res2.records.length, 2);
  assert.equal(res2.records[0].sessionId, 'ok-1');
  assert.equal(res2.latest?.sessionId, 'ok-2');
  assert.equal(res2.latest?.usedTokens, 256);
  assert.ok(res2.stats.oversizedLines >= 2, '超长损坏行与超长深层嵌套行应直接触发长度熔断');
  assert.ok(res2.stats.corruptLines >= 3);
});

test('W12-C 7: 后台子进程 probes 显式携带 windowsHide: true 与合理 timeout，伴随交互终端保持安全兜底', (t) => {
  const tmpDir = makeTempDir('acv-w12c-winhide-');
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  // 1. 动态验证 resolveAgyLaunchChain 的后台探测子进程参数
  const recordedCalls = [];
  adapter.resolveAgyLaunchChain({
    platform: 'win32',
    _execFileSync: (bin, args, opts) => {
      recordedCalls.push({ bin, args, opts });
      return '';
    }
  });
  assert.equal(recordedCalls.length, 1);
  assert.equal(recordedCalls[0].bin, 'where.exe');
  assert.equal(recordedCalls[0].opts.windowsHide, true);
  assert.ok(recordedCalls[0].opts.timeout > 0 && recordedCalls[0].opts.timeout <= 10_000);

  // 2. 动态验证 getShortPath 在 Windows 含空格真实路径下的探测子进程参数
  const spacedDir = path.join(tmpDir, 'dir with space');
  fs.mkdirSync(spacedDir, { recursive: true });
  const shortCalls = [];
  adapter.getShortPath(spacedDir, {
    platform: 'win32',
    _execFileSync: (bin, args, opts) => {
      shortCalls.push({ bin, args, opts });
      return spacedDir;
    }
  });
  assert.equal(shortCalls.length, 1);
  assert.equal(shortCalls[0].bin, 'cmd.exe');
  assert.equal(shortCalls[0].opts.windowsHide, true);
  assert.ok(shortCalls[0].opts.timeout > 0 && shortCalls[0].opts.timeout <= 5_000);

  // 3. 静态审计 meter-cli-adapter.js 所有子进程调用都带 windowsHide: true 与 timeout
  const adapterSrc = fs.readFileSync(path.join(ROOT_DIR, 'lib', 'meter-cli-adapter.js'), 'utf8');
  const adapterLines = adapterSrc.split(/\r?\n/);
  const execCallRe = /\b(?:execFileSync|execProbe)\s*\(/;
  let checkedAdapterCalls = 0;
  for (let i = 0; i < adapterLines.length; i++) {
    const line = adapterLines[i];
    if (/^\s*(\/\/|\*)/.test(line)) continue;
    if (!execCallRe.test(line)) continue;
    checkedAdapterCalls += 1;
    const block = adapterLines.slice(i, Math.min(adapterLines.length, i + 10)).join('\n');
    assert.match(block, /windowsHide\s*:\s*true/, `meter-cli-adapter.js:${i + 1} 缺少 windowsHide: true`);
    assert.match(block, /timeout\s*:/, `meter-cli-adapter.js:${i + 1} 缺少 timeout 配置`);
  }
  assert.ok(checkedAdapterCalls >= 4, '应至少覆盖全部 4 处后台探测/自检调用');

  // 4. 静态审计 meter-cli-companion.js：后台 cmd.exe title 必须带 /d、windowsHide: true 与 timeout，前台交互 spawn 保持 windowsHide: false 且具 try/catch 兜底
  const companionSrc = fs.readFileSync(path.join(ROOT_DIR, 'lib', 'meter-cli-companion.js'), 'utf8');
  assert.match(companionSrc, /spawnSync\('cmd\.exe',\s*\['\/d',\s*'\/c',\s*'title'[\s\S]*?windowsHide:\s*true[\s\S]*?timeout:\s*1000/);
  assert.match(companionSrc, /try\s*\{\s*child\s*=\s*spawn\(opts\.runTarget,\s*opts\.runArgs,[\s\S]*?windowsHide:\s*false[\s\S]*?\}\s*catch\s*\(/);

  // 5. setTerminalTitle 遇到含 shell 元字符的标题不抛出异常
  assert.doesNotThrow(() => {
    companion.setTerminalTitle('Context 42% & echo hacked | > NUL \x07');
  });
});

test('W12-C 8: 零永久禁用词静态守卫', () => {
  const forbiddenPatterns = [
    new RegExp('\u9a7e\u9a76\u8231', 'i'),
    new RegExp('cock\x70it', 'i'),
    new RegExp('\u5723\u8bde', 'i')
  ];
  const filesToAudit = [
    path.join(ROOT_DIR, 'lib', 'meter-cli-companion.js'),
    path.join(ROOT_DIR, 'lib', 'meter-cli-adapter.js'),
    __filename
  ];

  for (const filePath of filesToAudit) {
    const content = fs.readFileSync(filePath, 'utf8');
    for (const re of forbiddenPatterns) {
      assert.equal(re.test(content), false, `文件 ${path.basename(filePath)} 不得包含永久禁用词 ${re}`);
    }
  }
});
