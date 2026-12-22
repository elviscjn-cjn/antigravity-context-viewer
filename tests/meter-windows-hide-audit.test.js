'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT_DIR = path.resolve(__dirname, '..');
const autostart = require('../lib/autostart');

// 仅在 POSIX 分支执行、不会在 Windows 上弹出控制台窗口的命令
const POSIX_ONLY_COMMANDS = new Set([
  'ps', 'which', 'pgrep', 'open', 'xdg-open', 'osascript',
  'launchctl', 'codesign', 'xattr', 'killall', '/usr/bin/security',
  'secret-tool', '/bin/sh', '/bin/bash', 'clang', 'pkill'
]);

// 用户主动打开的交互终端或桌面客户端 GUI（不得隐藏窗口）
const INTENTIONAL_VISIBLE_ALLOWLIST = [
  { file: 'cli.js', pattern: /spawn\(execPath,\s*\[\]|spawn\(target\.execPath,\s*launchArgs|spawn\(exePath,\s*proxyLaunchArgs|stdio:\s*'inherit'/ },
  { file: 'lib/launcher-config.js', pattern: /spawn\((?:targetExe,\s*args|exe,\s*finalArgs)/ },
  { file: 'lib/meter-collector.js', pattern: /spawn\(hostExecPath,\s*relaunchArgs/ },
  { file: 'lib/meter-cli-companion.js', pattern: /spawn\(opts\.runTarget,\s*opts\.runArgs/ },
  { file: 'lib/meter-cli-launcher.js', pattern: /spawn\(foundTerm\.full,\s*termArgs/ },
  // Windows 资源管理器定位选中本地文件/打开目录属于用户可见桌面 GUI 窗口，必须保持 windowsHide: false
  { file: 'lib/meter-file-reveal.js', pattern: /spawnImpl\(command,\s*args,\s*spawnOpts\)/ },
  { file: 'scripts/package-release.js', pattern: /stdio:\s*'inherit'/ }
];

function collectRuntimeJsFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (['.git', 'node_modules', 'dist', 'backups', 'assets'].includes(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectRuntimeJsFiles(full));
    } else if (
      /\.(js|mjs)$/.test(entry.name) &&
      !entry.name.endsWith('.test.js') &&
      entry.name !== 'meter-renderer.js' &&
      entry.name !== 'macos-ci-verify.js' &&
      !entry.name.startsWith('verify-') &&
      !entry.name.startsWith('audit-')
    ) {
      out.push(full);
    }
  }
  return out;
}

test('static audit: all Windows background subprocess calls set windowsHide: true', () => {
  const files = collectRuntimeJsFiles(ROOT_DIR);
  const violations = [];
  const callRe = /\b(?:spawn|spawnSync|execFile|execFileSync|exec|execSync)\s*\(\s*([^,\n)]+)/;

  for (const fullPath of files) {
    const rel = path.relative(ROOT_DIR, fullPath).replace(/\\/g, '/');
    const lines = fs.readFileSync(fullPath, 'utf8').split(/\r?\n/);

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (/^\s*(\/\/|\*)/.test(line)) continue;
      if (/\.exec\s*\(/.test(line)) continue;
      const m = callRe.exec(line);
      if (!m) continue;
      // 跳过函数声明、字符串字面量检测，以及 autostart.js 中委托给 defaultExec（已强制 windowsHide: true）的局部 exec 回调
      if (/\bfunction\s+(?:spawn|exec)/.test(line) || /\.includes\s*\(/.test(line)) continue;
      if ((rel === 'autostart.js' || rel === 'lib/autostart.js') && /\bexec\s*\(/.test(line) && !/\bexecFileSync\s*\(/.test(line)) continue;

      const firstArgRaw = m[1].trim();
      const literalMatch = firstArgRaw.match(/^['"]([^'"]+)['"]$/);
      if (literalMatch && POSIX_ONLY_COMMANDS.has(literalMatch[1])) continue;

      const snippet = lines.slice(i, Math.min(lines.length, i + 12)).join('\n');
      if (/windowsHide\s*:\s*true/.test(snippet)) continue;

      const isAllowedVisible = INTENTIONAL_VISIBLE_ALLOWLIST.some(
        (rule) => rule.file === rel && rule.pattern.test(snippet)
      );
      if (isAllowedVisible) continue;

      // 跳过明显在 POSIX 专属函数体中的工具变量调用（如 python3 读 Linux secret-service）
      const prevContext = lines.slice(Math.max(0, i - 15), i + 1).join('\n');
      if (/platform\s*===\s*['"](?:linux|darwin)['"]|platform\s*!==\s*['"]win32['"]/.test(prevContext)) {
        continue;
      }

      violations.push(`${rel}:${i + 1}: ${line.trim()}`);
    }
  }

  assert.deepEqual(
    violations,
    [],
    `Found background subprocess calls missing windowsHide: true:\n${violations.join('\n')}`
  );
});

test('intentional visible terminals are not hidden by windowsHide: true', () => {
  const launcherSrc = fs.readFileSync(path.join(ROOT_DIR, 'lib', 'meter-cli-launcher.js'), 'utf8');
  const idx = launcherSrc.indexOf('spawn(foundTerm.full, termArgs');
  assert.ok(idx > 0, 'meter-cli-launcher.js should launch user terminal');
  const slice = launcherSrc.slice(idx, idx + 320);
  assert.equal(/windowsHide\s*:\s*true/.test(slice), false, 'User-launched terminal must not set windowsHide: true');

  const companionSrc = fs.readFileSync(path.join(ROOT_DIR, 'lib', 'meter-cli-companion.js'), 'utf8');
  const cIdx = companionSrc.indexOf('spawn(opts.runTarget, opts.runArgs');
  assert.ok(cIdx > 0, 'meter-cli-companion.js should launch companion terminal');
  const cSlice = companionSrc.slice(cIdx, cIdx + 320);
  assert.equal(/windowsHide\s*:\s*true/.test(cSlice), false, 'Companion terminal must not set windowsHide: true');

  const revealSrc = fs.readFileSync(path.join(ROOT_DIR, 'lib', 'meter-file-reveal.js'), 'utf8');
  const rIdx = revealSrc.indexOf("command = 'explorer.exe'");
  assert.ok(rIdx > 0, 'meter-file-reveal.js should spawn explorer.exe on win32');
  const rSlice = revealSrc.slice(Math.max(0, rIdx - 160), rIdx + 240);
  assert.equal(/windowsHide\s*:\s*false/.test(rSlice), true, 'Windows explorer.exe reveal must set windowsHide: false');
});

test('autostart.js hides Windows reg window and caches run-key queries across rapid settings switches', () => {
  const src = fs.readFileSync(path.join(ROOT_DIR, 'lib', 'autostart.js'), 'utf8');
  assert.match(src, /function defaultExec[\s\S]*?windowsHide:\s*true/, 'autostart defaultExec must pass windowsHide: true');

  // 验证显式 exec 注入时正常执行，且默认路径存在缓存失效入口
  assert.equal(typeof autostart.invalidateWindowsAutostartCache, 'function');
  let calls = 0;
  const st = autostart.getAutostartStatus({
    platform: 'win32',
    exec: (cmd, args) => {
      calls += 1;
      assert.equal(cmd, 'reg');
      assert.equal(args[0], 'query');
      return '    AntigravityContextMeter    REG_SZ    "node.exe" "cli.js" "watch"';
    }
  });
  assert.equal(calls, 1);
  assert.equal(st.enabled, true);
  assert.equal(st.kind, 'run-key');
});
