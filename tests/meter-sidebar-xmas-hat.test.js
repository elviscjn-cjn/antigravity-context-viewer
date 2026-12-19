'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('侧边栏左下角主账号头像佩戴右上方紧贴 C 款软塌长尾圣诞帽且不遮挡交互与在线绿点', () => {
  const srcPath = path.resolve(__dirname, '../src/renderer/sidebar-account.js');
  const src = fs.readFileSync(srcPath, 'utf8');
  assert.ok(!src.includes('\r\n'), 'sidebar-account.js 必须保持 LF 换行');

  assert.ok(src.includes('id="ag-sa-xmas-hat"'), '左下角主头像环内应挂载 #ag-sa-xmas-hat');
  assert.ok(src.includes('class="sa-xmas-hat-body"'), '应包含 C 款红色软塌长尾帽身矢量路径');
  assert.ok(src.includes('class="sa-xmas-hat-brim"'), '应包含紧贴右上球面弧形白绒帽檐路径');
  assert.ok(src.includes('class="sa-xmas-hat-pom"'), '应包含右侧软垂末端白绒球');

  // 确认非交互穿透与父级不裁切
  const hatCssIdx = src.indexOf('.sa-xmas-hat {');
  assert.ok(hatCssIdx > 0, '应定义 .sa-xmas-hat 样式');
  const hatCssBlock = src.slice(hatCssIdx, hatCssIdx + 420);
  assert.ok(hatCssBlock.includes('pointer-events: none;'), '圣诞帽必须 pointer-events: none 不阻挡头像点击');
  assert.ok(hatCssBlock.includes('z-index: 3;'), '圣诞帽层级应高于头像环边框');

  // 确认仅左下角主胶囊触发器佩戴圣诞帽，快捷切号列表项 .sa-opt 不重复堆叠圣诞帽
  const countHatId = (src.match(/ag-sa-xmas-hat/g) || []).length;
  assert.equal(countHatId, 1, '仅左下角主账号头像挂载单个圣诞帽节点');
});
