'use strict';
process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

const collector = require('../lib/meter-collector');
const compactPane = require('../src/renderer/compact-right-pane');
const meterMain = require('../lib/meter-main');
const { createLiveRequestHandler } = require('../lib/live-host');

function createFakeEnvFixture(rootDir) {
  const geminiRoot = path.join(rootDir, '.gemini');
  const agentsRoot = path.join(rootDir, '.agents');
  const userRulesDir = path.join(geminiRoot, 'config', 'rules');
  const pluginRulesDir = path.join(geminiRoot, 'config', 'plugins', 'demo-plugin', 'rules');
  const userSkillsDir = path.join(geminiRoot, 'config', 'skills');
  const agentsSkillsDir = path.join(agentsRoot, 'skills');
  const mcpServerDir = path.join(geminiRoot, 'antigravity', 'mcp', 'demo_mcp');

  fs.mkdirSync(userRulesDir, { recursive: true });
  fs.mkdirSync(pluginRulesDir, { recursive: true });
  fs.mkdirSync(path.join(userSkillsDir, 'shared-skill'), { recursive: true });
  fs.mkdirSync(path.join(agentsSkillsDir, 'shared-skill'), { recursive: true });
  fs.mkdirSync(path.join(agentsSkillsDir, '中文 技能'), { recursive: true });
  fs.mkdirSync(mcpServerDir, { recursive: true });

  // 1. 两个来源的同名文件（AGENTS.md & shared-skill/SKILL.md）
  fs.writeFileSync(path.join(userRulesDir, 'AGENTS.md'), '# User AGENTS\nUSER_ONLY_MARKER_111\n', 'utf8');
  fs.writeFileSync(path.join(pluginRulesDir, 'AGENTS.md'), '# Plugin AGENTS\nPLUGIN_ONLY_MARKER_222\n', 'utf8');
  fs.writeFileSync(path.join(userSkillsDir, 'shared-skill', 'SKILL.md'), '# User Skill\nSKILL_USER_AAA\n', 'utf8');
  fs.writeFileSync(path.join(agentsSkillsDir, 'shared-skill', 'SKILL.md'), '# Agents Skill\nSKILL_AGENTS_BBB\n', 'utf8');

  // 2. 中文和空格文件名
  fs.writeFileSync(path.join(userRulesDir, '核心 规则 说明.md'), '# 中文规则\n中文内容正常显示\n', 'utf8');
  fs.writeFileSync(path.join(agentsSkillsDir, '中文 技能', 'SKILL.md'), '# 中文技能\n技能说明正文\n', 'utf8');
  fs.writeFileSync(path.join(mcpServerDir, 'instructions.md'), '# Demo MCP Instructions\nMCP_INS_CONTENT\n', 'utf8');
  fs.writeFileSync(path.join(mcpServerDir, '中文 工具.json'), JSON.stringify({ name: '中文 工具', description: '工具定义正文' }, null, 2), 'utf8');

  // 3. 超大文件（> 1 MB）
  const bigBuf = Buffer.alloc(1024 * 1024 + 4096, 'A');
  fs.writeFileSync(path.join(userRulesDir, 'huge-rule.md'), bigBuf);

  // 4. 含恶意 HTML 的 Markdown 文件
  fs.writeFileSync(
    path.join(userRulesDir, 'xss-test.md'),
    '# Safe\n<script>window.__AG_XSS_HIT=1</script><img src=x onerror="window.__AG_XSS_HIT=2"><svg onload="window.__AG_XSS_HIT=3">\n',
    'utf8'
  );

  // 5. 非允许扩展名（不应暴露或读取）
  fs.writeFileSync(path.join(userRulesDir, 'secret.txt'), 'SHOULD_NOT_READ', 'utf8');
  fs.writeFileSync(path.join(mcpServerDir, 'run.exe'), 'MZ', 'utf8');

  return { geminiRoot, agentsRoot, userRulesDir, pluginRulesDir, userSkillsDir, agentsSkillsDir, mcpServerDir };
}

test('上下文跳转-后端安全扫描与读取: 同名多来源、中文空格、伪造编号、目录外链接、删除与超大截断', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-ctx-jump-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  assert.equal(typeof collector.readContextInventoryItemById, 'function', 'meter-collector 必须导出 readContextInventoryItemById');
  assert.equal(typeof collector.revealContextInventoryItemById, 'function', 'meter-collector 必须导出 revealContextInventoryItemById');

  const fx = createFakeEnvFixture(root);

  // 创建外部敏感文件与目录外符号链接
  const outsideFile = path.join(root, 'outside-secret.md');
  fs.writeFileSync(outsideFile, 'OUTSIDE_SECRET_DO_NOT_LEAK', 'utf8');
  const outsideDir = path.join(root, 'outside-dir');
  fs.mkdirSync(outsideDir, { recursive: true });
  fs.writeFileSync(path.join(outsideDir, 'SKILL.md'), 'OUTSIDE_SKILL_LEAK', 'utf8');

  let symlinkCreated = false;
  try {
    fs.symlinkSync(outsideFile, path.join(fx.userRulesDir, 'escape-link.md'), 'file');
    symlinkCreated = true;
  } catch {
    // Windows 无开发者模式可能不支持 file symlink，用 directory junction 测试同样覆盖
  }
  let junctionCreated = false;
  try {
    fs.symlinkSync(outsideDir, path.join(fx.userSkillsDir, 'escape-junction'), 'junction');
    junctionCreated = true;
  } catch { }

  // 技能目录本身就是目录联接的场景（用户常见配置）
  const realLinkedSkillsTarget = path.join(root, 'real-linked-skills');
  fs.mkdirSync(path.join(realLinkedSkillsTarget, 'linked-skill'), { recursive: true });
  fs.writeFileSync(path.join(realLinkedSkillsTarget, 'linked-skill', 'SKILL.md'), '# Linked Skill OK\nLINKED_OK_999\n', 'utf8');
  const linkedAgentsRoot = path.join(root, 'agents-with-junction');
  fs.mkdirSync(linkedAgentsRoot, { recursive: true });
  let rootJunctionCreated = false;
  try {
    fs.symlinkSync(realLinkedSkillsTarget, path.join(linkedAgentsRoot, 'skills'), 'junction');
    rootJunctionCreated = true;
  } catch { }

  const inv = collector.collectContextEnvInventory({ force: true, geminiRoot: fx.geminiRoot, agentsRoot: fx.agentsRoot });
  assert.ok(Array.isArray(inv.memoryFiles) && inv.memoryFiles.length >= 4);

  // 1. 两个来源的同名 AGENTS.md 各有唯一 itemId，打开各自真实内容，且响应不暴露明文绝对路径
  const agentsFiles = inv.memoryFiles.filter(m => m.name === 'AGENTS.md');
  assert.equal(agentsFiles.length, 2, '两个来源的同名 AGENTS.md 都必须保留');
  assert.ok(agentsFiles[0].itemId && agentsFiles[1].itemId && agentsFiles[0].itemId !== agentsFiles[1].itemId);
  assert.equal(agentsFiles[0].path, undefined, '前端清单项不得暴露任意路径字段');

  const userAgents = agentsFiles.find(m => m.scope === 'user');
  const pluginAgents = agentsFiles.find(m => m.scope === 'plugin:demo-plugin');
  const readUser = collector.readContextInventoryItemById(userAgents.itemId);
  const readPlugin = collector.readContextInventoryItemById(pluginAgents.itemId);
  assert.equal(readUser.ok, true);
  assert.equal(readPlugin.ok, true);
  assert.match(readUser.content, /USER_ONLY_MARKER_111/);
  assert.match(readPlugin.content, /PLUGIN_ONLY_MARKER_222/);

  // 同名技能在 user 与 agents 两个来源各自打开自己的 SKILL.md
  const sharedSkills = inv.skills.filter(s => s.name === 'shared-skill');
  assert.equal(sharedSkills.length, 2, '不同来源的同名技能必须各自保留');
  assert.notEqual(sharedSkills[0].itemId, sharedSkills[1].itemId);
  const rSkillUser = collector.readContextInventoryItemById(sharedSkills.find(s => s.scope === 'user').itemId);
  const rSkillAgents = collector.readContextInventoryItemById(sharedSkills.find(s => s.scope === 'agents').itemId);
  assert.match(rSkillUser.content, /SKILL_USER_AAA/);
  assert.match(rSkillAgents.content, /SKILL_AGENTS_BBB/);

  // 2. 中文和空格文件名（规则、技能、MCP 说明、MCP 工具 JSON）
  const cnRule = inv.memoryFiles.find(m => m.name === '核心 规则 说明.md');
  const cnSkill = inv.skills.find(s => s.name === '中文 技能');
  const mcpIns = inv.mcpInstructions.find(i => i.server === 'demo_mcp');
  const cnTool = inv.mcpTools.find(mt => mt.tool === '中文 工具');
  assert.ok(cnRule?.itemId && cnSkill?.itemId && mcpIns?.itemId && cnTool?.itemId);
  assert.match(collector.readContextInventoryItemById(cnRule.itemId).content, /中文内容正常显示/);
  assert.match(collector.readContextInventoryItemById(cnSkill.itemId).content, /技能说明正文/);
  assert.match(collector.readContextInventoryItemById(mcpIns.itemId).content, /MCP_INS_CONTENT/);
  assert.match(collector.readContextInventoryItemById(cnTool.itemId).content, /工具定义正文/);

  // 3. 伪造编号与直接传路径必须拒绝
  const fakeRes = collector.readContextInventoryItemById('ctxfile_deadbeef00000000');
  assert.equal(fakeRes.ok, false);
  assert.equal(fakeRes.errorCode, 'unknown_item_id');
  const pathInjectRes = collector.readContextInventoryItemById(outsideFile);
  assert.equal(pathInjectRes.ok, false);
  assert.equal(pathInjectRes.errorCode, 'unknown_item_id');

  // 4. 目录外链接必须拒绝；扫描目录本身是联接时允许正常读取
  if (symlinkCreated) {
    const esc = inv.memoryFiles.find(m => m.name === 'escape-link.md');
    if (esc?.itemId) {
      const escRes = collector.readContextInventoryItemById(esc.itemId);
      assert.equal(escRes.ok, false);
      assert.equal(escRes.errorCode, 'outside_scan_root');
    }
  }
  if (junctionCreated) {
    const escSk = inv.skills.find(s => s.name === 'escape-junction');
    if (escSk?.itemId) {
      const escRes = collector.readContextInventoryItemById(escSk.itemId);
      assert.equal(escRes.ok, false);
      assert.equal(escRes.errorCode, 'outside_scan_root');
    }
  }
  if (rootJunctionCreated) {
    const invLinked = collector.collectContextEnvInventory({ force: true, geminiRoot: fx.geminiRoot, agentsRoot: linkedAgentsRoot });
    const lsk = invLinked.skills.find(s => s.name === 'linked-skill');
    assert.ok(lsk?.itemId, '技能目录本身为联接时仍须可扫描');
    const lskRead = collector.readContextInventoryItemById(lsk.itemId);
    assert.equal(lskRead.ok, true);
    assert.match(lskRead.content, /LINKED_OK_999/);
  }

  // 5. 超大文件只返回前 1 MB 并标记截断
  const huge = inv.memoryFiles.find(m => m.name === 'huge-rule.md');
  const hugeRes = collector.readContextInventoryItemById(huge.itemId);
  assert.equal(hugeRes.ok, true);
  assert.equal(hugeRes.truncated, true);
  assert.equal(hugeRes.shownBytes, 1024 * 1024);
  assert.equal(Buffer.byteLength(hugeRes.content, 'utf8'), 1024 * 1024);
  assert.ok(hugeRes.totalBytes > 1024 * 1024);

  // 6. 文件删除后读取返回明确错误不抛异常
  fs.unlinkSync(path.join(fx.userRulesDir, '核心 规则 说明.md'));
  const delRes = collector.readContextInventoryItemById(cnRule.itemId);
  assert.equal(delRes.ok, false);
  assert.equal(delRes.errorCode, 'file_not_found');
});

test('上下文跳转-标准版 IPC 与插件版 live-host 路由返回一致且不把文件内容写进日志', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-ctx-jump-ipc-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const fx = createFakeEnvFixture(root);
  const inv = collector.collectContextEnvInventory({ force: true, geminiRoot: fx.geminiRoot, agentsRoot: fx.agentsRoot });
  const targetItem = inv.memoryFiles.find(m => m.name === 'AGENTS.md' && m.scope === 'user');
  assert.ok(targetItem?.itemId);

  // 标准版 IPC
  const ipcHandlers = new Map();
  meterMain.registerMeterIpcHandlers({ handle(ch, fn) { ipcHandlers.set(ch, fn); } });
  const readIpc = ipcHandlers.get('context-meter:read-context-item');
  const revealIpc = ipcHandlers.get('context-meter:reveal-context-item');
  assert.equal(typeof readIpc, 'function', '标准版必须注册 context-meter:read-context-item IPC');
  assert.equal(typeof revealIpc, 'function', '标准版必须注册 context-meter:reveal-context-item IPC');

  // 插件版 live-host 路由
  const secret = 'ctx-jump-test-secret';
  const origin = 'http://127.0.0.1:43210';
  const handler = createLiveRequestHandler({
    secret,
    getAllowedOrigins: () => new Set([origin])
  });
  const srv = http.createServer(handler);
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  t.after(() => new Promise(r => { srv.close(() => r()); srv.closeAllConnections?.(); }));
  const port = srv.address().port;

  const postLive = (route, body) => new Promise((resolve, reject) => {
    const raw = JSON.stringify(body);
    const req = http.request({
      hostname: '127.0.0.1',
      port,
      path: route,
      method: 'POST',
      headers: {
        Origin: origin,
        'Content-Type': 'application/json',
        'X-AG-Context-Token': secret,
        'Content-Length': Buffer.byteLength(raw)
      }
    }, (res) => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, json: JSON.parse(Buffer.concat(chunks).toString('utf8')) }));
    });
    req.on('error', reject);
    req.end(raw);
  });

  // 劫持 console.log / console.warn / console.error 验证文件内容绝不写入日志
  const logged = [];
  const origLog = console.log;
  const origWarn = console.warn;
  const origErr = console.error;
  console.log = (...a) => logged.push(a.join(' '));
  console.warn = (...a) => logged.push(a.join(' '));
  console.error = (...a) => logged.push(a.join(' '));
  const mockLocalEvent = {
    senderFrame: { url: 'http://127.0.0.1:43210/c/test-session' },
    sender: { getURL: () => 'http://127.0.0.1:43210/c/test-session' }
  };
  try {
    const ipcRes = await readIpc(mockLocalEvent, { itemId: targetItem.itemId });
    const liveRes = await postLive('/read-context-item', { itemId: targetItem.itemId });
    assert.equal(liveRes.status, 200);
    assert.deepEqual(liveRes.json, ipcRes, '标准版 IPC 与插件版 live-host 返回结果必须完全一致');
    assert.equal(ipcRes.ok, true);
    assert.match(ipcRes.content, /USER_ONLY_MARKER_111/);

    // 伪造编号两版一致拒绝
    const ipcFake = await readIpc(mockLocalEvent, { itemId: 'bad-id-999' });
    const liveFake = await postLive('/read-context-item', { itemId: 'bad-id-999' });
    assert.equal(liveFake.status, 200);
    assert.deepEqual(liveFake.json, ipcFake);
    assert.equal(ipcFake.ok, false);
  } finally {
    console.log = origLog;
    console.warn = origWarn;
    console.error = origErr;
  }
  assert.equal(logged.some(line => line.includes('USER_ONLY_MARKER_111')), false, '文件内容绝不可写入日志');
});

test('上下文跳转-前端交互: 无目标不可点、HTML不执行、键盘触发、定时刷新保留、快速连点与切会话重置、20语种完整', async () => {
  // 1. 构造含记忆文件、技能、MCP 说明、MCP 工具（含延迟加载）及汇总数字的精简模型
  const envInventory = {
    memoryFiles: [
      { itemId: 'id_mem_user', name: 'AGENTS.md', scope: 'user', bytes: 120, estimatedTokens: 30 },
      { itemId: 'id_mem_plugin', name: 'AGENTS.md', scope: 'plugin:demo', bytes: 200, estimatedTokens: 50 }
    ],
    skills: [
      { itemId: 'id_skill_1', name: 'frontend-design', scope: 'agents' }
    ],
    mcpInstructions: [
      { itemId: 'id_mcp_ins_1', server: 'figma_figma', name: 'figma_figma/instructions.md', bytes: 300, estimatedTokens: 75 }
    ],
    mcpTools: [
      { itemId: 'id_mcp_tool_loaded', server: 'figma_figma', tool: 'whoami', fullName: 'mcp_figma_figma_whoami', bytes: 400, estimatedTokens: 100 },
      { itemId: 'id_mcp_tool_deferred', server: 'figma_figma', tool: 'get_metadata', fullName: 'mcp_figma_figma_get_metadata', bytes: 500, estimatedTokens: 125 }
    ],
    skillsCount: 1
  };
  const dbContext = {
    totalTokens: 10000,
    groups: [
      { label: 'Chat Messages', tokens: 5000, children: [{ label: 'User', tokens: 2000 }, { label: 'Assistant', tokens: 3000 }] },
      { label: 'Tool Results', tokens: 2500, children: [] },
      { label: 'Tools', tokens: 1000, children: [{ label: 'mcp_figma_figma_whoami', tokens: 100 }, { label: 'read_file', tokens: 900 }] },
      { label: 'Mcp Tools', tokens: 300, children: [{ label: 'mcp_servers', tokens: 300 }] },
      { label: 'Rules', tokens: 600, children: [] },
      { label: 'Skills', tokens: 600, children: [] }
    ]
  };
  const model = compactPane.buildCompactContextModel({
    sessionId: 'sess-A',
    usedTokens: 10000,
    limitTokens: 100000,
    dbContext,
    envInventory,
    lang: 'zh-CN'
  });

  // 检查可点与不可点 itemId 严格区分
  const msgRow = model.rows.find(r => r.key === 'messages');
  assert.ok(msgRow && msgRow.children.every(ch => !ch.itemId), '用户/助手消息汇总数字绝不可分配 itemId');
  const sysToolsRow = model.rows.find(r => r.key === 'systemTools');
  assert.ok(sysToolsRow && sysToolsRow.children.every(ch => !ch.itemId), '内置系统工具无唯一定义文件，不可分配 itemId');
  const memRow = model.rows.find(r => r.key === 'memoryFiles');
  assert.deepEqual(memRow.children.map(c => c.itemId), ['id_mem_user', 'id_mem_plugin']);
  const skillRow = model.rows.find(r => r.key === 'skills');
  assert.deepEqual(skillRow.children.map(c => c.itemId), ['id_skill_1']);
  const insRow = model.rows.find(r => r.key === 'mcpInstructions');
  assert.deepEqual(insRow.children.map(c => c.itemId), ['id_mcp_ins_1']);
  const mcpRow = model.rows.find(r => r.key === 'mcpTools');
  assert.deepEqual(mcpRow.children.map(c => c.itemId), ['id_mcp_tool_loaded']);
  const invDeferred = model.inventoryLists.find(i => i.key === 'deferred_mcp');
  assert.equal(invDeferred.items[0].itemId, 'id_mcp_tool_deferred');

  // 2. 验证全 20 种语言文案完整
  const requiredKeys = [
    'fileViewerBack',
    'fileViewerReveal',
    'fileViewerLoading',
    'fileViewerTruncated',
    'fileViewerNotFound',
    'fileViewerPermissionDenied',
    'fileViewerReadFailed',
    'fileViewerOpenAria'
  ];
  for (const lang of ['zh-CN', 'zh-TW', 'en']) {
    for (const k of requiredKeys) {
      assert.ok(compactPane.COMPACT_I18N[lang][k], `COMPACT_I18N[${lang}] 必须包含 ${k}`);
    }
  }
  const localesDir = path.join(__dirname, '..', 'src', 'renderer', 'locales');
  for (const lf of fs.readdirSync(localesDir).filter(f => f.endsWith('.json')).sort()) {
    const dict = JSON.parse(fs.readFileSync(path.join(localesDir, lf), 'utf8'));
    for (const k of requiredKeys) {
      assert.ok(dict[`compactRightPane.${k}`], `${lf} 必须包含 compactRightPane.${k}`);
    }
  }

  // 3. 验证前端查看器状态控制器：快速连点以最后一次为准、定时刷新保留状态、切会话清空旧结果、HTML 不执行
  assert.equal(typeof compactPane.createContextFileViewerController, 'function',
    'compact-right-pane 必须导出 createContextFileViewerController');
  let resolveA, resolveB;
  const openCalls = [];
  const ctrl = compactPane.createContextFileViewerController({
    readContextItem: (itemId) => new Promise((resolve) => {
      openCalls.push(itemId);
      if (itemId === 'id_mem_user') resolveA = resolve;
      else resolveB = resolve;
    })
  });

  // 快速连点 A 再点 B，即使 A 晚返回也必须以 B 为准
  const pA = ctrl.open({ itemId: 'id_mem_user', label: 'A.md', sessionId: 'sess-A', scrollTop: 120 });
  const pB = ctrl.open({ itemId: 'id_mem_plugin', label: 'B.md', sessionId: 'sess-A', scrollTop: 120 });
  resolveB({ ok: true, itemId: 'id_mem_plugin', name: 'B.md', ext: '.md', content: '<script>alert(1)</script>FINAL_B', truncated: false });
  await pB;
  resolveA({ ok: true, itemId: 'id_mem_user', name: 'A.md', ext: '.md', content: 'STALE_A', truncated: false });
  await pA;
  assert.equal(ctrl.getState().itemId, 'id_mem_plugin');
  assert.match(ctrl.getState().data.content, /FINAL_B/);

  // 同一会话刷新保留正在看的文件和保存的滚动位置
  ctrl.onSessionSync('sess-A');
  assert.equal(ctrl.isOpen(), true);
  assert.equal(ctrl.getState().savedScrollTop, 120);

  // 切换会话立即清空旧结果
  ctrl.onSessionSync('sess-B');
  assert.equal(ctrl.isOpen(), false);
  assert.equal(ctrl.getState(), null);
});

test('上下文跳转-DOM 安全与交互: HTML 内容绝不解析执行、键盘 Enter/Space 打开与 Esc 返回、阿拉伯语 RTL 方向正确', () => {
  const createdElements = [];
  const makeNode = (tag) => {
    const listeners = new Map();
    const attrs = new Map();
    const classes = new Set();
    const el = {
      tagName: String(tag).toUpperCase(),
      className: '',
      textContent: '',
      title: '',
      type: '',
      tabIndex: -1,
      children: [],
      childNodes: [],
      classList: {
        add: (...cs) => cs.forEach(c => classes.add(c)),
        contains: (c) => classes.has(c)
      },
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
      appendChild: (ch) => {
        el.childNodes.push(ch);
        if (ch && ch.tagName) el.children.push(ch);
        return ch;
      },
      addEventListener: (type, fn) => {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      dispatchEvent: (ev) => {
        for (const fn of (listeners.get(ev.type) || [])) fn(ev);
      }
    };
    createdElements.push(el);
    return el;
  };
  const fakeDoc = {
    createElement: (tag) => makeNode(tag),
    createTextNode: (txt) => ({ nodeType: 3, textContent: String(txt) })
  };

  let backCalls = 0;
  let revealCalls = 0;
  const xssPayload = '<script>window.__XSS=1</script><img src=x onerror="window.__XSS=2"><svg onload="window.__XSS=3">';
  const viewerEl = compactPane.renderContextFileViewerDom(
    fakeDoc,
    {
      itemId: 'ctxfile_0123456789abcdef',
      label: 'xss-test.md',
      meta: 'user',
      status: 'ready',
      data: { ok: true, ext: '.md', content: xssPayload, truncated: true, totalBytes: 2 * 1024 * 1024 }
    },
    compactPane.getCopy('ar'),
    'ar',
    { onBack: () => { backCalls++; }, onReveal: () => { revealCalls++; } }
  );

  // 1. 阿拉伯语必须启用 RTL，且带有插件归属标记
  assert.equal(viewerEl.getAttribute('dir'), 'rtl');
  assert.equal(viewerEl.getAttribute('data-ag-ws-owned'), 'true');

  // 2. HTML 负载必须严格作为纯文本节点，绝不生成 <script>/<img>/<svg> 元素
  assert.equal(createdElements.some(e => ['SCRIPT', 'IMG', 'SVG', 'IFRAME'].includes(e.tagName)), false, '绝不可把文件内容解析为可执行 HTML 标签');
  const preEl = createdElements.find(e => e.tagName === 'PRE');
  assert.ok(preEl && preEl.childNodes.some(n => n.nodeType === 3 && n.textContent.includes('<script>')), '原始内容必须以纯文本节点安全展示');

  // 3. 截断横幅存在，返回按钮、在文件夹中显示按钮和 Escape 键盘返回均正常触发
  const truncEl = createdElements.find(e => e.getAttribute('data-testid') === 'ag-compact-file-viewer-truncated');
  assert.ok(truncEl && truncEl.textContent.includes('1 MB'));
  const backBtn = createdElements.find(e => e.getAttribute('data-testid') === 'ag-compact-file-viewer-back');
  const revealBtn = createdElements.find(e => e.getAttribute('data-testid') === 'ag-compact-file-viewer-reveal');
  backBtn.dispatchEvent({ type: 'click', stopPropagation: () => {} });
  revealBtn.dispatchEvent({ type: 'click', stopPropagation: () => {} });
  viewerEl.dispatchEvent({ type: 'keydown', key: 'Escape', preventDefault: () => {}, stopPropagation: () => {} });
  assert.equal(backCalls, 2);
  assert.equal(revealCalls, 1);

  // 4. 验证输入框上方上下文浮层（第 3 处界面）共用同一套打开回调，且无 itemId 项不可点、有 itemId 项支持 Enter/Space 键盘触发
  const popNodes = [];
  const makePopNode = (tag) => {
    const n = makeNode(tag);
    n.style = {};
    n.querySelector = () => null;
    n.querySelectorAll = () => [];
    n.replaceChildren = (...kids) => { n.children = []; n.childNodes = []; kids.forEach(k => n.appendChild(k)); };
    n.getBoundingClientRect = () => ({ left: 0, top: 0, width: 320, height: 200 });
    popNodes.push(n);
    return n;
  };
  const popDoc = {
    head: null,
    createElement: makePopNode,
    createTextNode: (txt) => ({ nodeType: 3, textContent: String(txt) }),
    createDocumentFragment: () => makePopNode('fragment')
  };
  const panelEl = makePopNode('div');
  panelEl.ownerDocument = popDoc;
  const openedFromPopover = [];
  const popModel = compactPane.buildCompactContextModel({
    sessionId: 'sess-pop',
    usedTokens: 5000,
    limitTokens: 100000,
    dbContext: {
      totalTokens: 5000,
      groups: [
        { label: 'Chat Messages', tokens: 4000, children: [{ label: 'User', tokens: 2000 }, { label: 'Assistant', tokens: 2000 }] },
        { label: 'Rules', tokens: 1000, children: [] }
      ]
    },
    envInventory: {
      memoryFiles: [{ itemId: 'ctxfile_1111222233334444', name: 'elvis-rule.md', scope: 'user', bytes: 800, estimatedTokens: 200 }]
    },
    lang: 'zh-CN'
  });
  compactPane.renderCompactContextIntoNativePopover(panelEl, popModel, {
    document: popDoc,
    expandedSet: new Set(['messages', 'memoryFiles']),
    preserveInitialExpanded: true,
    onOpenContextItem: (item) => openedFromPopover.push(item)
  });

  const clickableSubrows = popNodes.filter(n => n.className === 'ag-cp-subrow' && n.classList.contains('is-clickable'));
  const nonClickableSubrows = popNodes.filter(n => n.className === 'ag-cp-subrow' && !n.classList.contains('is-clickable'));
  assert.equal(clickableSubrows.length, 1, '浮层中只有具备真实 itemId 的记忆文件应可点');
  assert.ok(nonClickableSubrows.length >= 2, '浮层中用户/助手消息汇总行必须不可点');
  assert.ok(nonClickableSubrows.every(n => n.tabIndex === -1 && n.getAttribute('role') === null), '不可点项不得设 tabIndex 或 role=button');

  clickableSubrows[0].dispatchEvent({ type: 'keydown', key: 'Enter', preventDefault: () => {}, stopPropagation: () => {} });
  clickableSubrows[0].dispatchEvent({ type: 'keydown', key: ' ', preventDefault: () => {}, stopPropagation: () => {} });
  assert.equal(openedFromPopover.length, 2);
  assert.equal(openedFromPopover[0].itemId, 'ctxfile_1111222233334444');
});

test('上下文跳转-无主分类行时仍展示本机 MCP 说明清单', () => {
  const model = compactPane.buildCompactContextModel({
    lang: 'zh-CN',
    theme: 'dark',
    dbContext: {
      totalTokens: 50000,
      groups: [
        { label: 'Chat Messages', tokens: 48000, children: [] }
      ]
    },
    envInventory: {
      memoryFiles: [{ itemId: 'id_mem_1', name: 'AGENTS.md', scope: 'user', estimatedTokens: 100 }],
      skills: [],
      mcpInstructions: [{ itemId: 'id_ins_1', server: 'figma_figma', name: 'figma_figma/instructions.md', estimatedTokens: 800 }],
      mcpTools: []
    }
  });
  const insInv = model.inventoryLists.find(g => g.key === 'mcp_instructions');
  assert.ok(insInv, '当主分类无 MCP 说明行但本机有 MCP 说明文件时，应在清单中展示 mcp_instructions');
  assert.equal(insInv.count, 1);
  assert.equal(insInv.items[0].itemId, 'id_ins_1');
});

test('会话文件受控预览: 追踪文本文件可读、大文件256KB截断、二进制拒绝、目录外未追踪路径拒绝且IPC与live-host一致', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-sess-file-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const wsDir = path.join(root, 'workspace');
  const outsideDir = path.join(root, 'outside');
  fs.mkdirSync(wsDir, { recursive: true });
  fs.mkdirSync(outsideDir, { recursive: true });

  const trackedFile = path.join(wsDir, 'app.js');
  fs.writeFileSync(trackedFile, 'const a = 1;\nconst secretMarker = "TRACKED_LINE_2";\n', 'utf8');
  const bigFile = path.join(wsDir, 'large.txt');
  fs.writeFileSync(bigFile, 'X'.repeat(300 * 1024), 'utf8');
  const binFile = path.join(wsDir, 'data.bin');
  fs.writeFileSync(binFile, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x01, 0x02]));
  const outsideFile = path.join(outsideDir, 'private.txt');
  fs.writeFileSync(outsideFile, 'OUTSIDE_PRIVATE_TEXT', 'utf8');

  const sid = 'sess-preview-security-1';
  collector.registerSessionTouchedFiles(sid, [trackedFile, bigFile, binFile], wsDir);

  // 1. 会话轨迹已追踪的文本文件可正常读取
  const okRes = collector.readSessionTouchedFile({ sessionId: sid, filePath: trackedFile });
  assert.equal(okRes.ok, true);
  assert.match(okRes.content, /TRACKED_LINE_2/);
  assert.equal(okRes.truncated, false);

  // 2. 超过 256 KB 的文本文件截断并标记 truncated
  const bigRes = collector.readSessionTouchedFile({ sessionId: sid, filePath: bigFile });
  assert.equal(bigRes.ok, true);
  assert.equal(bigRes.truncated, true);
  assert.equal(bigRes.shownBytes, 256 * 1024);

  // 3. 二进制文件拒绝返回 binary_file
  const binRes = collector.readSessionTouchedFile({ sessionId: sid, filePath: binFile });
  assert.equal(binRes.ok, false);
  assert.equal(binRes.errorCode, 'binary_file');

  // 4. 目录外未追踪文件严格拒绝返回 untracked_session_file
  const outRes = collector.readSessionTouchedFile({ sessionId: sid, filePath: outsideFile });
  assert.equal(outRes.ok, false);
  assert.equal(outRes.errorCode, 'untracked_session_file');

  // 5. 标准版 IPC 与插件版 live-host 路由返回一致
  const ipcHandlers = new Map();
  meterMain.registerMeterIpcHandlers({ handle(ch, fn) { ipcHandlers.set(ch, fn); } });
  const readSessIpc = ipcHandlers.get('context-meter:read-session-file');
  assert.equal(typeof readSessIpc, 'function');

  const secret = 'sess-file-secret';
  const origin = 'http://127.0.0.1:43211';
  const handler = createLiveRequestHandler({ secret, getAllowedOrigins: () => new Set([origin]) });
  const srv = http.createServer(handler);
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  t.after(() => new Promise(r => { srv.close(() => r()); srv.closeAllConnections?.(); }));
  const port = srv.address().port;

  const postLive = (route, body) => new Promise((resolve, reject) => {
    const raw = JSON.stringify(body);
    const req = http.request({
      hostname: '127.0.0.1',
      port,
      path: route,
      method: 'POST',
      headers: {
        Origin: origin,
        'Content-Type': 'application/json',
        'X-AG-Context-Token': secret,
        'Content-Length': Buffer.byteLength(raw)
      }
    }, (res) => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, json: JSON.parse(Buffer.concat(chunks).toString('utf8')) }));
    });
    req.on('error', reject);
    req.end(raw);
  });

  const mockLocalEvent = {
    senderFrame: { url: 'http://127.0.0.1:43211/c/test-session' },
    sender: { getURL: () => 'http://127.0.0.1:43211/c/test-session' }
  };
  const ipcOk = await readSessIpc(mockLocalEvent, { sessionId: sid, filePath: trackedFile });
  const liveOk = await postLive('/read-session-file', { sessionId: sid, filePath: trackedFile });
  assert.equal(liveOk.status, 200);
  assert.deepEqual(liveOk.json, ipcOk);

  const ipcDeny = await readSessIpc(mockLocalEvent, { sessionId: sid, filePath: outsideFile });
  const liveDeny = await postLive('/read-session-file', { sessionId: sid, filePath: outsideFile });
  assert.equal(liveDeny.status, 200);
  assert.deepEqual(liveDeny.json, ipcDeny);
  assert.equal(ipcDeny.errorCode, 'untracked_session_file');
});

test('Issue #292: 补齐全局 GEMINI.md、严格过滤 config.json 已禁用插件并精准失效缓存', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-issue292-env-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const geminiRoot = path.join(root, '.gemini');
  const agDir = path.join(geminiRoot, 'antigravity');
  const configDir = path.join(geminiRoot, 'config');
  const demoPluginRules = path.join(configDir, 'plugins', 'demo-plugin', 'rules');
  const boolOffPluginRules = path.join(configDir, 'plugins', 'bool-off-plugin', 'rules');
  const enabledPluginRules = path.join(configDir, 'plugins', 'enabled-plugin', 'rules');
  const unlistedPluginRules = path.join(configDir, 'plugins', 'unlisted-plugin', 'rules');

  fs.mkdirSync(agDir, { recursive: true });
  fs.mkdirSync(demoPluginRules, { recursive: true });
  fs.mkdirSync(boolOffPluginRules, { recursive: true });
  fs.mkdirSync(enabledPluginRules, { recursive: true });
  fs.mkdirSync(unlistedPluginRules, { recursive: true });

  // 最小复现：仅有 ~/.gemini/GEMINI.md（不创建 config/rules/）
  const geminiMdPath = path.join(geminiRoot, 'GEMINI.md');
  fs.writeFileSync(geminiMdPath, '# Global Memory\nGLOBAL_GEMINI_MD_CONTENT_292\n', 'utf8');
  fs.writeFileSync(path.join(demoPluginRules, 'AGENTS.md'), '# Disabled Plugin Rule\nSHOULD_SKIP_DEMO\n', 'utf8');
  fs.writeFileSync(path.join(boolOffPluginRules, 'AGENTS.md'), '# Bool Disabled Plugin Rule\nSHOULD_SKIP_BOOL\n', 'utf8');
  fs.writeFileSync(path.join(enabledPluginRules, 'AGENTS.md'), '# Enabled Plugin Rule\nENABLED_PLUGIN_RULE\n', 'utf8');
  fs.writeFileSync(path.join(unlistedPluginRules, 'AGENTS.md'), '# Unlisted Plugin Rule\nUNLISTED_PLUGIN_RULE\n', 'utf8');

  const configPath = path.join(configDir, 'config.json');
  fs.writeFileSync(configPath, JSON.stringify({
    plugins: {
      'demo-plugin': { enabled: false },
      'bool-off-plugin': false,
      'enabled-plugin': { enabled: true }
    }
  }, null, 2), 'utf8');

  // 1. 首次扫描（走 agDir 缓存路径，不传 force）
  const inv1 = collector.collectContextEnvInventory({ agDir });
  const geminiItem = inv1.memoryFiles.find(m => m.name === 'GEMINI.md' && m.scope === 'user');
  assert.ok(geminiItem && geminiItem.itemId, '必须包含全局 ~/.gemini/GEMINI.md');
  const readGemini = collector.readContextInventoryItemById(geminiItem.itemId);
  assert.equal(readGemini.ok, true, 'readContextInventoryItemById 必须能正常读取 GEMINI.md');
  assert.match(readGemini.content, /GLOBAL_GEMINI_MD_CONTENT_292/);

  assert.equal(inv1.memoryFiles.some(m => m.scope === 'plugin:demo-plugin'), false, 'enabled: false 插件绝不可出现在 memoryFiles');
  assert.equal(inv1.memoryFiles.some(m => m.scope === 'plugin:bool-off-plugin'), false, '布尔值 false 插件绝不可出现在 memoryFiles');
  assert.equal(inv1.memoryFiles.some(m => m.scope === 'plugin:enabled-plugin'), true, 'enabled: true 插件必须保留');
  assert.equal(inv1.memoryFiles.some(m => m.scope === 'plugin:unlisted-plugin'), true, 'config.json 未记录的默认插件必须保留');

  // 2. 未修改配置时命中 30s 缓存
  const invCached = collector.collectContextEnvInventory({ agDir });
  assert.equal(invCached, inv1, '配置与 GEMINI.md 未变更时应命中 TTL 缓存');

  // 3. 动态将 enabled-plugin 改为 enabled: false，不传 force: true 也能立即失效缓存并过滤
  fs.writeFileSync(configPath, JSON.stringify({
    plugins: {
      'demo-plugin': { enabled: false },
      'bool-off-plugin': false,
      'enabled-plugin': { enabled: false }
    }
  }, null, 2), 'utf8');
  const inv2 = collector.collectContextEnvInventory({ agDir });
  assert.notEqual(inv2, inv1, '修改 config.json 后无需 force 必须立即失效缓存');
  assert.equal(inv2.memoryFiles.some(m => m.scope === 'plugin:enabled-plugin'), false, '动态禁用后的插件必须立即过滤掉');
  assert.equal(inv2.memoryFiles.some(m => m.scope === 'plugin:unlisted-plugin'), true, '未禁用插件仍应保留');

  // 4. 动态修改 GEMINI.md 内容后无需 force: true 也能立即刷新字节数
  fs.writeFileSync(geminiMdPath, '# Global Memory\nGLOBAL_GEMINI_MD_CONTENT_292\nEXTRA_UPDATED_LINE_FOR_FINGERPRINT\n', 'utf8');
  const inv3 = collector.collectContextEnvInventory({ agDir });
  assert.notEqual(inv3, inv2, '修改 GEMINI.md 后无需 force 必须立即失效缓存');
  const updatedGemini = inv3.memoryFiles.find(m => m.name === 'GEMINI.md' && m.scope === 'user');
  assert.ok(updatedGemini && updatedGemini.bytes > geminiItem.bytes);
});

test('Issue #292: 会话 .db 提取真实加载的 <RULE[...]> 明细、按权重分摊 Rules token 且重扫后仍可安全预览', (t) => {
  const { DatabaseSync } = require('node:sqlite');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-issue292-db-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const geminiRoot = path.join(root, '.gemini');
  const convDir = path.join(geminiRoot, 'antigravity', 'conversations');
  const pluginRulesDir = path.join(geminiRoot, 'config', 'plugins', 'active-plug', 'rules');
  const wsDir = path.join(root, 'sample-workspace');
  fs.mkdirSync(convDir, { recursive: true });
  fs.mkdirSync(pluginRulesDir, { recursive: true });
  fs.mkdirSync(wsDir, { recursive: true });

  const globalGeminiMd = path.join(geminiRoot, 'GEMINI.md');
  const wsAgentsMd = path.join(wsDir, 'AGENTS.md');
  const pluginMd = path.join(pluginRulesDir, 'PLUG_RULE.md');
  fs.writeFileSync(globalGeminiMd, '# Global Rules\nDB_GLOBAL_GEMINI_MARKER\n', 'utf8');
  fs.writeFileSync(wsAgentsMd, '# Workspace Rules\nDB_WORKSPACE_AGENTS_MARKER\n', 'utf8');
  fs.writeFileSync(pluginMd, '# Plugin Rules\nDB_PLUGIN_RULE_MARKER\n', 'utf8');

  // 最小 protobuf 编码辅助函数（严格匹配 extractStepMetaFromGenMetadataBlob 解析格式）
  const encVarint = (num) => {
    const out = [];
    let v = BigInt(num);
    while (v >= 0x80n) {
      out.push(Number((v & 0x7fn) | 0x80n));
      v >>= 7n;
    }
    out.push(Number(v));
    return Buffer.from(out);
  };
  const encFieldVarint = (fn, val) => Buffer.concat([encVarint((fn << 3) | 0), encVarint(val)]);
  const encFieldBytes = (fn, payload) => {
    const buf = Buffer.isBuffer(payload) ? payload : Buffer.from(String(payload), 'utf8');
    return Buffer.concat([encVarint((fn << 3) | 2), encVarint(buf.length), buf]);
  };

  const rulesChild = Buffer.concat([encFieldBytes(1, 'user_rules'), encFieldVarint(3, 1001)]);
  const rulesGroup = Buffer.concat([encFieldBytes(1, 'Rules'), encFieldVarint(4, 1001), encFieldBytes(5, rulesChild)]);
  const chatGroup = Buffer.concat([encFieldBytes(1, 'Chat Messages'), encFieldVarint(4, 8999)]);
  const breakdown = Buffer.concat([encFieldBytes(1, rulesGroup), encFieldBytes(1, chatGroup)]);
  const ctxMeta = Buffer.concat([encFieldVarint(1, 10000), encFieldVarint(4, 200000), encFieldBytes(3, breakdown)]);
  const field9 = encFieldBytes(10, ctxMeta);
  const promptText = [
    `<RULE[user_global]>${'G'.repeat(500)}</RULE[user_global]>`,
    `<RULE[${wsAgentsMd}]>${'W'.repeat(300)}</RULE[${wsAgentsMd}]>`,
    `<RULE[${pluginMd}]>${'P'.repeat(200)}</RULE[${pluginMd}]>`
  ].join('\n');
  const innerField1 = Buffer.concat([
    field9 ? encFieldBytes(9, field9) : Buffer.alloc(0),
    encFieldBytes(19, 'gemini-4-neon'),
    encFieldBytes(21, 'Gemini 4 Neon'),
    encFieldBytes(30, promptText)
  ]);
  const blob = Buffer.concat([encFieldBytes(1, innerField1), encFieldVarint(2, 1)]);

  const cascadeId = 'issue292-conv-0001';
  const dbPath = path.join(convDir, `${cascadeId}.db`);
  const db = new DatabaseSync(dbPath);
  try {
    db.exec('CREATE TABLE gen_metadata (id INTEGER PRIMARY KEY, data BLOB)');
    db.prepare('INSERT INTO gen_metadata (data) VALUES (?)').run(blob);
  } finally {
    db.close();
  }

  const dbCtx = collector.readLatestDbContextForConversation(cascadeId, { geminiRoot });
  assert.ok(dbCtx && Array.isArray(dbCtx.loadedRules), 'readLatestDbContextForConversation 必须返回 loadedRules');
  assert.equal(dbCtx.loadedRules.length, 3);
  assert.equal(dbCtx.loadedRules[0].label, 'GEMINI.md');
  assert.equal(dbCtx.loadedRules[0].scope, 'user');
  assert.equal(dbCtx.loadedRules[1].label, 'AGENTS.md');
  assert.equal(dbCtx.loadedRules[1].scope, 'workspace');
  assert.equal(dbCtx.loadedRules[2].label, 'PLUG_RULE.md');
  assert.equal(dbCtx.loadedRules[2].scope, 'plugin:active-plug');

  // 最大余数法分摊：整数之和精确等于 Rules 组总 token (1001)
  const sumTok = dbCtx.loadedRules.reduce((s, r) => s + r.tokens, 0);
  assert.equal(sumTok, 1001, '分摊后的整数 tokens 之和必须精确等于 Rules 总 token 数');
  assert.ok(dbCtx.loadedRules[0].tokens > dbCtx.loadedRules[1].tokens && dbCtx.loadedRules[1].tokens > dbCtx.loadedRules[2].tokens);

  // 通过 itemId 安全读取全局 GEMINI.md 与工作区 AGENTS.md
  const rGlobal = collector.readContextInventoryItemById(dbCtx.loadedRules[0].itemId);
  const rWs = collector.readContextInventoryItemById(dbCtx.loadedRules[1].itemId);
  assert.equal(rGlobal.ok, true);
  assert.match(rGlobal.content, /DB_GLOBAL_GEMINI_MARKER/);
  assert.equal(rWs.ok, true);
  assert.match(rWs.content, /DB_WORKSPACE_AGENTS_MARKER/);

  // 即使随后执行 collectContextEnvInventory 重扫，已注册的工作区规则仍保持安全可读
  collector.collectContextEnvInventory({ force: true, geminiRoot });
  const rWsAfterRescan = collector.readContextInventoryItemById(dbCtx.loadedRules[1].itemId);
  assert.equal(rWsAfterRescan.ok, true, 'contextEnvInventory 重扫后会话已加载工作区规则仍应可安全读取');
  assert.match(rWsAfterRescan.content, /DB_WORKSPACE_AGENTS_MARKER/);
});

test('Issue #292: compact-right-pane 3级优先级（宿主明细 > db loadedRules > 本机扫描 local_scan）及 21 语文案校验', () => {
  const localEnvInventory = {
    memoryFiles: [
      { itemId: 'ctxfile_9999000011112222', name: 'local-only.md', scope: 'user', bytes: 400, estimatedTokens: 111 },
      { itemId: 'ctxfile_9999000011113333', name: 'AGENTS.md', scope: 'plugin:other', bytes: 600, estimatedTokens: 167 }
    ]
  };

  // 优先级 1：宿主 Rules.children 自带非聚合逐项明细，绝不混入未加载的本机扫描项
  const m1 = compactPane.buildCompactContextModel({
    lang: 'zh-CN',
    usedTokens: 5000,
    limitTokens: 100000,
    dbContext: {
      usedTokens: 5000,
      maxTokens: 100000,
      groups: [
        { label: 'Chat Messages', tokens: 3500, children: [] },
        { label: 'Rules', tokens: 1500, children: [{ label: 'host-rule-a.md', tokens: 900 }, { label: 'host-rule-b.md', tokens: 600 }] }
      ],
      loadedRules: [{ label: 'GEMINI.md', scope: 'user', tokens: 1500, bytes: 5000, itemId: 'ctxfile_aaaa1111bbbb2222' }]
    },
    envInventory: localEnvInventory
  });
  const mem1 = m1.rows.find(r => r.key === 'memoryFiles');
  assert.equal(mem1.count, 2);
  assert.deepEqual(mem1.children.map(c => c.label), ['host-rule-a.md', 'host-rule-b.md']);
  assert.ok(mem1.children.every(c => c.source === 'host_db'));
  assert.equal(mem1.children.some(c => c.label === 'local-only.md'), false);

  // 优先级 2：宿主 Rules.children 为单一聚合壳 user_rules，但 dbContext.loadedRules 有实载明细
  const m2 = compactPane.buildCompactContextModel({
    lang: 'zh-CN',
    usedTokens: 5000,
    limitTokens: 100000,
    dbContext: {
      usedTokens: 5000,
      maxTokens: 100000,
      groups: [
        { label: 'Chat Messages', tokens: 3500, children: [] },
        { label: 'Rules', tokens: 1500, children: [{ label: 'user_rules', tokens: 1500 }] }
      ],
      loadedRules: [
        { label: 'GEMINI.md', scope: 'user', tokens: 1000, bytes: 3200, itemId: 'ctxfile_aaaa1111bbbb2222' },
        { label: 'AGENTS.md', scope: 'workspace', tokens: 500, bytes: 1600, itemId: 'ctxfile_cccc3333dddd4444' }
      ]
    },
    envInventory: localEnvInventory
  });
  const mem2 = m2.rows.find(r => r.key === 'memoryFiles');
  assert.equal(mem2.count, 2);
  assert.deepEqual(mem2.children.map(c => [c.label, c.meta, c.itemId, c.source]), [
    ['GEMINI.md', '', 'ctxfile_aaaa1111bbbb2222', 'host_db'],
    ['AGENTS.md', 'workspace', 'ctxfile_cccc3333dddd4444', 'host_db']
  ]);
  assert.equal(mem2.children.some(c => c.label === 'local-only.md'), false);

  // 优先级 3：无具体宿主明细且无 loadedRules 时退回本机扫描，子项标为 local_scan 并明确渲染「本机扫描 · 未确认加载」
  const m3 = compactPane.buildCompactContextModel({
    lang: 'zh-CN',
    usedTokens: 5000,
    limitTokens: 100000,
    dbContext: {
      usedTokens: 5000,
      maxTokens: 100000,
      groups: [
        { label: 'Chat Messages', tokens: 3500, children: [] },
        { label: 'Rules', tokens: 1500, children: [{ label: 'user_rules', tokens: 1500 }] }
      ]
    },
    envInventory: localEnvInventory
  });
  const mem3 = m3.rows.find(r => r.key === 'memoryFiles');
  assert.equal(mem3.count, 2);
  assert.ok(mem3.children.every(c => c.source === 'local_scan'), '退回本机扫描时子项 source 必须为 local_scan');
  const invMem = m3.inventoryLists.find(i => i.key === 'memory_files');
  assert.ok(invMem && invMem.source === 'local_scan' && invMem.label === '记忆文件 · 本机扫描');

  // 验证浮层 DOM 展开明细时子项明确渲染 local_scan 属性与「本机扫描 · 未确认加载」
  const popNodes = [];
  const makeNode = (tag) => {
    const attrs = new Map();
    const classes = new Set();
    const el = {
      tagName: String(tag).toUpperCase(),
      className: '',
      textContent: '',
      title: '',
      style: {},
      tabIndex: -1,
      children: [],
      childNodes: [],
      classList: { add: (...cs) => cs.forEach(c => classes.add(c)), contains: (c) => classes.has(c) },
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
      appendChild: (ch) => {
        el.childNodes.push(ch);
        if (ch && ch.tagName) el.children.push(ch);
        return ch;
      },
      replaceChildren: (...kids) => { el.children = []; el.childNodes = []; kids.forEach(k => el.appendChild(k)); },
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener: () => {},
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 320, height: 200 })
    };
    popNodes.push(el);
    return el;
  };
  const fakeDoc = {
    head: null,
    createElement: makeNode,
    createTextNode: (txt) => ({ nodeType: 3, textContent: String(txt) }),
    createDocumentFragment: () => makeNode('fragment')
  };
  const collectText = (n) => {
    if (!n) return '';
    if (n.nodeType === 3) return n.textContent || '';
    const childTxt = (n.childNodes || []).map(collectText).join('');
    return (n.textContent || '') + childTxt;
  };
  const panelEl = makeNode('div');
  panelEl.ownerDocument = fakeDoc;
  compactPane.renderCompactContextIntoNativePopover(panelEl, m3, {
    document: fakeDoc,
    expandedSet: new Set(['memoryFiles']),
    preserveInitialExpanded: true
  });
  const localScanSubrows = popNodes.filter(n => n.className === 'ag-cp-subrow' && n.getAttribute('data-cp-item-source') === 'local_scan');
  assert.equal(localScanSubrows.length, 2, '退回本机扫描时 2 个子行都应标记 data-cp-item-source=local_scan');
  assert.ok(localScanSubrows.every(n => collectText(n).includes('本机扫描 · 未确认加载')), '每个本机扫描子项必须明确渲染「本机扫描 · 未确认加载」');

  // 验证 21 种语言均含 detailSourceLocalScan 与 invMemoryFiles 且不含圆括号
  for (const lang of ['zh-CN', 'zh-TW', 'en']) {
    const dVal = compactPane.COMPACT_I18N[lang].detailSourceLocalScan;
    const iVal = compactPane.COMPACT_I18N[lang].invMemoryFiles;
    assert.ok(dVal && !/[()（）]/.test(dVal), `COMPACT_I18N[${lang}].detailSourceLocalScan 必须存在且不含圆括号`);
    assert.ok(iVal && !/[()（）]/.test(iVal), `COMPACT_I18N[${lang}].invMemoryFiles 必须存在且不含圆括号`);
  }
  const localesDir = path.join(__dirname, '..', 'src', 'renderer', 'locales');
  for (const lf of fs.readdirSync(localesDir).filter(f => f.endsWith('.json')).sort()) {
    const dict = JSON.parse(fs.readFileSync(path.join(localesDir, lf), 'utf8'));
    const dVal = dict['compactRightPane.detailSourceLocalScan'];
    const iVal = dict['compactRightPane.invMemoryFiles'];
    assert.ok(dVal && !/[()（）]/.test(dVal), `${lf} 必须包含不含圆括号的 compactRightPane.detailSourceLocalScan`);
    assert.ok(iVal && !/[()（）]/.test(iVal), `${lf} 必须包含不含圆括号的 compactRightPane.invMemoryFiles`);
  }
});
