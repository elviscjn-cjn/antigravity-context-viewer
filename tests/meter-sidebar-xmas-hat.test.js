'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('全视图涉及头像的位置均支持当前登录账号右上方紧贴圣诞帽，且非当前登录账号严格不戴', () => {
  const files = [
    'src/renderer/sidebar-account.js',
    'src/renderer/insights-and-views.js',
    'src/renderer/context-settings-ui.js',
    'src/renderer/plan-page-redesign.js'
  ];
  for (const rel of files) {
    const src = fs.readFileSync(path.resolve(__dirname, '..', rel), 'utf8');
    assert.ok(!src.includes('\r\n'), `${rel} 必须保持 LF 换行`);
    assert.ok(src.includes('syncActiveAvatarHatNode'), `${rel} 必须接入当前活跃账号头像圣诞帽挂载器`);
    assert.ok(src.includes('pointer-events: none'), `${rel} 圣诞帽必须穿透点击事件`);
  }

  const saSrc = fs.readFileSync(path.resolve(__dirname, '../src/renderer/sidebar-account.js'), 'utf8');
  assert.ok(saSrc.includes("if (isEffectiveActive) { syncActiveAvatarHatNode(doc, avRing, true, 'saopt'); }"));
  assert.ok(saSrc.includes('mainHatEl.hidden = !activeAcc;'));

  const csSrc = fs.readFileSync(path.resolve(__dirname, '../src/renderer/context-settings-ui.js'), 'utf8');
  assert.ok(csSrc.includes("syncActiveAvatarHatNode(doc, heroAvRing, Boolean(activeAcc), 'achero')"));
  assert.ok(csSrc.includes("syncActiveAvatarHatNode(doc, rowAvRing, true, 'acrow')"));

  const ivSrc = fs.readFileSync(path.resolve(__dirname, '../src/renderer/insights-and-views.js'), 'utf8');
  assert.ok(ivSrc.includes("syncActiveAvatarHatNode(doc, avatarRing, true, 'ph')"));
  assert.ok(ivSrc.includes('if (isViewingCurrentActiveAcc)'));

  const ppSrc = fs.readFileSync(path.resolve(__dirname, '../src/renderer/plan-page-redesign.js'), 'utf8');
  assert.ok(ppSrc.includes("syncActiveAvatarHatNode(doc, ring, isPlanActiveAcc, 'plan')"));
});
