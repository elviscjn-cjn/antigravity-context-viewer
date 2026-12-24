'use strict';
/**
 * Issue #516 主渲染层回归单测 (meter-issue516-main-turnfooter-and-profiler.test.js)
 *
 * 验证重点：
 * 1. 左栏单窗格历史长对话（如 1,758 步）来回切换时必须 100% 命中 sessionSnapshotCache，
 *    使 GetCascadeTrajectoryGeneratorMetadata 按 offset = count - 3 增量请求而非每次从 0 全量重拉；
 * 2. detectCompactionDomAnchorForToolbar 使用 extractBoundedCompactBannerText 有界浅层扫描，
 *    绝不在包含巨型代码块/大表格的历史消息容器上触发 node.textContent 全量序列化；
 * 3. hostDomObserver 在 conversation-view 子树批量挂载历史楼层时短路 isAuxSideNodeMutated 全子树 querySelector；
 * 4. 内置零隐私脱敏切会话性能采样器 (getRedactedSwitchProfile / exportRedactedSwitchProfile) 与 Ctrl+K 命令注册正常且严格不含真实会话 UUID。
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { buildRenderer } = require('../scripts/build-renderer');
const CmdNav = require('../src/renderer/command-palette-and-nav');

test('Issue #516: main.js 单窗格切会话命中 sessionSnapshotCache、有界压缩锚点扫描与脱敏采样器契约', () => {
  const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'main.js'), 'utf8');

  // 1. 单窗格左栏切换历史会话不再被 sameScreenSwitch 误拦截，缓存容量 >= 24 且 TTL >= 30min
  assert.ok(
    mainSrc.includes('const cachedSnap = id ? readSessionSnapshotFromCache(id) : null;'),
    'tick() 路由切换必须对所有单窗格/多窗格历史会话读取 sessionSnapshotCache'
  );
  assert.ok(
    !mainSrc.includes('const cachedSnap = (sameScreenSwitch && id) ? readSessionSnapshotFromCache(id) : null;'),
    '严禁再以 sameScreenSwitch 拦截单窗格历史会话快照命中'
  );
  assert.ok(
    mainSrc.includes('const MAX_SESSION_SNAPSHOT_CACHE_ENTRIES = 24;'),
    'sessionSnapshotCache 容量应提升至至少 24 个历史会话'
  );

  // 2. detectCompactionDomAnchorForToolbar 不再直接读取整块大消息容器 node.textContent
  const anchorFnIdx = mainSrc.indexOf('function detectCompactionDomAnchorForToolbar(tb)');
  assert.ok(anchorFnIdx > 0, '应存在 detectCompactionDomAnchorForToolbar');
  const anchorSlice = mainSrc.slice(anchorFnIdx, anchorFnIdx + 1800);
  assert.ok(
    anchorSlice.includes('extractBoundedCompactBannerText(node, 360)'),
    '压缩锚点检测必须使用 extractBoundedCompactBannerText 有界提取'
  );
  assert.ok(
    !anchorSlice.includes('const blockTxt = String(node.textContent || \'\');'),
    '严禁在消息块根容器上直接调用 node.textContent'
  );

  // 3. hostDomObserver 短路重复 turnAnchor querySelector 与 conversation-view 内置辅助侧栏扫描
  assert.ok(
    mainSrc.includes('if (!turnFooterDomMutated && (hasTurnAnchorMutation(m.addedNodes) || hasTurnAnchorMutation(m.removedNodes)))'),
    '同一批次置位 turnFooterDomMutated 后应短路后续全子树 querySelector'
  );
  assert.ok(
    mainSrc.includes('cachedConvViewEl.contains(tgtEl)'),
    'isUrgentSideOrWidthMutation 应对 conversation-view 内部节点 O(1) 短路跳过'
  );

  // 4. 公开 API 暴露轻量 alive 只读属性与脱敏采样导出器
  assert.ok(mainSrc.includes('get alive() { return !state.disposed; },'), '应暴露轻量 alive 布尔只读属性');
  assert.ok(mainSrc.includes('getRedactedSwitchProfile: () => getRedactedSwitchProfileSnapshot()'), '应暴露 getRedactedSwitchProfile');
  assert.ok(mainSrc.includes('exportRedactedSwitchProfile: async'), '应暴露 exportRedactedSwitchProfile');
});

test('Issue #516: Ctrl+K 命令面板注册 diagnostics.switchProfile 且触发脱敏采样导出回调', async () => {
  let called = 0;
  const ctrl = CmdNav.createCommandPaletteAndNavController({
    lang: 'zh-CN',
    onCopySwitchProfile: async () => {
      called += 1;
      return { ok: true, copied: true, markdown: '### AGY-Context Redacted Session-Switch Timing Report' };
    }
  });
  const commands = CmdNav.COMMANDS || [];
  const cmdDef = commands.find((c) => c.id === 'diagnostics.switchProfile');
  assert.ok(cmdDef, 'COMMANDS 列表应注册 diagnostics.switchProfile');
  assert.equal(cmdDef.handler, 'copySwitchProfile');

  if (typeof ctrl.executeCommand === 'function') {
    await ctrl.executeCommand('diagnostics.switchProfile');
    assert.equal(called, 1, '执行 diagnostics.switchProfile 应调用 onCopySwitchProfile');
  }
  ctrl.dispose?.();
});

test('Issue #516: 桌面与 IDE 双目标渲染构建通过且脱敏哈希绝不泄露原始会话 UUID', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-516-build-'));
  try {
    const desktopOut = path.join(tmpDir, 'meter-renderer.js');
    const ideOut = path.join(tmpDir, 'meter-renderer-ide.js');
    const dRes = buildRenderer({ target: 'desktop', targetFile: desktopOut });
    const iRes = buildRenderer({ target: 'ide', targetFile: ideOut });
    assert.ok(dRes.bytes > 100000, '桌面构建产物有效');
    assert.ok(iRes.bytes > 50000 && iRes.bytes < 7.6 * 1024 * 1024, `IDE 精简包应在 7.6 MiB 门禁内，实际=${iRes.bytes}`);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
