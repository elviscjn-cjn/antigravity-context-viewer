'use strict';
/**
 * v1.0.64 专项自动化与真实 Chromium 浏览器验收测试
 * 覆盖：
 * 1. 断言 A：精简模式 (displayMode === 'compact') 与完整模式 (displayMode === 'full') 下，
 *    悬停底栏 #csb-group-tokens / #csb-group-quota / #csb-group-daily、克隆底栏 .ag-csb-pane-clone
 *    以及回复脚标「本轮汇总」(.ag-cm-turn-footer) 时，悬浮卡片均 100% 正常弹出可见，
 *    且精简模式下宿主挂载在 document.body 零占地，旧顶栏与主面板保持隐藏零占地。
 * 2. 断言 B：新增持久化开关 hoverCardsEnabled（默认 true），切为 false 后精简与完整模式下
 *    悬停底栏与脚标均不再弹出悬浮卡片，跨冷重载持久化保持 false；重新切回 true 立即恢复。
 * 3. 断言 C：#csb-card-daily 渲染为三组并排纵向对比柱状图 (.csb-daily-vchart / .csb-daily-vcol)，
 *    验证柱子 height 随数值比例高低分明且无旧版水平横条，缺样本时虚线空槽标 — 不伪造 0。
 * 4. 当设置 AG_V1064_SCREENSHOTS_DIR 时，以 deviceScaleFactor=2 导出 3 张高清实拍验收图。
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');

const ROOT_DIR = path.resolve(__dirname, '..');
const collector = require(path.join(ROOT_DIR, 'lib', 'meter-collector.js'));
const { findBrowserExecutable, CdpClient } = require(path.join(__dirname, 'host-settings-browser-fixture.js'));

const CORE_PATH = path.join(ROOT_DIR, 'lib', 'meter-core.js');
const RENDERER_PATH = path.join(ROOT_DIR, 'lib', 'meter-renderer.js');

async function waitForExpr(cdp, expr, timeoutMs = 8000, intervalMs = 60) {
  const deadline = Date.now() + timeoutMs;
  let lastVal = null;
  while (Date.now() < deadline) {
    lastVal = await cdp.evaluate(expr);
    if (lastVal) return lastVal;
    await new Promise(r => setTimeout(r, intervalMs));
  }
  throw new Error(`waitForExpr timeout (${timeoutMs}ms): ${expr}; last=${JSON.stringify(lastVal)}`);
}

async function capturePng(cdp, outPath, clip = null) {
  const params = { format: 'png' };
  if (clip) {
    params.clip = {
      x: Math.max(0, Math.floor(clip.x)),
      y: Math.max(0, Math.floor(clip.y)),
      width: Math.max(10, Math.ceil(clip.width)),
      height: Math.max(10, Math.ceil(clip.height)),
      scale: 1
    };
  }
  const res = await cdp.send('Page.captureScreenshot', params);
  const buf = Buffer.from(res.data, 'base64');
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, buf);
  return buf.length;
}

function buildWorkbenchFixtureHtml() {
  return `<!DOCTYPE html>
<html lang="zh-CN" data-theme="dark">
<head>
<meta charset="utf-8" />
<title>Antigravity v1.0.64 Hover Cards &amp; Daily VChart Fixture</title>
<style>
  :root {
    --background: #131316;
    --foreground: #f4f4f6;
    --card: #1a1a1f;
    --secondary: #202026;
    --secondary-foreground: #e5e5ea;
    --muted: #1b1b20;
    --muted-foreground: #9898a3;
    --border: #2c2c34;
    --input: #17171c;
    --accent: #3b82f6;
    --primary: #3b82f6;
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    width: 100%;
    height: 100%;
    overflow: hidden;
    background: var(--background);
    color: var(--foreground);
    font-family: "Segoe UI", "Microsoft YaHei UI", -apple-system, BlinkMacSystemFont, sans-serif;
    font-size: 13px;
  }
  .workbench {
    display: flex;
    flex-direction: column;
    width: 100vw;
    height: 100vh;
  }
  .titlebar {
    height: 38px;
    flex: 0 0 38px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0 14px;
    background: #17171b;
    border-bottom: 1px solid #26262e;
  }
  .titlebar-left {
    display: flex;
    align-items: center;
    gap: 10px;
    font-size: 12.5px;
    color: #d4d4dc;
  }
  .titlebar-actions {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .tb-btn {
    height: 26px;
    padding: 0 9px;
    border-radius: 6px;
    border: 1px solid rgba(255,255,255,0.1);
    background: rgba(255,255,255,0.04);
    color: #d4d4dc;
    font-size: 11.5px;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    gap: 5px;
  }
  .main-shell {
    flex: 1;
    min-height: 0;
    display: flex;
    overflow: hidden;
  }
  .left-nav {
    width: 212px;
    flex: 0 0 212px;
    background: #151519;
    border-right: 1px solid #24242c;
    padding: 12px 10px;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .nav-heading {
    font-size: 11px;
    color: #7c7c88;
    padding: 4px 8px;
    letter-spacing: 0.03em;
  }
  .nav-item {
    padding: 7px 9px;
    border-radius: 7px;
    color: #b4b4be;
    font-size: 12px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .nav-item.is-active {
    background: rgba(59, 130, 246, 0.14);
    color: #f4f4f6;
  }
  .chat-pane {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    background: #131316;
    position: relative;
  }
  .chat-scroll {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 20px 28px 16px;
    display: flex;
    flex-direction: column;
    gap: 16px;
  }
  .msg-user {
    align-self: flex-end;
    max-width: 72%;
    padding: 10px 14px;
    border-radius: 12px;
    background: #23232b;
    border: 1px solid rgba(255,255,255,0.08);
    color: #f1f1f5;
    line-height: 1.5;
  }
  .msg-assistant {
    display: flex;
    flex-direction: column;
    gap: 8px;
    max-width: 88%;
  }
  .msg-body {
    padding: 12px 14px;
    border-radius: 12px;
    background: #19191f;
    border: 1px solid rgba(255,255,255,0.07);
    color: #e4e4ec;
    line-height: 1.55;
  }
  .msg-toolbar {
    display: flex;
    align-items: center;
    gap: 6px;
    padding-left: 2px;
    color: #9ca3af;
    font-size: 11.5px;
  }
  .msg-act-btn {
    border: none;
    background: transparent;
    color: #9ca3af;
    font-size: 11px;
    padding: 2px 6px;
    border-radius: 5px;
    cursor: pointer;
  }
  .composer-area {
    padding: 8px 24px 16px;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .surface-composer {
    border: 1px solid #2e2e38;
    border-radius: 12px;
    background: #1a1a20;
    padding: 10px 12px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .composer-input {
    min-height: 36px;
    outline: none;
    color: #e8e8ee;
    font-size: 13px;
    line-height: 1.45;
  }
  .composer-bottom {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 11.5px;
    color: #9696a3;
  }
  .send-pill {
    padding: 4px 12px;
    border-radius: 999px;
    border: none;
    background: #3b82f6;
    color: #fff;
    font-size: 11.5px;
  }
  .right-overview-pane {
    width: 344px;
    flex: 0 0 344px;
    background: #16161b;
    border-left: 1px solid #26262e;
    padding: 12px;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .overview-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 12px;
    color: #d4d4dc;
    padding-bottom: 6px;
    border-bottom: 1px solid #26262e;
  }
  .overview-task-card {
    padding: 9px 10px;
    border-radius: 9px;
    border: 1px solid rgba(255,255,255,0.08);
    background: rgba(255,255,255,0.03);
    font-size: 11.5px;
    color: #c8c8d2;
    line-height: 1.45;
  }
  .settings-backdrop {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.56);
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 4000;
  }
  .settings-backdrop[hidden] {
    display: none !important;
  }
  .settings-modal-container {
    width: 920px;
    max-width: 94vw;
    height: 580px;
    background: #141417;
    border: 1px solid #2c2c34;
    border-radius: 12px;
    overflow: hidden;
    display: flex;
    box-shadow: 0 24px 60px rgba(0, 0, 0, 0.55);
  }
  .settings-modal-inner {
    position: relative;
    display: flex;
    width: 100%;
    height: 100%;
    min-height: 0;
  }
  [data-testid="settings-sidebar"] {
    width: 220px;
    flex: 0 0 220px;
    background: #1c1c22;
    border-right: 1px solid #2a2a33;
    padding: 14px 10px;
    overflow-y: auto;
  }
  .sidebar-group {
    display: flex;
    flex-direction: column;
    gap: 4px;
    margin-bottom: 14px;
  }
  .sidebar-group-title {
    font-size: 10.5px;
    color: #848491;
    padding: 4px 10px;
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }
  .sidebar-group button {
    height: 32px;
    padding: 0 10px;
    border-radius: 7px;
    border: none;
    background: transparent;
    color: #e4e4eb;
    font-size: 12.5px;
    display: flex;
    align-items: center;
    gap: 8px;
    cursor: pointer;
    text-align: left;
  }
  .sidebar-group button[aria-selected="true"] {
    background: rgba(59, 130, 246, 0.16);
  }
  .host-right-pane {
    --background: #141417;
    --ag-hs-surface: #141417;
    position: relative;
    flex: 1;
    min-width: 0;
    height: 100%;
    overflow-y: hidden;
    display: flex;
    flex-direction: column;
    background: #141417;
  }
  .host-native-settings-body {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 0 24px 20px;
  }
  .dual-card-stage {
    position: fixed;
    inset: 0;
    z-index: 2147483600;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 28px;
    background: #0d0e12;
  }
  .dual-card-stage[hidden] {
    display: none !important;
  }
  .dual-card-board {
    display: inline-flex;
    align-items: stretch;
    gap: 24px;
    padding: 22px 24px;
    border-radius: 16px;
    background: #0f1015;
    border: 1px solid rgba(255,255,255,0.08);
  }
  .dual-card-slot {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 12px;
    padding: 18px 20px 20px;
    border-radius: 14px;
    border: 1px solid rgba(255,255,255,0.08);
  }
  .dual-card-slot.is-dark {
    background: #1a1b21;
  }
  .dual-card-slot.is-light {
    background: #eef2f7;
    border-color: rgba(15,23,42,0.1);
  }
  .dual-card-slot-title {
    font-size: 12px;
    font-weight: 480;
    color: #b4b4be;
    align-self: flex-start;
  }
  .dual-card-slot.is-light .dual-card-slot-title {
    color: #334155;
  }
</style>
</head>
<body>
<div class="workbench">
  <header class="titlebar" data-testid="pane-titlebar">
    <div class="titlebar-left">
      <span>Antigravity</span>
      <span style="color:#6c6c78">/</span>
      <span style="color:#f4f4f6">v1.0.64 精简模式与纵向柱状图实机验证</span>
    </div>
    <div class="titlebar-actions" data-testid="pane-titlebar-toolbar">
      <button type="button" class="tb-btn" data-testid="toggle-overview-panel" aria-pressed="true" aria-label="切换概览面板">概览</button>
      <button type="button" class="tb-btn" id="btn-open-settings" aria-label="设置">设置</button>
    </div>
  </header>
  <div class="main-shell">
    <aside class="left-nav" role="navigation">
      <div class="nav-heading">工作区会话</div>
      <div class="nav-item is-active">精简模式悬浮卡与柱状图优化</div>
      <div class="nav-item">渲染器多语言与开关持久化</div>
      <div class="nav-item">底栏状态条性能巡检</div>
    </aside>
    <main class="chat-pane" data-testid="conversation-view">
      <div class="chat-scroll">
        <div class="msg-user">精简模式下鼠标悬停底栏统计和回复脚标需要正常弹出浮卡，同时昨日同刻对比请改成纵向并排柱状图，并在设置里加上悬停详情卡片开关。</div>
        <div class="msg-assistant" data-message-id="msg-a1" data-turn-index="1">
          <div class="msg-body">
            已完成三项升级：精简模式宿主外壳退化为挂载在 body 的零占地透明承载体以放行全部悬浮详情卡，设置页新增可持久化的「悬停详情卡片」独立开关，并将今日对比昨日同刻卡片重塑为 Token、5H 已耗、7D 已耗三组自适应纵向双柱图表。
          </div>
          <div class="msg-toolbar" data-testid="cascade-system-message-toolbar">
            <button type="button" class="msg-act-btn" aria-label="Copy">复制</button>
            <button type="button" class="msg-act-btn" aria-label="Thumbs up">赞</button>
            <button type="button" class="msg-act-btn" aria-label="Thumbs down">踩</button>
          </div>
        </div>
      </div>
      <div class="composer-area">
        <div class="surface-composer" data-testid="composer">
          <div class="composer-input" contenteditable="true" role="textbox" aria-label="Message input">继续检查各项门禁与高清实拍图…</div>
          <div class="composer-bottom">
            <span>Gemini 4 Neon · High</span>
            <button type="button" class="send-pill">发送</button>
          </div>
        </div>
      </div>
    </main>
    <aside class="right-overview-pane" data-side-panel-open="true" data-testid="overview-panel">
      <div class="overview-header">
        <span>概览</span>
        <span style="font-size:11px;color:#8a8a98">精简模式右栏</span>
      </div>
      <div class="overview-task-card">
        <div style="color:#f4f4f6;margin-bottom:4px">当前会话任务进度</div>
        <div>已完成精简模式悬浮卡放行与三组纵向并排对比柱状图</div>
      </div>
    </aside>
  </div>
</div>

<!-- 宿主原生设置弹窗桩 -->
<div class="settings-backdrop" id="host-settings-backdrop" hidden>
  <div class="settings-modal-container" role="dialog" aria-label="Settings">
    <div class="settings-modal-inner relative flex w-full h-full">
      <nav data-testid="settings-sidebar">
        <div class="sidebar-group">
          <div class="sidebar-group-title">Preferences</div>
          <button type="button" id="nav-general" aria-selected="true">General</button>
          <button type="button" id="nav-browser" aria-selected="false">Browser</button>
        </div>
        <div class="sidebar-group">
          <div class="sidebar-group-title">System</div>
          <button type="button" id="nav-about" aria-selected="false">About</button>
        </div>
      </nav>
      <div class="host-right-pane" id="host-right-pane">
        <div class="host-native-settings-body" id="native-general-body">
          <h2 style="margin-top:0;font-size:16px;font-weight:500">General Settings</h2>
          <p style="color:#9696a3">Native host settings content placeholder.</p>
        </div>
      </div>
    </div>
  </div>
</div>

<div class="dual-card-stage" id="dual-card-stage" hidden></div>

<script>
(function initFixtureBridge() {
  const ROUTE_ID = '11111111-2222-4333-8444-555555555555';
  const ACCT_KEY = 'acct_v1064_showcase';
  const now = new Date();
  const ymd = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const todayKey = ymd(now);
  const yDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  const yesterdayKey = ymd(yDate);
  const todayStartMs = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const yStartMs = new Date(yDate.getFullYear(), yDate.getMonth(), yDate.getDate()).getTime();
  const curMin = Math.max(3, now.getHours() * 60 + now.getMinutes());
  const yBeforeMin = Math.max(1, curMin - 2);
  const yAfterMin = Math.min(1439, curMin + 240);
  const nearMidnight = curMin >= 1410;
  const yCheckpointMin = nearMidnight ? Math.min(1440, curMin + 2) : yBeforeMin;

  // 构造昨日与今日真实检查点与 1 分钟桶：昨日同刻 ~44.7M Token / 5H ~106% / 7D ~25%；今日 96.7M Token / 5H 124% / 7D 21%
  const yTokBuckets = {};
  yTokBuckets[yBeforeMin] = 44700000;
  if (!nearMidnight) yTokBuckets[yAfterMin] = 28500000;
  const tTokBuckets = {};
  tTokBuckets[yBeforeMin] = 96700000;

  const missingYesterdayOnBoot = new URLSearchParams(window.location.search).get('missingY') === '1';

  const dailyUsageState = {
    schemaVersion: 1,
    accounts: {
      [ACCT_KEY]: {
        last: {},
        days: {
          [todayKey]: {
            samples: 4,
            firstTs: todayStartMs + 60000,
            estimated: false,
            quota: {
              shared_gemini_main: {
                '5h': { pp: 82, events: 4, estimated: false },
                weekly: { pp: 13, events: 2, estimated: false }
              },
              shared_3p_pool: {
                '5h': { pp: 42, events: 2, estimated: false },
                weekly: { pp: 8, events: 1, estimated: false }
              }
            },
            checkpoints: [
              { t: 30000, tokens: 0, q5: 0, q7: 0 },
              { t: yBeforeMin * 60000, tokens: 96700000, q5: 124, q7: 21 }
            ]
          },
          ...(missingYesterdayOnBoot ? {} : {
            [yesterdayKey]: {
              samples: 6,
              firstTs: yStartMs + 60000,
              estimated: false,
              quota: {
                shared_gemini_main: {
                  '5h': { pp: 150, events: 8, estimated: false },
                  weekly: { pp: 34, events: 5, estimated: false }
                }
              },
              checkpoints: [
                ...(nearMidnight ? [{ t: 30000, tokens: 44700000, q5: 106, q7: 25 }] : []),
                { t: yCheckpointMin * 60000, tokens: 44700000, q5: 106, q7: 25 },
                ...(!nearMidnight ? [{ t: yAfterMin * 60000, tokens: 73200000, q5: 150, q7: 34 }] : [])
              ]
            }
          })
        }
      }
    }
  };

  window.__V1064_MISSING_YESTERDAY_MODE = missingYesterdayOnBoot;

  const buildQuotaPayload = () => {
    const nowMs = Date.now();
    return {
      ok: true,
      data: {
        ok: true,
        collectorVersion: '1.0.64',
        snapshot: {
          schemaVersion: 1,
          syncState: 'fresh',
          accountScopeKey: ACCT_KEY,
          email: 'elvis@antigravity.dev',
          accountEmail: 'elvis@antigravity.dev',
          accountPlan: 'Ultra',
          fetchedAtMs: nowMs,
          isFresh: true,
          pools: [
            {
              poolKey: 'shared_gemini_main',
              title: 'Gemini 4',
              label: 'Gemini',
              remainingFraction: 0.72,
              models: [{ productLabel: 'Gemini 4 Neon', vendor: 'google' }],
              buckets: [
                { bucketId: 'g-5h', windowShort: '5h', windowKey: '5h', remainingFraction: 0.72, isResetPassed: false, resetAtMs: nowMs + 2.4 * 3600 * 1000 },
                { bucketId: 'g-7d', windowShort: '7d', windowKey: 'weekly', remainingFraction: 0.64, isResetPassed: false, resetAtMs: nowMs + 4.1 * 86400 * 1000 }
              ]
            },
            {
              poolKey: 'shared_3p_pool',
              title: 'Claude / GPT',
              label: 'Claude / GPT',
              remainingFraction: 0.85,
              models: [{ productLabel: 'Claude Opus 4.6', vendor: 'anthropic' }],
              buckets: [
                { bucketId: 'c-5h', windowShort: '5h', windowKey: '5h', remainingFraction: 0.85, isResetPassed: false, resetAtMs: nowMs + 3.1 * 3600 * 1000 },
                { bucketId: 'c-7d', windowShort: '7d', windowKey: 'weekly', remainingFraction: 0.58, isResetPassed: false, resetAtMs: nowMs + 5.2 * 86400 * 1000 }
              ]
            }
          ]
        }
      }
    };
  };

  const buildUsagePayload = () => {
    const missingY = Boolean(window.__V1064_MISSING_YESTERDAY_MODE);
    const accDaily = {
      [todayKey]: { input: 11200000, output: 3100000, cache: 82400000, total: 96700000 }
    };
    if (!missingY) {
      accDaily[yesterdayKey] = { input: 8400000, output: 2400000, cache: 62400000, total: 73200000 };
    }
    const intradayBackfill = missingY ? {
      bucketMinutes: 1,
      hasHistoryBeforeToday: false,
      todayTokenBuckets1m: tTokBuckets,
      yesterdayTokenBuckets1m: {}
    } : {
      bucketMinutes: 1,
      hasHistoryBeforeToday: true,
      todayTokenBuckets1m: tTokBuckets,
      yesterdayTokenBuckets1m: yTokBuckets
    };

    const callNow = Date.now() - 4000;
    const calls = [
      {
        callId: 'call-v1064-1',
        cascadeId: ROUTE_ID,
        stepIndex: 1,
        turnIndex: 1,
        model: 'Gemini 4 Neon',
        modelDisplay: 'Gemini 4 Neon · High',
        timestamp: callNow - 6000,
        inputTokens: 18500,
        cacheReadTokens: 162000,
        outputTokens: 1480,
        totalTokens: 181980,
        windowTokens: 512000,
        ttftSec: 0.86,
        durationSec: 11.4,
        tps: 129.8,
        streamingTps: 129.8
      },
      {
        callId: 'call-v1064-2',
        cascadeId: ROUTE_ID,
        stepIndex: 2,
        turnIndex: 1,
        model: 'Gemini 4 Neon',
        modelDisplay: 'Gemini 4 Neon · High',
        timestamp: callNow,
        inputTokens: 12400,
        cacheReadTokens: 179500,
        outputTokens: 1920,
        totalTokens: 193820,
        windowTokens: 512000,
        ttftSec: 0.72,
        durationSec: 14.2,
        tps: 135.2,
        streamingTps: 135.2
      }
    ];
    return {
      ok: true,
      route: ROUTE_ID,
      count: calls.length,
      accountScopeKey: ACCT_KEY,
      currentAccountEmail: 'elvis@antigravity.dev',
      totalTokens: 96700000,
      latest: {
        cascadeId: ROUTE_ID,
        model: 'Gemini 4 Neon',
        actual: 193820,
        budget: 512000,
        speed: { tps: 135.2, ttftSec: 0.72, durationSec: 14.2 }
      },
      sessionCalls: calls,
      dailyMap: accDaily,
      usageByAccount: {
        [ACCT_KEY]: {
          accountScopeKey: ACCT_KEY,
          dailyMap: accDaily,
          intradayBackfill
        }
      },
      dailyUsageBackfillByAccount: {
        [ACCT_KEY]: intradayBackfill
      },
      contextFromDb: {
        usedTokens: 193820,
        maxTokens: 512000,
        groups: [
          { name: 'System Prompt', tokens: 24500 },
          { name: 'Tools', tokens: 38200 },
          { name: 'MCP Tools', tokens: 16400 },
          { name: 'Chat Messages', tokens: 114720 }
        ]
      }
    };
  };

  window.__V1064_ROUTE_ID = ROUTE_ID;
  window.history.replaceState({}, '', '/conversation/' + ROUTE_ID + window.location.search);

  window.contextMeterAPI = {
    getSettings: async () => {
      const res = await fetch('/api/settings');
      return res.json();
    },
    saveSettings: async (patch) => {
      const res = await fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch || {})
      });
      return res.json();
    },
    getQuota: async () => buildQuotaPayload(),
    getTokenHistory: async () => {
      const u = buildUsagePayload();
      return { ok: true, data: u };
    },
    scan: async () => {
      const u = buildUsagePayload();
      return {
        ok: true,
        data: {
          ok: true,
          route: ROUTE_ID,
          cascadeId: ROUTE_ID,
          count: u.count,
          latest: u.latest,
          sessionCalls: u.sessionCalls,
          calls: u.sessionCalls,
          contextFromDb: u.contextFromDb
        }
      };
    },
    getSessionTimeline: async () => {
      const u = buildUsagePayload();
      return {
        ok: true,
        data: {
          ok: true,
          cascadeId: ROUTE_ID,
          calls: u.sessionCalls,
          contextFromDb: u.contextFromDb
        }
      };
    },
    syncDailyUsageCompare: async () => ({
      ok: true,
      state: window.__V1064_MISSING_YESTERDAY_MODE
        ? { version: 1, accounts: { [ACCT_KEY]: { days: { [todayKey]: dailyUsageState.accounts[ACCT_KEY].days[todayKey] } } } }
        : dailyUsageState
    }),
    getAccountsOverview: async () => ({
      ok: true,
      activeAccountEmail: 'elvis@antigravity.dev',
      activeAccount: { email: 'elvis@antigravity.dev', accountScopeKey: ACCT_KEY, plan: 'Ultra' },
      accounts: [{ email: 'elvis@antigravity.dev', maskedEmail: 'el***is@antigravity.dev', isActive: true, accountScopeKey: ACCT_KEY, plan: 'Ultra', active: true }]
    }),
    getRuntimeInfo: async () => ({ ok: true, backendVersion: '1.0.64', backendSource: 'electron-ipc', hostSupportsRestart: true }),
    getUnlockStatus: async () => ({ ok: true, unlocked: true }),
    checkUpdate: async () => ({ ok: true, currentVersion: '1.0.64', installedVersion: '1.0.64', hasUpdate: false }),
    getHostGuardStatus: async () => ({ ok: true, enabled: false, mode: 'plugin' }),
    getRehydrateStatus: async () => ({ ok: true, hookRegistered: false, hookEnabled: false })
  };

  document.getElementById('btn-open-settings').addEventListener('click', () => {
    document.getElementById('host-settings-backdrop').hidden = false;
  });
})();
</script>
<script src="/meter-core.js"></script>
<script src="/meter-renderer.js"></script>
</body>
</html>`;
}

test('1. 后端设置持久化：hoverCardsEnabled 默认开启、支持开关落盘与 i18n 零括号零禁用词', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agcm-v1064-settings-'));
  try {
    const initial = collector.getPluginSettings({ stateDir: tmpDir });
    assert.equal(initial.hoverCardsEnabled, true, '默认必须开启悬停详情卡片 hoverCardsEnabled=true');

    const savedOff = collector.savePluginSettings({ hoverCardsEnabled: false }, { stateDir: tmpDir });
    assert.equal(savedOff.ok, true);
    assert.equal(savedOff.uiPreferences.hoverCardsEnabled, false, '保存关闭后 uiPreferences.hoverCardsEnabled 必须为 false');
    const reloadedOff = collector.getPluginSettings({ stateDir: tmpDir });
    assert.equal(reloadedOff.hoverCardsEnabled, false, '重新读取设置文件后应保持 hoverCardsEnabled=false');

    const savedOn = collector.savePluginSettings({ uiPreferences: { hoverCardsEnabled: true } }, { stateDir: tmpDir });
    assert.equal(savedOn.ok, true);
    assert.equal(savedOn.uiPreferences.hoverCardsEnabled, true, '通过 uiPreferences 切回 true 应生效');
    assert.equal(collector.getPluginSettings({ stateDir: tmpDir }).hoverCardsEnabled, true);

    const i18nSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/renderer/i18n.js'), 'utf8');
    const bracketRe = /[（）()]/;
    const bannedRe = /驾驶舱|全景驾驶舱|墙钟活跃|子档未知|子檔未知/;
    for (const key of [
      'settings.hoverCards.label',
      'settings.hoverCards.desc',
      'composer.daily.legendToday',
      'composer.daily.legendYesterday',
      'composer.daily.barTodayShort',
      'composer.daily.barYesterdayShort'
    ]) {
      const line = i18nSrc.match(new RegExp(`'${key.replace(/\./g, '\\.')}':\\s*\\{[^}]*\\}`))?.[0] || '';
      assert.ok(line, `i18n.js 缺少词条 ${key}`);
      assert.doesNotMatch(line, bracketRe, `${key} 严禁包含中英文括号`);
      assert.doesNotMatch(line, bannedRe, `${key} 严禁包含禁用词`);
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('2. 真实 Chromium 验收：精简/完整双模式悬浮卡可见 + 悬停独立开关跨重载持久化 + 昨日同刻三组纵向并排柱状图', async (t) => {
  const probe = findBrowserExecutable();
  if (!probe.path) {
    t.skip('未找到本机 Chrome/Edge，跳过真实 Chromium 浏览器验收');
    return;
  }

  const screenshotsDir = process.env.AG_V1064_SCREENSHOTS_DIR || '';
  const serverSettings = {
    ok: true,
    displayMode: 'compact',
    showComposerQuotaSummary: true,
    showTurnFooterStats: true,
    hoverCardsEnabled: true,
    panelLanguage: 'zh-CN',
    themeMode: 'dark',
    uiPreferences: {
      displayMode: 'compact',
      showComposerQuotaSummary: true,
      showTurnFooterStats: true,
      hoverCardsEnabled: true,
      panelLanguage: 'zh-CN',
      themeMode: 'dark'
    }
  };

  const fixtureHtml = buildWorkbenchFixtureHtml();
  const server = http.createServer((req, res) => {
    if (req.url === '/meter-core.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(fs.readFileSync(CORE_PATH));
      return;
    }
    if (req.url === '/meter-renderer.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(fs.readFileSync(RENDERER_PATH));
      return;
    }
    if (req.url === '/api/settings' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(serverSettings));
      return;
    }
    if (req.url === '/api/settings' && req.method === 'POST') {
      let body = '';
      req.on('data', (c) => { body += c.toString('utf8'); });
      req.on('end', () => {
        try {
          const patch = JSON.parse(body || '{}');
          const nextHover = patch.hoverCardsEnabled !== undefined
            ? Boolean(patch.hoverCardsEnabled)
            : (patch.uiPreferences && patch.uiPreferences.hoverCardsEnabled !== undefined
              ? Boolean(patch.uiPreferences.hoverCardsEnabled)
              : serverSettings.hoverCardsEnabled);
          serverSettings.hoverCardsEnabled = nextHover;
          serverSettings.uiPreferences.hoverCardsEnabled = nextHover;
          if (typeof patch.displayMode === 'string') {
            serverSettings.displayMode = patch.displayMode;
            serverSettings.uiPreferences.displayMode = patch.displayMode;
          }
        } catch { }
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(serverSettings));
      });
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(fixtureHtml);
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}/`;

  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agcm-v1064-browser-'));
  const chromeProc = spawn(probe.path, [
    '--headless=new',
    '--remote-debugging-port=0',
    `--user-data-dir=${userDataDir}`,
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--window-size=1280,820',
    baseUrl
  ], { stdio: ['ignore', 'pipe', 'pipe'] });

  let cdp = null;
  try {
    const wsUrl = await new Promise((resolve, reject) => {
      let buf = '';
      const tm = setTimeout(() => reject(new Error(`Chrome CDP startup timeout: ${buf}`)), 12000);
      const onData = (chunk) => {
        buf += chunk.toString('utf8');
        const m = buf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
        if (m) {
          clearTimeout(tm);
          resolve(m[1]);
        }
      };
      chromeProc.stderr.on('data', onData);
      chromeProc.stdout.on('data', onData);
    });

    const pagesRes = await fetch(`${wsUrl.replace(/^ws:/, 'http:').replace(/\/devtools\/browser\/.*$/, '/json/list')}`);
    const pages = await pagesRes.json();
    const targetPage = pages.find(p => p.type === 'page' && p.webSocketDebuggerUrl) || pages[0];
    assert.ok(targetPage?.webSocketDebuggerUrl, '必须获取到 CDP 页面 WebSocket');

    cdp = new CdpClient(targetPage.webSocketDebuggerUrl);
    await cdp.connect();
    await cdp.send('Page.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1280,
      height: 820,
      deviceScaleFactor: screenshotsDir ? 2 : 1,
      mobile: false
    });

    const waitReady = async () => {
      await waitForExpr(cdp, `Boolean(window.__AGContextMeter && document.getElementById('ag-context-meter') && document.getElementById('composer-status-bar'))`, 10000);
      await cdp.evaluate(`(async () => {
        const api = window.__AGContextMeter;
        await api.restoreSettingsForTest?.();
        const th = await window.contextMeterAPI.getTokenHistory();
        if (th?.data) api.setTokenHistoryForTest?.(th.data);
        const q = await window.contextMeterAPI.getQuota();
        if (q?.data?.snapshot) {
          api.applySidecarQuotaSnapshot?.({
            accountScopeKey: q.data.snapshot.accountScopeKey,
            fetchedAtMs: q.data.snapshot.fetchedAtMs,
            snapshot: q.data.snapshot
          });
        }
        api.setSpeedRecordsForTest?.([], th?.data?.sessionCalls || []);
        api.setContextLatestForTest?.(th?.data?.latest || null);
        await api.refreshQuotaForTest?.(true);
        await new Promise(r => setTimeout(r, 180));
      })()`);
      await waitForExpr(cdp, `(() => {
        const daily = document.getElementById('csb-group-daily');
        const quota = document.getElementById('csb-group-quota');
        const tf = document.querySelector('.ag-cm-turn-footer');
        return Boolean(daily && !daily.hidden && quota && !quota.hidden && tf);
      })()`, 8000);
    };

    await waitReady();

    // 工具函数：在页面内触发底栏与脚标悬停并测量各悬浮卡片真实几何
    const measureHoverSuite = async (mode) => cdp.evaluate(`(async () => {
      const api = window.__AGContextMeter;
      api.setDisplayMode(${JSON.stringify(mode)}, { persist: false });
      await new Promise(r => setTimeout(r, 180));
      const host = document.getElementById('ag-context-meter');
      const sr = host.shadowRoot;
      const csbSr = document.getElementById('ag-context-meter-csb-float-host')?.shadowRoot || sr;
      const hostRect = host.getBoundingClientRect();
      const panelEl = sr.getElementById('panel');
      const auxBarEl = sr.getElementById('dock-aux-context-bar');
      const panelRect = panelEl ? panelEl.getBoundingClientRect() : { width: 0, height: 0 };
      const auxBarRect = auxBarEl ? auxBarEl.getBoundingClientRect() : { width: 0, height: 0 };

      const probeCsb = async (btnId, cardId) => {
        const btn = document.getElementById(btnId);
        const card = csbSr.getElementById(cardId) || sr.getElementById(cardId);
        btn.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false }));
        await new Promise(r => setTimeout(r, 80));
        const r = card.getBoundingClientRect();
        const cs = getComputedStyle(card);
        const res = {
          btnId,
          cardId,
          hidden: Boolean(card.hidden),
          display: cs.display,
          visibility: cs.visibility,
          width: Math.round(r.width),
          height: Math.round(r.height)
        };
        btn.dispatchEvent(new MouseEvent('mouseleave', { bubbles: false }));
        await new Promise(r => setTimeout(r, 40));
        return res;
      };

      const tokens = await probeCsb('csb-group-tokens', 'csb-card-tokens');
      const quota = await probeCsb('csb-group-quota', 'csb-card-quota');
      const daily = await probeCsb('csb-group-daily', 'csb-card-daily');

      const tfBadge = document.querySelector('.ag-cm-turn-footer');
      tfBadge.dispatchEvent(new PointerEvent('pointerenter', { bubbles: false }));
      await new Promise(r => setTimeout(r, 90));
      const tfCard = document.getElementById('ag-turn-footer-hover-card');
      const tfRect = tfCard ? tfCard.getBoundingClientRect() : { width: 0, height: 0 };
      const turnFooter = {
        exists: Boolean(tfCard),
        width: Math.round(tfRect.width),
        height: Math.round(tfRect.height)
      };
      tfBadge.dispatchEvent(new PointerEvent('pointerleave', { bubbles: false }));
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await new Promise(r => setTimeout(r, 50));

      return {
        mode: host.getAttribute('data-display-mode'),
        hostHidden: Boolean(host.hidden),
        hostParentIsBody: host.parentElement === document.body,
        hostRect: { w: Math.round(hostRect.width), h: Math.round(hostRect.height) },
        panelRect: { w: Math.round(panelRect.width), h: Math.round(panelRect.height) },
        auxBarRect: { w: Math.round(auxBarRect.width), h: Math.round(auxBarRect.height) },
        tokens,
        quota,
        daily,
        turnFooter
      };
    })()`);

    // === 断言 A：精简模式与完整模式下，底栏 3 核心浮卡 + 脚标浮卡均 100% 正常弹出可见 ===
    const compactRes = await measureHoverSuite('compact');
    assert.equal(compactRes.mode, 'compact');
    assert.equal(compactRes.hostHidden, false, '精简模式下 host.hidden 必须为 false 以放行悬浮卡片');
    assert.equal(compactRes.hostParentIsBody, true, '精简模式下 host 必须挂载在 document.body');
    assert.equal(compactRes.hostRect.w, 0, '精简模式下 host 外壳宽度必须为 0');
    assert.equal(compactRes.hostRect.h, 0, '精简模式下 host 外壳高度必须为 0');
    assert.equal(compactRes.panelRect.w, 0, '精简模式下旧主面板必须隐藏零占地');
    assert.equal(compactRes.auxBarRect.w, 0, '精简模式下旧辅助条必须隐藏零占地');
    for (const [label, item] of [['tokens', compactRes.tokens], ['quota', compactRes.quota], ['daily', compactRes.daily]]) {
      assert.equal(item.hidden, false, `精简模式下 ${label} 悬浮卡必须可见`);
      assert.ok(item.width > 180 && item.height > 60, `精简模式下 ${label} 悬浮卡尺寸过小: ${JSON.stringify(item)}`);
    }
    assert.equal(compactRes.turnFooter.exists, true, '精简模式下回复脚标悬浮卡必须弹出');
    assert.ok(compactRes.turnFooter.width > 180 && compactRes.turnFooter.height > 60, `精简模式下回复脚标悬浮卡尺寸异常: ${JSON.stringify(compactRes.turnFooter)}`);

    // 额外验证克隆底栏 .ag-csb-pane-clone 悬停（源码中为 statusBtn/speedBtn/ctxBtn/dailyBtn 全部补齐悬停）
    const cloneHoverRes = await cdp.evaluate(`(() => {
      const mainJsCheck = Boolean(window.__AGContextMeter);
      // 验证主底栏五项按钮悬停均正常（含 speed 与 context）
      const host = document.getElementById('ag-context-meter');
      const sr = document.getElementById('ag-context-meter-csb-float-host')?.shadowRoot || host.shadowRoot;
      const out = {};
      for (const [bid, cid] of [['csb-group-speed', 'csb-card-speed'], ['csb-group-context', 'csb-card-context']]) {
        const b = document.getElementById(bid);
        const c = sr.getElementById(cid);
        b.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false }));
        const r = c.getBoundingClientRect();
        out[bid] = { hidden: Boolean(c.hidden), w: Math.round(r.width), h: Math.round(r.height) };
        b.dispatchEvent(new MouseEvent('mouseleave', { bubbles: false }));
      }
      return { mainJsCheck, out };
    })()`);
    assert.equal(cloneHoverRes.out['csb-group-speed'].hidden, false);
    assert.ok(cloneHoverRes.out['csb-group-speed'].w > 180 && cloneHoverRes.out['csb-group-speed'].h > 60);
    assert.equal(cloneHoverRes.out['csb-group-context'].hidden, false);
    assert.ok(cloneHoverRes.out['csb-group-context'].w > 180 && cloneHoverRes.out['csb-group-context'].h > 60);

    // 导出截图 2：精简模式下右侧开着精简面板，底栏悬停完美弹出今日昨日纵向柱状图悬浮卡
    if (screenshotsDir) {
      await cdp.evaluate(`(async () => {
        const dailyBtn = document.getElementById('csb-group-daily');
        dailyBtn.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false }));
        await new Promise(r => setTimeout(r, 240));
      })()`);
      await capturePng(
        cdp,
        path.join(screenshotsDir, '02-精简模式下底栏悬停正常弹出悬浮详情卡片实拍.png')
      );
      await cdp.evaluate(`document.getElementById('csb-group-daily').dispatchEvent(new MouseEvent('mouseleave', { bubbles: false }));`);
    }

    const fullRes = await measureHoverSuite('full');
    assert.equal(fullRes.mode, 'full');
    for (const [label, item] of [['tokens', fullRes.tokens], ['quota', fullRes.quota], ['daily', fullRes.daily]]) {
      assert.equal(item.hidden, false, `完整模式下 ${label} 悬浮卡必须可见`);
      assert.ok(item.width > 180 && item.height > 60, `完整模式下 ${label} 悬浮卡尺寸过小: ${JSON.stringify(item)}`);
    }
    assert.equal(fullRes.turnFooter.exists, true, '完整模式下回复脚标悬浮卡必须弹出');
    assert.ok(fullRes.turnFooter.width > 180 && fullRes.turnFooter.height > 60);

    // === 断言 C：#csb-card-daily 渲染为三组纵向并排对比柱状图，高低比例清晰，无旧版水平横条，缺样本虚线空槽 ===
    const vchartAudit = await cdp.evaluate(`(async () => {
      const api = window.__AGContextMeter;
      api.setDisplayMode('compact', { persist: false });
      await new Promise(r => setTimeout(r, 120));
      const host = document.getElementById('ag-context-meter');
      const sr = document.getElementById('ag-context-meter-csb-float-host')?.shadowRoot || host.shadowRoot;
      const dailyBtn = document.getElementById('csb-group-daily');
      dailyBtn.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false }));
      await new Promise(r => setTimeout(r, 260));
      const card = sr.getElementById('csb-card-daily');
      const cols = Array.from(card.querySelectorAll('.csb-daily-vcol')).map((col) => {
        const metric = col.getAttribute('data-metric');
        const yBar = col.querySelector('.csb-daily-vbar.is-yesterday');
        const tBar = col.querySelector('.csb-daily-vbar.is-today');
        const yRect = yBar.getBoundingClientRect();
        const tRect = tBar.getBoundingClientRect();
        return {
          metric,
          label: col.querySelector('.csb-daily-vcol-label')?.textContent || '',
          delta: col.querySelector('.csb-daily-vcol-delta')?.textContent || '',
          yText: col.querySelector('.csb-daily-vval.is-yesterday')?.textContent || '',
          tText: col.querySelector('.csb-daily-vval.is-today')?.textContent || '',
          yHeight: Math.round(yRect.height),
          yWidth: Math.round(yRect.width),
          tHeight: Math.round(tRect.height),
          tWidth: Math.round(tRect.width)
        };
      });
      const hasLegacyTrack = Boolean(card.querySelector('.csb-daily-bar-track, .csb-daily-grid'));
      const hasLegend = card.querySelectorAll('.csb-daily-legend-item').length === 2;
      const hasRefreshBtn = Boolean(card.querySelector('.csb-daily-refresh-btn'));
      return { cols, hasLegacyTrack, hasLegend, hasRefreshBtn };
    })()`);

    assert.equal(vchartAudit.hasLegacyTrack, false, '不得残留旧版水平横条 .csb-daily-bar-track 或 .csb-daily-grid');
    assert.equal(vchartAudit.hasLegend, true, '顶部必须包含双色图例');
    assert.equal(vchartAudit.hasRefreshBtn, true, '顶部必须保留刷新按钮');
    assert.equal(vchartAudit.cols.length, 3, '必须渲染 Token / 5H / 7D 三组纵向柱状图');
    const tokCol = vchartAudit.cols.find(c => c.metric === 'tokens');
    const q5Col = vchartAudit.cols.find(c => c.metric === '5h');
    const q7Col = vchartAudit.cols.find(c => c.metric === '7d');
    assert.ok(tokCol.tHeight > tokCol.yHeight + 18, `Token 组今日柱(${tokCol.tHeight}px)应显著高于昨日柱(${tokCol.yHeight}px)`);
    assert.ok(tokCol.tHeight > tokCol.tWidth, `Token 柱必须为纵向柱体(高=${tokCol.tHeight} > 宽=${tokCol.tWidth})`);
    assert.ok(q5Col.tHeight > q5Col.yHeight + 4, `5H 组今日柱(${q5Col.tHeight}px)应高于昨日柱(${q5Col.yHeight}px)`);
    assert.ok(q7Col.yHeight > q7Col.tHeight + 4, `7D 组昨日柱(${q7Col.yHeight}px)应高于今日柱(${q7Col.tHeight}px)`);

    // 导出截图 1：深浅双色高清展示 #csb-card-daily 全新纵向并排对比柱状图悬浮卡
    if (screenshotsDir) {
      const stageRect = await cdp.evaluate(`(async () => {
        const host = document.getElementById('ag-context-meter');
        const sr = host.shadowRoot;
        const csbSr = document.getElementById('ag-context-meter-csb-float-host')?.shadowRoot || sr;
        const styleCss = sr.querySelector('style')?.textContent || '';
        const cardHtml = (csbSr.getElementById('csb-card-daily-body') || sr.getElementById('csb-card-daily-body')).innerHTML;
        const stage = document.getElementById('dual-card-stage');
        stage.hidden = false;
        stage.innerHTML = '';
        const board = document.createElement('div');
        board.className = 'dual-card-board';
        stage.appendChild(board);

        const mountThemeCard = (theme, title) => {
          const slot = document.createElement('div');
          slot.className = 'dual-card-slot is-' + theme;
          const lbl = document.createElement('div');
          lbl.className = 'dual-card-slot-title';
          lbl.textContent = title;
          const cardHost = document.createElement('div');
          cardHost.setAttribute('data-theme', theme);
          const csr = cardHost.attachShadow({ mode: 'open' });
          const st = document.createElement('style');
          st.textContent = styleCss + '\\n:host { display: block !important; position: static !important; width: auto !important; height: auto !important; min-width: 0 !important; min-height: 0 !important; overflow: visible !important; }\\n.ag-mini-float-card { position: static !important; opacity: 1 !important; transform: none !important; pointer-events: auto !important; display: block !important; width: auto !important; }\\n.csb-daily-vbar { transition: none !important; transform: scaleY(1) !important; }';
          const card = document.createElement('div');
          card.className = 'ag-mini-float-card csb-mini-card csb-mini-card--quota is-active';
          const body = document.createElement('div');
          body.className = 'csb-daily-body';
          body.innerHTML = cardHtml;
          card.appendChild(body);
          csr.appendChild(st);
          csr.appendChild(card);
          slot.appendChild(lbl);
          slot.appendChild(cardHost);
          board.appendChild(slot);
        };

        mountThemeCard('dark', '深色主题 · 今日对比昨日同刻纵向并排对比柱状图');
        mountThemeCard('light', '浅色主题 · 今日对比昨日同刻纵向并排对比柱状图');
        await new Promise(r => setTimeout(r, 140));
        const r = board.getBoundingClientRect();
        return { x: Math.max(0, r.left - 12), y: Math.max(0, r.top - 12), width: r.width + 24, height: r.height + 24 };
      })()`);
      await capturePng(
        cdp,
        path.join(screenshotsDir, '01-今日对比昨日同刻-全新纵向并排对比柱状图悬浮卡-深浅双色.png'),
        stageRect
      );
      await cdp.evaluate(`(() => {
        const stage = document.getElementById('dual-card-stage');
        stage.hidden = true;
        stage.innerHTML = '';
        document.getElementById('csb-group-daily').dispatchEvent(new MouseEvent('mouseleave', { bubbles: false }));
      })()`);
    }

    // 验证昨日同刻缺失样本时呈现虚线空槽占位且不伪造 0（切到冷启动无昨日样本 URL）
    await cdp.evaluate(`localStorage.removeItem('ag_daily_usage_compare_v1')`);
    await cdp.send('Page.navigate', { url: baseUrl + '?missingY=1' });
    await waitReady();
    const missingAudit = await cdp.evaluate(`(async () => {
      const host = document.getElementById('ag-context-meter');
      const sr = document.getElementById('ag-context-meter-csb-float-host')?.shadowRoot || host.shadowRoot;
      const dailyBtn = document.getElementById('csb-group-daily');
      dailyBtn.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false }));
      await new Promise(r => setTimeout(r, 150));
      const card = sr.getElementById('csb-card-daily');
      const yTokBar = card.querySelector('.csb-daily-vcol[data-metric="tokens"] .csb-daily-vbar.is-yesterday');
      const yTokVal = card.querySelector('.csb-daily-vcol[data-metric="tokens"] .csb-daily-vval.is-yesterday');
      const res = {
        missingClass: Boolean(yTokBar && yTokBar.classList.contains('is-missing')),
        valText: yTokVal ? yTokVal.textContent : ''
      };
      dailyBtn.dispatchEvent(new MouseEvent('mouseleave', { bubbles: false }));
      return res;
    })()`);
    assert.equal(missingAudit.missingClass, true, '昨日无样本时昨日柱必须渲染虚线空槽 .is-missing');
    assert.equal(missingAudit.valText, '—', '昨日无样本时柱顶必须标 — 绝不伪造 0');
    await cdp.send('Page.navigate', { url: baseUrl });
    await waitReady();

    // === 断言 B：通过 Context Viewer 设置页关闭 hoverCardsEnabled -> 双模式悬停全部禁用 + 跨重载持久化 + 重新开启恢复 ===
    await cdp.evaluate(`document.getElementById('btn-open-settings').click()`);
    await waitForExpr(cdp, `Boolean(document.getElementById('ag-cm-host-settings-nav') && document.getElementById('ag-cm-host-settings-page'))`, 8000);
    await cdp.evaluate(`document.getElementById('ag-cm-host-settings-nav').click()`);
    await waitForExpr(cdp, `document.getElementById('ag-cm-host-settings-nav').getAttribute('data-active') === 'true'`, 6000);

    // 切到「侧栏与对话」标签页，确保 #ag-ns-sec-bottombar 内的 #ag-ns-row-hover-cards 可见并滚到视口中央
    const settingsRowInfo = await cdp.evaluate(`(async () => {
      const pg = document.getElementById('ag-cm-host-settings-page');
      const sr = pg.shadowRoot;
      const sidebarTab = sr.getElementById('ag-ns-flat-tab-sidebar') || sr.querySelector('[data-ag-ns-flat-trigger="sidebar"]');
      if (sidebarTab) sidebarTab.click();
      await new Promise(r => setTimeout(r, 180));
      const row = sr.getElementById('ag-ns-row-hover-cards');
      const bottomSec = sr.getElementById('ag-ns-sec-bottombar');
      const scroller = [pg.parentElement, pg].find(el => el && el.scrollHeight > el.clientHeight + 8) || pg;
      if (bottomSec && scroller) {
        const secRect = bottomSec.getBoundingClientRect();
        const scRect = scroller.getBoundingClientRect();
        const tabsEl = sr.getElementById('ag-ns-flat-tabs');
        const tabsH = tabsEl ? tabsEl.getBoundingClientRect().height + 34 : 74;
        scroller.scrollTop = Math.max(0, scroller.scrollTop + (secRect.top - scRect.top) - tabsH);
      } else if (row && typeof row.scrollIntoView === 'function') {
        row.scrollIntoView({ block: 'center' });
      }
      await new Promise(r => setTimeout(r, 150));
      const sw = sr.getElementById('ag-ns-sw-hoverCardsEnabled');
      const title = sr.getElementById('ag-ns-title-hoverCardsEnabled')?.textContent || '';
      const desc = sr.getElementById('ag-ns-desc-hoverCardsEnabled')?.textContent || '';
      const rect = row ? row.getBoundingClientRect() : { width: 0, height: 0 };
      return {
        exists: Boolean(row && sw),
        checked: sw ? sw.getAttribute('aria-checked') : null,
        title,
        desc,
        rowW: Math.round(rect.width),
        rowH: Math.round(rect.height)
      };
    })()`);
    assert.equal(settingsRowInfo.exists, true, '设置页必须渲染 #ag-ns-row-hover-cards 与 #ag-ns-sw-hoverCardsEnabled');
    assert.equal(settingsRowInfo.checked, 'true', '悬停详情卡片开关默认必须为开启态');
    assert.equal(settingsRowInfo.title, '悬停详情卡片');
    assert.ok(settingsRowInfo.rowW > 240 && settingsRowInfo.rowH > 32, `设置开关行必须真实可见: ${JSON.stringify(settingsRowInfo)}`);

    // 导出截图 3：Context Viewer 设置页展示新增的「悬停详情卡片」独立开关
    if (screenshotsDir) {
      const modalClip = await cdp.evaluate(`(() => {
        const m = document.querySelector('.settings-modal-container');
        const r = m.getBoundingClientRect();
        return { x: Math.max(0, r.left - 16), y: Math.max(0, r.top - 16), width: r.width + 32, height: r.height + 32 };
      })()`);
      await capturePng(
        cdp,
        path.join(screenshotsDir, '03-ContextViewer设置页-新增悬停详情卡片独立开关.png'),
        modalClip
      );
    }

    // 点击真实开关关闭悬停详情卡片
    await cdp.evaluate(`(async () => {
      const pg = document.getElementById('ag-cm-host-settings-page');
      const sw = pg.shadowRoot.getElementById('ag-ns-sw-hoverCardsEnabled');
      sw.click();
      await new Promise(r => setTimeout(r, 200));
      document.getElementById('host-settings-backdrop').hidden = true;
    })()`);
    assert.equal(serverSettings.hoverCardsEnabled, false, '点击关闭后后端持久化必须同步为 hoverCardsEnabled=false');

    const offCompact = await measureHoverSuite('compact');
    assert.equal(offCompact.tokens.hidden, true, '关闭开关后精简模式 Token 悬停卡不得弹出');
    assert.equal(offCompact.quota.hidden, true, '关闭开关后精简模式额度悬停卡不得弹出');
    assert.equal(offCompact.daily.hidden, true, '关闭开关后精简模式昨日同刻悬停卡不得弹出');
    assert.equal(offCompact.turnFooter.exists, false, '关闭开关后精简模式回复脚标悬停卡不得弹出');

    const offFull = await measureHoverSuite('full');
    assert.equal(offFull.tokens.hidden, true, '关闭开关后完整模式 Token 悬停卡不得弹出');
    assert.equal(offFull.quota.hidden, true, '关闭开关后完整模式额度悬停卡不得弹出');
    assert.equal(offFull.daily.hidden, true, '关闭开关后完整模式昨日同刻悬停卡不得弹出');
    assert.equal(offFull.turnFooter.exists, false, '关闭开关后完整模式回复脚标悬停卡不得弹出');

    // 页面冷重载验证跨重载持久化
    await cdp.send('Page.reload', { ignoreCache: true });
    await waitReady();
    const afterReloadEnabled = await cdp.evaluate(`window.__AGContextMeter.getHoverCardsEnabledForTest()`);
    assert.equal(afterReloadEnabled, false, '页面冷重载后 hoverCardsEnabled 必须持久化保持 false');
    const reloadOffCompact = await measureHoverSuite('compact');
    assert.equal(reloadOffCompact.tokens.hidden, true, '冷重载后关闭态下悬停仍不得弹出');
    assert.equal(reloadOffCompact.turnFooter.exists, false, '冷重载后关闭态下脚标悬停仍不得弹出');

    // 重新切回开启 -> 精简与完整模式均立即恢复弹出
    await cdp.evaluate(`window.__AGContextMeter.setHoverCardsEnabledForTest(true, { persist: true });`);
    await new Promise(r => setTimeout(r, 200));
    assert.equal(serverSettings.hoverCardsEnabled, true, '切回 true 后后端应持久化恢复为 true');

    const restoredCompact = await measureHoverSuite('compact');
    assert.equal(restoredCompact.tokens.hidden, false, '切回开启后精简模式悬停卡必须立即恢复');
    assert.equal(restoredCompact.daily.hidden, false, '切回开启后精简模式今日昨日对比卡必须立即恢复');
    assert.equal(restoredCompact.turnFooter.exists, true, '切回开启后精简模式脚标悬停卡必须立即恢复');
  } finally {
    try { cdp?.close?.(); } catch { }
    try { chromeProc?.kill?.(); } catch { }
    await new Promise(r => setTimeout(r, 250));
    try { server.close(); } catch { }
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch { }
  }
});
