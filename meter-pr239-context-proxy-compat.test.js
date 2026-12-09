'use strict';
process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const {
  resolveModelContextLimit,
  rewriteFetchAvailableModelsPayload
} = require('./cloudcode-proxy');
const {
  getPluginSettings,
  savePluginSettings
} = require('./meter-collector');

test('pr239-compat-1: 固定值与旧版整数规则遇到物理可用窗口不足 32K 的小模型时必须跳过不改写，不得写入超过模型 maxTokens 的上限', () => {
  const tinyTabModel = { model: 'tab_flash_lite_preview', maxTokens: 16384, maxOutputTokens: 4096 };
  const imageModel = { model: 'gemini-3.1-flash-image', maxTokens: 65536, maxOutputTokens: 65536 };
  const claude1m = { model: 'claude-sonnet-5-5-medium', maxTokens: 1000000, maxOutputTokens: 128000 };
  const unknownWindowModel = { model: 'custom-no-metadata' };

  assert.equal(resolveModelContextLimit(500000, tinyTabModel), null, '16K 模型可用输入上界不足 32K，500K 固定值应跳过');
  assert.equal(resolveModelContextLimit(1000000, imageModel), null, '64K/64K 模型可用输入上界为 0，旧版 1000000 规则应跳过');
  assert.equal(resolveModelContextLimit(1000000, claude1m), 872000, '1M/128K 模型应自动封顶至 872000');
  assert.equal(resolveModelContextLimit(500000, unknownWindowModel), 500000, '未上报 maxTokens 的模型保留固定值');

  const payload = JSON.stringify({
    models: {
      tab_flash_lite_preview: { ...tinyTabModel },
      'gemini-3.1-flash-image': { ...imageModel },
      'claude-sonnet-5-5-medium': { ...claude1m, modelExperiments: { experiments: { CASCADE_USE_EXPERIMENT_CHECKPOINTER: { stringValue: '{"max_token_limit":"256000"}' } } } }
    }
  });
  const rewritten = rewriteFetchAvailableModelsPayload(payload, { '*': 1000000 });
  assert.equal(rewritten.modified, true);
  const parsed = JSON.parse(rewritten.text);
  assert.equal(parsed.models.tab_flash_lite_preview.modelExperiments, undefined, '16K 模型不得被写入 1000000');
  assert.equal(parsed.models['gemini-3.1-flash-image'].modelExperiments, undefined, '64K/64K 模型不得被写入 1000000');
  const ck = JSON.parse(parsed.models['claude-sonnet-5-5-medium'].modelExperiments.experiments.CASCADE_USE_EXPERIMENT_CHECKPOINTER.stringValue);
  assert.equal(ck.max_token_limit, '872000');
});

test('pr239-compat-2: 旧版本保存的整数上下文规则 ({"*": 1000000}) 升级后可读且保存不丢', (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-pr239-legacy-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));
  const planFile = path.join(tmpDir, 'custom_plan_v1.json');
  fs.writeFileSync(planFile, JSON.stringify({
    version: 1,
    uiPreferences: {
      cloudCodeContextProxyEnabled: true,
      cloudCodeContextOverrides: { '*': 1000000 }
    }
  }, null, 2), 'utf8');

  const loaded = getPluginSettings({ agDir: tmpDir });
  assert.equal(loaded.cloudCodeContextProxyEnabled, true);
  assert.deepEqual(loaded.cloudCodeContextOverrides, { '*': 1000000 });

  savePluginSettings({ cloudCodeContextProxyEnabled: true, cloudCodeContextOverrides: loaded.cloudCodeContextOverrides }, { agDir: tmpDir });
  const reloaded = getPluginSettings({ agDir: tmpDir });
  assert.deepEqual(reloaded.cloudCodeContextOverrides, { '*': 1000000 });
});
