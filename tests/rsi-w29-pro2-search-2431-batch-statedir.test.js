'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { getStateDir } = require('../lib/asar-engine');
const searchLib = require('../lib/meter-session-search-index');
const batchLib = require('../lib/meter-session-batch');

const {
  TAGS_FILE_NAME,
  resolveDefaultStateDir,
  createTagStore,
  normalizeSearchStepType,
  extractUserMessageText,
  extractAssistantMessageText,
  resolveAppDataRoots,
  discoverTranscriptJobs,
  shouldProbeWslSessionRoots,
  createSessionSearchIndex,
  createSessionSearchDispatcher
} = searchLib;

const {
  BATCH_META_FILENAME,
  USER_TAGS_FILENAME,
  BACKUPS_DIRNAME,
  MANIFEST_FILENAME,
  resolveBatchStateDir,
  batchUpdateTags,
  batchSetPinned,
  undoBatchTransaction,
  getSessionBatchState,
  dispatchSessionBatchAction
} = batchLib;

function makeIsolatedSandbox(t, prefix = 'acv-w29-pro2-') {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  const homeDir = path.join(rootDir, 'home');
  const localAppData = path.join(homeDir, 'AppData', 'Local');
  const roamingAppData = path.join(homeDir, 'AppData', 'Roaming');
  const xdgStateHome = path.join(homeDir, '.local', 'state');
  const appDataDir = path.join(homeDir, '.gemini', 'antigravity');
  const legacyViewerDir = path.join(homeDir, '.gemini', 'antigravity-context-viewer');

  fs.mkdirSync(localAppData, { recursive: true });
  fs.mkdirSync(roamingAppData, { recursive: true });
  fs.mkdirSync(xdgStateHome, { recursive: true });
  fs.mkdirSync(path.join(appDataDir, 'brain'), { recursive: true });

  t.after(() => {
    try {
      fs.rmSync(rootDir, { recursive: true, force: true });
    } catch { }
  });

  const isolatedEnv = {
    AG_METER_TEST_MODE: '1',
    USERPROFILE: homeDir,
    HOME: homeDir,
    LOCALAPPDATA: localAppData,
    APPDATA: roamingAppData,
    XDG_STATE_HOME: xdgStateHome,
    TEMP: os.tmpdir(),
    TMP: os.tmpdir()
  };

  return {
    rootDir,
    homeDir,
    localAppData,
    roamingAppData,
    xdgStateHome,
    appDataDir,
    legacyViewerDir,
    isolatedEnv
  };
}

function writeSessionTranscript(baseRoot, cascadeId, steps, options = {}) {
  const brainBase = options.directBrainRoot
    ? baseRoot
    : path.join(baseRoot, 'brain');
  const dir = options.flat
    ? path.join(brainBase, cascadeId)
    : path.join(brainBase, cascadeId, '.system_generated', 'logs');
  fs.mkdirSync(dir, { recursive: true });
  const transcriptPath = path.join(dir, 'transcript.jsonl');
  const payload = steps.map((item) => (typeof item === 'string' ? item : JSON.stringify(item))).join('\n') + '\n';
  fs.writeFileSync(transcriptPath, payload, 'utf8');
  return transcriptPath;
}

test('R29-03.1: Antigravity 2.43.1 CORTEX_STEP_TYPE_*、简写别名与嵌套结构化消息全文检索及高亮片段', async (t) => {
  const sandbox = makeIsolatedSandbox(t, 'acv-w29-cortex2431-');
  const stateDir = path.join(sandbox.rootDir, 'explicit-state');
  const cidPrimary = '2431aaaa-1111-4111-8111-111111111111';
  const cidAliases = '2431bbbb-2222-4222-8222-222222222222';

  const transcriptPrimary = writeSessionTranscript(sandbox.appDataDir, cidPrimary, [
    {
      type: 'CORTEX_STEP_TYPE_USER_INPUT',
      metadata: {
        createdAt: '2026-12-25T02:00:00.000Z',
        sourceTrajectoryStepInfo: { stepIndex: 0 },
        workspaces: [
          {
            workspaceFolderAbsoluteUri: 'file:///D:/Projects/CortexSearchEngine'
          }
        ]
      },
      userInput: {
        userResponse: '<ADDITIONAL_METADATA>ignored</ADDITIONAL_METADATA><USER_REQUEST>请排查 Antigravity 2.43.1 量子索引引擎 与 cortexNestedAlpha 检索失效原因</USER_REQUEST>',
        items: [
          {
            text: '请排查 Antigravity 2.43.1 量子索引引擎 与 cortexNestedAlpha 检索失效原因'
          }
        ]
      }
    },
    {
      type: 'CORTEX_STEP_TYPE_RUN_COMMAND',
      metadata: {
        createdAt: '2026-12-25T02:00:02.000Z',
        sourceTrajectoryStepInfo: { stepIndex: 1 }
      },
      content: 'TOOL_NOISE_SHOULD_NOT_BE_INDEXED_999'
    },
    {
      type: 'CORTEX_STEP_TYPE_PLANNER_RESPONSE',
      metadata: {
        createdAt: '2026-12-25T02:00:05.000Z',
        sourceTrajectoryStepInfo: { stepIndex: 2 }
      },
      plannerResponse: {
        thinking: '正在审视 plannerThinkingToken 与中文推理链路双层回退逻辑',
        response: '初版响应包含 rawPlannerResponseKey 诊断结论',
        modifiedResponse: '最终确认：已完整支持 2.43.1 量子索引引擎 的嵌套字段解析与 modifiedResponseToken 片段高亮。'
      }
    },
    {
      type: 'CORTEX_STEP_TYPE_USER_INPUT',
      stepIndex: 3,
      createdAt: '2026-12-25T02:01:00.000Z',
      userInput: {
        query: '继续验证 userInputQueryKey 与结构化条目提取',
        items: [
          { item: { case: 'text', value: '以及 protobufOneofItemKey 子节点文字' } }
        ]
      }
    },
    {
      type: 'CORTEX_STEP_TYPE_PLANNER_RESPONSE',
      stepIndex: 4,
      createdAt: '2026-12-25T02:01:10.000Z',
      parts: [
        { thought: true, text: '思考块 partThoughtKeyword 验证' },
        { text: '第一段 partsArrayEnglishToken 输出，' },
        { text: '第二段 结构化分片中文高亮 正常返回。' }
      ]
    }
  ]);

  writeSessionTranscript(sandbox.appDataDir, cidAliases, [
    {
      type: 'USER',
      step_index: 0,
      created_at: '2026-12-25T03:00:00.000Z',
      content: [
        { type: 'text', text: '简写类型与 contentArrayChineseKey 数组检索' },
        { type: 'input_text', text: 'paired with contentArrayEnglishToken' }
      ]
    },
    {
      type: 'ASSISTANT',
      step_index: 1,
      created_at: '2026-12-25T03:00:04.000Z',
      content: [
        { type: 'output_text', text: '助手简写类型响应 assistantAliasToken 与 多模态数组正文过滤' },
        { type: 'tool_use', name: 'read_file', input: { Path: 'IGNORED_TOOL_INPUT_TOKEN' } }
      ]
    },
    {
      step: {
        case: 'userInput',
        value: {
          query: '无显式 type 的 oneofUserQueryToken 提问'
        }
      },
      stepIndex: 2,
      createdAt: '2026-12-25T03:01:00.000Z'
    },
    {
      step: {
        case: 'plannerResponse',
        value: {
          response: '无显式 type 的 oneofPlannerReplyToken 回答'
        }
      },
      stepIndex: 3,
      createdAt: '2026-12-25T03:01:05.000Z'
    }
  ]);

  assert.equal(normalizeSearchStepType({ type: 'CORTEX_STEP_TYPE_USER_INPUT' }), 'USER_INPUT');
  assert.equal(normalizeSearchStepType({ type: 'CORTEX_STEP_TYPE_PLANNER_RESPONSE' }), 'PLANNER_RESPONSE');
  assert.equal(normalizeSearchStepType({ type: 'STEP_TYPE_USER_INPUT' }), 'USER_INPUT');
  assert.equal(normalizeSearchStepType({ type: 'MODEL_RESPONSE' }), 'PLANNER_RESPONSE');
  assert.equal(normalizeSearchStepType({ type: 'CORTEX_STEP_TYPE_VIEW_FILE' }), '');
  assert.equal(extractUserMessageText({ userInput: { query: 'hello query' } }), 'hello query');
  assert.equal(
    extractAssistantMessageText({ plannerResponse: { modifiedResponse: 'mod text', thinking: 'think text' } }),
    'mod text\nthink text'
  );

  const index = createSessionSearchIndex({
    appDataDirs: [sandbox.appDataDir],
    stateDir
  });
  const summary = await index.indexAll();
  assert.equal(summary.totalJobs, 2);
  assert.equal(summary.full, 2);

  const primaryMeta = index.getSession(cidPrimary);
  assert.equal(primaryMeta.messageCount, 4);
  assert.equal(primaryMeta.projectName, 'CortexSearchEngine');
  assert.ok(primaryMeta.title.includes('Antigravity 2.43.1 量子索引引擎'));

  const primaryMsgs = index.getSessionMessages(cidPrimary);
  const firstUserOccurrences = primaryMsgs[0].text.split('量子索引引擎').length - 1;
  assert.equal(firstUserOccurrences, 1);

  assert.equal(index.searchSessions({ keyword: 'TOOL_NOISE_SHOULD_NOT_BE_INDEXED_999' }).total, 0);
  assert.equal(index.searchSessions({ keyword: 'IGNORED_TOOL_INPUT_TOKEN' }).total, 0);

  const checkKeywordHighlight = (kw, expectedCid, expectedRole, expectedStepIdx) => {
    const res = index.searchSessions({ keyword: kw });
    assert.equal(res.ok, true);
    assert.equal(res.total, 1, `keyword=${kw}`);
    assert.equal(res.results[0].cascadeId, expectedCid);
    const hit = res.results[0].messageHits.find((h) => h.stepIndex === expectedStepIdx);
    assert.ok(hit, `expected hit at stepIndex=${expectedStepIdx} for ${kw}`);
    assert.equal(hit.role, expectedRole);
    assert.ok(hit.snippet && hit.snippet.text.toLowerCase().includes(kw.toLowerCase()));
    assert.ok(hit.snippet.highlights.length >= 1);
    const hl = hit.snippet.highlights[0];
    assert.equal(hit.snippet.text.slice(hl.start, hl.end).toLowerCase(), kw.toLowerCase());
  };

  checkKeywordHighlight('cortexNestedAlpha', cidPrimary, 'user', 0);
  checkKeywordHighlight('modifiedResponseToken', cidPrimary, 'assistant', 2);
  checkKeywordHighlight('rawPlannerResponseKey', cidPrimary, 'assistant', 2);
  checkKeywordHighlight('plannerThinkingToken', cidPrimary, 'assistant', 2);
  checkKeywordHighlight('中文推理链路', cidPrimary, 'assistant', 2);
  checkKeywordHighlight('userInputQueryKey', cidPrimary, 'user', 3);
  checkKeywordHighlight('protobufOneofItemKey', cidPrimary, 'user', 3);
  checkKeywordHighlight('partsArrayEnglishToken', cidPrimary, 'assistant', 4);
  checkKeywordHighlight('结构化分片中文高亮', cidPrimary, 'assistant', 4);
  checkKeywordHighlight('partThoughtKeyword', cidPrimary, 'assistant', 4);
  checkKeywordHighlight('contentArrayChineseKey', cidAliases, 'user', 0);
  checkKeywordHighlight('contentArrayEnglishToken', cidAliases, 'user', 0);
  checkKeywordHighlight('assistantAliasToken', cidAliases, 'assistant', 1);
  checkKeywordHighlight('oneofUserQueryToken', cidAliases, 'user', 2);
  checkKeywordHighlight('oneofPlannerReplyToken', cidAliases, 'assistant', 3);

  const cnMulti = index.searchSessions({ keyword: '量子索引引擎' });
  assert.equal(cnMulti.total, 1);
  assert.equal(cnMulti.results[0].cascadeId, cidPrimary);
  assert.equal(cnMulti.results[0].totalMatchedMessages, 2);

  fs.appendFileSync(
    transcriptPrimary,
    JSON.stringify({
      type: 'CORTEX_STEP_TYPE_PLANNER_RESPONSE',
      stepIndex: 5,
      createdAt: '2026-12-25T02:02:00.000Z',
      plannerResponse: {
        response: '增量追加的 appended2431CortexToken 与 增量尾部中文片段'
      }
    }) + '\n',
    'utf8'
  );
  const bumped = new Date(Date.now() + 5000);
  fs.utimesSync(transcriptPrimary, bumped, bumped);

  const incrSummary = await index.indexAll();
  const primaryIncr = incrSummary.sessions.find((s) => s.cascadeId === cidPrimary);
  assert.equal(primaryIncr.mode, 'append');
  checkKeywordHighlight('appended2431CortexToken', cidPrimary, 'assistant', 5);
  checkKeywordHighlight('增量尾部中文片段', cidPrimary, 'assistant', 5);
});

test('R29-03.1b: 默认根目录只读探测可用 WSL 会话目录，且显式 conversationsRoot/brainRoot 与内存/测试沙盒严格隔离', async (t) => {
  const sandbox = makeIsolatedSandbox(t, 'acv-w29-wsl-roots-');
  const fakeWslUnc = path.join(sandbox.rootDir, 'fake-wsl-unc');
  const ubuntuUserAg = path.join(fakeWslUnc, 'Ubuntu-24.04', 'home', 'alice', '.gemini', 'antigravity');
  const ubuntuUserCli = path.join(fakeWslUnc, 'Ubuntu-24.04', 'home', 'alice', '.gemini', 'antigravity-cli');
  const debianRootCli = path.join(fakeWslUnc, 'Debian', 'root', '.gemini', 'antigravity-cli');
  const ignoredDockerAg = path.join(fakeWslUnc, 'docker-desktop', 'home', 'bob', '.gemini', 'antigravity');

  const cidLocal = 'local001-1111-4111-8111-111111111111';
  const cidWslUbuntu = 'wslub002-2222-4222-8222-222222222222';
  const cidWslCli = 'wslcl003-3333-4333-8333-333333333333';
  const cidDockerIgnored = 'dockr004-4444-4444-8444-444444444444';

  writeSessionTranscript(sandbox.appDataDir, cidLocal, [
    { type: 'CORTEX_STEP_TYPE_USER_INPUT', userInput: { query: 'Windows 本地会话 localHostToken' } }
  ]);
  writeSessionTranscript(ubuntuUserAg, cidWslUbuntu, [
    { type: 'CORTEX_STEP_TYPE_USER_INPUT', userInput: { items: [{ text: 'WSL Ubuntu 跨发行版会话 wslUbuntuToken' }] } }
  ]);
  fs.mkdirSync(ubuntuUserCli, { recursive: true });
  writeSessionTranscript(debianRootCli, cidWslCli, [
    { type: 'CORTEX_STEP_TYPE_PLANNER_RESPONSE', plannerResponse: { response: 'WSL Debian CLI 会话 wslDebianRootToken' } }
  ]);
  writeSessionTranscript(ignoredDockerAg, cidDockerIgnored, [
    { type: 'CORTEX_STEP_TYPE_USER_INPUT', userInput: { query: 'dockerIgnoredToken' } }
  ]);

  const discoveredRoots = resolveAppDataRoots({
    homeDir: sandbox.homeDir,
    env: sandbox.isolatedEnv,
    wslUncRoots: [fakeWslUnc],
    forceWslRefresh: true
  });
  assert.ok(discoveredRoots.some((r) => r.includes('Ubuntu-24.04')));
  assert.ok(discoveredRoots.some((r) => r.includes('Debian')));
  assert.equal(discoveredRoots.some((r) => r.includes('docker-desktop')), false);

  const wslAwareIndex = createSessionSearchIndex({
    homeDir: sandbox.homeDir,
    env: sandbox.isolatedEnv,
    stateDir: path.join(sandbox.rootDir, 'wsl-search-state'),
    wslUncRoots: [fakeWslUnc]
  });
  await wslAwareIndex.indexAll();

  assert.equal(wslAwareIndex.searchSessions({ keyword: 'localHostToken' }).total, 1);
  assert.equal(wslAwareIndex.searchSessions({ keyword: 'wslUbuntuToken' }).results[0].cascadeId, cidWslUbuntu);
  assert.equal(wslAwareIndex.searchSessions({ keyword: 'wslDebianRootToken' }).results[0].cascadeId, cidWslCli);
  assert.equal(wslAwareIndex.searchSessions({ keyword: 'dockerIgnoredToken' }).total, 0);

  const isolatedBrainRoot = path.join(sandbox.rootDir, 'isolated-only-brain');
  const cidBrainOnly = 'brain999-1111-4111-8111-111111111111';
  writeSessionTranscript(isolatedBrainRoot, cidBrainOnly, [
    { type: 'CORTEX_STEP_TYPE_USER_INPUT', userInput: { query: 'isolatedBrainOnlyKeyword' } }
  ], { directBrainRoot: true });

  const brainIsolatedIndex = createSessionSearchIndex({
    brainRoot: isolatedBrainRoot,
    homeDir: sandbox.homeDir,
    env: sandbox.isolatedEnv,
    stateDir: path.join(sandbox.rootDir, 'brain-isolated-state')
  });
  await brainIsolatedIndex.indexAll();
  assert.equal(brainIsolatedIndex.getStats().sessionCount, 1);
  assert.equal(brainIsolatedIndex.searchSessions({ keyword: 'isolatedBrainOnlyKeyword' }).total, 1);
  assert.equal(brainIsolatedIndex.searchSessions({ keyword: 'wslUbuntuToken' }).total, 0);
  assert.equal(brainIsolatedIndex.searchSessions({ keyword: 'localHostToken' }).total, 0);

  const isolatedAppBase = path.join(sandbox.rootDir, 'isolated-conv-host');
  const isolatedConversationsRoot = path.join(isolatedAppBase, 'conversations');
  fs.mkdirSync(isolatedConversationsRoot, { recursive: true });
  const cidConvOnly = 'convs888-2222-4222-8222-222222222222';
  writeSessionTranscript(isolatedAppBase, cidConvOnly, [
    { type: 'CORTEX_STEP_TYPE_PLANNER_RESPONSE', plannerResponse: { response: 'isolatedConversationsSiblingBrainKeyword' } }
  ]);

  const convJobs = discoverTranscriptJobs({
    conversationsRoot: isolatedConversationsRoot,
    homeDir: sandbox.homeDir,
    env: sandbox.isolatedEnv
  });
  assert.equal(convJobs.size, 1);
  assert.equal(convJobs.has(cidConvOnly), true);

  assert.equal(shouldProbeWslSessionRoots({ homeDir: 'memfs:///pure-memory-home', env: { AG_METER_TEST_MODE: '0' } }, false), false);
  assert.equal(shouldProbeWslSessionRoots({ stateDir: ':memory:', env: { AG_METER_TEST_MODE: '0' } }, false), false);
  assert.equal(shouldProbeWslSessionRoots({ env: { AG_METER_TEST_MODE: '1' } }, false), false);
  assert.equal(shouldProbeWslSessionRoots({ brainRoot: isolatedBrainRoot, env: { AG_METER_TEST_MODE: '0' } }, true), false);
  assert.equal(shouldProbeWslSessionRoots({ conversationsRoot: isolatedConversationsRoot, env: { AG_METER_TEST_MODE: '0' } }, true), false);

  const virtualDirs = new Set([
    '/home/wsluser/.gemini',
    '/home/wsluser/.gemini/antigravity',
    '/mnt',
    '/mnt/c',
    '/mnt/c/Users',
    '/mnt/c/Users/Elvis',
    '/mnt/c/Users/Elvis/AppData/Local/AntigravityContextMeter',
    '/mnt/c/Users/Elvis/.gemini',
    '/mnt/c/Users/Elvis/.gemini/antigravity'
  ]);
  const mockLinuxWslFs = {
    existsSync(p) {
      const norm = String(p || '').replace(/\\/g, '/').replace(/\/+$/, '');
      return norm === '/proc/version' || virtualDirs.has(norm);
    },
    statSync(p) {
      const norm = String(p || '').replace(/\\/g, '/').replace(/\/+$/, '');
      if (norm === '/proc/version') {
        return { isFile: () => true, isDirectory: () => false, mtimeMs: 1, size: 64 };
      }
      if (virtualDirs.has(norm)) {
        return { isFile: () => false, isDirectory: () => true, mtimeMs: 1, size: 0 };
      }
      const err = new Error('ENOENT');
      err.code = 'ENOENT';
      throw err;
    },
    readFileSync(p) {
      const norm = String(p || '').replace(/\\/g, '/');
      if (norm === '/proc/version') {
        return 'Linux version 5.15.153.1-microsoft-standard-WSL2';
      }
      const err = new Error('ENOENT');
      err.code = 'ENOENT';
      throw err;
    },
    readdirSync(p) {
      const norm = String(p || '').replace(/\\/g, '/').replace(/\/+$/, '');
      if (norm === '/mnt/c/Users') return ['Elvis', 'Public'];
      return [];
    }
  };

  const wslToWinRoots = resolveAppDataRoots({
    platform: 'linux',
    homeDir: '/home/wsluser',
    includeWsl: true,
    env: {
      AG_METER_TEST_MODE: '1',
      WSL_DISTRO_NAME: 'Ubuntu-24.04',
      HOME: '/home/wsluser'
    },
    fs: mockLinuxWslFs
  });
  assert.ok(wslToWinRoots.includes('/mnt/c/Users/Elvis/.gemini/antigravity'));
});

test('R29-03.2: 统一 meter-session-batch 与 meter-session-search-index 默认 stateDir 对齐至标准 getStateDir() 消除 #tag 脑裂', async (t) => {
  const sandbox = makeIsolatedSandbox(t, 'acv-w29-unified-statedir-');
  const readOnlyFs = Object.assign(Object.create(fs), { mkdirSync: undefined });

  const sharedOpts = {
    homeDir: sandbox.homeDir,
    env: sandbox.isolatedEnv,
    appDataDir: sandbox.appDataDir
  };

  const expectedStandardDir = getStateDir({
    homeDir: sandbox.homeDir,
    env: sandbox.isolatedEnv,
    fs: readOnlyFs
  });
  const batchDefaultDir = resolveBatchStateDir(sharedOpts);
  const searchDefaultDir = resolveDefaultStateDir(sharedOpts);

  assert.equal(batchDefaultDir, expectedStandardDir);
  assert.equal(searchDefaultDir, expectedStandardDir);
  // The checkout or the system temp directory may itself contain the repository name.
  const relativeStateDir = path.relative(sandbox.rootDir, batchDefaultDir);
  assert.equal(relativeStateDir.split(path.sep).includes('antigravity-context-viewer'), false);
  assert.notEqual(path.resolve(batchDefaultDir), path.resolve(sandbox.legacyViewerDir));
  assert.equal(path.basename(batchDefaultDir), 'AntigravityContextMeter');

  const customEnvStateDir = path.join(sandbox.rootDir, 'env-override-state');
  const envOverrideOpts = {
    homeDir: sandbox.homeDir,
    env: {
      ...sandbox.isolatedEnv,
      AG_METER_STATE_DIR: customEnvStateDir
    }
  };
  assert.equal(resolveBatchStateDir(envOverrideOpts), path.resolve(customEnvStateDir));
  assert.equal(resolveDefaultStateDir(envOverrideOpts), path.resolve(customEnvStateDir));

  const sid1 = 'b1111111-1111-4111-8111-111111111111';
  const sid2 = 'b2222222-2222-4222-8222-222222222222';
  writeSessionTranscript(sandbox.appDataDir, sid1, [
    {
      type: 'CORTEX_STEP_TYPE_USER_INPUT',
      userInput: { query: '第一个会话：验证批量打标签后搜索筛选器可见性 unifiedTagSearchAlpha' }
    }
  ]);
  writeSessionTranscript(sandbox.appDataDir, sid2, [
    {
      type: 'CORTEX_STEP_TYPE_USER_INPUT',
      userInput: { query: '第二个会话：对照组无目标标签 unifiedTagSearchAlpha' }
    }
  ]);

  const batchTagRes = await dispatchSessionBatchAction(
    {
      action: 'update_tags',
      sessionIds: [sid1],
      mode: 'add',
      tags: ['#Release2431', '#搜索互通']
    },
    {
      homeDir: sandbox.homeDir,
      env: sandbox.isolatedEnv
    }
  );
  assert.equal(batchTagRes.ok, true);
  assert.equal(batchTagRes.userTagsPath, path.join(expectedStandardDir, USER_TAGS_FILENAME));
  assert.equal(fs.existsSync(path.join(expectedStandardDir, TAGS_FILE_NAME)), true);
  assert.equal(fs.existsSync(path.join(sandbox.legacyViewerDir, TAGS_FILE_NAME)), false);

  const searchDispatcher = createSessionSearchDispatcher({
    homeDir: sandbox.homeDir,
    env: sandbox.isolatedEnv,
    appDataDirs: [sandbox.appDataDir]
  });

  const filteredByBatchTag = await searchDispatcher.searchSessions({
    keyword: 'unifiedTagSearchAlpha',
    tags: ['release2431']
  });
  assert.equal(filteredByBatchTag.ok, true);
  assert.deepEqual(filteredByBatchTag.results.map((r) => r.cascadeId), [sid1]);
  assert.deepEqual(filteredByBatchTag.results[0].tags, ['release2431', '搜索互通']);

  const filteredByInlineChineseTag = await searchDispatcher.searchSessions({
    keyword: '#搜索互通'
  });
  assert.deepEqual(filteredByInlineChineseTag.results.map((r) => r.cascadeId), [sid1]);

  const tagCloudFromSearch = searchDispatcher.dispatchSessionTagsAction({ action: 'cloud' });
  assert.equal(tagCloudFromSearch.ok, true);
  assert.equal(tagCloudFromSearch.distinctTags, 2);

  const addedFromSearch = searchDispatcher.dispatchSessionTagsAction({
    action: 'add',
    cascadeId: sid2,
    tag: '#FromSearchPanel'
  });
  assert.equal(addedFromSearch.ok, true);

  const batchState = getSessionBatchState({
    homeDir: sandbox.homeDir,
    env: sandbox.isolatedEnv
  });
  assert.equal(batchState.stateDir, expectedStandardDir);
  assert.deepEqual(batchState.userTags[sid1], ['release2431', '搜索互通']);
  assert.deepEqual(batchState.userTags[sid2], ['fromsearchpanel']);
});

test('R29-03.2b: 旧路径 ~/.gemini/antigravity-context-viewer 透明历史兼容回退、双目录无损合并及删改防复活', async (t) => {
  const sandbox = makeIsolatedSandbox(t, 'acv-w29-legacy-fallback-');
  const readOnlyFs = Object.assign(Object.create(fs), { mkdirSync: undefined });
  const standardStateDir = getStateDir({
    homeDir: sandbox.homeDir,
    env: sandbox.isolatedEnv,
    fs: readOnlyFs
  });

  const sidLegacyOnly = 'c1111111-1111-4111-8111-111111111111';
  const sidBoth = 'c2222222-2222-4222-8222-222222222222';
  const sidNew = 'c3333333-3333-4333-8333-333333333333';

  writeSessionTranscript(sandbox.appDataDir, sidLegacyOnly, [
    { type: 'CORTEX_STEP_TYPE_USER_INPUT', userInput: { query: '历史遗留标签会话 legacyHistoryPrompt' } }
  ]);
  writeSessionTranscript(sandbox.appDataDir, sidBoth, [
    { type: 'CORTEX_STEP_TYPE_USER_INPUT', userInput: { query: '双端曾分别打标会话 dualSideHistoryPrompt' } }
  ]);
  writeSessionTranscript(sandbox.appDataDir, sidNew, [
    { type: 'CORTEX_STEP_TYPE_USER_INPUT', userInput: { query: '升级后新增标签会话 postUpgradePrompt' } }
  ]);

  fs.mkdirSync(sandbox.legacyViewerDir, { recursive: true });
  const legacyTagsFile = path.join(sandbox.legacyViewerDir, USER_TAGS_FILENAME);
  const legacyMetaFile = path.join(sandbox.legacyViewerDir, BATCH_META_FILENAME);

  fs.writeFileSync(legacyTagsFile, JSON.stringify({
    schemaVersion: 1,
    version: 1,
    updatedAt: '2026-12-20T10:00:00.000Z',
    sessions: {
      [sidLegacyOnly]: ['legacy-alpha', '历史重要'],
      [sidBoth]: ['from-legacy-batch']
    },
    tagsBySession: {
      [sidLegacyOnly]: ['legacy-alpha', '历史重要'],
      [sidBoth]: ['from-legacy-batch']
    }
  }, null, 2) + '\n', 'utf8');

  fs.writeFileSync(legacyMetaFile, JSON.stringify({
    schemaVersion: 1,
    updatedAt: '2026-12-20T10:00:00.000Z',
    sessions: {
      [sidLegacyOnly]: {
        sessionId: sidLegacyOnly,
        pinned: true,
        pinnedAt: '2026-12-20T10:00:00.000Z',
        archived: false,
        archivedAt: null,
        status: 'in_progress',
        statusUpdatedAt: 1700000000000,
        statusSource: 'manual',
        tags: ['legacy-alpha', '历史重要'],
        projectUri: '',
        projectName: '',
        updatedAt: '2026-12-20T10:00:00.000Z'
      }
    },
    workspaceMap: {},
    transactions: []
  }, null, 2) + '\n', 'utf8');

  assert.equal(fs.existsSync(path.join(standardStateDir, USER_TAGS_FILENAME)), false);
  assert.equal(fs.existsSync(path.join(standardStateDir, BATCH_META_FILENAME)), false);

  const defaultOpts = {
    homeDir: sandbox.homeDir,
    env: sandbox.isolatedEnv
  };

  const initialBatchState = getSessionBatchState(defaultOpts);
  assert.equal(initialBatchState.stateDir, standardStateDir);
  assert.deepEqual(initialBatchState.userTags[sidLegacyOnly], ['legacy-alpha', '历史重要']);
  assert.deepEqual(initialBatchState.userTags[sidBoth], ['from-legacy-batch']);
  assert.equal(initialBatchState.sessions[sidLegacyOnly].pinned, true);
  assert.equal(initialBatchState.sessions[sidLegacyOnly].status, 'in_progress');

  const searchIndex = createSessionSearchIndex({
    ...defaultOpts,
    appDataDirs: [sandbox.appDataDir]
  });
  await searchIndex.indexAll();

  assert.deepEqual(searchIndex.listTags(sidLegacyOnly), ['legacy-alpha', '历史重要']);
  const legacyTagSearch = searchIndex.searchSessions({ tags: ['历史重要'] });
  assert.deepEqual(legacyTagSearch.results.map((r) => r.cascadeId), [sidLegacyOnly]);

  fs.mkdirSync(standardStateDir, { recursive: true });
  fs.writeFileSync(path.join(standardStateDir, USER_TAGS_FILENAME), JSON.stringify({
    schemaVersion: 1,
    version: 1,
    updatedAt: 1700000500000,
    sessions: {
      [sidBoth]: ['from-standard-search']
    },
    tagsBySession: {
      [sidBoth]: ['from-standard-search']
    }
  }, null, 2) + '\n', 'utf8');

  searchIndex.tagStore.reload();
  assert.deepEqual(searchIndex.listTags(sidLegacyOnly), ['legacy-alpha', '历史重要']);
  assert.deepEqual(
    searchIndex.listTags(sidBoth).slice().sort(),
    ['from-legacy-batch', 'from-standard-search']
  );

  const addNewRes = batchUpdateTags({
    sessionIds: [sidNew],
    mode: 'add',
    tags: ['#NewUnified']
  }, defaultOpts);
  assert.equal(addNewRes.ok, true);

  const persistedStandardTags = JSON.parse(
    fs.readFileSync(path.join(standardStateDir, USER_TAGS_FILENAME), 'utf8')
  );
  assert.equal(persistedStandardTags.legacyMerged, true);
  assert.deepEqual(persistedStandardTags.sessions[sidLegacyOnly], ['legacy-alpha', '历史重要']);
  assert.deepEqual(
    persistedStandardTags.sessions[sidBoth].slice().sort(),
    ['from-legacy-batch', 'from-standard-search']
  );
  assert.deepEqual(persistedStandardTags.sessions[sidNew], ['newunified']);

  const pinNewRes = batchSetPinned({
    sessionIds: [sidNew],
    pinned: true
  }, defaultOpts);
  assert.equal(pinNewRes.ok, true);
  const persistedStandardMeta = JSON.parse(
    fs.readFileSync(path.join(standardStateDir, BATCH_META_FILENAME), 'utf8')
  );
  assert.equal(persistedStandardMeta.legacyMerged, true);
  assert.equal(persistedStandardMeta.sessions[sidLegacyOnly].pinned, true);
  assert.equal(persistedStandardMeta.sessions[sidLegacyOnly].status, 'in_progress');
  assert.equal(persistedStandardMeta.sessions[sidNew].pinned, true);

  const removeOldTag = searchIndex.removeTag(sidLegacyOnly, 'legacy-alpha');
  assert.equal(removeOldTag.ok, true);
  assert.equal(removeOldTag.removed, true);

  const reloadedStore = createTagStore(defaultOpts);
  assert.deepEqual(reloadedStore.listTags(sidLegacyOnly), ['历史重要']);
  const reloadedBatchState = getSessionBatchState(defaultOpts);
  assert.deepEqual(reloadedBatchState.userTags[sidLegacyOnly], ['历史重要']);

  const sandboxUndo = makeIsolatedSandbox(t, 'acv-w29-legacy-undo-');
  const legacyTxId = 'tx_tags_1700000000000_abcd1234';
  const legacyBackupDir = path.join(sandboxUndo.legacyViewerDir, BACKUPS_DIRNAME, legacyTxId);
  fs.mkdirSync(legacyBackupDir, { recursive: true });
  fs.writeFileSync(path.join(sandboxUndo.legacyViewerDir, USER_TAGS_FILENAME), JSON.stringify({
    schemaVersion: 1,
    version: 1,
    updatedAt: '2026-12-20T11:00:00.000Z',
    sessions: {
      [sidLegacyOnly]: ['after-legacy-tx']
    },
    tagsBySession: {
      [sidLegacyOnly]: ['after-legacy-tx']
    }
  }, null, 2) + '\n', 'utf8');
  fs.writeFileSync(path.join(sandboxUndo.legacyViewerDir, BATCH_META_FILENAME), JSON.stringify({
    schemaVersion: 1,
    updatedAt: '2026-12-20T11:00:00.000Z',
    sessions: {},
    workspaceMap: {},
    transactions: [
      {
        txId: legacyTxId,
        action: 'update_tags',
        sessionIds: [sidLegacyOnly],
        sessionCount: 1,
        totalBytes: 0,
        backupDir: legacyBackupDir,
        createdAt: '2026-12-20T11:00:00.000Z',
        undoneAt: null,
        summary: 'legacy tag update'
      }
    ]
  }, null, 2) + '\n', 'utf8');
  fs.writeFileSync(path.join(legacyBackupDir, MANIFEST_FILENAME), JSON.stringify({
    schemaVersion: 1,
    txId: legacyTxId,
    action: 'update_tags',
    createdAt: '2026-12-20T11:00:00.000Z',
    undoneAt: null,
    rolledBackAt: null,
    includeDiskFiles: false,
    sessionIds: [sidLegacyOnly],
    sessionCount: 1,
    totalFiles: 0,
    totalBytes: 0,
    extraMeta: {},
    prevMetaSnapshot: {
      metaEntries: { [sidLegacyOnly]: { existed: false, value: null } },
      workspaceEntries: { [sidLegacyOnly]: { existed: false, value: null } },
      tagEntries: { [sidLegacyOnly]: { existed: true, value: ['before-legacy-tx'] } }
    },
    transcriptBrainIndex: {},
    sessions: []
  }, null, 2) + '\n', 'utf8');

  const undoOpts = {
    homeDir: sandboxUndo.homeDir,
    env: sandboxUndo.isolatedEnv
  };
  const undoLegacyRes = undoBatchTransaction('', undoOpts);
  assert.equal(undoLegacyRes.ok, true);
  assert.equal(undoLegacyRes.txId, legacyTxId);
  assert.deepEqual(getSessionBatchState(undoOpts).userTags[sidLegacyOnly], ['before-legacy-tx']);
});
