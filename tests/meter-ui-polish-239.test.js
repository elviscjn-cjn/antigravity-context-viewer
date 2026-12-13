'use strict';
process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const compactRightPaneMod = require('../src/renderer/compact-right-pane');

test('全部20种语言概览分类术语统一: Skills->技能, 注入内容->注入与规则', () => {
  const { COMPACT_I18N } = compactRightPaneMod;

  assert.equal(COMPACT_I18N['zh-CN'].catSkills, '技能');
  assert.equal(COMPACT_I18N['zh-CN'].catInjection, '注入与规则');
  assert.equal(COMPACT_I18N['zh-TW'].catSkills, '技能');
  assert.equal(COMPACT_I18N['zh-TW'].catInjection, '注入與規則');
  assert.ok(COMPACT_I18N.en.catSkills);
  assert.ok(COMPACT_I18N.en.catInjection);

  const localesDir = path.join(__dirname, '..', 'src/renderer/locales');
  const files = fs.readdirSync(localesDir).filter(f => f.endsWith('.json')).sort();
  assert.equal(files.length, 18);
  for (const file of files) {
    const dict = JSON.parse(fs.readFileSync(path.join(localesDir, file), 'utf8'));
    assert.ok(dict['compactRightPane.catSkills'], `${file} 缺少 compactRightPane.catSkills`);
    assert.ok(dict['compactRightPane.catInjection'], `${file} 缺少 compactRightPane.catInjection`);
  }

  assert.equal(fs.existsSync(path.join(__dirname, '..', 'src/renderer/conversation-details.js')), false, '多余的 conversation-details.js 应已移除');
});
