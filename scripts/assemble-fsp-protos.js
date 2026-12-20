'use strict';
/**
 * 完整会话面板原装样机引擎幂等总装脚本 (scripts/assemble-fsp-protos.js)
 *
 * 职责：
 * 1. 按确定顺序读取 src/renderer/fsp-proto/ 下的原装样式与引擎包：
 *    - proto-pack-a (.css / .js): 顶栏快捷「+」/ 配置弹窗全选全不选 / 0 卡空态 + 01 / 02 / 03 卡
 *    - proto-pack-b (.css / .js): 04 / 05 / 06 / 08 卡
 *    - proto-pack-c (.css / .js): 07 / 09 / 10 / 12 卡与抽屉联动
 *    - proto-pack-d (.css / .js): 预留第 11 卡（子代理编队）定稿扩展位，存在即自动拼入
 * 2. 执行红线合规门禁（零紫色色值、零宿主强调色变量引用、零禁用词、零 crosshair 光标）。
 * 3. 将三组（或四组）原装 CSS + Shadow DOM 双主题与主网格定位保护层，幂等写入
 *    src/renderer/styles.css 的受控标记区。
 * 4. 将三组（或四组）原装 JS 经过 21 语词典代理与 __AG_TR__ 国际化解耦变换后，
 *    幂等内联写入 src/renderer/full-session-panel.js 的受控标记区，保证单独加载
 *    full-session-panel.js + styles.css 在 Node VM 与无头 Chromium 中 100% 自包含可用，
 *    且 100% 通过 check-i18n-strict.js（totalViolations = 0）。
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const PROTO_DIR = path.join(ROOT, 'src', 'renderer', 'fsp-proto');
const STYLES_PATH = path.join(ROOT, 'src', 'renderer', 'styles.css');
const FSP_JS_PATH = path.join(ROOT, 'src', 'renderer', 'full-session-panel.js');

const CSS_BEGIN = '/* === BEGIN FSP_PROTO_CSS === */';
const CSS_END = '/* === END FSP_PROTO_CSS === */';
const JS_BEGIN = '// === BEGIN FSP_PROTO_JS ===';
const JS_END = '// === END FSP_PROTO_JS ===';

const PACK_ORDER = ['proto-pack-a', 'proto-pack-b', 'proto-pack-c'];
const OPTIONAL_PACK_D = 'proto-pack-d';

const BANNED_WORD_RE = /驾驶舱|全景驾驶舱|cockpit|圣诞|火焰尺|存储舱|元凶/i;
const BANNED_PURPLE_RE = /#(?:7c5cff|8b5cf6|a855f7|8c72d8|9b82e0|b7a2f0|7a5ac8|c76293|d56c9e)\b|--ag-host-accent\b|--primary\b/i;

/**
 * 常见中文片段到简洁英文的辅助翻译对照表，确保非中文界面下 Tooltip 与子标签也完全自然无裸中文
 */
const AUX_ZH_TO_EN = new Map([
  ['主代理', 'Main Agent'],
  ['轮次', 'Turn'],
  ['请求', 'Req'],
  ['步骤', 'Step'],
  ['费用', 'Cost'],
  ['命中', 'Hit'],
  ['均速', 'Avg Speed'],
  ['首字 P50', 'TTFT P50'],
  ['异常', 'Anomalies'],
  ['构成类别', 'Category'],
  ['性质', 'Type'],
  ['占用', 'Used'],
  ['占窗口', '% Window'],
  ['占已用', '% Used'],
  ['较上一轮', 'vs Prev'],
  ['不重复计费', 'Not billed twice'],
  ['该轮开始前空闲', 'Idle before turn'],
  ['生成中 缓存保温', 'Streaming · cache warm'],
  ['TTL 已过期', 'TTL expired'],
  ['轮前空闲', 'Pre-turn idle'],
  ['保温中', 'Warm'],
  ['已过期', 'Expired'],
  ['下次请求将重写缓存', 'Next req rewrites cache'],
  ['过期后整段重写缓存', 'Full cache rewrite after TTL'],
  ['当前无后台任务', 'No background tasks'],
  ['原因', 'Reason'],
  ['新增输入', 'Fresh Input'],
  ['总上下文', 'Total Context'],
  ['阶段 1 基线', 'Stage 1 Baseline'],
  ['阶段 2 活跃', 'Stage 2 Active'],
  ['阶段 3 预警', 'Stage 3 Warning'],
  ['阶段 4 临界', 'Stage 4 Critical'],
  ['压缩重建', 'Compacted'],
  ['断缓重建', 'Cache Break'],
  ['工具读取', 'Tool Read'],
  ['首次装载', 'Initial Load'],
  ['新提示词', 'New Prompt'],
  ['增量续写', 'Incremental'],
  ['压缩', 'Compact'],
  ['裁剪', 'Trim'],
  ['断缓', 'Break'],
  ['生成中', 'Streaming'],
  ['全部', 'All'],
  ['关闭', 'Close'],
  ['返回', 'Back'],
  ['上级', 'Up'],
  ['剩余', 'Free'],
  ['可用空间', 'Free Space'],
  ['刷选区间', 'Selected Range'],
  ['自动压缩阈值格', 'Auto-compact threshold cell'],
  ['空闲格', 'Free cell'],
  ['当前前沿', 'Active frontier'],
  ['框选区间', 'Brushed range'],
  ['钩子与工具定义', 'Hooks & Tool Schemas'],
  ['规则暗装', 'Rules Injected'],
  ['Skill 暗装', 'Skills Injected'],
  ['记忆文件', 'Memory Files'],
  ['子代理任务', 'Subagent Task'],
  ['后台任务', 'Background Task'],
  ['TTFT 首包等待', 'TTFT Wait'],
  ['TTFT 首包等待 · 缓存失效', 'TTFT Wait · Cache Miss'],
  ['原生思考流', 'Thinking Stream'],
  ['正文流 · 最终回复', 'Output Stream · Final Reply'],
  ['agy_tool_safety 本地白名单', 'agy_tool_safety Local Allowlist'],
  ['sir_flash_lite 云端串行审查', 'sir_flash_lite Cloud Review'],
  ['首包等待', 'TTFT Wait'],
  ['未定价', 'Unpriced'],
  ['核心规范', 'Core Spec'],
  ['验收清单', 'Checklist'],
  ['示例片段', 'Examples'],
  ['元数据头', 'Metadata'],
  ['枚举约束', 'Enum Spec'],
  ['Server 说明', 'Server Info'],
  ['行为约束', 'Behavior Rules'],
  ['工程规则', 'Engineering Rules'],
  ['作用域头', 'Scope Header'],
  ['主体载荷', 'Main Payload'],
  ['上下文引用', 'Context Refs'],
  ['元信息头', 'Meta Header'],
  ['内核系统', 'Kernel System'],
  ['内核', 'Kernel'],
  ['用户全局规则与技能', 'User Global Rules & Skills'],
  ['全局规则', 'Global Rules'],
  ['工作区与 MCP', 'Workspace & MCP'],
  ['工作区MCP', 'WS & MCP'],
  ['对话与思考', 'Dialogue & Thinking'],
  ['对话思考', 'Chat & Think'],
  ['工具与文件回包', 'Tool & File Output'],
  ['工具文件', 'Tools & Files'],
  ['其余汇总', 'Other Bucket'],
  ['断缓重读', 'Cache Break'],
  ['全部达标', 'All within budget'],
  ['采集延迟', 'IPC Latency'],
  ['渲染', 'Render'],
  ['上下文步进格子条', 'Context step grid bar'],
  ['请求脉冲', 'Request pulse'],
  ['上下文水位脉冲时间轴', 'Context level pulse timeline'],
  ['90 秒采集延迟与渲染耗时波形', '90s IPC latency and render waveform']
]);

function fallbackEnForZh(zh) {
  const trimmed = String(zh || '').trim();
  if (AUX_ZH_TO_EN.has(trimmed)) return AUX_ZH_TO_EN.get(trimmed);
  // 尽量将内置中文词根映射为易读英文，避免直出裸中文
  let s = String(zh || '');
  const pairs = [
    ['用户提示词与工具结果 + 助手输出与思考，压缩后还包含历史摘要.', 'User prompts, tool outputs, assistant replies & thinking, plus compaction summaries.'],
    ['本会话读取过的 SKILL.md 正文，读取后持续常驻.', 'SKILL.md bodies loaded during this session, resident once read.'],
    ['GEMINI.md / AGENTS.md 等记忆文件正文，会话启动时载入.', 'Memory files (GEMINI.md / AGENTS.md) loaded at session start.'],
    ['服务端计入但无法归属到具体来源的 Token.', 'Server-counted tokens not attributed to a specific source.'],
    ['内置系统工具的 JSON Schema 定义，会话内常驻.', 'Built-in system tool JSON Schema definitions, always resident.'],
    ['用户规则、工作区规则与 Hook 注入的上下文片段.', 'User rules, workspace rules, and Hook-injected context fragments.'],
    ['系统提示词正文，每次请求都会完整携带.', 'System prompt body, sent with every request.'],
    ['已连接 MCP 服务器暴露的工具定义，会话内常驻.', 'Tool schemas exposed by connected MCP servers, always resident.'],
    ['点击定位到表格行并展开详情，按住左右拖拽框选请求区间.', 'Click to inspect row details; drag horizontally to brush a request range.'],
    ['松开鼠标锁定区间，表格与底部汇总按该子集实时重算.', 'Release to lock range; table and summary recalculate live for this subset.'],
    ['松开鼠标锁定区间，下方双台账按该区间实时重算.', 'Release to lock range; ledgers below recalculate live.'],
    ['已压缩', 'Compacted'],
    ['阈值', 'Cap'],
    ['次断缓', 'cache breaks'],
    ['次请求', 'requests'],
    ['异常率', 'Anomaly rate'],
    ['累计', 'Total'],
    ['步实测', 'steps'],
    ['耗时', 'dur'],
    ['最近', 'Latest'],
    ['缓存省', 'Saved'],
    ['断缓重建', 'Cache break'],
    ['自动压缩', 'Auto-compact'],
    ['裁剪旧工具输出', 'Trimmed tool output'],
    ['已聚焦', 'Focused'],
    ['已筛', 'Filtered'],
    ['已选', 'Selected'],
    ['个仍在运行', 'running'],
    ['个并行', 'parallel'],
    ['点击空间格逐级下钻', 'Click treemap to drill down'],
    ['清除框选与构成锁定', 'Clear range and category lock'],
    ['按类型筛选', 'Filter by type'],
    ['纵轴', 'Y-Axis'],
    ['断缓归因', 'Cache breaks'],
    ['次超预算', 'over budget'],
    ['预算', 'Budget'],
    ['采集窗口', 'window'],
    ['返回上一级', 'Up one level'],
    ['返回', 'Back'],
    ['关闭', 'Close'],
    ['上一次', 'Prev'],
    ['下一次', 'Next'],
    ['缓存写', 'Cache write'],
    ['速度', 'Speed'],
    ['流式', 'Stream'],
    ['输入', 'Input'],
    ['输出', 'Output'],
    ['费用与省费', 'Cost & Savings'],
    ['耗时拆解', 'Timing Breakdown'],
    ['Token 对照', 'Token Breakdown'],
    ['发送提示词', 'Send a prompt'],
    ['观察首字与命中', 'Track TTFT & cache hit'],
    ['点击行查看解剖详情', 'Click row to inspect details'],
    ['暂无请求 · 发送提示词后开始记录', 'No requests yet · Send a prompt to begin'],
    ['内部构成', 'Internal structure'],
    ['零碎条目已按最小像素面积阈值聚合 · 点击下钻细分', 'small items grouped by min-area threshold · click to expand'],
    ['个分类', 'categories'],
    ['个条目', 'items'],
    ['个细项', 'sub-items'],
    ['个构成块', 'blocks'],
    ['类', 'cats'],
    ['项', 'items'],
    ['段', 'segs'],
    ['次', ''],
    ['格', 'cells'],
    ['条', 'rows'],
    ['主 ', 'Main '],
    ['子 ', 'Sub '],
    ['省 ', 'Saved '],
    ['均 ', 'Avg '],
    ['均值 ', 'Avg '],
    ['读 ', 'Read '],
    ['新 ', 'Fresh '],
    ['出 ', 'Out '],
    ['思 ', 'Think '],
    ['入 ', 'In '],
    ['含缓存读', 'incl. cache'],
    ['余 ', 'Left '],
    ['败', 'fail'],
    ['重', 'retry'],
    ['断', 'break'],
    ['净增', 'Net'],
    ['上下文', 'Context'],
    ['新增输入合计', 'Fresh input sum'],
    ['首字 · 流式 · 工具', 'TTFT · Stream · Tool'],
    ['总耗时', 'Total dur'],
    ['总 ', 'Total '],
    ['本柱聚合', 'Grouped']
  ];
  for (const [k, v] of pairs) {
    if (s.includes(k)) s = s.split(k).join(v);
  }
  // 如仍残余少量汉字，转作英文占位确保非中文界面整洁
  if (/[\u4e00-\u9fff]/.test(s)) {
    const cleaned = s.replace(/[\u4e00-\u9fff]+/g, ' ').replace(/\s+/g, ' ').trim();
    return cleaned || 'Info';
  }
  return s;
}

/**
 * 找出 const <dictName> = (Object.freeze)?({ ... }) 的起止索引与解析后的英文键值表
 */
function locateDictDeclaration(code, dictName) {
  const re = new RegExp(`const\\s+${dictName}\\s*=\\s*(?:Object\\.freeze\\s*\\()?\\s*\\{`);
  const m = re.exec(code);
  if (!m) return null;
  const start = m.index;
  const openBrace = code.indexOf('{', m.index);
  let i = openBrace;
  let depth = 0;
  let inStr = false;
  let q = '';
  let esc = false;
  for (; i < code.length; i++) {
    const ch = code[i];
    if (inStr) {
      if (esc) { esc = false; continue; }
      if (ch === '\\') { esc = true; continue; }
      if (ch === q) inStr = false;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') { inStr = true; q = ch; continue; }
    if (ch === '/' && code[i + 1] === '/') {
      const nl = code.indexOf('\n', i);
      if (nl === -1) break;
      i = nl;
      continue;
    }
    if (ch === '/' && code[i + 1] === '*') {
      const end = code.indexOf('*/', i + 2);
      if (end === -1) break;
      i = end + 1;
      continue;
    }
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) break;
    }
  }
  let end = i + 1;
  // 如果外层包了 Object.freeze(...)，吃掉收尾的 )
  const after = code.slice(end);
  const closeParen = /^\s*\)/.exec(after);
  if (m[0].includes('Object.freeze') && closeParen) {
    end += closeParen[0].length;
  }
  const semi = /^\s*;/.exec(code.slice(end));
  if (semi) end += semi[0].length;

  const objExpr = code.slice(openBrace, i + 1);
  const parsed = vm.runInNewContext(`(${objExpr})`, { Object });
  return { start, end, parsed };
}

/**
 * 词法级将 JS 代码中的中文字符串与模板文本段安全转换为 __AG_TR__ 调用，
 * 完整保留所有注释、正则表达式、模板插值 ${...} 与非中文代码。
 */
function internationalizeJsLiterals(code, enDict) {
  // 1. 先将 tx('key', '中文fallback'...) 和 tFn('key', '中文fallback'...) 的中文 fallback 替换为纯英文 fallback
  code = code.replace(
    /(\b(?:tx|tFn)\s*\(\s*['"]([a-zA-Z0-9_.-]+)['"]\s*,\s*)(['"])([^'"\n]*[\u4e00-\u9fff][^'"\n]*)\3/g,
    (full, prefix, key, _q, zhFallback) => {
      const enVal = (enDict && enDict[key]) || fallbackEnForZh(zhFallback);
      return `${prefix}${JSON.stringify(enVal)}`;
    }
  );

  // 2. 词法扫描整个文件：处理普通单/双引号字符串与模板字符串中的中文文本段
  const out = [];
  const len = code.length;
  let i = 0;

  function prevNonWsToken(buf) {
    for (let k = buf.length - 1; k >= 0; k--) {
      const s = buf[k];
      for (let j = s.length - 1; j >= 0; j--) {
        const ch = s[j];
        if (!/\s/.test(ch)) {
          // 读取前面的标识符（若有）
          if (/[A-Za-z0-9_$]/.test(ch)) {
            let word = ch;
            let p = j - 1;
            while (p >= 0 && /[A-Za-z0-9_$]/.test(s[p])) { word = s[p] + word; p--; }
            return word;
          }
          return ch;
        }
      }
    }
    return '';
  }

  function isRegexStart() {
    const tok = prevNonWsToken(out);
    if (!tok) return true;
    if ('([{:;,=!?&|+-*%^~<>'.includes(tok)) return true;
    if (/^(return|case|throw|in|of|typeof|void|delete|new|else|do|yield|await)$/.test(tok)) return true;
    return false;
  }

  function parseTemplate(startIdx) {
    let p = startIdx + 1;
    let res = '`';
    let chunk = '';

    const flushChunk = () => {
      if (!chunk) return;
      if (/[\u4e00-\u9fff]/.test(chunk)) {
        // 拆出 chunk 中的中文内容（保持其中 HTML 标签结构完整，只包不含 '<' '>' 的纯文本段）
        const parts = chunk.split(/(<[^>]*>)/g);
        for (const pt of parts) {
          if (!pt) continue;
          if ((pt.startsWith('<') && pt.endsWith('>')) || !/[\u4e00-\u9fff]/.test(pt)) {
            // 特殊检查：如果标签属性如 aria-label="中文" / title="中文" 含中文，也国际化属性值
            if (pt.startsWith('<') && /[\u4e00-\u9fff]/.test(pt)) {
              const attrFixed = pt.replace(/(\b(?:aria-label|title|placeholder|alt)\s*=\s*")([^"]*[\u4e00-\u9fff][^"]*)"/g, (_, pre, zhVal) => {
                const enVal = fallbackEnForZh(zhVal);
                return `${pre}\${__AG_TR__(null,${JSON.stringify(zhVal)},${JSON.stringify(zhVal)},${JSON.stringify(enVal)})}"`;
              });
              res += attrFixed;
            } else {
              res += pt;
            }
          } else {
            const unesc = pt.replace(/\\`/g, '`').replace(/\\\\/g, '\\');
            const enVal = fallbackEnForZh(unesc);
            res += `\${__AG_TR__(null,${JSON.stringify(unesc)},${JSON.stringify(unesc)},${JSON.stringify(enVal)})}`;
          }
        }
      } else {
        res += chunk;
      }
      chunk = '';
    };

    while (p < len) {
      const ch = code[p];
      if (ch === '\\') {
        chunk += ch + (code[p + 1] || '');
        p += 2;
        continue;
      }
      if (ch === '`') {
        flushChunk();
        res += '`';
        return { text: res, nextIdx: p + 1 };
      }
      if (ch === '$' && code[p + 1] === '{') {
        flushChunk();
        // 扫描 ${ ... } 内部表达式（递归处理内部嵌套字符串与模板！）
        let depth = 1;
        let ep = p + 2;
        while (ep < len && depth > 0) {
          const ec = code[ep];
          if (ec === '{') { depth++; ep++; continue; }
          if (ec === '}') { depth--; if (depth === 0) break; ep++; continue; }
          if (ec === "'" || ec === '"') {
            const q = ec;
            ep++;
            while (ep < len) {
              if (code[ep] === '\\') { ep += 2; continue; }
              if (code[ep] === q) { ep++; break; }
              ep++;
            }
            continue;
          }
          if (ec === '`') {
            const nested = parseTemplate(ep);
            ep = nested.nextIdx;
            continue;
          }
          if (ec === '/' && code[ep + 1] === '/') {
            const nl = code.indexOf('\n', ep);
            ep = nl === -1 ? len : nl + 1;
            continue;
          }
          if (ec === '/' && code[ep + 1] === '*') {
            const ce = code.indexOf('*/', ep + 2);
            ep = ce === -1 ? len : ce + 2;
            continue;
          }
          ep++;
        }
        const exprSrc = code.slice(p + 2, ep);
        const exprTrans = /[\u4e00-\u9fff]/.test(exprSrc) ? internationalizeJsLiterals(exprSrc, enDict) : exprSrc;
        res += '${' + exprTrans + '}';
        p = ep + 1;
        continue;
      }
      chunk += ch;
      p++;
    }
    flushChunk();
    return { text: res, nextIdx: p };
  }

  while (i < len) {
    const ch = code[i];
    // 行注释
    if (ch === '/' && code[i + 1] === '/') {
      const nl = code.indexOf('\n', i);
      const end = nl === -1 ? len : nl;
      out.push(code.slice(i, end));
      i = end;
      continue;
    }
    // 块注释
    if (ch === '/' && code[i + 1] === '*') {
      const end = code.indexOf('*/', i + 2);
      const next = end === -1 ? len : end + 2;
      out.push(code.slice(i, next));
      i = next;
      continue;
    }
    // 正则字面量
    if (ch === '/' && isRegexStart()) {
      let p = i + 1;
      let inClass = false;
      while (p < len) {
        if (code[p] === '\\') { p += 2; continue; }
        if (code[p] === '[') inClass = true;
        else if (code[p] === ']') inClass = false;
        else if (code[p] === '/' && !inClass) { p++; break; }
        else if (code[p] === '\n') break;
        p++;
      }
      while (p < len && /[a-z]/i.test(code[p])) p++;
      out.push(code.slice(i, p));
      i = p;
      continue;
    }
    // 单/双引号字符串
    if (ch === "'" || ch === '"') {
      const q = ch;
      let p = i + 1;
      while (p < len) {
        if (code[p] === '\\') { p += 2; continue; }
        if (code[p] === q) { p++; break; }
        p++;
      }
      const lit = code.slice(i, p);
      // 检查是否作为对象键名（后紧跟冒号）
      let look = p;
      while (look < len && (code[look] === ' ' || code[look] === '\t')) look++;
      const isObjKey = code[look] === ':' && prevNonWsToken(out) !== '?';
      if (/[\u4e00-\u9fff]/.test(lit)) {
        let val;
        try { val = vm.runInNewContext(lit); } catch { val = lit.slice(1, -1); }
        const enVal = fallbackEnForZh(val);
        const trExpr = `__AG_TR__(null,${JSON.stringify(val)},${JSON.stringify(val)},${JSON.stringify(enVal)})`;
        out.push(isObjKey ? `[${trExpr}]` : trExpr);
      } else {
        out.push(lit);
      }
      i = p;
      continue;
    }
    // 模板字符串
    if (ch === '`') {
      const parsed = parseTemplate(i);
      out.push(parsed.text);
      i = parsed.nextIdx;
      continue;
    }
    out.push(ch);
    i++;
  }
  return out.join('');
}

function buildEmbeddedPackJs(packName, rawJs) {
  const dictNames = ['PROTO_A_I18N', 'PROTO_B_I18N', 'PROTO_C_I18N', 'PROTO_D_I18N'];
  let code = rawJs.replace(/\r\n/g, '\n');
  let enDict = {};

  for (const dn of dictNames) {
    const loc = locateDictDeclaration(code, dn);
    if (!loc) continue;
    enDict = Object.assign({}, enDict, (loc.parsed && loc.parsed.en) || {});
    // 生成轻量 21 语代理对象：中文与其余 20 语优先通过 globalThis.__AG_T_FOR_LANG__ / __AG_T__ 查完整 PANEL_I18N + 18 语包，
    // 离线纯 VM 环境下回退到纯英文表（不含硬编码中文，确保 check-i18n-strict 0 违规且体积精简）
    const enJson = JSON.stringify(loc.parsed.en || {}, null, 2);
    const replacement =
      `const ${dn} = (function () {\n` +
      `    const _en = ${enJson};\n` +
      `    const _mkProxy = (langCode) => new Proxy(_en, {\n` +
      `      get(target, prop) {\n` +
      `        if (typeof prop !== 'string') return target[prop];\n` +
      `        if (typeof globalThis !== 'undefined' && typeof globalThis.__AG_T_FOR_LANG__ === 'function') {\n` +
      `          const hit = globalThis.__AG_T_FOR_LANG__(langCode, prop);\n` +
      `          if (hit && hit !== prop) return hit;\n` +
      `        }\n` +
      `        return target[prop];\n` +
      `      },\n` +
      `      has(target, prop) { return Object.prototype.hasOwnProperty.call(target, prop); },\n` +
      `      ownKeys(target) { return Object.keys(target); },\n` +
      `      getOwnPropertyDescriptor(target, prop) { return Object.getOwnPropertyDescriptor(target, prop); }\n` +
      `    });\n` +
      `    return Object.freeze({ 'zh-CN': _mkProxy('zh-CN'), 'zh-TW': _mkProxy('zh-TW'), en: _en });\n` +
      `  })();`;
    code = code.slice(0, loc.start) + replacement + code.slice(loc.end);
  }

  code = internationalizeJsLiterals(code, enDict);

  // 语法自检
  try {
    new vm.Script(code, { filename: `${packName}.embedded.js` });
  } catch (err) {
    throw new Error(`[总装中止] ${packName}.js 国际化转换后存在语法错误: ${err.message}`);
  }

  return `  // --- Embedded ${packName}.js ---\n${code.trim()}\n`;
}

function buildHostBridgeCss() {
  return `
/* ---------- FSP 总装宿主保护层（Shadow DOM 双主题、绝对定位与契约守卫） ---------- */
#fsp-drawer:not(.fsp-on) {
  display: none !important;
}
#fsp-drawer-backdrop:not(.fsp-on) {
  display: none !important;
}
#fsp-drawer.fsp-on.fsp-dock {
  position: relative;
  width: 416px;
}
/* 辅助栏常规主题融合宿主主会话底色、动态背景开启时通透毛玻璃 */
:host([data-dock="aux"]) #fsp-root,
:host([data-dock="aux"]) .fsp-root {
  background: transparent;
}
:host([data-dynbg-active="true"]) #fsp-root,
:host([data-dynbg-active="true"]) .fsp-root,
:host([data-dynbg-active="true"]) #fsp-stage {
  background: transparent !important;
}
:host([data-dynbg-active="true"]) #fsp-root .fsp-topchrome,
:host([data-dynbg-active="true"]) #fsp-topchrome {
  background: color-mix(in srgb, var(--fsp-chrome, #111215) 68%, transparent) !important;
  -webkit-backdrop-filter: blur(14px);
  backdrop-filter: blur(14px);
}
#fsp-grid > .fsp-card {
  position: absolute !important;
  box-sizing: border-box !important;
  min-height: 0 !important;
  min-width: 0 !important;
}
#fsp-grid > .fsp-card[data-fsp-proto="1"] {
  padding: 0 !important;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  background: var(--fsp-card, #151517);
  border-color: var(--fsp-line, rgba(255, 255, 255, 0.065));
}
#fsp-grid > .fsp-card[data-fsp-proto="1"].fsp-sum {
  padding: 0 10px !important;
}
#fsp-grid > .fsp-card[data-fsp-proto="1"] > .card,
#fsp-grid > .fsp-card[data-fsp-proto="1"] > .t12-shell {
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  flex: 1 1 0;
  border: 0 !important;
  border-radius: inherit;
  box-shadow: none !important;
}
#fsp-root .fsp-card[data-fsp-proto="1"] table td {
  font-size: 11px !important;
}
#fsp-root .fsp-card[data-fsp-proto="1"] canvas {
  cursor: grab;
}
#fsp-root.fsp-brushing,
#fsp-root.fsp-brushing canvas {
  cursor: grabbing !important;
}
/* Shadow DOM 浅色主题联动到 Pack B / Pack C 令牌 */
:host([data-theme="light"]:not([data-panel-tone="dark"])) #fsp-card-execution-trace,
:host([data-panel-tone="light"]) #fsp-card-execution-trace,
:host([data-theme="light"]:not([data-panel-tone="dark"])) #fsp-card-token-breakdown,
:host([data-panel-tone="light"]) #fsp-card-token-breakdown,
:host([data-theme="light"]:not([data-panel-tone="dark"])) #fsp-card-timing-speed,
:host([data-panel-tone="light"]) #fsp-card-timing-speed,
:host([data-theme="light"]:not([data-panel-tone="dark"])) #fsp-card-context-events,
:host([data-panel-tone="light"]) #fsp-card-context-events,
:host([data-theme="light"]:not([data-panel-tone="dark"])) #fsp-card-context-inspector,
:host([data-panel-tone="light"]) #fsp-card-context-inspector,
:host([data-theme="light"]:not([data-panel-tone="dark"])) #fsp-card-file-radar,
:host([data-panel-tone="light"]) #fsp-card-file-radar,
:host([data-theme="light"]:not([data-panel-tone="dark"])) #fsp-card-command-audit,
:host([data-panel-tone="light"]) #fsp-card-command-audit,
:host([data-theme="light"]:not([data-panel-tone="dark"])) #fsp-card-agent-collab,
:host([data-panel-tone="light"]) #fsp-card-agent-collab,
:host([data-theme="light"]:not([data-panel-tone="dark"])) #fsp-card-tech-drawer,
:host([data-panel-tone="light"]) #fsp-card-tech-drawer {
  color-scheme: light;
}
`;
}

function upsertManagedSection(src, beginMark, endMark, payload, insertAtEnd = true) {
  const norm = src.replace(/\r\n/g, '\n');
  const fullBlock = `${beginMark}\n${payload.trim()}\n${endMark}`;
  const bIdx = norm.indexOf(beginMark);
  const eIdx = norm.indexOf(endMark);
  if (bIdx >= 0 && eIdx > bIdx) {
    return norm.slice(0, bIdx) + fullBlock + norm.slice(eIdx + endMark.length);
  }
  if (insertAtEnd) {
    return norm.trimEnd() + '\n\n' + fullBlock + '\n';
  }
  return fullBlock + '\n\n' + norm;
}

function assembleFspProtos(opts = {}) {
  const includeD = opts.includeD !== undefined
    ? Boolean(opts.includeD)
    : !(typeof process !== 'undefined' && process.argv.includes('--without-d'));
  const packsToLoad = includeD ? [...PACK_ORDER, OPTIONAL_PACK_D] : PACK_ORDER;
  const foundPacks = [];
  const cssParts = [];
  const jsParts = [];

  for (const pack of packsToLoad) {
    const cssFile = path.join(PROTO_DIR, `${pack}.css`);
    const jsFile = path.join(PROTO_DIR, `${pack}.js`);
    if (!fs.existsSync(cssFile) && !fs.existsSync(jsFile)) continue;

    foundPacks.push(pack);

    if (fs.existsSync(cssFile)) {
      const rawCss = fs.readFileSync(cssFile, 'utf8').replace(/\r\n/g, '\n');
      if (BANNED_WORD_RE.test(rawCss)) throw new Error(`[红线阻断] ${pack}.css 命中禁用词`);
      if (BANNED_PURPLE_RE.test(rawCss)) throw new Error(`[红线阻断] ${pack}.css 命中禁用紫色或宿主强调变量`);
      if (/cursor\s*:\s*crosshair/i.test(rawCss)) throw new Error(`[红线阻断] ${pack}.css 禁止使用 cursor: crosshair`);
      cssParts.push(`/* --- Embedded ${pack}.css --- */\n${rawCss.trim()}`);
    }

    if (fs.existsSync(jsFile)) {
      const rawJs = fs.readFileSync(jsFile, 'utf8').replace(/\r\n/g, '\n');
      if (BANNED_WORD_RE.test(rawJs)) throw new Error(`[红线阻断] ${pack}.js 命中禁用词`);
      if (BANNED_PURPLE_RE.test(rawJs)) throw new Error(`[红线阻断] ${pack}.js 命中禁用紫色或宿主强调变量`);
      jsParts.push(buildEmbeddedPackJs(pack, rawJs));
    }
  }

  // 1. 幂等拼入 styles.css
  const stylesBefore = fs.readFileSync(STYLES_PATH, 'utf8');
  const stylesPayload = cssParts.join('\n\n') + '\n' + buildHostBridgeCss().trim();
  const stylesAfter = upsertManagedSection(stylesBefore, CSS_BEGIN, CSS_END, stylesPayload, true);
  fs.writeFileSync(STYLES_PATH, stylesAfter, 'utf8');

  // 2. 幂等拼入 full-session-panel.js（放在文件末尾受控区，确保主 IIFE 与原装引擎同文件自包含）
  const fspBefore = fs.readFileSync(FSP_JS_PATH, 'utf8');
  const trHelper =
    `(function __initFspProtoPacks() {\n` +
    `  const __AG_TR__ = (typeof globalThis !== 'undefined' && typeof globalThis.__AG_TR__ === 'function')\n` +
    `    ? globalThis.__AG_TR__\n` +
    `    : function __agTrFallback(lang, zhCn, zhTw, en, vars) {\n` +
    `        const cur = String(lang || (typeof globalThis !== 'undefined' && globalThis.currentPanelLanguage) || 'zh-CN');\n` +
    `        let out = cur.toLowerCase().startsWith('en') ? (en ?? zhCn) : (zhCn ?? en);\n` +
    `        out = String(out || '');\n` +
    `        if (vars && typeof vars === 'object') {\n` +
    `          out = out.replace(/\\{(\\w+)\\}/g, (_, k) => (vars[k] != null ? String(vars[k]) : ''));\n` +
    `        }\n` +
    `        return out;\n` +
    `      };\n` +
    `${jsParts.join('\n')}\n` +
    `})();`;

  const fspAfter = upsertManagedSection(fspBefore, JS_BEGIN, JS_END, trHelper, true);
  // 整体语法自检
  new vm.Script(fspAfter, { filename: 'full-session-panel.js' });
  fs.writeFileSync(FSP_JS_PATH, fspAfter, 'utf8');

  console.log(JSON.stringify({
    ok: true,
    packs: foundPacks,
    stylesBytes: Buffer.byteLength(stylesAfter, 'utf8'),
    fspJsBytes: Buffer.byteLength(fspAfter, 'utf8')
  }, null, 2));
}

if (require.main === module) {
  assembleFspProtos();
}

module.exports = { assembleFspProtos };
