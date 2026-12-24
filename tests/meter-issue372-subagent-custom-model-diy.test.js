'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { once } = require('node:events');

const ROOT = path.resolve(__dirname, '..');
const {
  createModels,
  saveConfig,
  readConfig,
  panelConfig,
  saveQuickEffort,
  normalizeSubagentRouting,
  classifySubagentRequest,
  inferSubagentSlot
} = require(path.join(ROOT, 'lib', 'custom-models.js'));
const { createCloudCodeContextProxy } = require(path.join(ROOT, 'lib', 'cloudcode-proxy.js'));

function buildMultiProviderConfig(baseUrl, subagentRouting) {
  return {
    enabled: true,
    ...(subagentRouting !== undefined ? { subagentRouting } : {}),
    providers: [
      {
        id: 'prov_deepseek',
        name: 'DeepSeek',
        preset: 'deepseek',
        protocol: 'chat',
        baseUrl: baseUrl + '/ds/v1',
        apiKey: 'sk-ds-test',
        enabled: true,
        models: [
          { id: 'deepseek-chat', label: 'DeepSeek V4', slot: 1610, enabled: true, tools: true },
          { id: 'deepseek-flash', label: 'DeepSeek Flash', slot: 1611, enabled: true, tools: true }
        ]
      },
      {
        id: 'prov_claude',
        name: 'Anthropic',
        preset: 'claude',
        protocol: 'claude',
        baseUrl: baseUrl + '/cl/v1',
        apiKey: 'sk-cl-test',
        enabled: true,
        models: [
          { id: 'claude-sonnet-4-6', label: 'Claude Sonnet 4.6', slot: 1612, enabled: true, tools: true }
        ]
      },
      {
        id: 'prov_openai',
        name: 'OpenAI',
        preset: 'openai',
        protocol: 'responses',
        baseUrl: baseUrl + '/oa/v1',
        apiKey: 'sk-oa-test',
        enabled: true,
        models: [
          { id: 'gpt-5-mini', label: 'GPT-5 Mini', slot: 1613, enabled: true, tools: true }
        ]
      }
    ]
  };
}

function makeSubagentPayload(model, extra = {}) {
  return {
    model,
    conversationId: extra.conversationId || 'conv-subagent-1',
    ...(extra.parentConversationId ? { parentConversationId: extra.parentConversationId } : {}),
    ...(extra.isSubagent !== undefined ? { isSubagent: extra.isSubagent } : {}),
    request: {
      systemInstruction: {
        parts: [{ text: extra.systemText ?? 'You are a research subagent invoked by a parent agent. Report back to the parent agent via send_message.' }]
      },
      tools: extra.tools ?? [
        {
          functionDeclarations: [
            { name: 'read_file', description: 'Read file', parameters: { type: 'OBJECT', properties: { path: { type: 'STRING' } } } },
            { name: 'send_message', description: 'Send message to parent', parameters: { type: 'OBJECT', properties: { msg: { type: 'STRING' } } } }
          ]
        }
      ],
      contents: [{ role: 'user', parts: [{ text: 'Inspect module layout' }] }]
    }
  };
}

test('Issue #372-1: subagentRouting 配置读写、校验与 saveQuickEffort 保真', (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cv-issue372-cfg-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));
  const file = path.join(tmpDir, 'models.json');

  assert.deepEqual(normalizeSubagentRouting(undefined), {
    mode: 'default',
    targetModelId: '',
    slotOverrides: {}
  });
  assert.throws(() => normalizeSubagentRouting({ mode: 'bogus' }, { strict: true }), /Invalid subagent routing mode/);
  assert.throws(() => normalizeSubagentRouting({ mode: 'custom', slotOverrides: { bad_slot: 'x' } }, { strict: true }), /Invalid subagent slot key/);

  const initial = buildMultiProviderConfig('https://example.org', {
    mode: 'custom',
    targetModelId: 'prov_deepseek::deepseek-chat',
    slotOverrides: {
      flash_lite: 'prov_openai::gpt-5-mini',
      flash: 'prov_deepseek::deepseek-flash',
      pro: 'prov_claude::claude-sonnet-4-6'
    }
  });
  const savedPanel = saveConfig(initial, file);
  assert.deepEqual(savedPanel.subagentRouting, {
    mode: 'custom',
    targetModelId: 'prov_deepseek::deepseek-chat',
    slotOverrides: {
      flash_lite: 'prov_openai::gpt-5-mini',
      flash: 'prov_deepseek::deepseek-flash',
      pro: 'prov_claude::claude-sonnet-4-6'
    }
  });
  assert.ok(!JSON.stringify(savedPanel).includes('sk-ds-test'), 'panelConfig 绝不回显 API Key');

  const diskCfg = readConfig(file);
  assert.deepEqual(diskCfg.subagentRouting, savedPanel.subagentRouting);
  assert.deepEqual(panelConfig(diskCfg).subagentRouting, savedPanel.subagentRouting);

  const afterQuick = saveQuickEffort(1610, 'low', file);
  assert.deepEqual(afterQuick.subagentRouting, savedPanel.subagentRouting);
});

test('Issue #372-2: classifySubagentRequest 精确识别子代理与槽位，严格豁免安全检查/标题生成/主会话原生请求', () => {
  const genUrl = new URL('http://127.0.0.1:9000/v1internal:streamGenerateContent?alt=sse');

  const sirReq = makeSubagentPayload('sir_flash_lite');
  assert.equal(classifySubagentRequest(sirReq, genUrl).isSubagent, false);

  for (const excluded of ['tab_autocomplete_v2', 'text-embedding-004', 'imagen-4', 'nano-banana-pro']) {
    assert.equal(classifySubagentRequest(makeSubagentPayload(excluded), genUrl).isSubagent, false, `${excluded} 必须豁免`);
  }

  const titleReq = {
    model: 'gemini-2.5-flash-lite',
    request: {
      systemInstruction: { parts: [{ text: 'Generate a concise title for this conversation.' }] },
      contents: [{ role: 'user', parts: [{ text: 'How to fix bug?' }] }]
    }
  };
  assert.equal(classifySubagentRequest(titleReq, genUrl).isSubagent, false);

  const mainNativeReq = {
    model: 'gemini-4-neon-high',
    conversationId: 'conv-main-1',
    request: {
      systemInstruction: { parts: [{ text: 'You are Antigravity, an agentic AI assistant.' }] },
      tools: [{ functionDeclarations: [{ name: 'read_file' }, { name: 'ask_question' }, { name: 'send_message' }] }],
      contents: [{ role: 'user', parts: [{ text: 'Explain this repo' }] }]
    }
  };
  assert.equal(classifySubagentRequest(mainNativeReq, genUrl).isSubagent, false);

  const subLite = classifySubagentRequest(makeSubagentPayload('gemini-2.5-flash-lite'), genUrl);
  assert.equal(subLite.isSubagent, true);
  assert.equal(subLite.slot, 'flash_lite');

  const subFlash = classifySubagentRequest(makeSubagentPayload('gemini-3.8-flash'), genUrl);
  assert.equal(subFlash.isSubagent, true);
  assert.equal(subFlash.slot, 'flash');

  const subPro = classifySubagentRequest(makeSubagentPayload('gemini-4-neon-high'), genUrl);
  assert.equal(subPro.isSubagent, true);
  assert.equal(subPro.slot, 'pro');

  assert.equal(inferSubagentSlot('gemini-2.5-pro'), 'pro');
  assert.equal(inferSubagentSlot('gemini-3.8-flash-lite'), 'flash_lite');

  const derivedReq = {
    model: 'gemini-3.8-flash',
    conversationId: 'conv-child-99',
    request: {
      systemInstruction: { parts: [{ text: 'Explore the workspace carefully.' }] },
      tools: [{ functionDeclarations: [{ name: 'read_file' }] }],
      contents: [{ role: 'user', parts: [{ text: 'Scan tests' }] }]
    }
  };
  const nowMs = Date.now();
  const derivedCls = classifySubagentRequest(derivedReq, genUrl, {
    nowMs,
    lastActiveCustom: { ref: 'prov_deepseek::deepseek-chat', conversationId: 'conv-main-1', at: nowMs - 5000 }
  });
  assert.equal(derivedCls.isSubagent, true);
  assert.equal(derivedCls.reason, 'derived_child_conversation');
});

test('Issue #372-3: 反代层端到端验证 default 零回归 / follow_active 跟随与释放 / custom 分槽位跨协议转发', async (t) => {
  const seen = [];
  const server = http.createServer(async (req, res) => {
    let raw = '';
    for await (const c of req) raw += c;
    const body = raw ? JSON.parse(raw) : {};
    seen.push({ url: req.url, headers: req.headers, body });

    if (req.url.startsWith('/v1internal:')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        response: {
          candidates: [{ index: 0, content: { role: 'model', parts: [{ text: `native:${body.model || 'unknown'}` }] }, finishReason: 'STOP' }]
        }
      }));
      return;
    }
    if (req.url === '/ds/v1/chat/completions') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        model: body.model,
        choices: [{ message: { content: `deepseek:${body.model}` }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 10, completion_tokens: 5 }
      }));
      return;
    }
    if (req.url === '/cl/v1/messages') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        type: 'message',
        model: body.model,
        content: [{ type: 'text', text: `claude:${body.model}` }],
        usage: { input_tokens: 12, output_tokens: 6 }
      }));
      return;
    }
    if (req.url === '/oa/v1/responses') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        status: 'completed',
        model: body.model,
        output: [{ type: 'message', content: [{ text: `openai:${body.model}` }] }],
        usage: { input_tokens: 8, output_tokens: 4 }
      }));
      return;
    }
    res.writeHead(404);
    res.end('not found');
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port;

  const proxy = createCloudCodeContextProxy({
    allowLoopbackUpstreamForTest: true,
    upstreamUrl: base,
    customModels: buildMultiProviderConfig(base, { mode: 'default', targetModelId: '', slotOverrides: {} })
  });
  t.after(async () => {
    await proxy.stop({ restoreUpstream: false });
    server.closeAllConnections?.();
    server.close();
  });

  const state = await proxy.applyConfig({ enabled: true, overrides: {}, syncLs: false, skipProbe: true });
  const postGen = async (payloadObj) => {
    const r = await fetch(state.localUrl + '/v1internal:generateContent', {
      method: 'POST',
      headers: { authorization: 'Bearer native-oauth', 'content-type': 'application/json' },
      body: JSON.stringify(payloadObj)
    });
    assert.equal(r.status, 200);
    return await r.text();
  };

  const defaultOut = await postGen(makeSubagentPayload('gemini-3.8-flash'));
  assert.match(defaultOut, /native:gemini-3\.8-flash/);
  assert.equal(seen.at(-1).url, '/v1internal:generateContent');

  proxy.updateCustomModels(buildMultiProviderConfig(base, { mode: 'follow_active', targetModelId: '', slotOverrides: {} }));
  const mainDsOut = await postGen({
    modelId: 2610,
    conversationId: 'conv-main-follow',
    request: {
      tools: [{ functionDeclarations: [{ name: 'invoke_subagent' }, { name: 'ask_question' }] }],
      contents: [{ role: 'user', parts: [{ text: 'Start task' }] }]
    }
  });
  assert.match(mainDsOut, /deepseek:deepseek-chat/);

  const subFollowOut = await postGen(makeSubagentPayload('gemini-3.8-flash', { conversationId: 'conv-sub-follow' }));
  assert.match(subFollowOut, /deepseek:deepseek-chat/);
  assert.equal(seen.at(-1).url, '/ds/v1/chat/completions');
  assert.equal(proxy.getStatus().lastSubagentRoute.mode, 'follow_active');
  assert.equal(proxy.getStatus().lastSubagentRoute.toModel, 'deepseek-chat');

  const sirOut = await postGen(makeSubagentPayload('sir_flash_lite'));
  assert.match(sirOut, /native:sir_flash_lite/);

  const switchedBackOut = await postGen({
    model: 'gemini-4-neon-high',
    conversationId: 'conv-main-follow',
    request: {
      systemInstruction: { parts: [{ text: 'You are Antigravity.' }] },
      tools: [{ functionDeclarations: [{ name: 'ask_question' }, { name: 'send_message' }] }],
      contents: [{ role: 'user', parts: [{ text: 'Back to Gemini' }] }]
    }
  });
  assert.match(switchedBackOut, /native:gemini-4-neon-high/);
  const subAfterReleaseOut = await postGen(makeSubagentPayload('gemini-3.8-flash', { conversationId: 'conv-sub-after-release' }));
  assert.match(subAfterReleaseOut, /native:gemini-3\.8-flash/, '主会话切回原生后 follow_active 不应再劫持子代理');

  proxy.updateCustomModels(buildMultiProviderConfig(base, {
    mode: 'custom',
    targetModelId: 'prov_deepseek::deepseek-chat',
    slotOverrides: {
      flash_lite: 'prov_openai::gpt-5-mini',
      flash: 'prov_deepseek::deepseek-flash',
      pro: 'prov_claude::claude-sonnet-4-6'
    }
  }));

  const outLite = await postGen(makeSubagentPayload('gemini-2.5-flash-lite'));
  assert.match(outLite, /openai:gpt-5-mini/);
  assert.equal(seen.at(-1).url, '/oa/v1/responses');

  const outFlash = await postGen(makeSubagentPayload('gemini-3.8-flash'));
  assert.match(outFlash, /deepseek:deepseek-flash/);
  assert.equal(seen.at(-1).url, '/ds/v1/chat/completions');

  const outPro = await postGen(makeSubagentPayload('gemini-4-neon-high'));
  assert.match(outPro, /claude:claude-sonnet-4-6/);
  assert.equal(seen.at(-1).url, '/cl/v1/messages');
  assert.equal(seen.at(-1).headers['x-api-key'], 'sk-cl-test');

  const outFallback = await postGen(makeSubagentPayload('gemini-custom-agent'));
  assert.match(outFallback, /deepseek:deepseek-chat/);

  const outTitle = await postGen({
    model: 'gemini-2.5-flash-lite',
    request: {
      systemInstruction: { parts: [{ text: 'Generate a short title for this chat.' }] },
      contents: [{ role: 'user', parts: [{ text: 'Hi' }] }]
    }
  });
  assert.match(outTitle, /native:gemini-2\.5-flash-lite/);
});

test('Issue #372-4: 前端 external-models-ui.js 子代理 DIY 路由交互、无原生 <select> 与保存契约', async () => {
  const uiSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'external-models-ui.js'), 'utf8');
  assert.doesNotMatch(uiSrc, /createElement\(['"]select['"]\)/, '禁止使用原生丑陋白底 <select> 元素');

  const createEl = (tag) => {
    const el = {
      tagName: String(tag || 'div').toUpperCase(),
      id: '',
      className: '',
      style: {},
      children: [],
      attrs: Object.create(null),
      listeners: Object.create(null),
      hidden: false,
      disabled: false,
      open: false,
      value: '',
      textContent: '',
      classList: {
        _set: new Set(),
        add(c) { this._set.add(c); el.className = [...this._set].join(' '); },
        remove(c) { this._set.delete(c); el.className = [...this._set].join(' '); },
        contains(c) { return this._set.has(c); }
      },
      setAttribute(k, v) { this.attrs[k] = String(v); },
      getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null; },
      removeAttribute(k) { delete this.attrs[k]; },
      appendChild(child) { this.children.push(child); child.parentNode = this; return child; },
      replaceChildren(...nodes) { this.children = []; for (const n of nodes) this.appendChild(n); },
      addEventListener(ev, fn) { (this.listeners[ev] ||= []).push(fn); },
      removeEventListener() {},
      contains(target) {
        if (target === this) return true;
        return this.children.some((c) => typeof c.contains === 'function' && c.contains(target));
      },
      click() {
        for (const fn of (this.listeners.click || [])) fn({ target: this, stopPropagation() {}, preventDefault() {} });
      },
      querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
      querySelectorAll(sel) {
        const out = [];
        const match = (node) => {
          if (sel.startsWith('#')) return node.id === sel.slice(1);
          const attrM = sel.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
          if (attrM) {
            const val = node.getAttribute?.(attrM[1]);
            return attrM[2] !== undefined ? val === attrM[2] : val !== null;
          }
          if (sel.startsWith('.')) return String(node.className || '').split(/\s+/).includes(sel.slice(1));
          return node.tagName === sel.toUpperCase();
        };
        const walk = (node) => {
          for (const ch of (node.children || [])) {
            if (match(ch)) out.push(ch);
            walk(ch);
          }
        };
        walk(this);
        return out;
      }
    };
    return el;
  };
  const doc = {
    createElement: createEl,
    createElementNS: (_ns, tag) => createEl(tag),
    addEventListener() {},
    removeEventListener() {}
  };
  const container = createEl('div');
  container.ownerDocument = doc;

  const savedPayloads = [];
  let serverConfig = {
    enabled: true,
    subagentRouting: { mode: 'default', targetModelId: '', slotOverrides: {} },
    providers: [
      {
        id: 'official_deepseek',
        name: 'DeepSeek',
        preset: 'deepseek',
        protocol: 'chat',
        baseUrl: 'https://api.deepseek.com/v1',
        enabled: true,
        models: [
          { id: 'deepseek-chat', label: 'DeepSeek V4', slot: 1610, enabled: true },
          { id: 'deepseek-flash', label: 'DeepSeek Flash', slot: 1611, enabled: true }
        ]
      }
    ]
  };

  const sandbox = {
    document: doc,
    window: { dispatchEvent() {}, localStorage: { getItem: () => null, setItem() {} } },
    CustomEvent: function (name, init) { this.type = name; this.detail = init?.detail; },
    URL,
    structuredClone,
    t: (k) => k,
    console
  };
  const api = vm.runInNewContext(`${uiSrc}\n;({ createExternalModelsController, buildExternalModelsCenterCss });`, sandbox);

  const css = api.buildExternalModelsCenterCss();
  assert.match(css, /\.ctx-ext-subagent-card/, '样式应包含子代理设置卡片');
  assert.doesNotMatch(css, /font-weight:\s*(?:600|700|bold)/, 'UI 样式字重须克制 <= 500');

  const ctrl = api.createExternalModelsController({
    getContainer: () => container,
    callCustomModelsApi: async (req) => {
      if (req && req.save) {
        savedPayloads.push(structuredClone(req.save));
        serverConfig = {
          enabled: req.save.enabled,
          subagentRouting: req.save.subagentRouting,
          providers: req.save.providers
        };
      }
      return { ok: true, config: structuredClone(serverConfig), presets: require(path.join(ROOT, 'lib', 'provider-catalog.js')).presets, prices: {}, lsAttached: true };
    }
  });

  await ctrl.load();
  assert.equal(ctrl.getState().subagentRouting.mode, 'default');
  assert.equal(container.querySelectorAll('SELECT').length, 0, '不得渲染任何原生 <select>');

  const customModeBtn = container.querySelector('[data-subagent-mode="custom"]');
  assert.ok(customModeBtn);
  customModeBtn.click();
  assert.equal(ctrl.getState().subagentRouting.mode, 'custom');
  assert.equal(ctrl.getState().subagentRouting.targetModelId, 'official_deepseek::deepseek-chat');

  const flashMenu = container.querySelector('#ctx-ext-subagent-slot-flash-menu');
  assert.ok(flashMenu);
  const flashOpt = flashMenu.querySelector('[data-value="official_deepseek::deepseek-flash"]');
  assert.ok(flashOpt);
  flashOpt.click();
  assert.equal(ctrl.getState().subagentRouting.slotOverrides.flash, 'official_deepseek::deepseek-flash');

  await ctrl.save();
  assert.equal(savedPayloads.length, 1);
  assert.deepEqual(savedPayloads[0].subagentRouting, {
    mode: 'custom',
    targetModelId: 'official_deepseek::deepseek-chat',
    slotOverrides: { flash: 'official_deepseek::deepseek-flash' }
  });

  container.querySelector('[data-subagent-mode="follow_active"]').click();
  await ctrl.save();
  assert.equal(savedPayloads.at(-1).subagentRouting.mode, 'follow_active');
});
