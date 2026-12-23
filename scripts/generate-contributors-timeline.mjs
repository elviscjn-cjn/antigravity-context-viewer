#!/usr/bin/env node
/**
 * README 真实已合并外部 PR 贡献者五段式高清横向时间轴生成器
 *
 * 数据源：
 * 1. real-merged-contributors.json（如本地存在）+ 内置基线快照 + 最新外部采用 PR 增补表
 * 2. git log origin/main（交叉扫描外部作者与 Co-authored-by 记录）
 *
 * 输出：
 * - docs/assets/contributors-timeline-s1-dark.svg ~ s5-dark.svg（5 张 920x500 深色大字号分段长卷）
 * - docs/assets/contributors-timeline-s1-light.svg ~ s5-light.svg（5 张 920x500 浅色大字号分段长卷）
 * - docs/assets/contributors-timeline-dark.svg / light.svg（保留更新的整卷兼容 SVG）
 */

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

function resolveFirstExisting(candidates, fallback) {
  for (const p of candidates) {
    if (p && fs.existsSync(p)) return p;
  }
  return fallback;
}

const DEFAULT_JSON_INPUT =
  process.env.ACV_CONTRIBUTORS_JSON ||
  resolveFirstExisting(
    [
      path.join(REPO_ROOT, '.tmp-test', 'real-merged-contributors.json'),
      path.join(REPO_ROOT, '..', '.tmp-test', 'real-merged-contributors.json'),
      path.join(REPO_ROOT, '..', '..', '.tmp-test', 'real-merged-contributors.json'),
      path.join(REPO_ROOT, '..', '..', '..', '.tmp-test', 'real-merged-contributors.json')
    ],
    path.join(REPO_ROOT, '..', '.tmp-test', 'real-merged-contributors.json')
  );

const DEFAULT_AVATAR_CACHE =
  process.env.ACV_AVATAR_CACHE ||
  resolveFirstExisting(
    [
      path.join(REPO_ROOT, '.tmp-test', 'contributors-avatar-cache-v1.json'),
      path.join(REPO_ROOT, '..', '.tmp-test', 'contributors-avatar-cache-v1.json'),
      path.join(REPO_ROOT, '..', '..', '.tmp-test', 'contributors-avatar-cache-v1.json'),
      path.join(REPO_ROOT, '..', '..', '..', '.tmp-test', 'contributors-avatar-cache-v1.json')
    ],
    path.join(REPO_ROOT, '..', '.tmp-test', 'contributors-avatar-cache-v1.json')
  );

const DEFAULT_GIT_SCAN_REPO = process.env.ACV_GIT_SCAN_REPO || REPO_ROOT;
const DEFAULT_OUTPUT_DIR = process.env.ACV_TIMELINE_OUTPUT_DIR || path.join(REPO_ROOT, 'docs', 'assets');
const DEFAULT_REPO_ASSETS_DIR = path.join(REPO_ROOT, 'docs', 'assets');
const REPO_SLUG = 'elviscjn-cjn/antigravity-context-viewer';

export const SEGMENT_WIDTH = 920;
export const SEGMENT_HEIGHT = 500;
export const SEGMENT_AXIS_Y = 258;
export const AMBER_PR_THRESHOLD = 5; // 严格 > 5 个已合并 PR 才使用琥珀金高亮色

// 已知 git 提交作者/邮箱到 GitHub login 的归并表
const GIT_AUTHOR_ALIAS_TO_LOGIN = new Map([
  ['anyu0804', 'anyu0804'],
  ['安钰', 'anyu0804'],
  ['anyu1347532835@outlook.com', 'anyu0804'],
  ['jia131313', 'Jia131313'],
  ['qqxpee', 'Jia131313'],
  ['x1051445024', 'x1051445024'],
  ['azreal2021', 'Azreal2021'],
  ['1791272638@qq.com', 'Azreal2021'],
  ['moiratoki', 'MoiraToki'],
  ['尹盛', 'yinshengphy'],
  ['andrew-liu', 'Andrew-liu'],
  ['1095511864@qq.com', 'Andrew-liu'],
  ['nocoo', 'nocoo'],
  ['lizheng@lizheng.me', 'nocoo'],
  ['nokiy', 'nokiy'],
  ['353488656@qq.com', 'nokiy'],
  ['u1tr0n_lee_ryzen_pc', 'U1tr0n-Lee'],
  ['jamesajamesa@gmail.com', 'U1tr0n-Lee'],
  ['jyp', 'JYPYYy'],
  ['benqiu164370@163.com', 'JYPYYy'],
  ['jypyyy', 'JYPYYy'],
  ['lopution', 'Lopution'],
  ['links', 'huron09280'],
  ['chao09280@qq.com', 'huron09280'],
  ['huron09280', 'huron09280'],
  ['kyrie21z', 'kyrie21z'],
  ['527479352@qq.com', 'kyrie21z'],
  ['startips', 'startips'],
  ['tswatery', 'Tswatery'],
  ['1601244044@qq.com', 'Tswatery'],
  ['kisaragi_mio', 'Kisaragi-Mio-0127'],
  ['xxslimexx@163.com', 'Kisaragi-Mio-0127'],
  ['kisaragi-mio-0127', 'Kisaragi-Mio-0127'],
  ['xiaowei rong', 'feizaodemon'],
  ['feizaodemon', 'feizaodemon'],
  ['yuanyang', 'yuanyang749'],
  ['yuanyang613@163.com', 'yuanyang749'],
  ['yuanyang749', 'yuanyang749'],
  ['mbzmr', 'mbzmr'],
  ['liuhaoze404@163.com', 'mbzmr'],
  ['rikfish163-rgb', 'rikfish163-rgb'],
  ['rikfish163@gmail.com', 'rikfish163-rgb'],
  ['wenbaolu6666-design', 'wenbaolu6666-design'],
  ['gigabytezhang', 'NUTTCHGROUP'],
  ['nuttchgroup', 'NUTTCHGROUP'],
  ['zero', 'XiangYu-BD'],
  ['yuxiang_ds@163.com', 'XiangYu-BD'],
  ['china-ztl', 'china-ztl'],
  ['ofri peretz', 'ofri-peretz'],
  ['ofri95@gmail.com', 'ofri-peretz'],
  ['张旻昊', 'keaihh0325'],
  ['minhao.zhang@k7.cn', 'keaihh0325'],
  ['keaihh0325', 'keaihh0325'],
  ['c30w', 'c30w'],
  ['wjw1874@gmail.com', 'c30w'],
  ['blackwatch927', 'Blackwatch927'],
  ['father', 'EucalyZ'],
  ['norman-w', 'Norman-w'],
  ['mail@norman.wang', 'Norman-w'],
  ['davidfu-dev', 'davidfu-dev'],
  ['cloudy0717', 'Cloudy0717'],
  ['tucksonquah@gmail.com', 'Cloudy0717'],
  ['chujie deng', 'Leon40818'],
  ['2730184513', 'Leon40818'],
  ['2730184513@qq.com', 'Leon40818'],
  ['leon40818', 'Leon40818'],
  ['pinelliazz', 'pinelliazz'],
  ['xiaosus001', 'xiaosus001'],
  ['aizawahikaru233', 'AizawaHikaru233'],
  ['cshvee', 'Cshvee'],
  ['csh791802954@163.com', 'Cshvee'],
  ['lautumn1990', 'lautumn1990'],
  ['932034966@qq.com', 'lautumn1990'],
  ['jeffgithub0029', 'Jeffgithub0029'],
  ['gxalong@gmail.com', 'Jeffgithub0029'],
  ['hyshmily', 'Hyshmily'],
  ['shmily', 'Hyshmily'],
  ['cxm8607@outlook.com', 'Hyshmily'],
  ['ruohaoli63', 'ruohaoli63'],
  ['341807986+ruohaoli63@users.noreply.github.com', 'ruohaoli63'],
  ['buyaoqifiyiyi', 'buyaoqifiyiyi'],
  ['yiyi', 'buyaoqifiyiyi']
]);

// 维护者与仓库机器人过滤集
const MAINTAINER_OR_BOT_IDENTITIES = new Set([
  'elviscjn-cjn',
  'elvisc06',
  'elvis',
  'elviscjn-cjn@users.noreply.github.com',
  'antigravity context viewer',
  'noreply@github.com',
  'github-actions[bot]',
  'dependabot[bot]',
  'copilot-swe-agent[bot]',
  ...String(process.env.ACV_MAINTAINER_EMAILS || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
]);

// 最新外部已采纳 PR 增补表（自动与基础 JSON 合并去重，确保最新贡献者与 PR 计数同步）
const SUPPLEMENTAL_EXTERNAL_PRS = [
  {
    login: 'Leon40818',
    name: 'CHUJIE DENG',
    number: 454,
    title: 'fix(theme): unify workbench, compact pane & overlay theme engine across built-in and external themes (#449)',
    createdAt: '2026-12-22T03:50:07Z',
    mergedAt: '2026-12-23T10:31:39Z'
  },
  {
    login: 'Leon40818',
    name: 'CHUJIE DENG',
    number: 477,
    title: 'fix(composer): prevent vertical collapse on panel toggle sequence & release stale inert (#474)',
    createdAt: '2026-12-22T22:41:56Z',
    mergedAt: '2026-12-23T10:31:39Z'
  },
  {
    login: 'Leon40818',
    name: 'CHUJIE DENG',
    number: 478,
    title: 'feat(media-lightbox): preview user-uploaded videos directly in composer and sent messages (#475)',
    createdAt: '2026-12-22T22:42:00Z',
    mergedAt: '2026-12-23T10:31:39Z'
  },
  {
    login: 'Leon40818',
    name: 'CHUJIE DENG',
    number: 479,
    title: 'fix(workbench): hide Card 06 tooltip on mount to eliminate blank (0,0) floating bar (#476)',
    createdAt: '2026-12-22T22:42:03Z',
    mergedAt: '2026-12-23T10:31:39Z'
  },
  {
    login: 'Hyshmily',
    name: 'Shmily',
    number: 481,
    title: 'fix(language-wheel): mount floating picker in top-level body portal to avoid offset clipping',
    createdAt: '2026-12-23T02:59:39Z',
    mergedAt: '2026-12-23T10:31:39Z'
  },
  {
    login: 'Leon40818',
    name: 'CHUJIE DENG',
    number: 483,
    title: 'fix(visual-explain): handle PEP 668 & no-pip venvs via managed isolated venv and multi-installer routing (#480)',
    createdAt: '2026-12-23T04:32:17Z',
    mergedAt: '2026-12-23T10:31:39Z'
  },
  {
    login: 'Leon40818',
    name: 'CHUJIE DENG',
    number: 485,
    title: 'fix(fsp,i18n): guard contenteditable/IME/Ctrl+K in Full Studio keydown and add 21-lang unattributedAccount (#482)',
    createdAt: '2026-12-23T04:40:27Z',
    mergedAt: '2026-12-23T10:31:39Z'
  },
  {
    login: 'Leon40818',
    name: 'CHUJIE DENG',
    number: 486,
    title: 'fix(ui): render composer status bar float cards in top-layer body portal above composer glow (#484)',
    createdAt: '2026-12-23T04:40:29Z',
    mergedAt: '2026-12-23T10:31:39Z'
  },
  {
    login: 'Leon40818',
    name: 'CHUJIE DENG',
    number: 488,
    title: 'fix(language-wheel): remove ghost dropdown bar, mount centered body portal & add circular 3D wheel (#487)',
    createdAt: '2026-12-23T05:50:35Z',
    mergedAt: '2026-12-23T10:31:39Z'
  },
  {
    login: 'Leon40818',
    name: 'CHUJIE DENG',
    number: 492,
    title: 'fix(workbench): keep session titlebar & four-views tabs visible in Full Studio (#491)',
    createdAt: '2026-12-23T09:31:16Z',
    mergedAt: '2026-12-23T10:31:39Z'
  },
  {
    login: 'Leon40818',
    name: 'CHUJIE DENG',
    number: 494,
    title: 'fix(code-collapse): isolate nested <pre> scope and prevent AND-gate collapse lock (#493)',
    createdAt: '2026-12-23T09:52:42Z',
    mergedAt: '2026-12-23T10:31:39Z'
  },
  {
    login: 'Leon40818',
    name: 'CHUJIE DENG',
    number: 496,
    title: 'fix(media-lightbox): prevent single uploaded image thumbnail fallback after send (#495)',
    createdAt: '2026-12-23T10:31:29Z',
    mergedAt: '2026-12-23T10:44:41Z'
  },
  {
    login: 'Leon40818',
    name: 'CHUJIE DENG',
    number: 502,
    title: 'fix(composer-drafts): resolve authoritative project scope, close turn-1 send races, reconcile first turn, and migrate retargeted drafts (#501)',
    createdAt: '2026-12-23T11:26:49Z',
    mergedAt: '2026-12-23T12:25:02Z'
  },
  {
    login: 'Leon40818',
    name: 'CHUJIE DENG',
    number: 504,
    title: 'perf(workbench): 展开首开概览卡默认高度、缓存工作台数据与几何并合并高频亮暗主题切换',
    createdAt: '2026-12-23T12:14:31Z',
    mergedAt: '2026-12-23T12:43:49Z'
  },
  {
    login: 'ruohaoli63',
    name: '',
    number: 505,
    title: 'fix(sidecar,i18n): self-heal CDP runtime localization across reloads, cold-boot races, and builtin subframes',
    createdAt: '2026-12-23T12:24:37Z',
    mergedAt: '2026-12-23T12:43:49Z'
  },
  {
    login: 'Leon40818',
    name: 'CHUJIE DENG',
    number: 506,
    title: 'fix(workbench): preserve data-panel-docked in compact full-workbench overlay and add built-renderer E2E (#503)',
    createdAt: '2026-12-23T13:01:18Z',
    mergedAt: '2026-12-23T16:40:21Z'
  },
  {
    login: 'buyaoqifiyiyi',
    name: 'Yiyi',
    number: 508,
    title: 'fix: 收到 Responses 终态事件后及时结束下游 SSE',
    createdAt: '2026-12-23T16:50:59Z',
    mergedAt: '2026-12-23T16:50:59Z'
  }
];

// 无外部 JSON 时的内置基线回退（涵盖全部 40 位早期已合并外部贡献者）
const BUILTIN_BASE_CONTRIBUTORS = [
  { login: 'anyu0804', name: 'anyu', firstCreatedAt: '2026-11-11T20:21:49Z', firstMergedAt: '2026-11-14T15:07:20Z', firstPrNumber: 3, firstPrTitle: 'feat(unlock): Context Unlock Toolkit', totalMergedPrs: 1, prs: [{ number: 3, title: 'feat(unlock): Context Unlock Toolkit', createdAt: '2026-11-11T20:21:49Z', mergedAt: '2026-11-14T15:07:20Z' }] },
  { login: 'Jia131313', name: '', firstCreatedAt: '2026-11-12T07:36:37Z', firstMergedAt: '2026-11-14T15:07:20Z', firstPrNumber: 4, firstPrTitle: 'UI Localization & System Enhance Panel', totalMergedPrs: 2, prs: [{ number: 4, title: 'UI Localization & System Enhance Panel', createdAt: '2026-11-12T07:36:37Z', mergedAt: '2026-11-14T15:07:20Z' }, { number: 240, title: 'fix(enhance): reapply saved kernel patches', createdAt: '2026-12-10T02:05:13Z', mergedAt: '2026-12-12T01:15:06Z' }] },
  { login: 'x1051445024', name: '', firstCreatedAt: '2026-11-12T08:57:57Z', firstMergedAt: '2026-11-12T18:28:01Z', firstPrNumber: 5, firstPrTitle: '2.x BaseWindow & Titlebar', totalMergedPrs: 3, prs: [{ number: 5, title: '2.x Titlebar', createdAt: '2026-11-12T08:57:57Z', mergedAt: '2026-11-12T18:28:01Z' }, { number: 6, title: '2.x BaseWindow', createdAt: '2026-11-12T09:34:07Z', mergedAt: '2026-11-12T18:27:42Z' }, { number: 40, title: 'ASAR sandbox compat', createdAt: '2026-11-18T02:40:47Z', mergedAt: '2026-11-18T23:39:51Z' }] },
  { login: 'Azreal2021', name: '', firstCreatedAt: '2026-11-12T21:07:00Z', firstMergedAt: '2026-11-15T23:13:05Z', firstPrNumber: 7, firstPrTitle: '5H/7D Quota Ring & CLI', totalMergedPrs: 2, prs: [{ number: 7, title: '5H/7D Quota Ring', createdAt: '2026-11-12T21:07:00Z', mergedAt: '2026-11-15T23:13:05Z' }, { number: 8, title: 'Windows agy CLI probe', createdAt: '2026-11-12T21:08:06Z', mergedAt: '2026-11-15T23:13:05Z' }] },
  { login: 'MoiraToki', name: '', firstCreatedAt: '2026-11-13T05:35:23Z', firstMergedAt: '2026-11-15T23:13:05Z', firstPrNumber: 9, firstPrTitle: '2.31 Pricing & Ledger Sync', totalMergedPrs: 1, prs: [{ number: 9, title: '2.31 Pricing & Ledger Sync', createdAt: '2026-11-13T05:35:23Z', mergedAt: '2026-11-15T23:13:05Z' }] },
  { login: 'yinshengphy', name: '', firstCreatedAt: '2026-11-13T08:05:25Z', firstMergedAt: '2026-11-15T21:46:18Z', firstPrNumber: 11, firstPrTitle: 'Sandbox Preload Gate Fix', totalMergedPrs: 1, prs: [{ number: 11, title: 'Sandbox Preload Gate Fix', createdAt: '2026-11-13T08:05:25Z', mergedAt: '2026-11-15T21:46:18Z' }] },
  { login: 'Andrew-liu', name: 'Andrew-liu', firstCreatedAt: '2026-11-13T15:57:55Z', firstMergedAt: '2026-11-15T23:13:05Z', firstPrNumber: 12, firstPrTitle: 'Theme Sync & Quota Panel', totalMergedPrs: 1, prs: [{ number: 12, title: 'Theme Sync & Quota Panel', createdAt: '2026-11-13T15:57:55Z', mergedAt: '2026-11-15T23:13:05Z' }] },
  { login: 'nocoo', name: 'Zheng Li', firstCreatedAt: '2026-11-14T03:55:22Z', firstMergedAt: '2026-11-15T21:48:30Z', firstPrNumber: 13, firstPrTitle: 'Popover Alignment Fix', totalMergedPrs: 1, prs: [{ number: 13, title: 'Popover Alignment Fix', createdAt: '2026-11-14T03:55:22Z', mergedAt: '2026-11-15T21:48:30Z' }] },
  { login: 'nokiy', name: '', firstCreatedAt: '2026-11-14T04:29:58Z', firstMergedAt: '2026-11-15T23:13:05Z', firstPrNumber: 14, firstPrTitle: 'Watch Daemon & macOS', totalMergedPrs: 1, prs: [{ number: 14, title: 'Watch Daemon & macOS', createdAt: '2026-11-14T04:29:58Z', mergedAt: '2026-11-15T23:13:05Z' }] },
  { login: 'U1tr0n-Lee', name: 'James PH Lee', firstCreatedAt: '2026-11-14T18:37:31Z', firstMergedAt: '2026-11-15T21:29:56Z', firstPrNumber: 21, firstPrTitle: 'Traditional Chinese i18n', totalMergedPrs: 1, prs: [{ number: 21, title: 'Traditional Chinese i18n', createdAt: '2026-11-14T18:37:31Z', mergedAt: '2026-11-15T21:29:56Z' }] },
  { login: 'JYPYYy', name: 'JYPYYy', firstCreatedAt: '2026-11-16T02:39:17Z', firstMergedAt: '2026-11-16T14:01:22Z', firstPrNumber: 25, firstPrTitle: 'Preserve teamsTier Status', totalMergedPrs: 1, prs: [{ number: 25, title: 'Preserve teamsTier Status', createdAt: '2026-11-16T02:39:17Z', mergedAt: '2026-11-16T14:01:22Z' }] },
  { login: 'Lopution', name: '', firstCreatedAt: '2026-11-16T05:12:03Z', firstMergedAt: '2026-11-18T23:39:51Z', firstPrNumber: 26, firstPrTitle: 'WSL Desktop & CLI Usage', totalMergedPrs: 1, prs: [{ number: 26, title: 'WSL Desktop & CLI Usage', createdAt: '2026-11-16T05:12:03Z', mergedAt: '2026-11-18T23:39:51Z' }] },
  { login: 'huron09280', name: '', firstCreatedAt: '2026-11-16T10:33:20Z', firstMergedAt: '2026-11-18T23:39:51Z', firstPrNumber: 28, firstPrTitle: 'macOS arm64 Unlock & API', totalMergedPrs: 1, prs: [{ number: 28, title: 'macOS arm64 Unlock & API', createdAt: '2026-11-16T10:33:20Z', mergedAt: '2026-11-18T23:39:51Z' }] },
  { login: 'kyrie21z', name: 'Yanxiang Zhang', firstCreatedAt: '2026-11-16T12:27:28Z', firstMergedAt: '2026-11-18T23:39:51Z', firstPrNumber: 30, firstPrTitle: 'By-Model Usage & Backfill', totalMergedPrs: 1, prs: [{ number: 30, title: 'By-Model Usage & Backfill', createdAt: '2026-11-16T12:27:28Z', mergedAt: '2026-11-18T23:39:51Z' }] },
  { login: 'startips', name: 'shawnX', firstCreatedAt: '2026-11-16T13:31:51Z', firstMergedAt: '2026-11-18T23:39:51Z', firstPrNumber: 31, firstPrTitle: 'macOS Port Path Resolver', totalMergedPrs: 1, prs: [{ number: 31, title: 'macOS Port Path Resolver', createdAt: '2026-11-16T13:31:51Z', mergedAt: '2026-11-18T23:39:51Z' }] },
  { login: 'Tswatery', name: 'Fanglin Xu', firstCreatedAt: '2026-11-17T09:42:50Z', firstMergedAt: '2026-11-22T19:40:53Z', firstPrNumber: 38, firstPrTitle: 'Status & Heatmap Fix', totalMergedPrs: 2, prs: [{ number: 38, title: 'Status Fix', createdAt: '2026-11-17T09:42:50Z', mergedAt: '2026-11-22T19:40:53Z' }, { number: 53, title: 'Heatmap Fix', createdAt: '2026-11-19T14:38:36Z', mergedAt: '2026-11-22T19:40:53Z' }] },
  { login: 'Kisaragi-Mio-0127', name: 'Kisaragi_Mio', firstCreatedAt: '2026-11-19T07:31:06Z', firstMergedAt: '2026-11-22T19:40:53Z', firstPrNumber: 47, firstPrTitle: 'Disk-Synced Preset Toggle', totalMergedPrs: 1, prs: [{ number: 47, title: 'Disk-Synced Preset Toggle', createdAt: '2026-11-19T07:31:06Z', mergedAt: '2026-11-22T19:40:53Z' }] },
  { login: 'feizaodemon', name: 'Xiaowei Rong', firstCreatedAt: '2026-11-19T14:21:46Z', firstMergedAt: '2026-11-22T19:40:53Z', firstPrNumber: 52, firstPrTitle: 'Gemini 4 Pool Matching', totalMergedPrs: 1, prs: [{ number: 52, title: 'Gemini 4 Pool Matching', createdAt: '2026-11-19T14:21:46Z', mergedAt: '2026-11-22T19:40:53Z' }] },
  { login: 'yuanyang749', name: 'Delroy613', firstCreatedAt: '2026-11-20T06:51:02Z', firstMergedAt: '2026-11-22T19:40:53Z', firstPrNumber: 57, firstPrTitle: 'CDP Origin Filter & Retry', totalMergedPrs: 1, prs: [{ number: 57, title: 'CDP Origin Filter & Retry', createdAt: '2026-11-20T06:51:02Z', mergedAt: '2026-11-22T19:40:53Z' }] },
  { login: 'mbzmr', name: '', firstCreatedAt: '2026-12-03T12:49:37Z', firstMergedAt: '2026-12-03T14:55:51Z', firstPrNumber: 183, firstPrTitle: 'Settings Route & Sidebar', totalMergedPrs: 1, prs: [{ number: 183, title: 'Settings Route & Sidebar', createdAt: '2026-12-03T12:49:37Z', mergedAt: '2026-12-03T14:55:51Z' }] },
  { login: 'rikfish163-rgb', name: '', firstCreatedAt: '2026-12-03T14:13:17Z', firstMergedAt: '2026-12-03T17:20:31Z', firstPrNumber: 184, firstPrTitle: 'Linux Account & OAuth', totalMergedPrs: 1, prs: [{ number: 184, title: 'Linux Account & OAuth', createdAt: '2026-12-03T14:13:17Z', mergedAt: '2026-12-03T17:20:31Z' }] },
  { login: 'wenbaolu6666-design', name: 'wbl666', firstCreatedAt: '2026-12-04T11:01:18Z', firstMergedAt: '2026-12-04T13:23:31Z', firstPrNumber: 196, firstPrTitle: '2.38 3-Pane & Maximize', totalMergedPrs: 1, prs: [{ number: 196, title: '2.38 3-Pane & Maximize', createdAt: '2026-12-04T11:01:18Z', mergedAt: '2026-12-04T13:23:31Z' }] },
  { login: 'NUTTCHGROUP', name: 'GigabyteZhang', firstCreatedAt: '2026-12-04T21:35:27Z', firstMergedAt: '2026-12-05T08:39:24Z', firstPrNumber: 199, firstPrTitle: 'Instructions, Dock & Mem', totalMergedPrs: 6, prs: [199, 200, 220, 221, 222, 223].map((n) => ({ number: n, title: `PR #${n}`, createdAt: '2026-12-04T21:35:27Z', mergedAt: '2026-12-08T07:58:09Z' })) },
  { login: 'XiangYu-BD', name: 'Xiang Yu', firstCreatedAt: '2026-12-06T01:40:28Z', firstMergedAt: '2026-12-06T13:19:03Z', firstPrNumber: 205, firstPrTitle: 'macOS Signature Guard', totalMergedPrs: 1, prs: [{ number: 205, title: 'macOS Signature Guard', createdAt: '2026-12-06T01:40:28Z', mergedAt: '2026-12-06T13:19:03Z' }] },
  { login: 'china-ztl', name: '', firstCreatedAt: '2026-12-06T13:02:46Z', firstMergedAt: '2026-12-06T13:19:07Z', firstPrNumber: 209, firstPrTitle: 'Persist 8 Panel Toggles', totalMergedPrs: 1, prs: [{ number: 209, title: 'Persist 8 Panel Toggles', createdAt: '2026-12-06T13:02:46Z', mergedAt: '2026-12-06T13:19:07Z' }] },
  { login: 'ofri-peretz', name: 'Ofri Peretz', firstCreatedAt: '2026-12-08T02:27:03Z', firstMergedAt: '2026-12-09T05:36:17Z', firstPrNumber: 226, firstPrTitle: 'CLI UI Launcher Guard', totalMergedPrs: 1, prs: [{ number: 226, title: 'CLI UI Launcher Guard', createdAt: '2026-12-08T02:27:03Z', mergedAt: '2026-12-09T05:36:17Z' }] },
  { login: 'keaihh0325', name: '', firstCreatedAt: '2026-12-08T03:40:05Z', firstMergedAt: '2026-12-09T05:36:17Z', firstPrNumber: 227, firstPrTitle: 'Sidebar Context Menu Mode', totalMergedPrs: 1, prs: [{ number: 227, title: 'Sidebar Context Menu Mode', createdAt: '2026-12-08T03:40:05Z', mergedAt: '2026-12-09T05:36:17Z' }] },
  { login: 'c30w', name: '', firstCreatedAt: '2026-12-09T12:14:30Z', firstMergedAt: '2026-12-09T23:05:33Z', firstPrNumber: 236, firstPrTitle: 'Code Fold & Win Daemon', totalMergedPrs: 2, prs: [{ number: 236, title: 'Code Fold', createdAt: '2026-12-09T12:14:30Z', mergedAt: '2026-12-09T23:05:33Z' }, { number: 248, title: 'Win Daemon', createdAt: '2026-12-11T12:26:42Z', mergedAt: '2026-12-12T04:07:47Z' }] },
  { login: 'Blackwatch927', name: '', firstCreatedAt: '2026-12-09T18:01:54Z', firstMergedAt: '2026-12-09T23:05:33Z', firstPrNumber: 239, firstPrTitle: 'Proxy, No-TUN & Updater', totalMergedPrs: 8, prs: [239, 241, 254, 255, 256, 464, 465, 466].map((n) => ({ number: n, title: `PR #${n}`, createdAt: '2026-12-09T18:01:54Z', mergedAt: '2026-12-22T14:40:01Z' })) },
  { login: 'EucalyZ', name: '', firstCreatedAt: '2026-12-10T09:41:26Z', firstMergedAt: '2026-12-12T01:15:06Z', firstPrNumber: 243, firstPrTitle: 'SQLite Hot/Cold Ledger', totalMergedPrs: 1, prs: [{ number: 243, title: 'SQLite Hot/Cold Ledger', createdAt: '2026-12-10T09:41:26Z', mergedAt: '2026-12-12T01:15:06Z' }] },
  { login: 'Norman-w', name: 'Norman Wang', firstCreatedAt: '2026-12-11T09:58:58Z', firstMergedAt: '2026-12-12T01:15:06Z', firstPrNumber: 247, firstPrTitle: 'macOS LaunchAgent Speed', totalMergedPrs: 1, prs: [{ number: 247, title: 'macOS LaunchAgent Speed', createdAt: '2026-12-11T09:58:58Z', mergedAt: '2026-12-12T01:15:06Z' }] },
  { login: 'davidfu-dev', name: 'David Fu', firstCreatedAt: '2026-12-11T13:20:16Z', firstMergedAt: '2026-12-12T04:07:47Z', firstPrNumber: 249, firstPrTitle: 'VS Code Extension Sync', totalMergedPrs: 1, prs: [{ number: 249, title: 'VS Code Extension Sync', createdAt: '2026-12-11T13:20:16Z', mergedAt: '2026-12-12T04:07:47Z' }] },
  { login: 'Cloudy0717', name: 'Tuck', firstCreatedAt: '2026-12-11T18:51:03Z', firstMergedAt: '2026-12-12T04:07:48Z', firstPrNumber: 250, firstPrTitle: 'Footer Badge & Acct Sync', totalMergedPrs: 2, prs: [{ number: 250, title: 'Footer Badge', createdAt: '2026-12-11T18:51:03Z', mergedAt: '2026-12-12T04:07:48Z' }, { number: 257, title: 'Acct Sync', createdAt: '2026-12-12T15:50:03Z', mergedAt: '2026-12-12T23:29:50Z' }] },
  { login: 'Leon40818', name: 'CHUJIE DENG', firstCreatedAt: '2026-12-12T22:34:08Z', firstMergedAt: '2026-12-13T02:52:03Z', firstPrNumber: 260, firstPrTitle: 'Quota, Drafts & Gallery', totalMergedPrs: 23, prs: [260, 261, 368, 369, 370, 371, 375, 380, 381, 413, 420, 423, 425, 427, 429, 431, 444, 447, 448, 455, 456, 457, 469].map((n) => ({ number: n, title: `PR #${n}`, createdAt: '2026-12-12T22:34:08Z', mergedAt: '2026-12-22T14:53:03Z' })) },
  { login: 'pinelliazz', name: 'Merlin Hermes', firstCreatedAt: '2026-12-13T08:31:08Z', firstMergedAt: '2026-12-13T09:18:34Z', firstPrNumber: 262, firstPrTitle: 'nb-NO i18n & README Docs', totalMergedPrs: 1, prs: [{ number: 262, title: 'nb-NO i18n & README Docs', createdAt: '2026-12-13T08:31:08Z', mergedAt: '2026-12-13T09:18:34Z' }] },
  { login: 'xiaosus001', name: 'XSU777', firstCreatedAt: '2026-12-14T05:24:23Z', firstMergedAt: '2026-12-14T06:22:54Z', firstPrNumber: 271, firstPrTitle: '2.40 Loopback & Quota Fix', totalMergedPrs: 1, prs: [{ number: 271, title: '2.40 Loopback & Quota Fix', createdAt: '2026-12-14T05:24:23Z', mergedAt: '2026-12-14T06:22:54Z' }] },
  { login: 'AizawaHikaru233', name: '', firstCreatedAt: '2026-12-14T20:38:39Z', firstMergedAt: '2026-12-14T23:44:22Z', firstPrNumber: 283, firstPrTitle: 'External API & Intel Mac', totalMergedPrs: 4, prs: [283, 288, 289, 295].map((n) => ({ number: n, title: `PR #${n}`, createdAt: '2026-12-14T20:38:39Z', mergedAt: '2026-12-16T07:56:52Z' })) },
  { login: 'Cshvee', name: 'Cshvee', firstCreatedAt: '2026-12-16T13:15:39Z', firstMergedAt: '2026-12-16T17:46:44Z', firstPrNumber: 305, firstPrTitle: 'macOS Keychain Relaunch', totalMergedPrs: 1, prs: [{ number: 305, title: 'macOS Keychain Relaunch', createdAt: '2026-12-16T13:15:39Z', mergedAt: '2026-12-16T17:46:44Z' }] },
  { login: 'lautumn1990', name: '', firstCreatedAt: '2026-12-20T04:56:00Z', firstMergedAt: '2026-12-20T07:41:17Z', firstPrNumber: 374, firstPrTitle: 'UI Toggle & Pill Active', totalMergedPrs: 1, prs: [{ number: 374, title: 'UI Toggle & Pill Active', createdAt: '2026-12-20T04:56:00Z', mergedAt: '2026-12-20T07:41:17Z' }] },
  { login: 'Jeffgithub0029', name: '', firstCreatedAt: '2026-12-22T11:09:23Z', firstMergedAt: '2026-12-22T11:58:26Z', firstPrNumber: 461, firstPrTitle: 'Auto-Open Session Overview', totalMergedPrs: 1, prs: [{ number: 461, title: 'Auto-Open Session Overview', createdAt: '2026-12-22T11:09:23Z', mergedAt: '2026-12-22T11:58:26Z' }] }
];

// 基于真实合并 PR 提炼的简明中英文贡献标签（控制在单行宽度内不溢出）
const CURATED_LABELS = {
  anyu0804: { zh: '上下文三档解锁工具集', en: 'Context Unlock Toolkit' },
  Jia131313: { zh: '客户端汉化与增强面板', en: 'UI i18n & Enhance Panel' },
  x1051445024: { zh: '2.x 顶栏与 BaseWindow', en: '2.x BaseWindow & Bar' },
  Azreal2021: { zh: '5H/周配额圆环与 CLI', en: '5H/7D Quota Ring & CLI' },
  MoiraToki: { zh: '2.31 计价与账本同步', en: '2.31 Pricing & Ledger' },
  yinshengphy: { zh: '沙箱 Preload 汉化修复', en: 'Sandbox Preload Fix' },
  'Andrew-liu': { zh: '主题同步与配额圆环', en: 'Theme Sync & Quota UI' },
  nocoo: { zh: '弹窗边缘对齐优化', en: 'Popover Alignment Fix' },
  nokiy: { zh: 'watch 守护与 macOS', en: 'Watch Daemon & macOS' },
  'U1tr0n-Lee': { zh: '繁体中文面板译文优化', en: 'Traditional Chinese i18n' },
  JYPYYy: { zh: '修复 teamsTier 误判', en: 'Preserve teamsTier Plan' },
  Lopution: { zh: '聚合 WSL 桌面与 CLI', en: 'WSL Desktop & CLI Sync' },
  huron09280: { zh: 'macOS arm64 解锁增强', en: 'macOS arm64 Unlock API' },
  kyrie21z: { zh: '按模型堆叠与历史回填', en: 'By-Model Usage Backfill' },
  startips: { zh: 'macOS 端口路径解析', en: 'macOS Port Path Fix' },
  Tswatery: { zh: '状态分类与浅色热力图', en: 'Status & Heatmap Fix' },
  'Kisaragi-Mio-0127': { zh: '推荐配置按磁盘同步', en: 'Disk-Synced Presets' },
  feizaodemon: { zh: 'Gemini 4 共享池匹配', en: 'Gemini 4 Pool Match' },
  yuanyang749: { zh: 'CDP 预览过滤与重连', en: 'CDP Origin Filter Fix' },
  mbzmr: { zh: '设置路由与侧栏排版', en: 'Settings Route & Bar' },
  'rikfish163-rgb': { zh: 'Linux 切号与 OAuth', en: 'Linux Account & OAuth' },
  'wenbaolu6666-design': { zh: '2.38 三层分栏最大化', en: '2.38 3-Pane Maximize' },
  NUTTCHGROUP: { zh: '回复指令、侧栏与记忆', en: 'Instructions & Memory' },
  'XiangYu-BD': { zh: '保护 macOS 签名缓存', en: 'macOS Signature Guard' },
  'china-ztl': { zh: '8 项开关持久化修复', en: 'Persist 8 Panel Toggles' },
  'ofri-peretz': { zh: 'CLI UI 浏览器容错', en: 'CLI UI Launcher Guard' },
  keaihh0325: { zh: '侧栏右键三模式切换', en: 'Sidebar Context Menu' },
  c30w: { zh: '长代码折叠与防重守护', en: 'Code Fold & Win Guard' },
  Blackwatch927: { zh: '反代上限与在线更新', en: 'Proxy, No-TUN & Update' },
  EucalyZ: { zh: 'SQLite 热存储与归档', en: 'SQLite Hot/Cold Ledger' },
  'Norman-w': { zh: '修复 macOS 后台限速', en: 'macOS LaunchAgent Fix' },
  'davidfu-dev': { zh: 'VS Code 扩展同步精简', en: 'VS Code Extension Sync' },
  Cloudy0717: { zh: '底部微标与切号同步', en: 'Footer Badge & Sync' },
  Leon40818: { zh: '工作台、配额与草稿等', en: 'Workbench, Quota & UI' },
  pinelliazz: { zh: '挪威语译文与文档完善', en: 'nb-NO i18n & Docs' },
  xiaosus001: { zh: '2.40 回环与手动刷配额', en: '2.40 Loopback & Quota' },
  AizawaHikaru233: { zh: '外部模型与 Intel Mac', en: 'External API & x64 Mac' },
  Cshvee: { zh: 'macOS 保留钥匙串登录', en: 'macOS Keychain Login' },
  lautumn1990: { zh: '开关权重与胶囊激活态', en: 'UI Toggle & Pill State' },
  Jeffgithub0029: { zh: '新会话自动展开概览', en: 'Auto-Open Overview' },
  Hyshmily: { zh: '语言滚轮浮层顶层挂载', en: 'Language Picker Portal' },
  ruohaoli63: { zh: 'CDP 运行时汉化自愈', en: 'CDP Runtime i18n Heal' },
  buyaoqifiyiyi: { zh: 'Responses SSE 终态收尾', en: 'Responses SSE Finish' }
};

function parseCliArgs(argv) {
  const opts = {
    input: DEFAULT_JSON_INPUT,
    gitRepo: fs.existsSync(DEFAULT_GIT_SCAN_REPO) ? DEFAULT_GIT_SCAN_REPO : REPO_ROOT,
    outputDir: DEFAULT_OUTPUT_DIR,
    repoAssetsDir: DEFAULT_REPO_ASSETS_DIR,
    avatarCache: DEFAULT_AVATAR_CACHE,
    refreshAvatars: false,
    metaOut: ''
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--input' && argv[i + 1]) opts.input = argv[++i];
    else if (a === '--git-repo' && argv[i + 1]) opts.gitRepo = argv[++i];
    else if (a === '--output-dir' && argv[i + 1]) opts.outputDir = argv[++i];
    else if (a === '--repo-assets-dir' && argv[i + 1]) opts.repoAssetsDir = argv[++i];
    else if (a === '--avatar-cache' && argv[i + 1]) opts.avatarCache = argv[++i];
    else if (a === '--refresh-avatars') opts.refreshAvatars = true;
    else if (a === '--meta-out' && argv[i + 1]) opts.metaOut = argv[++i];
  }
  return opts;
}

function escapeXml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isMaintainerOrBot(name, email) {
  const n = String(name || '').trim().toLowerCase();
  const e = String(email || '').trim().toLowerCase();
  if (MAINTAINER_OR_BOT_IDENTITIES.has(n) || MAINTAINER_OR_BOT_IDENTITIES.has(e)) return true;
  if (n.endsWith('[bot]') || e.includes('[bot]@')) return true;
  return false;
}

function resolveLoginFromGitIdentity(name, email, knownLoginMap) {
  const n = String(name || '').trim().toLowerCase();
  const e = String(email || '').trim().toLowerCase();
  if (GIT_AUTHOR_ALIAS_TO_LOGIN.has(e)) return GIT_AUTHOR_ALIAS_TO_LOGIN.get(e);
  if (GIT_AUTHOR_ALIAS_TO_LOGIN.has(n)) return GIT_AUTHOR_ALIAS_TO_LOGIN.get(n);
  if (knownLoginMap.has(n)) return knownLoginMap.get(n);
  const noreply = e.match(/^(?:\d+\+)?([^@]+)@users\.noreply\.github\.com$/i);
  if (noreply) {
    const cand = noreply[1].toLowerCase();
    if (GIT_AUTHOR_ALIAS_TO_LOGIN.has(cand)) return GIT_AUTHOR_ALIAS_TO_LOGIN.get(cand);
    if (knownLoginMap.has(cand)) return knownLoginMap.get(cand);
    return noreply[1];
  }
  return null;
}

function mergeSupplementalPrs(baseList) {
  const byLogin = new Map();
  for (const item of baseList) {
    const login = item.login;
    if (!login || isMaintainerOrBot(login, '')) continue;
    const prs = Array.isArray(item.prs) ? item.prs.map((p) => ({ ...p })) : [];
    byLogin.set(login.toLowerCase(), {
      login,
      name: item.name || '',
      firstCreatedAt: item.firstCreatedAt,
      firstMergedAt: item.firstMergedAt || item.firstCreatedAt,
      firstPrNumber: item.firstPrNumber,
      firstPrTitle: item.firstPrTitle,
      totalMergedPrs: Number(item.totalMergedPrs) || prs.length || 1,
      prs
    });
  }

  for (const sp of SUPPLEMENTAL_EXTERNAL_PRS) {
    const key = sp.login.toLowerCase();
    if (!byLogin.has(key)) {
      byLogin.set(key, {
        login: sp.login,
        name: sp.name || '',
        firstCreatedAt: sp.createdAt,
        firstMergedAt: sp.mergedAt || sp.createdAt,
        firstPrNumber: sp.number,
        firstPrTitle: sp.title,
        totalMergedPrs: 1,
        prs: [
          {
            number: sp.number,
            title: sp.title,
            createdAt: sp.createdAt,
            mergedAt: sp.mergedAt || sp.createdAt
          }
        ]
      });
    } else {
      const rec = byLogin.get(key);
      if (!rec.name && sp.name) rec.name = sp.name;
      const exists = rec.prs.some((p) => Number(p.number) === Number(sp.number));
      if (!exists) {
        rec.prs.push({
          number: sp.number,
          title: sp.title,
          createdAt: sp.createdAt,
          mergedAt: sp.mergedAt || sp.createdAt
        });
      }
      rec.prs.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)) || Number(a.number) - Number(b.number));
      rec.totalMergedPrs = Math.max(rec.totalMergedPrs, rec.prs.length);
      if (rec.prs.length > 0) {
        rec.firstCreatedAt = rec.prs[0].createdAt;
        rec.firstMergedAt = rec.prs[0].mergedAt || rec.prs[0].createdAt;
        rec.firstPrNumber = rec.prs[0].number;
        rec.firstPrTitle = rec.prs[0].title;
      }
    }
  }

  return [...byLogin.values()];
}

function scanGitOriginMainContributors(gitRepo, knownContributors) {
  const knownLoginMap = new Map(knownContributors.map((c) => [c.login.toLowerCase(), c.login]));
  const statsByLogin = new Map();
  const extraOnlyInGit = new Map();

  let raw = '';
  try {
    raw = execFileSync(
      'git',
      ['-C', gitRepo, 'log', 'origin/main', '--format=%H%x1f%aI%x1f%an%x1f%ae%x1f%s%x1f%b%x1e'],
      {
        maxBuffer: 64 * 1024 * 1024,
        env: { ...process.env, GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null', GIT_CONFIG_NOSYSTEM: '1' }
      }
    ).toString('utf8');
  } catch (err) {
    console.warn(`[warn] git log scan skipped (${gitRepo}): ${err.message}`);
    return { statsByLogin, extraOnlyInGit, scannedCommits: 0 };
  }

  let scannedCommits = 0;
  const ensureStat = (login) => {
    if (!statsByLogin.has(login)) {
      statsByLogin.set(login, {
        commitCount: 0,
        coAuthoredCount: 0,
        earliestCommitAt: null,
        latestCommitAt: null
      });
    }
    return statsByLogin.get(login);
  };

  for (const rec of raw.split('\x1e')) {
    if (!rec.trim()) continue;
    scannedCommits++;
    const [hash, dateIso, an, ae, subj = '', body = ''] = rec.split('\x1f');

    if (!isMaintainerOrBot(an, ae)) {
      const login = resolveLoginFromGitIdentity(an, ae, knownLoginMap);
      if (login && knownLoginMap.has(login.toLowerCase())) {
        const canonical = knownLoginMap.get(login.toLowerCase());
        const st = ensureStat(canonical);
        st.commitCount++;
        if (!st.earliestCommitAt || dateIso < st.earliestCommitAt) st.earliestCommitAt = dateIso;
        if (!st.latestCommitAt || dateIso > st.latestCommitAt) st.latestCommitAt = dateIso;
      } else if (login && !isMaintainerOrBot(login, '')) {
        if (!extraOnlyInGit.has(login)) {
          extraOnlyInGit.set(login, {
            login,
            name: an,
            firstCreatedAt: dateIso,
            firstMergedAt: dateIso,
            firstPrNumber: null,
            firstPrTitle: subj,
            totalMergedPrs: 1,
            prs: [{ number: null, title: subj, createdAt: dateIso, mergedAt: dateIso, hash: hash.slice(0, 8) }]
          });
        }
      }
    }

    const fullText = `${subj}\n${body}`;
    for (const cm of fullText.matchAll(/Co-authored-by:\s*([^<\n]+?)\s*<([^>\n]+)>/gi)) {
      const cname = cm[1].trim();
      const cemail = cm[2].trim();
      if (isMaintainerOrBot(cname, cemail)) continue;
      const login = resolveLoginFromGitIdentity(cname, cemail, knownLoginMap);
      if (login && knownLoginMap.has(login.toLowerCase())) {
        const canonical = knownLoginMap.get(login.toLowerCase());
        ensureStat(canonical).coAuthoredCount++;
      }
    }
  }

  return { statsByLogin, extraOnlyInGit, scannedCommits };
}

function autoCompactLabel(title, lang) {
  const clean = String(title || '')
    .replace(/^(feat|fix|perf|docs|chore|refactor|style|test|i18n|ci)(\([^)]*\))?:\s*/i, '')
    .replace(/^新增:\s*/i, '')
    .replace(/\s*\(#\d+\)\s*$/g, '')
    .trim();
  const maxLen = lang === 'zh' ? 14 : 22;
  if (clean.length <= maxLen) return clean;
  return clean.slice(0, maxLen - 1).trimEnd() + '…';
}

function buildFallbackAvatarSvgDataUri(login) {
  const palette = [
    ['#0f766e', '#ccfbf1'],
    ['#0369a1', '#e0f2fe'],
    ['#b45309', '#fef3c7'],
    ['#334155', '#e2e8f0'],
    ['#1d4ed8', '#dbeafe'],
    ['#047857', '#d1fae5']
  ];
  let h = 0;
  for (let i = 0; i < login.length; i++) h = (h * 31 + login.charCodeAt(i)) >>> 0;
  const [bg, fg] = palette[h % palette.length];
  const initials = login.replace(/[^a-zA-Z0-9]/g, '').slice(0, 2).toUpperCase() || 'PR';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96"><circle cx="48" cy="48" r="48" fill="${bg}"/><text x="48" y="58" text-anchor="middle" font-family="ui-sans-serif,system-ui,-apple-system,Segoe UI,sans-serif" font-size="32" font-weight="700" fill="${fg}">${escapeXml(initials)}</text></svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg, 'utf8').toString('base64')}`;
}

function detectImageMimeByMagic(buf) {
  if (!buf || buf.length < 12) return null;
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return 'image/png';
  }
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

function isAllowedImageContentType(headerContentType) {
  const ct = String(headerContentType || '').split(';')[0].trim().toLowerCase();
  return ct === 'image/png' || ct === 'image/jpeg' || ct === 'image/jpg' || ct === 'image/webp';
}

function validateDataUriMagic(dataUri) {
  if (typeof dataUri !== 'string' || /[\r\n\s]/.test(dataUri)) return false;
  const m = dataUri.match(/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!m) return false;
  const buf = Buffer.from(m[2], 'base64');
  const magicMime = detectImageMimeByMagic(buf);
  return Boolean(magicMime && magicMime === m[1] && buf.length >= 100);
}

async function fetchFollowRedirects(startUrl, maxRedirects = 6, timeoutMs = 9000) {
  let currentUrl = startUrl;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let res;
    try {
      res = await fetch(currentUrl, {
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': 'antigravity-context-viewer-timeline-generator/1.2',
          Accept: 'image/png,image/jpeg,image/webp,*/*;q=0.8'
        }
      });
    } finally {
      clearTimeout(timer);
    }
    if ([301, 302, 303, 307, 308].includes(res.status)) {
      const loc = res.headers.get('location');
      if (!loc) throw new Error(`HTTP ${res.status} without Location`);
      currentUrl = new URL(loc, currentUrl).toString();
      continue;
    }
    const buf = Buffer.from(await res.arrayBuffer());
    return { status: res.status, finalUrl: currentUrl, contentType: res.headers.get('content-type') || '', buf };
  }
  throw new Error(`Exceeded max redirects (${maxRedirects})`);
}

async function fetchOneAvatar(login) {
  const url = `https://github.com/${encodeURIComponent(login)}.png?size=96`;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const resp = await fetchFollowRedirects(url, 6, 9000);
      if (resp.status !== 200) throw new Error(`HTTP ${resp.status}`);
      if (!isAllowedImageContentType(resp.contentType)) throw new Error(`Bad content-type: ${resp.contentType}`);
      const mime = detectImageMimeByMagic(resp.buf);
      if (!mime || resp.buf.length < 100) throw new Error('Invalid image magic bytes');
      const dataUri = `data:${mime};base64,${resp.buf.toString('base64').replace(/\s+/g, '')}`;
      if (!validateDataUriMagic(dataUri)) throw new Error('Self-validation failed');
      return { dataUri, source: 'github', bytes: resp.buf.length, mime };
    } catch (err) {
      if (attempt === 3) {
        return { dataUri: buildFallbackAvatarSvgDataUri(login), source: 'fallback-svg', bytes: 0, mime: 'image/svg+xml', error: err.message };
      }
      await new Promise((r) => setTimeout(r, 350 * attempt));
    }
  }
}

async function fetchAllAvatars(logins, cachePath, refresh) {
  let cache = {};
  if (!refresh && cachePath && fs.existsSync(cachePath)) {
    try {
      cache = JSON.parse(fs.readFileSync(cachePath, 'utf8'));
    } catch {
      cache = {};
    }
  }
  const results = {};
  const toFetch = [];
  for (const login of logins) {
    const hit = cache[login];
    if (!refresh && hit && hit.source === 'github' && validateDataUriMagic(hit.dataUri)) {
      results[login] = hit;
    } else {
      toFetch.push(login);
    }
  }
  const concurrency = 6;
  let cursor = 0;
  async function worker() {
    while (cursor < toFetch.length) {
      const login = toFetch[cursor++];
      const res = await fetchOneAvatar(login);
      results[login] = res;
      if (res.source === 'github') cache[login] = res;
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, toFetch.length) }, () => worker()));

  if (cachePath && toFetch.length > 0) {
    try {
      fs.mkdirSync(path.dirname(cachePath), { recursive: true });
      fs.writeFileSync(cachePath, JSON.stringify(cache, null, 2), 'utf8');
    } catch {
      // 忽略只读缓存路径写入失败
    }
  }
  return results;
}

/**
 * 将全量外部贡献者按时间顺序切分为 5 段（最后一段留出最右侧「Awaiting Your PR · 期待你的贡献」压轴卡槽位）
 */
export function partitionIntoFiveSegments(contributors) {
  const total = contributors.length;
  // 第 5 段带右侧宽大邀请卡，安排较少人数（如 43 人时分配为 9, 9, 9, 10, 6），其余 4 段均分
  const lastCount = Math.max(4, Math.min(7, Math.floor((total - 2) / 5) - 2));
  const rest = total - lastCount;
  const base = Math.floor(rest / 4);
  const rem = rest % 4;
  const counts = [
    base + (rem > 3 ? 1 : 0),
    base + (rem > 2 ? 1 : 0),
    base + (rem > 1 ? 1 : 0),
    base + (rem > 0 ? 1 : 0),
    lastCount
  ];

  const phaseTitles = [
    { code: 'PHASE 01', en: 'Launch Pioneers', zh: '首批共建启航' },
    { code: 'PHASE 02', en: 'Cross-Platform Wave', zh: '多端适配推进' },
    { code: 'PHASE 03', en: 'Architecture Surge', zh: '架构与功能爆发' },
    { code: 'PHASE 04', en: 'Core Sprint & Models', zh: '核心攻坚与外部模型' },
    { code: 'PHASE 05', en: 'Latest & Next Slot', zh: '最新合入与预留坐标' }
  ];

  const segments = [];
  let offset = 0;
  for (let s = 0; s < 5; s++) {
    const slice = contributors.slice(offset, offset + counts[s]);
    const firstDate = slice[0]?.firstCreatedAt.slice(5, 10).replace('-', '.') || '';
    const lastDate = slice[slice.length - 1]?.firstCreatedAt.slice(5, 10).replace('-', '.') || '';
    segments.push({
      segmentIndex: s,
      segmentNumber: s + 1,
      totalSegments: 5,
      code: phaseTitles[s].code,
      titleEn: phaseTitles[s].en,
      titleZh: phaseTitles[s].zh,
      dateRange: firstDate && lastDate ? `${firstDate}–${lastDate}` : '',
      contributors: slice,
      includeNextCard: s === 4
    });
    offset += counts[s];
  }
  return segments;
}

function getThemePalette(theme) {
  const isDark = theme === 'dark';
  return isDark
    ? {
        bg: '#0d1117',
        border: '#21262d',
        seamBorder: '#1b2430',
        gridLine: '#171e28',
        headerBg: '#111822',
        headerBorder: '#243040',
        titleText: '#F8FAFC',
        statBg: '#161f2c',
        statBorder: '#2c3a4d',
        statText: '#E2E8F0',
        statAccent: '#38BDF8',
        axisBase: '#334155',
        axisGlowA: '#2DD4BF',
        axisGlowB: '#38BDF8',
        axisGlowC: '#F59E0B',
        // 清爽银青色（<= 5 PR）
        cyanCardBg: '#131b26',
        cyanCardBorder: '#2a3b4e',
        cyanCardTopBar: '#38BDF8',
        cyanAvatarRing: '#38BDF8',
        cyanLogin: '#F8FAFC',
        cyanMeta: '#7DD3FC',
        cyanLabel: '#CBD5E1',
        cyanBadgeBg: '#0f2c3a',
        cyanBadgeBorder: '#22617a',
        cyanBadgeText: '#7CE8DD',
        cyanStemTop: '#38BDF8',
        cyanStemBot: '#2DD4BF',
        cyanDotStroke: '#38BDF8',
        // 琥珀金重点高亮色（严格 > 5 PR）
        amberCardBg: '#1d170b',
        amberCardBorder: '#B45309',
        amberCardTopBar: '#F59E0B',
        amberAvatarInner: '#FBBF24',
        amberAvatarOuter: '#F59E0B',
        amberLogin: '#FDE68A',
        amberMeta: '#FBBF24',
        amberLabel: '#F3E5C2',
        amberBadgeBg: '#3b2606',
        amberBadgeBorder: '#D97706',
        amberBadgeText: '#FDE68A',
        amberStemTop: '#FCD34D',
        amberStemBot: '#F59E0B',
        amberDotStroke: '#FBBF24',
        dotCore: '#0d1117',
        footerRule: '#243040',
        tickLine: '#475569',
        tickText: '#CBD5E1',
        tickMajorText: '#F8FAFC',
        nextCardBg: '#141d26',
        nextCardBorder: '#D97706',
        nextTitle: '#F8FAFC',
        nextTitleZh: '#FDE68A',
        nextSub: '#CBD5E1',
        nextChipBg: '#3b2606',
        nextChipBorder: '#D97706',
        nextChipText: '#FDE68A',
        nextRingBg: '#2e1f07',
        nextRingStroke: '#F59E0B',
        nextPlus: '#FDE68A',
        legendBg: '#111822',
        legendBorder: '#263445',
        legendTitle: '#94A3B8',
        legendText: '#E2E8F0'
      }
    : {
        bg: '#ffffff',
        border: '#d0d7de',
        seamBorder: '#e2e8f0',
        gridLine: '#eef2f6',
        headerBg: '#f6f8fa',
        headerBorder: '#d8dee4',
        titleText: '#0F172A',
        statBg: '#ffffff',
        statBorder: '#cbd5e1',
        statText: '#1E293B',
        statAccent: '#0284C7',
        axisBase: '#94A3B8',
        axisGlowA: '#0D9488',
        axisGlowB: '#0284C7',
        axisGlowC: '#B45309',
        // 清爽银青色（<= 5 PR）
        cyanCardBg: '#f8fafc',
        cyanCardBorder: '#cbd5e1',
        cyanCardTopBar: '#0284C7',
        cyanAvatarRing: '#0284C7',
        cyanLogin: '#0F172A',
        cyanMeta: '#0369A1',
        cyanLabel: '#334155',
        cyanBadgeBg: '#e0f2fe',
        cyanBadgeBorder: '#38bdf8',
        cyanBadgeText: '#075985',
        cyanStemTop: '#0284C7',
        cyanStemBot: '#0D9488',
        cyanDotStroke: '#0284C7',
        // 琥珀金重点高亮色（严格 > 5 PR）
        amberCardBg: '#FFFBEB',
        amberCardBorder: '#D97706',
        amberCardTopBar: '#D97706',
        amberAvatarInner: '#D97706',
        amberAvatarOuter: '#F59E0B',
        amberLogin: '#B45309',
        amberMeta: '#92400E',
        amberLabel: '#78350F',
        amberBadgeBg: '#FEF3C7',
        amberBadgeBorder: '#D97706',
        amberBadgeText: '#92400E',
        amberStemTop: '#D97706',
        amberStemBot: '#B45309',
        amberDotStroke: '#B45309',
        dotCore: '#ffffff',
        footerRule: '#d8dee4',
        tickLine: '#64748B',
        tickText: '#334155',
        tickMajorText: '#0F172A',
        nextCardBg: '#FFFBEB',
        nextCardBorder: '#B45309',
        nextTitle: '#0F172A',
        nextTitleZh: '#B45309',
        nextSub: '#475569',
        nextChipBg: '#92400E',
        nextChipBorder: '#78350F',
        nextChipText: '#FFFFFF',
        nextRingBg: '#FEF3C7',
        nextRingStroke: '#B45309',
        nextPlus: '#92400E',
        legendBg: '#f8fafc',
        legendBorder: '#cbd5e1',
        legendTitle: '#475569',
        legendText: '#0F172A'
      };
}

/**
 * 渲染单张高分辨率大字号分段 SVG（viewBox="0 0 920 500"）
 * 5 张分段在 AXIS_Y = 258 上保持像素级水平对齐贯穿，每屏排布 6~10 位贡献者，上下 4 泳道错落无重叠
 */
export function renderSegmentSvg(segment, options) {
  const {
    theme = 'dark',
    totalContributors = 43,
    totalPrs = 101
  } = options;

  const W = SEGMENT_WIDTH;
  const H = SEGMENT_HEIGHT;
  const AXIS_Y = SEGMENT_AXIS_Y;
  const C = getThemePalette(theme);
  const idPrefix = `acv-s${segment.segmentNumber}-${theme}`;

  const list = segment.contributors;
  const nCount = list.length;
  const includeNext = Boolean(segment.includeNextCard);

  // 卡片尺寸与水平步长精密计算，保证任意同排卡片间距充裕、所有立杆不穿过相邻卡片
  const CARD_H = 82;
  const CARD_W = includeNext || nCount >= 10 ? 256 : 264;
  const HALF_W = CARD_W / 2;
  const AVATAR_D = 44; // 圆形头像直径 44px（落在 42px ~ 46px 规格区间内）
  const AVATAR_R = AVATAR_D / 2;

  // 4 条垂直错落泳道：上高 / 上近 / 下近 / 下远
  const LANE_Y = [56, 148, 286, 378];
  const LANE_ORDER = [0, 2, 1, 3]; // 上高 -> 下近 -> 上近 -> 下远

  const firstX = includeNext ? 142 : nCount >= 10 ? 142 : 146;
  const lastX = includeNext ? 512 : nCount >= 10 ? 778 : 774;
  const stepX = nCount > 1 ? (lastX - firstX) / (nCount - 1) : 0;

  const nodes = list.map((c, idx) => {
    const x = Math.round(firstX + idx * stepX);
    const lane = LANE_ORDER[idx % LANE_ORDER.length];
    const cardY = LANE_Y[lane];
    const cardX = Math.round(x - HALF_W);
    const isAbove = lane < 2;
    const isHighFreq = Number(c.totalMergedPrs) > AMBER_PR_THRESHOLD;
    const isMultiPr = Number(c.totalMergedPrs) >= 2;
    return {
      ...c,
      localIdx: idx,
      x,
      lane,
      cardX,
      cardY,
      cardW: CARD_W,
      cardH: CARD_H,
      isAbove,
      stemStartY: isAbove ? cardY + CARD_H : AXIS_Y,
      stemEndY: isAbove ? AXIS_Y : cardY,
      dateShort: String(c.firstCreatedAt || '').slice(5, 10).replace('-', '.'),
      dateFull: String(c.firstCreatedAt || '').slice(0, 10),
      isHighFreq,
      isMultiPr
    };
  });

  const clipDefs = [];
  const stemsMarkup = [];
  const axisDotsMarkup = [];
  const cardsMarkup = [];

  for (const n of nodes) {
    const tierName = n.isHighFreq ? 'amber' : 'cyan';
    const clipId = `${idPrefix}-av-${n.localIdx}`;
    const avCx = n.cardX + 12 + AVATAR_R;
    const avCy = n.cardY + Math.round(CARD_H / 2);
    const avX = avCx - AVATAR_R;
    const avY = avCy - AVATAR_R;

    clipDefs.push(`<clipPath id="${clipId}"><circle cx="${avCx}" cy="${avCy}" r="${AVATAR_R}"/></clipPath>`);

    const stemGradId = n.isHighFreq ? `${idPrefix}-stem-amber` : `${idPrefix}-stem-cyan`;
    const stemW = n.isHighFreq ? 2.4 : 2.0; // 竖线立杆粗 2px（重点琥珀金 2.4px）
    const stemY = Math.min(n.stemStartY, n.stemEndY);
    const stemH = Math.max(2, Math.abs(n.stemEndY - n.stemStartY));
    const anchorY = n.isAbove ? n.cardY + CARD_H : n.cardY;
    const dotStroke = n.isHighFreq ? C.amberDotStroke : C.cyanDotStroke;

    stemsMarkup.push(
      `<g class="stem-group" data-login="${escapeXml(n.login)}" data-prs="${n.totalMergedPrs}" data-tier="${tierName}">` +
        (n.isHighFreq
          ? `<rect x="${(n.x - 3.6).toFixed(1)}" y="${stemY}" width="7.2" height="${stemH}" rx="3.6" fill="${C.amberStemBot}" opacity="0.22"/>`
          : '') +
        `<rect x="${(n.x - stemW / 2).toFixed(2)}" y="${stemY}" width="${stemW}" height="${stemH}" rx="${(stemW / 2).toFixed(2)}" fill="url(#${stemGradId})"/>` +
        `<circle cx="${n.x}" cy="${anchorY}" r="3.4" fill="${dotStroke}"/>` +
      `</g>`
    );

    const pulseClass = `node-pulse node-pulse-d${n.localIdx % 3}`;
    axisDotsMarkup.push(
      `<g class="axis-node" data-login="${escapeXml(n.login)}" data-prs="${n.totalMergedPrs}" data-tier="${tierName}">` +
        `<circle class="${pulseClass}" cx="${n.x}" cy="${AXIS_Y}" r="10.5" fill="none" stroke="${dotStroke}" stroke-width="1.4"/>` +
        `<circle cx="${n.x}" cy="${AXIS_Y}" r="6" fill="${C.dotCore}" stroke="${dotStroke}" stroke-width="2.4"/>` +
      `</g>`
    );

    const cardBg = n.isHighFreq ? C.amberCardBg : C.cyanCardBg;
    const cardBorder = n.isHighFreq ? C.amberCardBorder : C.cyanCardBorder;
    const loginColor = n.isHighFreq ? C.amberLogin : C.cyanLogin;
    const metaColor = n.isHighFreq ? C.amberMeta : C.cyanMeta;
    const labelColor = n.isHighFreq ? C.amberLabel : C.cyanLabel;

    const textStartX = avCx + AVATAR_R + 12;
    const loginStr = `@${n.login}`;
    const loginFontSize = loginStr.length >= 17 ? 15 : 15.5; // 全员 >= 15px Bold
    const metaStr = `#${n.firstPrNumber} · ${n.dateShort}`;
    const labelStr = n.labelEn || autoCompactLabel(n.firstPrTitle, 'en');

    // 金色双环光晕（仅 >5 PR） vs 银青单环（<= 5 PR）
    const avatarRingSvg = n.isHighFreq
      ? `<circle cx="${avCx}" cy="${avCy}" r="${AVATAR_R + 4}" fill="none" stroke="${C.amberAvatarOuter}" stroke-width="2" opacity="0.44"/>` +
        `<circle cx="${avCx}" cy="${avCy}" r="${AVATAR_R + 0.8}" fill="none" stroke="${C.amberAvatarInner}" stroke-width="2.2"/>`
      : `<circle cx="${avCx}" cy="${avCy}" r="${AVATAR_R + 0.6}" fill="none" stroke="${C.cyanAvatarRing}" stroke-width="1.8"/>`;

    const prBadgeStr = n.isHighFreq ? `★ ${n.totalMergedPrs} PRs` : n.isMultiPr ? `${n.totalMergedPrs} PRs` : '';
    const badgeW = prBadgeStr ? (n.isHighFreq ? (n.totalMergedPrs >= 10 ? 78 : 70) : 52) : 0;
    const badgeX = n.cardX + n.cardW - badgeW - 10;
    const badgeY = n.cardY + 35;

    const badgeSvg = prBadgeStr
      ? `<g class="pr-badge" data-tier="${tierName}">` +
          `<rect x="${badgeX}" y="${badgeY}" width="${badgeW}" height="20" rx="10" fill="${n.isHighFreq ? C.amberBadgeBg : C.cyanBadgeBg}" stroke="${n.isHighFreq ? C.amberBadgeBorder : C.cyanBadgeBorder}" stroke-width="1.1"/>` +
          `<text x="${badgeX + badgeW / 2}" y="${badgeY + 14}" text-anchor="middle" font-family="ui-monospace,SFMono-Regular,Menlo,Consolas,monospace" font-size="12" font-weight="700" fill="${n.isHighFreq ? C.amberBadgeText : C.cyanBadgeText}">${escapeXml(prBadgeStr)}</text>` +
        `</g>`
      : '';

    const topBarSvg = `<rect x="${n.cardX + 12}" y="${n.cardY}" width="${n.cardW - 24}" height="${n.isHighFreq ? '2.8' : '2'}" rx="1.4" fill="${n.isHighFreq ? C.amberCardTopBar : C.cyanCardTopBar}" opacity="${n.isHighFreq ? '0.96' : '0.68'}"/>`;

    cardsMarkup.push(
      `<g class="contrib-card" data-login="${escapeXml(n.login)}" data-prs="${n.totalMergedPrs}" data-tier="${tierName}">` +
        `<rect class="card-box" x="${n.cardX}" y="${n.cardY}" width="${n.cardW}" height="${n.cardH}" rx="12" ry="12" fill="${cardBg}" stroke="${cardBorder}" stroke-width="${n.isHighFreq ? '1.6' : '1.15'}"/>` +
        topBarSvg +
        `<image href="${n.avatarDataUri}" xlink:href="${n.avatarDataUri}" x="${avX}" y="${avY}" width="${AVATAR_D}" height="${AVATAR_D}" clip-path="url(#${clipId})" preserveAspectRatio="xMidYMid slice"/>` +
        avatarRingSvg +
        `<text class="card-login" x="${textStartX}" y="${n.cardY + 28}" font-family="-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'PingFang SC','Microsoft YaHei',sans-serif" font-size="${loginFontSize}" font-weight="700" fill="${loginColor}">${escapeXml(loginStr)}</text>` +
        `<text class="card-meta" x="${textStartX}" y="${n.cardY + 49}" font-family="ui-monospace,SFMono-Regular,Menlo,Consolas,monospace" font-size="12.5" font-weight="700" fill="${metaColor}">${escapeXml(metaStr)}</text>` +
        badgeSvg +
        `<text class="card-label" x="${textStartX}" y="${n.cardY + 70}" font-family="-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'PingFang SC','Microsoft YaHei',sans-serif" font-size="13" font-weight="500" fill="${labelColor}">${escapeXml(labelStr)}</text>` +
      `</g>`
    );
  }

  // 底部月份/日期刻度（13.5px Bold，相邻间距 >= 120px 避免碰撞）
  const bottomTicks = [];
  let lastTickX = -999;
  let lastTickLabel = '';
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    const isMonthBoundary = i === 0 && segment.segmentIndex === 0;
    const isDecStart = n.dateFull >= '2026-12-01' && (i === 0 || nodes[i - 1].dateFull < '2026-12-01');
    const label = isMonthBoundary ? '2026.11' : isDecStart ? '2026.12' : n.dateShort;
    const isMajor = isMonthBoundary || isDecStart || i === nodes.length - 1;
    if (label === lastTickLabel && !isMajor) continue;
    if (n.x - lastTickX < 118) continue;
    bottomTicks.push({ x: n.x, label, isMajor });
    lastTickX = n.x;
    lastTickLabel = label;
  }

  // 第 5 段最右侧预留醒目虚线立杆 + 「Awaiting Your PR · 期待你的贡献」压轴大卡片 + 色阶说明卡
  let nextSlotMarkup = '';
  if (includeNext) {
    const nx = 781;
    const cardX = 656;
    const cardW = 248;
    const topCardY = 64;
    const topCardH = 160;
    const botCardY = 294;
    const botCardH = 154;

    bottomTicks.push({ x: nx, label: 'NEXT', isMajor: true, isNext: true });

    nextSlotMarkup = `
  <g class="next-milestone-group" data-next-node="true">
    <path class="next-stem-glow" d="M${nx} ${topCardY + topCardH} L${nx} ${AXIS_Y - 12}" fill="none" stroke="${C.amberStemBot}" stroke-width="7" stroke-dasharray="6 5" stroke-linecap="round" opacity="0.26"/>
    <path class="next-stem-dash" d="M${nx} ${topCardY + topCardH} L${nx} ${AXIS_Y - 12}" fill="none" stroke="${C.nextCardBorder}" stroke-width="2.4" stroke-dasharray="6 5" stroke-linecap="round"/>
    <path class="next-stem-dash" d="M${nx} ${AXIS_Y + 12} L${nx} ${botCardY}" fill="none" stroke="${C.nextCardBorder}" stroke-width="2" stroke-dasharray="5 5" stroke-linecap="round" opacity="0.72"/>
    <circle cx="${nx}" cy="${topCardY + topCardH}" r="4" fill="${C.nextCardBorder}"/>

    <g class="next-axis-ring">
      <circle class="next-pulse-outer" cx="${nx}" cy="${AXIS_Y}" r="15" fill="none" stroke="${C.nextRingStroke}" stroke-width="1.5"/>
      <circle cx="${nx}" cy="${AXIS_Y}" r="11" fill="${C.nextRingBg}" stroke="${C.nextRingStroke}" stroke-width="2"/>
      <path d="M${nx - 4.5} ${AXIS_Y} H${nx + 4.5} M${nx} ${AXIS_Y - 4.5} V${AXIS_Y + 4.5}" stroke="${C.nextPlus}" stroke-width="2" stroke-linecap="round"/>
    </g>

    <g class="next-invite-card">
      <rect class="next-card-border" x="${cardX}" y="${topCardY}" width="${cardW}" height="${topCardH}" rx="14" ry="14" fill="${C.nextCardBg}" stroke="${C.nextCardBorder}" stroke-width="1.8" stroke-dasharray="7 4"/>
      <rect x="${cardX + 16}" y="${topCardY + 14}" width="26" height="26" rx="8" fill="${C.nextRingBg}" stroke="${C.nextRingStroke}" stroke-width="1.4"/>
      <path d="M${cardX + 24} ${topCardY + 27} H${cardX + 34} M${cardX + 29} ${topCardY + 22} V${topCardY + 32}" stroke="${C.nextPlus}" stroke-width="1.8" stroke-linecap="round"/>
      <text x="${cardX + 52}" y="${topCardY + 32}" font-family="ui-monospace,SFMono-Regular,Menlo,Consolas,monospace" font-size="12" font-weight="700" fill="${C.statAccent}">OPEN SLOT · NEXT</text>
      <text x="${cardX + 16}" y="${topCardY + 66}" font-family="-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif" font-size="16" font-weight="700" fill="${C.nextTitle}">Awaiting Your PR</text>
      <text x="${cardX + 16}" y="${topCardY + 90}" font-family="-apple-system,BlinkMacSystemFont,'PingFang SC','Microsoft YaHei',sans-serif" font-size="15.5" font-weight="700" fill="${C.nextTitleZh}">期待你的贡献</text>
      <text x="${cardX + 16}" y="${topCardY + 114}" font-family="-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif" font-size="12.5" font-weight="500" fill="${C.nextSub}">Submit a PR to claim this stem</text>
      <rect x="${cardX + 16}" y="${topCardY + 124}" width="${cardW - 32}" height="24" rx="7" fill="${C.nextChipBg}" stroke="${C.nextChipBorder}" stroke-width="1"/>
      <text x="${cardX + cardW / 2}" y="${topCardY + 140}" text-anchor="middle" font-family="ui-monospace,SFMono-Regular,Menlo,Consolas,monospace" font-size="12.5" font-weight="700" fill="${C.nextChipText}">Read CONTRIBUTING.md -&gt;</text>
    </g>

    <g class="legend-card">
      <rect x="${cardX}" y="${botCardY}" width="${cardW}" height="${botCardH}" rx="12" ry="12" fill="${C.legendBg}" stroke="${C.legendBorder}" stroke-width="1.2"/>
      <text x="${cardX + 16}" y="${botCardY + 26}" font-family="ui-monospace,SFMono-Regular,Menlo,Consolas,monospace" font-size="12.5" font-weight="700" fill="${C.legendTitle}">MILESTONE LEGEND</text>
      <circle cx="${cardX + 24}" cy="${botCardY + 56}" r="6" fill="${C.dotCore}" stroke="${C.amberDotStroke}" stroke-width="2.4"/>
      <text x="${cardX + 40}" y="${botCardY + 61}" font-family="-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif" font-size="13.5" font-weight="700" fill="${C.amberLogin}">★ &gt; 5 PRs · Amber Gold</text>
      <circle cx="${cardX + 24}" cy="${botCardY + 88}" r="6" fill="${C.dotCore}" stroke="${C.cyanDotStroke}" stroke-width="2.4"/>
      <text x="${cardX + 40}" y="${botCardY + 93}" font-family="-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif" font-size="13.5" font-weight="600" fill="${C.legendText}">1–5 PRs · Silver Cyan</text>
      <line x1="${cardX + 16}" y1="${botCardY + 112}" x2="${cardX + cardW - 16}" y2="${botCardY + 112}" stroke="${C.legendBorder}" stroke-width="1"/>
      <text x="${cardX + 16}" y="${botCardY + 136}" font-family="ui-monospace,SFMono-Regular,Menlo,Consolas,monospace" font-size="13" font-weight="700" fill="${C.statAccent}">${totalContributors} Builders · ${totalPrs} PRs</text>
    </g>
  </g>`;
  }

  const bottomTicksMarkup = bottomTicks
    .map((t) => {
      if (t.isNext) {
        return (
          `<g class="axis-tick-next">` +
            `<line x1="${t.x}" y1="468" x2="${t.x}" y2="474" stroke="${C.nextCardBorder}" stroke-width="1.8"/>` +
            `<rect x="${t.x - 32}" y="473" width="64" height="22" rx="11" fill="${C.nextChipBg}" stroke="${C.nextChipBorder}" stroke-width="1.1"/>` +
            `<text x="${t.x}" y="488.5" text-anchor="middle" font-family="ui-monospace,SFMono-Regular,Menlo,Consolas,monospace" font-size="13.5" font-weight="700" fill="${C.nextChipText}">NEXT</text>` +
          `</g>`
        );
      }
      return (
        `<g class="axis-tick">` +
          `<line x1="${t.x}" y1="468" x2="${t.x}" y2="${t.isMajor ? '475' : '473'}" stroke="${t.isMajor ? C.tickMajorText : C.tickLine}" stroke-width="${t.isMajor ? '1.6' : '1.2'}"/>` +
          `<text x="${t.x}" y="490" text-anchor="middle" font-family="ui-monospace,SFMono-Regular,Menlo,Consolas,monospace" font-size="13.5" font-weight="700" fill="${t.isMajor ? C.tickMajorText : C.tickText}">${escapeXml(t.label)}</text>` +
        `</g>`
      );
    })
    .join('\n    ');

  const axisStartX = segment.segmentIndex === 0 ? 18 : 0;
  const axisEndX = includeNext ? W - 20 : W;

  const headerLeft = `${segment.code} · ${segment.titleEn} (${segment.dateRange})`;
  const headerStat = `${totalContributors} Contributors · ${totalPrs} PRs · ${segment.segmentNumber}/${segment.totalSegments}`;

  const guideLines = LANE_Y.map(
    (ty) => `<line x1="0" y1="${ty + Math.round(CARD_H / 2)}" x2="${W}" y2="${ty + Math.round(CARD_H / 2)}" stroke="${C.gridLine}" stroke-width="1" stroke-dasharray="3 7"/>`
  ).join('\n    ');

  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${escapeXml(headerLeft)}">
  <title>${escapeXml(headerLeft)} — ${escapeXml(headerStat)}</title>
  <defs>
    <linearGradient id="${idPrefix}-axis-flow" gradientUnits="userSpaceOnUse" x1="0" y1="${AXIS_Y}" x2="${W}" y2="${AXIS_Y}">
      <stop offset="0%" stop-color="${C.axisGlowA}"/>
      <stop offset="55%" stop-color="${C.axisGlowB}"/>
      <stop offset="100%" stop-color="${includeNext ? C.axisGlowC : C.axisGlowA}"/>
    </linearGradient>
    <linearGradient id="${idPrefix}-stem-cyan" gradientUnits="userSpaceOnUse" x1="0" y1="56" x2="0" y2="460">
      <stop offset="0%" stop-color="${C.cyanStemTop}"/>
      <stop offset="50%" stop-color="${C.cyanStemBot}"/>
      <stop offset="100%" stop-color="${C.cyanStemTop}"/>
    </linearGradient>
    <linearGradient id="${idPrefix}-stem-amber" gradientUnits="userSpaceOnUse" x1="0" y1="56" x2="0" y2="460">
      <stop offset="0%" stop-color="${C.amberStemTop}"/>
      <stop offset="50%" stop-color="${C.amberStemBot}"/>
      <stop offset="100%" stop-color="${C.amberStemTop}"/>
    </linearGradient>
    ${clipDefs.join('\n    ')}
  </defs>

  <style>
    .axis-sweep {
      stroke-dasharray: 140 320;
      animation: ${idPrefix}Sweep 5.5s linear infinite;
    }
    .node-pulse {
      transform-box: fill-box;
      transform-origin: center;
      animation: ${idPrefix}Pulse 3.4s ease-in-out infinite;
    }
    .node-pulse-d1 { animation-delay: 1.1s; }
    .node-pulse-d2 { animation-delay: 2.2s; }
    .next-stem-dash {
      animation: ${idPrefix}Dash 1.8s linear infinite;
    }
    .next-pulse-outer {
      transform-box: fill-box;
      transform-origin: center;
      animation: ${idPrefix}Ripple 2.8s ease-out infinite;
    }
    @keyframes ${idPrefix}Sweep {
      0% { stroke-dashoffset: 460; }
      100% { stroke-dashoffset: 0; }
    }
    @keyframes ${idPrefix}Pulse {
      0%, 100% { opacity: 0.24; transform: scale(0.9); }
      50% { opacity: 0.72; transform: scale(1.22); }
    }
    @keyframes ${idPrefix}Dash {
      0% { stroke-dashoffset: 0; }
      100% { stroke-dashoffset: 22; }
    }
    @keyframes ${idPrefix}Ripple {
      0% { opacity: 0.78; transform: scale(0.88); }
      75% { opacity: 0; transform: scale(1.52); }
      100% { opacity: 0; transform: scale(1.52); }
    }
    @media (prefers-reduced-motion: reduce) {
      .axis-sweep, .node-pulse, .next-stem-dash, .next-pulse-outer { animation: none !important; }
    }
  </style>

  <!-- Canvas Frame -->
  <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="12" ry="12" fill="${C.bg}" stroke="${C.border}" stroke-width="1"/>

  <!-- Subtle Horizontal Lane Guides -->
  <g class="lane-guides">
    ${guideLines}
  </g>

  <!-- Top Phase Header Bar (14px ~ 16px Bold) -->
  <g class="segment-header">
    <rect x="12" y="10" width="${W - 24}" height="36" rx="9" fill="${C.headerBg}" stroke="${C.headerBorder}" stroke-width="1"/>
    <circle cx="28" cy="28" r="5" fill="${includeNext ? C.axisGlowC : C.statAccent}"/>
    <text x="42" y="33.5" font-family="-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'PingFang SC','Microsoft YaHei',sans-serif" font-size="16" font-weight="700" fill="${C.titleText}">${escapeXml(headerLeft)}</text>
    <rect x="${W - 318}" y="15" width="298" height="26" rx="13" fill="${C.statBg}" stroke="${C.statBorder}" stroke-width="1"/>
    <text x="${W - 169}" y="33" text-anchor="middle" font-family="ui-monospace,SFMono-Regular,Menlo,Consolas,monospace" font-size="14" font-weight="700" fill="${C.statText}">${escapeXml(headerStat)}</text>
  </g>

  <!-- Vertical Stems Layer -->
  <g class="stems-layer">
    ${stemsMarkup.join('\n    ')}
  </g>

  <!-- Central Horizontal Main Timeline Rail (y=258 aligned across all 5 segments, 3px thick) -->
  <g class="main-axis-layer" data-axis-y="${AXIS_Y}">
    <line x1="${axisStartX}" y1="${AXIS_Y}" x2="${axisEndX}" y2="${AXIS_Y}" stroke="${C.axisBase}" stroke-width="3" stroke-linecap="${segment.segmentIndex === 0 ? 'round' : 'butt'}"/>
    <line class="axis-sweep" x1="${axisStartX}" y1="${AXIS_Y}" x2="${axisEndX}" y2="${AXIS_Y}" stroke="url(#${idPrefix}-axis-flow)" stroke-width="3.2"/>
    ${includeNext ? `<path d="M${axisEndX - 8} ${AXIS_Y - 5.5} L${axisEndX + 2} ${AXIS_Y} L${axisEndX - 8} ${AXIS_Y + 5.5}" fill="none" stroke="${C.axisGlowC}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>` : ''}
    ${axisDotsMarkup.join('\n    ')}
  </g>

  <!-- Contributor Cards Layer -->
  <g class="cards-layer">
    ${cardsMarkup.join('\n    ')}
  </g>

  <!-- Rightmost Reserved Milestone Slot (Segment 5 only) -->
  ${nextSlotMarkup}

  <!-- Bottom Month/Date Axis Ticks (13.5px Bold) -->
  <g class="bottom-date-axis">
    <line x1="16" y1="468" x2="${W - 16}" y2="468" stroke="${C.footerRule}" stroke-width="1.2"/>
    ${bottomTicksMarkup}
  </g>
</svg>`;
}

/**
 * 保留更新的整卷兼容 SVG（contributors-timeline-dark.svg / light.svg），防历史旧引用断链
 */
function renderLegacyFullTimelineSvg(contributors, options) {
  const { theme = 'dark', totalPrs = 101 } = options;
  const C = getThemePalette(theme);
  const idPrefix = `acv-full-${theme}`;
  const CARD_W = 256;
  const CARD_H = 82;
  const AXIS_Y = 258;
  const H = 500;
  const AVATAR_D = 44;
  const AVATAR_R = 22;
  const LANE_Y = [56, 148, 286, 378];
  const LANE_ORDER = [0, 2, 1, 3];
  const LEFT_PAD = 148;
  const STEP_X = 84;

  const nodes = contributors.map((c, idx) => {
    const x = LEFT_PAD + idx * STEP_X;
    const lane = LANE_ORDER[idx % LANE_ORDER.length];
    const cardY = LANE_Y[lane];
    const cardX = Math.round(x - CARD_W / 2);
    const isAbove = lane < 2;
    const isHighFreq = Number(c.totalMergedPrs) > AMBER_PR_THRESHOLD;
    const isMultiPr = Number(c.totalMergedPrs) >= 2;
    return {
      ...c,
      idx,
      x,
      cardX,
      cardY,
      isAbove,
      isHighFreq,
      isMultiPr,
      dateShort: String(c.firstCreatedAt || '').slice(5, 10).replace('-', '.')
    };
  });

  const lastX = nodes[nodes.length - 1]?.x || LEFT_PAD;
  const nextX = lastX + 276;
  const W = nextX + 150;

  const clipDefs = [];
  const stems = [];
  const dots = [];
  const cards = [];

  for (const n of nodes) {
    const tierName = n.isHighFreq ? 'amber' : 'cyan';
    const clipId = `${idPrefix}-av-${n.idx}`;
    const avCx = n.cardX + 12 + AVATAR_R;
    const avCy = n.cardY + Math.round(CARD_H / 2);
    clipDefs.push(`<clipPath id="${clipId}"><circle cx="${avCx}" cy="${avCy}" r="${AVATAR_R}"/></clipPath>`);

    const sy1 = n.isAbove ? n.cardY + CARD_H : AXIS_Y;
    const sy2 = n.isAbove ? AXIS_Y : n.cardY;
    const dotStroke = n.isHighFreq ? C.amberDotStroke : C.cyanDotStroke;
    stems.push(
      `<rect x="${n.x - 1}" y="${Math.min(sy1, sy2)}" width="${n.isHighFreq ? 2.4 : 2}" height="${Math.abs(sy2 - sy1)}" fill="${dotStroke}"/>`
    );
    dots.push(`<circle cx="${n.x}" cy="${AXIS_Y}" r="6" fill="${C.dotCore}" stroke="${dotStroke}" stroke-width="2.4"/>`);

    const textStartX = avCx + AVATAR_R + 12;
    const loginStr = `@${n.login}`;
    const prBadgeStr = n.isHighFreq ? `★ ${n.totalMergedPrs} PRs` : n.isMultiPr ? `${n.totalMergedPrs} PRs` : '';
    const badgeW = prBadgeStr ? (n.isHighFreq ? (n.totalMergedPrs >= 10 ? 78 : 70) : 52) : 0;
    const badgeX = n.cardX + CARD_W - badgeW - 10;
    const badgeY = n.cardY + 35;

    cards.push(
      `<g class="contrib-card" data-login="${escapeXml(n.login)}" data-prs="${n.totalMergedPrs}" data-tier="${tierName}">` +
        `<rect x="${n.cardX}" y="${n.cardY}" width="${CARD_W}" height="${CARD_H}" rx="12" fill="${n.isHighFreq ? C.amberCardBg : C.cyanCardBg}" stroke="${n.isHighFreq ? C.amberCardBorder : C.cyanCardBorder}" stroke-width="${n.isHighFreq ? '1.6' : '1.1'}"/>` +
        `<image href="${n.avatarDataUri}" xlink:href="${n.avatarDataUri}" x="${avCx - AVATAR_R}" y="${avCy - AVATAR_R}" width="${AVATAR_D}" height="${AVATAR_D}" clip-path="url(#${clipId})" preserveAspectRatio="xMidYMid slice"/>` +
        `<circle cx="${avCx}" cy="${avCy}" r="${AVATAR_R + 0.8}" fill="none" stroke="${n.isHighFreq ? C.amberAvatarInner : C.cyanAvatarRing}" stroke-width="2"/>` +
        `<text x="${textStartX}" y="${n.cardY + 28}" font-family="-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif" font-size="${loginStr.length >= 17 ? 15 : 15.5}" font-weight="700" fill="${n.isHighFreq ? C.amberLogin : C.cyanLogin}">${escapeXml(loginStr)}</text>` +
        `<text x="${textStartX}" y="${n.cardY + 49}" font-family="ui-monospace,SFMono-Regular,Menlo,Consolas,monospace" font-size="12.5" font-weight="700" fill="${n.isHighFreq ? C.amberMeta : C.cyanMeta}">${escapeXml(`#${n.firstPrNumber} · ${n.dateShort}`)}</text>` +
        (prBadgeStr
          ? `<rect x="${badgeX}" y="${badgeY}" width="${badgeW}" height="20" rx="10" fill="${n.isHighFreq ? C.amberBadgeBg : C.cyanBadgeBg}" stroke="${n.isHighFreq ? C.amberBadgeBorder : C.cyanBadgeBorder}" stroke-width="1"/>` +
            `<text x="${badgeX + badgeW / 2}" y="${badgeY + 14}" text-anchor="middle" font-family="ui-monospace,SFMono-Regular,Menlo,Consolas,monospace" font-size="12" font-weight="700" fill="${n.isHighFreq ? C.amberBadgeText : C.cyanBadgeText}">${escapeXml(prBadgeStr)}</text>`
          : '') +
        `<text x="${textStartX}" y="${n.cardY + 70}" font-family="-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif" font-size="13" font-weight="500" fill="${n.isHighFreq ? C.amberLabel : C.cyanLabel}">${escapeXml(n.labelEn)}</text>` +
      `</g>`
    );
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Merged External PR Contributors Timeline">
  <title>Merged External PR Contributors Timeline (${contributors.length} Contributors · ${totalPrs} PRs)</title>
  <defs>${clipDefs.join('')}</defs>
  <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="12" fill="${C.bg}" stroke="${C.border}" stroke-width="1"/>
  <text x="24" y="34" font-family="-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif" font-size="16" font-weight="700" fill="${C.titleText}">Merged External PR Contributors Timeline · ${contributors.length} Contributors · ${totalPrs} PRs</text>
  <g>${stems.join('')}</g>
  <line x1="24" y1="${AXIS_Y}" x2="${W - 24}" y2="${AXIS_Y}" stroke="${C.axisBase}" stroke-width="3" stroke-linecap="round"/>
  <g>${dots.join('')}</g>
  <g>${cards.join('')}</g>
  <g data-next-node="true">
    <path d="M${nextX} 214 L${nextX} ${AXIS_Y - 12}" fill="none" stroke="${C.nextCardBorder}" stroke-width="2.4" stroke-dasharray="6 5"/>
    <circle cx="${nextX}" cy="${AXIS_Y}" r="11" fill="${C.nextRingBg}" stroke="${C.nextRingStroke}" stroke-width="2"/>
    <rect x="${nextX - 124}" y="70" width="248" height="144" rx="14" fill="${C.nextCardBg}" stroke="${C.nextCardBorder}" stroke-width="1.8" stroke-dasharray="7 4"/>
    <text x="${nextX}" y="120" text-anchor="middle" font-family="-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif" font-size="16" font-weight="700" fill="${C.nextTitle}">Awaiting Your PR</text>
    <text x="${nextX}" y="146" text-anchor="middle" font-family="-apple-system,BlinkMacSystemFont,'PingFang SC','Microsoft YaHei',sans-serif" font-size="15.5" font-weight="700" fill="${C.nextTitleZh}">期待你的贡献</text>
    <text x="${nextX}" y="180" text-anchor="middle" font-family="ui-monospace,SFMono-Regular,Menlo,Consolas,monospace" font-size="12.5" font-weight="700" fill="${C.nextChipText}">CONTRIBUTING.md</text>
  </g>
</svg>`;
}

export async function generateAll(argv = process.argv.slice(2)) {
  const opts = parseCliArgs(argv);

  let baseContributors = BUILTIN_BASE_CONTRIBUTORS;
  if (opts.input && fs.existsSync(opts.input)) {
    const rawJson = JSON.parse(fs.readFileSync(opts.input, 'utf8'));
    if (Array.isArray(rawJson.contributors) && rawJson.contributors.length > 0) {
      baseContributors = rawJson.contributors;
    }
  }

  // 合并最新外部采纳 PR（含 #481 @Hyshmily、#505 @ruohaoli63、#508 @buyaoqifiyiyi 及 @Leon40818 最新 PR）
  const combinedBase = mergeSupplementalPrs(baseContributors);

  // 交叉扫描 git log origin/main
  const gitScan = scanGitOriginMainContributors(opts.gitRepo, combinedBase);

  const mergedList = combinedBase.map((c) => {
    const gitSt = gitScan.statsByLogin.get(c.login);
    const curated = CURATED_LABELS[c.login];
    return {
      ...c,
      labelZh: curated ? curated.zh : autoCompactLabel(c.firstPrTitle, 'zh'),
      labelEn: curated ? curated.en : autoCompactLabel(c.firstPrTitle, 'en'),
      gitCommitsOnMain: gitSt ? gitSt.commitCount : 0,
      gitCoAuthoredCount: gitSt ? gitSt.coAuthoredCount : 0
    };
  });

  for (const extra of gitScan.extraOnlyInGit.values()) {
    if (!mergedList.some((x) => x.login.toLowerCase() === extra.login.toLowerCase())) {
      mergedList.push({
        ...extra,
        labelZh: autoCompactLabel(extra.firstPrTitle, 'zh'),
        labelEn: autoCompactLabel(extra.firstPrTitle, 'en'),
        gitCommitsOnMain: 1,
        gitCoAuthoredCount: 0
      });
    }
  }

  mergedList.sort((a, b) => {
    const ta = new Date(a.firstCreatedAt).getTime();
    const tb = new Date(b.firstCreatedAt).getTime();
    if (ta !== tb) return ta - tb;
    return (a.firstPrNumber || 999999) - (b.firstPrNumber || 999999);
  });

  const totalExternalMergedPrs = mergedList.reduce((acc, c) => acc + (Number(c.totalMergedPrs) || 0), 0);

  const avatarMap = await fetchAllAvatars(
    mergedList.map((c) => c.login),
    opts.avatarCache,
    opts.refreshAvatars
  );

  let githubAvatarCount = 0;
  let fallbackAvatarCount = 0;
  const enrichedContributors = mergedList.map((c) => {
    const av = avatarMap[c.login] || { dataUri: buildFallbackAvatarSvgDataUri(c.login), source: 'fallback-svg' };
    if (av.source === 'github') githubAvatarCount++;
    else fallbackAvatarCount++;
    return { ...c, avatarDataUri: av.dataUri, avatarSource: av.source };
  });

  const segments = partitionIntoFiveSegments(enrichedContributors);

  fs.mkdirSync(opts.outputDir, { recursive: true });
  const segmentFiles = [];

  for (const seg of segments) {
    const darkSvg = renderSegmentSvg(seg, {
      theme: 'dark',
      totalContributors: enrichedContributors.length,
      totalPrs: totalExternalMergedPrs
    });
    const lightSvg = renderSegmentSvg(seg, {
      theme: 'light',
      totalContributors: enrichedContributors.length,
      totalPrs: totalExternalMergedPrs
    });
    const darkName = `contributors-timeline-s${seg.segmentNumber}-dark.svg`;
    const lightName = `contributors-timeline-s${seg.segmentNumber}-light.svg`;
    const darkPath = path.join(opts.outputDir, darkName);
    const lightPath = path.join(opts.outputDir, lightName);
    fs.writeFileSync(darkPath, darkSvg, 'utf8');
    fs.writeFileSync(lightPath, lightSvg, 'utf8');

    if (opts.repoAssetsDir && path.resolve(opts.repoAssetsDir) !== path.resolve(opts.outputDir)) {
      fs.mkdirSync(opts.repoAssetsDir, { recursive: true });
      fs.writeFileSync(path.join(opts.repoAssetsDir, darkName), darkSvg, 'utf8');
      fs.writeFileSync(path.join(opts.repoAssetsDir, lightName), lightSvg, 'utf8');
    }

    segmentFiles.push({
      segment: seg.segmentNumber,
      count: seg.contributors.length,
      dateRange: seg.dateRange,
      dark: darkName,
      light: lightName
    });
  }

  // 同步更新整卷兼容 SVG，防旧引用断链
  const legacyDarkSvg = renderLegacyFullTimelineSvg(enrichedContributors, {
    theme: 'dark',
    totalPrs: totalExternalMergedPrs
  });
  const legacyLightSvg = renderLegacyFullTimelineSvg(enrichedContributors, {
    theme: 'light',
    totalPrs: totalExternalMergedPrs
  });
  fs.writeFileSync(path.join(opts.outputDir, 'contributors-timeline-dark.svg'), legacyDarkSvg, 'utf8');
  fs.writeFileSync(path.join(opts.outputDir, 'contributors-timeline-light.svg'), legacyLightSvg, 'utf8');
  if (opts.repoAssetsDir && path.resolve(opts.repoAssetsDir) !== path.resolve(opts.outputDir)) {
    fs.writeFileSync(path.join(opts.repoAssetsDir, 'contributors-timeline-dark.svg'), legacyDarkSvg, 'utf8');
    fs.writeFileSync(path.join(opts.repoAssetsDir, 'contributors-timeline-light.svg'), legacyLightSvg, 'utf8');
  }

  const amberContributors = enrichedContributors
    .filter((c) => Number(c.totalMergedPrs) > AMBER_PR_THRESHOLD)
    .map((c) => ({ login: c.login, totalMergedPrs: c.totalMergedPrs }));

  const summary = {
    generatedAt: new Date().toISOString(),
    outputDir: opts.outputDir,
    contributorCount: enrichedContributors.length,
    totalExternalMergedPrs,
    amberContributors,
    segmentDimensions: { width: SEGMENT_WIDTH, height: SEGMENT_HEIGHT, axisY: SEGMENT_AXIS_Y },
    segments: segmentFiles,
    avatars: { githubFetched: githubAvatarCount, fallbackSvg: fallbackAvatarCount },
    gitCrossCheck: { repo: opts.gitRepo, scannedCommits: gitScan.scannedCommits }
  };

  if (opts.metaOut) {
    fs.mkdirSync(path.dirname(opts.metaOut), { recursive: true });
    fs.writeFileSync(opts.metaOut, JSON.stringify(summary, null, 2), 'utf8');
  }

  console.log(JSON.stringify(summary, null, 2));
  return summary;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename)) {
  generateAll().catch((err) => {
    console.error('[generate-contributors-timeline] Fatal:', err);
    process.exit(1);
  });
}
