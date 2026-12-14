'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {rates,validate,quote,index}=require('../lib/model-pricing');
test('Astra charges full prompt including hits only above the exact boundary',()=>{
  const p=rates['gpt-6.3-astra'];
  const usage={inputTokens:2000,cacheReadTokens:270000,outputTokens:1000};
  assert.equal(quote(p,usage).costUSD,.164);
  assert.equal(quote(p,{...usage,inputTokens:2001}).costUSD,.308016);
  assert.equal(quote({...p,scope:'excess'},{inputTokens:273000}).costUSD,2.192);
});
test('Haiku includes cache creation and reads in threshold',()=>{
  const p=rates['claude-haiku-5-5'];
  assert.equal(quote(p,{cacheReadTokens:100000}).costUSD,.001);
  assert.deepEqual(quote(p,{cacheReadTokens:100000,cacheWriteTokens:1}).rules,['long']);
});
test('DeepSeek schedules use UTC start inclusive, end exclusive and holiday exceptions',()=>{
  const p=rates['deepseek-flash'];
  const cost=t=>quote(p,{cacheReadTokens:1000000},Date.parse(t+'Z')).costUSD;
  for(const t of ['2026-12-15T01:00','2026-12-15T09:59'])assert.equal(cost(t),.006);
  for(const t of ['2026-12-15T04:00','2026-12-15T10:00','2026-12-13T01:00','2027-02-08T01:00'])assert.equal(cost(t),.003);
  assert.equal(quote(p,{inputTokens:1000},null),null);
});
test('manual prices allow zero and reject invalid numbers or times',()=>{
  for(const p of Object.values(rates))validate(p);
  validate({input:0,output:0});
  assert.throws(()=>validate({input:-1,output:0}));
  assert.throws(()=>validate({input:1,output:2,windows:'25:00-26:00'}));
  assert.equal(quote({input:1,output:2,windows:'22:00-02:00',peakFactor:3},{inputTokens:1000000},Date.parse('2026-12-15T23:00Z')).costUSD,3);
});
test('custom rates survive save and retirement without matching native names',t=>{
  const fs=require('node:fs'),dir=fs.mkdtempSync(require('node:os').tmpdir()+'/cv-rate-');
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const {saveConfig,readConfig}=require('../lib/custom-models');
  const file=dir+'/c.json',pricing={input:1.25,cache:0,output:3};
  const ui=saveConfig({providers:[{id:'test',baseUrl:'https://example.org',protocol:'chat',apiKey:'test',models:[{id:'claude-opus-5',pricing}]}]},file);
  const m=ui.providers[0].models.pop();
  const lookup=()=>index(readConfig(file))({modelExactId:'model_placeholder_m'+m.slot});
  assert.deepEqual(lookup().pricing,pricing);
  assert.equal(index(readConfig(file))({model:'claude-opus-5'}),undefined);
  saveConfig({...ui,removed:[{provider:'test',slot:m.slot,id:m.id}]},file);
  assert.deepEqual(lookup().pricing,pricing);
});
test('legacy external identifiers override stale native display labels',()=>{
  const lookup=index({providers:[{models:[{id:'gpt-6.3-astra',slot:1650,label:'Astra'}]}]});
  const hit=lookup({model:'custom-hermes-node-gpt-6-3-astra-abc-medium',modelLabel:'Gemini 4 Neon',modelExactId:'MODEL_PLACEHOLDER_M532'});
  assert.equal(hit.label,'Astra');
});
test('external calls do not accrue to the signed-in account or unattributed bucket',()=>{
  const {buildAccountUsageBreakdown}=require('../lib/meter-collector');
  const accountScopeKey='acct_0123456789abcdef';
  const base={accountScopeKey,date:'2026-12-15',source:'desktop',model:'test',inputTokens:10};
  const daily={'2026-12-15':{input:30,cache:0,output:0,total:30,steps:2}};
  const result=buildAccountUsageBreakdown({
    finalCallsEntries:[['native',base],['external',{...base,externalModel:true,inputTokens:20}]],
    dailyMapAll:daily,mergedDesktop:daily,mergedCli:{},mergedLegacyUnallocated:{}
  });
  assert.equal(result.byAccount.external.totalTokens,20);
  assert.equal(result.byAccount[accountScopeKey].totalTokens,10);
  assert.equal(result.unattributed.totalTokens,0);
});
test('legacy GPT and DeepSeek placeholders match only known external aliases',()=>{
  const match=index({}),modelExactId='model_placeholder_m12';
  assert.equal(match({modelExactId,model:'GPT 6.3 Astra (High)'}).id,'gpt-6.3-astra');
  assert.equal(match({modelExactId,model:'DeepSeek V4.1 Flash (Max)'}).id,'deepseek-flash');
  assert.equal(match({modelExactId,model:'Claude Opus 5.5'}),undefined);
  assert.equal(match({modelExactId,model:'Gemini 4 Neon'}),undefined);
});
