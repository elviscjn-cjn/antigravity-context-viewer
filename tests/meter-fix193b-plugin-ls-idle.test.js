'use strict';
process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const collector = require('../lib/meter-collector');

test('fix193b-plugin-1: collect 首次扫描支持按步数分页拉取 GetCascadeTrajectorySteps，避免一次性触发 40MB 全量 GetCascadeTrajectory', async () => {
  collector.clearIncrementalReadCachesForTest();
  const callsLog = [];
  const fakeCid = '55555555-5555-4555-8555-000000000001';
  const totalSteps = 120;
  const allSteps = Array.from({ length: totalSteps }, (_, idx) => ({
    type: idx === 0 ? 'CORTEX_STEP_TYPE_USER_INPUT' : 'CORTEX_STEP_TYPE_PLANNER_RESPONSE',
    ...(idx === 0 ? { userInput: { userResponse: 'hello big session' } } : { plannerResponse: { response: `reply ${idx}` } })
  }));

  const sessionFetch = async (url, init) => {
    const method = String(url).split('/').pop();
    const body = init?.body ? JSON.parse(init.body) : {};
    callsLog.push({ method, body });
    if (method === 'GetAllCascadeTrajectories') {
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          trajectorySummaries: {
            [fakeCid]: {
              stepCount: totalSteps,
              status: 'CASCADE_RUN_STATUS_IDLE',
              summary: 'Big Test Session',
              lastModifiedTime: '2026-12-09T10:00:00Z'
            }
          }
        })
      };
    }
    if (method === 'GetCascadeTrajectorySteps') {
      const off = Number(body.stepOffset || 0);
      const slice = allSteps.slice(off, off + 50);
      return { ok: true, status: 200, text: async () => JSON.stringify({ steps: slice }) };
    }
    if (method === 'GetCascadeTrajectoryGeneratorMetadata') {
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          generatorMetadata: [{
            chatModel: {
              model: 'MODEL_PLACEHOLDER_M532',
              usage: { inputTokens: 2000, outputTokens: 300, cacheReadTokens: 1000 }
            },
            stepIndices: [totalSteps - 1]
          }]
        })
      };
    }
    if (method === 'GetCascadeTrajectory') {
      // 模拟超过 32MB 限制的 413 拒绝
      return { ok: false, status: 413, text: async () => 'cdp_session_fetch_payload_too_large' };
    }
    return { ok: true, status: 200, text: async () => '{}' };
  };

  const res = await collector.collect('https://127.0.0.1:59991', fakeCid, {
    csrfToken: 'test-csrf',
    sessionFetch
  });

  assert.equal(res.conversation, fakeCid);
  assert.equal(res.session.steps, totalSteps, '分页首次扫描必须完整汇总全部步骤');
  const fullCalls = callsLog.filter(c => c.method === 'GetCascadeTrajectory');
  assert.equal(fullCalls.length, 0, '当 GetAllCascadeTrajectories 与分页接口可用时，首次扫描不得盲目发起巨型 GetCascadeTrajectory(verbosity:3)');

  // 二次空闲调用（15s 内）必须直接命中缓存，0 次新增 LS RPC
  const rpcCountAfterFirst = callsLog.length;
  const res2 = await collector.collect('https://127.0.0.1:59991', fakeCid, {
    csrfToken: 'test-csrf',
    sessionFetch
  });
  assert.equal(res2.conversation, fakeCid);
  assert.equal(callsLog.length, rpcCountAfterFirst, '空闲会话再次扫描应直接命中缓存，0 次新增 LS RPC');
});

test('fix193b-plugin-2: sidecar-ui.js 不可见 0x0 侧栏 iframe 即使 document.hidden=false 也必须暂停定时快照轮询', () => {
  const uiSrc = fs.readFileSync(path.join(__dirname, '..', 'sidecars', 'panel', 'sidecar-ui.js'), 'utf8');
  assert.match(
    uiSrc,
    /innerWidth\s*>\s*0\s*&&\s*window\.innerHeight\s*>\s*0|isPanelViewportVisible/,
    'sidecar-ui.js 必须同时检查视口尺寸 >0，不可见的 0x0 iframe 不得在后台持续轮询 /api/snapshot'
  );
  assert.match(
    uiSrc,
    /ResizeObserver|addEventListener\(['"]resize['"]/,
    'sidecar-ui.js 必须监听尺寸变化以便用户打开侧栏面板时立即恢复轮询并刷新'
  );
});

test('fix193b-plugin-3: 插件版后台稳态轮询降频且同机非远程扫描不经主页面 cdpSessionFetch 搬运巨型响应', () => {
  const mainMjs = fs.readFileSync(path.join(__dirname, '..', 'sidecars', 'panel', 'main.mjs'), 'utf8');
  const liveHostJs = fs.readFileSync(path.join(__dirname, '..', 'lib', 'live-host.js'), 'utf8');

  const idlePollMatch = mainMjs.match(/const\s+POLL_IDLE_INTERVAL_MS\s*=\s*(\d+)/);
  assert.ok(idlePollMatch && Number(idlePollMatch[1]) >= 25000, `稳态巡检间隔应 >=25000ms，当前=${idlePollMatch?.[1]}`);

  const reverifyMatch = liveHostJs.match(/reverifyIntervalMs\s*\?\?\s*(\d+)/);
  assert.ok(reverifyMatch && Number(reverifyMatch[1]) >= 25000, `CDP 页面复核间隔应 >=25000ms，当前=${reverifyMatch?.[1]}`);

  assert.match(
    liveHostJs,
    /scanRemoteOrigin\s*\?\s*effectiveSessionFetch|isRemoteOrigin.*effectiveSessionFetch/s,
    'live-host /scan 仅在真正 Remote SSH 页面才经主页面 cdpSessionFetch 转发，本机回环应直连 LS 避免拖累渲染进程'
  );
});
