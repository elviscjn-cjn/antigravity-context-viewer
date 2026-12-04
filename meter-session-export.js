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

const fs = require('node:fs');
const fsp = fs.promises;
const os = require('node:os');
const path = require('node:path');

const VALID_CONVERSATION_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/;
const WINDOWS_RESERVED_NAME_RE = /^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i;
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

/**
 * 清洗导出文件名，兼容 Windows / macOS 路径与文件名规则。
 */
function sanitizeExportFilename(rawTitle, dateInput = new Date(), ext = 'md') {
  const cleanExt = String(ext || 'md').toLowerCase().replace(/^\.+/, '') === 'html' ? 'html' : 'md';
  const d = dateInput instanceof Date && !Number.isNaN(dateInput.getTime()) ? dateInput : new Date();
  const yyyy = String(d.getFullYear());
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const dateStr = `${yyyy}-${mm}-${dd}`;

  let stem = String(rawTitle || '').trim();
  stem = stem
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[<>:"/\\|?*\x00-\x1f]+/g, '-')
    .replace(/\s+/g, ' ')
    .replace(/-{2,}/g, '-')
    .replace(/^[\s.-]+|[\s.-]+$/g, '');

  if (stem.length > 72) {
    stem = stem.slice(0, 72).replace(/[\s.-]+$/g, '');
  }
  if (!stem || WINDOWS_RESERVED_NAME_RE.test(stem)) {
    stem = 'antigravity-session';
  }
  return `${stem}-${dateStr}.${cleanExt}`;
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

/**
 * 剥离正文裸 URL 末尾的标点符号与未配对闭合括号，保留成对括号。
 */
function trimBareUrlCandidate(rawUrl) {
  let url = String(rawUrl || '');
  let suffix = '';
  while (url.length > 0) {
    const last = url[url.length - 1];
    if (TRAILING_PUNCT_RE.test(last)) {
      suffix = last + suffix;
      url = url.slice(0, -1);
      continue;
    }
    if (last === ')' || last === '）') {
      const openChar = last === ')' ? '(' : '（';
      const opens = (url.match(new RegExp(`\\${openChar}`, 'g')) || []).length;
      const closes = (url.match(new RegExp(`\\${last}`, 'g')) || []).length;
      if (closes > opens) {
        suffix = last + suffix;
        url = url.slice(0, -1);
        continue;
      }
    }
    if (last === ']') {
      const opens = (url.match(/\[/g) || []).length;
      const closes = (url.match(/\]/g) || []).length;
      if (closes > opens) {
        suffix = last + suffix;
        url = url.slice(0, -1);
        continue;
      }
    }
    break;
  }
  return { url, suffix };
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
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
  let out = '';
  let i = 0;
  while (i < src.length) {
    const openBracket = src.indexOf('[', i);
    if (openBracket === -1) {
      out += src.slice(i);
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
      out += src.slice(i, openBracket + 1);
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
      out += src.slice(i, openBracket + 1);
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

    out += src.slice(i, isImage ? openBracket - 1 : openBracket);
    out += onLink({ isImage, label, url: innerDest, title, raw: src.slice(isImage ? openBracket - 1 : openBracket, closeParen + 1) });
    i = closeParen + 1;
  }
  return out;
}

/**
 * 将不含行内代码的普通文本中的裸 URL (http://, https://, file:///) 转换为安全 <a> 标签。
 */
const BARE_URL_PATTERN = /(?:https?:\/\/|file:\/\/\/)[^\s<>'"`。，、；：！？（）【】《》「」『』“”‘’]+/gi;

function linkifyBareUrlsHtml(escapedOrRawText, tokensBucket) {
  return String(escapedOrRawText || '').replace(BARE_URL_PATTERN, (match) => {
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
  const codePlaceholders = [];
  const linkPlaceholders = [];

  // 1. 保护行内反引号代码（支持单反引号与多反引号）
  let text = String(rawLine || '').replace(/(`+)([\s\S]*?)\1/g, (_m, _ticks, codeBody) => {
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
  const src = String(rawMarkdown || '').replace(/\r\n/g, '\n');
  const lines = src.split('\n');
  let inFence = false;
  let fenceChar = '';
  let fenceLen = 0;

  for (const line of lines) {
    const fenceMatch = line.match(/^\s*(`{3,}|~{3,})/);
    if (fenceMatch) {
      const marker = fenceMatch[1];
      if (!inFence) {
        inFence = true;
        fenceChar = marker[0];
        fenceLen = marker.length;
        continue;
      }
      if (marker[0] === fenceChar && marker.length >= fenceLen) {
        inFence = false;
        fenceChar = '';
        fenceLen = 0;
        continue;
      }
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
  const src = String(rawMarkdown || '').replace(/\r\n/g, '\n');
  const lines = src.split('\n');
  const out = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // 围栏代码块
    const fenceOpen = line.match(/^\s*(`{3,}|~{3,})\s*([^\s`~]*)?/);
    if (fenceOpen) {
      const fenceMark = fenceOpen[1];
      const lang = String(fenceOpen[2] || '').trim();
      const fenceChar = fenceMark[0];
      const fenceLen = fenceMark.length;
      const codeLines = [];
      i += 1;
      while (i < lines.length) {
        const closeMatch = lines[i].match(/^\s*(`{3,}|~{3,})\s*$/);
        if (closeMatch && closeMatch[1][0] === fenceChar && closeMatch[1].length >= fenceLen) {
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
 * 异步解析 transcript.jsonl 为按轮次组织的完整导出数据结构。
 */
async function parseTranscriptForExportAsync(transcriptFilePath, options = {}) {
  const fspImpl = options.fsp || fsp;
  const rawText = await fspImpl.readFile(transcriptFilePath, 'utf8');
  const rawLines = rawText.split(/\r?\n/);
  const steps = [];

  for (let idx = 0; idx < rawLines.length; idx += 1) {
    const line = rawLines[idx];
    if (!line || !line.trim()) continue;
    try {
      steps.push(JSON.parse(line));
    } catch { }
    if (idx > 0 && idx % 500 === 0) {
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

/**
 * 生成保真 Markdown 导出文本。
 */
function renderTranscriptMarkdown(parsed, options = {}) {
  const includeUser = options.includeUser !== false;
  const includeAssistant = options.includeAssistant !== false;
  const includeThinking = options.includeThinking === true;
  const includeTools = options.includeTools === true;
  const selectedTurns = sliceTurnsByRange(parsed.turns, options.maxTurn);
  const conversationId = String(options.conversationId || '').trim();
  const exportedAt = formatExportTimestamp(options.exportedAt || new Date().toISOString());

  const lines = [];
  lines.push(`# ${parsed.title || 'Antigravity 会话'}`);
  lines.push('');
  if (conversationId) lines.push(`- **会话 ID**: \`${conversationId}\``);
  lines.push(`- **导出时间**: ${exportedAt}`);
  lines.push(`- **轮次范围**: 第 1 – ${selectedTurns.length} 轮 / 共 ${parsed.totalTurns} 轮`);
  lines.push('');
  lines.push('---');
  lines.push('');

  for (const turn of selectedTurns) {
    const timeLabel = formatExportTimestamp(turn.createdAt);
    const metaPieces = [`第 ${turn.turnNumber} 轮`];
    if (timeLabel) metaPieces.push(timeLabel);
    if (turn.models.length > 0) metaPieces.push(turn.models.join(', '));
    lines.push(`## ${metaPieces.join(' · ')}`);
    lines.push('');

    if (includeUser && (turn.userText || turn.attachments.length > 0)) {
      lines.push('### 用户');
      lines.push('');
      if (turn.userText) {
        lines.push(turn.userText);
        lines.push('');
      }
      if (turn.attachments.length > 0) {
        lines.push('**附件与图片引用**');
        for (const att of turn.attachments) {
          const pathDisplay = att.path ? ` \`${att.path}\`` : '';
          lines.push(`- [${att.kind === 'image' ? '图片' : '附件'}] ${att.name}${pathDisplay}`);
        }
        lines.push('');
      }
    }

    if (includeThinking && turn.thinkingParts.length > 0) {
      lines.push('<details>');
      lines.push(`<summary>思考过程 (${turn.thinkingParts.length})</summary>`);
      lines.push('');
      for (const th of turn.thinkingParts) {
        lines.push(th.text);
        lines.push('');
      }
      lines.push('</details>');
      lines.push('');
    }

    if (includeTools && turn.toolEvents.length > 0) {
      lines.push('<details>');
      lines.push(`<summary>工具调用与输出 (${turn.toolEvents.length})</summary>`);
      lines.push('');
      for (const ev of turn.toolEvents) {
        if (ev.kind === 'call') {
          lines.push(`- **调用工具**: \`${ev.name}\``);
          const argsStr = typeof ev.args === 'string' ? ev.args : JSON.stringify(ev.args || {}, null, 2);
          if (argsStr && argsStr !== '{}') {
            lines.push('```json');
            lines.push(argsStr);
            lines.push('```');
          }
        } else {
          lines.push('- **工具输出**:');
          lines.push('```text');
          lines.push(String(ev.output || '').slice(0, 8000));
          lines.push('```');
        }
        lines.push('');
      }
      lines.push('</details>');
      lines.push('');
    }

    if (includeAssistant && turn.assistantParts.length > 0) {
      lines.push('### 助手');
      lines.push('');
      for (const part of turn.assistantParts) {
        lines.push(part.markdown);
        lines.push('');
      }
    }

    if (turn.errors.length > 0) {
      lines.push('### 错误信息');
      lines.push('');
      for (const err of turn.errors) {
        lines.push(`> ${err.message.replace(/\n/g, '\n> ')}`);
        lines.push('');
      }
    }

    lines.push('---');
    lines.push('');
  }

  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n';
}

/**
 * 生成单文件自包含深浅自适应 HTML 导出文档。
 */
function renderTranscriptHtml(parsed, options = {}) {
  const includeUser = options.includeUser !== false;
  const includeAssistant = options.includeAssistant !== false;
  const includeThinking = options.includeThinking === true;
  const includeTools = options.includeTools === true;
  const selectedTurns = sliceTurnsByRange(parsed.turns, options.maxTurn);
  const conversationId = String(options.conversationId || '').trim();
  const exportedAt = formatExportTimestamp(options.exportedAt || new Date().toISOString());
  const titleText = parsed.title || 'Antigravity 会话';

  const turnBlocks = [];
  for (const turn of selectedTurns) {
    const timeLabel = formatExportTimestamp(turn.createdAt);
    const modelStr = turn.models.length > 0 ? turn.models.join(', ') : '';
    const innerSections = [];

    if (includeUser && (turn.userText || turn.attachments.length > 0)) {
      const attHtml = turn.attachments.length > 0
        ? `<div class="ag-exp-attachments">${turn.attachments.map((att) => {
          const pathPart = att.path ? `<span class="ag-exp-att-path">${escapeHtml(att.path)}</span>` : '';
          return `<div class="ag-exp-att-item"><span class="ag-exp-att-tag">${att.kind === 'image' ? '图片' : '附件'}</span><strong>${escapeHtml(att.name)}</strong>${pathPart}</div>`;
        }).join('')}</div>`
        : '';
      const userBodyHtml = turn.userText ? renderMarkdownToHtml(turn.userText) : '';
      innerSections.push(`
        <section class="ag-exp-msg is-user">
          <div class="ag-exp-role">用户</div>
          <div class="ag-exp-body">${userBodyHtml}${attHtml}</div>
        </section>
      `);
    }

    if (includeThinking && turn.thinkingParts.length > 0) {
      const thinkBody = turn.thinkingParts.map((th) => `<div class="ag-exp-think-item">${renderMarkdownToHtml(th.text)}</div>`).join('');
      innerSections.push(`
        <details class="ag-exp-fold is-thinking">
          <summary>思考过程 · ${turn.thinkingParts.length} 段</summary>
          <div class="ag-exp-fold-body">${thinkBody}</div>
        </details>
      `);
    }

    if (includeTools && turn.toolEvents.length > 0) {
      const toolBody = turn.toolEvents.map((ev) => {
        if (ev.kind === 'call') {
          const argsStr = typeof ev.args === 'string' ? ev.args : JSON.stringify(ev.args || {}, null, 2);
          const argsHtml = argsStr && argsStr !== '{}'
            ? `<pre class="ag-exp-pre"><code class="ag-exp-code">${escapeHtml(argsStr)}</code></pre>`
            : '';
          return `<div class="ag-exp-tool-item"><div class="ag-exp-tool-name">调用工具 · <code>${escapeHtml(ev.name)}</code></div>${argsHtml}</div>`;
        }
        return `<div class="ag-exp-tool-item"><div class="ag-exp-tool-name">工具输出</div><pre class="ag-exp-pre"><code class="ag-exp-code">${escapeHtml(String(ev.output || '').slice(0, 8000))}</code></pre></div>`;
      }).join('');
      innerSections.push(`
        <details class="ag-exp-fold is-tools">
          <summary>工具调用与输出 · ${turn.toolEvents.length} 项</summary>
          <div class="ag-exp-fold-body">${toolBody}</div>
        </details>
      `);
    }

    if (includeAssistant && turn.assistantParts.length > 0) {
      const assistantBody = turn.assistantParts.map((part) => renderMarkdownToHtml(part.markdown)).join('\n');
      innerSections.push(`
        <section class="ag-exp-msg is-assistant">
          <div class="ag-exp-role">助手</div>
          <div class="ag-exp-body">${assistantBody}</div>
        </section>
      `);
    }

    if (turn.errors.length > 0) {
      const errBody = turn.errors.map((e) => `<pre class="ag-exp-err">${escapeHtml(e.message)}</pre>`).join('');
      innerSections.push(`<section class="ag-exp-msg is-error"><div class="ag-exp-role">错误</div>${errBody}</section>`);
    }

    turnBlocks.push(`
      <article class="ag-exp-turn" id="turn-${turn.turnNumber}">
        <header class="ag-exp-turn-hdr">
          <span class="ag-exp-turn-num">第 ${turn.turnNumber} 轮</span>
          ${timeLabel ? `<span class="ag-exp-turn-meta">${escapeHtml(timeLabel)}</span>` : ''}
          ${modelStr ? `<span class="ag-exp-turn-model">${escapeHtml(modelStr)}</span>` : ''}
        </header>
        ${innerSections.join('\n')}
      </article>
    `);
  }

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${escapeHtml(titleText)}</title>
<style>
  :root {
    --bg: #ffffff;
    --surface: #f7f8fa;
    --card: #ffffff;
    --border: rgba(15, 23, 42, 0.11);
    --text: #18181b;
    --muted: #64748b;
    --user-bg: #f1f5f9;
    --code-bg: #f4f4f6;
    --code-text: #1e293b;
    --link: #2563eb;
    --file-bg: rgba(37, 99, 235, 0.08);
    --file-border: rgba(37, 99, 235, 0.22);
    --fold-bg: #f8fafc;
    --accent: #2563eb;
  }
  @media (prefers-color-scheme: dark) {
    :root:not([data-theme="light"]) {
      --bg: #111215;
      --surface: #181a1f;
      --card: #1b1d23;
      --border: rgba(255, 255, 255, 0.1);
      --text: #eceef2;
      --muted: #94a3b8;
      --user-bg: #222631;
      --code-bg: #12141a;
      --code-text: #e2e8f0;
      --link: #60a5fa;
      --file-bg: rgba(96, 165, 250, 0.12);
      --file-border: rgba(96, 165, 250, 0.28);
      --fold-bg: #16181e;
      --accent: #60a5fa;
    }
  }
  :root[data-theme="dark"] {
    --bg: #111215;
    --surface: #181a1f;
    --card: #1b1d23;
    --border: rgba(255, 255, 255, 0.1);
    --text: #eceef2;
    --muted: #94a3b8;
    --user-bg: #222631;
    --code-bg: #12141a;
    --code-text: #e2e8f0;
    --link: #60a5fa;
    --file-bg: rgba(96, 165, 250, 0.12);
    --file-border: rgba(96, 165, 250, 0.28);
    --fold-bg: #16181e;
    --accent: #60a5fa;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    background: var(--bg);
    color: var(--text);
    font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei UI", "Segoe UI", system-ui, sans-serif;
    line-height: 1.65;
    -webkit-font-smoothing: antialiased;
  }
  .ag-exp-page { max-width: 920px; margin: 0 auto; padding: 28px 20px 64px; }
  .ag-exp-top {
    display: flex; align-items: flex-start; justify-content: space-between; gap: 16px;
    padding-bottom: 18px; border-bottom: 1px solid var(--border); margin-bottom: 24px;
  }
  .ag-exp-title { margin: 0 0 8px; font-size: 22px; line-height: 1.3; font-weight: 700; }
  .ag-exp-meta { display: flex; flex-wrap: wrap; gap: 8px 16px; font-size: 12.5px; color: var(--muted); }
  .ag-exp-meta code { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; }
  .ag-exp-theme-btn {
    border: 1px solid var(--border); background: var(--surface); color: var(--text);
    border-radius: 8px; padding: 6px 12px; font-size: 12.5px; cursor: pointer; flex-shrink: 0;
  }
  .ag-exp-turn {
    background: var(--card); border: 1px solid var(--border); border-radius: 14px;
    padding: 18px 20px; margin-bottom: 18px;
  }
  .ag-exp-turn-hdr {
    display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px;
    padding-bottom: 10px; margin-bottom: 14px; border-bottom: 1px solid var(--border);
    font-size: 12px; color: var(--muted);
  }
  .ag-exp-turn-num { font-weight: 600; color: var(--text); }
  .ag-exp-turn-model {
    margin-left: auto; padding: 2px 8px; border-radius: 999px;
    background: var(--surface); border: 1px solid var(--border);
  }
  .ag-exp-msg { margin-bottom: 14px; }
  .ag-exp-msg:last-child { margin-bottom: 0; }
  .ag-exp-msg.is-user {
    background: var(--user-bg); border-radius: 10px; padding: 12px 14px;
  }
  .ag-exp-role {
    font-size: 11.5px; font-weight: 600; letter-spacing: 0.03em; color: var(--muted);
    margin-bottom: 6px; text-transform: uppercase;
  }
  .ag-exp-p { margin: 0 0 10px; overflow-wrap: anywhere; }
  .ag-exp-p:last-child { margin-bottom: 0; }
  .ag-exp-h { margin: 16px 0 8px; line-height: 1.35; }
  .ag-exp-h1 { font-size: 20px; } .ag-exp-h2 { font-size: 17px; } .ag-exp-h3 { font-size: 15px; }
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
  .ag-exp-code-wrap { margin: 10px 0; border-radius: 10px; overflow: hidden; border: 1px solid var(--border); background: var(--code-bg); }
  .ag-exp-code-lang {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 11px; color: var(--muted); padding: 4px 12px; border-bottom: 1px solid var(--border);
  }
  .ag-exp-pre { margin: 0; padding: 12px 14px; overflow-x: auto; font-size: 12.5px; line-height: 1.55; }
  .ag-exp-code { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; color: var(--code-text); white-space: pre; }
  .ag-exp-link { color: var(--link); text-decoration: underline; text-underline-offset: 2px; word-break: break-all; }
  .ag-exp-file-ref { display: inline-flex; flex-wrap: wrap; align-items: baseline; gap: 5px; }
  .ag-exp-file-hint {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 11px; color: var(--muted); background: var(--file-bg); border: 1px solid var(--file-border);
    border-radius: 5px; padding: 0 5px; word-break: break-all;
  }
  .ag-exp-attachments { margin-top: 10px; display: flex; flex-direction: column; gap: 6px; }
  .ag-exp-att-item {
    display: flex; flex-wrap: wrap; align-items: center; gap: 8px;
    font-size: 12px; padding: 6px 10px; border-radius: 8px; background: var(--card); border: 1px solid var(--border);
  }
  .ag-exp-att-tag {
    font-size: 11px; padding: 1px 6px; border-radius: 999px; background: var(--file-bg); color: var(--link); font-weight: 600;
  }
  .ag-exp-att-path { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; color: var(--muted); word-break: break-all; }
  .ag-exp-fold {
    margin: 10px 0 14px; border: 1px solid var(--border); border-radius: 10px; background: var(--fold-bg);
  }
  .ag-exp-fold > summary {
    cursor: pointer; padding: 8px 12px; font-size: 12.5px; font-weight: 600; color: var(--muted); user-select: none;
  }
  .ag-exp-fold-body { padding: 8px 14px 12px; border-top: 1px solid var(--border); font-size: 13px; }
  .ag-exp-tool-item { margin-bottom: 10px; }
  .ag-exp-tool-item:last-child { margin-bottom: 0; }
  .ag-exp-tool-name { font-size: 12px; font-weight: 600; color: var(--muted); margin-bottom: 4px; }
  .ag-exp-table-wrap { overflow-x: auto; margin: 10px 0; }
  .ag-exp-table { border-collapse: collapse; width: 100%; font-size: 13px; }
  .ag-exp-table th, .ag-exp-table td { border: 1px solid var(--border); padding: 6px 10px; text-align: left; }
  .ag-exp-table th { background: var(--surface); font-weight: 600; }
  .ag-exp-err { margin: 0; padding: 10px 12px; border-radius: 8px; background: rgba(239, 68, 68, 0.1); color: #ef4444; overflow-x: auto; font-size: 12px; }
</style>
</head>
<body>
  <main class="ag-exp-page">
    <header class="ag-exp-top">
      <div>
        <h1 class="ag-exp-title">${escapeHtml(titleText)}</h1>
        <div class="ag-exp-meta">
          ${conversationId ? `<span>会话 ID: <code>${escapeHtml(conversationId)}</code></span>` : ''}
          <span>导出时间: ${escapeHtml(exportedAt)}</span>
          <span>轮次范围: 第 1 – ${selectedTurns.length} 轮 / 共 ${parsed.totalTurns} 轮</span>
        </div>
      </div>
      <button type="button" class="ag-exp-theme-btn" id="ag-exp-theme-toggle">切换深浅主题</button>
    </header>
    ${turnBlocks.join('\n')}
  </main>
  <script>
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
  </script>
</body>
</html>
`;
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
  return {
    ok: true,
    conversationId: cid,
    title,
    totalTurns: parsed.totalTurns,
    totalSteps: parsed.totalSteps,
    transcriptPath: located.transcriptPath,
    defaultMarkdownFilename: sanitizeExportFilename(title, new Date(), 'md'),
    defaultHtmlFilename: sanitizeExportFilename(title, new Date(), 'html')
  };
}

/**
 * 异步导出指定会话为 Markdown 或单文件 HTML，可选通过保存对话框或指定路径写入磁盘。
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

  const format = String(payload.format || 'md').trim().toLowerCase() === 'html' ? 'html' : 'md';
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
    maxTurn: payload.maxTurn ? Number(payload.maxTurn) : null,
    exportedAt: payload.exportedAt || new Date().toISOString()
  };

  const content = format === 'html'
    ? renderTranscriptHtml(parsed, renderOpts)
    : renderTranscriptMarkdown(parsed, renderOpts);
  const suggestedFilename = sanitizeExportFilename(parsed.title, new Date(), format);
  const exportedTurns = sliceTurnsByRange(parsed.turns, renderOpts.maxTurn).length;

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
      savedPath = path.resolve(String(dialogRes.filePath));
      await fsp.mkdir(path.dirname(savedPath), { recursive: true });
      await fsp.writeFile(savedPath, content, 'utf8');
    }
  } else if (typeof payload.outputPath === 'string' && payload.outputPath.trim()) {
    savedPath = path.resolve(payload.outputPath.trim());
    await fsp.mkdir(path.dirname(savedPath), { recursive: true });
    await fsp.writeFile(savedPath, content, 'utf8');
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
  isValidConversationId,
  resolveDefaultAppDataDirs,
  findTranscriptPath,
  sanitizeExportFilename,
  formatReadableFileUri,
  trimBareUrlCandidate,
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
