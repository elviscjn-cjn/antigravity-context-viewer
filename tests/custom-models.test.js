'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { once } = require('node:events');
const { createCloudCodeContextProxy } = require('../lib/cloudcode-proxy');
const { createModels } = require('../lib/custom-models');
const { payload, usageOf } = require('../lib/custom-generation');
const model = { slot: 1610, id: 'demo', roles: ['orchestrator'] };
function config(baseUrl, protocol = 'responses') {
  return {
    enabled: true,
    providers: [{ baseUrl, protocol, id: 'example', apiKey: 'demo-provider', models: [model] }]
  };
}
test('roles, stable identifiers and native conflicts', () => {
  const c = createModels(config('https://example.org/v1'));
  const slug = c.select({ modelId: 2610 }).slug;
  const flag = {
    name: 'orchestrator-model-roles',
    stringValue: JSON.stringify({ orchestrators: ['native'], executors: [] })
  };
  const updated = JSON.parse(c.rewrite(JSON.stringify({ flags: [flag] }), true));
  assert.deepEqual(JSON.parse(updated.flags[0].stringValue), {
    orchestrators: ['native', slug],
    executors: []
  });
  const upstream = JSON.stringify({ models: { existing: { model: 'MODEL_PLACEHOLDER_M1610' } } });
  assert.equal(c.rewrite(upstream, false), upstream);
  assert.equal(c.select({ modelId: 2610 }), undefined);
  assert.throws(() => c.select({ model: slug }));
});
test('cache isolation and tool history', () => {
  const b = {
    conversationId: 'a',
    contents: [
      { role: 'model', parts: [{ functionCall: { name: 'tool', args: {} } }] },
      { role: 'user', parts: [{ functionResponse: { name: 'tool', response: { z: 2, a: 1 } } }] }
    ]
  };
  const m = { protocol: 'responses', id: 'test', provider: 'example' };
  const p = payload(m, b, true);
  assert.equal(p.input[0].call_id, p.input[1].call_id);
  assert.equal(p.input[1].output, '{"a":1,"z":2}');
  assert.equal(p.prompt_cache_key, payload({ ...m, effort: 'high' }, b, true).prompt_cache_key);
  assert.notEqual(
    p.prompt_cache_key,
    payload(m, { ...b, conversationId: 'b' }, true).prompt_cache_key
  );
  assert.equal(
    usageOf({ input_tokens: 10, cache_read_input_tokens: 40, cache_creation_input_tokens: 5 }, true)
      .promptTokenCount,
    55
  );
});
for (const protocol of ['responses', 'chat', 'deepseek', 'claude']) {
  test(protocol + ' local generation and native passthrough', async (t) => {
    const seen = [];
    const server = http.createServer(async (req, res) => {
      let raw = '';
      for await (const c of req) raw += c;
      seen.push({ url: req.url, headers: req.headers, raw });
      if (req.url.startsWith('/v1internal:'))
        return res.end(JSON.stringify({ models: { native: { model: 'NATIVE' } } }));
      const data = JSON.parse(raw);
      const events =
        protocol === 'responses'
          ? [
              { type: 'response.output_text.delta', delta: 'ok' },
              {
                type: 'response.completed',
                response: {
                  usage: { input_tokens: 20, input_tokens_details: { cached_tokens: 10 } }
                }
              }
            ]
          : protocol === 'claude'
            ? [{ type: 'content_block_delta', delta: { text: 'ok' } }, { type: 'message_stop' }]
            : [{ choices: [{ delta: { content: 'ok' }, finish_reason: 'stop' }] }];
      if (data.stream) {
        res.setHeader('content-type', 'text/event-stream');
        for (const e of events) res.write('data: ' + JSON.stringify(e) + '\r\n\r\n');
        res.end();
      } else
        res.end(
          JSON.stringify(
            protocol === 'responses'
              ? { status: 'completed', output: [{ type: 'message', content: [{ text: 'ok' }] }] }
              : protocol === 'claude'
                ? { type: 'message', content: [{ text: 'ok' }] }
                : { choices: [{ message: { content: 'ok' } }] }
          )
        );
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = 'http://127.0.0.1:' + server.address().port;
    const proxy = createCloudCodeContextProxy({
      allowLoopbackUpstreamForTest: true,
      upstreamUrl: base,
      customModels: config(base + '/v1', protocol)
    });
    t.after(async () => {
      await proxy.stop({ restoreUpstream: false });
      server.close();
    });
    const state = await proxy.applyConfig({
      enabled: true,
      overrides: {},
      syncLs: false,
      skipProbe: true
    });
    assert.ok(state.localUrl);
    const post = (name, model) =>
      fetch(state.localUrl + '/v1internal:' + name, {
        method: 'POST',
        headers: {
          authorization: 'Bearer native',
          'content-type': 'application/json'
        },
        body: JSON.stringify({
          model,
          request: { contents: [{ role: 'user', parts: [{ text: 'hello' }] }] }
        })
      });
    const catalog = await (await post('fetchAvailableModels')).json();
    const slug = Object.keys(catalog.models).find((k) => k.startsWith('cv-'));
    assert.ok(slug);
    await (await post('generateContent', 'NATIVE')).text();
    assert.equal(seen[1].headers.authorization, 'Bearer native');
    assert.equal(JSON.parse(seen[1].raw).model, 'NATIVE');
    for (const mode of ['generateContent', 'streamGenerateContent']) {
      const result = await post(mode, slug);
      const content = await result.text();
      assert.equal(proxy.getStatus().customModels[0].lastAttempt.state, 'completed');
      assert.match(content, /"text":"ok"/);
      const req = seen.at(-1);
      assert.equal(
        req.headers.authorization,
        protocol === 'claude' ? undefined : 'Bearer demo-provider'
      );
      if (protocol === 'claude') assert.equal(req.headers['x-api-key'], 'demo-provider');
      assert.equal(JSON.parse(req.raw).model, 'demo');
    }
    if (protocol === 'responses')
      assert.equal(proxy.getStatus().customModels[0].usage.cachedContentTokenCount, 10);
    assert.equal((await post('generateContent', 'cv-missing')).status, 502);
    assert.equal(seen.length, 4);
  });
}
test('settings round trip, key isolation and slot reservations', (t) => {
  const fs = require('node:fs'),
    path = require('node:path');
  const { saveConfig, readConfig } = require('../lib/custom-models');
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'cv-settings-'));
  t.after(() => fs.rmSync(dir, { recursive: true }));
  const file = path.join(dir, 'models.json');
  const safe = saveConfig(config('https://example.org/v1'), file);
  assert.ok(!JSON.stringify(safe).includes('demo-provider'));
  assert.equal(readConfig(file).providers[0].apiKey, 'demo-provider');
  saveConfig(safe, file);
  if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  const changed = structuredClone(safe);
  changed.providers[0].baseUrl = 'https://different.example/v1';
  assert.throws(() => saveConfig(changed, file));
  changed.providers[0].apiKey = 'other';
  changed.providers[0].models[0].id = 'another';
  assert.throws(() => saveConfig(changed, file));
  assert.equal(readConfig(file).providers[0].apiKey, 'demo-provider');
});
test('tool schema ordering and DeepSeek reasoning history', () => {
  const b = {
    contents: [
      {
        role: 'model',
        parts: [{ thought: true, text: 'reason' }, { functionCall: { name: 'demo', args: {} } }]
      }
    ],
    tools: [
      {
        functionDeclarations: [
          {
            name: 'demo',
            parameters: {
              type: 'OBJECT',
              properties: { z: { type: 'STRING' }, a: { type: 'NUMBER' } }
            }
          }
        ]
      }
    ]
  };
  const out = payload({ protocol: 'deepseek', id: 'demo', thinking: true }, b, true);
  assert.equal(out.messages[0].reasoning_content, 'reason');
  assert.equal(out.thinking.type, 'enabled');
  assert.deepEqual(Object.keys(out.tools[0].function.parameters.properties), ['a', 'z']);
});
test('private HTTP requires opt-in and cannot enable public HTTP', () => {
  const c = config('http://192.168.1.6:3002/v1', 'deepseek');
  assert.throws(() => createModels(c));
  c.providers[0].allowLanHttp = true;
  assert.ok(createModels(c).enabled);
  c.providers[0].baseUrl = 'http://example.org/v1';
  assert.throws(() => createModels(c));
});
test('assigns free slots without recycling disabled models or changing existing identities', t=>{
 const fs=require('node:fs'),path=require('node:path');
 const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'cv-auto-'));
 t.after(()=>fs.rmSync(dir,{recursive:true}));
 const file=path.join(dir,'models.json');
 const {saveConfig}=require('../lib/custom-models');
 const c=config('https://example.org/v1');
 c.providers[0].models=[{id:'a'}, {id:'b',slot:1650,enabled:false}];
 const result=saveConfig(c,file);
 assert.deepEqual(result.providers[0].models.map(m=>m.slot),[1649,1650]);
 result.providers[0].models.unshift({id:'c'});
 assert.deepEqual(saveConfig(result,file).providers[0].models.map(m=>m.slot),[1648,1649,1650]);
});
test('shared proxy updates validated custom model snapshot without rebuilding the process', () => {
  const { createCloudCodeContextProxy } = require('../lib/cloudcode-proxy');
  const proxy = createCloudCodeContextProxy({ customModels: { enabled: false, providers: [] } });
  assert.equal(proxy.getStatus().customModels.length, 0);
  const config = {
    enabled: true,
    providers: [{
      id: 'live', protocol: 'responses', baseUrl: 'https://example.org/v1', apiKey: 'secret',
      models: [{ id: 'live-model', slot: 1599, enabled: true }]
    }]
  };
  const status = proxy.updateCustomModels(config);
  assert.equal(status.length, 1);
  assert.equal(status[0].name, 'live-model');
  assert.equal(proxy.getStatus().customModels[0].enabled, true);
});

test('2.40 role snapshots preserve native entries and repeated refreshes', () => {
  const cfg = config('https://example.org/v1');
  const c = createModels(cfg);
  const slug = c.select({ modelId: 2610 }).slug;
  const native = { orchestrators: ['one'], executors: ['two'] };
  const flag = { keyString: 'orchestrator-model-roles', string: JSON.stringify(native) };
  const input = JSON.stringify({ experimentConfig: { experiments: [flag] } });
  const output = c.rewrite(input, true);
  assert.equal(c.rewrite(output, true), output);
  const roles = JSON.parse(JSON.parse(output).experimentConfig.experiments[0].string);
  assert.deepEqual(roles, { orchestrators: ['one', slug], executors: ['two'] });
  assert.equal(c.status()[0].rolesReady, true);
  const malformed = JSON.stringify({ flags: [{ name: flag.keyString, string_value: 'bad' }] });
  assert.equal(c.rewrite(malformed, true), malformed);
  assert.equal(c.status()[0].rolesReady, false);
  c.rewrite('{"models":{}}', false);
  assert.equal(c.status()[0].catalogReady, true);
});

test('generation status isolates concurrent requests, errors and cancellations', async (t) => {
  const server = http.createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.close(); server.closeAllConnections(); });
  const models = createModels(config('http://127.0.0.1:' + server.address().port + '/v1'));
  const status = () => models.status()[0];
  async function start() {
    const req = require('node:stream').Readable.from([Buffer.from(JSON.stringify({
      modelId: 2610, request: { contents: [{ role: 'user', parts: [{ text: 'private-input' }] }] }
    }))]);
    req.headers = {};
    const res = new (require('node:stream').PassThrough)();
    res.writeHead = () => {};
    res.resume();
    const incoming = once(server, 'request');
    const done = models.route(req, res, new URL('http://localhost/v1internal:streamGenerateContent'), () => undefined);
    const [request, provider] = await incoming;
    request.resume();
    assert.equal(status().lastAttempt.state, 'pending');
    assert.equal(status().usage, undefined);
    return { res, provider, done };
  }
  const success = async (run) => {
    run.provider.writeHead(200, { 'content-type': 'text/event-stream' });
    run.provider.end('data: {"type":"response.completed","response":{"usage":{"input_tokens":12}}}\n\n');
    await run.done;
  };
  await success(await start());
  assert.equal(status().usage.promptTokenCount, 12);
  const slow = await start(), failed = await start();
  failed.provider.writeHead(404);
  failed.provider.end('private-error');
  await assert.rejects(failed.done, /Provider rejected/);
  await success(slow);
  assert.equal(status().lastAttempt.state, 'failed');
  assert.equal(status().lastAttempt.providerStatus, 404);
  assert.equal(status().usage, undefined);
  assert.doesNotMatch(JSON.stringify(status()), /private-|demo-provider/);
  const truncated = await start();
  truncated.provider.writeHead(200, { 'content-type': 'text/event-stream' });
  truncated.provider.end('data: {"type":"response.created"}\n\n');
  await assert.rejects(truncated.done, /Truncated stream/);
  assert.equal(status().lastAttempt.state, 'failed');
  const cancelled = await start();
  cancelled.res.destroy();
  await assert.rejects(cancelled.done, { name: 'AbortError' });
  assert.equal(status().lastAttempt.state, 'cancelled');
});

test('test client supplies the local endpoint before spawning and rejects ambiguous versions', () => {
  const { patch } = require('../scripts/build-mac-test-client');
  const source = [
    'async function startLanguageServer(port, csrf, options = {}) {',
    "  const args = ['--cloud_code_endpoint', 'original',",
    "            '--enable_sidecars',",
    '        ];',
    '  return args;',
    '}'
  ].join('\n');
  const result = patch(source);
  assert.ok(result.indexOf('await require') < result.indexOf('const args'));
  assert.match(result, /'--inference_api_server_url', cvEndpoint/);
  assert.match(result, /args\[idx \+ 1\] = cvEndpoint/);
  assert.throws(() => patch(result));
  assert.throws(() => patch(source + source));
  assert.throws(() => patch(''));
});

test('DeepSeek V4 keeps effort consistent and normalizes only schema positions', () => {
  const m = { id: 'deepseek-v4.1-flash', protocol: 'deepseek', effort: 'high' };
  const literal = { type: 'STRING', minLength: '1' };
  const body = {
    contents: [{ role: 'model', parts: [{ text: 'ok' }] }],
    tools: [{ functionDeclarations: [
      { name: 'empty', parameters: { type: 6 } },
      { name: 'example', parameters: {}, parametersJsonSchema: {
        type: 'OBJECT', properties: {
          type: { type: ['STRING', 7, 0], minLength: '1', default: literal },
          other: { type: 'TYPE_UNSPECIFIED', maxLength: '9007199254740993' }
        }
      } }
    ] }]
  };
  const out = payload(m, body, true);
  assert.equal(out.thinking.type, 'enabled');
  assert.equal(out.reasoning_effort, 'high');
  assert.equal(out.messages[0].reasoning_content, '');
  assert.deepEqual(out.tools[0].function.parameters.properties, {});
  assert.deepEqual(out.tools[1].function.parameters.properties, {
    type: { type: ['string', 'null'], minLength: 1, default: literal },
    other: { maxLength: '9007199254740993' }
  });
  for (const opt of [{ thinking: false }, { effort: 'none' }]) {
    const off = payload({ ...m, ...opt }, body, true);
    assert.equal(off.thinking.type, 'disabled');
    assert.equal(off.reasoning_effort, undefined);
  }
});

test('DeepSeek Flash alias maps intermediate effort levels', () => {
  for (const [effort, expected] of [['medium','high'], ['high','high'], ['xhigh','high']]) {
    const req = payload({ protocol: 'deepseek', id: 'deepseek-flash', effort }, {}, true);
    assert.equal(req.thinking.type, 'enabled');
    assert.equal(req.reasoning_effort, expected);
  }
});

test('native role picker preserves native IDs and isolates each role across refreshes', () => {
  const vm = require('node:vm');
  const { installRolePicker } = require('../lib/role-picker');
  const roles = { orchestrators: ['cv-a'], executors: ['cv-b'] };
  const ctx = vm.createContext({ roles });
  vm.runInContext('(' + installRolePicker.toString() + ')(roles)', ctx);
  const parse = vm.runInContext('JSON.parse', ctx);
  const native = { orchestrators: ['original'], executors: ['fast'] };
  const merged = { orchestrators: ['original', 'cv-a'], executors: ['fast', 'cv-b'] };
  for (const snapshot of [native, merged, native]) {
    assert.equal(JSON.stringify(parse(JSON.stringify(snapshot))), JSON.stringify(merged));
  }
  for (const data of [{ ...native, other: 1 }, { ...native, executors: [null] }, { nested: native }])
    assert.equal(JSON.stringify(parse(JSON.stringify(data))), JSON.stringify(data));
  assert.equal(JSON.stringify(parse(JSON.stringify(native), (_, v) => v)), JSON.stringify(native));
  assert.throws(() => parse('{'));
});

test('native effort families keep stable slots, role IDs and vision flags', t => {
  const fs = require('node:fs');
  const dir = fs.mkdtempSync(require('node:os').tmpdir() + '/cv-effort-');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = dir + '/config.json';
  const { readConfig, saveConfig } = require('../lib/custom-models');
  const conf = config('https://example.org/v1');
  conf.providers[0].models = [{ ...model, effort: 'high', vision: true, levels: ['high','low','xhigh'] }];
  const panel = saveConfig(conf, file);
  const c = createModels(readConfig(file));
  const d = JSON.parse(c.rewrite('{"models":{}}', false));
  const family = Object.keys(d.groupedModels)[0];
  assert.equal(c.select({ model: family }).slot, 1610);
  assert.equal(d.groupedModels[family].defaultThinkingSuffix, 'high');
  assert.deepEqual(d.groupedModels[family].supportedThinkingLevels.map(x=>x.thinkingSuffix), ['low','high','xhigh']);
  const low = d.models[family + '-low'];
  assert.equal(low.thinkingLevel, 1);
  assert.equal(low.supportedMimeTypes['image/png'], true);
  assert.equal(c.select({model:low.model}).effort, 'low');
  const input = { flags: [{name:'orchestrator-model-roles',stringValue:'{"orchestrators":[],"executors":[]}'}] };
  assert.deepEqual(JSON.parse(JSON.parse(c.rewrite(JSON.stringify(input), true)).flags[0].stringValue).orchestrators,[family]);
  panel.providers[0].models[0].effort = 'low';
  saveConfig(panel, file);
  const next = createModels(readConfig(file));
  assert.equal(next.select({model:family}).placeholder,low.model);
  assert.equal(next.select({model:'MODEL_PLACEHOLDER_M1610'}).effort,'high');
});

test('image and tool controls apply to each transport', () => {
  const image = { inlineData: { mimeType:'image/png', data:'YWJj' } };
  const body = { contents:[{role:'user',parts:[image]}],tools:[{functionDeclarations:[{name:'probe'}]}] };
  for (const protocol of ['responses','deepseek','chat','claude']) {
    const m = {id:'demo',protocol,vision:true,tools:false,effort:'high'};
    const req = payload(m,body,true);
    assert.equal(req.tools,undefined);
    const item = (req.input || req.messages)[0].content[0];
    if (protocol === 'claude') {
      assert.equal(item.source.data,'YWJj');
      assert.equal(req.output_config.effort,'high');
    } else assert.equal(item.image_url.url || item.image_url,'data:image/png;base64,YWJj');
    assert.throws(()=>payload({...m,vision:false},body,true), /Unsupported media/);
  }
});

test('provider presets, editable names and same-origin OpenAI protocol switch', t => {
  const {presets} = require('../lib/provider-catalog');
  const {saveConfig, readConfig}=require('../lib/custom-models');
  const fs=require('node:fs'), dir=fs.mkdtempSync(require('node:os').tmpdir()+'/providers-');
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const path=dir+'/models.json';
  const saved=saveConfig({enabled:true,providers:presets.map(p=>({...p,id:p.preset,apiKey:'test-provider'}))},path);
  assert.equal(saved.providers.length,3);
  assert.equal(JSON.stringify(saved).includes('test-provider'),false);
  const p=saved.providers[0];
  p.protocol='chat';
  p.name='我的模型';
  saveConfig(saved,path);
  const stored=readConfig(path);
  assert.equal(stored.providers[0].name,p.name);
  const selected=createModels(stored).select({model:'MODEL_PLACEHOLDER_M'+p.models[0].slot});
  assert.equal(selected.url.pathname,'/v1/chat/completions');
  assert.ok(payload(selected,{},false).max_completion_tokens);
  p.baseUrl='https://another.example/v1';
  assert.throws(()=>saveConfig(saved,path));
});

test('detection reads metadata only, prioritizes endpoint limits and refuses redirects', async t=>{
  const {detect}=require('../lib/provider-catalog');
  let requests=0;
  const server=http.createServer((req,res)=>{
    requests++;
    assert.equal(req.method,'GET');
    assert.equal(req.headers.authorization,'Bearer demo-provider');
    if(req.url==='/redirect/models')return res.writeHead(302,{location:'/v1/models'}).end();
    assert.equal(req.url,'/v1/models');
    res.end(JSON.stringify({data:[{id:'deepseek-flash',context_window:8192,supports_vision:false},
      {id:'local',capabilities:{image_input:{supported:true}},supported_parameters:['tools'],max_output_tokens:512}]}));
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>{server.close();server.closeAllConnections();});
  const base='http://127.0.0.1:'+server.address().port;
  const p=config(base+'/v1').providers[0];
  const rows=await detect(p,'/unused-cv-test');
  assert.equal(rows[0].model.context,8192);
  assert.equal(rows[0].model.vision,false);
  assert.equal(rows[1].model.tools,true);
  assert.equal(rows[1].model.output,512);
  await assert.rejects(detect({...p,baseUrl:base+'/redirect'},'/unused-cv-test'),/302/);
  assert.equal(requests,2);
});

test('cc-switch model limits, thinking variants and GPT detection cap',()=>{
  const {derive}=require('../lib/provider-catalog');
  const get=id=>derive(id).model;
  assert.equal(derive({id:'gpt-6.3-astra',context_window:1050000}).model.context,272000);
  assert.equal(derive({id:'gpt-6.3-astra',context_window:64000}).model.context,64000);
  assert.equal(get('gpt-6.3-astra').levels.includes('none'),false);
  assert.ok(get('gpt-6.2-sol').levels.includes('none'));
  assert.equal(get('gpt-5.3-codex-spark').context,128000);
  assert.equal(get('gpt-image-1').context,undefined);
  assert.equal(get('deepseek-v4-pro').vision,false);
  assert.equal(get('deepseek-flash').output,384000);
  assert.equal(get('claude-opus-4-6').effort,'max');
  assert.deepEqual(get('claude-haiku-5-5').levels,[]);
});

test('DeepSeek uses compatible routes and preserves disabled thinking across protocols',()=>{
  const {bases}=require('../lib/provider-catalog').presets.find(p=>p.preset==='deepseek');
  for(const [protocol,path] of Object.entries({chat:'/v1/chat/completions',responses:'/responses',claude:'/anthropic/v1/messages'})){
    const c=config(bases[protocol],protocol);
    const m=createModels(c).select({modelId:2610});
    assert.equal(m.url.pathname,path);
    for(const [effort,value] of [['minimal','low'],['xhigh','high'],['ultra','max']]){
      const req=payload({...m,effort},{},true);
      assert.equal(req.reasoning?.effort??req.output_config?.effort??req.reasoning_effort,value);
      const off=payload({...m,effort,thinking:false},{},true);
      assert.equal(off.thinking.type,'disabled');
      assert.equal(off.reasoning??off.output_config??off.reasoning_effort,undefined);
    }
  }
});

test('explicit removal retires model and reasoning slots and allows empty providers',t=>{
  const {saveConfig,readConfig}=require('../lib/custom-models');
  const fs=require('node:fs'),dir=fs.mkdtempSync(require('node:os').tmpdir()+'/cv-remove-');
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const file=dir+'/models.json', c=config('https://example.org');
  c.providers[0].models=[{id:'old',effort:'high',levels:['low','high']}];
  const ui=saveConfig(c,file);
  const {slot,id}=ui.providers[0].models.pop();
  assert.throws(()=>saveConfig(ui,file));
  ui.removed=[{provider:'example',id,slot}];
  const empty=saveConfig(ui,file);
  assert.equal(empty.providers[0].models.length,0);
  assert.equal(readConfig(file).retiredSlots.length,2);
  empty.providers[0].models.push({id:'new'});
  assert.equal(saveConfig(empty,file).providers[0].models[0].slot,1648);
  assert.throws(()=>saveConfig(ui,file));
});

test('listExperiments rewrite disables use-aicode-mendel so periodic Mendel refreshes keep custom roles', () => {
  const { createModels } = require('../lib/custom-models');
  const c = config('https://example.org');
  c.providers[0].models = [{ id: 'orch-model', slot: 1648, roles: ['orchestrator', 'executor'] }];
  const cm = createModels(c);
  const raw = JSON.stringify({
    flags: [
      { name: 'orchestrator-model-roles', stringValue: JSON.stringify({ orchestrators: ['native-o'], executors: ['native-e'] }) },
      { name: 'use-aicode-mendel', boolValue: true },
      { keyString: 'shadow-call-aicode-mendel', bool_value: true },
      { name: 'unrelated-flag', boolValue: true }
    ]
  });
  const out = JSON.parse(cm.rewrite(raw, true));
  const byName = (n) => out.flags.find((f) => (f.name ?? f.keyString) === n);
  const rolesDoc = JSON.parse(byName('orchestrator-model-roles').stringValue);
  assert.ok(rolesDoc.orchestrators.length === 2, 'custom orchestrator should be appended');
  assert.ok(rolesDoc.executors.length === 2, 'custom executor should be appended');
  assert.equal(byName('use-aicode-mendel').boolValue, false, 'use-aicode-mendel must be forced false');
  assert.equal(byName('shadow-call-aicode-mendel').bool_value, false, 'shadow-call-aicode-mendel must be forced false');
  assert.equal(byName('unrelated-flag').boolValue, true, 'unrelated flags must remain untouched');
});

test('CloudCode proxy rejects non-loopback Host, browser Origin/Sec-Fetch-Site, and non-JSON POST Content-Type', async (t) => {
  const upstreamHits = [];
  const server = http.createServer(async (req, res) => {
    let raw = '';
    for await (const c of req) raw += c;
    upstreamHits.push({ method: req.method, url: req.url, headers: req.headers, raw });
    if (req.url === '/v1beta/models') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ models: [] }));
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({
      status: 'completed',
      output: [{ type: 'message', content: [{ text: 'ok' }] }]
    }));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port;
  const cfg = {
    enabled: true,
    providers: [{
      baseUrl: base + '/v1',
      protocol: 'responses',
      id: 'example',
      apiKey: 'secret-provider-key',
      models: [{ slot: 1650, id: 'demo', roles: ['orchestrator'] }]
    }]
  };
  const proxy = createCloudCodeContextProxy({
    allowLoopbackUpstreamForTest: true,
    upstreamUrl: base,
    customModels: cfg
  });
  t.after(async () => {
    await proxy.stop({ restoreUpstream: false });
    server.closeAllConnections?.();
    server.close();
  });
  const state = await proxy.applyConfig({
    enabled: true,
    overrides: {},
    syncLs: false,
    skipProbe: true
  });
  const proxyPort = new URL(state.localUrl).port;
  const payloadStr = JSON.stringify({
    model: 'MODEL_PLACEHOLDER_M1650',
    request: { contents: [{ role: 'user', parts: [{ text: 'ping' }] }] }
  });

  const sendRaw = ({ method = 'POST', path = '/v1internal:generateContent', headers = {}, body = payloadStr }) =>
    new Promise((resolve, reject) => {
      const req = http.request(
        { host: '127.0.0.1', port: Number(proxyPort), method, path, headers },
        async (res) => {
          let text = '';
          for await (const chunk of res) text += chunk;
          resolve({ status: res.statusCode, text });
        }
      );
      req.on('error', reject);
      if (body !== undefined && body !== null) req.write(body);
      req.end();
    });

  // 1. Non-loopback Host (DNS rebinding) -> 403
  const badHost = await sendRaw({
    headers: {
      Host: `attacker.example:${proxyPort}`,
      'Content-Type': 'application/json'
    }
  });
  assert.equal(badHost.status, 403);

  // 2. Wrong port on loopback Host -> 403
  const wrongPort = await sendRaw({
    headers: {
      Host: `127.0.0.1:${Number(proxyPort) + 1}`,
      'Content-Type': 'application/json'
    }
  });
  assert.equal(wrongPort.status, 403);

  // 3. Browser Origin header -> 403
  const withOrigin = await sendRaw({
    headers: {
      Host: `127.0.0.1:${proxyPort}`,
      Origin: 'https://attacker.example',
      'Content-Type': 'application/json'
    }
  });
  assert.equal(withOrigin.status, 403);

  // 4. Browser Sec-Fetch-Site header -> 403
  for (const fetchSite of ['cross-site', 'same-origin', 'none']) {
    const withFetchSite = await sendRaw({
      headers: {
        Host: `127.0.0.1:${proxyPort}`,
        'Sec-Fetch-Site': fetchSite,
        'Content-Type': 'application/json'
      }
    });
    assert.equal(withFetchSite.status, 403, `Sec-Fetch-Site: ${fetchSite} must be rejected`);
  }

  // 5. GET requests still enforce Host, Origin, and Sec-Fetch-Site
  const badGetOrigin = await sendRaw({
    method: 'GET',
    path: '/v1beta/models',
    headers: {
      Host: `127.0.0.1:${proxyPort}`,
      Origin: 'https://attacker.example'
    },
    body: null
  });
  assert.equal(badGetOrigin.status, 403);

  const badGetHost = await sendRaw({
    method: 'GET',
    path: '/v1beta/models',
    headers: {
      Host: `attacker.example:${proxyPort}`
    },
    body: null
  });
  assert.equal(badGetHost.status, 403);

  // 6. Non-JSON Content-Type on POST -> 415
  for (const ct of ['text/plain', 'text/plain; charset=utf-8', 'application/jsonx', '']) {
    const headers = { Host: `127.0.0.1:${proxyPort}` };
    if (ct) headers['Content-Type'] = ct;
    const badCt = await sendRaw({ headers });
    assert.equal(badCt.status, 415, `Content-Type "${ct}" must be rejected with 415`);
  }

  // 7. Combined CSRF / DNS-rebinding attack payload -> 403
  const combined = await sendRaw({
    headers: {
      Host: `attacker.example:${proxyPort}`,
      Origin: 'https://attacker.example',
      'Sec-Fetch-Site': 'cross-site',
      'Content-Type': 'text/plain'
    }
  });
  assert.equal(combined.status, 403);

  // None of the rejected requests may reach the custom LLM upstream
  assert.equal(upstreamHits.length, 0);

  // 8. Legitimate GET without Content-Type succeeds
  const okGet = await sendRaw({
    method: 'GET',
    path: '/v1beta/models',
    headers: {
      Host: `127.0.0.1:${proxyPort}`
    },
    body: null
  });
  assert.equal(okGet.status, 200);

  // 9. Legitimate POST with Application/JSON; charset=utf-8 succeeds
  const okPost = await sendRaw({
    headers: {
      Host: `127.0.0.1:${proxyPort}`,
      'Content-Type': 'Application/JSON; charset=utf-8'
    }
  });
  assert.equal(okPost.status, 200);
  assert.match(okPost.text, /"text":"ok"/);
  assert.equal(upstreamHits.length, 2);
});
