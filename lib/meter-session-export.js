'use strict';
/**
 * Antigravity 会话记录导出后端服务 (meter-session-export.js)
 *
 * 第三方实现参考声明：
 * 会话轮次归集与 transcript.jsonl 解析思路参考自 agy-powertools (MIT License) 的
 * lib/session-parser.mjs (exportTranscript)，并在此基础上完整扩展了 Markdown / 单文件自包含 HTML
 * 渲染、超链接与本地 file:/// 行号锚点保真、裸 URL 尾标点剥离、思考过程/工具调用折叠、
 * 附件路径引用及跨平台文件名清洗。
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const fsp = fs.promises;
const os = require('node:os');
const path = require('node:path');

const VALID_CONVERSATION_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/;
const WINDOWS_RESERVED_NAME_RE = /^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i;
const ILLEGAL_FILENAME_CHARS_RE = /[<>:"/\\|?*\x00-\x1f\x7f]+/g;
const SAFE_HREF_PROTOCOL_RE = /^(?:https?:|mailto:|file:)/i;
const TRAILING_PUNCT_RE = /[.,;:!?。，、；：！？"'”’`>》】」』]$/;

function isValidConversationId(id) {
  return typeof id === 'string' && VALID_CONVERSATION_ID_RE.test(id.trim());
}

function resolveDefaultAppDataDirs(options = {}) {
  const dirs = [];
  const pushUnique = (p) => {
    if (!p || typeof p !== 'string') return;
    const resolved = path.resolve(p);
    if (!dirs.includes(resolved)) dirs.push(resolved);
  };
  if (options.appDataDir) pushUnique(options.appDataDir);
  if (Array.isArray(options.extraDirs)) {
    for (const d of options.extraDirs) pushUnique(d);
  }
  if (process.env.AG_DIR) pushUnique(process.env.AG_DIR);
  if (process.env.ANTIGRAVITY_APP_DATA_DIR) pushUnique(process.env.ANTIGRAVITY_APP_DATA_DIR);
  const home = os.homedir();
  pushUnique(path.join(home, '.gemini', 'antigravity'));
  pushUnique(path.join(home, '.gemini', 'antigravity-cli'));
  return dirs;
}

function findTranscriptPath(conversationId, options = {}) {
  const cid = String(conversationId || '').trim();
  if (!isValidConversationId(cid)) return null;
  const fsImpl = options.fs || fs;
  const dirs = resolveDefaultAppDataDirs(options);
  for (const dir of dirs) {
    const candidates = [
      path.join(dir, 'brain', cid, '.system_generated', 'logs', 'transcript.jsonl'),
      path.join(dir, 'brain', cid, 'transcript.jsonl')
    ];
    for (const candidate of candidates) {
      try {
        if (fsImpl.existsSync(candidate)) {
          return { transcriptPath: candidate, appDataDir: dir };
        }
      } catch { }
    }
  }
  return null;
}

const PROJECT_BRAND_NAME = 'Antigravity Context Viewer';
const PROJECT_BRAND_URL = 'https://github.com/elviscjn-cjn/antigravity-context-viewer';
const DEFAULT_EXPORT_ACCENT = '#3274f6';
let CACHED_PROJECT_VERSION = '';
try {
  CACHED_PROJECT_VERSION = String(require('./package.json')?.version || '').trim();
} catch {
  try {
    CACHED_PROJECT_VERSION = String(require('../package.json')?.version || '').trim();
  } catch { }
}

function normalizeExportFormat(rawFormat) {
  const f = String(rawFormat || 'md').trim().toLowerCase().replace(/^\.+/, '');
  if (f === 'html' || f === 'pdf') return f;
  return 'md';
}

function normalizeExportAccentColor(rawColor) {
  const s = String(rawColor || '').trim();
  if (!s || s.length > 64) return DEFAULT_EXPORT_ACCENT;
  if (/^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(s)) return s;
  if (/^(?:rgba?|hsla?|oklch)\(\s*[0-9.%\s,/-]+\)$/i.test(s)) return s;
  return DEFAULT_EXPORT_ACCENT;
}

function normalizeExportFontSizePt(rawPt) {
  const n = Number(rawPt);
  if (!Number.isFinite(n)) return 11;
  return Math.max(9, Math.min(14, Math.round(n * 2) / 2));
}

function normalizeRoleLabel(rawLabel, fallback) {
  const clean = String(rawLabel || '').replace(/[\r\n\t]+/g, ' ').trim();
  return clean ? clean.slice(0, 32) : fallback;
}

/**
 * 判断文件名（含带扩展名形式如 CON.md、aux.json、LPT1.html）是否命中 Windows 保留设备名。
 */
function isWindowsReservedName(rawName) {
  const trimmed = String(rawName || '').trim();
  if (!trimmed) return false;
  const dotIdx = trimmed.indexOf('.');
  const base = (dotIdx >= 0 ? trimmed.slice(0, dotIdx) : trimmed).trim();
  return WINDOWS_RESERVED_NAME_RE.test(base);
}

/**
 * 按码点与 UTF-8 字节上界安全截断字符串，保证不从 4 字节 Emoji 代理对中间劈断，
 * 同时剔除已损坏的孤立代理并避免以悬空零宽连接符收尾。
 */
function truncateUtfSafe(input, maxCodeUnits = 72, maxUtf8Bytes = 180) {
  const s = String(input || '');
  if (!s) return '';
  const unitLimit = Math.max(1, Number(maxCodeUnits) || 72);
  const byteLimit = Math.max(4, Number(maxUtf8Bytes) || 180);
  const out = [];
  let codeUnits = 0;
  let utf8Bytes = 0;

  for (let i = 0; i < s.length; ) {
    const code = s.charCodeAt(i);
    // 跳过孤立低代理
    if (code >= 0xDC00 && code <= 0xDFFF) {
      i += 1;
      continue;
    }
    let cpLen = 1;
    let cpBytes = 1;
    if (code >= 0xD800 && code <= 0xDBFF) {
      if (i + 1 < s.length) {
        const next = s.charCodeAt(i + 1);
        if (next >= 0xDC00 && next <= 0xDFFF) {
          cpLen = 2;
          cpBytes = 4;
        } else {
          i += 1;
          continue;
        }
      } else {
        i += 1;
        continue;
      }
    } else if (code <= 0x7F) {
      cpBytes = 1;
    } else if (code <= 0x7FF) {
      cpBytes = 2;
    } else {
      cpBytes = 3;
    }

    if (codeUnits + cpLen > unitLimit || utf8Bytes + cpBytes > byteLimit) {
      break;
    }
    out.push(cpLen === 2 ? s.slice(i, i + 2) : s[i]);
    codeUnits += cpLen;
    utf8Bytes += cpBytes;
    i += cpLen;
  }

  while (out.length > 0 && out[out.length - 1] === '\u200D') {
    out.pop();
  }
  return out.join('');
}

/**
 * 清洗导出文件名，兼容 Windows / macOS / Linux 路径与文件名规则。
 */
function sanitizeExportFilename(rawTitle, dateInput = new Date(), ext = 'md') {
  const cleanExt = normalizeExportFormat(ext);
  const d = dateInput instanceof Date && !Number.isNaN(dateInput.getTime()) ? dateInput : new Date();
  const yyyy = String(d.getFullYear());
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const dateStr = `${yyyy}-${mm}-${dd}`;

  let stem = String(rawTitle || '').trim();
  stem = stem
    .replace(/[\r\n\t]+/g, ' ')
    .replace(ILLEGAL_FILENAME_CHARS_RE, '-')
    .replace(/\s+/g, ' ')
    .replace(/-{2,}/g, '-')
    .replace(/^[\s.-]+|[\s.-]+$/g, '');

  stem = truncateUtfSafe(stem, 72, 180).replace(/[\s.-]+$/g, '');
  if (!stem || isWindowsReservedName(stem)) {
    stem = 'antigravity-session';
  }
  return `${stem}-${dateStr}.${cleanExt}`;
}

/**
 * 净化任意导出目标文件名（支持带扩展名形式），拦截 Windows 保留设备名、非法字符、
 * 末尾空格/句点以及 4 字节 Emoji 代理对截断风险。
 */
function sanitizeExportTargetFilename(rawFilename, options = {}) {
  const fallbackStem = String(options.fallbackStem || 'antigravity-session').trim() || 'antigravity-session';
  const defaultExt = String(options.defaultExt || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
  const reservedPrefix = String(options.reservedPrefix || 'export-');
  const maxStemChars = Math.max(16, Number(options.maxStemChars) || 120);
  const maxStemBytes = Math.max(32, Number(options.maxStemBytes) || 180);

  let cleaned = String(rawFilename || '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(ILLEGAL_FILENAME_CHARS_RE, '-')
    .replace(/\s+/g, ' ')
    .replace(/^[\s]+|[\s.]+$/g, '');

  let rawStem = cleaned;
  let rawExt = '';
  const lastDot = cleaned.lastIndexOf('.');
  if (lastDot > 0 && lastDot < cleaned.length - 1) {
    rawStem = cleaned.slice(0, lastDot);
    rawExt = cleaned.slice(lastDot + 1);
  }

  const cleanExt = rawExt
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '')
    .slice(0, 16) || defaultExt;

  let stem = rawStem
    .replace(/-{2,}/g, '-')
    .replace(/^[\s.-]+|[\s.]+$/g, '');
  stem = truncateUtfSafe(stem, maxStemChars, maxStemBytes).replace(/[\s.]+$/g, '');

  if (!stem) {
    stem = fallbackStem;
  } else if (isWindowsReservedName(stem)) {
    stem = truncateUtfSafe(`${reservedPrefix}${stem}`, maxStemChars, maxStemBytes).replace(/[\s.]+$/g, '');
    if (!stem || isWindowsReservedName(stem)) {
      stem = fallbackStem;
    }
  }

  return cleanExt ? `${stem}.${cleanExt}` : stem;
}

/**
 * 净化导出目标绝对路径的文件名段，保留所在目录并确保落盘文件名在跨平台下合法安全。
 */
function sanitizeExportOutputPath(rawOutputPath, options = {}) {
  const raw = String(rawOutputPath || '').trim();
  if (!raw) return '';
  const resolved = path.resolve(raw);
  const dir = path.dirname(resolved);
  const base = path.basename(resolved);
  const safeBase = sanitizeExportTargetFilename(base, options);
  return path.join(dir, safeBase);
}

/**
 * 通过同目录临时文件 + 确定性句柄关闭 + 原子重命名安全写入导出文件，失败时清理残留临时文件。
 */
async function writeExportFileAtomically(targetPath, data, encoding = null, options = {}) {
  const fspImpl = options.fsp || fsp;
  const dir = path.dirname(targetPath);
  const base = path.basename(targetPath);
  await fspImpl.mkdir(dir, { recursive: true });
  const tmpName = `.${base}.${process.pid}.${Date.now()}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  const tmpPath = path.join(dir, tmpName);

  try {
    if (typeof fspImpl.open === 'function') {
      let fh = null;
      try {
        fh = await fspImpl.open(tmpPath, 'w');
        if (encoding) {
          await fh.writeFile(data, { encoding });
        } else {
          await fh.writeFile(data);
        }
      } finally {
        if (fh) {
          await fh.close();
        }
      }
    } else if (encoding) {
      await fspImpl.writeFile(tmpPath, data, encoding);
    } else {
      await fspImpl.writeFile(tmpPath, data);
    }

    let lastRenameErr = null;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        await fspImpl.rename(tmpPath, targetPath);
        lastRenameErr = null;
        break;
      } catch (err) {
        lastRenameErr = err;
        const code = err && err.code;
        if (attempt < 2 && (code === 'EPERM' || code === 'EBUSY' || code === 'EACCES')) {
          await new Promise((resolve) => setTimeout(resolve, 15 * (attempt + 1)));
          continue;
        }
        throw err;
      }
    }
    if (lastRenameErr) throw lastRenameErr;
    return targetPath;
  } catch (err) {
    try {
      if (typeof fspImpl.unlink === 'function') {
        await fspImpl.unlink(tmpPath);
      }
    } catch { }
    throw err;
  }
}

/**
 * 安全解码 file:/// 链接为可读本地路径与行号锚点信息。
 */
function formatReadableFileUri(rawHref) {
  const href = String(rawHref || '').trim();
  if (!/^file:\/\//i.test(href)) return null;
  const hashIdx = href.indexOf('#');
  const basePart = hashIdx >= 0 ? href.slice(0, hashIdx) : href;
  const hashPart = hashIdx >= 0 ? href.slice(hashIdx + 1) : '';

  let pathPart = basePart.replace(/^file:\/\/(?:localhost)?/i, '');
  try {
    pathPart = decodeURIComponent(pathPart);
  } catch {
    // 保留无法解码的原始片段，避免抛错
    pathPart = pathPart.replace(/%20/g, ' ');
  }
  // Windows 盘符路径 /D:/foo/bar -> D:\foo\bar
  let displayPath = pathPart;
  if (/^\/[A-Za-z]:\//.test(displayPath)) {
    displayPath = displayPath.slice(1);
    displayPath = displayPath[0].toUpperCase() + displayPath.slice(1).replace(/\//g, '\\');
  } else if (/^[A-Za-z]:\//.test(displayPath)) {
    displayPath = displayPath[0].toUpperCase() + displayPath.slice(1).replace(/\//g, '\\');
  }
  const lineAnchor = hashPart ? `#${hashPart}` : '';
  return {
    href,
    localPath: displayPath,
    anchor: lineAnchor,
    displayText: lineAnchor ? `${displayPath}${lineAnchor}` : displayPath
  };
}

function countCharInPrefix(str, endIdx, targetChar) {
  let count = 0;
  for (let i = 0; i < endIdx; i += 1) {
    if (str[i] === targetChar) count += 1;
  }
  return count;
}

/**
 * 剥离正文裸 URL 末尾的标点符号与未配对闭合括号，保留成对括号。
 */
function trimBareUrlCandidate(rawUrl) {
  const src = String(rawUrl || '');
  let end = src.length;
  while (end > 0) {
    const last = src[end - 1];
    if (TRAILING_PUNCT_RE.test(last)) {
      end -= 1;
      continue;
    }
    if (last === ')' || last === '）') {
      const openChar = last === ')' ? '(' : '（';
      const opens = countCharInPrefix(src, end, openChar);
      const closes = countCharInPrefix(src, end, last);
      if (closes > opens) {
        end -= 1;
        continue;
      }
    }
    if (last === ']') {
      const opens = countCharInPrefix(src, end, '[');
      const closes = countCharInPrefix(src, end, ']');
      if (closes > opens) {
        end -= 1;
        continue;
      }
    }
    break;
  }
  return end === src.length
    ? { url: src, suffix: '' }
    : { url: src.slice(0, end), suffix: src.slice(end) };
}

const HTML_ESCAPE_TEST_RE = /[&<>"']/;
const HTML_ESCAPE_REPLACE_RE = /[&<>"']/g;
const HTML_ESCAPE_MAP = Object.freeze({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;'
});
const BARE_URL_QUICK_TEST_RE = /(?:https?:\/\/|file:\/\/\/)/i;
const INLINE_MD_SYNTAX_TEST_RE = /[`[*_~]|https?:\/\/|file:\/\/\//i;
const EXPORT_CHUNK_TURNS = 128;

function escapeHtml(str) {
  const s = String(str ?? '');
  if (!s || !HTML_ESCAPE_TEST_RE.test(s)) return s;
  return s.replace(HTML_ESCAPE_REPLACE_RE, (ch) => HTML_ESCAPE_MAP[ch]);
}

/**
 * 扫描文本中最长连续围栏字符数，返回严格更长的安全围栏（至少 3 个字符），
 * 防止代码块内部含三个或四个反引号时提前闭合导致 Markdown 破版。
 */
function computeSafeMarkdownFence(content, fenceChar = '`') {
  const ch = fenceChar === '~' ? '~' : '`';
  const chCode = ch.charCodeAt(0);
  const s = String(content ?? '');
  let maxRun = 0;
  let curRun = 0;
  for (let i = 0; i < s.length; i += 1) {
    if (s.charCodeAt(i) === chCode) {
      curRun += 1;
      if (curRun > maxRun) maxRun = curRun;
    } else if (curRun > 0) {
      curRun = 0;
    }
  }
  return ch.repeat(Math.max(3, maxRun + 1));
}

function wrapMarkdownCodeFence(content, lang = '', fenceChar = '`') {
  const body = String(content ?? '');
  const safeLang = String(lang || '').replace(/[`~\r\n]+/g, '').trim();
  const fence = computeSafeMarkdownFence(body, fenceChar);
  return `${fence}${safeLang}\n${body}\n${fence}`;
}

function matchFenceOpenLine(line) {
  const bt = line.match(/^\s*(`{3,})([^`\r\n]*)$/);
  if (bt) {
    const info = String(bt[2] || '').trim();
    const lang = info ? info.split(/\s+/)[0] : '';
    return { fenceChar: '`', fenceLen: bt[1].length, lang };
  }
  const tl = line.match(/^\s*(~{3,})([^\r\n]*)$/);
  if (tl) {
    const info = String(tl[2] || '').trim();
    const lang = info ? info.split(/\s+/)[0] : '';
    return { fenceChar: '~', fenceLen: tl[1].length, lang };
  }
  return null;
}

function isFenceCloseLine(line, fenceChar, fenceLen) {
  const m = line.match(/^\s*(`{3,}|~{3,})\s*$/);
  return Boolean(m && m[1][0] === fenceChar && m[1].length >= fenceLen);
}

/**
 * 检测并修复流式截断导致的未闭合围栏代码块；合法已闭合文本原样返回零额外分配。
 */
function closeUnbalancedMarkdownFences(markdown) {
  const src = String(markdown ?? '');
  if (!src || (src.indexOf('```') === -1 && src.indexOf('~~~') === -1)) return src;
  const lines = src.split('\n');
  let inFence = false;
  let fenceChar = '';
  let fenceLen = 0;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (!inFence) {
      const open = matchFenceOpenLine(line);
      if (open) {
        inFence = true;
        fenceChar = open.fenceChar;
        fenceLen = open.fenceLen;
      }
    } else if (isFenceCloseLine(line, fenceChar, fenceLen)) {
      inFence = false;
      fenceChar = '';
      fenceLen = 0;
    }
  }
  if (!inFence) return src;
  const closer = fenceChar.repeat(fenceLen);
  return src.endsWith('\n') ? `${src}${closer}` : `${src}\n${closer}`;
}

function sanitizeHrefForHtml(rawUrl) {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return '';
  // 移除控制字符后校验协议白名单
  const cleaned = trimmed.replace(/[\x00-\x1f\x7f]+/g, '');
  if (!SAFE_HREF_PROTOCOL_RE.test(cleaned)) return '';
  return cleaned;
}

/**
 * 从单行或文本段中解析平衡括号的 Markdown 链接 [label](url "title")。
 * 保证行内代码反引号区域已在外部先行保护。
 */
function parseMarkdownLinksInSegment(text, onLink) {
  const src = String(text || '');
  if (src.indexOf('[') === -1) return src;
  const out = [];
  let i = 0;
  while (i < src.length) {
    const openBracket = src.indexOf('[', i);
    if (openBracket === -1) {
      out.push(src.slice(i));
      break;
    }
    // 跳过图片语法 ![alt](src) 的感叹号前导，按原样或普通链接外部处理
    const isImage = openBracket > 0 && src[openBracket - 1] === '!';
    // 查找匹配的 ]（允许一层嵌套 [ ]）
    let bDepth = 0;
    let closeBracket = -1;
    for (let j = openBracket; j < src.length; j += 1) {
      const ch = src[j];
      if (ch === '\\' && j + 1 < src.length) { j += 1; continue; }
      if (ch === '[') bDepth += 1;
      else if (ch === ']') {
        bDepth -= 1;
        if (bDepth === 0) {
          closeBracket = j;
          break;
        }
      }
    }
    if (closeBracket === -1 || src[closeBracket + 1] !== '(') {
      out.push(src.slice(i, openBracket + 1));
      i = openBracket + 1;
      continue;
    }
    // 查找匹配的 )（支持 URL 内成对括号，支持 <...> 包裹的 URL）
    let pDepth = 0;
    let closeParen = -1;
    let inAngle = false;
    for (let k = closeBracket + 1; k < src.length; k += 1) {
      const ch = src[k];
      if (ch === '\\' && k + 1 < src.length) { k += 1; continue; }
      if (k === closeBracket + 2 && ch === '<') { inAngle = true; continue; }
      if (inAngle && ch === '>') { inAngle = false; continue; }
      if (!inAngle) {
        if (ch === '(') pDepth += 1;
        else if (ch === ')') {
          pDepth -= 1;
          if (pDepth === 0) {
            closeParen = k;
            break;
          }
        }
      }
    }
    if (closeParen === -1) {
      out.push(src.slice(i, openBracket + 1));
      i = openBracket + 1;
      continue;
    }

    const label = src.slice(openBracket + 1, closeBracket);
    let innerDest = src.slice(closeBracket + 2, closeParen).trim();
    let title = '';
    const titleMatch = innerDest.match(/^(.*?)\s+["']([^"']*)["']\s*$/);
    if (titleMatch && !innerDest.startsWith('<')) {
      innerDest = titleMatch[1].trim();
      title = titleMatch[2];
    }
    if (innerDest.startsWith('<') && innerDest.endsWith('>')) {
      innerDest = innerDest.slice(1, -1).trim();
    }

    const prefixEnd = isImage ? openBracket - 1 : openBracket;
    if (prefixEnd > i) out.push(src.slice(i, prefixEnd));
    out.push(onLink({ isImage, label, url: innerDest, title, raw: src.slice(prefixEnd, closeParen + 1) }));
    i = closeParen + 1;
  }
  return out.join('');
}

/**
 * 将不含行内代码的普通文本中的裸 URL (http://, https://, file:///) 转换为安全 <a> 标签。
 */
const BARE_URL_PATTERN = /(?:https?:\/\/|file:\/\/\/)[^\s<>'"`。，、；：！？（）【】《》「」『』“”‘’]+/gi;

function linkifyBareUrlsHtml(escapedOrRawText, tokensBucket) {
  const src = String(escapedOrRawText || '');
  if (!BARE_URL_QUICK_TEST_RE.test(src)) return src;
  return src.replace(BARE_URL_PATTERN, (match) => {
    const { url, suffix } = trimBareUrlCandidate(match);
    const safeHref = sanitizeHrefForHtml(url);
    if (!safeHref) return escapeHtml(match);
    const fileInfo = formatReadableFileUri(safeHref);
    const html = fileInfo
      ? buildFileAnchorHtml(safeHref, fileInfo.displayText, fileInfo)
      : `<a class="ag-exp-link" href="${escapeHtml(safeHref)}" target="_blank" rel="noopener noreferrer">${escapeHtml(url)}</a>`;
    const idx = tokensBucket.push(html) - 1;
    return `\u0000LNK${idx}\u0000${suffix}`;
  });
}

function buildFileAnchorHtml(safeHref, labelText, fileInfo) {
  const readable = fileInfo?.displayText || labelText;
  const titleAttr = escapeHtml(readable);
  const labelEsc = escapeHtml(labelText);
  const showHint = readable && readable !== labelText;
  const hintHtml = showHint
    ? `<span class="ag-exp-file-hint" title="${titleAttr}">${escapeHtml(readable)}</span>`
    : '';
  return `<span class="ag-exp-file-ref"><a class="ag-exp-link is-file" href="${escapeHtml(safeHref)}" title="${titleAttr}" data-local-path="${escapeHtml(fileInfo?.localPath || '')}" data-local-anchor="${escapeHtml(fileInfo?.anchor || '')}">${labelEsc}</a>${hintHtml}</span>`;
}

/**
 * 渲染行内 Markdown 为安全 HTML，同时严格保护行内反引号代码与超链接。
 */
function renderInlineMarkdownToHtml(rawLine) {
  const raw = String(rawLine || '');
  if (!raw) return '';
  if (!INLINE_MD_SYNTAX_TEST_RE.test(raw)) {
    return escapeHtml(raw);
  }
  const codePlaceholders = [];
  const linkPlaceholders = [];

  // 1. 保护行内反引号代码（支持单反引号与多反引号）
  let text = raw.replace(/(`+)([\s\S]*?)\1/g, (_m, _ticks, codeBody) => {
    const idx = codePlaceholders.push(`<code class="ag-exp-inline-code">${escapeHtml(codeBody)}</code>`) - 1;
    return `\u0000ICODE${idx}\u0000`;
  });

  // 2. 解析标准 Markdown 链接 [text](url)（保留安全协议与 file:/// 行号提示）
  text = parseMarkdownLinksInSegment(text, ({ isImage, label, url, title, raw }) => {
    if (isImage) {
      const fileInfo = formatReadableFileUri(url);
      const name = label || path.basename(fileInfo?.localPath || url || 'image');
      const pathText = fileInfo?.displayText || url;
      const idx = linkPlaceholders.push(
        `<span class="ag-exp-attachment-chip" title="${escapeHtml(pathText)}">[图片: ${escapeHtml(name)} · ${escapeHtml(pathText)}]</span>`
      ) - 1;
      return `\u0000LNK${idx}\u0000`;
    }
    const safeHref = sanitizeHrefForHtml(url);
    if (!safeHref) return raw;
    const fileInfo = formatReadableFileUri(safeHref);
    let anchorHtml = '';
    if (fileInfo) {
      anchorHtml = buildFileAnchorHtml(safeHref, label || fileInfo.displayText, fileInfo);
    } else {
      const titleAttr = title ? ` title="${escapeHtml(title)}"` : '';
      anchorHtml = `<a class="ag-exp-link" href="${escapeHtml(safeHref)}"${titleAttr} target="_blank" rel="noopener noreferrer">${escapeHtml(label || safeHref)}</a>`;
    }
    const idx = linkPlaceholders.push(anchorHtml) - 1;
    return `\u0000LNK${idx}\u0000`;
  });

  // 3. 识别剩余文本中的裸 URL（并剥离尾随标点与未配对括号）
  text = linkifyBareUrlsHtml(text, linkPlaceholders);

  // 4. HTML 转义其余普通文本
  text = escapeHtml(text);

  // 5. 基础行内强调（粗体、斜体、删除线）
  text = text
    .replace(/\*\*([^*\n]+?)\*\*/g, '<strong>$1</strong>')
    .replace(/__([^_\n]+?)__/g, '<strong>$1</strong>')
    .replace(/~~([^~\n]+?)~~/g, '<del>$1</del>')
    .replace(/(^|[^*])\*([^*\n]+?)\*(?!\*)/g, '$1<em>$2</em>');

  // 6. 回填超链接与行内代码占位符
  text = text.replace(/\u0000LNK(\d+)\u0000/g, (_m, i) => linkPlaceholders[Number(i)] || '');
  text = text.replace(/\u0000ICODE(\d+)\u0000/g, (_m, i) => codePlaceholders[Number(i)] || '');
  return text;
}

/**
 * 提取一段原始 Markdown 中的所有可验证超链接（跳过围栏代码块与行内代码），用于统计与单测核验。
 */
function extractLinksFromMarkdown(rawMarkdown) {
  const links = [];
  const raw = String(rawMarkdown || '');
  if (!raw || (raw.indexOf('[') === -1 && !BARE_URL_QUICK_TEST_RE.test(raw))) return links;
  const src = raw.indexOf('\r') !== -1 ? raw.replace(/\r\n/g, '\n') : raw;
  const lines = src.split('\n');
  let inFence = false;
  let fenceChar = '';
  let fenceLen = 0;

  for (const line of lines) {
    if (!inFence) {
      const open = matchFenceOpenLine(line);
      if (open) {
        inFence = true;
        fenceChar = open.fenceChar;
        fenceLen = open.fenceLen;
        continue;
      }
    } else if (isFenceCloseLine(line, fenceChar, fenceLen)) {
      inFence = false;
      fenceChar = '';
      fenceLen = 0;
      continue;
    }
    if (inFence) continue;
    // 移除行内代码后再扫描链接
    const withoutInlineCode = line.replace(/(`+)[\s\S]*?\1/g, ' ');
    const afterMd = parseMarkdownLinksInSegment(withoutInlineCode, ({ isImage, label, url }) => {
      const safe = sanitizeHrefForHtml(url);
      if (safe && !isImage) {
        links.push({ kind: 'markdown', label, url: safe });
      }
      return ' ';
    });
    const bareRe = new RegExp(BARE_URL_PATTERN.source, 'gi');
    let m;
    while ((m = bareRe.exec(afterMd)) !== null) {
      const { url } = trimBareUrlCandidate(m[0]);
      const safe = sanitizeHrefForHtml(url);
      if (safe) {
        links.push({ kind: 'bare', label: url, url: safe });
      }
    }
  }
  return links;
}

/**
 * 将完整 Markdown 正文渲染为干净的自包含 HTML 片段（保护围栏代码块、表格、列表、引用与超链接）。
 */
function renderMarkdownToHtml(rawMarkdown) {
  const raw = String(rawMarkdown || '');
  if (!raw) return '';
  const src = raw.indexOf('\r') !== -1 ? raw.replace(/\r\n/g, '\n') : raw;
  const lines = src.split('\n');
  const out = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // 围栏代码块（支持任意长度反引号/波浪线嵌套围栏）
    const fenceOpen = matchFenceOpenLine(line);
    if (fenceOpen) {
      const { lang, fenceChar, fenceLen } = fenceOpen;
      const codeLines = [];
      i += 1;
      while (i < lines.length) {
        if (isFenceCloseLine(lines[i], fenceChar, fenceLen)) {
          i += 1;
          break;
        }
        codeLines.push(lines[i]);
        i += 1;
      }
      const langBadge = lang ? `<div class="ag-exp-code-lang">${escapeHtml(lang)}</div>` : '';
      out.push(
        `<div class="ag-exp-code-wrap">${langBadge}<pre class="ag-exp-pre"><code class="ag-exp-code">${escapeHtml(codeLines.join('\n'))}</code></pre></div>`
      );
      continue;
    }

    // 空行
    if (!line.trim()) {
      i += 1;
      continue;
    }

    // 分隔线
    if (/^\s*(?:---+|\*\*\*+|___+)\s*$/.test(line)) {
      out.push('<hr class="ag-exp-hr">');
      i += 1;
      continue;
    }

    // 标题
    const headingMatch = line.match(/^\s*(#{1,6})\s+(.*)$/);
    if (headingMatch) {
      const level = Math.min(6, Math.max(1, headingMatch[1].length));
      out.push(`<h${level} class="ag-exp-h ag-exp-h${level}">${renderInlineMarkdownToHtml(headingMatch[2])}</h${level}>`);
      i += 1;
      continue;
    }

    // 引用块
    if (/^\s*>\s?/.test(line)) {
      const qLines = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        qLines.push(lines[i].replace(/^\s*>\s?/, ''));
        i += 1;
      }
      out.push(`<blockquote class="ag-exp-quote">${renderMarkdownToHtml(qLines.join('\n'))}</blockquote>`);
      continue;
    }

    // 简易 GFM 表格（表头行 + 分隔行）
    if (
      line.includes('|')
      && i + 1 < lines.length
      && /^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(lines[i + 1])
    ) {
      const splitCells = (row) => row.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
      const headers = splitCells(line);
      i += 2;
      const bodyRows = [];
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) {
        bodyRows.push(splitCells(lines[i]));
        i += 1;
      }
      const thead = `<thead><tr>${headers.map((h) => `<th>${renderInlineMarkdownToHtml(h)}</th>`).join('')}</tr></thead>`;
      const tbody = `<tbody>${bodyRows.map((r) => `<tr>${r.map((c) => `<td>${renderInlineMarkdownToHtml(c)}</td>`).join('')}</tr>`).join('')}</tbody>`;
      out.push(`<div class="ag-exp-table-wrap"><table class="ag-exp-table">${thead}${tbody}</table></div>`);
      continue;
    }

    // 无序列表
    if (/^\s*[-*+]\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
        items.push(`<li>${renderInlineMarkdownToHtml(lines[i].replace(/^\s*[-*+]\s+/, ''))}</li>`);
        i += 1;
      }
      out.push(`<ul class="ag-exp-list">${items.join('')}</ul>`);
      continue;
    }

    // 有序列表
    if (/^\s*\d+\.\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(`<li>${renderInlineMarkdownToHtml(lines[i].replace(/^\s*\d+\.\s+/, ''))}</li>`);
        i += 1;
      }
      out.push(`<ol class="ag-exp-list">${items.join('')}</ol>`);
      continue;
    }

    // 普通段落（合并相邻非结构行）
    const paraLines = [line];
    i += 1;
    while (
      i < lines.length
      && lines[i].trim()
      && !/^\s*(?:`{3,}|~{3,}|#{1,6}\s+|>\s?|[-*+]\s+|\d+\.\s+|---+|\*\*\*+|___+)/.test(lines[i])
    ) {
      paraLines.push(lines[i]);
      i += 1;
    }
    out.push(`<p class="ag-exp-p">${paraLines.map((pl) => renderInlineMarkdownToHtml(pl)).join('<br>')}</p>`);
  }

  return out.join('\n');
}

/**
 * 清洗用户消息并提取附件 / 图片引用（仅保留文件名与原始路径，不嵌入二进制）。
 */
function extractUserMessageAndAttachments(step) {
  const raw = typeof step?.content === 'string' ? step.content : '';
  const attachments = [];
  const seenPaths = new Set();
  const pushAttachment = (name, filePath, kind = 'file') => {
    const cleanPath = String(filePath || '').trim();
    const cleanName = String(name || (cleanPath ? path.basename(cleanPath.replace(/\\/g, '/')) : '')).trim();
    if (!cleanName && !cleanPath) return;
    const key = `${cleanName}|${cleanPath}`.toLowerCase();
    if (seenPaths.has(key)) return;
    seenPaths.add(key);
    attachments.push({ name: cleanName || 'attachment', path: cleanPath, kind });
  };

  // 结构化附件字段（如存在）
  for (const field of ['attachments', 'media', 'files', 'images']) {
    if (Array.isArray(step?.[field])) {
      for (const item of step[field]) {
        if (!item) continue;
        if (typeof item === 'string') {
          pushAttachment(path.basename(item.replace(/\\/g, '/')), item, /\.(?:png|jpe?g|webp|gif|svg|bmp)$/i.test(item) ? 'image' : 'file');
        } else if (typeof item === 'object') {
          const p = item.path || item.uri || item.filePath || item.url || '';
          const n = item.name || item.fileName || item.filename || (p ? path.basename(String(p).replace(/\\/g, '/')) : '');
          const kind = String(item.mimeType || item.type || '').startsWith('image') || /\.(?:png|jpe?g|webp|gif|svg|bmp)$/i.test(n || p)
            ? 'image'
            : 'file';
          pushAttachment(n, p, kind);
        }
      }
    }
  }

  // 解析 <ADDITIONAL_METADATA> 中附加的文件/图片路径（不把大段元数据混入用户正文）
  const metaMatch = raw.match(/<ADDITIONAL_METADATA>([\s\S]*?)<\/ADDITIONAL_METADATA>/);
  if (metaMatch) {
    const metaText = metaMatch[1];
    const pathMatches = metaText.matchAll(/(?:^|\n)\s*([A-Za-z]:\\[^\r\n]+|\/(?:Users|home|tmp|var|opt|mnt)[^\r\n]+)/g);
    for (const m of pathMatches) {
      const p = m[1].trim();
      if (p) {
        const isImg = /\.(?:png|jpe?g|webp|gif|svg|bmp|mp4|mov|webm|pdf)$/i.test(p);
        pushAttachment(path.basename(p.replace(/\\/g, '/')), p, isImg ? 'image' : 'file');
      }
    }
  }

  const reqMatch = raw.match(/<USER_REQUEST>([\s\S]*?)<\/USER_REQUEST>/);
  let body = reqMatch ? reqMatch[1].trim() : raw.trim();

  // 替换可能混入的超长 data:image/...;base64,... 字符串，避免导出的文件塞入巨型二进制
  body = body.replace(/data:image\/([a-zA-Z0-9.+-]+);base64,[A-Za-z0-9+/=\s]{120,}/g, (_m, subtype) => {
    pushAttachment(`inline-image.${subtype || 'png'}`, '', 'image');
    return `[内联图片已省略二进制: inline-image.${subtype || 'png'}]`;
  });

  // 检测正文里显式引用的本地图片路径（仅做附注，保留正文原样）
  const imgPathRe = /(?:[A-Za-z]:\\[^\s"'<>|]+?\.(?:png|jpe?g|webp|gif|bmp)|file:\/\/\/[^\s<>)]+?\.(?:png|jpe?g|webp|gif|bmp))/gi;
  let im;
  while ((im = imgPathRe.exec(body)) !== null) {
    const p = im[0];
    const fileInfo = formatReadableFileUri(p);
    const cleanP = fileInfo ? fileInfo.localPath : p;
    pushAttachment(path.basename(cleanP.replace(/\\/g, '/')), cleanP, 'image');
  }

  return { text: body, attachments };
}

/**
 * 异步解析 transcript.jsonl 为按轮次组织的完整导出数据结构（游标逐行扫描，避免大文件创建巨型行数组）。
 */
async function parseTranscriptForExportAsync(transcriptFilePath, options = {}) {
  const fspImpl = options.fsp || fsp;
  const rawText = await fspImpl.readFile(transcriptFilePath, 'utf8');
  const steps = [];
  const totalLen = rawText.length;
  let pos = 0;
  let lineCount = 0;

  while (pos < totalLen) {
    let nlIdx = rawText.indexOf('\n', pos);
    if (nlIdx === -1) nlIdx = totalLen;
    let endIdx = nlIdx;
    if (endIdx > pos && rawText.charCodeAt(endIdx - 1) === 0x0d) {
      endIdx -= 1;
    }
    if (endIdx > pos) {
      const line = rawText.slice(pos, endIdx).trim();
      if (line) {
        try {
          steps.push(JSON.parse(line));
        } catch { }
      }
    }
    pos = nlIdx + 1;
    lineCount += 1;
    if (lineCount % 500 === 0) {
      await new Promise((resolve) => setImmediate(resolve));
    }
  }

  return buildStructuredTurnsFromSteps(steps, options);
}

function buildStructuredTurnsFromSteps(steps, options = {}) {
  const turns = [];
  let currentTurn = null;

  for (let i = 0; i < steps.length; i += 1) {
    const step = steps[i];
    if (!step || typeof step !== 'object') continue;

    if (step.type === 'USER_INPUT') {
      const contentStr = String(step.content || '');
      if (/^Error: The stream was interrupted/i.test(contentStr.trim())) continue;
      const extracted = extractUserMessageAndAttachments(step);
      if (!extracted.text && extracted.attachments.length === 0) continue;
      currentTurn = {
        turnNumber: turns.length + 1,
        stepIndexStart: step.step_index ?? i,
        stepIndexEnd: step.step_index ?? i,
        createdAt: step.created_at || null,
        userText: extracted.text,
        attachments: extracted.attachments,
        assistantParts: [],
        thinkingParts: [],
        toolEvents: [],
        errors: [],
        models: []
      };
      turns.push(currentTurn);
      continue;
    }

    if (!currentTurn) {
      // 孤立的前置助手/工具步骤归入第 1 轮兜底
      currentTurn = {
        turnNumber: 1,
        stepIndexStart: step.step_index ?? i,
        stepIndexEnd: step.step_index ?? i,
        createdAt: step.created_at || null,
        userText: '',
        attachments: [],
        assistantParts: [],
        thinkingParts: [],
        toolEvents: [],
        errors: [],
        models: []
      };
      turns.push(currentTurn);
    }

    if (Number.isFinite(Number(step.step_index))) {
      currentTurn.stepIndexEnd = Number(step.step_index);
    }

    if (step.type === 'PLANNER_RESPONSE') {
      if (step.model && !currentTurn.models.includes(step.model)) {
        currentTurn.models.push(step.model);
      }
      if (typeof step.thinking === 'string' && step.thinking.trim()) {
        currentTurn.thinkingParts.push({
          stepIndex: step.step_index ?? i,
          createdAt: step.created_at || null,
          text: step.thinking.trim()
        });
      }
      if (typeof step.content === 'string' && step.content.trim()) {
        currentTurn.assistantParts.push({
          stepIndex: step.step_index ?? i,
          createdAt: step.created_at || null,
          model: step.model || '',
          markdown: step.content
        });
      }
      if (Array.isArray(step.tool_calls) && step.tool_calls.length > 0) {
        for (const call of step.tool_calls) {
          currentTurn.toolEvents.push({
            kind: 'call',
            stepIndex: step.step_index ?? i,
            createdAt: step.created_at || null,
            name: String(call?.name || 'tool'),
            args: call?.args ?? {}
          });
        }
      }
    } else if (step.type === 'GENERIC') {
      const contentStr = typeof step.content === 'string' ? step.content : '';
      if (contentStr.trim()) {
        // 截断超长工具输出中的 base64 图片避免文件膨胀
        const safeOut = contentStr.replace(/data:image\/([a-zA-Z0-9.+-]+);base64,[A-Za-z0-9+/=\s]{120,}/g, '[内联图片二进制已省略]');
        currentTurn.toolEvents.push({
          kind: 'result',
          stepIndex: step.step_index ?? i,
          createdAt: step.created_at || null,
          output: safeOut
        });
      }
    } else if (step.type === 'ERROR_MESSAGE') {
      const msg = typeof step.content === 'string' ? step.content.trim() : '';
      if (msg) {
        currentTurn.errors.push({
          stepIndex: step.step_index ?? i,
          createdAt: step.created_at || null,
          message: msg
        });
      }
    }
  }

  const firstPromptLine = (turns.find((t) => t.userText)?.userText || '').split(/\r?\n/)[0].trim();
  const inferredTitle = String(options.sessionTitle || '').trim() || firstPromptLine.slice(0, 60) || 'Antigravity 会话';

  return {
    title: inferredTitle,
    totalTurns: turns.length,
    totalSteps: steps.length,
    turns
  };
}

function sliceTurnsByRange(turns, maxTurn) {
  const list = Array.isArray(turns) ? turns : [];
  const n = Number(maxTurn);
  if (!Number.isFinite(n) || n <= 0 || n >= list.length) {
    return list;
  }
  return list.slice(0, Math.floor(n));
}

function formatExportTimestamp(isoStr) {
  if (!isoStr) return '';
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return String(isoStr);
  const pad = (v) => String(v).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function normalizeMarkdownBlockSpacing(text) {
  const s = String(text || '');
  return s.indexOf('\n\n\n') === -1 ? s : s.replace(/\n{3,}/g, '\n\n');
}

/**
 * 生成保真 Markdown 导出文本（分块构建 + 嵌套围栏自动升阶，适配数千轮超长会话）。
 */
function renderTranscriptMarkdown(parsed, options = {}) {
  const includeUser = options.includeUser !== false;
  const includeAssistant = options.includeAssistant !== false;
  const includeThinking = options.includeThinking === true;
  const includeTools = options.includeTools === true;
  const includeBranding = options.includeBranding !== false;
  const userLabel = normalizeRoleLabel(options.userLabel, '用户');
  const assistantLabel = normalizeRoleLabel(options.assistantLabel, '助手');
  const selectedTurns = sliceTurnsByRange(parsed.turns, options.maxTurn);
  const conversationId = String(options.conversationId || '').trim();
  const exportedAt = formatExportTimestamp(options.exportedAt || new Date().toISOString());

  const blocks = [];
  const headerLines = [];
  headerLines.push(`# ${parsed.title || 'Antigravity 会话'}`);
  headerLines.push('');
  if (conversationId) headerLines.push(`- **会话 ID**: \`${conversationId}\``);
  headerLines.push(`- **导出时间**: ${exportedAt}`);
  headerLines.push(`- **轮次范围**: 第 1 – ${selectedTurns.length} 轮 / 共 ${parsed.totalTurns} 轮`);
  headerLines.push('');
  headerLines.push('---');
  blocks.push(headerLines.join('\n'));

  for (let tIdx = 0; tIdx < selectedTurns.length; tIdx += 1) {
    const turn = selectedTurns[tIdx];
    const timeLabel = formatExportTimestamp(turn.createdAt);
    const metaPieces = [`第 ${turn.turnNumber} 轮`];
    if (timeLabel) metaPieces.push(timeLabel);
    if (turn.models.length > 0) metaPieces.push(turn.models.join(', '));
    blocks.push(`## ${metaPieces.join(' · ')}`);

    if (includeUser && (turn.userText || turn.attachments.length > 0)) {
      blocks.push(`### ${userLabel}`);
      if (turn.userText) {
        blocks.push(normalizeMarkdownBlockSpacing(closeUnbalancedMarkdownFences(turn.userText)).trimEnd());
      }
      if (turn.attachments.length > 0) {
        const attLines = ['**附件与图片引用**'];
        for (const att of turn.attachments) {
          const pathDisplay = att.path ? ` \`${att.path}\`` : '';
          attLines.push(`- [${att.kind === 'image' ? '图片' : '附件'}] ${att.name}${pathDisplay}`);
        }
        blocks.push(attLines.join('\n'));
      }
    }

    if (includeThinking && turn.thinkingParts.length > 0) {
      const thinkBlocks = [];
      for (const th of turn.thinkingParts) {
        thinkBlocks.push(normalizeMarkdownBlockSpacing(closeUnbalancedMarkdownFences(th.text)).trimEnd());
      }
      blocks.push(`<details>\n<summary>思考过程 (${turn.thinkingParts.length})</summary>\n\n${thinkBlocks.join('\n\n')}\n\n</details>`);
    }

    if (includeTools && turn.toolEvents.length > 0) {
      const toolBlocks = [];
      for (const ev of turn.toolEvents) {
        if (ev.kind === 'call') {
          const argsStr = typeof ev.args === 'string' ? ev.args : JSON.stringify(ev.args || {}, null, 2);
          if (argsStr && argsStr !== '{}') {
            toolBlocks.push(`- **调用工具**: \`${ev.name}\`\n${wrapMarkdownCodeFence(argsStr, 'json')}`);
          } else {
            toolBlocks.push(`- **调用工具**: \`${ev.name}\``);
          }
        } else {
          const outText = String(ev.output || '').slice(0, 8000);
          toolBlocks.push(`- **工具输出**:\n${wrapMarkdownCodeFence(outText, 'text')}`);
        }
      }
      blocks.push(`<details>\n<summary>工具调用与输出 (${turn.toolEvents.length})</summary>\n\n${toolBlocks.join('\n\n')}\n\n</details>`);
    }

    if (includeAssistant && turn.assistantParts.length > 0) {
      blocks.push(`### ${assistantLabel}`);
      for (const part of turn.assistantParts) {
        blocks.push(normalizeMarkdownBlockSpacing(closeUnbalancedMarkdownFences(part.markdown)).trimEnd());
      }
    }

    if (turn.errors.length > 0) {
      blocks.push('### 错误信息');
      for (const err of turn.errors) {
        blocks.push(`> ${err.message.replace(/\n/g, '\n> ')}`);
      }
    }

    blocks.push('---');
  }

  if (includeBranding) {
    const verSuffix = CACHED_PROJECT_VERSION ? ` v${CACHED_PROJECT_VERSION}` : '';
    blocks.push(`> Exported with [${PROJECT_BRAND_NAME}${verSuffix}](${PROJECT_BRAND_URL})`);
  }

  const lastBlockIdx = blocks.length - 1;
  if (lastBlockIdx >= 0) {
    blocks[lastBlockIdx] = `${blocks[lastBlockIdx].trimEnd()}\n`;
  }
  return blocks.join('\n\n');
}

/**
 * 生成单文件自包含深浅自适应 HTML / PDF 打印出版模板。
 */
function renderTranscriptHtml(parsed, options = {}) {
  const includeUser = options.includeUser !== false;
  const includeAssistant = options.includeAssistant !== false;
  const includeThinking = options.includeThinking === true;
  const includeTools = options.includeTools === true;
  const includeBranding = options.includeBranding !== false;
  const printMode = options.printMode === true;
  const accentColor = normalizeExportAccentColor(options.accentColor);
  const fontSizePt = normalizeExportFontSizePt(options.fontSizePt);
  const userLabel = normalizeRoleLabel(options.userLabel, '用户');
  const assistantLabel = normalizeRoleLabel(options.assistantLabel, '助手');
  const pluginVersion = String(options.pluginVersion || CACHED_PROJECT_VERSION || '').trim();
  const selectedTurns = sliceTurnsByRange(parsed.turns, options.maxTurn);
  const conversationId = String(options.conversationId || '').trim();
  const shortCid = conversationId ? conversationId.slice(0, 12) : '';
  const exportedAt = formatExportTimestamp(options.exportedAt || new Date().toISOString());
  const titleText = parsed.title || 'Antigravity 会话';
  const detailsOpenAttr = printMode ? ' open' : '';

  const htmlParts = [];
  const escapedUserLabel = escapeHtml(userLabel);
  const escapedAssistantLabel = escapeHtml(assistantLabel);

  const brandBadgeHtml = includeBranding
    ? `<a class="ag-exp-brand-pill" href="${PROJECT_BRAND_URL}" target="_blank" rel="noopener noreferrer">
        <svg class="ag-exp-brand-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="9"></circle>
          <path d="M12 7v5l3 2"></path>
        </svg>
        <span>${escapeHtml(PROJECT_BRAND_NAME)}</span>${pluginVersion ? `<span class="ag-exp-brand-ver">v${escapeHtml(pluginVersion)}</span>` : ''}
      </a>`
    : '';

  const brandFooterHtml = includeBranding
    ? `<footer class="ag-exp-footer">
        <div class="ag-exp-footer-line">
          <span>Exported with</span>
          <a class="ag-exp-link" href="${PROJECT_BRAND_URL}" target="_blank" rel="noopener noreferrer">${escapeHtml(PROJECT_BRAND_NAME)}${pluginVersion ? ` v${escapeHtml(pluginVersion)}` : ''}</a>
          <span class="ag-exp-footer-dot">·</span>
          <span>${selectedTurns.length} / ${parsed.totalTurns} 轮对话</span>
          <span class="ag-exp-footer-dot">·</span>
          <span>${escapeHtml(exportedAt)}</span>
        </div>
      </footer>`
    : '';

  const htmlAttrs = printMode ? ' lang="zh-CN" data-theme="light" data-print-mode="true"' : ' lang="zh-CN"';
  const bodyFontSizeCss = printMode ? `${fontSizePt}pt` : `${Math.round(fontSizePt * 1.333 * 10) / 10}px`;

  htmlParts.push(`<!DOCTYPE html>
<html${htmlAttrs}>
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${escapeHtml(titleText)}</title>
<style>
  @page {
    size: A4;
    margin: 15mm 14mm 17mm 14mm;
  }
  :root {
    --accent: ${accentColor};
    --accent-soft: color-mix(in srgb, var(--accent) 9%, transparent);
    --accent-border: color-mix(in srgb, var(--accent) 26%, transparent);
    --bg: #ffffff;
    --surface: #f7f8fa;
    --card: #ffffff;
    --border: rgba(15, 23, 42, 0.10);
    --text: #18181b;
    --muted: #64748b;
    --user-bg: color-mix(in srgb, var(--accent) 5%, #f8fafc);
    --code-bg: #f4f5f7;
    --code-text: #1e293b;
    --link: var(--accent);
    --file-bg: color-mix(in srgb, var(--accent) 8%, transparent);
    --file-border: color-mix(in srgb, var(--accent) 24%, transparent);
    --fold-bg: #f8fafc;
    --guide-line: color-mix(in srgb, var(--accent) 28%, rgba(15, 23, 42, 0.14));
  }
  @media (prefers-color-scheme: dark) {
    :root:not([data-theme="light"]) {
      --bg: #111215;
      --surface: #181a1f;
      --card: #1b1d23;
      --border: rgba(255, 255, 255, 0.10);
      --text: #eceef2;
      --muted: #94a3b8;
      --user-bg: color-mix(in srgb, var(--accent) 10%, #1d2028);
      --code-bg: #12141a;
      --code-text: #e2e8f0;
      --link: color-mix(in srgb, var(--accent) 72%, #ffffff);
      --file-bg: color-mix(in srgb, var(--accent) 14%, transparent);
      --file-border: color-mix(in srgb, var(--accent) 32%, transparent);
      --fold-bg: #16181e;
      --guide-line: color-mix(in srgb, var(--accent) 34%, rgba(255, 255, 255, 0.14));
    }
  }
  :root[data-theme="dark"] {
    --bg: #111215;
    --surface: #181a1f;
    --card: #1b1d23;
    --border: rgba(255, 255, 255, 0.10);
    --text: #eceef2;
    --muted: #94a3b8;
    --user-bg: color-mix(in srgb, var(--accent) 10%, #1d2028);
    --code-bg: #12141a;
    --code-text: #e2e8f0;
    --link: color-mix(in srgb, var(--accent) 72%, #ffffff);
    --file-bg: color-mix(in srgb, var(--accent) 14%, transparent);
    --file-border: color-mix(in srgb, var(--accent) 32%, transparent);
    --fold-bg: #16181e;
    --guide-line: color-mix(in srgb, var(--accent) 34%, rgba(255, 255, 255, 0.14));
  }
  * { box-sizing: border-box; }
  html, body {
    print-color-adjust: exact;
    -webkit-print-color-adjust: exact;
  }
  body {
    margin: 0;
    background: var(--bg);
    color: var(--text);
    font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei UI", "Segoe UI", system-ui, sans-serif;
    font-size: ${bodyFontSizeCss};
    line-height: 1.68;
    -webkit-font-smoothing: antialiased;
  }
  .ag-exp-page { max-width: 880px; margin: 0 auto; padding: 28px 22px 56px; }
  .ag-exp-top {
    position: relative;
    display: flex; align-items: flex-start; justify-content: space-between; gap: 16px;
    padding: 18px 20px 18px 22px;
    border: 1px solid var(--border);
    border-left: 4px solid var(--accent);
    border-radius: 14px;
    background: var(--surface);
    margin-bottom: 22px;
  }
  .ag-exp-top-main { min-width: 0; flex: 1 1 auto; }
  .ag-exp-top-actions { display: flex; flex-direction: column; align-items: flex-end; gap: 8px; flex-shrink: 0; }
  .ag-exp-title { margin: 0 0 8px; font-size: 1.5em; line-height: 1.3; font-weight: 700; letter-spacing: -0.01em; word-break: break-word; }
  .ag-exp-meta { display: flex; flex-wrap: wrap; gap: 6px 14px; font-size: 0.84em; color: var(--muted); }
  .ag-exp-meta code { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 0.94em; }
  .ag-exp-brand-pill {
    display: inline-flex; align-items: center; gap: 5px;
    padding: 4px 10px; border-radius: 999px;
    border: 1px solid var(--accent-border);
    background: var(--accent-soft);
    color: var(--link);
    font-size: 11.5px; font-weight: 600; text-decoration: none; white-space: nowrap;
  }
  .ag-exp-brand-ico { width: 13px; height: 13px; flex-shrink: 0; }
  .ag-exp-brand-ver { opacity: 0.78; font-weight: 500; font-size: 10.5px; }
  .ag-exp-theme-btn {
    border: 1px solid var(--border); background: var(--card); color: var(--text);
    border-radius: 8px; padding: 5px 11px; font-size: 12px; cursor: pointer; flex-shrink: 0;
  }
  .ag-exp-turn {
    background: var(--card); border: 1px solid var(--border); border-radius: 14px;
    padding: 16px 20px; margin-bottom: 16px;
  }
  .ag-exp-turn-hdr {
    display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px;
    padding-bottom: 10px; margin-bottom: 14px; border-bottom: 1px solid var(--border);
    font-size: 0.84em; color: var(--muted);
    break-after: avoid; page-break-after: avoid;
  }
  .ag-exp-turn-num { font-weight: 700; color: var(--text); }
  .ag-exp-turn-model {
    margin-left: auto; padding: 2px 9px; border-radius: 999px;
    background: var(--surface); border: 1px solid var(--border); font-size: 0.92em;
  }
  .ag-exp-msg { margin-bottom: 14px; }
  .ag-exp-msg:last-child { margin-bottom: 0; }
  .ag-exp-msg.is-user {
    background: var(--user-bg);
    border: 1px solid var(--accent-border);
    border-left: 3px solid var(--accent);
    border-radius: 10px;
    padding: 12px 14px;
  }
  .ag-exp-msg.is-assistant .ag-exp-body {
    border-left: 2px solid var(--guide-line);
    padding-left: 14px;
  }
  .ag-exp-role {
    display: inline-flex; align-items: center; gap: 6px;
    font-size: 0.8em; font-weight: 700; letter-spacing: 0.02em; color: var(--muted);
    margin-bottom: 7px;
    break-after: avoid; page-break-after: avoid;
  }
  .ag-exp-role-dot {
    width: 7px; height: 7px; border-radius: 50%; background: var(--muted); display: inline-block;
  }
  .ag-exp-role.is-user { color: var(--link); }
  .ag-exp-role.is-user .ag-exp-role-dot { background: var(--accent); }
  .ag-exp-role.is-assistant .ag-exp-role-dot { background: color-mix(in srgb, var(--accent) 55%, var(--muted)); }
  .ag-exp-p { margin: 0 0 10px; overflow-wrap: anywhere; }
  .ag-exp-p:last-child { margin-bottom: 0; }
  .ag-exp-h { margin: 15px 0 8px; line-height: 1.35; break-after: avoid; page-break-after: avoid; }
  .ag-exp-h1 { font-size: 1.32em; } .ag-exp-h2 { font-size: 1.16em; } .ag-exp-h3 { font-size: 1.04em; }
  .ag-exp-list { margin: 6px 0 12px; padding-left: 22px; }
  .ag-exp-list li { margin: 4px 0; overflow-wrap: anywhere; }
  .ag-exp-quote {
    margin: 10px 0; padding: 8px 14px; border-left: 3px solid var(--accent);
    background: var(--surface); border-radius: 0 8px 8px 0;
  }
  .ag-exp-hr { border: 0; border-top: 1px solid var(--border); margin: 14px 0; }
  .ag-exp-inline-code {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 0.88em; padding: 1px 5px; border-radius: 5px;
    background: var(--code-bg); color: var(--code-text); border: 1px solid var(--border);
  }
  .ag-exp-code-wrap {
    margin: 10px 0; border-radius: 10px; overflow: hidden;
    border: 1px solid var(--border); background: var(--code-bg);
  }
  .ag-exp-code-lang {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 0.78em; color: var(--muted); padding: 4px 12px; border-bottom: 1px solid var(--border);
    break-after: avoid; page-break-after: avoid;
  }
  .ag-exp-pre { margin: 0; padding: 11px 13px; overflow-x: auto; font-size: 0.86em; line-height: 1.55; }
  .ag-exp-code { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; color: var(--code-text); white-space: pre-wrap; word-break: break-word; }
  .ag-exp-link { color: var(--link); text-decoration: underline; text-underline-offset: 2px; word-break: break-all; }
  .ag-exp-file-ref { display: inline-flex; flex-wrap: wrap; align-items: baseline; gap: 5px; }
  .ag-exp-file-hint {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 0.78em; color: var(--muted); background: var(--file-bg); border: 1px solid var(--file-border);
    border-radius: 5px; padding: 0 5px; word-break: break-all;
  }
  .ag-exp-attachments { margin-top: 10px; display: flex; flex-direction: column; gap: 6px; break-inside: avoid; }
  .ag-exp-att-item {
    display: flex; flex-wrap: wrap; align-items: center; gap: 8px;
    font-size: 0.84em; padding: 6px 10px; border-radius: 8px; background: var(--card); border: 1px solid var(--border);
  }
  .ag-exp-att-tag {
    font-size: 0.86em; padding: 1px 6px; border-radius: 999px; background: var(--file-bg); color: var(--link); font-weight: 600;
  }
  .ag-exp-att-path { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; color: var(--muted); word-break: break-all; }
  .ag-exp-fold {
    margin: 10px 0 14px; border: 1px solid var(--border); border-radius: 10px; background: var(--fold-bg);
  }
  .ag-exp-fold > summary {
    cursor: pointer; padding: 8px 12px; font-size: 0.86em; font-weight: 600; color: var(--muted); user-select: none;
    break-after: avoid; page-break-after: avoid;
  }
  .ag-exp-fold-body { padding: 8px 14px 12px; border-top: 1px solid var(--border); font-size: 0.92em; }
  .ag-exp-tool-item { margin-bottom: 10px; }
  .ag-exp-tool-item:last-child { margin-bottom: 0; }
  .ag-exp-tool-name { font-size: 0.86em; font-weight: 600; color: var(--muted); margin-bottom: 4px; }
  .ag-exp-table-wrap { overflow-x: auto; margin: 10px 0; break-inside: avoid; }
  .ag-exp-table { border-collapse: collapse; width: 100%; font-size: 0.9em; }
  .ag-exp-table th, .ag-exp-table td { border: 1px solid var(--border); padding: 6px 10px; text-align: left; }
  .ag-exp-table th { background: var(--surface); font-weight: 600; }
  .ag-exp-err { margin: 0; padding: 10px 12px; border-radius: 8px; background: rgba(239, 68, 68, 0.1); color: #ef4444; overflow-x: auto; font-size: 0.86em; }
  .ag-exp-footer {
    margin-top: 24px; padding-top: 14px; border-top: 1px solid var(--border);
    text-align: center; font-size: 0.8em; color: var(--muted);
    break-inside: avoid; page-break-inside: avoid;
  }
  .ag-exp-footer-line { display: inline-flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 6px; }
  .ag-exp-footer-dot { opacity: 0.55; }
  :root[data-print-mode="true"] .ag-exp-page { max-width: none; padding: 0; }
  :root[data-print-mode="true"] .ag-exp-theme-btn { display: none !important; }
  :root[data-print-mode="true"] .ag-exp-turn { border-radius: 10px; padding: 14px 16px; margin-bottom: 14px; }
  @media print {
    body { background: #ffffff !important; color: #18181b !important; }
    .ag-exp-page { max-width: none; padding: 0; }
    .ag-exp-theme-btn { display: none !important; }
    .ag-exp-top { break-inside: avoid; page-break-inside: avoid; }
    .ag-exp-msg.is-user { break-inside: avoid; page-break-inside: avoid; }
    .ag-exp-pre { overflow-x: visible; }
    .ag-exp-code { white-space: pre-wrap; word-break: break-word; }
  }
</style>
</head>
<body>
  <main class="ag-exp-page">
    <header class="ag-exp-top">
      <div class="ag-exp-top-main">
        <h1 class="ag-exp-title">${escapeHtml(titleText)}</h1>
        <div class="ag-exp-meta">
          ${shortCid ? `<span>会话 ID: <code title="${escapeHtml(conversationId)}">${escapeHtml(shortCid)}</code></span>` : ''}
          <span>导出时间: ${escapeHtml(exportedAt)}</span>
          <span>轮次范围: 第 1 – ${selectedTurns.length} 轮 / 共 ${parsed.totalTurns} 轮</span>
        </div>
      </div>
      <div class="ag-exp-top-actions">
        ${brandBadgeHtml}
        ${printMode ? '' : '<button type="button" class="ag-exp-theme-btn" id="ag-exp-theme-toggle">切换深浅主题</button>'}
      </div>
    </header>
`);

  for (let tIdx = 0; tIdx < selectedTurns.length; tIdx += 1) {
    const turn = selectedTurns[tIdx];
    const timeLabel = formatExportTimestamp(turn.createdAt);
    const modelStr = turn.models.length > 0 ? turn.models.join(', ') : '';

    htmlParts.push(`      <article class="ag-exp-turn" id="turn-${turn.turnNumber}">
        <header class="ag-exp-turn-hdr">
          <span class="ag-exp-turn-num">第 ${turn.turnNumber} 轮</span>
          ${timeLabel ? `<span class="ag-exp-turn-meta">${escapeHtml(timeLabel)}</span>` : ''}
          ${modelStr ? `<span class="ag-exp-turn-model">${escapeHtml(modelStr)}</span>` : ''}
        </header>\n`);

    if (includeUser && (turn.userText || turn.attachments.length > 0)) {
      const attHtml = turn.attachments.length > 0
        ? `<div class="ag-exp-attachments">${turn.attachments.map((att) => {
          const pathPart = att.path ? `<span class="ag-exp-att-path">${escapeHtml(att.path)}</span>` : '';
          return `<div class="ag-exp-att-item"><span class="ag-exp-att-tag">${att.kind === 'image' ? '图片' : '附件'}</span><strong>${escapeHtml(att.name)}</strong>${pathPart}</div>`;
        }).join('')}</div>`
        : '';
      const userBodyHtml = turn.userText ? renderMarkdownToHtml(turn.userText) : '';
      htmlParts.push(`        <section class="ag-exp-msg is-user">
          <div class="ag-exp-role is-user"><span class="ag-exp-role-dot"></span>${escapedUserLabel}</div>
          <div class="ag-exp-body">${userBodyHtml}${attHtml}</div>
        </section>\n`);
    }

    if (includeThinking && turn.thinkingParts.length > 0) {
      htmlParts.push(`        <details class="ag-exp-fold is-thinking"${detailsOpenAttr}>
          <summary>思考过程 · ${turn.thinkingParts.length} 段</summary>
          <div class="ag-exp-fold-body">`);
      for (const th of turn.thinkingParts) {
        htmlParts.push(`<div class="ag-exp-think-item">${renderMarkdownToHtml(th.text)}</div>`);
      }
      htmlParts.push(`</div>
        </details>\n`);
    }

    if (includeTools && turn.toolEvents.length > 0) {
      htmlParts.push(`        <details class="ag-exp-fold is-tools"${detailsOpenAttr}>
          <summary>工具调用与输出 · ${turn.toolEvents.length} 项</summary>
          <div class="ag-exp-fold-body">`);
      for (const ev of turn.toolEvents) {
        if (ev.kind === 'call') {
          const argsStr = typeof ev.args === 'string' ? ev.args : JSON.stringify(ev.args || {}, null, 2);
          const argsHtml = argsStr && argsStr !== '{}'
            ? `<pre class="ag-exp-pre"><code class="ag-exp-code">${escapeHtml(argsStr)}</code></pre>`
            : '';
          htmlParts.push(`<div class="ag-exp-tool-item"><div class="ag-exp-tool-name">调用工具 · <code>${escapeHtml(ev.name)}</code></div>${argsHtml}</div>`);
        } else {
          htmlParts.push(`<div class="ag-exp-tool-item"><div class="ag-exp-tool-name">工具输出</div><pre class="ag-exp-pre"><code class="ag-exp-code">${escapeHtml(String(ev.output || '').slice(0, 8000))}</code></pre></div>`);
        }
      }
      htmlParts.push(`</div>
        </details>\n`);
    }

    if (includeAssistant && turn.assistantParts.length > 0) {
      htmlParts.push(`        <section class="ag-exp-msg is-assistant">
          <div class="ag-exp-role is-assistant"><span class="ag-exp-role-dot"></span>${escapedAssistantLabel}</div>
          <div class="ag-exp-body">`);
      for (let pIdx = 0; pIdx < turn.assistantParts.length; pIdx += 1) {
        if (pIdx > 0) htmlParts.push('\n');
        htmlParts.push(renderMarkdownToHtml(turn.assistantParts[pIdx].markdown));
      }
      htmlParts.push(`</div>
        </section>\n`);
    }

    if (turn.errors.length > 0) {
      htmlParts.push('<section class="ag-exp-msg is-error"><div class="ag-exp-role">错误</div>');
      for (const e of turn.errors) {
        htmlParts.push(`<pre class="ag-exp-err">${escapeHtml(e.message)}</pre>`);
      }
      htmlParts.push('</section>\n');
    }

    htmlParts.push('      </article>\n');
  }

  htmlParts.push(`    ${brandFooterHtml}
  </main>
  ${printMode ? '' : `<script>
    (function () {
      var btn = document.getElementById('ag-exp-theme-toggle');
      if (!btn) return;
      btn.addEventListener('click', function () {
        var root = document.documentElement;
        var cur = root.getAttribute('data-theme');
        if (!cur) {
          var preferDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
          root.setAttribute('data-theme', preferDark ? 'light' : 'dark');
        } else {
          root.setAttribute('data-theme', cur === 'dark' ? 'light' : 'dark');
        }
      });
    })();
  </script>`}
</body>
</html>
`);

  return htmlParts.join('');
}

/**
 * 读取会话导出元数据（轮次数、默认文件名与源路径，不生成大文本）。
 */
async function getSessionExportMetaAsync(conversationId, options = {}) {
  const cid = String(conversationId || '').trim();
  if (!isValidConversationId(cid)) {
    return { ok: false, error: '无效的会话 ID', code: 'INVALID_SESSION_ID' };
  }
  const located = findTranscriptPath(cid, options);
  if (!located) {
    return { ok: false, error: '未找到该会话的本地原始记录 transcript.jsonl', code: 'TRANSCRIPT_NOT_FOUND' };
  }
  const parsed = await parseTranscriptForExportAsync(located.transcriptPath, options);
  const title = parsed.title;
  const nowDate = new Date();
  return {
    ok: true,
    conversationId: cid,
    title,
    totalTurns: parsed.totalTurns,
    totalSteps: parsed.totalSteps,
    transcriptPath: located.transcriptPath,
    defaultMarkdownFilename: sanitizeExportFilename(title, nowDate, 'md'),
    defaultHtmlFilename: sanitizeExportFilename(title, nowDate, 'html'),
    defaultPdfFilename: sanitizeExportFilename(title, nowDate, 'pdf')
  };
}

/**
 * 异步导出指定会话为 Markdown、单文件 HTML 或 PDF，可选通过保存对话框或指定路径写入磁盘。
 */
async function exportSessionTranscriptAsync(payload = {}, options = {}) {
  const startedAt = Date.now();
  const cid = String(payload.conversationId || payload.sessionId || '').trim();
  if (!isValidConversationId(cid)) {
    return { ok: false, error: '无效的会话 ID', code: 'INVALID_SESSION_ID' };
  }
  const located = findTranscriptPath(cid, options);
  if (!located) {
    return { ok: false, error: '未找到该会话的本地原始记录 transcript.jsonl', code: 'TRANSCRIPT_NOT_FOUND' };
  }

  const format = normalizeExportFormat(payload.format);
  const parsed = await parseTranscriptForExportAsync(located.transcriptPath, {
    ...options,
    sessionTitle: payload.sessionTitle || options.sessionTitle
  });
  if (parsed.totalTurns === 0) {
    return { ok: false, error: '该会话暂无可导出的对话轮次', code: 'EMPTY_SESSION' };
  }

  const renderOpts = {
    conversationId: cid,
    includeUser: payload.includeUser !== false,
    includeAssistant: payload.includeAssistant !== false,
    includeThinking: payload.includeThinking === true,
    includeTools: payload.includeTools === true,
    includeBranding: payload.includeBranding !== false,
    accentColor: payload.accentColor || options.accentColor || DEFAULT_EXPORT_ACCENT,
    userLabel: payload.userLabel || '',
    assistantLabel: payload.assistantLabel || '',
    fontSizePt: payload.fontSizePt,
    pluginVersion: payload.pluginVersion || options.pluginVersion || CACHED_PROJECT_VERSION,
    maxTurn: payload.maxTurn ? Number(payload.maxTurn) : null,
    exportedAt: payload.exportedAt || new Date().toISOString()
  };

  const suggestedFilename = sanitizeExportFilename(parsed.title, new Date(), format);
  const exportedTurns = sliceTurnsByRange(parsed.turns, renderOpts.maxTurn).length;

  // PDF 专用分支：支持主进程 Electron 离屏 printToPDF 落盘，以及免改盘 live-host 返回打印版 HTML
  if (format === 'pdf') {
    const printHtml = renderTranscriptHtml(parsed, { ...renderOpts, printMode: true });
    let savedPath = '';
    let canceled = false;

    if (typeof options.renderPdfBuffer === 'function') {
      let targetPath = '';
      if (typeof options.showSaveDialog === 'function') {
        const defaultDir = options.defaultDir || path.join(os.homedir(), 'Downloads');
        const dialogRes = await options.showSaveDialog({
          defaultPath: path.join(defaultDir, suggestedFilename),
          suggestedFilename,
          format: 'pdf'
        });
        if (dialogRes?.canceled || !dialogRes?.filePath) {
          canceled = true;
        } else {
          targetPath = sanitizeExportOutputPath(dialogRes.filePath, { defaultExt: 'pdf' });
        }
      } else if (typeof payload.outputPath === 'string' && payload.outputPath.trim()) {
        targetPath = sanitizeExportOutputPath(payload.outputPath, { defaultExt: 'pdf' });
      }

      if (canceled) {
        return {
          ok: true,
          canceled: true,
          conversationId: cid,
          format: 'pdf',
          suggestedFilename,
          totalTurns: parsed.totalTurns,
          exportedTurns,
          durationMs: Date.now() - startedAt
        };
      }

      const pdfBuffer = await options.renderPdfBuffer({
        html: printHtml,
        title: parsed.title,
        suggestedFilename,
        pageSize: 'A4'
      });
      if (!pdfBuffer || !Buffer.isBuffer(pdfBuffer) || pdfBuffer.length === 0) {
        return { ok: false, error: 'PDF 渲染输出为空', code: 'PDF_RENDER_EMPTY' };
      }
      if (targetPath) {
        savedPath = targetPath;
        await writeExportFileAtomically(savedPath, pdfBuffer, null, options);
      }
      return {
        ok: true,
        canceled: false,
        conversationId: cid,
        title: parsed.title,
        format: 'pdf',
        pdfMode: 'native-pdf',
        suggestedFilename,
        savedPath: savedPath || null,
        byteLength: pdfBuffer.length,
        totalTurns: parsed.totalTurns,
        exportedTurns,
        durationMs: Date.now() - startedAt,
        ...((!savedPath || payload.returnContent === true) ? { pdfBase64: pdfBuffer.toString('base64') } : {})
      };
    }

    // 无主进程离屏 PDF 渲染能力时（如免改盘 live-host），返回完整打印出版 HTML 供客户端一键调用系统打印保存 PDF
    return {
      ok: true,
      canceled: false,
      conversationId: cid,
      title: parsed.title,
      format: 'pdf',
      pdfMode: 'print-html',
      suggestedFilename,
      savedPath: null,
      byteLength: Buffer.byteLength(printHtml, 'utf8'),
      totalTurns: parsed.totalTurns,
      exportedTurns,
      durationMs: Date.now() - startedAt,
      printHtml,
      content: printHtml
    };
  }

  const content = format === 'html'
    ? renderTranscriptHtml(parsed, renderOpts)
    : renderTranscriptMarkdown(parsed, renderOpts);

  let savedPath = '';
  let canceled = false;

  if (typeof options.showSaveDialog === 'function') {
    const defaultDir = options.defaultDir || path.join(os.homedir(), 'Downloads');
    const dialogRes = await options.showSaveDialog({
      defaultPath: path.join(defaultDir, suggestedFilename),
      suggestedFilename,
      format
    });
    if (dialogRes?.canceled || !dialogRes?.filePath) {
      canceled = true;
    } else {
      savedPath = sanitizeExportOutputPath(dialogRes.filePath, { defaultExt: format });
      await writeExportFileAtomically(savedPath, content, 'utf8', options);
    }
  } else if (typeof payload.outputPath === 'string' && payload.outputPath.trim()) {
    savedPath = sanitizeExportOutputPath(payload.outputPath, { defaultExt: format });
    await writeExportFileAtomically(savedPath, content, 'utf8', options);
  }

  const durationMs = Date.now() - startedAt;
  if (canceled) {
    return {
      ok: true,
      canceled: true,
      conversationId: cid,
      format,
      suggestedFilename,
      totalTurns: parsed.totalTurns,
      exportedTurns,
      durationMs
    };
  }

  return {
    ok: true,
    canceled: false,
    conversationId: cid,
    title: parsed.title,
    format,
    suggestedFilename,
    savedPath: savedPath || null,
    byteLength: Buffer.byteLength(content, 'utf8'),
    totalTurns: parsed.totalTurns,
    exportedTurns,
    durationMs,
    // 未落盘或调用方明确需要内容时返回正文
    ...(savedPath && payload.returnContent !== true ? {} : { content })
  };
}

module.exports = {
  PROJECT_BRAND_NAME,
  PROJECT_BRAND_URL,
  isValidConversationId,
  normalizeExportFormat,
  normalizeExportAccentColor,
  normalizeExportFontSizePt,
  resolveDefaultAppDataDirs,
  findTranscriptPath,
  isWindowsReservedName,
  truncateUtfSafe,
  sanitizeExportFilename,
  sanitizeExportTargetFilename,
  sanitizeExportOutputPath,
  writeExportFileAtomically,
  formatReadableFileUri,
  trimBareUrlCandidate,
  escapeHtml,
  computeSafeMarkdownFence,
  wrapMarkdownCodeFence,
  closeUnbalancedMarkdownFences,
  extractLinksFromMarkdown,
  renderInlineMarkdownToHtml,
  renderMarkdownToHtml,
  extractUserMessageAndAttachments,
  buildStructuredTurnsFromSteps,
  parseTranscriptForExportAsync,
  renderTranscriptMarkdown,
  renderTranscriptHtml,
  getSessionExportMetaAsync,
  exportSessionTranscriptAsync
};
