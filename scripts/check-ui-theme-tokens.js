#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const REPO_ROOT = path.resolve(__dirname, '..');

const THEME_ENGINE_SURFACE_TOKENS = [
  '--ag-panel-popover-bg',
  '--ag-panel-elevated',
  '--ag-panel-surface',
  '--ag-panel-card',
  '--ag-panel-row-bg',
  '--ag-panel-inset',
  '--ag-custom-panel-bg',
  '--ag-host-bg',
  '--ag-host-theme-bg',
  '--ag-host-card',
  '--ag-host-surface',
  '--ag-host-surface-elevated',
  '--ag-host-surface-inset',
  '--ag-bg-panel',
  '--ag-float-bg',
  '--ag-pop-bg',
  '--ag-unified-bg',
  '--ag-sbr-native-popover-bg',
  '--ctx-ck-card'
];

const LEGACY_OVERLAY_ALLOWLIST = new Set([
  'src/renderer/command-palette-and-nav.js::#ag-cmdk-nav-root .ag-star-guide-popover'
]);

const OVERLAY_SELECTOR_RE = /(?:submenu|popover|dropdown-menu|context-menu|floating-menu|select-menu|-menu\b|-modal\b|-dialog\b|-sheet\b)/i;
const BACKDROP_SELECTOR_RE = /(?:overlay|backdrop|scrim|mask|dimmer|restart-modal)/i;
const BARE_POPOVER_DECL_RE = /^\s*(?:background(?:-color)?|color|border(?:-color)?)\s*:\s*var\(\s*--popover(?:-foreground)?\b/i;
const DIRECT_THEME_TOKEN_RE = new RegExp(
  THEME_ENGINE_SURFACE_TOKENS.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')
);
const CSS_VAR_USE_RE = /var\(\s*(--[a-zA-Z0-9_-]+)/g;

function walkRendererFiles(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'locales' || entry.name === 'assets' || entry.name === 'node_modules') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkRendererFiles(full));
    } else if (/\.(?:js|css)$/i.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

function collectCustomVarDefs(text) {
  const defs = new Map();
  const re = /(--[a-zA-Z0-9_-]+)\s*:\s*([^;{}]+);/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    const name = m[1];
    const val = m[2].trim();
    if (!defs.has(name)) defs.set(name, []);
    defs.get(name).push(val);
  }
  return defs;
}

function resolvesToThemeEngineSurface(bgExpr, localVarDefs, globalVarDefs, depth = 0, seen = new Set()) {
  if (!bgExpr || depth > 4) return false;
  if (DIRECT_THEME_TOKEN_RE.test(bgExpr)) return true;
  let m;
  CSS_VAR_USE_RE.lastIndex = 0;
  const referenced = [];
  while ((m = CSS_VAR_USE_RE.exec(bgExpr)) !== null) {
    referenced.push(m[1]);
  }
  for (const varName of referenced) {
    if (seen.has(varName)) continue;
    const nextSeen = new Set(seen);
    nextSeen.add(varName);
    const localVals = localVarDefs.get(varName) || [];
    const globalVals = globalVarDefs.get(varName) || [];
    const allVals = localVals.concat(globalVals);
    for (const v of allVals) {
      if (resolvesToThemeEngineSurface(v, localVarDefs, globalVarDefs, depth + 1, nextSeen)) {
        return true;
      }
    }
  }
  return false;
}

function isTranslucentBackdropBg(bgVal) {
  const s = String(bgVal || '').trim().toLowerCase();
  if (/^(?:transparent|none|inherit)\b/.test(s)) return true;
  const rgba = s.match(/^rgba\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*([\d.]+)\s*\)/);
  if (rgba) {
    const r = Number(rgba[1]);
    const g = Number(rgba[2]);
    const b = Number(rgba[3]);
    const a = Number(rgba[4]);
    if (r <= 24 && g <= 24 && b <= 32 && a < 0.88) return true;
  }
  return false;
}

function lineNumberAt(text, offset) {
  let line = 1;
  for (let i = 0; i < offset && i < text.length; i += 1) {
    if (text.charCodeAt(i) === 10) line += 1;
  }
  return line;
}

function auditUiThemeTokens(options = {}) {
  const rootDir = path.resolve(options.rootDir || REPO_ROOT);
  const rendererDir = path.resolve(options.rendererDir || path.join(rootDir, 'src', 'renderer'));
  const checkDocs = options.checkDocs !== false;

  const files = walkRendererFiles(rendererDir);
  const fileContents = new Map();
  const globalVarDefs = new Map();

  for (const filePath of files) {
    const text = fs.readFileSync(filePath, 'utf8');
    fileContents.set(filePath, text);
    if (filePath.endsWith('.css')) {
      const defs = collectCustomVarDefs(text);
      for (const [k, vals] of defs.entries()) {
        if (!globalVarDefs.has(k)) globalVarDefs.set(k, []);
        globalVarDefs.get(k).push(...vals);
      }
    }
  }

  const violations = [];
  let fixedOverlaysChecked = 0;

  for (const [filePath, text] of fileContents.entries()) {
    const rel = path.relative(rootDir, filePath).replace(/\\/g, '/');
    const localVarDefs = collectCustomVarDefs(text);
    const lines = text.split(/\r?\n/);

    for (let i = 0; i < lines.length; i += 1) {
      const ln = lines[i];
      if (BARE_POPOVER_DECL_RE.test(ln)) {
        violations.push({
          rule: 'BARE_HOST_POPOVER_VAR',
          file: rel,
          line: i + 1,
          snippet: ln.trim(),
          hint: 'Use colors.js theme engine tokens first (e.g. var(--ag-panel-popover-bg, ...) / var(--ag-panel-popover-fg, var(--ag-host-fg, ...))) instead of bare var(--popover*).'
        });
      }
    }

    const blockRe = /([^{}\n;]{2,200})\{([^{}]{10,2400})\}/g;
    let m;
    while ((m = blockRe.exec(text)) !== null) {
      const rawSelector = m[1].trim();
      const body = m[2];
      if (!/position\s*:\s*fixed\b/i.test(body)) continue;
      if (!OVERLAY_SELECTOR_RE.test(rawSelector)) continue;
      if (BACKDROP_SELECTOR_RE.test(rawSelector)) continue;

      const bgMatch = body.match(/(?:^|[;\s])background(?:-color)?\s*:\s*([^;]+)/i);
      if (!bgMatch) continue;
      const bgVal = bgMatch[1].trim();
      if (isTranslucentBackdropBg(bgVal)) continue;

      fixedOverlaysChecked += 1;
      const normalizedSel = rawSelector.replace(/\s+/g, ' ');
      if (LEGACY_OVERLAY_ALLOWLIST.has(`${rel}::${normalizedSel}`)) continue;
      if (!resolvesToThemeEngineSurface(bgVal, localVarDefs, globalVarDefs)) {
        const line = lineNumberAt(text, m.index + m[1].length + (bgMatch.index || 0));
        violations.push({
          rule: 'UNTHEMED_FIXED_OVERLAY_SURFACE',
          file: rel,
          line,
          snippet: `${normalizedSel} { background: ${bgVal}; }`,
          hint: 'Fixed UI overlays/menus/popovers must bind background to colors.js surface tokens (--ag-panel-popover-bg / --ag-panel-elevated / --ag-custom-panel-bg / --ag-host-*). See docs/UI_COMPONENT_SPEC.md.'
        });
      }
    }
  }

  if (checkDocs) {
    const docChecks = [
      { rel: 'CONTRIBUTING.md', required: ['UI_COMPONENT_SPEC.md', 'check:ui-theme', '--ag-panel-popover-bg'] },
      { rel: '.github/pull_request_template.md', required: ['UI_COMPONENT_SPEC.md', 'check:ui-theme'] },
      { rel: 'AGENTS.md', required: ['UI_COMPONENT_SPEC.md', 'check:ui-theme'] },
      { rel: 'docs/UI_COMPONENT_SPEC.md', required: ['check-ui-theme-tokens.js', 'check:ui-theme', 'sidebar-recent.js'] }
    ];
    for (const item of docChecks) {
      const full = path.join(rootDir, item.rel);
      if (!fs.existsSync(full)) {
        violations.push({
          rule: 'PR_PRECONDITION_DOCS_SYNC',
          file: item.rel,
          line: 1,
          snippet: '(missing governance doc)',
          hint: `Required UI precondition document ${item.rel} is missing.`
        });
        continue;
      }
      const docText = fs.readFileSync(full, 'utf8');
      for (const token of item.required) {
        if (!docText.includes(token)) {
          violations.push({
            rule: 'PR_PRECONDITION_DOCS_SYNC',
            file: item.rel,
            line: 1,
            snippet: `missing "${token}"`,
            hint: `${item.rel} must retain UI component library & theme-engine precondition pointer "${token}".`
          });
        }
      }
    }
  }

  return {
    ok: violations.length === 0,
    filesScanned: files.length,
    fixedOverlaysChecked,
    violations
  };
}

const INLINE_JS_HEX_BG_RE = /\.style\.(?:background|backgroundColor)\s*=\s*['"`]\s*(?:#(?:[0-9a-f]{3}|[0-9a-f]{6})\b|rgb\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*\))/i;
const INLINE_ATTR_HEX_BG_RE = /style\s*=\s*["'`][^"'`]*\bbackground(?:-color)?\s*:\s*(?:#(?:[0-9a-f]{3}|[0-9a-f]{6})\b|rgb\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*\))/i;
const CSS_HARDCODED_HEX_BG_RE = /^\s*background(?:-color)?\s*:\s*(?:#(?:[0-9a-f]{3}|[0-9a-f]{6})\b|rgb\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*\))(?:\s*!important)?\s*;?\s*$/i;
const RAW_SELECT_TAG_RE = /<select(?:\s|>)/i;
const SELECT_WRAPPER_FILES = new Set([
  'src/renderer/dropdown.js',
  'src/renderer/insights-and-views.js'
]);

function parseAddedRendererLinesFromDiff(diffText) {
  const added = [];
  const lines = String(diffText || '').split(/\r?\n/);
  let currentFile = '';
  let newLineNum = 0;

  for (let i = 0; i < lines.length; i += 1) {
    const ln = lines[i];
    if (ln.startsWith('+++ b/')) {
      currentFile = ln.slice(6).trim().replace(/\\/g, '/');
      continue;
    }
    if (ln.startsWith('+++ /dev/null')) {
      currentFile = '';
      continue;
    }
    const hunkMatch = ln.match(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
    if (hunkMatch) {
      newLineNum = Number(hunkMatch[1]) || 1;
      continue;
    }
    if (!currentFile || !/^src\/renderer\/.+\.(?:js|css)$/i.test(currentFile)) continue;
    if (/^src\/renderer\/(?:locales|assets)\//i.test(currentFile)) continue;

    if (ln.startsWith('+') && !ln.startsWith('+++')) {
      added.push({ file: currentFile, line: newLineNum, text: ln.slice(1) });
      newLineNum += 1;
    } else if (!ln.startsWith('-') && !ln.startsWith('\\')) {
      newLineNum += 1;
    }
  }
  return added;
}

function auditUiThemeDiff(options = {}) {
  const rootDir = path.resolve(options.rootDir || REPO_ROOT);
  let diffText = typeof options.diffText === 'string' ? options.diffText : null;
  if (diffText === null) {
    const gitArgs = options.staged
      ? ['diff', '--cached', '-U0', '--', 'src/renderer']
      : ['diff', '-U0', String(options.diffBase || 'HEAD'), '--', 'src/renderer'];
    diffText = execFileSync('git', gitArgs, {
      cwd: rootDir,
      encoding: 'utf8',
      maxBuffer: 20 * 1024 * 1024,
      windowsHide: true
    });
  }

  const addedLines = parseAddedRendererLinesFromDiff(diffText);
  const violations = [];

  for (const item of addedLines) {
    const { file, line, text } = item;
    const trimmed = text.trim();
    if (!trimmed || trimmed.startsWith('//') || trimmed.startsWith('/*') || trimmed.startsWith('*')) continue;

    if (BARE_POPOVER_DECL_RE.test(text)) {
      violations.push({
        rule: 'DIFF_BARE_HOST_POPOVER_VAR',
        file,
        line,
        snippet: trimmed,
        hint: 'Use colors.js tokens (var(--ag-panel-popover-bg, ...) / var(--ag-panel-popover-fg, var(--ag-host-fg, ...))) instead of bare var(--popover*).'
      });
      continue;
    }

    if (INLINE_JS_HEX_BG_RE.test(text) || INLINE_ATTR_HEX_BG_RE.test(text)) {
      if (!/var\(\s*--(?:ag-|om-|fsp-|ctx-)/.test(text)) {
        violations.push({
          rule: 'DIFF_INLINE_HARDCODED_STYLE_BG',
          file,
          line,
          snippet: trimmed.slice(0, 180),
          hint: 'Avoid hardcoded hex/rgb inline background colors; bind to colors.js CSS variables (e.g. var(--ag-panel-popover-bg, ...) or var(--ag-panel-row-bg, ...)).'
        });
      }
      continue;
    }

    if (CSS_HARDCODED_HEX_BG_RE.test(text)) {
      if (!/#ffffff\b|#fff\b/i.test(trimmed)) {
        violations.push({
          rule: 'DIFF_HARDCODED_SURFACE_BG',
          file,
          line,
          snippet: trimmed,
          hint: 'Wrap new CSS surface background colors in a colors.js theme token (e.g. var(--ag-panel-popover-bg, ...), var(--ag-panel-card, ...), or var(--ag-panel-row-bg, ...)).'
        });
      }
      continue;
    }

    if (RAW_SELECT_TAG_RE.test(text) && !SELECT_WRAPPER_FILES.has(file)) {
      if (!/data-ag-themed-select|createThemedSelect|dropdown|RegExp|querySelector|closest/i.test(text)) {
        violations.push({
          rule: 'DIFF_RAW_SELECT_ELEMENT',
          file,
          line,
          snippet: trimmed.slice(0, 180),
          hint: 'Reuse dropdown.js / createThemedSelect instead of introducing an unstyled native <select> element (see docs/UI_COMPONENT_SPEC.md section 2.3).'
        });
      }
    }
  }

  return {
    ok: violations.length === 0,
    addedLinesChecked: addedLines.length,
    violations
  };
}

function parseCliArgs(argv) {
  const opts = {
    json: false,
    checkDocs: true,
    staged: false,
    diffBase: ''
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--json') opts.json = true;
    else if (arg === '--code-only') opts.checkDocs = false;
    else if (arg === '--staged') opts.staged = true;
    else if (arg === '--diff-base' && argv[i + 1]) {
      opts.diffBase = argv[i + 1];
      i += 1;
    } else if (arg.startsWith('--diff-base=')) {
      opts.diffBase = arg.slice('--diff-base='.length);
    }
  }
  return opts;
}

if (require.main === module) {
  const cli = parseCliArgs(process.argv.slice(2));
  const report = auditUiThemeTokens({ checkDocs: cli.checkDocs });
  let diffReport = null;
  if (cli.staged || cli.diffBase) {
    diffReport = auditUiThemeDiff({ staged: cli.staged, diffBase: cli.diffBase });
  }
  const allViolations = report.violations.concat(diffReport ? diffReport.violations : []);
  const combinedOk = report.ok && (!diffReport || diffReport.ok);

  if (cli.json) {
    console.log(JSON.stringify({
      ok: combinedOk,
      filesScanned: report.filesScanned,
      fixedOverlaysChecked: report.fixedOverlaysChecked,
      ...(diffReport ? { diffAddedLinesChecked: diffReport.addedLinesChecked } : {}),
      violations: allViolations
    }, null, 2));
  } else {
    const diffSuffix = diffReport ? `, diffAddedLinesChecked=${diffReport.addedLinesChecked}` : '';
    console.log(
      `UI theme-token audit: ok=${combinedOk}, filesScanned=${report.filesScanned}, fixedOverlaysChecked=${report.fixedOverlaysChecked}${diffSuffix}, violations=${allViolations.length}`
    );
    for (const v of allViolations) {
      console.error(`  [${v.rule}] ${v.file}:${v.line}`);
      console.error(`    code: ${v.snippet}`);
      console.error(`    fix:  ${v.hint}`);
    }
  }
  if (!combinedOk) process.exit(1);
}

module.exports = {
  THEME_ENGINE_SURFACE_TOKENS,
  auditUiThemeTokens,
  auditUiThemeDiff,
  parseAddedRendererLinesFromDiff
};
