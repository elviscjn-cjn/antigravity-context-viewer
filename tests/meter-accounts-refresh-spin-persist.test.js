'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SETTINGS_SRC = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'context-settings-ui.js'), 'utf8');
const HOST_SETTINGS_SRC = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'host-settings.js'), 'utf8');

test('账号额度刷新按钮在 accountsPageShadow 内自带连续 760ms linear 旋转动画', () => {
  assert.match(
    SETTINGS_SRC,
    /\.ag-ac-icon-btn\.is-spinning svg,\s*\.ag-ns-btn\.is-spinning svg,\s*#ag-ac-btn-refresh\.is-running svg,\s*#ag-ac-btn-refresh\.is-spinning svg,\s*\.ag-ac-refresh-progress-btn\.is-running svg,\s*\.ag-ac-refresh-progress-btn\.is-spinning svg\s*\{\s*display:\s*block;\s*transform-origin:\s*50%\s*50%;\s*animation:\s*ag-ns-spin\s*760ms\s*linear\s*infinite;/
  );
  assert.match(SETTINGS_SRC, /@media \(prefers-reduced-motion: reduce\)[\s\S]*?#ag-ac-btn-refresh\.is-running svg,[\s\S]*?\.ag-ac-refresh-progress-btn\.is-spinning svg,/);
});

test('顶部批量刷新按钮的 is-spinning 不会被重绘或单行收尾提前移除', () => {
  assert.match(
    HOST_SETTINGS_SRC,
    /if \(isSpinActive\) setAttrIfChanged\(rfBtn, 'data-ag-ac-batch-spinning', 'true'\);\s*else rfBtn\.removeAttribute\?\.\('data-ag-ac-batch-spinning'\);/
  );
  assert.match(
    SETTINGS_SRC,
    /if \(topBtn && localState\.refreshingEmails\.size === 0 && !topBtn\.classList\?\.contains\?\.\('is-running'\) && topBtn\.getAttribute\?\.\('data-ag-ac-batch-spinning'\) !== 'true'\)/
  );
  assert.match(
    SETTINGS_SRC,
    /var topBatchSpinning = Boolean\(btnRef\.classList\?\.contains\?\.\('is-running'\) \|\| btnRef\.getAttribute\?\.\('data-ag-ac-batch-spinning'\) === 'true'\);\s*btnRef\.disabled = busy \|\| activeRefreshing;\s*btnRef\.classList\.toggle\('is-spinning', activeRefreshing \|\| topBatchSpinning\);/
  );
});
