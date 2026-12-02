#!/usr/bin/env node
/**
 * 把 Antigravity 官方 Swarm 侧车面板汉化（可重复执行、可还原）。
 *
 * 用法:
 *   node scripts/localize-swarm-ui.js              # 打补丁（幂等，可反复跑）
 *   node scripts/localize-swarm-ui.js --restore    # 还原官方原文件
 *   node scripts/localize-swarm-ui.js --dir <swarm_board 目录>
 *
 * 词典: scripts/swarm-zh-dict.json（直接改这个文件即可扩充）
 *
 * 原理: 官方面板是被宿主 iframe 加载的本地页面，跨域无法从外部注入；
 * 所以直接改它自己的前端文件——注入 localize-zh.js 做文本替换 + MutationObserver，
 * 宿主下次加载面板时即生效。
 */
const fs = require('node:fs');
const path = require('node:path');

const DICT_FILE = path.join(__dirname, 'swarm-zh-dict.json');
const DEFAULT_DIR = path.join(
  process.env.USERPROFILE || process.env.HOME || '',
  '.gemini', 'antigravity', 'builtin', 'plugins', 'swarm', 'sidecars', 'swarm_board'
);

const args = process.argv.slice(2);
const restore = args.includes('--restore');
const dirIdx = args.indexOf('--dir');
const root = dirIdx >= 0 && args[dirIdx + 1] ? path.resolve(args[dirIdx + 1]) : DEFAULT_DIR;

if (!fs.existsSync(path.join(root, 'index.html'))) {
  console.error('[localize-swarm-ui] 找不到官方 Swarm 面板目录: ' + root);
  process.exit(1);
}

const indexPath = path.join(root, 'index.html');
const backupPath = path.join(root, 'index.html.omzh-backup');
const scriptPath = path.join(root, 'localize-zh.js');

if (restore) {
  if (fs.existsSync(backupPath)) {
    fs.copyFileSync(backupPath, indexPath);
    fs.unlinkSync(backupPath);
    console.log('[localize-swarm-ui] 已还原 index.html');
  } else {
    console.log('[localize-swarm-ui] 无备份，index.html 保持不动');
  }
  if (fs.existsSync(scriptPath)) {
    fs.unlinkSync(scriptPath);
    console.log('[localize-swarm-ui] 已删除 localize-zh.js');
  }
  process.exit(0);
}

const rawDict = JSON.parse(fs.readFileSync(DICT_FILE, 'utf8'));
const dict = rawDict.dict || {};
const rules = (rawDict.rules || []).map((r) => '[' + JSON.stringify(r.pattern) + ', ' + JSON.stringify(r.flags || 'g') + ', ' + JSON.stringify(r.replacement) + ']');

const runtime = [
  '(function () {',
  // 官方 UI 的文案覆盖钩子：hive.js 的 ui(k) 优先读 window.SwarmHive.viewCopy.ui
  '  try {',
  '    window.SwarmHive = window.SwarmHive || {};',
  '    var vc = window.SwarmHive.viewCopy = window.SwarmHive.viewCopy || {};',
  '    vc.ui = Object.assign({}, vc.ui, {',
  '      team: "团队", lead: "协调者", blocked: "阻塞", running: "进行中", planned: "下一步计划", done: "已完成",',
  '      more: "+{n} 个", goal: "目标", threads: "分组", now: "现在", progress: "进度",',
  '      compare: "与现在对比", expand: "打开完整时间线", none_blocked: "没有阻塞",',
  '      needs: "需要你", waiting: "等待 @coordinator", stuck: "卡住",',
  '      none_waiting: "没有等待", none_stuck: "没有卡住", none_needs: "没有需要你处理的",',
  '      none_running: "没有在运行", none_planned: "没有计划"',
  '    });',
  '  } catch (e) { }',
  '  // 主题桥：宿主 iframe 由我们自建时没有 preload 注入 token，用 ?theme= 补上',
  '  try {',
  '    var qs = new URLSearchParams(location.search);',
  '    var th = qs.get("theme");',
  '    if (th === "dark" || th === "light") {',
  '      var rEl = document.documentElement;',
  '      var tokens = th === "dark"',
  '        ? { "--background": "#17171b", "--foreground": "#ececef", "--muted-foreground": "#9898a6", "--border": "rgba(255,255,255,0.10)", "--card": "rgba(255,255,255,0.04)", "color-scheme": "dark" }',
  '        : { "--background": "#ffffff", "--foreground": "#1d1d1f", "--muted-foreground": "#6e6e73", "--border": "rgba(0,0,0,0.12)", "--card": "rgba(0,0,0,0.02)", "color-scheme": "light" };',
  '      for (var tk in tokens) rEl.style.setProperty(tk, tokens[tk]);',
  '    }',
  '  } catch (e) { }',
  '  var DICT = ' + JSON.stringify(dict) + ';',
  '  var RULES_DEF = [' + rules.join(',') + '];',
  '  var RULES = RULES_DEF.map(function (r) { return [new RegExp(r[0], r[1]), r[2]]; });',
  "  var ATTRS = ['placeholder', 'title', 'aria-label', 'data-tooltip-content'];",
  '  function tr(raw) {',
  '    if (!raw) return raw;',
  '    var key = raw.trim();',
  '    if (!key) return raw;',
  '    if (Object.prototype.hasOwnProperty.call(DICT, key)) return DICT[key];',
  '    var out = raw;',
  '    for (var i = 0; i < RULES.length; i++) out = out.replace(RULES[i][0], RULES[i][1]);',
  '    return out;',
  '  }',
  '  function walkText(root) {',
  '    if (!root) return;',
  '    var walker = document.createTreeWalker(root, 4, null);',
  '    var n;',
  '    while ((n = walker.nextNode())) {',
  '      var next = tr(n.nodeValue);',
  '      if (next !== n.nodeValue) n.nodeValue = next;',
  '    }',
  '  }',
  '  function walkAttrs(root) {',
  '    if (!root || !root.querySelectorAll) return;',
  "    var els = root.querySelectorAll('[placeholder],[title],[aria-label],[data-tooltip-content]');",
  '    for (var i = 0; i < els.length; i++) {',
  '      for (var a = 0; a < ATTRS.length; a++) {',
  '        var v = els[i].getAttribute(ATTRS[a]);',
  '        if (!v) continue;',
  '        var next = tr(v);',
  '        if (next !== v) els[i].setAttribute(ATTRS[a], next);',
  '      }',
  '    }',
  '  }',
  '  function run() { try { walkText(document.body); walkAttrs(document.body); } catch (e) { } }',
  '  var scheduled = null;',
  '  function schedule() { if (scheduled) return; scheduled = setTimeout(function () { scheduled = null; run(); }, 120); }',
  "  document.documentElement.setAttribute('lang', 'zh-CN');",
  "  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run); else run();",
  '  try { new MutationObserver(schedule).observe(document.documentElement, { childList: true, subtree: true, characterData: true }); } catch (e) { }',
  '})();',
  ''
].join('\n');

const original = fs.readFileSync(indexPath, 'utf8');
if (!fs.existsSync(backupPath)) {
  fs.writeFileSync(backupPath, original, 'utf8');
  console.log('[localize-swarm-ui] 已备份 index.html');
}
// 注意: sidecar 只服务 STATIC 白名单里的文件, 外部 /localize-zh.js 会 404,
// 所以把本地化脚本直接内联进 index.html（每次从备份重建，保证幂等）。
fs.writeFileSync(scriptPath, runtime, 'utf8');

let html = fs.readFileSync(backupPath, 'utf8');
const inline = '  <script>\n' + runtime + '</script>\n';
if (html.includes('<script src="/app.js"></script>')) {
  html = html.replace('<script src="/app.js"></script>', '<script src="/app.js"></script>\n' + inline);
} else {
  html = html.replace('</body>', inline + '</body>');
}
fs.writeFileSync(indexPath, html, 'utf8');
console.log('[localize-swarm-ui] 已把本地化脚本内联进 index.html (' + runtime.length + ' 字节, 词典 ' + Object.keys(dict).length + ' 条)');
console.log('[localize-swarm-ui] 完成: ' + root);
