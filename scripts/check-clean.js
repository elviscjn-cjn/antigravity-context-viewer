'use strict';
/**
 * Release hygiene scanner for Antigravity Context & Token Viewer.
 * Scans:
 *   1) Repository non-test source files & documentation
 *   2) Built meter-renderer.js bundle
 *   3) Extracted contents of release .zip packages (when --release-dir or --zip is given, or dist/release exists)
 *
 * Severity levels:
 *   - blocking: fails the check (exit code 1) when any non-whitelisted match is found
 *   - advisory: reports hit counts for absolute phrasing inside comments without failing
 */

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const ROOT_DIR = path.resolve(__dirname, '..');
const WHITELIST_PATH = path.join(__dirname, 'check-clean-whitelist.json');

const SKIP_DIRS = new Set([
  '.git',
  'node_modules',
  'dist',
  'backups',
  'test-fixtures',
  '__pycache__',
  '.local',
  'releases',
  'docs'
]);

const TEXT_EXTENSIONS = new Set([
  '.js', '.mjs', '.cjs', '.json', '.md', '.bat', '.cmd', '.ps1', '.sh',
  '.py', '.css', '.html', '.cs', '.yml', '.yaml', '.txt', '.rs', '.toml'
]);

const CLI_OUTPUT_FILES = new Set([
  'cli.js',
  'install.js',
  'lib/install.js',
  'restore.js',
  'lib/restore.js',
  'native-plugin-installer.js',
  'lib/native-plugin-installer.js',
  'install.bat',
  'uninstall.bat',
  'install.sh',
  'uninstall.sh',
  'install-plugin.bat',
  'uninstall-plugin.bat',
  'install-plugin.sh',
  'uninstall-plugin.sh',
  'scripts/installers/install-plugin.bat',
  'scripts/installers/uninstall-plugin.bat',
  'scripts/installers/install-plugin.sh',
  'scripts/installers/uninstall-plugin.sh',
  'scripts/package-release.js',
  'scripts/build-renderer.js'
]);

const BLOCKING_RULES = [
  {
    id: 'internal-ticket-id',
    label: '内部工单号 (ELV-xxx)',
    regex: /\bELV-\d+\b/gi,
    scope: 'all'
  },
  {
    id: 'internal-task-tag',
    label: '内部任务/补验/补充编号',
    regex: /(?:任务\s*\d+|补验\s*[A-Z0-9]*|补充\s*\d+)/g,
    scope: 'all'
  },
  {
    id: 'dev-process-phrase',
    label: '开发过程内部用语',
    regex: /(?:按用户要求|规格要求|@[a-z0-9_-]+-lead\b)/gi,
    scope: 'all'
  },
  {
    id: 'local-absolute-path',
    label: '本机个人绝对路径',
    regex: /(?:[A-Za-z]:\\(?:Users\\elvis|AI_plugin|AntigravityContextMeter|Downloads)|\/Users\/elvis)/gi,
    scope: 'all'
  },
  {
    id: 'personal-account-email',
    label: '个人真实邮箱或账号',
    regex: /(?:1213811112222elvis|elvisbeiyong123|elvisnanisbest|jpchen0319|qq2049323189)(?:@gmail\.com)?/gi,
    scope: 'all'
  },
  {
    id: 'cli-bracket-or-emoji-tag',
    label: '命令行诊断方括号标签或前缀 emoji',
    regex: /\[(?:ELV-\d+[^\]]*|[^\]]*诊断|自愈[^\]]*|Watch|Installation|Restore|Packaging|Failure-Rollback|Fatal Rollback Error|macOS 预检|构建成功)\]|(?:console\.(?:log|warn|error|info)\s*\(\s*['"`]\s*[🚀✅❌⚠️🔧🔍📦🛠🎉✨🔥💡⚡🛡️📌🔄🧹🎯👉🚨ℹ️🪟🇨🇳⚪🟢🟡🔴⏳⏸️🗑️🔎📁🌐💻👋🩹])/g,
    scope: 'cli'
  },
  {
    id: 'user-visible-exaggeration',
    label: '用户可见文案中的绝对化或夸张用语',
    regex: /(?:绝不|严禁|彻底|精准|完美|强力|一键搞定|零(?:遗漏|开销|回归|闪烁|阻塞|延迟|卡顿|误差|侵入|入侵|依赖|相依|感知|风险|冲突|损耗|失败|丢失|污染|泄漏|泄露|漂移|抖动|中断|报错|改盘|改\s*app\.asar|工具开销))/g,
    scope: 'visible'
  },
  {
    id: 'user-visible-self-narration',
    label: '用户可见文案中的自述型实现标语',
    regex: /(?:原生免改盘|免改二进制|双栖(?:模式|挂载|已挂载|待带参|主窗口|UI)|一键带参重启)/g,
    scope: 'visible'
  },
  {
    id: 'external-reference-trace',
    label: '外部同类项目或参考实现残留',
    regex: /(?:QuotaPoolsWidget|computeQuotaPaceInfo|antigravity-usage-monitor|Antigravity-Manager|沿用参考|参考实现|1:1\s*复刻|Codex\s*录屏)/gi,
    scope: 'all'
  },
  {
    id: 'release-notes-internal-terms',
    label: 'RELEASE_NOTES.md 中的内部实现名词',
    regex: /(?:限速关卡|单测|computeUnifiedDisplaySpeed|runWithFeedback|syncQuotaFromHost|directBackupAccountQuotaQueryEnabled)/g,
    scope: 'release_notes'
  }
];

const ADVISORY_RULES = [
  {
    id: 'comment-absolute-words',
    label: '注释中的绝对化或禁止类AI用语',
    regex: /(?:绝不|严禁|禁止|彻底|精准|全面|完美|强力|一键搞定|绝对(?!定位|路径|阈值|时间|值|时刻|坐|像素|偏移|宽度|高度|地址|URL|重置)|零(?:遗漏|开销|回归|闪烁|阻塞|延迟|卡顿|误差|侵入|依赖|感知|风险|冲突|损耗|失败|丢失|污染|泄漏|泄露|漂移|抖动|中断|报错|固定坐标|残留|裁切|重叠))/g
  }
];

function loadWhitelist() {
  const raw = JSON.parse(fs.readFileSync(WHITELIST_PATH, 'utf8'));
  const fileSet = new Set((raw.fileAllowlist || []).map(e => String(e.path || '').replace(/\\/g, '/')));
  const patterns = (raw.patternAllowlist || []).map(e => ({
    id: e.id,
    reason: e.reason,
    regex: new RegExp(e.regex, 'gi')
  }));
  return { fileSet, patterns, raw };
}

function stripWhitelistedSegments(line, patterns) {
  let masked = line;
  for (const p of patterns) {
    p.regex.lastIndex = 0;
    masked = masked.replace(p.regex, ' ');
  }
  return masked;
}

function isCommentOnlyLine(trimmed, ext) {
  if (ext === '.js' || ext === '.mjs' || ext === '.cjs' || ext === '.cs' || ext === '.css') {
    return trimmed.startsWith('//') || trimmed.startsWith('/*') || trimmed.startsWith('*') || trimmed.startsWith('*/');
  }
  if (ext === '.py' || ext === '.sh') {
    return trimmed.startsWith('#');
  }
  if (ext === '.html') {
    return trimmed.startsWith('<!--');
  }
  return false;
}

function stripInlineJsComment(line) {
  let inStr = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inStr) {
      if (ch === '\\') { i++; continue; }
      if (ch === inStr) inStr = null;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      inStr = ch;
      continue;
    }
    if (ch === '/' && line[i + 1] === '/') {
      return line.slice(0, i);
    }
  }
  return line;
}

function extractJsStringLiteralsOnLine(codeOnly) {
  const out = [];
  const len = codeOnly.length;
  let i = 0;
  while (i < len) {
    const ch = codeOnly[i];
    if (ch === "'" || ch === '"' || ch === '`') {
      const quote = ch;
      let j = i + 1;
      while (j < len) {
        const c2 = codeOnly[j];
        if (c2 === '\\') { j += 2; continue; }
        if (c2 === quote) {
          out.push(codeOnly.slice(i, j + 1));
          j += 1;
          break;
        }
        j += 1;
      }
      i = j;
    } else {
      i += 1;
    }
  }
  return out;
}

function scanTextContent(relPath, content, whitelist) {
  const normRelRaw = relPath.replace(/\\/g, '/');
  const normRel = normRelRaw.startsWith('context-viewer/')
    ? normRelRaw.slice('context-viewer/'.length)
    : (normRelRaw.startsWith('context-meter/')
      ? normRelRaw.slice('context-meter/'.length)
      : normRelRaw);
  if (whitelist.fileSet.has(normRel) || whitelist.fileSet.has(normRelRaw)) {
    return { blocking: [], advisory: {} };
  }

  const ext = path.extname(normRel).toLowerCase();
  const isCli = CLI_OUTPUT_FILES.has(normRel);
  const isReleaseNotes = path.basename(normRel) === 'RELEASE_NOTES.md';
  const isDocOrScript = ext === '.md' || ext === '.bat' || ext === '.sh' || ext === '.html';
  const isJsLike = ext === '.js' || ext === '.mjs' || ext === '.cjs' || ext === '.cs';
  const lines = content.split(/\r?\n/);

  const blocking = [];
  const advisory = {};
  for (const r of ADVISORY_RULES) advisory[r.id] = 0;

  let inBlockComment = false;

  for (let idx = 0; idx < lines.length; idx++) {
    const rawLine = lines[idx];
    const trimmed = rawLine.trim();
    const maskedLine = stripWhitelistedSegments(rawLine, whitelist.patterns);

    let lineIsComment = isCommentOnlyLine(trimmed, ext);
    if (isJsLike || ext === '.css') {
      if (inBlockComment) {
        lineIsComment = true;
        if (trimmed.includes('*/')) inBlockComment = false;
      } else if (trimmed.startsWith('/*') && !trimmed.includes('*/')) {
        lineIsComment = true;
        inBlockComment = true;
      }
    }

    const codeOnly = isJsLike ? stripInlineJsComment(maskedLine) : maskedLine;

    for (const rule of BLOCKING_RULES) {
      if (rule.scope === 'cli' && !isCli) continue;
      if (rule.scope === 'release_notes' && !isReleaseNotes) continue;
      if (rule.scope === 'visible') {
        if (lineIsComment) continue;
        // Skip internal JS files unless inside string literals or docs/CLI/i18n
        if (isJsLike) {
          const strs = extractJsStringLiteralsOnLine(codeOnly);
          if (!strs.length) continue;
          const joinedStrs = strs.join(' ');
          // Skip embedded CSS comment lines inside template literals
          if (/^\s*\/\*[\s\S]*\*\/\s*$/.test(trimmed)) continue;
          rule.regex.lastIndex = 0;
          const m = joinedStrs.match(rule.regex);
          if (m && m.length) {
            blocking.push({
              file: normRel,
              line: idx + 1,
              rule: rule.id,
              label: rule.label,
              match: m[0],
              preview: trimmed.slice(0, 140)
            });
          }
          continue;
        }
        if (!isDocOrScript) continue;
      }

      const targetText = rule.scope === 'cli' ? codeOnly : maskedLine;
      rule.regex.lastIndex = 0;
      const m = targetText.match(rule.regex);
      if (m && m.length) {
        blocking.push({
          file: normRel,
          line: idx + 1,
          rule: rule.id,
          label: rule.label,
          match: m[0],
          preview: trimmed.slice(0, 140)
        });
      }
    }

    if (lineIsComment) {
      for (const rule of ADVISORY_RULES) {
        rule.regex.lastIndex = 0;
        const m = maskedLine.match(rule.regex);
        if (m && m.length) advisory[rule.id] += m.length;
      }
    }
  }

  return { blocking, advisory };
}

function walkSourceFiles(dir, relBase = '') {
  const out = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(ent.name)) continue;
    const full = path.join(dir, ent.name);
    const rel = relBase ? `${relBase}/${ent.name}` : ent.name;
    if (ent.isDirectory()) {
      out.push(...walkSourceFiles(full, rel));
    } else {
      const ext = path.extname(ent.name).toLowerCase();
      if (!TEXT_EXTENSIONS.has(ext)) continue;
      if (rel === 'meter-renderer.js' || rel === 'lib/meter-renderer.js') continue;
      if (rel.endsWith('.test.js') || rel.endsWith('_test.py')) continue;
      out.push({ rel, full });
    }
  }
  return out;
}

// Pure Node ZIP reader (parses End of Central Directory + Central Directory, supports Stored & Deflate)
function readZipEntries(zipPath) {
  const buf = fs.readFileSync(zipPath);
  let eocdOffset = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65558); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) throw new Error(`Invalid ZIP archive (missing EOCD): ${zipPath}`);

  const totalEntries = buf.readUInt16LE(eocdOffset + 10);
  let cdOffset = buf.readUInt32LE(eocdOffset + 16);
  const entries = [];

  for (let idx = 0; idx < totalEntries; idx++) {
    if (buf.readUInt32LE(cdOffset) !== 0x02014b50) {
      throw new Error(`Corrupt ZIP central directory entry at ${cdOffset} in ${zipPath}`);
    }
    const method = buf.readUInt16LE(cdOffset + 10);
    const compSize = buf.readUInt32LE(cdOffset + 20);
    const nameLen = buf.readUInt16LE(cdOffset + 28);
    const extraLen = buf.readUInt16LE(cdOffset + 30);
    const commentLen = buf.readUInt16LE(cdOffset + 32);
    const localHeaderOffset = buf.readUInt32LE(cdOffset + 42);
    const name = buf.toString('utf8', cdOffset + 46, cdOffset + 46 + nameLen);
    cdOffset += 46 + nameLen + extraLen + commentLen;

    if (name.endsWith('/')) continue;
    const localNameLen = buf.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = buf.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const rawSlice = buf.subarray(dataStart, dataStart + compSize);
    let data;
    if (method === 0) data = rawSlice;
    else if (method === 8) data = zlib.inflateRawSync(rawSlice);
    else throw new Error(`Unsupported ZIP compression method ${method} for ${name}`);

    entries.push({ name, data });
  }
  return entries;
}

function aggregateScan(entries, whitelist) {
  const blocking = [];
  const advisory = {};
  for (const r of ADVISORY_RULES) advisory[r.id] = 0;
  let scannedFiles = 0;

  for (const item of entries) {
    const ext = path.extname(item.rel).toLowerCase();
    if (!TEXT_EXTENSIONS.has(ext)) continue;
    const content = item.content !== undefined ? item.content : fs.readFileSync(item.full, 'utf8');
    const res = scanTextContent(item.rel, content, whitelist);
    blocking.push(...res.blocking);
    for (const [k, v] of Object.entries(res.advisory)) {
      advisory[k] = (advisory[k] || 0) + v;
    }
    scannedFiles++;
  }
  return { scannedFiles, blocking, advisory };
}

function runCheckClean(options = {}) {
  const rootDir = options.rootDir ? path.resolve(options.rootDir) : ROOT_DIR;
  const whitelist = loadWhitelist();

  // 1. Source files
  const srcList = walkSourceFiles(rootDir);
  const srcRes = aggregateScan(srcList, whitelist);

  // 2. Built meter-renderer.js
  const libRendererPath = path.join(rootDir, 'lib', 'meter-renderer.js');
  const flatRendererPath = path.join(rootDir, 'meter-renderer.js');
  const rendererPath = fs.existsSync(libRendererPath) ? libRendererPath : flatRendererPath;
  const rendererRel = fs.existsSync(libRendererPath) ? 'lib/meter-renderer.js' : 'meter-renderer.js';
  const rendererRes = fs.existsSync(rendererPath)
    ? aggregateScan([{ rel: rendererRel, full: rendererPath }], whitelist)
    : { scannedFiles: 0, blocking: [], advisory: { 'comment-absolute-words': 0 } };

  // 3. Release packages (explicit zipPaths / --zip / --release-dir, or current version zips in dist/release)
  const zipPaths = [];
  const pkgVersion = (() => {
    try {
      return JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8')).version || '';
    } catch {
      return '';
    }
  })();
  const versionFilter = options.version !== undefined ? String(options.version || '') : pkgVersion;

  if (Array.isArray(options.zipPaths) && options.zipPaths.length > 0) {
    for (const zp of options.zipPaths) zipPaths.push(path.resolve(zp));
  } else if (options.zipPath) {
    zipPaths.push(path.resolve(options.zipPath));
  } else if (options.releaseDir && fs.existsSync(path.resolve(options.releaseDir))) {
    const dir = path.resolve(options.releaseDir);
    for (const f of fs.readdirSync(dir).sort()) {
      if (!f.endsWith('.zip')) continue;
      if (versionFilter && !f.includes(`_${versionFilter}_`)) continue;
      zipPaths.push(path.join(dir, f));
    }
  } else if (options.scanDefaultRelease !== false) {
    const defaultReleaseDir = path.join(rootDir, 'dist', 'release');
    if (fs.existsSync(defaultReleaseDir)) {
      for (const f of fs.readdirSync(defaultReleaseDir).sort()) {
        if (!f.endsWith('.zip')) continue;
        if (versionFilter && !f.includes(`_${versionFilter}_`)) continue;
        zipPaths.push(path.join(defaultReleaseDir, f));
      }
    }
  }

  const releaseReports = [];
  for (const zp of zipPaths) {
    const entries = readZipEntries(zp).map(e => ({
      rel: e.name,
      content: e.data.toString('utf8')
    }));
    const r = aggregateScan(entries, whitelist);
    releaseReports.push({
      zipName: path.basename(zp),
      zipPath: zp,
      totalZipEntries: entries.length,
      ...r
    });
  }

  const totalBlocking =
    srcRes.blocking.length +
    rendererRes.blocking.length +
    releaseReports.reduce((acc, r) => acc + r.blocking.length, 0);

  return {
    ok: totalBlocking === 0,
    totalBlocking,
    source: srcRes,
    renderer: rendererRes,
    releases: releaseReports,
    whitelistFileCount: whitelist.fileSet.size,
    whitelistPatternCount: whitelist.patterns.length
  };
}

function formatReport(report) {
  const lines = [];
  lines.push('Release Clean Check Summary');
  lines.push(`- Whitelist loaded: ${report.whitelistFileCount} file rules, ${report.whitelistPatternCount} pattern rules`);
  lines.push(`- Source files scanned: ${report.source.scannedFiles} | blocking: ${report.source.blocking.length} | advisory (comment absolute words): ${report.source.advisory['comment-absolute-words'] || 0}`);
  lines.push(`- Built meter-renderer.js scanned: ${report.renderer.scannedFiles} | blocking: ${report.renderer.blocking.length} | advisory (comment absolute words): ${report.renderer.advisory['comment-absolute-words'] || 0}`);

  if (report.releases.length > 0) {
    lines.push(`- Release archives scanned: ${report.releases.length}`);
    for (const r of report.releases) {
      lines.push(`  * ${r.zipName}: ${r.scannedFiles}/${r.totalZipEntries} text files | blocking: ${r.blocking.length} | advisory: ${r.advisory['comment-absolute-words'] || 0}`);
    }
  } else {
    lines.push('- Release archives scanned: 0 (no release zip found or specified)');
  }

  const allBlocking = [
    ...report.source.blocking.map(h => ({ scope: 'source', ...h })),
    ...report.renderer.blocking.map(h => ({ scope: 'meter-renderer.js', ...h })),
    ...report.releases.flatMap(r => r.blocking.map(h => ({ scope: r.zipName, ...h })))
  ];

  if (allBlocking.length > 0) {
    lines.push('');
    lines.push(`Blocking hits (${allBlocking.length}):`);
    for (const h of allBlocking.slice(0, 60)) {
      lines.push(`  [${h.scope}] ${h.file}:${h.line} (${h.rule}: "${h.match}") -> ${h.preview}`);
    }
    if (allBlocking.length > 60) {
      lines.push(`  ... and ${allBlocking.length - 60} more blocking hits.`);
    }
  } else {
    lines.push('Result: PASS (0 blocking hits)');
  }
  return lines.join('\n');
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const opts = {};
  const relIdx = args.indexOf('--release-dir');
  if (relIdx !== -1 && args[relIdx + 1]) opts.releaseDir = args[relIdx + 1];
  const zipIdx = args.indexOf('--zip');
  if (zipIdx !== -1 && args[zipIdx + 1]) opts.zipPath = args[zipIdx + 1];
  if (args.includes('--no-release')) opts.scanDefaultRelease = false;
  const outIdx = args.indexOf('--out');
  const outPath = (outIdx !== -1 && args[outIdx + 1]) ? path.resolve(args[outIdx + 1]) : null;

  const report = runCheckClean(opts);
  const formatted = formatReport(report);
  console.log(formatted);
  if (outPath) {
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, `${formatted}\n`, 'utf8');
  }
  if (!report.ok) process.exit(1);
}

module.exports = { runCheckClean, formatReport, readZipEntries, scanTextContent };
