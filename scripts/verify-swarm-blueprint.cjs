#!/usr/bin/env node
/**
 * 校验 docs/swarm-migration-blueprint.md 里的证据是否成立：
 *  1) 所有 file:line 引用（IX/APP/HIVE/MM/BC/CH/RD/NS/PA/NA/MO/sidecar.json/hive.css/styles.css/gif.js/package.json/narrator_bootstrap.js）
 *     是否落在源文件行数范围内；
 *  2) 文档里出现的 DOM 标识（swarm- 前缀、o2- 前缀、data-testid= 与 #id 形式）是否真的存在于 UI 源码中。
 *
 * 用法: node scripts/verify-swarm-blueprint.mjs [--doc <path>] [--root <builtin 目录>]
 */
const fs = require('node:fs');
const path = require('node:path');

const args = process.argv.slice(2);
const argVal = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? path.resolve(args[i + 1]) : fallback;
};

const ROOT = argVal('--root', path.join(process.env.USERPROFILE || process.env.HOME || '', '.gemini', 'antigravity', 'builtin'));
const DOC = argVal('--doc', path.join(__dirname, '..', 'docs', 'swarm-migration-blueprint.md'));
const BOARD = path.join(ROOT, 'plugins', 'swarm', 'sidecars', 'swarm_board');
const SKILLS = path.join(ROOT, 'skills');

const MAP = {
  IX: path.join(BOARD, 'index.html'),
  APP: path.join(BOARD, 'app.js'),
  HIVE: path.join(BOARD, 'hive.js'),
  MM: path.join(BOARD, 'main.mjs'),
  BC: path.join(BOARD, 'board_cache.mjs'),
  CH: path.join(BOARD, 'channels.mjs'),
  RD: path.join(BOARD, 'README.md'),
  NS: path.join(SKILLS, 'native_swarm', 'SKILL.md'),
  PA: path.join(SKILLS, 'swarm_pane', 'SKILL.md'),
  NA: path.join(SKILLS, 'swarm_narrator', 'SKILL.md'),
  MO: path.join(SKILLS, 'swarm_monitor', 'SKILL.md'),
  'sidecar.json': path.join(BOARD, 'sidecar.json'),
  'hive.css': path.join(BOARD, 'hive.css'),
  'styles.css': path.join(BOARD, 'styles.css'),
  'gif.js': path.join(BOARD, 'gif.js'),
  'package.json': path.join(BOARD, 'package.json'),
  'narrator_bootstrap.js': path.join(BOARD, 'narrator_bootstrap.js'),
};

// README 记载但源码中不存在的标识（已知漂移，正文已标注）
const KNOWN_DRIFT = new Set(['swarm-member-model', 'swarm-members-show-killed', 'swarm-members-toolbar']);
// 属于宿主 bundle 的标识
const HOST_SIDE = new Set(['sidecar-iframe-slot']);
// 文档自身的工具名前缀，不是 DOM 标识
const NOISE = new Set(['swarm-blueprint']);

const doc = fs.readFileSync(DOC, 'utf8');

const lineCount = {};
for (const [k, p] of Object.entries(MAP)) {
  try { lineCount[k] = fs.readFileSync(p, 'utf8').split('\n').length; } catch { lineCount[k] = -1; }
}

const refRe = /\b(IX|APP|HIVE|MM|BC|CH|RD|NS|PA|NA|MO|sidecar\.json|hive\.css|styles\.css|gif\.js|package\.json|narrator_bootstrap\.js):(\d+)(?:-(\d+))?/g;
const badRefs = [];
const seen = new Set();
for (const m of doc.matchAll(refRe)) {
  const key = m[1], a = Number(m[2]), b = m[3] ? Number(m[3]) : a;
  const id = key + ':' + m[2] + (m[3] ? '-' + m[3] : '');
  if (seen.has(id)) continue;
  seen.add(id);
  const n = lineCount[key];
  if (n === undefined || n < 0) { badRefs.push(id + ' 文件缺失'); continue; }
  if (a < 1 || a > b || b > n) badRefs.push(id + ' 越界(共' + n + '行)');
}

const uiText = ['index.html', 'app.js', 'hive.js', 'styles.css', 'hive.css']
  .map((f) => { try { return fs.readFileSync(path.join(BOARD, f), 'utf8'); } catch { return ''; } })
  .join('\n');

const tokens = new Set();
for (const m of doc.matchAll(/swarm-[a-z0-9-]+/g)) tokens.add(m[0]);
for (const m of doc.matchAll(/o2-[a-z0-9-]+/g)) tokens.add(m[0]);
for (const m of doc.matchAll(/data-testid=([a-z0-9-]+)/g)) tokens.add(m[1]);
for (const m of doc.matchAll(/#([a-z][a-z0-9-]{2,})\b/g)) tokens.add(m[1]);

const missing = [];
let found = 0;
for (const t of tokens) {
  if (uiText.includes(t)) { found++; continue; }
  if (KNOWN_DRIFT.has(t) || HOST_SIDE.has(t) || NOISE.has(t) || t.startsWith('swarm-blueprint')) continue;
  missing.push(t);
}

console.log('[swarm-blueprint] 文档: ' + DOC);
console.log('[swarm-blueprint] file:line 引用: ' + seen.size + ' 条，越界/缺失 ' + badRefs.length + ' 条');
if (badRefs.length) badRefs.slice(0, 20).forEach((x) => console.log('  BAD ' + x));
console.log('[swarm-blueprint] DOM 标识: ' + tokens.size + ' 个，实存 ' + found + ' 个，已知漂移 ' + KNOWN_DRIFT.size + ' 个，宿主侧 ' + HOST_SIDE.size + ' 个，意外缺失 ' + missing.length + ' 个');
if (missing.length) missing.slice(0, 20).forEach((x) => console.log('  MISSING ' + x));
console.log('[swarm-blueprint] 结论: ' + (badRefs.length === 0 && missing.length === 0 ? 'PASS' : 'FAIL'));
process.exit(badRefs.length === 0 && missing.length === 0 ? 0 : 1);
