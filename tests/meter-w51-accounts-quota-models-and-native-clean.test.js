'use strict';
process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT_DIR = path.resolve(__dirname, '..');
const { fetchAccountQuotaViaCloudCode } = require(path.join(ROOT_DIR, 'lib', 'meter-accounts'));

function loadContextSettingsSortApi() {
  const src = fs.readFileSync(path.join(ROOT_DIR, 'src', 'renderer', 'context-settings-ui.js'), 'utf8');
  const marker = '  return exportedApi;\n})();';
  const idx = src.lastIndexOf(marker);
  assert.ok(idx > 0, 'context-settings-ui.js 应包含标准导出尾锚点');
  const instrumented = src.slice(0, idx)
    + '  exportedApi.__w51SortApi = { sortAccountsByMode, computeGeminiFastestResetSortMeta };\n'
    + src.slice(idx);
  const mod = { exports: {} };
  const sandbox = {
    module: mod,
    exports: mod.exports,
    require,
    console,
    Date,
    Math,
    Number,
    String,
    Boolean,
    Array,
    Object,
    Map,
    Set,
    RegExp,
    JSON,
    Intl,
    URL,
    Promise,
    setTimeout,
    clearTimeout,
    globalThis: {}
  };
  sandbox.globalThis = sandbox;
  sandbox.window = sandbox;
  vm.runInNewContext(instrumented, sandbox, { filename: 'context-settings-ui.w51.vm.js' });
  const api = mod.exports?.AGContextSettingsUI?.__w51SortApi;
  assert.ok(api && typeof api.sortAccountsByMode === 'function' && typeof api.computeGeminiFastestResetSortMeta === 'function');
  return api;
}

function scanJsComments(src) {
  const hits = [];
  let line = 1;
  let state = 'code';
  let quote = '';
  const tmplBraceStack = [];
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    const next = src[i + 1] || '';
    if (ch === '\n') {
      if (state === 'line') state = 'code';
      line += 1;
      continue;
    }
    if (state === 'line') continue;
    if (state === 'block') {
      if (ch === '*' && next === '/') {
        state = 'code';
        i += 1;
      }
      continue;
    }
    if (state === 'str') {
      if (ch === '\\') {
        i += 1;
        continue;
      }
      if (ch === quote) state = 'code';
      continue;
    }
    if (state === 'tmpl') {
      if (ch === '\\') {
        i += 1;
        continue;
      }
      if (ch === '`') {
        state = 'code';
        continue;
      }
      if (ch === '$' && next === '{') {
        tmplBraceStack.push(0);
        state = 'code';
        i += 1;
        continue;
      }
      continue;
    }
    if (state === 'regex') {
      if (ch === '\\') {
        i += 1;
        continue;
      }
      if (ch === '[') {
        state = 'regex_class';
        continue;
      }
      if (ch === '/') {
        state = 'code';
        continue;
      }
      continue;
    }
    if (state === 'regex_class') {
      if (ch === '\\') {
        i += 1;
        continue;
      }
      if (ch === ']') {
        state = 'regex';
        continue;
      }
      continue;
    }
    if (ch === '\'' || ch === '"') {
      state = 'str';
      quote = ch;
      continue;
    }
    if (ch === '`') {
      state = 'tmpl';
      continue;
    }
    if (tmplBraceStack.length > 0) {
      if (ch === '{') {
        tmplBraceStack[tmplBraceStack.length - 1] += 1;
        continue;
      }
      if (ch === '}') {
        if (tmplBraceStack[tmplBraceStack.length - 1] === 0) {
          tmplBraceStack.pop();
          state = 'tmpl';
        } else {
          tmplBraceStack[tmplBraceStack.length - 1] -= 1;
        }
        continue;
      }
    }
    if (ch === '/' && next === '/') {
      const end = src.indexOf('\n', i);
      hits.push({ line, kind: 'line', snippet: src.slice(i, end === -1 ? src.length : end).slice(0, 80) });
      state = 'line';
      i += 1;
      continue;
    }
    if (ch === '/' && next === '*') {
      hits.push({ line, kind: 'block', snippet: src.slice(i, i + 80) });
      state = 'block';
      i += 1;
      continue;
    }
    if (ch === '/') {
      const prev = src.slice(Math.max(0, i - 32), i).trimEnd();
      const last = prev[prev.length - 1] || '';
      if (
        !prev
        || '([{:;,=!?&|+-*~^%<>'.includes(last)
        || /\b(?:return|case|throw|typeof|void|delete|in|of|instanceof|new|yield|await)$/.test(prev)
      ) {
        state = 'regex';
      }
    }
  }
  return hits;
}

function scanRustComments(src) {
  const hits = [];
  let line = 1;
  let state = 'code';
  let blockDepth = 0;
  let rawHashes = 0;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    const next = src[i + 1] || '';
    if (ch === '\n') {
      if (state === 'line') state = 'code';
      line += 1;
      continue;
    }
    if (state === 'line') continue;
    if (state === 'block') {
      if (ch === '/' && next === '*') {
        blockDepth += 1;
        i += 1;
        continue;
      }
      if (ch === '*' && next === '/') {
        blockDepth -= 1;
        i += 1;
        if (blockDepth === 0) state = 'code';
        continue;
      }
      continue;
    }
    if (state === 'str') {
      if (ch === '\\') {
        i += 1;
        continue;
      }
      if (ch === '"') state = 'code';
      continue;
    }
    if (state === 'raw_str') {
      if (ch === '"') {
        let closed = true;
        for (let k = 0; k < rawHashes; k++) {
          if (src[i + 1 + k] !== '#') {
            closed = false;
            break;
          }
        }
        if (closed) {
          i += rawHashes;
          state = 'code';
        }
      }
      continue;
    }
    if (state === 'char') {
      if (ch === '\\') {
        i += 1;
        continue;
      }
      if (ch === '\'') state = 'code';
      continue;
    }
    if ((ch === 'r' || (ch === 'b' && next === 'r')) && (i === 0 || !/[A-Za-z0-9_]/.test(src[i - 1]))) {
      let j = ch === 'b' ? i + 2 : i + 1;
      let hashes = 0;
      while (src[j] === '#') {
        hashes += 1;
        j += 1;
      }
      if (src[j] === '"') {
        rawHashes = hashes;
        i = j;
        state = 'raw_str';
        continue;
      }
    }
    if (ch === 'b' && next === '"' && (i === 0 || !/[A-Za-z0-9_]/.test(src[i - 1]))) {
      state = 'str';
      i += 1;
      continue;
    }
    if (ch === '"') {
      state = 'str';
      continue;
    }
    if (ch === '\'' && (next === '\\' || src[i + 2] === '\'')) {
      state = 'char';
      continue;
    }
    if (ch === '/' && next === '/') {
      const end = src.indexOf('\n', i);
      hits.push({ line, kind: 'line', snippet: src.slice(i, end === -1 ? src.length : end).slice(0, 80) });
      state = 'line';
      i += 1;
      continue;
    }
    if (ch === '/' && next === '*') {
      hits.push({ line, kind: 'block', snippet: src.slice(i, i + 80) });
      blockDepth = 1;
      state = 'block';
      i += 1;
      continue;
    }
  }
  return hits;
}

function makeCloudCodeDualWindowMockFetch(opts) {
  const {
    projectId,
    paidTier,
    modelIds,
    models,
    summaryGroups
  } = opts;
  return async (url) => {
    const u = String(url || '');
    if (u.includes(':loadCodeAssist')) {
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          cloudaicompanion_project: { id: projectId },
          paid_tier: paidTier,
          allowed_tiers: [{ id: 'free-tier', is_default: true }]
        })
      };
    }
    if (u.includes(':fetchAvailableModels')) {
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          agent_model_sorts: [{ groups: [{ model_ids: modelIds }] }],
          models
        })
      };
    }
    if (u.includes(':retrieveUserQuotaSummary')) {
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ groups: summaryGroups })
      };
    }
    return { ok: false, status: 404, text: async () => '{}' };
  };
}

test('W51-2-1: CloudCode snake_case 双窗(5h/7d)分池保持唯一模型去重、过滤 is_internal/is_disabled 且按权限合成 Orchestrator', async () => {
  const baseNow = Date.parse('2026-12-26T00:00:00.000Z');
  const reset5h = '2026-12-26T04:00:00.000Z';
  const reset7d = '2026-12-31T00:00:00.000Z';

  const resNeon = await fetchAccountQuotaViaCloudCode('tok-w51-neon', {
    nowMs: baseNow,
    baseUrl: 'https://daily-cloudcode-pa.googleapis.com',
    fetch: makeCloudCodeDualWindowMockFetch({
      projectId: 'proj-w51-neon',
      paidTier: { id: 'g1-ultra-tier', display_name: 'Google AI Ultra', quota_multiplier: 20 },
      modelIds: ['gemini-4-neon', 'claude-opus-5-5'],
      models: {
        'gemini-4-neon': {
          display_name: 'Gemini 4 Neon',
          model: 'gemini-4-neon',
          quota_info: { remainingFraction: 0.85, resetTime: reset5h }
        },
        'claude-opus-5-5': {
          display_name: 'Claude Opus 5.5',
          model: 'claude-opus-5-5',
          quota_info: { remainingFraction: 0.72, resetTime: reset5h }
        },
        'internal-debug-model': {
          display_name: 'Internal Debug',
          is_internal: true,
          quota_info: { remainingFraction: 1, resetTime: reset5h }
        },
        'disabled-shadow-model': {
          display_name: 'Disabled Shadow',
          is_disabled: true,
          quota_info: { remainingFraction: 1, resetTime: reset5h }
        }
      },
      summaryGroups: [
        {
          group_id: 'gemini-main',
          display_name: 'Gemini',
          buckets: [
            { bucket_id: '5h', window: '5h', remaining_fraction: 0.85, reset_time: reset5h },
            { bucket_id: '7d', window: '7d', remaining_fraction: 0.90, reset_time: reset7d }
          ]
        },
        {
          group_id: '3p-pool',
          display_name: 'Claude / 3P',
          buckets: [
            { bucket_id: '5h', window: '5h', remaining_fraction: 0.72, reset_time: reset5h }
          ]
        }
      ]
    })
  });

  assert.equal(resNeon.projectId, 'proj-w51-neon');
  assert.equal(resNeon.tierCode, 'ULTRA');
  assert.equal(resNeon.tierName, 'Google AI Ultra 20x');

  const pools = resNeon.snapshot?.pools || [];
  const gemPool = pools.find((p) => p.poolKey === 'shared_gemini_main');
  const pool3p = pools.find((p) => p.poolKey === 'shared_3p_pool');
  assert.ok(gemPool, '应包含 shared_gemini_main 主池');
  assert.ok(pool3p, '应包含 shared_3p_pool 第三方池');

  const gem5h = (gemPool.buckets || []).find((b) => b.windowKey === '5h');
  const gem7d = (gemPool.buckets || []).find((b) => b.windowKey === 'weekly');
  assert.ok(gem5h && gem5h.remainingFraction === 0.85 && gem5h.resetTimeIso === reset5h, 'shared_gemini_main 应完整保留 5h 窗口');
  assert.ok(gem7d && gem7d.remainingFraction === 0.90 && gem7d.resetTimeIso === reset7d, 'shared_gemini_main 应完整保留 7d 周窗口');

  const allModels = pools.flatMap((p) => Array.isArray(p.models) ? p.models : []);
  const allProductKeys = allModels.map((m) => m.productKey);
  assert.equal(new Set(allProductKeys).size, allProductKeys.length, '各池挂载模型的 productKey 应全局唯一');

  const allModelIds = allModels.flatMap((m) => Array.isArray(m.modelIds) ? m.modelIds : []);
  const uniqueModelIds = Array.from(new Set(allModelIds));
  assert.equal(uniqueModelIds.length, allModelIds.length, '各池挂载模型的 modelId 应全局唯一无重复');
  assert.ok(
    !allModels.some((m) => [m.productKey, m.productLabel, ...(m.modelIds || []), ...(m.aliases || [])].join(' ').toLowerCase().match(/internal|disabled/)),
    'is_internal 与 is_disabled 模型不得出现在任意池模型列表中'
  );
  assert.ok(
    !(resNeon.snapshot?.availableModels || []).some((label) => /internal|disabled/i.test(String(label || ''))),
    'availableModels 不得泄露 internal 或 disabled 模型'
  );
  assert.deepEqual(
    uniqueModelIds.filter((id) => id !== 'gemini-pro-orchestrator-neon'),
    ['gemini-4-neon', 'claude-opus-5-5'],
    '服务端非内部核心模型应精确为 gemini-4-neon 与 claude-opus-5-5'
  );
  const orchInGem = (gemPool.models || []).find((m) => (m.modelIds || []).includes('gemini-pro-orchestrator-neon'));
  assert.ok(orchInGem && orchInGem.remainingFraction === 0.85, '自动合成的 Orchestrator (Neon) 应归属 shared_gemini_main 并继承 Neon 配额');

  const resNoNeon = await fetchAccountQuotaViaCloudCode('tok-w51-hydrogen', {
    nowMs: baseNow,
    baseUrl: 'https://daily-cloudcode-pa.googleapis.com',
    fetch: makeCloudCodeDualWindowMockFetch({
      projectId: 'proj-w51-hydrogen',
      paidTier: { id: 'g1-pro-tier', display_name: 'Google AI Pro' },
      modelIds: ['gemini-4-hydrogen', 'claude-opus-5-5'],
      models: {
        'gemini-4-hydrogen': {
          display_name: 'Gemini 4 Hydrogen',
          model: 'gemini-4-hydrogen',
          quota_info: { remainingFraction: 0.66, resetTime: reset5h }
        },
        'claude-opus-5-5': {
          display_name: 'Claude Opus 5.5',
          model: 'claude-opus-5-5',
          quota_info: { remainingFraction: 0.54, resetTime: reset5h }
        },
        'internal-probe': {
          display_name: 'Internal Probe',
          is_internal: true,
          quota_info: { remainingFraction: 1 }
        }
      },
      summaryGroups: [
        {
          group_id: 'gemini-main',
          display_name: 'Gemini',
          buckets: [
            { bucket_id: '5h', window: '5h', remaining_fraction: 0.66, reset_time: reset5h },
            { bucket_id: '7d', window: '7d', remaining_fraction: 0.80, reset_time: reset7d }
          ]
        },
        {
          group_id: '3p-pool',
          display_name: 'Claude / 3P',
          buckets: [
            { bucket_id: '5h', window: '5h', remaining_fraction: 0.54, reset_time: reset5h }
          ]
        }
      ]
    })
  });

  const noNeonIds = (resNoNeon.snapshot?.pools || [])
    .flatMap((p) => Array.isArray(p.models) ? p.models : [])
    .flatMap((m) => Array.isArray(m.modelIds) ? m.modelIds : []);
  assert.deepEqual(noNeonIds, ['gemini-4-hydrogen', 'claude-opus-5-5'], '无 Neon/Carbon 权限账号不应额外合成 Orchestrator');
});

test('W51-2-2: fastest_reset 严格按 CloudCode 产出的 shared_gemini_main 7D 周池排序且不被 5H 假抢跑或 Carbon 子池污染', async () => {
  const { sortAccountsByMode, computeGeminiFastestResetSortMeta } = loadContextSettingsSortApi();
  const baseNow = Date.parse('2026-12-26T00:00:00.000Z');

  async function buildCloudCodeAccount(email, cfg) {
    const groups = [
      {
        group_id: 'gemini-main',
        display_name: 'Gemini',
        buckets: [
          { bucket_id: '5h', window: '5h', remaining_fraction: cfg.rem5h, reset_time: cfg.reset5h },
          { bucket_id: '7d', window: '7d', remaining_fraction: cfg.rem7d, reset_time: cfg.reset7d }
        ]
      }
    ];
    if (cfg.carbonReset) {
      groups.push({
        group_id: 'gemini-carbon',
        display_name: 'Gemini 4 Carbon',
        buckets: [
          { bucket_id: '7d', window: '7d', remaining_fraction: 0.90, reset_time: cfg.carbonReset }
        ]
      });
    }
    const res = await fetchAccountQuotaViaCloudCode(`tok-${email}`, {
      nowMs: baseNow,
      baseUrl: 'https://daily-cloudcode-pa.googleapis.com',
      fetch: makeCloudCodeDualWindowMockFetch({
        projectId: `proj-${email}`,
        paidTier: { id: 'g1-pro-tier', display_name: 'Google AI Pro' },
        modelIds: cfg.carbonReset ? ['gemini-4-neon', 'gemini-4-carbon'] : ['gemini-4-neon'],
        models: {
          'gemini-4-neon': {
            display_name: 'Gemini 4 Neon',
            model: 'gemini-4-neon',
            quota_info: { remainingFraction: cfg.rem5h, resetTime: cfg.reset5h }
          },
          ...(cfg.carbonReset ? {
            'gemini-4-carbon': {
              display_name: 'Gemini 4 Carbon',
              model: 'gemini-4-carbon',
              quota_info: { remainingFraction: 0.90, resetTime: cfg.carbonReset }
            }
          } : {})
        },
        summaryGroups: groups
      })
    });
    return {
      accountId: email,
      email,
      tierCode: res.tierCode,
      quotaSnapshot: res.snapshot
    };
  }

  const accFake5hRush = await buildCloudCodeAccount('fake-5h-rush@example.com', {
    rem5h: 0.30,
    reset5h: '2026-12-26T00:15:00.000Z',
    rem7d: 0.95,
    reset7d: '2026-12-31T12:00:00.000Z',
    carbonReset: '2026-12-26T00:10:00.000Z'
  });
  const accSoon7dFull5h = await buildCloudCodeAccount('soon-7d-full-5h@example.com', {
    rem5h: 1.0,
    reset5h: '2026-12-26T01:00:00.000Z',
    rem7d: 0.50,
    reset7d: '2026-12-27T06:00:00.000Z'
  });
  const accSoon7dActive5h = await buildCloudCodeAccount('soon-7d-active-5h@example.com', {
    rem5h: 0.70,
    reset5h: '2026-12-26T03:00:00.000Z',
    rem7d: 0.50,
    reset7d: '2026-12-27T06:00:25.000Z'
  });
  const accExhausted7d = await buildCloudCodeAccount('exhausted-7d@example.com', {
    rem5h: 0,
    reset5h: '2026-12-26T00:05:00.000Z',
    rem7d: 0,
    reset7d: '2026-12-26T18:00:00.000Z'
  });

  const rushMeta = computeGeminiFastestResetSortMeta(accFake5hRush, baseNow);
  assert.equal(rushMeta.tier, 1);
  assert.equal(rushMeta.minResetMs, Date.parse('2026-12-31T12:00:00.000Z'), 'fastest_reset 主排序键必须锁定 shared_gemini_main 7D 窗口，严禁被 5H 或 Carbon 抢跑污染');

  const exhMeta = computeGeminiFastestResetSortMeta(accExhausted7d, baseNow);
  assert.equal(exhMeta.tier, 2, '7D 周池已耗尽的账号应归入 tier 2');

  const sorted = sortAccountsByMode(
    [accFake5hRush, accExhausted7d, accSoon7dFull5h, accSoon7dActive5h],
    'fastest_reset',
    baseNow
  );
  assert.deepEqual(
    sorted.map((a) => a.email),
    [
      'soon-7d-active-5h@example.com',
      'soon-7d-full-5h@example.com',
      'fake-5h-rush@example.com',
      'exhausted-7d@example.com'
    ]
  );
});

test('W51-2-3: acv-native 附件模块主流程保留 256MiB 句柄守卫且单测包装入口均以 #[cfg(test)] 隔离零死代码', () => {
  const attachMod = fs.readFileSync(path.join(ROOT_DIR, 'native', 'acv-native', 'src', 'attach', 'mod.rs'), 'utf8');
  const imageRs = fs.readFileSync(path.join(ROOT_DIR, 'native', 'acv-native', 'src', 'attach', 'image.rs'), 'utf8');
  const pdfRs = fs.readFileSync(path.join(ROOT_DIR, 'native', 'acv-native', 'src', 'attach', 'pdf.rs'), 'utf8');
  const unitTestsRs = fs.readFileSync(path.join(ROOT_DIR, 'native', 'acv-native', 'src', 'unit_tests.rs'), 'utf8');

  assert.ok(attachMod.includes('const MAX_BYTES: u64 = 256 * 1024 * 1024;'));
  assert.ok(attachMod.includes('if size > MAX_BYTES'));
  assert.ok(attachMod.includes('parse_image_dimensions_file(&mut file)'));
  assert.ok(attachMod.includes('count_pdf_pages_file(&mut file, MAX_BYTES)'));

  assert.match(imageRs, /#\[cfg\(test\)\]\s*pub fn parse_image_dimensions\(/);
  assert.match(pdfRs, /#\[cfg\(test\)\]\s*const MAX_PDF_BYTES:\s*u64\s*=\s*256 \* 1024 \* 1024;/);
  assert.match(pdfRs, /#\[cfg\(test\)\]\s*pub fn count_pdf_pages\(/);
  assert.ok(pdfRs.includes('f.take(cap).read_to_end(&mut raw)'), 'count_pdf_pages_file 应保留流式上限读取守卫');
  assert.ok(unitTestsRs.includes('parse_image_dimensions(&real_png)'));
  assert.ok(unitTestsRs.includes('count_pdf_pages(&tmp_dir)'));
});

test('W51-2-4: 全部触碰与新建的 JS 与 Rust 文件满足词法级 0 普通注释硬门禁', () => {
  const sl = String.fromCharCode(47, 47);
  const bo = String.fromCharCode(47, 42);
  const bc = String.fromCharCode(42, 47);
  assert.equal(scanJsComments(`const u = "https:${sl}example.com"; const r = /a\\/b/;`).length, 0);
  assert.equal(scanJsComments(`const x = 1; ${sl} leak\n${bo} block ${bc}`).length, 2);
  assert.equal(scanRustComments(`let s = r#"${sl} raw ${bo} ok ${bc}"#; let a: &'static str = "x";`).length, 0);
  assert.equal(scanRustComments(`${sl}/ doc\n${sl}! inner\n${bo} outer ${bo} nested ${bc} ${bc}`).length, 3);

  const jsTargets = [
    path.join(ROOT_DIR, 'tests', 'meter-v1027-cloudcode-snakecase-and-daily-cachewrite.test.js'),
    path.join(ROOT_DIR, 'tests', 'meter-w51-accounts-quota-models-and-native-clean.test.js')
  ];
  for (const filePath of jsTargets) {
    const hits = scanJsComments(fs.readFileSync(filePath, 'utf8'));
    assert.deepEqual(hits, [], `${path.relative(ROOT_DIR, filePath)} 存在普通注释残留`);
  }

  const rustTargets = [
    path.join(ROOT_DIR, 'native', 'acv-native', 'src', 'attach', 'image.rs'),
    path.join(ROOT_DIR, 'native', 'acv-native', 'src', 'attach', 'pdf.rs')
  ];
  for (const filePath of rustTargets) {
    const hits = scanRustComments(fs.readFileSync(filePath, 'utf8'));
    assert.deepEqual(hits, [], `${path.relative(ROOT_DIR, filePath)} 存在普通注释残留`);
  }
});
