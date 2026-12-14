'use strict';
const { readConfig, createModels, sameDestination } = require('./custom-models');
const { openUpstreamProxySocket, createTunneledRequestAgent } = require('./cloudcode-proxy');
const all = ['none','minimal','low','medium','high','xhigh','max'];
const standard = ['low','medium','high'];
const extended = [...standard,'xhigh'];
const deepLevels = ['low','high','max'];
function model(id, context, output, levels=[], vision=true, effort=levels.includes('high')?'high':levels[0]||'') {
  const label = id.replace(/-(20\d{6})$/, '').replace(/(\d)-(\d)$/, '$1.$2')
    .split('-').map(x => ({gpt:'GPT',deepseek:'DeepSeek',oss:'OSS'}[x] || x[0].toUpperCase()+x.slice(1))).join(' ');
  return {id,label,context,output,levels,vision,tools:true,effort};
}
const deepBases = {chat:'https://api.deepseek.com/v1',responses:'https://api.deepseek.com',
  claude:'https://api.deepseek.com/anthropic'};
// Chat models from the supplied cc-switch table. Unspecified limits stay unset.
const presets = [
  { preset:'openai', name:'OpenAI', protocol:'responses', baseUrl:'https://api.openai.com/v1',
    models:[
      ...['6.3-astra','6.2-astra','6.2-sol','6.1-sol','6-sol','6-luna','5.6-sol','5.6-terra','5.6-luna']
        .map(v=>model('gpt-'+v,272000,128000,v.endsWith('astra')?[...extended,'max']:['none',...extended,'max'],true,'medium')),
      ...['5.5','5.4','5.4-mini','5.3-codex','5.2','5.2-codex'].map(v=>model('gpt-'+v,272000,128000,['none',...extended],true,'medium')),
      model('gpt-5.3-codex-spark',128000,32000,extended,true,'medium'),
      model('gpt-5.1',272000,128000,['none',...standard],true,'medium'),
      ...['gpt-5','gpt-5-mini'].map(id=>model(id,272000,128000,['minimal',...standard],true,'medium')),
      ...['gpt-oss-120b','gpt-oss-20b'].map(id=>model(id,131072,65536,[],false)),
      ...['o3','o4-mini'].map(id=>model(id,200000,100000,standard,true,'medium'))
    ] },
  { preset:'deepseek', name:'DeepSeek', protocol:'chat', baseUrl:deepBases.chat, bases:deepBases,
    models:[
      model('deepseek-flash',1048576,384000,deepLevels),
      model('deepseek-v4.1-flash',1000000,384000,deepLevels),
      ...['v4-flash','v4-flash-0731','v4-pro'].map(v=>model('deepseek-'+v,1000000,384000,deepLevels,false)),
      model('deepseek-v4-flash-vision-exp',1000000,384000),
      model('deepseek-v3.2',131072,32768,[],false), model('deepseek-r1',128000,32768,[],false),
      ...['deepseek-chat','deepseek-reasoner'].map(id=>model(id,undefined,undefined,[],false))
    ] },
  { preset:'claude', name:'Claude', protocol:'claude', baseUrl:'https://api.anthropic.com/v1',
    models:[
      ...['opus-5-5','opus-5'].map(v=>model('claude-'+v,1000000,128000,[...standard,'max'],true,'medium')),
      ...['opus-4-8','opus-4-7','sonnet-5','fable-5-1','fable-5'].map(v=>model('claude-'+v,1000000,128000,['xhigh','max'])),
      model('claude-opus-4-6',1000000,128000,[],true,'max'),
      model('claude-opus-4-5-20251101',200000,64000),
      model('claude-sonnet-5-5',1000000,128000,standard),
      model('claude-sonnet-4-6',1000000,128000), model('claude-haiku-5-5',1000000,128000),
      model('claude-haiku-4-5-20251001',200000,64000)
    ] }
];
function derive(entry) {
  const id = typeof entry === 'string' ? entry : entry?.id;
  if (typeof id !== 'string' || !id.trim() || id.length > 180) return;
  const known = presets.flatMap(p=>p.models).find(m=>m.id===id);
  const data = { ...known, id };
  const caps = entry.capabilities || {};
  const detected = {};
  for (const [k,v] of Object.entries({
    context:entry.context_length ?? entry.context_window ?? entry.max_input_tokens ?? entry.inputTokenLimit,
    output:entry.max_output_tokens ?? entry.max_tokens ?? entry.max_completion_tokens ?? entry.outputTokenLimit ?? entry.top_provider?.max_completion_tokens
  })) if (Number.isSafeInteger(Number(v)) && Number(v)>0) detected[k]=Number(v);
  if (/^(?:openai\/)?gpt-(?:5\.[6-9]|6)(?:[.-]|$)/i.test(id) && !/image/i.test(id))
    data.context = Math.min(272000, detected.context ?? 272000);
  if (data.context===272000 && detected.context>272000) detected.context=272000;
  const modalities = entry.input_modalities ?? entry.architecture?.input_modalities;
  const vision = entry.supports_vision ?? entry.supportsImages ?? caps.image_input?.supported ?? caps.vision;
  const tools = entry.supports_tools ?? caps.tools?.supported ?? caps.tools;
  if (typeof vision==='boolean') detected.vision=vision;
  else if (Array.isArray(modalities)) detected.vision=modalities.includes('image');
  if (typeof tools==='boolean') detected.tools=tools;
  else if (Array.isArray(entry.supported_parameters)) detected.tools=entry.supported_parameters.includes('tools');
  const efforts = entry.reasoning_efforts ?? entry.supported_reasoning_efforts ??
    (caps.effort ? all.filter(level=>caps.effort[level]?.supported) : undefined);
  if (Array.isArray(efforts)) {
    const supported=all.filter(x=>efforts.includes(x));
    if (supported.length) {
      detected.levels=supported.length>1?supported:[];
      detected.effort=supported.includes(known?.effort)?known.effort:supported.includes('high')?'high':supported[0];
    }
  }
  const label = entry.display_name ?? entry.name;
  if (typeof label==='string' && label.length<150) detected.label=label;
  return { model:{...data,...detected}, reported:Object.keys(detected), known:!!known };
}

async function detect(provider, file) {
  const {id, protocol, baseUrl, allowLanHttp} = provider;
  const old = readConfig(file).providers?.find(p=>sameDestination(p,provider));
  const apiKey = provider.apiKey || old?.apiKey;
  if (!apiKey) throw Error('请先填写当前端点的密钥');
  const p = {id, protocol, baseUrl, allowLanHttp:allowLanHttp===true, apiKey, models:[]};
  try { createModels({providers:[p]}); } catch { throw Error('请检查提供商、协议和 API 地址'); }
  const url = new URL(baseUrl.replace(/\/+$/, '') + '/models');
  const transport = require(url.protocol==='https:'?'node:https':'node:http');
  const deep = url.origin===deepBases.responses && Object.values(deepBases).includes(baseUrl.replace(/\/+$/, ''));
  if (deep) url.pathname='/models';
  const headers = protocol==='claude' && !deep
    ? {'anthropic-version':'2023-06-01','x-api-key':apiKey}
    : {authorization:'Bearer '+apiKey};
  let response;
  try {
    const socket = await openUpstreamProxySocket(url);
    const agent = socket ? createTunneledRequestAgent(transport,socket) : false;
    response = await new Promise((resolve,reject)=>{
      transport.get(url,{agent,headers,signal:AbortSignal.timeout(12000)},resolve).once('error',reject);
    });
  } catch { throw Error('无法连接模型目录，请检查代理或地址'); }
  if (response.statusCode!==200) {
    response.destroy();
    throw Error('模型目录返回 HTTP '+response.statusCode);
  }
  try {
    const chunks=[];
    let size=0;
    for await (const buf of response) {
      if ((size+=buf.length)>4194304) throw Error();
      chunks.push(buf);
    }
    const body=JSON.parse(Buffer.concat(chunks).toString());
    const rows=body.data ?? body.models ?? body;
    const unique=new Map();
    for (const row of rows) {
      const item=derive(row);
      if (item) unique.set(item.model.id,item);
    }
    if (!unique.size) throw Error();
    return [...unique.values()];
  } catch { throw Error('未读到有效模型列表，可手动配置'); }
}
module.exports = { presets, detect, derive };
