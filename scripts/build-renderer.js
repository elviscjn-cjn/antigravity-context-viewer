'use strict';
const fs = require('fs');
const path = require('path');

const rootDir = path.resolve(__dirname, '..');
const srcDir = path.join(rootDir, 'src', 'renderer');
const targetFile = path.join(rootDir, 'lib', 'meter-renderer.js');

const TRUNCATION_PATTERN = /truncated for diff preview/i;

const IDE_EXCLUDED_RENDERER_MODULES = new Set([
  'host-settings.js',
  'usage-billing-center.js',
  'host-settings-nav-align.js',
  'composer-glow.js',
  'composer-drafts.js',
  'typing-prediction-fx.js',
  'typing-predictor.js',
  'dynamic-bg.js',
  'sidebar-account.js',
  'sidebar-quick-pin.js',
  'sidebar-status.js',
  'sidebar-recent.js',
  'code-block-collapse.js',
  'context-menu-hub.js',
  'media-lightbox.js',
  'next-prompt.js',
  'next-prompt-alignment.js',
  'next-prompt-particles.js',
  'morph-indicator-toolbar.js',
  'orb-positioning.js',
  'status-pill.js',
  'theme-tri-switch.js',
  'turn-branch.js',
  'right-pane-session.js',
  'full-session-panel.js',
  'compact-right-pane.js',
  'external-models-ui.js',
  'aux-quick-switch.js',
  'aux-file-tabs.js',
  'plan-page-redesign.js',
  'model-speed-compare.js',
  'insights-and-views.js',
  'community-lounge.js',
  'quota-activity.js',
  'plugin-gate.js',
  'session-export.js',
  'project-memory.js',
  'work-steps-translator.js',
  'star-founder-badge.js',
  'quick-issue-pr-portal.js',
  'session-batch-manager.js',
  'session-storage-ui.js',
  'command-palette-and-nav.js',
  'config-backup-sync-ui.js'
]);

function assertNoTruncationMarker(filePath, content) {
  const match = TRUNCATION_PATTERN.exec(content);
  if (!match) return;
  const idx = match.index;
  const prefix = content.slice(0, idx);
  const lines = prefix.split(/\r?\n/);
  const lineNum = lines.length;
  const colNum = lines[lines.length - 1].length + 1;
  const err = new Error(
    `[构建中止] 检测到源码截断标记 (truncated for diff preview): ${filePath}:${lineNum}:${colNum}。已保留现场文件与未提交修改，请先备份并比较后再执行独立恢复。`
  );
  err.code = 'ERR_SOURCE_TRUNCATED';
  err.filePath = filePath;
  err.line = lineNum;
  err.column = colNum;
  throw err;
}

function readVerifiedRendererSource(dir, fileName) {
  const fullPath = path.join(dir, fileName);
  const raw = fs.readFileSync(fullPath, 'utf8');
  assertNoTruncationMarker(fullPath, raw);
  return raw.replace(/\r\n/g, '\n');
}

function stripIdeExcludedBlocks(src) {
  return String(src || '').replace(/\/\/\s*@ag-ide-exclude-start:[^\n]*\n[\s\S]*?\/\/\s*@ag-ide-exclude-end:[^\n]*(?:\n|$)/g, '');
}

const IDE_REGEX_PRECEDING_KEYWORDS = new Set([
  'return', 'case', 'throw', 'else', 'do', 'in', 'instanceof',
  'typeof', 'void', 'delete', 'new', 'of', 'await', 'yield', 'export', 'default'
]);
const IDE_PAREN_REGEX_KEYWORDS = new Set(['if', 'while', 'for', 'with']);

function isJsIdentStart(code) {
  return (code >= 65 && code <= 90) || (code >= 97 && code <= 122) || code === 95 || code === 36 || code >= 128;
}

function isJsIdentPart(code) {
  return isJsIdentStart(code) || (code >= 48 && code <= 57);
}

function canStartJsRegex(lastToken) {
  if (!lastToken) return true;
  if (lastToken.type === 'keyword') return IDE_REGEX_PRECEDING_KEYWORDS.has(lastToken.value);
  if (lastToken.type === 'value') return false;
  if (lastToken.value === ']' || lastToken.value === '++' || lastToken.value === '--') return false;
  if (lastToken.value === ')') return Boolean(lastToken.allowsRegexAfter);
  return true;
}

function tryScanJsRegexEnd(source, start) {
  const len = source.length;
  let j = start + 1;
  let inClass = false;
  while (j < len) {
    const ch = source.charCodeAt(j);
    if (ch === 10 || ch === 13) return -1;
    if (ch === 92) {
      if (j + 1 >= len) return -1;
      const nextCh = source.charCodeAt(j + 1);
      if (nextCh === 10 || nextCh === 13) return -1;
      j += 2;
      continue;
    }
    if (ch === 91) {
      inClass = true;
      j += 1;
      continue;
    }
    if (ch === 93) {
      inClass = false;
      j += 1;
      continue;
    }
    if (ch === 47 && !inClass) {
      j += 1;
      while (j < len) {
        const fc = source.charCodeAt(j);
        if ((fc >= 65 && fc <= 90) || (fc >= 97 && fc <= 122)) j += 1;
        else break;
      }
      return j;
    }
    j += 1;
  }
  return -1;
}

function slimIdeJsSource(source) {
  const src = String(source || '').replace(/\r\n/g, '\n');
  const len = src.length;
  const out = [];
  const templateBraceStack = [];
  const parenAllowsRegexStack = [];
  let inTemplateText = false;
  let atLineStart = true;
  let pendingSpace = false;
  let lastToken = null;
  let i = 0;

  const SAFE_NO_SPACE_DELIMS = new Set(['{', '}', '(', ')', '[', ']', ',', ';', ':', '=', '===', '!==', '==', '!=', '=>', '&&', '||', '??']);
  const SAFE_SKIP_NEWLINE_AFTER = new Set(['{', ',', ';', '(', '[', '${', ':', '=', '===', '!==', '==', '!=', '=>', '&&', '||', '??']);
  const flushSpace = (nextTok = '') => {
    if (pendingSpace) {
      const prevWasSafeDelim = Boolean(lastToken && lastToken.type === 'punct' && SAFE_NO_SPACE_DELIMS.has(lastToken.value));
      const nextIsSafeDelim = Boolean(nextTok && SAFE_NO_SPACE_DELIMS.has(nextTok));
      if (!prevWasSafeDelim && !nextIsSafeDelim) {
        out.push(' ');
      }
      pendingSpace = false;
    }
  };

  while (i < len) {
    if (inTemplateText) {
      const start = i;
      while (i < len) {
        const ch = src.charCodeAt(i);
        if (ch === 92) {
          i += (i + 1 < len ? 2 : 1);
          continue;
        }
        if (ch === 96) {
          i += 1;
          out.push(src.slice(start, i));
          inTemplateText = false;
          atLineStart = false;
          pendingSpace = false;
          lastToken = { type: 'value' };
          break;
        }
        if (ch === 36 && i + 1 < len && src.charCodeAt(i + 1) === 123) {
          i += 2;
          out.push(src.slice(start, i));
          inTemplateText = false;
          templateBraceStack.push(0);
          atLineStart = false;
          pendingSpace = false;
          lastToken = { type: 'punct', value: '${' };
          break;
        }
        i += 1;
      }
      if (inTemplateText && start < len) {
        out.push(src.slice(start, len));
      }
      continue;
    }

    const ch = src.charCodeAt(i);

    if (ch === 32 || ch === 9) {
      while (i < len && (src.charCodeAt(i) === 32 || src.charCodeAt(i) === 9)) i += 1;
      if (!atLineStart) pendingSpace = true;
      continue;
    }

    if (ch === 10 || ch === 13) {
      i += 1;
      if (!atLineStart) {
        if (lastToken && lastToken.type === 'punct' && SAFE_SKIP_NEWLINE_AFTER.has(lastToken.value)) {
          pendingSpace = true;
        } else {
          pendingSpace = false;
          out.push('\n');
          atLineStart = true;
        }
      }
      continue;
    }

    if (ch === 47) {
      const nextCh = i + 1 < len ? src.charCodeAt(i + 1) : 0;
      if (nextCh === 47) {
        const start = i;
        i += 2;
        while (i < len && src.charCodeAt(i) !== 10 && src.charCodeAt(i) !== 13) i += 1;
        const comment = src.slice(start, i);
        if (comment.includes('@INSERT_') || comment.includes('@ag-')) {
          flushSpace();
          out.push(comment);
          atLineStart = false;
        }
        continue;
      }
      if (nextCh === 42) {
        const start = i;
        i += 2;
        let hasNewline = false;
        while (i < len) {
          const c2 = src.charCodeAt(i);
          if (c2 === 10 || c2 === 13) hasNewline = true;
          if (c2 === 42 && i + 1 < len && src.charCodeAt(i + 1) === 47) {
            i += 2;
            break;
          }
          i += 1;
        }
        const comment = src.slice(start, i);
        if (comment.includes('@INSERT_') || comment.includes('@ag-')) {
          flushSpace();
          out.push(comment);
          atLineStart = false;
        } else if (hasNewline) {
          if (!atLineStart) {
            pendingSpace = false;
            out.push('\n');
            atLineStart = true;
          }
        } else if (!atLineStart) {
          pendingSpace = true;
        }
        continue;
      }
      if (canStartJsRegex(lastToken)) {
        const regexEnd = tryScanJsRegexEnd(src, i);
        if (regexEnd !== -1) {
          flushSpace();
          out.push(src.slice(i, regexEnd));
          i = regexEnd;
          atLineStart = false;
          lastToken = { type: 'value' };
          continue;
        }
      }
      flushSpace();
      if (nextCh === 61) {
        out.push('/=');
        i += 2;
        lastToken = { type: 'punct', value: '/=' };
      } else {
        out.push('/');
        i += 1;
        lastToken = { type: 'punct', value: '/' };
      }
      atLineStart = false;
      continue;
    }

    if (ch === 39 || ch === 34) {
      const quote = ch;
      const start = i;
      i += 1;
      while (i < len) {
        const c2 = src.charCodeAt(i);
        if (c2 === 92) {
          i += (i + 1 < len ? 2 : 1);
          continue;
        }
        i += 1;
        if (c2 === quote) break;
      }
      flushSpace();
      out.push(src.slice(start, i));
      atLineStart = false;
      lastToken = { type: 'value' };
      continue;
    }

    if (ch === 96) {
      flushSpace();
      out.push('`');
      i += 1;
      inTemplateText = true;
      atLineStart = false;
      continue;
    }

    if (isJsIdentStart(ch)) {
      const start = i;
      i += 1;
      while (i < len && isJsIdentPart(src.charCodeAt(i))) i += 1;
      const word = src.slice(start, i);
      const isProperty = lastToken && lastToken.type === 'punct' && (lastToken.value === '.' || lastToken.value === '?.');
      flushSpace();
      out.push(word);
      atLineStart = false;
      if (!isProperty && (IDE_REGEX_PRECEDING_KEYWORDS.has(word) || IDE_PAREN_REGEX_KEYWORDS.has(word))) {
        lastToken = { type: 'keyword', value: word };
      } else {
        lastToken = { type: 'value', value: word };
      }
      continue;
    }

    if ((ch >= 48 && ch <= 57) || (ch === 46 && i + 1 < len && src.charCodeAt(i + 1) >= 48 && src.charCodeAt(i + 1) <= 57)) {
      const start = i;
      i += 1;
      while (i < len) {
        const c2 = src.charCodeAt(i);
        if ((c2 === 101 || c2 === 69) && i + 1 < len && (src.charCodeAt(i + 1) === 43 || src.charCodeAt(i + 1) === 45)) {
          i += 2;
          continue;
        }
        if (isJsIdentPart(c2) || c2 === 46) {
          i += 1;
          continue;
        }
        break;
      }
      flushSpace();
      out.push(src.slice(start, i));
      atLineStart = false;
      lastToken = { type: 'value' };
      continue;
    }

    if (ch === 123) {
      if (templateBraceStack.length > 0) {
        templateBraceStack[templateBraceStack.length - 1] += 1;
      }
      flushSpace('{');
      out.push('{');
      i += 1;
      atLineStart = false;
      lastToken = { type: 'punct', value: '{' };
      continue;
    }
    if (ch === 125) {
      if (templateBraceStack.length > 0) {
        if (templateBraceStack[templateBraceStack.length - 1] === 0) {
          templateBraceStack.pop();
          pendingSpace = false;
          out.push('}');
          i += 1;
          inTemplateText = true;
          atLineStart = false;
          continue;
        }
        templateBraceStack[templateBraceStack.length - 1] -= 1;
      }
      flushSpace('}');
      out.push('}');
      i += 1;
      atLineStart = false;
      lastToken = { type: 'punct', value: '}' };
      continue;
    }

    if (ch === 40) {
      const allowsRegexAfter = Boolean(lastToken && lastToken.type === 'keyword' && IDE_PAREN_REGEX_KEYWORDS.has(lastToken.value));
      parenAllowsRegexStack.push(allowsRegexAfter);
      flushSpace('(');
      out.push('(');
      i += 1;
      atLineStart = false;
      lastToken = { type: 'punct', value: '(' };
      continue;
    }
    if (ch === 41) {
      const allowsRegexAfter = parenAllowsRegexStack.length > 0 ? parenAllowsRegexStack.pop() : false;
      flushSpace(')');
      out.push(')');
      i += 1;
      atLineStart = false;
      lastToken = { type: 'punct', value: ')', allowsRegexAfter };
      continue;
    }

    if (ch === 46 && i + 2 < len && src.charCodeAt(i + 1) === 46 && src.charCodeAt(i + 2) === 46) {
      flushSpace('.');
      out.push('...');
      i += 3;
      lastToken = { type: 'punct', value: '...' };
    } else if (ch === 63 && i + 1 < len && src.charCodeAt(i + 1) === 46 && !(i + 2 < len && src.charCodeAt(i + 2) >= 48 && src.charCodeAt(i + 2) <= 57)) {
      flushSpace('?');
      out.push('?.');
      i += 2;
      lastToken = { type: 'punct', value: '?.' };
    } else if ((ch === 43 && i + 1 < len && src.charCodeAt(i + 1) === 43) || (ch === 45 && i + 1 < len && src.charCodeAt(i + 1) === 45)) {
      flushSpace(src[i]);
      const op = src.slice(i, 2 + i);
      out.push(op);
      i += 2;
      lastToken = { type: 'punct', value: op };
    } else if ((ch === 61 || ch === 33) && i + 1 < len && src.charCodeAt(i + 1) === 61) {
      const opLen = (i + 2 < len && src.charCodeAt(i + 2) === 61) ? 3 : 2;
      const op = src.slice(i, i + opLen);
      flushSpace(op);
      out.push(op);
      i += opLen;
      lastToken = { type: 'punct', value: op };
    } else if (ch === 61 && i + 1 < len && src.charCodeAt(i + 1) === 62) {
      flushSpace('=>');
      out.push('=>');
      i += 2;
      lastToken = { type: 'punct', value: '=>' };
    } else if ((ch === 38 && i + 1 < len && src.charCodeAt(i + 1) === 38) || (ch === 124 && i + 1 < len && src.charCodeAt(i + 1) === 124) || (ch === 63 && i + 1 < len && src.charCodeAt(i + 1) === 63)) {
      const op = src.slice(i, i + 2);
      flushSpace(op);
      out.push(op);
      i += 2;
      lastToken = { type: 'punct', value: op };
    } else {
      const s = src[i];
      flushSpace(s);
      out.push(s);
      i += 1;
      lastToken = { type: 'punct', value: s };
    }
    atLineStart = false;
  }

  return out.join('').trim();
}

function slimIdeHtmlSource(html) {
  return String(html || '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/^[ \t]+/gm, '')
    .replace(/[ \t]+$/gm, '')
    .replace(/\n{2,}/g, '\n')
    .trim();
}

function escapeSparseNonLatin1Json(jsonStr) {
  const len = jsonStr.length;
  if (len === 0) return jsonStr;
  let hiCount = 0;
  const maxHi = Math.floor(len * 0.035);
  for (let i = 0; i < len; i++) {
    if (jsonStr.charCodeAt(i) > 0xff) {
      hiCount += 1;
      if (hiCount > maxHi) return jsonStr;
    }
  }
  if (hiCount === 0) return jsonStr;
  return jsonStr.replace(/[^\x00-\xff]/g, (ch) => `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`);
}

function packRendererLocaleBundles(localeBundlesObj) {
  if (!localeBundlesObj || typeof localeBundlesObj !== 'object' || Array.isArray(localeBundlesObj)) {
    return {};
  }
  const langCodes = Object.keys(localeBundlesObj)
    .filter((code) => {
      if (code === '__proto__' || code === 'constructor' || code === 'prototype') return false;
      const pack = localeBundlesObj[code];
      return Boolean(pack && typeof pack === 'object' && !Array.isArray(pack));
    })
    .sort();
  if (langCodes.length === 0) {
    return {};
  }
  const sharedKeySet = new Set();
  for (let i = 0; i < langCodes.length; i++) {
    const pack = localeBundlesObj[langCodes[i]];
    const packKeys = Object.keys(pack);
    for (let j = 0; j < packKeys.length; j++) {
      const k = packKeys[j];
      if (k === '__phrases__' || k === '__version__') continue;
      if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
      sharedKeySet.add(k);
    }
  }
  const sharedKeys = Array.from(sharedKeySet).sort();
  const payloads = {};
  for (let i = 0; i < langCodes.length; i++) {
    const langCode = langCodes[i];
    const pack = localeBundlesObj[langCode];
    const values = new Array(sharedKeys.length);
    for (let j = 0; j < sharedKeys.length; j++) {
      const k = sharedKeys[j];
      values[j] = (Object.prototype.hasOwnProperty.call(pack, k) && pack[k] !== undefined && pack[k] !== null)
        ? String(pack[k])
        : null;
    }
    const phrases = (pack.__phrases__ && typeof pack.__phrases__ === 'object' && !Array.isArray(pack.__phrases__))
      ? pack.__phrases__
      : null;
    const ver = (Object.prototype.hasOwnProperty.call(pack, '__version__') && pack.__version__ !== undefined)
      ? pack.__version__
      : null;
    payloads[langCode] = escapeSparseNonLatin1Json(JSON.stringify([values, phrases, ver]));
  }
  return {
    __agPackedLocalesV1__: 1,
    keysJson: escapeSparseNonLatin1Json(JSON.stringify(sharedKeys)),
    payloads
  };
}

function buildRenderer(options = {}) {
  const isIdeTarget = options.target === 'ide';
  const effRootDir = options.rootDir ? path.resolve(options.rootDir) : rootDir;
  const effSrcDir = options.srcDir ? path.resolve(options.srcDir) : path.join(effRootDir, 'src', 'renderer');
  const effTargetFile = options.targetFile
    ? path.resolve(options.targetFile)
    : (process.env.AG_RENDERER_OUT
      ? path.resolve(process.env.AG_RENDERER_OUT)
      : path.join(effRootDir, isIdeTarget ? 'meter-renderer-ide.js' : path.join('lib', 'meter-renderer.js')));

  const shouldIncludeModule = (fileName) => !(isIdeTarget && IDE_EXCLUDED_RENDERER_MODULES.has(fileName));

  const pkg = JSON.parse(fs.readFileSync(path.join(effRootDir, 'package.json'), 'utf8'));
  const meterVersion = pkg.version || '0.8.5';
  const rawDisplay = typeof pkg.displayVersion === 'string' ? pkg.displayVersion.trim() : '';
  const displayVersion = rawDisplay || `v${meterVersion}`;

  const rawStyles = readVerifiedRendererSource(effSrcDir, 'styles.css').trim();
  const styles = isIdeTarget
    ? rawStyles
      .replace(/\/\* === BEGIN FSP_PROTO_CSS === \*\/[\s\S]*?\/\* === END FSP_PROTO_CSS === \*\//g, '')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/^[ \t]+/gm, '')
      .replace(/\s*\{\s*/g, '{')
      .replace(/;\s*\n\s*/g, ';')
      .replace(/,\s*\n\s*/g, ',')
      .replace(/\n{2,}/g, '\n')
      .trim()
    : rawStyles;
  let template = readVerifiedRendererSource(effSrcDir, 'template.html').trim();
  template = template.replace(/(<span id="v"[^>]*>)[^<]*(<\/span>)/g, `$1${displayVersion}$2`);
  template = template.replace(/(<span id="v-tokens"[^>]*>)[^<]*(<\/span>)/g, `$1${displayVersion}$2`);
  template = template.replace(/<span id="up-pop-ver"[^>]*>[^<]*<\/span>/g, `<span id="up-pop-ver" class="key-pill pill-good" style="font-size:10px">${displayVersion}</span>`);
  if (isIdeTarget) {
    template = slimIdeHtmlSource(template);
  }

  const colors = readVerifiedRendererSource(effSrcDir, 'colors.js').trim();
  const chartPalette = readVerifiedRendererSource(effSrcDir, 'chart-palette.js').trim();
  let i18n = readVerifiedRendererSource(effSrcDir, 'i18n.js').trim();
  const localesDir = fs.existsSync(path.join(effSrcDir, 'locales')) ? path.join(effSrcDir, 'locales') : path.join(srcDir, 'locales');
  const localeBundlesObj = {};
  if (!isIdeTarget && fs.existsSync(localesDir)) {
    const localeFiles = fs.readdirSync(localesDir).filter((f) => f.endsWith('.json')).sort();
    for (const lf of localeFiles) {
      const fullLocalePath = path.join(localesDir, lf);
      const rawLocale = fs.readFileSync(fullLocalePath, 'utf8');
      assertNoTruncationMarker(fullLocalePath, rawLocale);
      const langCode = lf.slice(0, -5);
      localeBundlesObj[langCode] = JSON.parse(rawLocale);
    }
  }
  const packedLocaleBundles = isIdeTarget ? {} : packRendererLocaleBundles(localeBundlesObj);
  const localeBundlesJson = isIdeTarget ? '{}' : JSON.stringify(packedLocaleBundles);
  i18n = i18n.replace('/* @INSERT_PANEL_LOCALES */ {}', () => localeBundlesJson);
  const budgetEngine = readVerifiedRendererSource(effSrcDir, 'context-budget-engine.js').trim();
  const dropdown = readVerifiedRendererSource(effSrcDir, 'dropdown.js').trim();
  const rawHeatmap = readVerifiedRendererSource(effSrcDir, 'heatmap.js');
  const heatmap = (isIdeTarget ? stripIdeExcludedBlocks(rawHeatmap) : rawHeatmap).trim();
  const dashboardGrid = readVerifiedRendererSource(effSrcDir, 'dashboard-grid.js').trim();
  const nextPrompt = shouldIncludeModule('next-prompt.js')
    ? readVerifiedRendererSource(effSrcDir, 'next-prompt.js').trim()
    : "let nextPromptEnabled = false;\n  const nextPromptState = { suggestion: '', isComposing: false, inFlight: false, diagLog: [] };\n  const renderNextPromptGhost = () => {};";
  const rawContextSettingsUi = readVerifiedRendererSource(effSrcDir, 'context-settings-ui.js');
  const contextSettingsUi = (isIdeTarget ? stripIdeExcludedBlocks(rawContextSettingsUi) : rawContextSettingsUi).trim();
  const hostSettings = shouldIncludeModule('host-settings.js') ? readVerifiedRendererSource(effSrcDir, 'host-settings.js').trim() : '';
  const effComposerGlowDir = fs.existsSync(path.join(effSrcDir, 'composer-glow.js')) ? effSrcDir : srcDir;
  const composerGlow = shouldIncludeModule('composer-glow.js') ? readVerifiedRendererSource(effComposerGlowDir, 'composer-glow.js').trim() : '';
  const effTypingPredictionFxDir = fs.existsSync(path.join(effSrcDir, 'typing-prediction-fx.js')) ? effSrcDir : srcDir;
  const typingPredictionFx = shouldIncludeModule('typing-prediction-fx.js') ? readVerifiedRendererSource(effTypingPredictionFxDir, 'typing-prediction-fx.js').trim() : '';
  const effDynamicBgDir = fs.existsSync(path.join(effSrcDir, 'dynamic-bg.js')) ? effSrcDir : srcDir;
  const dynamicBg = shouldIncludeModule('dynamic-bg.js') ? readVerifiedRendererSource(effDynamicBgDir, 'dynamic-bg.js').trim() : '';
  const effStarBadgeDir = fs.existsSync(path.join(effSrcDir, 'star-founder-badge.js')) ? effSrcDir : srcDir;
  const includeStarBadge = shouldIncludeModule('star-founder-badge.js');
  const starFounderBadge = (includeStarBadge && fs.existsSync(path.join(effStarBadgeDir, 'star-founder-badge.js')))
    ? readVerifiedRendererSource(effStarBadgeDir, 'star-founder-badge.js').trim()
    : '';
  let starFounderBadgeCss = '';
  if (includeStarBadge) {
    try {
      const sbPath = path.join(effStarBadgeDir, 'star-founder-badge.js');
      if (fs.existsSync(sbPath)) {
        delete require.cache[require.resolve(sbPath)];
        const sbMod = require(sbPath);
        if (sbMod && typeof sbMod.buildStarBadgeCss === 'function') {
          starFounderBadgeCss = String(sbMod.buildStarBadgeCss() || '').trim();
        }
      }
    } catch { }
  }
  const effQuickPortalDir = fs.existsSync(path.join(effSrcDir, 'quick-issue-pr-portal.js')) ? effSrcDir : srcDir;
  const includeQuickPortal = shouldIncludeModule('quick-issue-pr-portal.js');
  const quickIssuePrPortal = (includeQuickPortal && fs.existsSync(path.join(effQuickPortalDir, 'quick-issue-pr-portal.js')))
    ? readVerifiedRendererSource(effQuickPortalDir, 'quick-issue-pr-portal.js').trim()
    : '';
  let quickPortalCss = '';
  if (includeQuickPortal) {
    try {
      const qpPath = path.join(effQuickPortalDir, 'quick-issue-pr-portal.js');
      if (fs.existsSync(qpPath)) {
        delete require.cache[require.resolve(qpPath)];
        const qpMod = require(qpPath);
        if (qpMod && typeof qpMod.buildQuickPortalCss === 'function') {
          quickPortalCss = String(qpMod.buildQuickPortalCss() || '').trim();
        }
      }
    } catch { }
  }
  const effSidebarAccountDir = fs.existsSync(path.join(effSrcDir, 'sidebar-account.js')) ? effSrcDir : srcDir;
  const sidebarAccount = shouldIncludeModule('sidebar-account.js') ? readVerifiedRendererSource(effSidebarAccountDir, 'sidebar-account.js').trim() : '';
  if (!contextSettingsUi) throw new Error('[构建中止] 必需渲染模块为空: ' + path.join(effSrcDir, 'context-settings-ui.js'));
  if (!isIdeTarget && !hostSettings) throw new Error('[构建中止] 必需渲染模块为空: ' + path.join(effSrcDir, 'host-settings.js'));
  if (!isIdeTarget && !composerGlow) throw new Error('[构建中止] 必需渲染模块为空: ' + path.join(effComposerGlowDir, 'composer-glow.js'));
  if (!isIdeTarget && !typingPredictionFx) throw new Error('[构建中止] 必需渲染模块为空: ' + path.join(effTypingPredictionFxDir, 'typing-prediction-fx.js'));
  if (!isIdeTarget && !dynamicBg) throw new Error('[构建中止] 必需渲染模块为空: ' + path.join(effDynamicBgDir, 'dynamic-bg.js'));
  if (!isIdeTarget && !sidebarAccount) throw new Error('[构建中止] 必需渲染模块为空: ' + path.join(effSrcDir, 'sidebar-account.js'));
  const trendPulse = readVerifiedRendererSource(effSrcDir, 'trend-pulse.js').trim();
  const contextInspector = readVerifiedRendererSource(effSrcDir, 'context-inspector.js').trim();
  const effKernelXrayDir = fs.existsSync(path.join(effSrcDir, 'kernel-xray.js')) ? effSrcDir : srcDir;
  const kernelXray = readVerifiedRendererSource(effKernelXrayDir, 'kernel-xray.js').trim();
  const rawExecutionTrace = readVerifiedRendererSource(effSrcDir, 'execution-trace.js').trim();
  const executionTrace = isIdeTarget ? stripIdeExcludedBlocks(rawExecutionTrace) : rawExecutionTrace;
  const agentCollabHub = readVerifiedRendererSource(effSrcDir, 'agent-collab-hub.js').trim();
  const auditWidgets = readVerifiedRendererSource(effSrcDir, 'audit-widgets.js').trim();
  const crossSessionInsights = readVerifiedRendererSource(effSrcDir, 'cross-session-insights.js').trim();
  const quotaBoard = readVerifiedRendererSource(effSrcDir, 'quota-board.js').trim();
  const readOptionalRendererModule = (fileName, fallbackDir = effSrcDir) => {
    if (!shouldIncludeModule(fileName)) return '';
    const candidates = [
      path.join(effSrcDir, fileName),
      path.join(fallbackDir, fileName),
      path.join(fallbackDir, 'lib', fileName),
      path.join(rootDir, 'lib', fileName),
      path.join(srcDir, fileName)
    ];
    const target = candidates.find((p) => fs.existsSync(p)) || null;
    if (!target) return '';
    const raw = fs.readFileSync(target, 'utf8');
    assertNoTruncationMarker(target, raw);
    return raw.replace(/\r\n/g, '\n').trim();
  };
  const metricsSpecMod = readOptionalRendererModule('meter-metrics-spec.js', effRootDir);
  const taskQuotaMod = readOptionalRendererModule('meter-task-quota.js', effRootDir);
  const domUtils = readOptionalRendererModule('dom.js');
  const quotaScrollGuard = readOptionalRendererModule('quota-scroll-guard.js');
  const auxQuickSwitch = readOptionalRendererModule('aux-quick-switch.js');
  const auxFileTabs = readOptionalRendererModule('aux-file-tabs.js');
  const hostSettingsNavAlign = readOptionalRendererModule('host-settings-nav-align.js');
  const reqSortDropdown = readOptionalRendererModule('req-sort-dropdown.js');
  const requestsTable = readOptionalRendererModule('requests-table.js');
  const presetBoardUpgrades = readOptionalRendererModule('preset-board-upgrades.js');
  const morphIndicatorToolbar = readOptionalRendererModule('morph-indicator-toolbar.js');
  const nextPromptAlignment = readOptionalRendererModule('next-prompt-alignment.js');
  const nextPromptParticles = readOptionalRendererModule('next-prompt-particles.js');
  const themeTriSwitch = readOptionalRendererModule('theme-tri-switch.js');
  const dailyUsageCompare = readOptionalRendererModule('daily-usage-compare.js');
  const statusPill = readOptionalRendererModule('status-pill.js');
  const orbPositioning = readOptionalRendererModule('orb-positioning.js');
  const modelSpeedCompare = readOptionalRendererModule('model-speed-compare.js');
  const usageBillingCenter = readOptionalRendererModule('usage-billing-center.js');
  if (!isIdeTarget && !usageBillingCenter) throw new Error('Missing usage-billing-center.js');
  const insightsAndViews = readOptionalRendererModule('insights-and-views.js');
  const communityLounge = readOptionalRendererModule('community-lounge.js');
  const turnBranch = readOptionalRendererModule('turn-branch.js');
  const rightPaneSession = readOptionalRendererModule('right-pane-session.js');
  const fullSessionPanel = readOptionalRendererModule('full-session-panel.js');
  let compactRightPane = readOptionalRendererModule('compact-right-pane.js');
  if (compactRightPane) {
    const readInlineAssetDataUri = (fileName, mimeType = 'image/png') => {
      const p1 = path.join(effSrcDir, 'assets', fileName);
      const p2 = path.join(srcDir, 'assets', fileName);
      const target = fs.existsSync(p1) ? p1 : (fs.existsSync(p2) ? p2 : null);
      if (!target) return '';
      return `data:${mimeType};base64,${fs.readFileSync(target).toString('base64')}`;
    };
    const darkLogoUri = readInlineAssetDataUri('brand-logo-dark-48.png', 'image/png');
    const lightLogoUri = readInlineAssetDataUri('brand-logo-light-48.png', 'image/png');
    const showcaseCompactDarkUri = readInlineAssetDataUri('showcase-compact-dark.webp', 'image/webp');
    const showcaseCompactLightUri = readInlineAssetDataUri('showcase-compact-light.webp', 'image/webp');
    const showcaseFullDarkUri = readInlineAssetDataUri('showcase-full-dark.webp', 'image/webp');
    const showcaseFullLightUri = readInlineAssetDataUri('showcase-full-light.webp', 'image/webp');
    compactRightPane = compactRightPane
      .replace("/* @INSERT_BRAND_LOGO_DARK */ ''", () => JSON.stringify(darkLogoUri))
      .replace("/* @INSERT_BRAND_LOGO_LIGHT */ ''", () => JSON.stringify(lightLogoUri))
      .replace("/* @INSERT_SHOWCASE_COMPACT_DARK */ ''", () => JSON.stringify(showcaseCompactDarkUri))
      .replace("/* @INSERT_SHOWCASE_COMPACT_LIGHT */ ''", () => JSON.stringify(showcaseCompactLightUri))
      .replace("/* @INSERT_SHOWCASE_FULL_DARK */ ''", () => JSON.stringify(showcaseFullDarkUri))
      .replace("/* @INSERT_SHOWCASE_FULL_LIGHT */ ''", () => JSON.stringify(showcaseFullLightUri));
  }
  const ctxBreakdown = readOptionalRendererModule('ctx-breakdown.js');
  const planPageRedesign = readOptionalRendererModule('plan-page-redesign.js');
  const uiFeedback = readOptionalRendererModule('ui-feedback.js');
  const hstripNav = readOptionalRendererModule('hstrip-nav.js');
  const sidebarQuickPin = readOptionalRendererModule('sidebar-quick-pin.js');
  const typingPredictor = readOptionalRendererModule('typing-predictor.js');
  const composerDrafts = readOptionalRendererModule('composer-drafts.js');
  const sessionExport = readOptionalRendererModule('session-export.js');
  const contextMenuHub = readOptionalRendererModule('context-menu-hub.js');
  const mediaLightbox = readOptionalRendererModule('media-lightbox.js');
  const sidebarStatus = readOptionalRendererModule('sidebar-status.js');
  const sidebarRecent = readOptionalRendererModule('sidebar-recent.js');
  const codeBlockCollapse = readOptionalRendererModule('code-block-collapse.js');
  const workStepsTranslator = readOptionalRendererModule('work-steps-translator.js');
  const sessionBatchManager = readOptionalRendererModule('session-batch-manager.js');
  const sessionStorageUi = readOptionalRendererModule('session-storage-ui.js');
  const commandPaletteAndNav = readOptionalRendererModule('command-palette-and-nav.js');
  const configBackupSyncUi = readOptionalRendererModule('config-backup-sync-ui.js');
  const pluginGate = readOptionalRendererModule('plugin-gate.js');
  let externalModelsUi = readOptionalRendererModule('external-models-ui.js');
  const modelIconsLib = require(path.join(rootDir, 'lib', 'model-icons.js'));
  if (externalModelsUi && modelIconsLib?.MODEL_ICON_SPRITE) {
    externalModelsUi = externalModelsUi.replace(
      "/* @INSERT_MODEL_ICON_SPRITE */ ''",
      () => JSON.stringify(modelIconsLib.MODEL_ICON_SPRITE)
    );
  }
  const modelIconsRuntimeBlock = (!isIdeTarget && modelIconsLib?.installModelIcons && modelIconsLib?.MODEL_ICON_SPRITE)
    ? `const __CV_MODEL_ICON_SPRITE__ = ${JSON.stringify(modelIconsLib.MODEL_ICON_SPRITE)};\n  const __cvInstallModelIcons = ${modelIconsLib.installModelIcons.toString()};`
    : `const __CV_MODEL_ICON_SPRITE__ = '';\n  const __cvInstallModelIcons = null;`;
  let mainTemplate = readVerifiedRendererSource(effSrcDir, 'main.js');
  if (!mainTemplate.trim()) throw new Error('Renderer entry point is empty: ' + path.join(effSrcDir, 'main.js'));
  const hostTransportDir = fs.existsSync(path.join(effSrcDir, 'host-transport.js')) ? effSrcDir : srcDir;
  const hostTransport = readVerifiedRendererSource(hostTransportDir, 'host-transport.js').trim();
  if (!hostTransport) throw new Error('[构建中止] 必需渲染模块为空: ' + path.join(hostTransportDir, 'host-transport.js'));
  const effAntigravitySvgPath = path.join(effSrcDir, 'assets', 'antigravity-color.svg');
  const antigravitySvgPath = fs.existsSync(effAntigravitySvgPath) ? effAntigravitySvgPath : path.join(srcDir, 'assets', 'antigravity-color.svg');
  const antigravitySvgRaw = fs.readFileSync(antigravitySvgPath, 'utf8').trim();
  assertNoTruncationMarker(antigravitySvgPath, antigravitySvgRaw);
  if (!/^<svg[\s>]/i.test(antigravitySvgRaw) || /<script\b|on[a-z]+\s*=|javascript:/i.test(antigravitySvgRaw)) {
    throw new Error(`[构建中止] Antigravity 静态 SVG 资源校验失败（禁止脚本或非静态内容）: ${antigravitySvgPath}`);
  }
  const antigravitySvgDataUri = 'data:image/svg+xml;utf8,' + encodeURIComponent(antigravitySvgRaw);

  const versionConst = `  const METER_VERSION = '${meterVersion}';\n`;
  if (mainTemplate.includes('const METER_VERSION =')) {
    mainTemplate = mainTemplate.replace(/const METER_VERSION = '[^']*';/, `const METER_VERSION = '${meterVersion}';`);
  } else {
    mainTemplate = mainTemplate.replace(/\(function \(\) \{/, `(function () {\n${versionConst}`);
  }
  if (mainTemplate.includes('const METER_DISPLAY_VERSION =')) {
    mainTemplate = mainTemplate.replace(/const METER_DISPLAY_VERSION = '[^']*';/, `const METER_DISPLAY_VERSION = '${displayVersion}';`);
  } else {
    mainTemplate = mainTemplate.replace(/const METER_VERSION = '[^']*';/, m => `${m}\n  const METER_DISPLAY_VERSION = '${displayVersion}';`);
  }

  const mergedStyles = [styles, starFounderBadgeCss, quickPortalCss].filter(Boolean).join('\n\n');
  const domString = `  shadow.innerHTML = \`<style>\n    ${mergedStyles.replace(/\\/g, '\\\\').replace(/`/g, '\\`').replace(/\${/g, '\\${')}\n  </style>\n\n  ${template.replace(/\\/g, '\\\\').replace(/`/g, '\\`').replace(/\${/g, '\\${')}\`;`;

  const hasExplicitHstripSlot = mainTemplate.includes('/* @INSERT_HSTRIP_NAV_MODULE */');
  let output = mainTemplate
    .replace('  /* @INSERT_STYLES_AND_TEMPLATE */', () => (isIdeTarget ? '/* @INSERT_STYLES_AND_TEMPLATE */' : domString))
    .replace('  /* @INSERT_UI_FEEDBACK_MODULE */', () => (hasExplicitHstripSlot ? uiFeedback : [uiFeedback, hstripNav].filter(Boolean).join('\n\n')))
    .replace('  /* @INSERT_HSTRIP_NAV_MODULE */', () => hstripNav)
    .replace('  /* @INSERT_PLUGIN_GATE_MODULE */', () => pluginGate)
    .replace('  /* @INSERT_HOST_TRANSPORT_MODULE */', () => hostTransport)
    .replace('  /* @INSERT_I18N_MODULE */', () => [domUtils, i18n].filter(Boolean).join('\n\n'))
    .replace('  /* @INSERT_BUDGET_ENGINE_MODULE */', () => [metricsSpecMod, budgetEngine].filter(Boolean).join('\n\n'))
    .replace('  /* @INSERT_COLORS_MODULE */', () => colors)
    .replace('  /* @INSERT_CHART_PALETTE_MODULE */', () => chartPalette)
    .replace('  /* @INSERT_DROPDOWN_MODULE */', () => dropdown)
    .replace('  /* @INSERT_PLAN_PAGE_REDESIGN_MODULE */', () => planPageRedesign)
    .replace('  /* @INSERT_DASHBOARD_GRID_MODULE */', () => dashboardGrid)
    .replace('  /* @INSERT_NEXT_PROMPT_MODULE */', () => nextPrompt)
    .replace('  /* @INSERT_CONTEXT_SETTINGS_UI_MODULE */', () => [configBackupSyncUi, contextSettingsUi].filter(Boolean).join('\n\n'))
    .replace('  /* @INSERT_USAGE_BILLING_MODULE */', () => usageBillingCenter)
    .replace('  /* @INSERT_HOST_SETTINGS_MODULE */', () => hostSettings)
    .replace('  /* @INSERT_COMPOSER_GLOW_MODULE */', () => composerGlow)
    .replace('  /* @INSERT_TYPING_PREDICTION_FX_MODULE */', () => typingPredictionFx)
    .replace('  /* @INSERT_TYPING_PREDICTOR_MODULE */', () => typingPredictor)
    .replace('  /* @INSERT_COMPOSER_DRAFTS_MODULE */', () => composerDrafts)
    .replace('  /* @INSERT_DYNAMIC_BG_MODULE */', () => dynamicBg)
    .replace('  /* @INSERT_STAR_FOUNDER_BADGE_MODULE */', () => starFounderBadge)
    .replace('  /* @INSERT_QUICK_ISSUE_PR_PORTAL_MODULE */', () => quickIssuePrPortal)
    .replace('  /* @INSERT_SIDEBAR_ACCOUNT_MODULE */', () => sidebarAccount)
    .replace('  /* @INSERT_SIDEBAR_QUICK_PIN_MODULE */', () => sidebarQuickPin)
    .replace('  /* @INSERT_SESSION_EXPORT_MODULE */', () => sessionExport)
    .replace('  /* @INSERT_CONTEXT_MENU_HUB_MODULE */', () => contextMenuHub)
    .replace('  /* @INSERT_MEDIA_LIGHTBOX_MODULE */', () => mediaLightbox)
    .replace('  /* @INSERT_SIDEBAR_STATUS_MODULE */', () => sidebarStatus)
    .replace('  /* @INSERT_SIDEBAR_RECENT_MODULE */', () => sidebarRecent)
    .replace('  /* @INSERT_CODE_BLOCK_COLLAPSE_MODULE */', () => codeBlockCollapse)
    .replace('  /* @INSERT_WORK_STEPS_TRANSLATOR_MODULE */', () => [workStepsTranslator, sessionBatchManager, sessionStorageUi, commandPaletteAndNav].filter(Boolean).join('\n\n'))
    .replace('  /* @INSERT_TREND_PULSE_MODULE */', () => trendPulse)
    .replace('  /* @INSERT_CTX_BREAKDOWN_MODULE */', () => ctxBreakdown)
    .replace('  /* @INSERT_CONTEXT_INSPECTOR_MODULE */', () => contextInspector)
    .replace('  /* @INSERT_EXECUTION_TRACE_MODULE */', () => [kernelXray, executionTrace].filter(Boolean).join('\n\n'))
    .replace('  /* @INSERT_AGENT_COLLAB_MODULE */', () => agentCollabHub)
    .replace('  /* @INSERT_AUDIT_WIDGETS_MODULE */', () => auditWidgets)
    .replace('  /* @INSERT_CROSS_SESSION_INSIGHTS_MODULE */', () => crossSessionInsights)
    .replace('  /* @INSERT_QUOTA_BOARD_MODULE */', () => quotaBoard)
    .replace('  /* @INSERT_TASK_QUOTA_MODULE */', () => taskQuotaMod)
    .replace('  /* @INSERT_QUOTA_SCROLL_GUARD_MODULE */', () => quotaScrollGuard)
    .replace('  /* @INSERT_AUX_QUICK_SWITCH_MODULE */', () => [auxQuickSwitch, auxFileTabs].filter(Boolean).join('\n\n'))
    .replace('  /* @INSERT_HOST_SETTINGS_NAV_ALIGN_MODULE */', () => hostSettingsNavAlign)
    .replace('  /* @INSERT_REQ_SORT_DROPDOWN_MODULE */', () => reqSortDropdown)
    .replace('  /* @INSERT_REQUESTS_TABLE_MODULE */', () => requestsTable)
    .replace('  /* @INSERT_PRESET_BOARD_UPGRADES_MODULE */', () => presetBoardUpgrades)
    .replace('  /* @INSERT_MORPH_INDICATOR_TOOLBAR_MODULE */', () => morphIndicatorToolbar)
    .replace('  /* @INSERT_NEXT_PROMPT_ALIGNMENT_MODULE */', () => nextPromptAlignment)
    .replace('  /* @INSERT_NEXT_PROMPT_PARTICLES_MODULE */', () => nextPromptParticles)
    .replace('  /* @INSERT_PROJECT_MEMORY_MODULE */', () => readOptionalRendererModule('project-memory.js'))
    .replace('  /* @INSERT_THEME_TRI_SWITCH_MODULE */', () => themeTriSwitch)
    .replace('  /* @INSERT_STATUS_PILL_MODULE */', () => statusPill)
    .replace('  /* @INSERT_DAILY_USAGE_COMPARE_MODULE */', () => dailyUsageCompare)
    .replace('  /* @INSERT_ORB_POSITIONING_MODULE */', () => orbPositioning)
    .replace('  /* @INSERT_MODEL_SPEED_COMPARE_MODULE */', () => modelSpeedCompare)
    .replace('  /* @INSERT_INSIGHTS_AND_VIEWS_MODULE */', () => [insightsAndViews, communityLounge].filter(Boolean).join('\n\n'))
    .replace('  /* @INSERT_TURN_BRANCH_MODULE */', () => turnBranch)
    .replace('  /* @INSERT_RIGHT_PANE_SESSION_MODULE */', () => rightPaneSession)
    .replace('  /* @INSERT_FULL_SESSION_PANEL_MODULE */', () => fullSessionPanel)
    .replace('  /* @INSERT_COMPACT_RIGHT_PANE_MODULE */', () => compactRightPane)
    .replace('  /* @INSERT_EXTERNAL_MODELS_UI_MODULE */', () => externalModelsUi)
    .replace('  /* @INSERT_MODEL_ICONS_RUNTIME */', () => modelIconsRuntimeBlock)
    .replace('  /* @INSERT_HEATMAP_MODULE */', () => heatmap + '\n' + readOptionalRendererModule('quota-activity.js'))
    .replace('__AG_ANTIGRAVITY_COLOR_SVG_DATA_URI__', () => antigravitySvgDataUri);

  if (isIdeTarget) {
    output = slimIdeJsSource(output).replace('/* @INSERT_STYLES_AND_TEMPLATE */', () => domString.trimStart());
  }

  if (!isIdeTarget && (!output.includes('buildNativeSettingsPageHtml') || !output.includes('createHostSettingsController'))) {
    throw new Error('[构建中止] 生成的渲染产物缺少原生设置页核心符号，已拒绝写出残缺构建');
  }
  const buildId = require('node:crypto').createHash('sha256').update(output).digest('hex').slice(0, 16);
  output = output.replace('__AG_RENDER_BUILD_ID__', buildId);
  fs.mkdirSync(path.dirname(effTargetFile), { recursive: true });
  fs.writeFileSync(effTargetFile, output, 'utf8');
  if (!isIdeTarget && effTargetFile === targetFile) {
    try {
      const sidecarI18nPath = path.join(rootDir, 'sidecars', 'panel', 'sidecar-i18n.json');
      const sidecarDicts = { 'zh-CN': {}, 'zh-TW': {}, en: {} };
      const sidecarRe = /["'](sidecar\.[a-zA-Z0-9_.-]+)["']:\s*\{\s*['"]zh-CN['"]:\s*("(?:\\.|[^"\\])*"),\s*['"]zh-TW['"]:\s*("(?:\\.|[^"\\])*"),\s*en:\s*("(?:\\.|[^"\\])*")\s*\}/g;
      let sm;
      while ((sm = sidecarRe.exec(i18n)) !== null) {
        const k = sm[1];
        sidecarDicts['zh-CN'][k] = JSON.parse(sm[2]);
        sidecarDicts['zh-TW'][k] = JSON.parse(sm[3]);
        sidecarDicts.en[k] = JSON.parse(sm[4]);
      }
      for (const [langCode, bundle] of Object.entries(localeBundlesObj)) {
        const sub = {};
        for (const [k, v] of Object.entries(bundle || {})) {
          if (k.startsWith('sidecar.') && typeof v === 'string') sub[k] = v;
        }
        sidecarDicts[langCode] = sub;
      }
      if (Object.keys(sidecarDicts['zh-CN']).length > 0 && fs.existsSync(path.dirname(sidecarI18nPath))) {
        fs.writeFileSync(sidecarI18nPath, JSON.stringify(sidecarDicts, null, 2) + '\n', 'utf8');
      }
    } catch { }
  }
  const builtBytes = Buffer.byteLength(output, 'utf8');
  console.log(`渲染层构建完成: ${effTargetFile} (v${meterVersion}, ${builtBytes} 字节${isIdeTarget ? ', target=ide' : ''})`);
  return {
    targetFile: effTargetFile,
    bytes: builtBytes,
    version: meterVersion,
    buildId,
    target: isIdeTarget ? 'ide' : 'desktop'
  };
}

function runNonBlockingUiThemeAdvisory({ strict = false } = {}) {
  if (process.env.AG_SKIP_UI_THEME_WARN === '1') return { ok: true, skipped: true };
  try {
    const checker = require('./check-ui-theme-tokens');
    if (!checker || typeof checker.auditUiThemeTokens !== 'function') return { ok: true, skipped: true };
    const report = checker.auditUiThemeTokens({ rootDir, checkDocs: false });
    if (report && report.ok === false && Array.isArray(report.violations) && report.violations.length > 0) {
      console.warn(
        `[UI 配色提醒] 检测到 ${report.violations.length} 处未接入 colors.js 配色引擎令牌的渲染层样式（不阻断本次开发预览构建；npm run check:ui-theme 与 npm test 将正式拦截）：`
      );
      for (const v of report.violations.slice(0, 5)) {
        console.warn(`  - [${v.rule}] ${v.file}:${v.line} -> ${v.snippet}`);
      }
      if (report.violations.length > 5) {
        console.warn(`  ... 其余 ${report.violations.length - 5} 处请运行 npm run check:ui-theme 查看详情`);
      }
      if (strict) {
        process.exitCode = 1;
      }
    }
    return report || { ok: true };
  } catch {
    return { ok: true, skipped: true };
  }
}

if (require.main === module) {
  const targetIdx = process.argv.indexOf('--target');
  const isIdeArg = process.argv.includes('--ide')
    || process.argv.includes('--target=ide')
    || (targetIdx !== -1 && process.argv[targetIdx + 1] === 'ide');
  buildRenderer(isIdeArg ? { target: 'ide' } : {});
  if (!isIdeArg) {
    runNonBlockingUiThemeAdvisory({ strict: process.argv.includes('--strict-ui-theme') });
  }
}

module.exports = { buildRenderer, packRendererLocaleBundles, assertNoTruncationMarker, IDE_EXCLUDED_RENDERER_MODULES, slimIdeJsSource, slimIdeHtmlSource, runNonBlockingUiThemeAdvisory };
