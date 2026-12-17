'use strict';

/**
 * 实时工作步骤与思考过程汉化全链路测试与真 Chromium 视觉回归验证
 * 覆盖：
 * 1. 技术实体占位锁定 (maskTechnicalTokens / unmaskTechnicalTokens) 与密钥脱敏
 * 2. 三通道免 Key 回退 (Google GTX 微批/单条降级 -> 外部模型 -> CloudCode) 与 L1/L2 缓存
 * 3. GEMINI.md 独立标记块安全写入、与 ANTI-SILENCE-NUDGE 共存与干净移除
 * 4. i18n-runtime.js 2.41.1 作用域兼容与 [data-ag-ws-i18n] 互不覆盖保护
 * 5. 真无头 Chromium (1440x900 @ 2x DPR) 1:1 复刻 12 行工作步骤 + 展开思考 + Markdown 禁区 + 设置开关 UI 与一键无损还原 + 4 张高清截图导出
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const vm = require('node:vm');
const { spawn } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const TMP_BASE = fs.existsSync('D:\\AntigravityContextViewer')
  ? path.join('D:\\AntigravityContextViewer', '.tmp-test')
  : path.join(ROOT, '.tmp-test');
const SCREENSHOT_DIR = fs.existsSync('D:\\Downloads')
  ? path.join('D:\\Downloads', '实时工作步骤与思考碎碎念汉化')
  : null;

const stepTranslator = require('../lib/meter-step-translator');
const rehydrate = require('../lib/meter-rehydrate');
const { getPluginSettings, savePluginSettings } = require('../lib/meter-collector');

function makeIsolatedDir(prefix) {
  fs.mkdirSync(TMP_BASE, { recursive: true });
  const dir = path.join(TMP_BASE, `${prefix}-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function findBrowserExecutable() {
  const candidates = [
    process.env.AG_CM_TEST_BROWSER,
    process.env.AG_TEST_BROWSER_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser'
  ].filter(Boolean);
  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) return p;
    } catch { }
  }
  return null;
}

class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.seq = 0;
    this.pending = new Map();
    this.exceptions = [];
    this.readyPromise = new Promise((resolve, reject) => {
      this.ws.addEventListener('open', () => resolve(), { once: true });
      this.ws.addEventListener('error', (err) => reject(err), { once: true });
    });
    this.ws.addEventListener('message', (ev) => {
      try {
        const msg = JSON.parse(String(ev.data || ''));
        if (msg.method === 'Runtime.exceptionThrown') {
          const det = msg.params?.exceptionDetails || {};
          this.exceptions.push(det.exception?.description || det.text || JSON.stringify(det));
        }
        if (msg.id && this.pending.has(msg.id)) {
          const { resolve, reject } = this.pending.get(msg.id);
          this.pending.delete(msg.id);
          if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
          else resolve(msg.result);
        }
      } catch { }
    });
  }
  async connect() { await this.readyPromise; }
  async send(method, params = {}) {
    const id = ++this.seq;
    const p = new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
    this.ws.send(JSON.stringify({ id, method, params }));
    return p;
  }
  async evaluate(expression) {
    const res = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (res?.exceptionDetails) throw new Error(`Page eval error: ${JSON.stringify(res.exceptionDetails)}`);
    return res?.result?.value;
  }
  close() { try { this.ws.close(); } catch { } }
}

async function waitFor(cdp, expr, timeoutMs = 10000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const ok = await cdp.evaluate(expr);
      if (ok) return true;
    } catch { }
    await new Promise((r) => setTimeout(r, 80));
  }
  throw new Error(`Timed out waiting for: ${expr} | exceptions=${JSON.stringify(cdp.exceptions)}`);
}

// =========================================================================
// 1. 单元测试：技术实体占位锁定与敏感凭据脱敏
// =========================================================================
test('1. maskTechnicalTokens / unmaskTechnicalTokens 精确保护全部技术实体与敏感凭据脱敏', () => {
  const sample =
    'locate 21.06.25.02 video, inspect 21:06:25 launcher.log, fetch LARP_* from #3271/#3836/#3270 in vodka.exe with --headless and `git status`';
  const { maskedText, tokens } = stepTranslator.maskTechnicalTokens(sample);

  assert.equal(tokens.includes('21.06.25.02'), true, '应锁定点分时间戳 21.06.25.02');
  assert.equal(tokens.includes('21:06:25'), true, '应锁定冒号时间戳 21:06:25');
  assert.equal(tokens.includes('launcher.log'), true, '应锁定日志文件 launcher.log');
  assert.equal(tokens.includes('LARP_*'), true, '应锁定通配环境变量 LARP_*');
  assert.equal(tokens.includes('#3271/#3836/#3270'), true, '应锁定 Issue 编号串 #3271/#3836/#3270');
  assert.equal(tokens.includes('vodka.exe'), true, '应锁定可执行文件名 vodka.exe');
  assert.equal(tokens.includes('--headless'), true, '应锁定命令行参数 --headless');
  assert.equal(tokens.includes('`git status`'), true, '应锁定反引号命令 `git status`');

  // 确认锚点格式紧凑无空格且模拟翻译后 100% 精准还原（容忍翻译引擎偶发大小写或空格变化）
  assert.match(maskedText, /ACVTK0X/);
  const simulatedTranslated = maskedText
    .replace('locate', '定位')
    .replace('video, inspect', '视频，检查')
    .replace('fetch', '获取')
    .replace('from', '来自')
    .replace('in', '于')
    .replace('with', '使用')
    .replace('and', '并执行')
    .replace('ACVTK0X', 'acvtk 0 x');
  const restored = stepTranslator.unmaskTechnicalTokens(simulatedTranslated, tokens);
  for (const tok of ['21.06.25.02', '21:06:25', 'launcher.log', 'LARP_*', '#3271/#3836/#3270', 'vodka.exe', '--headless', '`git status`']) {
    assert.equal(restored.includes(tok), true, `还原后缺失技术实体: ${tok} -> ${restored}`);
  }

  // 密钥脱敏验证
  const secretInput = 'curl -H "Authorization: Bearer abcdef1234567890" with sk-test1234567890abcdef and AIzaSyA1234567890abcdefghijk';
  const redacted = stepTranslator.redactSensitiveSecrets(secretInput);
  assert.equal(redacted.includes('abcdef1234567890'), false);
  assert.equal(redacted.includes('sk-test1234567890abcdef'), false);
  assert.equal(redacted.includes('AIzaSyA1234567890abcdefghijk'), false);
  assert.equal(redacted.includes('[REDACTED]'), true);
});

// =========================================================================
// 2. 单元测试：三通道免 Key 回退 + GTX 批量分隔符/单条降级 + LRU 与磁盘缓存隔离
// =========================================================================
test('2. translateWorkStepsBatchAsync：GTX 微批、外部模型回退、LRU 缓存 0 网络二次命中', async () => {
  const isoDir = makeIsolatedDir('ws-cache');
  const cacheFile = path.join(isoDir, 'work-steps-i18n-cache.json');
  stepTranslator.clearWorkStepsTranslationCacheForTest();

  try {
    // 2.1 GTX 批量分隔符翻译
    let gtxCalls = 0;
    const gtxMockFetch = async (urlStr) => {
      gtxCalls++;
      const u = new URL(urlStr);
      const q = u.searchParams.get('q') || '';
      const parts = q.split(/\n\[\[ACVSEP\]\]\n/);
      const zhParts = parts.map((p) => {
        if (p.includes('exact')) return `从 ${p.match(/ACVTK\d+X/g)?.[1] || ''} 获取精确的 ${p.match(/ACVTK\d+X/g)?.[0] || ''} 环境变量绕过方案并在 ${p.match(/ACVTK\d+X/g)?.[2] || ''} 中验证`;
        return `搜索 VODKA 服装闪烁问题并检查精确日志行 ${p.match(/ACVTK\d+X/g)?.[0] || ''}`;
      });
      const joined = zhParts.join('\n[[ACVSEP]]\n');
      return {
        ok: true,
        status: 200,
        async text() { return JSON.stringify([[[joined, q]]]); }
      };
    };

    const batchInputs = [
      'fetch exact LARP_* env var workaround from #3270 and verify inside vodka.exe',
      'search VODKA clothing flicker issues and inspect exact 21:06:25 log lines'
    ];
    const r1 = await stepTranslator.translateWorkStepsBatchAsync(
      { texts: batchInputs, targetLang: 'zh-CN' },
      { fetch: gtxMockFetch, cacheFilePath: cacheFile }
    );
    assert.equal(r1.ok, true);
    assert.equal(r1.source, 'gtx');
    assert.equal(gtxCalls, 1, '两句应通过 [[ACVSEP]] 合并为单次 GTX 请求');
    assert.equal(r1.translations[batchInputs[0]].includes('LARP_*'), true);
    assert.equal(r1.translations[batchInputs[0]].includes('#3270'), true);
    assert.equal(r1.translations[batchInputs[0]].includes('vodka.exe'), true);
    assert.equal(r1.translations[batchInputs[1]].includes('21:06:25'), true);

    // 2.2 LRU 缓存二次命中：0 次网络请求
    const r2 = await stepTranslator.translateWorkStepsBatchAsync(
      { texts: batchInputs, targetLang: 'zh-CN' },
      { fetch: gtxMockFetch, cacheFilePath: cacheFile }
    );
    assert.equal(r2.ok, true);
    assert.equal(r2.source, 'cache');
    assert.equal(r2.cacheHits, 2);
    assert.equal(gtxCalls, 1, '缓存命中不得再次发起网络请求');

    // 2.3 GTX 失败 -> 自动无缝回退通道 B（DeepSeek OpenAI 兼容外部模型）
    stepTranslator.clearWorkStepsTranslationCacheForTest();
    let seenExternalUrl = '';
    const fallbackMockFetch = async (urlStr, init) => {
      if (urlStr.includes('translate.googleapis.com')) {
        return { ok: false, status: 503, async text() { return 'Service Unavailable'; } };
      }
      seenExternalUrl = urlStr;
      const body = JSON.parse(init.body);
      const userArr = JSON.parse(body.messages[1].content);
      assert.equal(userArr.length, 1);
      const translatedArr = userArr.map((s) => `读取 VODKA GitHub 中 ${s.match(/ACVTK\d+X/g).join(' 与 ')} 的完整绕过方案`);
      return {
        ok: true,
        status: 200,
        async text() {
          return JSON.stringify({
            choices: [{ message: { content: JSON.stringify(translatedArr) } }]
          });
        }
      };
    };

    const extText = 'read full #3836 and #3270 workarounds from VODKA GitHub';
    const r3 = await stepTranslator.translateWorkStepsBatchAsync(
      { texts: [extText], targetLang: 'zh-CN' },
      {
        fetch: fallbackMockFetch,
        disableDiskCache: true,
        customModelsConfig: {
          enabled: true,
          providers: [
            {
              id: 'deepseek',
              enabled: true,
              protocol: 'deepseek',
              baseUrl: 'https://api.deepseek.com/v1',
              apiKey: 'sk-mock-key-for-unit-test',
              models: [{ id: 'deepseek-chat', enabled: true, label: 'DeepSeek Chat' }]
            }
          ]
        }
      }
    );
    assert.equal(r3.ok, true);
    assert.equal(r3.source, 'external_model:deepseek-chat');
    assert.equal(seenExternalUrl, 'https://api.deepseek.com/v1/chat/completions');
    assert.equal(r3.translations[extText].includes('#3836'), true);
    assert.equal(r3.translations[extText].includes('#3270'), true);
  } finally {
    stepTranslator.clearWorkStepsTranslationCacheForTest();
    fs.rmSync(isoDir, { recursive: true, force: true });
  }
});

// =========================================================================
// 3. 单元测试：GEMINI.md 标记块安全读写（与 ANTI-SILENCE-NUDGE 共存 + 干净移除）
// =========================================================================
test('3. GEMINI.md 源头中文步骤规则标记块读写、共存与移除（严格隔离临时目录）', async () => {
  const isoDir = makeIsolatedDir('ws-gemini-md');
  const configDir = path.join(isoDir, '.gemini', 'config');
  const geminiMdPath = path.join(isoDir, '.gemini', 'GEMINI.md');
  fs.mkdirSync(configDir, { recursive: true });

  try {
    // 预置用户自定义规则 + ANTI-SILENCE-NUDGE 标记块
    const initialUserRule = `# 我的自定义规则\n- 保持代码简洁.\n\n${rehydrate.ANTI_SILENCE_NUDGE_GEMINI_BLOCK}\n`;
    fs.writeFileSync(geminiMdPath, initialUserRule, 'utf8');

    const beforeContent = fs.readFileSync(geminiMdPath, 'utf8');
    assert.equal(beforeContent.includes(rehydrate.GEMINI_MD_BEGIN_MARKER), true);

    // 写入实时工作步骤简体中文规则块
    const syncOn = await rehydrate.syncWorkStepsGeminiRuleAsync({ enabled: true, configDir });
    assert.equal(syncOn.ok, true);
    assert.equal(syncOn.managed, true);
    assert.equal(syncOn.changed, true);

    const afterOn = fs.readFileSync(geminiMdPath, 'utf8');
    assert.equal(afterOn.includes('# 我的自定义规则'), true, '不得破坏用户自定义规则');
    assert.equal(afterOn.includes(rehydrate.GEMINI_MD_BEGIN_MARKER), true, '不得破坏 ANTI-SILENCE-NUDGE 块');
    assert.equal(afterOn.includes(rehydrate.WORK_STEPS_GEMINI_MD_BEGIN_MARKER), true, '应写入 CHINESE-WORK-STEPS 起始标记');
    assert.equal(afterOn.includes(rehydrate.WORK_STEPS_GEMINI_MD_END_MARKER), true, '应写入 CHINESE-WORK-STEPS 结束标记');

    // 幂等重复写入
    const syncOnAgain = await rehydrate.syncWorkStepsGeminiRuleAsync({ enabled: true, configDir });
    assert.equal(syncOnAgain.ok, true);
    assert.equal(syncOnAgain.changed, false, '重复开启应幂等无变化');

    // 关闭移除，验证只删 CHINESE-WORK-STEPS 块且零残留
    const syncOff = await rehydrate.syncWorkStepsGeminiRuleAsync({ enabled: false, configDir });
    assert.equal(syncOff.ok, true);
    assert.equal(syncOff.managed, false);
    assert.equal(syncOff.changed, true);

    const afterOff = fs.readFileSync(geminiMdPath, 'utf8');
    assert.equal(afterOff.includes(rehydrate.WORK_STEPS_GEMINI_MD_BEGIN_MARKER), false, '关闭后不得残留起始标记');
    assert.equal(afterOff.includes(rehydrate.WORK_STEPS_GEMINI_MD_END_MARKER), false, '关闭后不得残留结束标记');
    assert.equal(afterOff.includes('# 我的自定义规则'), true, '移除后用户自定义规则必须完整保留');
    assert.equal(afterOff.includes(rehydrate.GEMINI_MD_BEGIN_MARKER), true, '移除后 ANTI-SILENCE-NUDGE 块必须完整保留');

    // sanitizeRehydrateRendererOptions 过滤路径注入
    const sanitized = rehydrate.sanitizeRehydrateRendererOptions({ enabled: true, configDir: '/evil/path', geminiMdPath: '/etc/passwd' }, 'work-steps');
    assert.deepEqual(sanitized, { enabled: true });

    // 设置持久化读写测试
    const settingsDir = path.join(isoDir, 'state');
    fs.mkdirSync(settingsDir, { recursive: true });
    assert.equal(getPluginSettings(settingsDir).workStepsTranslateEnabled, true, '默认启用 workStepsTranslateEnabled');
    savePluginSettings({ workStepsTranslateEnabled: false }, settingsDir);
    assert.equal(getPluginSettings(settingsDir).workStepsTranslateEnabled, false);
    savePluginSettings({ workStepsTranslateEnabled: true }, settingsDir);
    assert.equal(getPluginSettings(settingsDir).workStepsTranslateEnabled, true);
  } finally {
    fs.rmSync(isoDir, { recursive: true, force: true });
  }
});

// =========================================================================
// 4. 单元测试：i18n-runtime.js 2.41.1 作用域识别与 [data-ag-ws-i18n] 冲突保护
// =========================================================================
test('4. src/i18n/i18n-runtime.js 兼容 2.41.1 作用域并跳过 [data-ag-ws-i18n] 节点', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src', 'i18n', 'i18n-runtime.js'), 'utf8');
  const mirror = fs.readFileSync(path.join(ROOT, 'i18n', 'i18n-runtime.js'), 'utf8');
  assert.equal(src, mirror, 'src/i18n/i18n-runtime.js 与 i18n/i18n-runtime.js 必须完全一致');
  assert.equal(src.includes('agent-response'), true);
  assert.equal(src.includes('assistant-message'), true);
  assert.equal(src.includes('worked-for-collapsible'), true);
  assert.equal(src.includes('data-bubble-side'), true);
  assert.equal(src.includes('data-ag-ws-i18n'), true);
});

// =========================================================================
// 5. 真无头 Chromium E2E（1440×900, 2x DPR）+ 12 行实机步骤 + 4 张高清截图导出
// =========================================================================
// 按原始英文语义动态生成与真实 maskTechnicalTokens 编号完全匹配的模拟 GTX 译文，
// 既走完完整 mask -> GTX [[ACVSEP]] 分隔打包 -> unmask 全链路，又确保端到端确定性零抖动
const RAW_SAMPLE_PAIRS = [
  [
    "First, let's check launcher.log around 21:06:25 and inspect whether LARP_DISABLE_CACHE resolves the clothing flicker in vodka.exe.",
    '首先，我们检查 21:06:25 附近的 launcher.log，并排查 LARP_DISABLE_CACHE 是否能解决 vodka.exe 中的服装闪烁问题.'
  ],
  [
    'locate 21.06.25.02 video, extract 4-frame grid, and inspect 21:06 launcher.log',
    '定位 21.06.25.02 视频、提取 4 帧网格图，并检查 21:06 的 launcher.log'
  ],
  [
    'Video Frame Diagnostician',
    '视频帧诊断员'
  ],
  [
    'fetch exact LARP_* env var workaround from #3270 and verify inside vodka.exe',
    '从 #3270 获取精确的 LARP_* 环境变量绕过方案，并在 vodka.exe 中验证'
  ],
  [
    'search VODKA clothing flicker issues and inspect exact 21:06:25 log lines',
    '搜索 VODKA 服装闪烁问题，并检查 21:06:25 的精确日志行'
  ],
  [
    'fetch VODKA issues #3271/#3836/#3270 and extract full 3.5s frame grid',
    '拉取 VODKA 问题 #3271/#3836/#3270 并提取完整的 3.5s 帧网格'
  ],
  [
    'read full #3836 and #3270 workarounds from VODKA GitHub',
    '从 VODKA GitHub 读取完整的 #3836 与 #3270 绕过方案'
  ]
];

const SAMPLE_TRANSLATION_MAP = (() => {
  const map = {};
  for (const [en, zhWithRawTokens] of RAW_SAMPLE_PAIRS) {
    const { maskedText, tokens } = stepTranslator.maskTechnicalTokens(en);
    let zhMasked = zhWithRawTokens;
    // 将期望中文里的原始技术实体替换为对应 ACVTK*X 锚点，验证真实 unmaskTechnicalTokens 还原能力
    for (let i = 0; i < tokens.length; i++) {
      zhMasked = zhMasked.replace(tokens[i], `ACVTK${i}X`);
    }
    map[maskedText] = zhMasked;
  }
  return map;
})();

function buildMockGtxFetchForE2E() {
  return async (urlStr) => {
    const u = new URL(urlStr);
    const q = u.searchParams.get('q') || '';
    const parts = q.split(/\n\[\[ACVSEP\]\]\n/);
    const outParts = parts.map((p) => {
      const key = p.trim();
      if (SAMPLE_TRANSLATION_MAP[key]) return SAMPLE_TRANSLATION_MAP[key];
      return `已处理：${key}`;
    });
    const joined = outParts.join('\n[[ACVSEP]]\n');
    return {
      ok: true,
      status: 200,
      async text() { return JSON.stringify([[[joined, q]]]); }
    };
  };
}

function buildE2EHtml(workStepsScript, settingsUiCssAndCardHtml) {
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<title>Antigravity Work Steps Live Translation E2E</title>
<style>
  :root {
    color-scheme: dark;
    --bg: #111215;
    --panel: #17191e;
    --border: rgba(255,255,255,0.08);
    --text: #e6e8ee;
    --muted: #8b92a1;
    --soft: #b2b8c6;
    --accent: #3b82f6;
    --code-bg: #0d0f13;
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    width: 1440px;
    min-height: 900px;
    background: radial-gradient(circle at 20% 0%, #191d27 0%, #111215 55%, #0d0e11 100%);
    color: var(--text);
    font-family: "Segoe UI", "Microsoft YaHei UI", "PingFang SC", -apple-system, sans-serif;
    font-size: 14px;
    line-height: 1.55;
    -webkit-font-smoothing: antialiased;
  }
  .shell {
    display: grid;
    grid-template-columns: 1fr;
    max-width: 980px;
    margin: 0 auto;
    padding: 28px 36px 40px;
  }
  .topbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 12px 18px;
    margin-bottom: 18px;
    border-radius: 14px;
    background: rgba(24, 27, 33, 0.92);
    border: 1px solid var(--border);
  }
  .topbar-brand {
    display: flex;
    align-items: center;
    gap: 10px;
    font-weight: 600;
    letter-spacing: 0.2px;
    color: #f3f4f6;
  }
  .dot-live {
    width: 9px; height: 9px; border-radius: 50%;
    background: #38bdf8;
    box-shadow: 0 0 10px rgba(56, 189, 248, 0.8);
  }
  .mode-pill {
    font-size: 12px;
    padding: 4px 10px;
    border-radius: 999px;
    background: rgba(59, 130, 246, 0.14);
    border: 1px solid rgba(59, 130, 246, 0.35);
    color: #93c5fd;
  }
  .chat-card {
    background: rgba(21, 23, 28, 0.94);
    border: 1px solid var(--border);
    border-radius: 16px;
    padding: 22px 26px 26px;
    box-shadow: 0 18px 48px rgba(0, 0, 0, 0.45);
  }
  .user-bubble {
    margin-left: auto;
    max-width: 72%;
    margin-bottom: 20px;
    padding: 11px 16px;
    border-radius: 14px 14px 4px 14px;
    background: #232836;
    border: 1px solid rgba(255,255,255,0.09);
    color: #eef2ff;
    font-size: 13.5px;
  }
  .steps-timeline {
    display: flex;
    flex-direction: column;
    gap: 7px;
    padding: 6px 0 16px;
    border-bottom: 1px solid rgba(255,255,255,0.07);
    margin-bottom: 18px;
  }
  .step-row {
    display: flex;
    align-items: center;
    gap: 8px;
    color: var(--soft);
    font-size: 13.5px;
    min-height: 24px;
    padding: 2px 6px;
    border-radius: 8px;
  }
  .step-row.is-thought { color: #8c95a6; }
  .step-row.is-running {
    background: rgba(56, 189, 248, 0.08);
    border: 1px solid rgba(56, 189, 248, 0.18);
    color: #dce6f5;
    padding: 5px 10px;
  }
  .step-row.is-working { color: #9ca3af; font-weight: 500; }
  .step-duration {
    margin-left: auto;
    color: #7d8699;
    font-variant-numeric: tabular-nums;
    font-size: 12.5px;
    white-space: nowrap;
  }
  .step-chevron {
    color: #6b7280;
    flex-shrink: 0;
  }
  .step-sun-icon {
    width: 15px;
    height: 15px;
    color: #60a5fa;
    flex-shrink: 0;
    vertical-align: -2px;
  }
  .thought-collapsible-body {
    margin: 2px 0 6px 14px;
    padding: 10px 14px;
    border-left: 2px solid rgba(96, 165, 250, 0.4);
    background: rgba(255,255,255,0.025);
    border-radius: 0 10px 10px 0;
    color: #9aa3b4;
    font-size: 13px;
  }
  .thought-collapsible-body p { margin: 0; }
  .markdown-body {
    color: #e6e8ee;
    font-size: 14px;
    line-height: 1.65;
  }
  .markdown-body h3 {
    margin: 0 0 8px;
    font-size: 15px;
    color: #f8fafc;
  }
  .markdown-body p { margin: 0 0 10px; }
  .markdown-body pre {
    margin: 0;
    padding: 12px 14px;
    border-radius: 10px;
    background: var(--code-bg);
    border: 1px solid rgba(255,255,255,0.08);
    font-family: "Cascadia Code", Consolas, monospace;
    font-size: 12.5px;
    color: #93c5fd;
    overflow-x: auto;
  }
  .markdown-body code {
    font-family: "Cascadia Code", Consolas, monospace;
    background: rgba(255,255,255,0.07);
    padding: 1px 5px;
    border-radius: 4px;
    font-size: 12.5px;
  }
  #settings-view-wrap {
    display: none;
    max-width: 880px;
    margin: 0 auto;
    padding: 36px;
  }
  #settings-view-wrap.is-visible { display: block; }
  #chat-view-wrap.is-hidden { display: none; }
  .settings-stage-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 18px;
  }
  .settings-stage-title {
    font-size: 20px;
    font-weight: 600;
    color: #f3f4f6;
  }
  .settings-stage-sub {
    font-size: 12.5px;
    color: #9ca3af;
  }
  .ag-ns-group { display: block !important; }
  .ag-ns-group-title {
    font-size: 14px;
    font-weight: 600;
    color: #d1d5db;
    margin: 0 0 10px;
  }
  .ag-ns-card {
    background: #17191e;
    border: 1px solid rgba(255,255,255,0.1);
    border-radius: 14px;
    overflow: hidden;
    box-shadow: 0 16px 42px rgba(0,0,0,0.45);
  }
  .ag-ns-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    padding: 16px 20px;
    border-bottom: 1px solid rgba(255,255,255,0.07);
  }
  .ag-ns-row:last-child { border-bottom: none; }
  .ag-ns-row-stack { flex-direction: column; align-items: stretch; gap: 12px; }
  #ag-ns-row-work-steps-i18n {
    background: linear-gradient(90deg, rgba(59,130,246,0.12) 0%, rgba(56,189,248,0.04) 100%);
    box-shadow: inset 3px 0 0 #38bdf8;
  }
  .ag-ns-row-title { font-size: 14px; font-weight: 600; color: #f3f4f6; margin-bottom: 3px; }
  .ag-ns-row-desc { font-size: 12.5px; color: #9ca3af; line-height: 1.5; }
  .ag-ns-pill {
    font-size: 12px; padding: 3px 10px; border-radius: 999px;
    background: rgba(34, 197, 94, 0.14); color: #86efac; border: 1px solid rgba(34, 197, 94, 0.3);
  }
  .ag-ns-seg {
    display: inline-flex; background: #101216; border: 1px solid rgba(255,255,255,0.1);
    border-radius: 9px; padding: 3px; gap: 3px;
  }
  .ag-ns-seg-btn {
    background: transparent; border: none; color: #9ca3af; padding: 5px 12px;
    border-radius: 7px; font-size: 12.5px; cursor: pointer;
  }
  .ag-ns-seg-btn.is-active { background: #262b36; color: #f8fafc; font-weight: 500; }
  .ag-ns-btn {
    border: 1px solid rgba(255,255,255,0.12); background: #232732; color: #e5e7eb;
    padding: 6px 14px; border-radius: 8px; font-size: 12.5px; cursor: pointer;
  }
  .ag-ns-btn.is-primary { background: #2563eb; border-color: #3b82f6; color: #fff; }
  .ag-ns-select {
    background: #101216; color: #e5e7eb; border: 1px solid rgba(255,255,255,0.14);
    border-radius: 8px; padding: 6px 12px; font-size: 13px;
  }
  .ag-ns-switch {
    position: relative;
    width: 44px; height: 24px;
    border-radius: 999px;
    border: 1px solid rgba(255,255,255,0.16);
    background: #2b303c;
    cursor: pointer;
    transition: background 0.18s ease, border-color 0.18s ease;
    padding: 0;
    flex-shrink: 0;
  }
  .ag-ns-switch::after {
    content: "";
    position: absolute;
    top: 2px; left: 2px;
    width: 18px; height: 18px;
    border-radius: 50%;
    background: #e5e7eb;
    transition: transform 0.18s cubic-bezier(0.22, 1, 0.36, 1);
  }
  .ag-ns-switch.is-on {
    background: #2563eb;
    border-color: #3b82f6;
  }
  .ag-ns-switch.is-on::after {
    transform: translateX(20px);
    background: #ffffff;
  }
  .ag-ns-control { display: flex; align-items: center; gap: 10px; }
  .ag-ns-switch-state { font-size: 12px; color: #86efac; }
</style>
</head>
<body>
  <div id="chat-view-wrap" class="shell">
    <div class="topbar" data-ag-ws-owned="true">
      <div class="topbar-brand">
        <span class="dot-live"></span>
        <span>Antigravity 2.41.1 · Live Work Steps & Thought Localization</span>
      </div>
      <span id="e2e-state-pill" class="mode-pill">Original English</span>
    </div>

    <div class="chat-card">
      <div class="user-bubble" data-testid="user-message" data-role="user" data-bubble-side="right">
        帮我排查 21:06 录像里 VODKA 服装闪烁问题，核对 launcher.log 和 GitHub #3270/#3836 绕过方案.
      </div>

      <div id="agent-turn" data-testid="agent-response" data-role="assistant" data-bubble-side="left">
        <div class="steps-timeline" data-testid="worked-for-collapsible">
          <!-- 1. Thought for 20s + 展开的英文思考碎碎念 -->
          <div class="step-row is-thought" id="step-01">Thought for 20s ›</div>
          <div class="thought-collapsible-body" id="thought-body-01" data-testid="thought-content">
            <p id="thought-para-01">First, let's check launcher.log around 21:06:25 and inspect whether LARP_DISABLE_CACHE resolves the clothing flicker in vodka.exe.</p>
          </div>

          <!-- 2. Ran locate ... (单文本节点) -->
          <div class="step-row" id="step-02">Ran locate 21.06.25.02 video, extract 4-frame grid, and inspect 21:06 launcher.log ›</div>

          <!-- 3. Thought for 13s -->
          <div class="step-row is-thought" id="step-03">Thought for 13s ›</div>

          <!-- 4. Started + SVG ☉ + Video Frame Diagnostician -->
          <div class="step-row" id="step-04">
            <span>Started</span>
            <svg id="sun-svg-04" class="step-sun-icon" viewBox="0 0 16 16" fill="none" aria-label="subagent">
              <circle cx="8" cy="8" r="6" stroke="currentColor" stroke-width="1.4"/>
              <circle cx="8" cy="8" r="2" fill="currentColor"/>
            </svg>
            <span id="step-04-role">Video Frame Diagnostician</span>
          </div>

          <!-- 5. Running fetch ... + 1m 7s + ⌄ SVG -->
          <div class="step-row is-running" id="step-05">
            <span id="step-05-verb">Running</span>
            <span id="step-05-desc">fetch exact LARP_* env var workaround from #3270 and verify inside vodka.exe</span>
            <span id="step-05-dur" class="step-duration">1m 7s</span>
            <svg id="chev-svg-05" class="step-chevron" width="14" height="14" viewBox="0 0 16 16" fill="none"><path d="M4 6l4 4 4-4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
          </div>

          <!-- 6. Ran search ... -->
          <div class="step-row" id="step-06">Ran search VODKA clothing flicker issues and inspect exact 21:06:25 log lines ›</div>

          <!-- 7. Ran fetch ... -->
          <div class="step-row" id="step-07">Ran fetch VODKA issues #3271/#3836/#3270 and extract full 3.5s frame grid ›</div>

          <!-- 8. Thought for 12s -->
          <div class="step-row is-thought" id="step-08">Thought for 12s ›</div>

          <!-- 9. Ran read ... -->
          <div class="step-row" id="step-09">Ran read full #3836 and #3270 workarounds from VODKA GitHub ›</div>

          <!-- 10. Message from Video Frame Diagnostician (research) -->
          <div class="step-row" id="step-10">Message from Video Frame Diagnostician (research) ›</div>

          <!-- 11. Thought for 16s -->
          <div class="step-row is-thought" id="step-11">Thought for 16s ›</div>

          <!-- 12. Working -->
          <div class="step-row is-working" id="step-12">Working</div>
        </div>

        <!-- 思考折叠块外部的助手正式 Markdown 回复正文（严格禁区，绝不得误翻！） -->
        <div id="final-markdown" class="markdown-body" data-markdown-root="true">
          <h3>Verification Summary (Protected Assistant Markdown)</h3>
          <p id="protected-md-p">Keep original English reply untouched: Thought for 20s and Running inside assistant markdown must stay intact with <code>LARP_DISABLE_CACHE=1</code>.</p>
          <pre id="protected-code-block"><code>LARP_DISABLE_CACHE=1 vodka.exe --headless --log=launcher.log</code></pre>
        </div>
      </div>
    </div>
  </div>

  <div id="settings-view-wrap">
    <div class="settings-stage-header">
      <div>
        <div class="settings-stage-title">Antigravity Context Viewer · 外观与语言设置</div>
        <div class="settings-stage-sub">实时工作步骤与思考过程汉化开关配置面板</div>
      </div>
      <span class="mode-pill">设置页实机验证</span>
    </div>
    ${settingsUiCssAndCardHtml}
  </div>

  <script>
    window.__AGY_I18N_STATE__ = { enabled: true };
  </script>
  <script>${workStepsScript}</script>
  <script>
    (function () {
      const api = window.AGWorkStepsTranslator;
      let ctrl = null;
      window.__e2e = {
        init(enabled) {
          if (ctrl) ctrl.dispose();
          ctrl = api.createWorkStepsTranslatorController({
            document,
            window,
            enabled: Boolean(enabled),
            forceActiveForTest: true,
            microBatchDelayMs: 25,
            streamDebounceMs: 60,
            getTargetLang: () => 'zh-CN',
            translateBatch: async (payload) => {
              const res = await fetch('/api/translate-work-steps', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
              });
              return await res.json();
            }
          });
          ctrl.start();
          document.getElementById('e2e-state-pill').textContent = enabled ? '已开启实时步骤汉化' : '原始英文（未开启）';
        },
        setEnabled(enabled) {
          if (!ctrl) this.init(enabled);
          else ctrl.setEnabled(Boolean(enabled));
          const sw = document.getElementById('ag-ns-sw-workStepsTranslateEnabled');
          if (sw) {
            sw.classList.toggle('is-on', Boolean(enabled));
            sw.setAttribute('aria-checked', enabled ? 'true' : 'false');
          }
          document.getElementById('e2e-state-pill').textContent = enabled ? '已开启实时步骤汉化' : '已关闭 · 100% 无损还原英文';
        },
        showSettingsView(show) {
          document.getElementById('chat-view-wrap').classList.toggle('is-hidden', Boolean(show));
          document.getElementById('settings-view-wrap').classList.toggle('is-visible', Boolean(show));
          const badge = document.getElementById('ag-ns-i18n-badge');
          if (badge) badge.textContent = '当前是简体中文客户端';
          const desc = document.getElementById('ag-ns-i18n-desc');
          if (desc) desc.textContent = '桌面端中文界面运行中，可按需一键切换回原版英文.';
          const btnZh = document.getElementById('ag-ns-btn-client-zh');
          const btnEn = document.getElementById('ag-ns-btn-client-en');
          if (btnZh && btnEn) {
            btnZh.classList.add('is-active'); btnZh.setAttribute('aria-checked', 'true');
            btnEn.classList.remove('is-active'); btnEn.setAttribute('aria-checked', 'false');
          }
        },
        clickSettingsSwitch() {
          const sw = document.getElementById('ag-ns-sw-workStepsTranslateEnabled');
          const next = !(sw && sw.getAttribute('aria-checked') === 'true');
          this.setEnabled(next);
          return next;
        },
        getSnapshot() {
          const ids = [
            'step-01', 'thought-para-01', 'step-02', 'step-03', 'step-04',
            'step-05', 'step-06', 'step-07', 'step-08', 'step-09', 'step-10', 'step-11', 'step-12',
            'protected-md-p', 'protected-code-block'
          ];
          const map = {};
          for (const id of ids) {
            const el = document.getElementById(id);
            map[id] = el ? el.textContent.replace(/\\s+/g, ' ').trim() : '';
          }
          map.sunSvgIntact = Boolean(document.getElementById('sun-svg-04') && document.getElementById('sun-svg-04').tagName.toLowerCase() === 'svg');
          map.chevSvgIntact = Boolean(document.getElementById('chev-svg-05') && document.getElementById('chev-svg-05').tagName.toLowerCase() === 'svg');
          map.stats = ctrl ? ctrl.getStats() : null;
          return map;
        }
      };
    })();
  </script>
</body>
</html>`;
}

test('5. 真无头 Chromium E2E：12 行实机步骤 + 展开思考 + Markdown 禁区 + 设置开关 + 无损还原 + 4 张高清截图', { timeout: 60000 }, async (t) => {
  const browserBin = findBrowserExecutable();
  if (!browserBin) {
    t.skip('未检测到本机 Chrome/Edge 可执行文件，跳过真浏览器 E2E');
    return;
  }

  const workStepsSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'work-steps-translator.js'), 'utf8');
  const settingsUiSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'context-settings-ui.js'), 'utf8');
  const i18nCardMatch = settingsUiSrc.match(/<div id="ag-ns-sec-i18n"[\s\S]*?<\/div>\s*<\/div>\s*<\/div>/);
  assert.ok(i18nCardMatch, '必须从 context-settings-ui.js 提取到真实的 #ag-ns-sec-i18n 卡片 HTML');
  assert.equal(i18nCardMatch[0].includes('ag-ns-row-work-steps-i18n'), true, '#ag-ns-sec-i18n 必须包含新增的实时步骤汉化开关行');
  assert.equal(i18nCardMatch[0].includes('ag-ns-sw-workStepsTranslateEnabled'), true);

  const html = buildE2EHtml(workStepsSrc, i18nCardMatch[0].replace(' hidden>', '>'));
  const isoProfileDir = makeIsolatedDir('ws-chromium-profile');
  const isoTmpDir = makeIsolatedDir('ws-chromium-tmp');
  const mockGtxFetch = buildMockGtxFetchForE2E();
  stepTranslator.clearWorkStepsTranslationCacheForTest();

  let server = null;
  let browserProc = null;
  let cdp = null;

  try {
    // 本地 HTTP 测试桥：服务测试页并直接挂载真实 meter-step-translator.js
    server = http.createServer(async (req, res) => {
      if (req.url === '/' && req.method === 'GET') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(html);
        return;
      }
      if (req.url === '/api/translate-work-steps' && req.method === 'POST') {
        let body = '';
        req.on('data', (c) => { body += c; });
        req.on('end', async () => {
          try {
            const payload = JSON.parse(body || '{}');
            const out = await stepTranslator.translateWorkStepsBatchAsync(payload, {
              fetch: mockGtxFetch,
              disableDiskCache: true
            });
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify(out));
          } catch (err) {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: false, error: err.message }));
          }
        });
        return;
      }
      res.writeHead(404);
      res.end('Not Found');
    });

    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;
    const pageUrl = `http://127.0.0.1:${port}/`;

    // 挑选独立调试端口并严格清空代理环境变量 + 隔离 TEMP/TMP
    const debugPort = await new Promise((resolve) => {
      const s = http.createServer();
      s.listen(0, '127.0.0.1', () => {
        const p = s.address().port;
        s.close(() => resolve(p));
      });
    });

    const childEnv = { ...process.env, TEMP: isoTmpDir, TMP: isoTmpDir };
    for (const k of ['HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'http_proxy', 'https_proxy', 'all_proxy']) {
      delete childEnv[k];
    }

    browserProc = spawn(
      browserBin,
      [
        '--headless=new',
        '--disable-gpu',
        '--no-sandbox',
        '--no-first-run',
        '--no-default-browser-check',
        '--no-proxy-server',
        '--window-size=1440,900',
        `--remote-debugging-port=${debugPort}`,
        `--user-data-dir=${isoProfileDir}`,
        pageUrl
      ],
      { env: childEnv, stdio: 'ignore', windowsHide: true }
    );

    // 等待 CDP 就绪并连接页面目标
    let targetWs = null;
    const deadline = Date.now() + 15000;
    while (Date.now() < deadline && !targetWs) {
      try {
        const resp = await fetch(`http://127.0.0.1:${debugPort}/json/list`);
        if (resp.ok) {
          const list = await resp.json();
          const pageTarget = list.find((item) => item.type === 'page' && item.webSocketDebuggerUrl);
          if (pageTarget) targetWs = pageTarget.webSocketDebuggerUrl;
        }
      } catch { }
      if (!targetWs) await new Promise((r) => setTimeout(r, 120));
    }
    assert.ok(targetWs, '必须成功连接无头 Chromium CDP');

    cdp = new CdpClient(targetWs);
    await cdp.connect();
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 900,
      deviceScaleFactor: 2,
      mobile: false
    });

    await waitFor(cdp, 'Boolean(window.__e2e && document.getElementById("step-12"))');

    const saveShot = async (fileName) => {
      if (!SCREENSHOT_DIR) return;
      fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
      const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
      const targetPath = path.join(SCREENSHOT_DIR, fileName);
      fs.writeFileSync(targetPath, Buffer.from(shot.data, 'base64'));
      assert.ok(fs.statSync(targetPath).size > 15000, `截图 ${fileName} 大小异常偏小`);
    };

    // 状态 1：未开启（原始英文基线）
    await cdp.evaluate('window.__e2e.init(false)');
    const beforeSnap = await cdp.evaluate('window.__e2e.getSnapshot()');
    assert.equal(beforeSnap['step-01'], 'Thought for 20s ›');
    assert.equal(beforeSnap['step-12'], 'Working');
    await saveShot('01-before-english-work-steps.png');

    // 状态 2：开启实时工作步骤与思考过程汉化
    await cdp.evaluate('window.__e2e.setEnabled(true)');
    await waitFor(
      cdp,
      `(() => {
        const s = window.__e2e.getSnapshot();
        return s['step-01'].includes('已思考 20 秒')
          && s['thought-para-01'].includes('首先')
          && s['step-02'].includes('已运行') && s['step-02'].includes('视频')
          && s['step-04'].includes('已启动') && s['step-04'].includes('视频帧诊断员')
          && s['step-05'].includes('正在运行') && s['step-05'].includes('1 分 7 秒') && s['step-05'].includes('环境变量')
          && s['step-06'].includes('服装闪烁')
          && s['step-07'].includes('拉取 VODKA 问题')
          && s['step-09'].includes('绕过方案')
          && s['step-10'].includes('来自 视频帧诊断员 (研究代理) 的消息')
          && s['step-12'] === '工作中';
      })()`,
      10000
    );

    const afterSnap = await cdp.evaluate('window.__e2e.getSnapshot()');
    // 校验 12 行 + 展开思考 + 技术实体 + 图标 + 禁区
    assert.equal(afterSnap['step-01'], '已思考 20 秒 ›');
    assert.equal(afterSnap['thought-para-01'].includes('launcher.log'), true);
    assert.equal(afterSnap['thought-para-01'].includes('21:06:25'), true);
    assert.equal(afterSnap['thought-para-01'].includes('LARP_DISABLE_CACHE'), true);
    assert.equal(afterSnap['thought-para-01'].includes('vodka.exe'), true);

    assert.equal(afterSnap['step-02'].includes('21.06.25.02'), true);
    assert.equal(afterSnap['step-02'].includes('21:06'), true);
    assert.equal(afterSnap['step-02'].includes('launcher.log'), true);
    assert.equal(afterSnap['step-02'].endsWith('›'), true);

    assert.equal(afterSnap['step-03'], '已思考 13 秒 ›');
    assert.equal(afterSnap['step-04'].includes('已启动'), true);
    assert.equal(afterSnap['step-04'].includes('视频帧诊断员'), true);
    assert.equal(afterSnap.sunSvgIntact, true, '☉ SVG 图标必须完整保留');

    assert.equal(afterSnap['step-05'].includes('正在运行'), true);
    assert.equal(afterSnap['step-05'].includes('LARP_*'), true);
    assert.equal(afterSnap['step-05'].includes('#3270'), true);
    assert.equal(afterSnap['step-05'].includes('vodka.exe'), true);
    assert.equal(afterSnap['step-05'].includes('1 分 7 秒'), true);
    assert.equal(afterSnap.chevSvgIntact, true, '⌄ 箭头 SVG 必须完整保留');

    assert.equal(afterSnap['step-06'].includes('21:06:25'), true);
    assert.equal(afterSnap['step-07'].includes('#3271/#3836/#3270'), true);
    assert.equal(afterSnap['step-08'], '已思考 12 秒 ›');
    assert.equal(afterSnap['step-09'].includes('#3836'), true);
    assert.equal(afterSnap['step-09'].includes('#3270'), true);
    assert.equal(afterSnap['step-10'], '来自 视频帧诊断员 (研究代理) 的消息 ›');
    assert.equal(afterSnap['step-11'], '已思考 16 秒 ›');
    assert.equal(afterSnap['step-12'], '工作中');

    // 严格禁区断言：思考折叠块外部的助手 Markdown 正文与代码块 100% 零误伤
    assert.equal(afterSnap['protected-md-p'], beforeSnap['protected-md-p'], '正式 Markdown 回复正文绝不得被误翻译');
    assert.equal(afterSnap['protected-code-block'], beforeSnap['protected-code-block'], '代码块绝不得被误翻译');

    await saveShot('02-after-chinese-work-steps-and-thought.png');

    // 状态 3：切换至设置页视图截图（客户端界面语言与品牌卡片 + 实时工作步骤汉化开关）
    await cdp.evaluate('window.__e2e.showSettingsView(true)');
    await new Promise((r) => setTimeout(r, 120));
    await saveShot('03-settings-work-steps-switch-ui.png');

    // 状态 4：点击开关关闭，切回对话视图校验 100% 无损还原原始英文
    const nextState = await cdp.evaluate('window.__e2e.clickSettingsSwitch()');
    assert.equal(nextState, false, '点击已开启开关后应切换为关闭');
    await cdp.evaluate('window.__e2e.showSettingsView(false)');
    await new Promise((r) => setTimeout(r, 120));

    const restoredSnap = await cdp.evaluate('window.__e2e.getSnapshot()');
    for (const id of [
      'step-01', 'thought-para-01', 'step-02', 'step-03', 'step-04',
      'step-05', 'step-06', 'step-07', 'step-08', 'step-09', 'step-10', 'step-11', 'step-12',
      'protected-md-p', 'protected-code-block'
    ]) {
      assert.equal(restoredSnap[id], beforeSnap[id], `关闭开关后节点 ${id} 必须 100% 还原为原始英文`);
    }
    await saveShot('04-toggled-off-lossless-restored.png');
    assert.equal(cdp.exceptions.length, 0, `页面不得存在未捕获异常: ${JSON.stringify(cdp.exceptions)}`);
  } finally {
    try { cdp?.close(); } catch { }
    try {
      if (browserProc && !browserProc.killed) {
        browserProc.kill();
      }
    } catch { }
    try { server?.close(); } catch { }
    // 等待子进程释放文件句柄后再彻底删除隔离目录
    await new Promise((r) => setTimeout(r, 400));
    for (const dir of [isoProfileDir, isoTmpDir]) {
      for (let attempt = 0; attempt < 5; attempt++) {
        try {
          fs.rmSync(dir, { recursive: true, force: true });
          break;
        } catch {
          await new Promise((r) => setTimeout(r, 250));
        }
      }
    }
  }
});
