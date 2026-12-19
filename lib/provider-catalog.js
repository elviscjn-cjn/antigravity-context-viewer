'use strict';
const {
  readConfig,
  createModels,
  sameDestination,
  isDirectLocalOrPrivateHost,
  isAllowedLocalHttpUrl,
  LOCAL_HTTP_FALLBACK_KEY
} = require('./custom-models');
const { openUpstreamProxySocket, createTunneledRequestAgent } = require('./cloudcode-proxy');
const all = ['none','minimal','low','medium','high','xhigh','max'];
const standard = ['low','medium','high'];
const extended = [...standard,'xhigh'];
const deepV4Levels = ['none','low','high','max'];
const deepClassicLevels = ['none','high'];
const claudeExtendedLevels = ['none','low','medium','high','max'];
function formatExternalModelDisplayLabel(rawId) {
  const clean = String(rawId || '').trim().split('/').pop() || '';
  if (!clean) return '';
  return clean
    .replace(/-(20\d{6})$/, '')
    .replace(/^(claude-[a-z]+-\d)-(\d)(?=-|$)/i, '$1.$2')
    .split('-')
    .filter(Boolean)
    .map((x) => {
      const low = x.toLowerCase();
      if (low === 'gpt') return 'GPT';
      if (low === 'deepseek') return 'DeepSeek';
      if (low === 'oss') return 'OSS';
      if (/^r\d+$/i.test(x) || /^v\d+(?:\.\d+)*$/i.test(x) || /^o\d+$/i.test(x)) return x.toUpperCase();
      return x[0].toUpperCase() + x.slice(1);
    })
    .join(' ');
}
function model(id, context, output, levels=[], vision=true, effort=levels.includes('high')?'high':levels[0]||'', customLabel='') {
  const label = customLabel || formatExternalModelDisplayLabel(id);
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
      model('deepseek-flash',1048576,384000,deepV4Levels,true,'high','DeepSeek-V4.1-Flash 1214'),
      model('deepseek-v4-pro',1000000,384000,deepV4Levels,false,'high','DeepSeek-V4-Pro')
    ] },
  { preset:'claude', name:'Claude', protocol:'claude', baseUrl:'https://api.anthropic.com/v1',
    models:[
      ...['opus-5-5','opus-5'].map(v=>model('claude-'+v,1000000,128000,['none',...standard,'max'],true,'medium')),
      ...['opus-4-8','opus-4-7','sonnet-5','fable-5-1','fable-5'].map(v=>model('claude-'+v,1000000,128000,['none','low','medium','high','xhigh','max'],true,'high')),
      model('claude-opus-4-6',1000000,128000,claudeExtendedLevels,true,'max'),
      model('claude-opus-4-5-20251101',200000,64000,claudeExtendedLevels,true,'high'),
      model('claude-sonnet-5-5',1000000,128000,['none',...standard],true,'high'),
      model('claude-sonnet-4-6',1000000,128000,claudeExtendedLevels,true,'high'),
      model('claude-haiku-5-5',1000000,128000,[],true,''),
      model('claude-haiku-4-5-20251001',200000,64000,claudeExtendedLevels,true,'high')
    ] }
];
function inferDefaultThinkingLevels(id) {
  const tail = String(id || '').trim().toLowerCase().split('/').pop();
  if (!tail || /image|embed|whisper|tts|audio|moderation|rerank/i.test(tail)) return null;
  if (/^deepseek[-_. ]?(?:v4|flash)/i.test(tail)) return { levels: deepV4Levels.slice(), effort: 'high' };
  if (/^deepseek[-_. ]?(?:r1|reasoner)/i.test(tail)) return { levels: ['low','high','max'], effort: 'high' };
  if (/^deepseek[-_. ]?(?:v3|chat)/i.test(tail)) return { levels: deepClassicLevels.slice(), effort: 'high' };
  if (/^claude-(?:opus|sonnet)-(?:4|5)|^claude-3-7-sonnet|^claude-haiku-4-5/i.test(tail)) {
    return { levels: claudeExtendedLevels.slice(), effort: 'high' };
  }
  if (/^(?:gpt-[56]|codex)/i.test(tail)) return { levels: ['none',...extended], effort: 'medium' };
  if (/^o[134](?:[-_.]|$)/i.test(tail)) return { levels: standard.slice(), effort: 'medium' };
  return null;
}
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
  } else if (!known) {
    const inferred = inferDefaultThinkingLevels(id);
    if (inferred) {
      data.levels = inferred.levels;
      data.effort = inferred.effort;
    }
  }
  const rawLabel = entry.display_name ?? entry.name;
  const harnessBadge = typeof entry.client_metadata?.['deepseek-harness']?.badge?.text === 'string'
    ? entry.client_metadata['deepseek-harness'].badge.text.trim()
    : '';
  if (typeof rawLabel === 'string' && rawLabel.trim() && rawLabel.length < 150) {
    const cleanLabel = rawLabel.trim();
    const withBadge = harnessBadge && !cleanLabel.toLowerCase().includes(harnessBadge.toLowerCase())
      ? `${cleanLabel} ${harnessBadge}`
      : cleanLabel;
    detected.label = withBadge.slice(0, 149);
  }
  return { model:{...data,...detected}, reported:Object.keys(detected), known:!!known };
}

async function detect(provider, file, options = {}) {
  const {id, protocol, baseUrl, allowLanHttp} = provider;
  const old = readConfig(file).providers?.find(p=>sameDestination(p,provider));
  let apiKey = provider.apiKey || old?.apiKey;
  if (!apiKey && isAllowedLocalHttpUrl(baseUrl, allowLanHttp === true)) {
    apiKey = LOCAL_HTTP_FALLBACK_KEY;
  }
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
  const isDirectTarget = isDirectLocalOrPrivateHost(url.hostname);
  let directAgent = null;
  let tunneledSocket = null;
  let response;
  try {
    tunneledSocket = isDirectTarget
      ? null
      : await openUpstreamProxySocket(url, options.proxyOptions || {});
    const agent = tunneledSocket
      ? createTunneledRequestAgent(transport, tunneledSocket)
      : (isDirectTarget ? (directAgent = new transport.Agent({ keepAlive: false, proxyEnv: {} })) : false);
    response = await new Promise((resolve,reject)=>{
      transport.get(url,{agent,headers,signal:AbortSignal.timeout(12000)},resolve).once('error',reject);
    });
  } catch {
    if (tunneledSocket && !tunneledSocket.destroyed) { try { tunneledSocket.destroy(); } catch {} }
    if (directAgent) { try { directAgent.destroy(); } catch {} }
    throw Error('无法连接模型目录，请检查代理或地址');
  }
  if (response.statusCode!==200) {
    response.destroy();
    if (directAgent) { try { directAgent.destroy(); } catch {} }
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
  } catch { throw Error('未读到有效模型列表，可手动配置'); } finally {
    if (directAgent) { try { directAgent.destroy(); } catch {} }
  }
}
module.exports = { presets, detect, derive, formatExternalModelDisplayLabel };
