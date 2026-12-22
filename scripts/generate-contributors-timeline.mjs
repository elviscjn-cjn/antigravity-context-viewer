#!/usr/bin/env node
/**
 * README 真实采用 PR 贡献者动态可滑动竖线时间轴生成器
 *
 * 数据源：
 * 1. D:\AntigravityContextViewer\.tmp-test\real-merged-contributors.json（全量 GitHub 已合并外部 PR）
 * 2. git log origin/main（交叉扫描非维护者且非 bot 的真实外部提交者 / Co-authored-by / cherry-pick）
 *
 * 输出：
 * - contributors-timeline-dark.svg（GitHub Dark 兼容 Sanitizer 动态 SVG）
 * - contributors-timeline-light.svg（GitHub Light 兼容 Sanitizer 动态 SVG）
 * - README贡献者动态可滑动时间轴-双语真机预览台.html（单文件零外链双语真机预览台）
 */

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

const DEFAULT_JSON_INPUT =
  process.env.ACV_CONTRIBUTORS_JSON || path.join(REPO_ROOT, '..', '.tmp-test', 'real-merged-contributors.json');
const DEFAULT_GIT_SCAN_REPO = process.env.ACV_GIT_SCAN_REPO || REPO_ROOT;
const DEFAULT_AVATAR_CACHE =
  process.env.ACV_AVATAR_CACHE || path.join(REPO_ROOT, '..', '.tmp-test', 'contributors-avatar-cache-v1.json');
const DEFAULT_OUTPUT_DIR = process.env.ACV_TIMELINE_OUTPUT_DIR || path.join(REPO_ROOT, 'docs', 'assets');
const DEFAULT_REPO_ASSETS_DIR = path.join(REPO_ROOT, 'docs', 'assets');
const REPO_SLUG = 'elviscjn-cjn/antigravity-context-viewer';

// 已知 git 提交作者/邮箱到真实 GitHub login 的精确归并表（100% 来自 origin/main 提交实证）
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
  ['gxalong@gmail.com', 'Jeffgithub0029']
]);

// 维护者与仓库初始系统提交过滤集
const MAINTAINER_OR_BOT_IDENTITIES = new Set([
  'elviscjn-cjn',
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

// 基于每位贡献者真实合并 PR 标题提炼的中英文精炼贡献标签（中文 <= 16 字符，英文 <= 26 字符）
const CURATED_LABELS = {
  anyu0804: { zh: '上下文三档解锁工具集', en: 'Context Unlock Toolkit' },
  Jia131313: { zh: '客户端汉化与系统增强面板', en: 'UI Localization & Enhance' },
  x1051445024: { zh: '2.x 顶栏与 BaseWindow 适配', en: '2.x BaseWindow & Titlebar' },
  Azreal2021: { zh: '5H/周配额圆环与 CLI 探测', en: '5H/7D Quota Ring & CLI' },
  MoiraToki: { zh: '2.31 模型计价与账本同步', en: '2.31 Pricing & Ledger Sync' },
  yinshengphy: { zh: '沙箱 Preload 汉化门禁修复', en: 'Sandbox Preload Gate Fix' },
  'Andrew-liu': { zh: '主题同步与配额圆环面板', en: 'Theme Sync & Quota Panel' },
  nocoo: { zh: '弹窗边缘对齐与防微抖动', en: 'Popover Alignment Fix' },
  nokiy: { zh: '免改盘 watch 与 macOS 适配', en: 'Zero-Patch Watch & macOS' },
  'U1tr0n-Lee': { zh: '繁体中文面板译文优化', en: 'Traditional Chinese i18n' },
  JYPYYy: { zh: '修复 teamsTier 配额误判', en: 'Preserve teamsTier Status' },
  Lopution: { zh: '聚合 WSL 桌面与 CLI 用量', en: 'WSL Desktop & CLI Usage' },
  huron09280: { zh: 'macOS arm64 增强与解锁', en: 'macOS arm64 Unlock & API' },
  kyrie21z: { zh: '按模型堆叠统计与历史回填', en: 'By-Model Usage & Backfill' },
  startips: { zh: 'macOS 端口文件路径解析', en: 'macOS Port Path Resolver' },
  Tswatery: { zh: '状态分类与浅色热力图修复', en: 'Status & Heatmap Fix' },
  'Kisaragi-Mio-0127': { zh: '推荐配置按磁盘状态显示', en: 'Disk-Synced Preset Toggle' },
  feizaodemon: { zh: 'Gemini 4 Neon 共享池匹配', en: 'Gemini 4 Pool Matching' },
  yuanyang749: { zh: 'CDP 预览过滤与多源连接', en: 'CDP Origin Filter & Retry' },
  mbzmr: { zh: '设置子页路由与侧栏防挤压', en: 'Settings Route & Sidebar' },
  'rikfish163-rgb': { zh: 'Linux 全链路切号与 OAuth', en: 'Linux Account & OAuth' },
  'wenbaolu6666-design': { zh: '2.38 三层分栏与最大化解锁', en: '2.38 3-Pane & Maximize' },
  NUTTCHGROUP: { zh: '回复指令、右侧栏与记忆管理', en: 'Instructions, Dock & Mem' },
  'XiangYu-BD': { zh: '保护 macOS 签名缓存不失效', en: 'macOS Signature Guard' },
  'china-ztl': { zh: '修复 8 项设置开关持久化', en: 'Persist 8 Panel Toggles' },
  'ofri-peretz': { zh: 'CLI UI 缺失浏览器容错', en: 'CLI UI Launcher Guard' },
  keaihh0325: { zh: '侧栏右键菜单三模式切换', en: 'Sidebar Context Menu Mode' },
  c30w: { zh: '长代码块折叠与防重守护', en: 'Code Fold & Win Daemon' },
  Blackwatch927: { zh: '反代上限、免 TUN 与在线更新', en: 'Proxy, No-TUN & Updater' },
  EucalyZ: { zh: 'SQLite 热存储与冷归档提速', en: 'SQLite Hot/Cold Ledger' },
  'Norman-w': { zh: '修复 macOS 后台限速节流', en: 'macOS LaunchAgent Speed' },
  'davidfu-dev': { zh: 'VS Code 扩展同步与精简', en: 'VS Code Extension Sync' },
  Cloudy0717: { zh: '底部微标防塌缩与切号同步', en: 'Footer Badge & Acct Sync' },
  Leon40818: { zh: '配额、热力图、草稿与画廊等', en: 'Quota, Drafts & Gallery' },
  pinelliazz: { zh: '挪威语译文与 README 完善', en: 'nb-NO i18n & README Docs' },
  xiaosus001: { zh: '适配 2.40 回环与手动刷配额', en: '2.40 Loopback & Quota Fix' },
  AizawaHikaru233: { zh: '外部模型 API 与 Intel Mac', en: 'External API & Intel Mac' },
  Cshvee: { zh: 'macOS 重启保留钥匙串登录', en: 'macOS Keychain Relaunch' },
  lautumn1990: { zh: '修复开关权重与胶囊激活态', en: 'UI Toggle & Pill Active' },
  Jeffgithub0029: { zh: '新会话自动展开概览开关', en: 'Auto-Open Session Overview' }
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

function escapeHtml(str) {
  return escapeXml(str);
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

/**
 * 扫描 git log origin/main，核实非维护者、非 bot 的真实外部提交者与 Co-authored-by / cherry-pick 记录
 */
function scanGitOriginMainContributors(gitRepo, knownContributors) {
  const knownLoginMap = new Map(knownContributors.map((c) => [c.login.toLowerCase(), c.login]));
  const statsByLogin = new Map();
  const extraOnlyInGit = new Map();

  let raw = '';
  try {
    raw = execFileSync(
      'git',
      ['-C', gitRepo, 'log', 'origin/main', '--format=%H%x1f%aI%x1f%an%x1f%ae%x1f%s%x1f%b%x1e'],
      { maxBuffer: 64 * 1024 * 1024 }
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
        latestCommitAt: null,
        cherryPickNotes: []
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
        // 检测是否存在早于首个 merged PR 的 cherry-pick 提交或额外独立 PR 提交
        const prRef = subj.match(/\(#(\d+)\)|PR\s*#(\d+)/i);
        const refNum = prRef ? Number(prRef[1] || prRef[2]) : null;
        const ownerRecord = knownContributors.find((c) => c.login === canonical);
        const knownPrNums = new Set((ownerRecord?.prs || []).map((p) => p.number));
        if (refNum && !knownPrNums.has(refNum) && !st.cherryPickNotes.some((x) => x.prNumber === refNum)) {
          st.cherryPickNotes.push({
            hash: hash.slice(0, 8),
            date: dateIso.slice(0, 10),
            prNumber: refNum,
            subject: subj
          });
        } else if (
          ownerRecord &&
          dateIso.slice(0, 10) < ownerRecord.firstCreatedAt.slice(0, 10) &&
          !st.cherryPickNotes.some((x) => x.hash === hash.slice(0, 8))
        ) {
          st.cherryPickNotes.push({
            hash: hash.slice(0, 8),
            date: dateIso.slice(0, 10),
            prNumber: refNum,
            subject: subj
          });
        }
      } else if (login) {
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
        } else {
          const item = extraOnlyInGit.get(login);
          if (dateIso < item.firstCreatedAt) {
            item.firstCreatedAt = dateIso;
            item.firstMergedAt = dateIso;
            item.firstPrTitle = subj;
          }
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
        const st = ensureStat(canonical);
        st.coAuthoredCount++;
      }
    }
  }

  return { statsByLogin, extraOnlyInGit, scannedCommits };
}

function autoCompactLabel(title, lang) {
  let clean = String(title || '')
    .replace(/^(feat|fix|perf|docs|chore|refactor|style|test|i18n|ci)(\([^)]*\))?:\s*/i, '')
    .replace(/^新增:\s*/i, '')
    .replace(/\s*\(#\d+\)\s*$/g, '')
    .trim();
  const maxLen = lang === 'zh' ? 16 : 26;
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
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="${bg}"/><rect x="3" y="3" width="58" height="58" rx="11" fill="none" stroke="${fg}" stroke-opacity="0.28" stroke-width="2"/><text x="32" y="39" text-anchor="middle" font-family="ui-sans-serif,system-ui,-apple-system,Segoe UI,sans-serif" font-size="22" font-weight="700" fill="${fg}">${escapeXml(initials)}</text></svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg, 'utf8').toString('base64')}`;
}

function detectImageMimeByMagic(buf) {
  if (!buf || buf.length < 12) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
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
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }
  // WEBP: RIFF....WEBP
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
    return 'image/webp';
  }
  return null;
}

function isAllowedImageContentType(headerContentType) {
  const ct = String(headerContentType || '').split(';')[0].trim().toLowerCase();
  return ct === 'image/png' || ct === 'image/jpeg' || ct === 'image/jpg' || ct === 'image/webp';
}

function validateDataUriMagic(dataUri) {
  if (typeof dataUri !== 'string') return false;
  if (/[\r\n\s]/.test(dataUri)) return false;
  const m = dataUri.match(/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!m) return false;
  const buf = Buffer.from(m[2], 'base64');
  const magicMime = detectImageMimeByMagic(buf);
  return Boolean(magicMime && magicMime === m[1] && buf.length >= 100);
}

async function fetchFollowRedirects(startUrl, maxRedirects = 6, timeoutMs = 9000) {
  let currentUrl = startUrl;
  const redirectChain = [];
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let res;
    try {
      res = await fetch(currentUrl, {
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': 'antigravity-context-viewer-timeline-generator/1.1',
          Accept: 'image/png,image/jpeg,image/webp,*/*;q=0.8'
        }
      });
    } finally {
      clearTimeout(timer);
    }

    if ([301, 302, 303, 307, 308].includes(res.status)) {
      const loc = res.headers.get('location');
      if (!loc) throw new Error(`HTTP ${res.status} without Location header`);
      const nextUrl = new URL(loc, currentUrl).toString();
      redirectChain.push({ status: res.status, from: currentUrl, to: nextUrl });
      currentUrl = nextUrl;
      continue;
    }

    const buf = Buffer.from(await res.arrayBuffer());
    return {
      status: res.status,
      finalUrl: currentUrl,
      contentType: res.headers.get('content-type') || '',
      buf,
      redirectChain
    };
  }
  throw new Error(`Exceeded max redirects (${maxRedirects})`);
}

async function fetchOneAvatar(login) {
  const url = `https://github.com/${encodeURIComponent(login)}.png?size=64`;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const resp = await fetchFollowRedirects(url, 6, 9000);
      if (resp.status !== 200) throw new Error(`HTTP ${resp.status} at ${resp.finalUrl}`);
      if (!isAllowedImageContentType(resp.contentType)) {
        throw new Error(`Disallowed content-type: ${resp.contentType}`);
      }
      const mime = detectImageMimeByMagic(resp.buf);
      if (!mime || resp.buf.length < 100) {
        throw new Error(`Invalid image magic bytes (${resp.buf.slice(0, 8).toString('hex')})`);
      }
      const b64 = resp.buf.toString('base64').replace(/\s+/g, '');
      const dataUri = `data:${mime};base64,${b64}`;
      if (!validateDataUriMagic(dataUri)) {
        throw new Error('Encoded data URI failed self-validation');
      }
      return {
        dataUri,
        source: 'github',
        bytes: resp.buf.length,
        mime,
        finalUrl: resp.finalUrl,
        redirectHops: resp.redirectChain.length
      };
    } catch (err) {
      if (attempt === 3) {
        return {
          dataUri: buildFallbackAvatarSvgDataUri(login),
          source: 'fallback-svg',
          bytes: 0,
          mime: 'image/svg+xml',
          error: err.message
        };
      }
      await new Promise((r) => setTimeout(r, 400 * attempt));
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

  if (cachePath) {
    fs.mkdirSync(path.dirname(cachePath), { recursive: true });
    fs.writeFileSync(cachePath, JSON.stringify(cache, null, 2), 'utf8');
  }
  return results;
}

function readAssetDataUri(relPath, mime) {
  const full = path.join(REPO_ROOT, relPath);
  if (!fs.existsSync(full)) return '';
  const buf = fs.readFileSync(full);
  return `data:${mime};base64,${buf.toString('base64')}`;
}

/**
 * 计算全量 40 位贡献者 + 压轴「也期待你的 PR」节点的精密坐标布局
 * 保证 3 档阶梯高度错落排布、任意相邻同层卡片绝对零重叠、总画布宽度落在 3900~4160px
 */
function computeTimelineLayout(contributors) {
  const CARD_W = 236;
  const CARD_H = 74;
  const AXIS_Y = 356;
  const SVG_H = 452; // 增加 28px 底部留白，确保 11.11 ~ 12.22 ~ NEXT 刻度完整呼吸无任何底边截断
  const LEFT_PAD = 142;
  const BASE_STEP = 85; // 3 * 85 = 255px > CARD_W (236) + 19px 净空，确保同层卡片零重叠

  // 3 档阶梯高度（高 / 中 / 矮），垂直彼此净空 16px，避免碰撞
  const TIER_Y = [66, 156, 246];
  // 律动错落序列：高 -> 中 -> 矮 -> 高 -> 中 -> 矮，形成最均衡的建筑韵律
  const TIER_PATTERN = [0, 1, 2];

  const nodes = [];
  let cursorX = LEFT_PAD;

  for (let i = 0; i < contributors.length; i++) {
    const c = contributors[i];
    if (i > 0) {
      const prevDate = new Date(contributors[i - 1].firstCreatedAt.slice(0, 10) + 'T00:00:00Z');
      const currDate = new Date(c.firstCreatedAt.slice(0, 10) + 'T00:00:00Z');
      const diffDays = Math.max(0, Math.round((currDate - prevDate) / 86400000));
      let extraGap = 0;
      if (diffDays >= 10) extraGap = 58; // 11月20日 -> 12月3日 跨月自然呼吸间隔
      else if (diffDays >= 4) extraGap = 28;
      else if (diffDays >= 2) extraGap = 12;
      cursorX += BASE_STEP + extraGap;
    }

    const tier = TIER_PATTERN[i % TIER_PATTERN.length];
    const cardY = TIER_Y[tier];
    const cardX = Math.round(cursorX - CARD_W / 2);
    const isHighFreq = c.totalMergedPrs > 5;
    const isMultiPr = c.totalMergedPrs >= 2;

    nodes.push({
      index: i,
      ...c,
      x: Math.round(cursorX),
      tier,
      cardX,
      cardY,
      cardW: CARD_W,
      cardH: CARD_H,
      stemTopY: cardY + CARD_H,
      stemBottomY: AXIS_Y,
      dateShort: c.firstCreatedAt.slice(5, 10),
      dateFull: c.firstCreatedAt.slice(0, 10),
      isHighFreq,
      isMultiPr
    });
  }

  // 最右端压轴节点：「也期待你的 PR · 也期待你的贡献」
  const lastNode = nodes[nodes.length - 1];
  const NEXT_CARD_W = 338;
  const NEXT_CARD_H = 114;
  // 严格保证最后一位卡片右缘与压轴邀请卡左缘之间留足 34px 绝对净空（0 重叠）
  const nextX = Math.round(lastNode.x + CARD_W / 2 + NEXT_CARD_W / 2 + 34);
  const nextCardX = Math.round(nextX - NEXT_CARD_W / 2);
  const nextCardY = 104;
  const SVG_W = Math.round(nextCardX + NEXT_CARD_W + 38);

  // 计算 7 个主时间轴阶段标尺坐标（确保彼此间间距充裕，0 重叠）
  const findFirstIdxByDatePrefix = (minDate) => {
    const idx = nodes.findIndex((n) => n.dateFull >= minDate);
    return idx >= 0 ? idx : nodes.length - 1;
  };
  const idxNovMid = findFirstIdxByDatePrefix('2026-11-14');
  const idxNovEnd = nodes.findIndex((n) => n.dateFull === '2026-11-20');
  const idxDecStart = findFirstIdxByDatePrefix('2026-12-03');
  const idxDecEarlyMid = findFirstIdxByDatePrefix('2026-12-06');
  const idxDecMid = findFirstIdxByDatePrefix('2026-12-13');
  const idxDec22 = nodes.length - 1;

  const lateNovX =
    idxNovEnd >= 0 && idxDecStart > idxNovEnd
      ? Math.round((nodes[idxNovEnd].x + nodes[idxDecStart].x) / 2)
      : Math.round(nodes[Math.min(18, nodes.length - 1)].x + 48);

  const milestones = [
    { id: 'nov-start', x: 58, zh: '2026.11', en: '2026.11', kind: 'major' },
    { id: 'nov-mid', x: nodes[idxNovMid].x, zh: '11月中旬', en: 'Mid Nov', kind: 'phase' },
    { id: 'nov-late', x: lateNovX, zh: '11月下旬', en: 'Late Nov', kind: 'phase' },
    { id: 'dec-early', x: nodes[idxDecEarlyMid].x, zh: '12月上旬', en: 'Early Dec', kind: 'phase' },
    { id: 'dec-mid', x: nodes[idxDecMid].x, zh: '12月中旬', en: 'Mid Dec', kind: 'phase' },
    { id: 'dec-22', x: nodes[idxDec22].x, zh: '12.22', en: 'Dec 22', kind: 'major' },
    { id: 'next', x: nextX, zh: 'NEXT', en: 'NEXT', kind: 'next' }
  ];

  // 计算不重叠的小日期刻度（避开主阶段文字坐标，且相邻日期刻度间隔 >= 150px）
  const minorDateTicks = [];
  let lastMinorX = -999;
  let lastDateStr = '';
  for (const n of nodes) {
    if (n.dateShort === lastDateStr) continue;
    const tooCloseToMilestone = milestones.some((m) => Math.abs(m.x - n.x) < 76);
    if (tooCloseToMilestone) continue;
    if (n.x - lastMinorX < 150) continue;
    minorDateTicks.push({ x: n.x, label: n.dateShort.replace('-', '.') });
    lastMinorX = n.x;
    lastDateStr = n.dateShort;
  }

  return {
    SVG_W,
    SVG_H,
    AXIS_Y,
    CARD_W,
    CARD_H,
    TIER_Y,
    nodes,
    nextNode: {
      x: nextX,
      cardX: nextCardX,
      cardY: nextCardY,
      cardW: NEXT_CARD_W,
      cardH: NEXT_CARD_H,
      stemTopY: nextCardY + NEXT_CARD_H,
      stemBottomY: AXIS_Y
    },
    milestones,
    minorDateTicks,
    decStartX: nodes[idxDecStart]?.x || 1800
  };
}

/**
 * 渲染原生动态 SVG（兼容 GitHub Sanitizer：无 script、无外链、无 foreignObject，纯 CSS @keyframes）
 * @param {object} layout
 * @param {object} options { theme: 'dark'|'light', lang: 'en'|'zh', bilingualFooter?: boolean, idPrefix?: string, totalPrs: number }
 */
function renderTimelineSvg(layout, options) {
  const {
    theme = 'dark',
    lang = 'en',
    bilingualFooter = false,
    idPrefix = `${theme}-${lang}`,
    totalPrs = 84
  } = options;

  const isDark = theme === 'dark';
  const isZh = lang === 'zh';

  // 严格通过 WCAG >= 4.8:1 对比度校准的深浅双套工程配色板（无紫蓝渐变）
  const C = isDark
    ? {
        bg: '#0d1117',
        bgOuterBorder: '#21262d',
        gridLine: '#1b222c',
        axisBase: '#30363d',
        axisPulseA: '#2dd4bf',
        axisPulseB: '#58a6ff',
        axisPulseC: '#f0b429',
        titleText: '#f0f6fc',
        subText: '#9eaab8',
        statBg: '#161b22',
        statBorder: '#30363d',
        statText: '#c9d1d9',
        statAccent: '#56d4dd',
        hintBg: '#13222a',
        hintBorder: '#1f4d57',
        hintText: '#7ce8dd',
        stemNormalTop: '#38bdf8',
        stemNormalBot: '#2dd4bf',
        stemMultiTop: '#58a6ff',
        stemMultiBot: '#2dd4bf',
        stemHighTop: '#fcd34d',
        stemHighBot: '#f59e0b',
        cardBg: '#161b22',
        cardBorder: '#30363d',
        cardHighBg: '#191915',
        cardHighBorder: '#7c5d19',
        avatarRing: '#30363d',
        avatarHighRing: '#9a7320',
        loginText: '#f0f6fc',
        metaText: '#79c0ff',
        metaHighText: '#f6c85f',
        labelText: '#b1bac4',
        badgeMultiBg: '#112f39',
        badgeMultiBorder: '#1f5a6b',
        badgeMultiText: '#7ce8dd',
        badgeHighBg: '#362608',
        badgeHighBorder: '#8c6614',
        badgeHighText: '#ffd670',
        dotCore: '#0d1117',
        dotRingNormal: '#38bdf8',
        dotRingHigh: '#fbbf24',
        tickLine: '#48525e',
        milestoneText: '#adb8c6',
        milestoneMajorText: '#f0f6fc',
        minorDateText: '#9aa4b0',
        nextStemA: '#fcd34d',
        nextStemB: '#2dd4bf',
        nextStemSolid: '#fbbf24',
        nextStemGlow: '#f59e0b',
        nextCardBg: '#121b22',
        nextCardBorder: '#d4a537',
        nextEyebrowText: '#7ce8dd',
        nextTitleText: '#f8fafc',
        nextSubText: '#c9d4e0',
        nextChipBg: '#332409',
        nextChipBorder: '#8e6815',
        nextChipText: '#ffd670',
        nextBadgeBg: '#2b2009',
        nextBadgeStroke: '#f0b429',
        nextPlus: '#ffd670',
        nextAxisBg: '#2e2208',
        nextAxisBorder: '#9a7118',
        nextAxisText: '#ffd670'
      }
    : {
        bg: '#ffffff',
        bgOuterBorder: '#d0d7de',
        gridLine: '#eef2f6',
        axisBase: '#bcc6d0',
        axisPulseA: '#0f766e',
        axisPulseB: '#0369a1',
        axisPulseC: '#b45309',
        titleText: '#1f2328',
        subText: '#424a53',
        statBg: '#f6f8fa',
        statBorder: '#d0d7de',
        statText: '#24292f',
        statAccent: '#0f766e',
        hintBg: '#edf7f6',
        hintBorder: '#99d5ce',
        hintText: '#0f514b',
        stemNormalTop: '#2563eb',
        stemNormalBot: '#1d4ed8',
        stemMultiTop: '#1d4ed8',
        stemMultiBot: '#2563eb',
        stemHighTop: '#b45309',
        stemHighBot: '#d97706',
        cardBg: '#ffffff',
        cardBorder: '#d0d7de',
        cardHighBg: '#fffdf7',
        cardHighBorder: '#d97706',
        avatarRing: '#d0d7de',
        avatarHighRing: '#d97706',
        loginText: '#1f2328',
        metaText: '#0550ae',
        metaHighText: '#92400e',
        labelText: '#424a53',
        badgeMultiBg: '#e0f2fe',
        badgeMultiBorder: '#7dd3fc',
        badgeMultiText: '#075985',
        badgeHighBg: '#fef3c7',
        badgeHighBorder: '#f59e0b',
        badgeHighText: '#78350f',
        dotCore: '#ffffff',
        dotRingNormal: '#2563eb',
        dotRingHigh: '#b45309',
        tickLine: '#8c98a8',
        milestoneText: '#3b4450',
        milestoneMajorText: '#1f2328',
        minorDateText: '#424a53',
        nextStemA: '#b45309',
        nextStemB: '#2563eb',
        nextStemSolid: '#b45309',
        nextStemGlow: '#d97706',
        nextCardBg: '#fffbeb',
        nextCardBorder: '#b45309',
        nextEyebrowText: '#0f514b',
        nextTitleText: '#1f2328',
        nextSubText: '#424a53',
        nextChipBg: '#92400e',
        nextChipBorder: '#78350f',
        nextChipText: '#ffffff',
        nextBadgeBg: '#fef3c7',
        nextBadgeStroke: '#b45309',
        nextPlus: '#78350f',
        nextAxisBg: '#fef3c7',
        nextAxisBorder: '#d97706',
        nextAxisText: '#78350f'
      };

  const { SVG_W, SVG_H, AXIS_Y, nodes, nextNode, milestones, minorDateTicks } = layout;
  const count = nodes.length;
  const firstDate = nodes[0]?.dateFull.replace(/-/g, '.') || '2026.11.11';
  const lastDate = nodes[nodes.length - 1]?.dateFull.replace(/-/g, '.') || '2026.12.22';

  const headerTitle = isZh
    ? '真实已合并外部 PR 贡献者时间轴'
    : 'Merged External PR Contributors Timeline';
  const headerStat = isZh
    ? `${count} 位真实外部贡献者 · ${totalPrs} 笔已合并 PR · ${firstDate} – ${lastDate}`
    : `${count} External Contributors · ${totalPrs} Merged PRs · ${firstDate} – ${lastDate}`;
  const scrollHint = isZh ? '左右滑动长卷 · 查看全部竖线 ->' : 'Scroll horizontally to explore ->';

  // 压轴邀请卡文案（严格按工单原话）
  const nextTitle = isZh
    ? '也期待你的 PR · 也期待你的贡献'
    : 'Awaiting Your PR · Awaiting Your Contribution';
  const nextSub = isZh
    ? '下一根竖线为你预留 · 提交代码共建即可点亮专属时间坐标'
    : 'Pull the next vertical milestone line onto this axis -> CONTRIBUTING.md';
  const nextEyebrow = isZh
    ? 'OPEN MILESTONE · 预留坐标'
    : bilingualFooter
      ? 'OPEN MILESTONE · 也期待你的 PR · 也期待你的贡献'
      : 'OPEN MILESTONE · NEXT AXIS COORDINATE';
  const nextChipText = isZh ? '阅读 CONTRIBUTING.md 参与共建 ->' : 'Read CONTRIBUTING.md & Open PR ->';

  const clipDefs = [];
  const stemsMarkup = [];
  const axisDotsMarkup = [];
  const cardsMarkup = [];

  for (const n of nodes) {
    const clipId = `${idPrefix}-av-${n.index}`;
    const avX = n.cardX + 10;
    const avY = n.cardY + 12;
    clipDefs.push(
      `<clipPath id="${clipId}"><rect x="${avX}" y="${avY}" width="28" height="28" rx="7" ry="7"/></clipPath>`
    );

    const stemGradId = n.isHighFreq
      ? `${idPrefix}-stem-high`
      : n.isMultiPr
        ? `${idPrefix}-stem-multi`
        : `${idPrefix}-stem-norm`;
    const stemW = n.isHighFreq ? 2.6 : n.isMultiPr ? 2.2 : 2.0;
    const haloW = n.isHighFreq ? 6.4 : 5.2;
    const stemH = Math.max(1, n.stemBottomY - n.stemTopY);
    const stemOpacity = isDark
      ? (n.isHighFreq ? '0.98' : n.isMultiPr ? '0.94' : '0.88')
      : (n.isHighFreq ? '0.95' : n.isMultiPr ? '0.88' : '0.82');
    const haloOpacity = isDark
      ? (n.isHighFreq ? '0.28' : '0.20')
      : (n.isHighFreq ? '0.18' : '0.14');
    const dotRingColor = n.isHighFreq ? C.dotRingHigh : C.dotRingNormal;
    const pulseClass = `node-pulse node-pulse-d${n.index % 3}`;

    // 垂直立柱采用实体 <rect> + userSpaceOnUse 渐变，避免零宽 <line> objectBoundingBox 渐变隐身问题
    stemsMarkup.push(
      `<g class="stem-group" data-login="${escapeXml(n.login)}">` +
        `<rect class="stem-halo" x="${(n.x - haloW / 2).toFixed(2)}" y="${n.stemTopY}" width="${haloW}" height="${stemH}" rx="${(haloW / 2).toFixed(2)}" fill="url(#${stemGradId})" opacity="${haloOpacity}"/>` +
        `<rect class="stem-core" x="${(n.x - stemW / 2).toFixed(2)}" y="${n.stemTopY}" width="${stemW}" height="${stemH}" rx="${(stemW / 2).toFixed(2)}" fill="url(#${stemGradId})" opacity="${stemOpacity}"/>` +
        `<circle cx="${n.x}" cy="${n.stemTopY}" r="${n.isHighFreq ? '3.4' : '3'}" fill="${dotRingColor}"/>` +
      `</g>`
    );

    // 主轴节点微呼吸圆环与实心轴点
    axisDotsMarkup.push(
      `<g class="axis-node" data-login="${escapeXml(n.login)}">` +
        `<line x1="${n.x}" y1="${AXIS_Y + 4}" x2="${n.x}" y2="${AXIS_Y + 9}" stroke="${C.tickLine}" stroke-width="1"/>` +
        `<circle class="${pulseClass}" cx="${n.x}" cy="${AXIS_Y}" r="${n.isHighFreq ? '6.5' : '5.2'}" fill="none" stroke="${dotRingColor}" stroke-width="1.2"/>` +
        `<circle cx="${n.x}" cy="${AXIS_Y}" r="${n.isHighFreq ? '4.2' : '3.3'}" fill="${C.dotCore}" stroke="${dotRingColor}" stroke-width="1.8"/>` +
      `</g>`
    );

    // 卡片内容计算
    const cardFill = n.isHighFreq ? C.cardHighBg : C.cardBg;
    const cardStroke = n.isHighFreq ? C.cardHighBorder : C.cardBorder;
    const avStroke = n.isHighFreq ? C.avatarHighRing : C.avatarRing;
    const metaColor = n.isHighFreq ? C.metaHighText : C.metaText;

    const textStartX = n.cardX + 47;
    const loginStr = `@${n.login}`;
    const prBadgeStr = n.isMultiPr ? `${n.totalMergedPrs} PRs` : '';
    const badgeW = prBadgeStr ? (n.totalMergedPrs >= 10 ? 48 : 42) : 0;
    const badgeX = n.cardX + n.cardW - badgeW - 9;
    const badgeY = n.cardY + 11;

    // 针对超长用户名微调字号，保证 100% 永不与胶囊相撞
    const availLoginW = (prBadgeStr ? badgeX - 5 : n.cardX + n.cardW - 10) - textStartX;
    const estLoginW = loginStr.length * 7.25;
    const loginFontSize = estLoginW > availLoginW ? 11.2 : 12.2;

    const metaStr = `#${n.firstPrNumber} · ${n.dateShort}`;
    const labelStr = isZh ? n.labelZh : n.labelEn;

    const badgeSvg = prBadgeStr
      ? `<g class="pr-count-pill">` +
          `<rect x="${badgeX}" y="${badgeY}" width="${badgeW}" height="17" rx="8.5" fill="${n.isHighFreq ? C.badgeHighBg : C.badgeMultiBg}" stroke="${n.isHighFreq ? C.badgeHighBorder : C.badgeMultiBorder}" stroke-width="0.9"/>` +
          `<text x="${badgeX + badgeW / 2}" y="${badgeY + 12}" text-anchor="middle" font-family="ui-monospace,SFMono-Regular,Menlo,Consolas,monospace" font-size="9.6" font-weight="700" fill="${n.isHighFreq ? C.badgeHighText : C.badgeMultiText}">${escapeXml(prBadgeStr)}</text>` +
        `</g>`
      : '';

    const topAccentBar = n.isHighFreq
      ? `<rect x="${n.cardX + 10}" y="${n.cardY}" width="${n.cardW - 20}" height="2" rx="1" fill="${C.stemHighTop}" opacity="0.9"/>`
      : '';

    cardsMarkup.push(
      `<g class="contrib-card" data-login="${escapeXml(n.login)}" data-index="${n.index}" data-x="${n.x}">` +
        `<rect class="card-box" x="${n.cardX}" y="${n.cardY}" width="${n.cardW}" height="${n.cardH}" rx="10" ry="10" fill="${cardFill}" stroke="${cardStroke}" stroke-width="${n.isHighFreq ? '1.35' : '1'}"/>` +
        topAccentBar +
        `<image href="${n.avatarDataUri}" xlink:href="${n.avatarDataUri}" x="${avX}" y="${avY}" width="28" height="28" clip-path="url(#${clipId})" preserveAspectRatio="xMidYMid slice"/>` +
        `<rect x="${avX}" y="${avY}" width="28" height="28" rx="7" ry="7" fill="none" stroke="${avStroke}" stroke-width="1"/>` +
        `<text class="card-login" x="${textStartX}" y="${n.cardY + 23.5}" font-family="-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'PingFang SC','Microsoft YaHei',sans-serif" font-size="${loginFontSize}" font-weight="600" fill="${C.loginText}">${escapeXml(loginStr)}</text>` +
        badgeSvg +
        `<text class="card-meta" x="${textStartX}" y="${n.cardY + 40}" font-family="ui-monospace,SFMono-Regular,Menlo,Consolas,monospace" font-size="10.4" font-weight="600" fill="${metaColor}">${escapeXml(metaStr)}</text>` +
        `<text class="card-label" x="${n.cardX + 11}" y="${n.cardY + 60.5}" font-family="-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'PingFang SC','Microsoft YaHei',sans-serif" font-size="11" font-weight="400" fill="${C.labelText}">${escapeXml(labelStr)}</text>` +
      `</g>`
    );
  }

  // 主轴 7 个阶段标尺 + 辅日期刻度（留足底部 56px 呼吸空间，绝无底边截断）
  const axisTicksMarkup = [];
  for (const m of milestones) {
    const label = isZh ? m.zh : m.en;
    if (m.kind === 'next') {
      axisTicksMarkup.push(
        `<g class="axis-milestone axis-milestone-next">` +
          `<rect x="${m.x - 26}" y="${AXIS_Y + 20}" width="52" height="20" rx="10" fill="${C.nextAxisBg}" stroke="${C.nextAxisBorder}" stroke-width="1.1"/>` +
          `<text x="${m.x}" y="${AXIS_Y + 33.5}" text-anchor="middle" font-family="ui-monospace,SFMono-Regular,Menlo,Consolas,monospace" font-size="10.4" font-weight="700" letter-spacing="0.6" fill="${C.nextAxisText}">${escapeXml(label)}</text>` +
        `</g>`
      );
    } else {
      const tickH = m.kind === 'major' ? 13 : 9;
      axisTicksMarkup.push(
        `<g class="axis-milestone">` +
          `<line x1="${m.x}" y1="${AXIS_Y + 3}" x2="${m.x}" y2="${AXIS_Y + tickH}" stroke="${m.kind === 'major' ? C.milestoneMajorText : C.tickLine}" stroke-width="${m.kind === 'major' ? '1.5' : '1.1'}"/>` +
          `<text x="${m.x}" y="${AXIS_Y + 33}" text-anchor="middle" font-family="-apple-system,BlinkMacSystemFont,'Segoe UI','PingFang SC','Microsoft YaHei',sans-serif" font-size="${m.kind === 'major' ? '11.4' : '10.8'}" font-weight="${m.kind === 'major' ? '700' : '600'}" fill="${m.kind === 'major' ? C.milestoneMajorText : C.milestoneText}">${escapeXml(label)}</text>` +
        `</g>`
      );
    }
  }
  for (const t of minorDateTicks) {
    axisTicksMarkup.push(
      `<text class="axis-minor-date" x="${t.x}" y="${AXIS_Y + 32}" text-anchor="middle" font-family="ui-monospace,SFMono-Regular,Menlo,Consolas,monospace" font-size="10" font-weight="600" fill="${C.minorDateText}">${escapeXml(t.label)}</text>`
    );
  }

  // 右侧压轴节点：「也期待你的 PR · 也期待你的贡献」高对比实色琥珀金虚线立柱 + 发光 + 号轴心圆环 + 诚意开放邀请卡
  const nx = nextNode.x;
  const ncx = nextNode.cardX;
  const ncy = nextNode.cardY;
  const ncw = nextNode.cardW;
  const nch = nextNode.cardH;
  const nextTitleFontSize = isZh ? 14.2 : 12.6;
  const nextSubFontSize = isZh ? 10.6 : 9.4;

  const nextSectionMarkup = `
  <g class="next-milestone-group" data-next-node="true">
    <path class="next-stem-glow" d="M${nx} ${nextNode.stemTopY} L${nx} ${AXIS_Y - 12}" fill="none" stroke="${C.nextStemGlow}" stroke-width="7.2" stroke-dasharray="6 4" stroke-linecap="round" opacity="${isDark ? '0.28' : '0.20'}"/>
    <path class="next-stem-dash" d="M${nx} ${nextNode.stemTopY} L${nx} ${AXIS_Y - 12}" fill="none" stroke="${C.nextStemSolid}" stroke-width="2.6" stroke-dasharray="6 4" stroke-linecap="round" opacity="${isDark ? '0.98' : '0.94'}"/>
    <circle cx="${nx}" cy="${nextNode.stemTopY}" r="4" fill="${C.nextStemSolid}"/>

    <g class="next-axis-ring">
      <circle class="next-pulse-outer" cx="${nx}" cy="${AXIS_Y}" r="14" fill="none" stroke="${C.nextBadgeStroke}" stroke-width="1.2"/>
      <circle class="next-pulse-inner" cx="${nx}" cy="${AXIS_Y}" r="10.5" fill="${C.nextBadgeBg}" stroke="${C.nextBadgeStroke}" stroke-width="1.6"/>
      <path d="M${nx - 4.2} ${AXIS_Y} H${nx + 4.2} M${nx} ${AXIS_Y - 4.2} V${AXIS_Y + 4.2}" stroke="${C.nextPlus}" stroke-width="1.8" stroke-linecap="round"/>
    </g>

    <g class="next-invite-card">
      <rect x="${ncx}" y="${ncy}" width="${ncw}" height="${nch}" rx="12" ry="12" fill="${C.nextCardBg}" stroke="${C.nextCardBorder}" stroke-width="1.5" stroke-dasharray="6 4" class="next-card-border"/>
      <rect x="${ncx + 14}" y="${ncy + 13}" width="24" height="24" rx="7" fill="${C.nextBadgeBg}" stroke="${C.nextBadgeStroke}" stroke-width="1.2"/>
      <path d="M${ncx + 21} ${ncy + 25} H${ncx + 31} M${ncx + 26} ${ncy + 20} V${ncy + 30}" stroke="${C.nextPlus}" stroke-width="1.6" stroke-linecap="round"/>
      <text x="${ncx + 47}" y="${ncy + 28.5}" font-family="ui-monospace,SFMono-Regular,Menlo,Consolas,monospace" font-size="9.6" font-weight="700" letter-spacing="0.4" fill="${C.nextEyebrowText}">${escapeXml(nextEyebrow)}</text>
      <text x="${ncx + 14}" y="${ncy + 56}" font-family="-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'PingFang SC','Microsoft YaHei',sans-serif" font-size="${nextTitleFontSize}" font-weight="700" fill="${C.nextTitleText}">${escapeXml(nextTitle)}</text>
      <text x="${ncx + 14}" y="${ncy + 75.5}" font-family="-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'PingFang SC','Microsoft YaHei',sans-serif" font-size="${nextSubFontSize}" font-weight="500" fill="${C.nextSubText}">${escapeXml(nextSub)}</text>
      <rect x="${ncx + 14}" y="${ncy + 86}" width="${ncw - 28}" height="19" rx="6" fill="${C.nextChipBg}" stroke="${C.nextChipBorder}" stroke-width="0.9"/>
      <text x="${ncx + ncw / 2}" y="${ncy + 99}" text-anchor="middle" font-family="ui-monospace,SFMono-Regular,Menlo,Consolas,monospace" font-size="10.2" font-weight="600" fill="${C.nextChipText}">${escapeXml(nextChipText)}</text>
    </g>
  </g>`;

  // 水平三层辅助基准参考线（极淡精密仪器感）
  const guideLines = layout.TIER_Y.map(
    (ty) => `<line x1="28" y1="${ty + 37}" x2="${SVG_W - 28}" y2="${ty + 37}" stroke="${C.gridLine}" stroke-width="1" stroke-dasharray="2 6"/>`
  ).join('\n    ');

  // 顶栏状态胶囊尺寸自适应（留足左右呼吸边距）+ 长卷中后段阶段浮标（确保滑动到任意位置顶部都有清晰坐标）
  const statW = isZh ? 368 : 408;
  const hintW = isZh ? 216 : 226;
  const statX = isZh ? 292 : 362;
  const chapterBadges = [
    {
      x: 1180,
      w: isZh ? 256 : 268,
      text: isZh ? 'PHASE 02 · 11月中下旬多端适配与性能打磨' : 'PHASE 02 · Mid-Late Nov Cross-Platform Polish'
    },
    {
      x: 2040,
      w: isZh ? 268 : 284,
      text: isZh ? 'PHASE 03 · 12月上旬多模型、Linux 与热存储爆发' : 'PHASE 03 · Early Dec Multi-Model & SQLite Surge'
    },
    {
      x: 2940,
      w: isZh ? 266 : 278,
      text: isZh ? 'PHASE 04 · 12月中下旬高频冲刺与外部 API 扩展' : 'PHASE 04 · Mid-Late Dec Sprint & External APIs'
    },
    {
      x: Math.max(3520, nextNode.cardX - 180),
      w: isZh ? 252 : 268,
      text: isZh ? 'NEXT MILESTONE · 最右端预留你的 PR 坐标 ->' : 'NEXT MILESTONE · Rightmost Slot Reserved ->'
    }
  ]
    .map(
      (b) =>
        `<g class="chapter-ribbon">` +
          `<rect x="${b.x}" y="17" width="${b.w}" height="22" rx="11" fill="${C.statBg}" stroke="${C.statBorder}" stroke-width="1"/>` +
          `<text x="${b.x + b.w / 2}" y="31.5" text-anchor="middle" font-family="-apple-system,BlinkMacSystemFont,'Segoe UI','PingFang SC','Microsoft YaHei',sans-serif" font-size="10.4" font-weight="600" fill="${C.statText}">${escapeXml(b.text)}</text>` +
        `</g>`
    )
    .join('\n    ');

  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${SVG_W}" height="${SVG_H}" viewBox="0 0 ${SVG_W} ${SVG_H}" role="img" aria-label="${escapeXml(headerTitle)}">
  <title>${escapeXml(headerTitle)} (${escapeXml(headerStat)})</title>
  <defs>
    <!-- 显式使用 userSpaceOnUse 避免纯垂直/纯水平线段在 objectBoundingBox 零宽/零高时退化不渲染 -->
    <linearGradient id="${idPrefix}-axis-pulse" gradientUnits="userSpaceOnUse" x1="28" y1="${AXIS_Y}" x2="${SVG_W - 28}" y2="${AXIS_Y}">
      <stop offset="0%" stop-color="${C.axisPulseA}"/>
      <stop offset="48%" stop-color="${C.axisPulseB}"/>
      <stop offset="86%" stop-color="${C.axisPulseA}"/>
      <stop offset="100%" stop-color="${C.axisPulseC}"/>
    </linearGradient>
    <linearGradient id="${idPrefix}-stem-norm" gradientUnits="userSpaceOnUse" x1="0" y1="${AXIS_Y}" x2="0" y2="120">
      <stop offset="0%" stop-color="${C.stemNormalBot}"/>
      <stop offset="100%" stop-color="${C.stemNormalTop}"/>
    </linearGradient>
    <linearGradient id="${idPrefix}-stem-multi" gradientUnits="userSpaceOnUse" x1="0" y1="${AXIS_Y}" x2="0" y2="120">
      <stop offset="0%" stop-color="${C.stemMultiBot}"/>
      <stop offset="100%" stop-color="${C.stemMultiTop}"/>
    </linearGradient>
    <linearGradient id="${idPrefix}-stem-high" gradientUnits="userSpaceOnUse" x1="0" y1="${AXIS_Y}" x2="0" y2="120">
      <stop offset="0%" stop-color="${C.stemHighBot}"/>
      <stop offset="100%" stop-color="${C.stemHighTop}"/>
    </linearGradient>
    <linearGradient id="${idPrefix}-next-stem" gradientUnits="userSpaceOnUse" x1="0" y1="${AXIS_Y}" x2="0" y2="${nextNode.stemTopY}">
      <stop offset="0%" stop-color="${C.nextStemB}"/>
      <stop offset="55%" stop-color="${C.nextStemA}"/>
      <stop offset="100%" stop-color="${C.nextStemA}"/>
    </linearGradient>
    ${clipDefs.join('\n    ')}
  </defs>

  <style>
    .axis-flow {
      stroke-dasharray: 160 660;
      animation: ${idPrefix}AxisSweep 7.5s linear infinite;
    }
    .node-pulse {
      transform-box: fill-box;
      transform-origin: center;
      animation: ${idPrefix}NodeBreath 3.6s ease-in-out infinite;
    }
    .node-pulse-d1 { animation-delay: 1.2s; }
    .node-pulse-d2 { animation-delay: 2.4s; }
    .next-stem-dash {
      animation: ${idPrefix}DashRise 1.8s linear infinite;
    }
    .next-pulse-outer {
      transform-box: fill-box;
      transform-origin: center;
      animation: ${idPrefix}NextRipple 2.8s ease-out infinite;
    }
    .next-card-border {
      animation: ${idPrefix}NextGlow 3.2s ease-in-out infinite;
    }
    @keyframes ${idPrefix}AxisSweep {
      0% { stroke-dashoffset: 820; }
      100% { stroke-dashoffset: 0; }
    }
    @keyframes ${idPrefix}NodeBreath {
      0%, 100% { opacity: 0.22; transform: scale(0.92); }
      50% { opacity: 0.72; transform: scale(1.24); }
    }
    @keyframes ${idPrefix}DashRise {
      0% { stroke-dashoffset: 0; }
      100% { stroke-dashoffset: 22; }
    }
    @keyframes ${idPrefix}NextRipple {
      0% { opacity: 0.75; transform: scale(0.85); }
      75% { opacity: 0; transform: scale(1.55); }
      100% { opacity: 0; transform: scale(1.55); }
    }
    @keyframes ${idPrefix}NextGlow {
      0%, 100% { stroke-opacity: 0.72; }
      50% { stroke-opacity: 1; }
    }
    @media (prefers-reduced-motion: reduce) {
      .axis-flow, .node-pulse, .next-stem-dash, .next-pulse-outer, .next-card-border {
        animation: none !important;
      }
    }
  </style>

  <!-- Canvas Frame -->
  <rect x="0.5" y="0.5" width="${SVG_W - 1}" height="${SVG_H - 1}" rx="12" ry="12" fill="${C.bg}" stroke="${C.bgOuterBorder}" stroke-width="1"/>

  <!-- Subtle Horizontal Elevation Reference Guides -->
  <g class="elevation-guides">
    ${guideLines}
  </g>

  <!-- Header Strip -->
  <g class="timeline-header">
    <g transform="translate(24, 17)">
      <rect x="0" y="0" width="22" height="22" rx="6" fill="${C.statBg}" stroke="${C.statBorder}" stroke-width="1"/>
      <path d="M5.5 15.5 H16.5 M8 15.5 V9 M11 15.5 V6.5 M14 15.5 V11" stroke="${C.statAccent}" stroke-width="1.5" stroke-linecap="round"/>
    </g>
    <text x="55" y="33" font-family="-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'PingFang SC','Microsoft YaHei',sans-serif" font-size="14" font-weight="700" fill="${C.titleText}">${escapeXml(headerTitle)}</text>
    <rect x="${statX}" y="17" width="${statW}" height="22" rx="11" fill="${C.statBg}" stroke="${C.statBorder}" stroke-width="1"/>
    <text x="${statX + statW / 2}" y="31.5" text-anchor="middle" font-family="ui-monospace,SFMono-Regular,Menlo,Consolas,monospace" font-size="10.5" font-weight="600" fill="${C.statText}">${escapeXml(headerStat)}</text>
    <rect x="${statX + statW + 14}" y="17" width="${hintW}" height="22" rx="11" fill="${C.hintBg}" stroke="${C.hintBorder}" stroke-width="1"/>
    <text x="${statX + statW + 14 + hintW / 2}" y="31.5" text-anchor="middle" font-family="-apple-system,BlinkMacSystemFont,'Segoe UI','PingFang SC','Microsoft YaHei',sans-serif" font-size="10.5" font-weight="600" fill="${C.hintText}">${escapeXml(scrollHint)}</text>
    ${chapterBadges}
  </g>

  <!-- Vertical Stems Layer (Underneath Cards) -->
  <g class="stems-layer">
    ${stemsMarkup.join('\n    ')}
  </g>

  <!-- Horizontal Main Time Axis with Sweeping Flow Pulse -->
  <g class="main-axis-layer">
    <line x1="28" y1="${AXIS_Y}" x2="${SVG_W - 28}" y2="${AXIS_Y}" stroke="${C.axisBase}" stroke-width="2" stroke-linecap="round"/>
    <line class="axis-flow" x1="28" y1="${AXIS_Y}" x2="${SVG_W - 28}" y2="${AXIS_Y}" stroke="url(#${idPrefix}-axis-pulse)" stroke-width="2.6" stroke-linecap="round"/>
    <path d="M${SVG_W - 34} ${AXIS_Y - 4} L${SVG_W - 26} ${AXIS_Y} L${SVG_W - 34} ${AXIS_Y + 4}" fill="none" stroke="${C.axisPulseC}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
    ${axisTicksMarkup.join('\n    ')}
    ${axisDotsMarkup.join('\n    ')}
  </g>

  <!-- Contributor Nameplate Cards Layer -->
  <g class="cards-layer">
    ${cardsMarkup.join('\n    ')}
  </g>

  <!-- Rightmost Open Invitation Milestone: Awaiting Your PR -->
  ${nextSectionMarkup}
</svg>`;
}

/**
 * 构建单文件零外链双语真机预览台 HTML
 * 内嵌 4 套完整动态 SVG（深/浅 × 英/中）、896px GitHub README 1:1 模拟器、全交互滑动与检索卡片墙
 */
function buildPreviewHtml({ layout, contributors, totalMergedPrs, gitMeta, svgs, appIcons }) {
  const safeDataJson = JSON.stringify({
    repoSlug: REPO_SLUG,
    externalContributorCount: contributors.length,
    totalExternalMergedPrs: totalMergedPrs,
    scannedGitCommits: gitMeta.scannedCommits,
    svgWidth: layout.SVG_W,
    svgHeight: layout.SVG_H,
    decStartX: layout.decStartX,
    nextNodeX: layout.nextNode.x,
    contributors: layout.nodes.map((n) => ({
      index: n.index,
      login: n.login,
      name: n.name || '',
      x: n.x,
      tier: n.tier,
      firstCreatedAt: n.firstCreatedAt,
      firstMergedAt: n.firstMergedAt,
      firstPrNumber: n.firstPrNumber,
      firstPrTitle: n.firstPrTitle,
      totalMergedPrs: n.totalMergedPrs,
      labelZh: n.labelZh,
      labelEn: n.labelEn,
      avatarDataUri: n.avatarDataUri,
      gitCommitsOnMain: n.gitCommitsOnMain || 0,
      gitCoAuthoredCount: n.gitCoAuthoredCount || 0,
      cherryPickNotes: n.cherryPickNotes || [],
      prs: n.prs
    }))
  }).replace(/<\/script>/gi, '<\\/script>');

  // 将 4 套 SVG 通过头像占位符去重压缩嵌入（单份 HTML 零外链且秒加载；同时替换 href 与 xlink:href 两处）
  const stripAvatars = (svgStr) => {
    let out = svgStr;
    layout.nodes.forEach((n) => {
      out = out.split(n.avatarDataUri).join(`__ACV_AVATAR_${n.index}__`);
    });
    return out;
  };
  const svgBundleJson = JSON.stringify({
    'zh-dark': stripAvatars(svgs.zhDark),
    'zh-light': stripAvatars(svgs.zhLight),
    'en-dark': stripAvatars(svgs.enDark),
    'en-light': stripAvatars(svgs.enLight)
  }).replace(/<\/script>/gi, '<\\/script>');

  return `<!DOCTYPE html>
<html lang="zh-CN" data-theme="dark" data-lang="zh">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>Antigravity Context Viewer · README 贡献者 PR 动态可滑动竖线时间轴真机预览台</title>
<style>
  :root {
    --page-bg: #080b10;
    --bar-bg: #0f141b;
    --surface: #0d1117;
    --surface-subtle: #161b22;
    --surface-elevated: #1c222b;
    --border: #30363d;
    --border-muted: #21262d;
    --text-primary: #f0f6fc;
    --text-secondary: #b1bac4;
    --text-muted: #8b949e;
    --accent: #2dd4bf;
    --accent-ink: #7ce8dd;
    --accent-bg: #112f39;
    --accent-border: #1f5a6b;
    --amber: #f0b429;
    --amber-ink: #ffd670;
    --amber-bg: #362608;
    --amber-border: #8c6614;
    --link: #58a6ff;
    --code-bg: #161b22;
    --btn-bg: #1b222c;
    --btn-hover: #26303d;
    --btn-active-bg: #112f39;
    --btn-active-border: #2dd4bf;
    --btn-active-text: #7ce8dd;
    --scroll-track: #12171f;
    --scroll-thumb: #3b4654;
    --scroll-thumb-hover: #526175;
    --gh-header-bg: #161b22;
    --gh-border: #30363d;
    --gh-shadow: 0 12px 34px rgba(0, 0, 0, 0.34);
  }

  html[data-theme="light"] {
    --page-bg: #f3f6f9;
    --bar-bg: #ffffff;
    --surface: #ffffff;
    --surface-subtle: #f6f8fa;
    --surface-elevated: #eef2f6;
    --border: #d0d7de;
    --border-muted: #d8dee4;
    --text-primary: #1f2328;
    --text-secondary: #424a53;
    --text-muted: #57606a;
    --accent: #0f766e;
    --accent-ink: #0f514b;
    --accent-bg: #e6f6f4;
    --accent-border: #78c6be;
    --amber: #b45309;
    --amber-ink: #78350f;
    --amber-bg: #fef3c7;
    --amber-border: #f59e0b;
    --link: #0550ae;
    --code-bg: #f6f8fa;
    --btn-bg: #f6f8fa;
    --btn-hover: #eaeef2;
    --btn-active-bg: #e6f6f4;
    --btn-active-border: #0f766e;
    --btn-active-text: #0f514b;
    --scroll-track: #eef2f6;
    --scroll-thumb: #9aa7b6;
    --scroll-thumb-hover: #6e7d8f;
    --gh-header-bg: #f6f8fa;
    --gh-border: #d0d7de;
    --gh-shadow: 0 10px 28px rgba(31, 35, 40, 0.08);
  }

  * { box-sizing: border-box; }

  body {
    margin: 0;
    background: var(--page-bg);
    color: var(--text-primary);
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans", Helvetica, Arial, "PingFang SC", "Microsoft YaHei", sans-serif;
    font-size: 14px;
    line-height: 1.55;
    -webkit-font-smoothing: antialiased;
  }

  .ico {
    width: 15px;
    height: 15px;
    flex: 0 0 auto;
    stroke: currentColor;
    fill: none;
    stroke-width: 1.45;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  /* 顶部预览控制栏 */
  .studio-bar {
    position: sticky;
    top: 0;
    z-index: 40;
    background: var(--bar-bg);
    border-bottom: 1px solid var(--border);
  }
  .studio-bar-inner {
    max-width: 1260px;
    margin: 0 auto;
    padding: 8px 20px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
  }
  .studio-brand {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
  }
  .studio-brand-mark {
    width: 28px;
    height: 28px;
    border-radius: 7px;
    border: 1px solid var(--border);
    background: var(--surface-subtle);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
  }
  .studio-brand-mark img {
    width: 22px;
    height: 22px;
    display: block;
    object-fit: contain;
  }
  .studio-title-wrap {
    display: flex;
    flex-direction: column;
    gap: 1px;
  }
  .studio-title {
    font-size: 13.5px;
    font-weight: 700;
    color: var(--text-primary);
    letter-spacing: -0.01em;
  }
  .studio-subtitle {
    font-size: 11.5px;
    color: var(--text-secondary);
  }

  .studio-controls {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
  }
  .seg-group {
    display: inline-flex;
    align-items: center;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 2px;
    gap: 2px;
  }
  .seg-btn {
    border: 1px solid transparent;
    background: transparent;
    color: var(--text-secondary);
    padding: 4px 8px;
    border-radius: 6px;
    font-size: 11.5px;
    font-weight: 600;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    transition: background 140ms ease, color 140ms ease, border-color 140ms ease;
    white-space: nowrap;
  }
  .seg-btn:hover {
    color: var(--text-primary);
    background: var(--btn-hover);
  }
  .seg-btn.is-active {
    background: var(--btn-active-bg);
    border-color: var(--btn-active-border);
    color: var(--btn-active-text);
  }
  .action-btn {
    border: 1px solid var(--border);
    background: var(--btn-bg);
    color: var(--text-primary);
    padding: 6px 11px;
    border-radius: 8px;
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    transition: background 140ms ease, border-color 140ms ease, color 140ms ease;
    white-space: nowrap;
  }
  .action-btn:hover {
    background: var(--btn-hover);
    border-color: var(--accent);
  }
  .action-btn.is-accent {
    background: var(--accent-bg);
    border-color: var(--accent-border);
    color: var(--accent-ink);
  }
  .action-btn.is-amber {
    background: var(--amber-bg);
    border-color: var(--amber-border);
    color: var(--amber-ink);
  }

  /* 主内容容器 */
  .main-stage {
    max-width: 1120px;
    margin: 14px auto 44px;
    padding: 0 20px;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  /* 顶部指标卡条 */
  .metrics-strip {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 10px;
  }
  .metric-card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 10px;
    padding: 9px 13px;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .metric-label {
    font-size: 11.5px;
    color: var(--text-secondary);
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .metric-value {
    font-size: 18px;
    font-weight: 700;
    color: var(--text-primary);
    font-variant-numeric: tabular-nums;
    letter-spacing: -0.02em;
  }
  .metric-note {
    font-size: 11px;
    color: var(--text-muted);
  }

  /* GitHub README 1:1 模拟器（896px 内容区 + 外框） */
  .gh-frame {
    width: 100%;
    max-width: 962px;
    margin: 0 auto;
    background: var(--surface);
    border: 1px solid var(--gh-border);
    border-radius: 12px;
    box-shadow: var(--gh-shadow);
    overflow: hidden;
  }
  .gh-frame-header {
    background: var(--gh-header-bg);
    border-bottom: 1px solid var(--gh-border);
    padding: 10px 16px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
  }
  .gh-file-meta {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 12.5px;
    font-weight: 600;
    color: var(--text-primary);
  }
  .gh-file-pill {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 11px;
    padding: 2px 8px;
    border-radius: 999px;
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--text-secondary);
  }
  .gh-viewport-badge {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 11px;
    color: var(--text-secondary);
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }

  .gh-markdown-body {
    width: 100%;
    max-width: 960px;
    padding: 16px 32px 22px;
    margin: 0 auto;
    color: var(--text-primary);
  }
  /* 精确保证内宽 896px（960 - 32*2 = 896px） */
  .gh-content-896 {
    width: 100%;
    max-width: 896px;
    margin: 0 auto;
  }
  .gh-h2 {
    margin: 0 0 8px;
    padding-bottom: 6px;
    font-size: 18px;
    font-weight: 600;
    border-bottom: 1px solid var(--border-muted);
    color: var(--text-primary);
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .gh-h3 {
    margin: 12px 0 8px;
    font-size: 15px;
    font-weight: 600;
    color: var(--text-primary);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
  }
  .gh-h3-left {
    display: inline-flex;
    align-items: center;
    gap: 8px;
  }
  .gh-p {
    margin: 0 0 8px;
    font-size: 13.5px;
    color: var(--text-secondary);
  }
  .gh-ul {
    margin: 0 0 10px;
    padding-left: 20px;
    font-size: 13px;
    color: var(--text-secondary);
  }
  .gh-ul li { margin-bottom: 3px; }
  .gh-link {
    color: var(--link);
    text-decoration: none;
    font-weight: 600;
  }
  .gh-link:hover { text-decoration: underline; }

  /* 时间轴导航条 */
  .timeline-nav-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
    margin-bottom: 10px;
    padding: 8px 10px;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: 10px;
  }
  .timeline-nav-btns {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
  }
  .nav-pill {
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--text-primary);
    padding: 5px 10px;
    border-radius: 7px;
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    transition: background 140ms ease, border-color 140ms ease, color 140ms ease;
    white-space: nowrap;
  }
  .nav-pill:hover {
    background: var(--btn-hover);
    border-color: var(--accent);
  }
  .nav-pill.is-next-pill {
    border-color: var(--amber-border);
    background: var(--amber-bg);
    color: var(--amber-ink);
  }
  .nav-pill.is-cruising {
    border-color: var(--accent);
    background: var(--accent-bg);
    color: var(--accent-ink);
  }

  .scroll-readout {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 11px;
    color: var(--text-secondary);
  }
  .scroll-progress-track {
    width: 76px;
    height: 5px;
    border-radius: 999px;
    background: var(--border-muted);
    overflow: hidden;
  }
  .scroll-progress-fill {
    height: 100%;
    width: 20%;
    border-radius: 999px;
    background: var(--accent);
    transition: width 60ms linear;
  }

  /* GitHub 原生单格横向滚动表格 1:1 模拟 */
  .gh-scroll-table-wrap {
    width: 100%;
    overflow-x: auto;
    overflow-y: hidden;
    border: 1px solid var(--border);
    border-radius: 12px;
    background: var(--surface);
    cursor: grab;
    user-select: none;
    position: relative;
    scrollbar-width: thin;
    scrollbar-color: var(--scroll-thumb) var(--scroll-track);
  }
  .gh-scroll-table-wrap.is-dragging {
    cursor: grabbing;
  }
  .gh-scroll-table-wrap::-webkit-scrollbar {
    height: 9px;
  }
  .gh-scroll-table-wrap::-webkit-scrollbar-track {
    background: var(--scroll-track);
    border-radius: 0 0 11px 11px;
  }
  .gh-scroll-table-wrap::-webkit-scrollbar-thumb {
    background: var(--scroll-thumb);
    border-radius: 999px;
    border: 2px solid var(--scroll-track);
  }
  .gh-scroll-table-wrap::-webkit-scrollbar-thumb:hover {
    background: var(--scroll-thumb-hover);
  }

  .gh-native-table {
    border-collapse: collapse;
    margin: 0;
    width: max-content;
  }
  .gh-native-table td {
    padding: 0;
    border: 0;
    line-height: 0;
  }
  .svg-stage-host {
    position: relative;
    display: inline-block;
    line-height: 0;
  }
  .svg-stage-host svg {
    display: block;
    max-width: none;
  }
  .svg-stage-host .contrib-card {
    cursor: pointer;
    transition: opacity 150ms ease;
  }
  .svg-stage-host .contrib-card:hover .card-box {
    stroke: var(--accent) !important;
    stroke-width: 1.75 !important;
  }
  .svg-stage-host .contrib-card.is-focused .card-box {
    stroke: var(--amber) !important;
    stroke-width: 2.2 !important;
  }

  .gesture-hint-row {
    margin-top: 8px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
    font-size: 11.5px;
    color: var(--text-secondary);
  }
  .gesture-hint-left {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }

  /* 展开的 PR 明细面板 */
  .detail-drawer {
    margin-top: 14px;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: 10px;
    padding: 14px 16px;
    display: none;
  }
  .detail-drawer.is-open {
    display: block;
  }
  .detail-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
    padding-bottom: 10px;
    border-bottom: 1px solid var(--border-muted);
    margin-bottom: 10px;
  }
  .detail-user {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .detail-user img {
    width: 36px;
    height: 36px;
    border-radius: 9px;
    border: 1px solid var(--border);
  }
  .detail-user-name {
    font-size: 14.5px;
    font-weight: 700;
    color: var(--text-primary);
  }
  .detail-user-meta {
    font-size: 12px;
    color: var(--text-secondary);
  }
  .detail-pr-list {
    display: flex;
    flex-direction: column;
    gap: 7px;
  }
  .detail-pr-item {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 12px;
    padding: 7px 10px;
    border-radius: 8px;
    background: var(--surface);
    border: 1px solid var(--border-muted);
    font-size: 12.5px;
  }
  .detail-pr-main {
    display: flex;
    align-items: baseline;
    gap: 8px;
    min-width: 0;
  }
  .detail-pr-num {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-weight: 700;
    color: var(--link);
    text-decoration: none;
    flex: 0 0 auto;
  }
  .detail-pr-num:hover { text-decoration: underline; }
  .detail-pr-title {
    color: var(--text-primary);
    word-break: break-word;
  }
  .detail-pr-date {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 11px;
    color: var(--text-muted);
    flex: 0 0 auto;
    white-space: nowrap;
  }
  .detail-git-note {
    margin-top: 9px;
    font-size: 11.5px;
    color: var(--text-secondary);
    padding: 7px 10px;
    border-radius: 7px;
    background: var(--surface);
    border: 1px dashed var(--border);
  }

  /* Markdown 源码片段框 */
  .md-snippet-box {
    margin-top: 16px;
    border: 1px solid var(--border);
    border-radius: 10px;
    overflow: hidden;
    background: var(--code-bg);
  }
  .md-snippet-head {
    padding: 8px 12px;
    border-bottom: 1px solid var(--border-muted);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    font-size: 12px;
    font-weight: 600;
    color: var(--text-secondary);
  }
  .md-snippet-pre {
    margin: 0;
    padding: 12px 14px;
    overflow-x: auto;
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 11.5px;
    line-height: 1.5;
    color: var(--text-primary);
  }

  .gh-footer-context {
    margin-top: 20px;
    padding-top: 16px;
    border-top: 1px solid var(--border-muted);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
    font-size: 12.5px;
    color: var(--text-secondary);
  }

  /* 下方真实贡献者检索卡片墙 */
  .wall-section {
    max-width: 962px;
    width: 100%;
    margin: 0 auto;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 12px;
    padding: 18px 20px 20px;
  }
  .wall-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
    margin-bottom: 14px;
  }
  .wall-title {
    margin: 0;
    font-size: 15.5px;
    font-weight: 700;
    color: var(--text-primary);
    display: inline-flex;
    align-items: center;
    gap: 8px;
  }
  .wall-tools {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }
  .search-wrap {
    position: relative;
    display: inline-flex;
    align-items: center;
  }
  .search-wrap .ico {
    position: absolute;
    left: 10px;
    color: var(--text-muted);
    pointer-events: none;
  }
  .search-input {
    width: 230px;
    padding: 6px 10px 6px 30px;
    border-radius: 8px;
    border: 1px solid var(--border);
    background: var(--surface-subtle);
    color: var(--text-primary);
    font-size: 12.5px;
    outline: none;
  }
  .search-input:focus {
    border-color: var(--accent);
  }

  .wall-grid {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 9px;
  }
  .wall-card {
    text-align: left;
    border: 1px solid var(--border);
    background: var(--surface-subtle);
    border-radius: 9px;
    padding: 9px 10px;
    cursor: pointer;
    display: flex;
    align-items: center;
    gap: 9px;
    min-width: 0;
    transition: border-color 140ms ease, background 140ms ease, transform 140ms ease;
  }
  .wall-card:hover {
    border-color: var(--accent);
    background: var(--surface-elevated);
    transform: translateY(-1px);
  }
  .wall-card.is-selected {
    border-color: var(--amber);
    background: var(--amber-bg);
  }
  .wall-card img {
    width: 30px;
    height: 30px;
    border-radius: 7px;
    border: 1px solid var(--border);
    flex: 0 0 auto;
    object-fit: cover;
  }
  .wall-card-info {
    min-width: 0;
    flex: 1 1 auto;
  }
  .wall-card-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
  }
  .wall-login {
    font-size: 12px;
    font-weight: 700;
    color: var(--text-primary);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .wall-pr-badge {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 10px;
    font-weight: 700;
    padding: 1px 6px;
    border-radius: 999px;
    background: var(--accent-bg);
    border: 1px solid var(--accent-border);
    color: var(--accent-ink);
    flex: 0 0 auto;
  }
  .wall-pr-badge.is-high {
    background: var(--amber-bg);
    border-color: var(--amber-border);
    color: var(--amber-ink);
  }
  .wall-meta {
    font-size: 11px;
    color: var(--text-secondary);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    margin-top: 2px;
  }

  /* 轻提示 */
  .toast-pill {
    position: fixed;
    right: 22px;
    bottom: 22px;
    z-index: 60;
    background: var(--surface-elevated);
    color: var(--text-primary);
    border: 1px solid var(--accent);
    border-radius: 9px;
    padding: 8px 13px;
    font-size: 12.5px;
    font-weight: 600;
    box-shadow: var(--gh-shadow);
    opacity: 0;
    transform: translateY(8px);
    pointer-events: none;
    transition: opacity 180ms ease, transform 180ms ease;
  }
  .toast-pill.is-show {
    opacity: 1;
    transform: translateY(0);
  }

  @media (max-width: 900px) {
    .metrics-strip { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .wall-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .gh-markdown-body { padding: 18px 16px 22px; }
  }
</style>
</head>
<body>

<header class="studio-bar">
  <div class="studio-bar-inner">
    <div class="studio-brand">
      <span class="studio-brand-mark" aria-hidden="true">
        <svg class="ico" style="width:18px;height:18px;color:var(--accent-ink)" viewBox="0 0 24 24"><path d="M3 18h18M7 18V10M12 18V5M17 18V8"/><circle cx="7" cy="8" r="1.6"/><circle cx="12" cy="3.5" r="1.6"/><circle cx="17" cy="6" r="1.6"/></svg>
      </span>
      <div class="studio-title-wrap">
        <span class="studio-title" id="uiStudioTitle">README 真实 PR 贡献者动态可滑动竖线时间轴 · 真机预览台</span>
        <span class="studio-subtitle" id="uiStudioSub">100% 真实已合并外部 PR 数据. 兼容 GitHub Sanitizer 原生动态 SVG.</span>
      </div>
    </div>

    <div class="studio-controls">
      <div class="seg-group" role="group" aria-label="Language switcher">
        <button type="button" class="seg-btn" id="btnLangEn" data-lang="en">
          <svg class="ico" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M3.6 9h16.8M3.6 15h16.8M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>
          <span>English (Primary README.md)</span>
        </button>
        <button type="button" class="seg-btn is-active" id="btnLangZh" data-lang="zh">
          <svg class="ico" viewBox="0 0 24 24"><path d="M4 6h16M10 6v12M14 6v12M6 12h12M6 18h12"/></svg>
          <span>简体中文 (README.zh-CN.md)</span>
        </button>
      </div>

      <div class="seg-group" role="group" aria-label="Theme switcher">
        <button type="button" class="seg-btn is-active" id="btnThemeDark" data-theme="dark">
          <svg class="ico" viewBox="0 0 24 24"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>
          <span>GitHub Dark</span>
        </button>
        <button type="button" class="seg-btn" id="btnThemeLight" data-theme="light">
          <svg class="ico" viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2.5M12 19.5V22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M2 12h2.5M19.5 12H22M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8"/></svg>
          <span>GitHub Light</span>
        </button>
      </div>

      <button type="button" class="action-btn is-accent" id="btnCopyMdTop">
        <svg class="ico" viewBox="0 0 24 24"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
        <span id="uiCopyBtnTop">复制 README 嵌入源码</span>
      </button>
    </div>
  </div>
</header>

<main class="main-stage">
  <!-- 顶部真实数据核验指标 -->
  <section class="metrics-strip" aria-label="Data Summary">
    <div class="metric-card">
      <div class="metric-label">
        <svg class="ico" viewBox="0 0 24 24"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/></svg>
        <span id="uiMetricLabel1">真实外部 PR 贡献者</span>
      </div>
      <div class="metric-value">${contributors.length}</div>
      <div class="metric-note" id="uiMetricNote1">已交叉校验 origin/main 提交历史</div>
    </div>
    <div class="metric-card">
      <div class="metric-label">
        <svg class="ico" viewBox="0 0 24 24"><circle cx="18" cy="18" r="3"/><circle cx="6" cy="6" r="3"/><path d="M13 6h3a2 2 0 0 1 2 2v7M6 9v12"/></svg>
        <span id="uiMetricLabel2">外部已合并 PR 总数</span>
      </div>
      <div class="metric-value">${totalMergedPrs}</div>
      <div class="metric-note" id="uiMetricNote2">涵盖 #3 @anyu0804 至 #469 @Leon40818</div>
    </div>
    <div class="metric-card">
      <div class="metric-label">
        <svg class="ico" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="17" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>
        <span id="uiMetricLabel3">真实时间跨度</span>
      </div>
      <div class="metric-value">11.11 – 12.22</div>
      <div class="metric-note" id="uiMetricNote3">2026 共建历程 · 含预留 NEXT 坐标</div>
    </div>
    <div class="metric-card">
      <div class="metric-label">
        <svg class="ico" viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 12h10M14 9l3 3-3 3"/></svg>
        <span id="uiMetricLabel4">SVG 长卷与视口比例</span>
      </div>
      <div class="metric-value">${layout.SVG_W} × ${layout.SVG_H}</div>
      <div class="metric-note" id="uiMetricNote4">896px GitHub README 原生横向滑卷</div>
    </div>
  </section>

  <!-- 1:1 GitHub README 896px 容器模拟器 -->
  <section class="gh-frame" aria-label="GitHub README 896px Simulator">
    <div class="gh-frame-header">
      <div class="gh-file-meta">
        <svg class="ico" viewBox="0 0 24 24"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>
        <span id="uiGhFileName">docs/readme/README.zh-CN.md</span>
        <span class="gh-file-pill">${REPO_SLUG}</span>
      </div>
      <div class="gh-viewport-badge">
        <svg class="ico" viewBox="0 0 24 24"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="M8 2v4M16 2v4"/></svg>
        <span id="uiViewportLabel">GitHub 1:1 渲染容器 · 896px 标准正文宽度</span>
      </div>
    </div>

    <article class="gh-markdown-body">
      <div class="gh-content-896">
        <h2 class="gh-h2" id="uiCtxTopTitle">参与共建与 PR 规范 (Contributing)</h2>
        <p class="gh-p" id="uiCtxTopDesc">我们欢迎每一位用户与开发者参与建设. 无论是一条真实问题反馈还是扎实的代码提交，都会在合并后永久署名致谢.</p>
        <ul class="gh-ul" id="uiCtxTopList">
          <li><strong>提 Issue 与功能建议</strong>：欢迎随时在 <a class="gh-link" href="https://github.com/${REPO_SLUG}/issues" target="_blank" rel="noreferrer">Issues</a> 或 #161 综合留言板反馈体验问题.</li>
          <li><strong>提交 Pull Request</strong>：先阅读 <a class="gh-link" href="https://github.com/${REPO_SLUG}/blob/main/CONTRIBUTING.md" target="_blank" rel="noreferrer">CONTRIBUTING.md</a> 与 AGENTS.md，合入后你的 GitHub 坐标将自动点亮在下方时间轴上.</li>
        </ul>

        <h3 class="gh-h3">
          <span class="gh-h3-left">
            <svg class="ico" viewBox="0 0 24 24"><path d="M3 18h18M7 18V9M12 18V5M17 18v-6"/></svg>
            <span id="uiTimelineHeading">已合并外部 PR 贡献者竖线时间轴</span>
          </span>
          <span class="gh-file-pill" id="uiTimelineTag">横向滑动查看 40 位共建者与末尾预留坐标</span>
        </h3>

        <!-- 快捷定位与自动巡航工具栏 -->
        <div class="timeline-nav-bar">
          <div class="timeline-nav-btns">
            <button type="button" class="nav-pill" id="btnJumpStart">
              <svg class="ico" viewBox="0 0 24 24"><path d="M6 5v14M18 6l-8 6 8 6V6z"/></svg>
              <span id="uiNavStart">起点 11月首批共建</span>
            </button>
            <button type="button" class="nav-pill" id="btnJumpDec">
              <svg class="ico" viewBox="0 0 24 24"><path d="M13 2L3 14h7l-1 8 10-12h-7l1-8z"/></svg>
              <span id="uiNavDec">12月爆发期</span>
            </button>
            <button type="button" class="nav-pill is-next-pill" id="btnJumpNext">
              <svg class="ico" viewBox="0 0 24 24"><path d="M18 5v14M6 6l8 6-8 6V6z"/></svg>
              <span id="uiNavNext">直达末尾：也期待你的 PR</span>
            </button>
            <button type="button" class="nav-pill" id="btnAutoCruise">
              <svg class="ico" id="icoCruise" viewBox="0 0 24 24"><polygon points="6 4 20 12 6 20 6 4"/></svg>
              <span id="uiNavCruise">自动匀速巡航预览</span>
            </button>
          </div>
          <div class="scroll-readout">
            <div class="scroll-progress-track"><div class="scroll-progress-fill" id="scrollProgressFill"></div></div>
            <span id="scrollPctLabel">0%</span>
          </div>
        </div>

        <!-- GitHub 原生单格横向滚动表格实装区 -->
        <div class="gh-scroll-table-wrap" id="timelineScroller" tabindex="0" aria-label="Scrollable Contributors Timeline">
          <table class="gh-native-table" role="presentation">
            <tbody>
              <tr>
                <td>
                  <div class="svg-stage-host" id="svgStageHost"></div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <div class="gesture-hint-row">
          <div class="gesture-hint-left">
            <svg class="ico" viewBox="0 0 24 24"><path d="M5 12h14M9 8l-4 4 4 4M15 8l4 4-4 4"/></svg>
            <span id="uiGestureHint">支持鼠标滚轮直接横向滚动、按住拖拽平移、触控板双指横滑. 点击任意贡献者立柱卡片即可展开全部已合并 PR 明细.</span>
          </div>
          <span id="uiCurrentRange">11.11 – 11.16</span>
        </div>

        <!-- 贡献者 PR 详情抽屉 -->
        <div class="detail-drawer" id="detailDrawer" aria-live="polite"></div>

        <!-- 一键复制 Markdown 源码框 -->
        <div class="md-snippet-box">
          <div class="md-snippet-head">
            <span id="uiSnippetHead">可直接粘贴进 README.md 的原生 GitHub Markdown 源码（支持自动跟随深浅主题与横向滚动）</span>
            <button type="button" class="action-btn" id="btnCopyMdBox">
              <svg class="ico" viewBox="0 0 24 24"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
              <span id="uiCopyBtnBox">复制片段</span>
            </button>
          </div>
          <pre class="md-snippet-pre"><code id="mdSnippetCode"></code></pre>
        </div>

        <!-- 下文真实 README 上下文 -->
        <div class="gh-footer-context">
          <span id="uiCtxFooterLeft"><strong>Author</strong> · <a class="gh-link" href="https://github.com/elviscjn-cjn" target="_blank" rel="noreferrer">ELVISCHEN</a> · <a class="gh-link" href="https://x.com/nan_elvis" target="_blank" rel="noreferrer">X @nan_elvis</a></span>
          <span id="uiCtxFooterRight">MIT License · 原生无外链动态 SVG</span>
        </div>
      </div>
    </article>
  </section>

  <!-- 真实贡献者检索卡片墙 -->
  <section class="wall-section" aria-label="Interactive Contributors Directory">
    <div class="wall-header">
      <h3 class="wall-title">
        <svg class="ico" viewBox="0 0 24 24"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>
        <span id="uiWallTitle">真实外部贡献者检索墙（点击立柱联动聚焦）</span>
      </h3>
      <div class="wall-tools">
        <div class="search-wrap">
          <svg class="ico" viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
          <input type="search" class="search-input" id="wallSearchInput" placeholder="检索 @ID、#PR 或关键词..." />
        </div>
        <div class="seg-group">
          <button type="button" class="seg-btn is-active" id="btnSortChrono" data-sort="chrono">按时间顺序</button>
          <button type="button" class="seg-btn" id="btnSortPrs" data-sort="prs">按 PR 数排序</button>
        </div>
      </div>
    </div>
    <div class="wall-grid" id="wallGrid"></div>
  </section>
</main>

<div class="toast-pill" id="toastPill" role="status"></div>

<script>
(() => {
  const DATA = ${safeDataJson};
  const SVGS = ${svgBundleJson};
  function hydrateSvg(rawSvg) {
    return rawSvg.replace(/__ACV_AVATAR_(\\d+)__/g, (_, idx) => {
      const item = DATA.contributors[Number(idx)];
      return item ? item.avatarDataUri : '';
    });
  }

  const I18N = {
    zh: {
      studioTitle: 'README 真实 PR 贡献者动态可滑动竖线时间轴 · 真机预览台',
      studioSub: '100% 真实已合并外部 PR 数据. 兼容 GitHub Sanitizer 原生动态 SVG.',
      copyBtnTop: '复制 README 嵌入源码',
      copyBtnBox: '复制片段',
      copiedToast: '已复制 README Markdown 嵌入源码到剪贴板.',
      metricLabel1: '真实外部 PR 贡献者',
      metricNote1: '已交叉校验 origin/main 提交历史',
      metricLabel2: '外部已合并 PR 总数',
      metricNote2: '涵盖 #3 @anyu0804 至 #469 @Leon40818',
      metricLabel3: '真实时间跨度',
      metricNote3: '2026 共建历程 · 含预留 NEXT 坐标',
      metricLabel4: 'SVG 长卷与视口比例',
      metricNote4: '896px GitHub README 原生横向滑卷',
      ghFileName: 'docs/readme/README.zh-CN.md',
      viewportLabel: 'GitHub 1:1 渲染容器 · 896px 标准正文宽度',
      ctxTopTitle: '参与共建与 PR 规范 (Contributing)',
      ctxTopDesc: '我们欢迎每一位用户与开发者参与建设. 无论是一条真实问题反馈还是扎实的代码提交，都会在合并后永久署名致谢.',
      ctxTopList: '<li><strong>提 Issue 与功能建议</strong>：欢迎随时在 <a class="gh-link" href="https://github.com/' + DATA.repoSlug + '/issues" target="_blank" rel="noreferrer">Issues</a> 或 #161 综合留言板反馈体验问题.</li><li><strong>提交 Pull Request</strong>：先阅读 <a class="gh-link" href="https://github.com/' + DATA.repoSlug + '/blob/main/CONTRIBUTING.md" target="_blank" rel="noreferrer">CONTRIBUTING.md</a> 与 AGENTS.md，合入后你的 GitHub 坐标将自动点亮在下方时间轴上.</li>',
      timelineHeading: '已合并外部 PR 贡献者竖线时间轴',
      timelineTag: '横向滑动查看 40 位共建者与末尾预留坐标',
      navStart: '起点 11月首批共建',
      navDec: '12月爆发期',
      navNext: '直达末尾：也期待你的 PR',
      navCruise: '自动匀速巡航预览',
      navCruiseStop: '暂停匀速巡航',
      gestureHint: '支持鼠标滚轮直接横向滚动、按住拖拽平移、触控板双指横滑. 点击任意贡献者立柱卡片即可展开全部已合并 PR 明细.',
      snippetHead: '可直接粘贴进 docs/readme/README.zh-CN.md 的原生 GitHub Markdown 源码（自适应深浅主题 + 横向滚动）',
      footerLeft: '<strong>作者</strong> · <a class="gh-link" href="https://github.com/elviscjn-cjn" target="_blank" rel="noreferrer">ELVISCHEN</a> · <a class="gh-link" href="https://x.com/nan_elvis" target="_blank" rel="noreferrer">X @nan_elvis</a>',
      footerRight: 'MIT License · 原生无外链动态 SVG',
      wallTitle: '真实外部贡献者检索墙（点击立柱联动聚焦）',
      searchPlaceholder: '检索 @ID、#PR 或关键词...',
      sortChrono: '按时间顺序',
      sortPrs: '按 PR 数排序',
      detailFirst: '首次提交',
      detailMergedCount: '已合并外部 PR',
      detailMainCommits: 'origin/main 直接提交',
      detailGitExtra: '仓库提交历史交叉核验补充：另含通过 cherry-pick / Co-authored-by 合入 origin/main 的记录：',
      detailClose: '收起明细',
      detailProfile: '访问 GitHub 主页',
      mdSnippet: [
        '### 已合并外部 PR 贡献者时间轴',
        '',
        '<sub>横向滑动查看 2026.11 至最新合入的每一位共建者坐标. 最右端虚线立柱为你预留.</sub>',
        '',
        '<table><tr><td>',
        '<picture>',
        '  <source media="(prefers-color-scheme: dark)" srcset="../assets/contributors-timeline-dark.svg" />',
        '  <source media="(prefers-color-scheme: light)" srcset="../assets/contributors-timeline-light.svg" />',
        '  <img src="../assets/contributors-timeline-dark.svg" width="' + DATA.svgWidth + '" alt="Antigravity Context Viewer 贡献者竖线时间轴" />',
        '</picture>',
        '</td></tr></table>'
      ].join('\\n')
    },
    en: {
      studioTitle: 'README Merged PR Contributors Scrollable Vertical-Stem Timeline · Live Preview',
      studioSub: '100% real merged external PR data. Native GitHub Sanitizer compatible animated SVG.',
      copyBtnTop: 'Copy README Markdown',
      copyBtnBox: 'Copy Snippet',
      copiedToast: 'Copied GitHub README Markdown snippet to clipboard.',
      metricLabel1: 'External PR Contributors',
      metricNote1: 'Cross-checked with origin/main git log',
      metricLabel2: 'Merged External PRs',
      metricNote2: 'Spanning #3 @anyu0804 to #469 @Leon40818',
      metricLabel3: 'Real Timeline Span',
      metricNote3: '2026 journey plus reserved NEXT axis slot',
      metricLabel4: 'SVG Scroll Canvas',
      metricNote4: 'Native horizontal scroll inside 896px README',
      ghFileName: 'README.md',
      viewportLabel: 'GitHub 1:1 Container · 896px Standard Column',
      ctxTopTitle: 'Contributing & Pull Request Guidelines',
      ctxTopDesc: 'Every real-world bug report and well-crafted pull request is welcome. Every merged contributor is permanently credited on the milestone axis below.',
      ctxTopList: '<li><strong>Report Bugs & Ideas</strong>: Open an <a class="gh-link" href="https://github.com/' + DATA.repoSlug + '/issues" target="_blank" rel="noreferrer">Issue</a> or share feedback on the #161 Community Board.</li><li><strong>Submit a Pull Request</strong>: Read <a class="gh-link" href="https://github.com/' + DATA.repoSlug + '/blob/main/CONTRIBUTING.md" target="_blank" rel="noreferrer">CONTRIBUTING.md</a> and AGENTS.md first. Merged PRs light up a vertical stem on this axis.</li>',
      timelineHeading: 'Merged External PR Contributors Timeline',
      timelineTag: 'Scroll horizontally across 40 builders & the open NEXT slot',
      navStart: 'Start · Nov Pioneers',
      navDec: 'Dec Surge',
      navNext: 'End · Awaiting Your PR',
      navCruise: 'Auto-Cruise',
      navCruiseStop: 'Pause Cruise',
      gestureHint: 'Scroll with mouse wheel, click-drag horizontally, or swipe with trackpad. Click any vertical-stem card to inspect all merged PRs.',
      snippetHead: 'Drop-in GitHub README.md Markdown snippet (auto dark/light theme + native horizontal scroll)',
      footerLeft: '<strong>Author</strong> · <a class="gh-link" href="https://github.com/elviscjn-cjn" target="_blank" rel="noreferrer">ELVISCHEN</a> · <a class="gh-link" href="https://x.com/nan_elvis" target="_blank" rel="noreferrer">X @nan_elvis</a>',
      footerRight: 'MIT License · Zero-dependency native animated SVG',
      wallTitle: 'Real External Contributors Directory (Click to Focus Stem)',
      searchPlaceholder: 'Filter @login, #PR, or keyword...',
      sortChrono: 'Chronological',
      sortPrs: 'Most PRs',
      detailFirst: 'First PR',
      detailMergedCount: 'Merged PRs',
      detailMainCommits: 'Commits on origin/main',
      detailGitExtra: 'Additional commits verified on origin/main via cherry-pick / Co-authored-by: ',
      detailClose: 'Close',
      detailProfile: 'GitHub Profile',
      mdSnippet: [
        '### Merged External PR Contributors Timeline',
        '',
        '<sub>Scroll horizontally from 2026.11 to the latest merged PR. The rightmost dashed stem is reserved for your contribution.</sub>',
        '',
        '<table><tr><td>',
        '<picture>',
        '  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/contributors-timeline-dark.svg" />',
        '  <source media="(prefers-color-scheme: light)" srcset="docs/assets/contributors-timeline-light.svg" />',
        '  <img src="docs/assets/contributors-timeline-dark.svg" width="' + DATA.svgWidth + '" alt="Antigravity Context Viewer Contributors Timeline" />',
        '</picture>',
        '</td></tr></table>'
      ].join('\\n')
    }
  };

  let state = {
    theme: 'dark',
    lang: 'zh',
    sort: 'chrono',
    query: '',
    selectedLogin: null,
    cruising: false,
    cruiseRaf: 0,
    lastFrameTs: 0
  };

  const scroller = document.getElementById('timelineScroller');
  const svgHost = document.getElementById('svgStageHost');
  const detailDrawer = document.getElementById('detailDrawer');
  const wallGrid = document.getElementById('wallGrid');
  const searchInput = document.getElementById('wallSearchInput');
  const toastPill = document.getElementById('toastPill');
  const progressFill = document.getElementById('scrollProgressFill');
  const pctLabel = document.getElementById('scrollPctLabel');
  const rangeLabel = document.getElementById('uiCurrentRange');

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  let toastTimer = 0;
  function showToast(msg) {
    toastPill.textContent = msg;
    toastPill.classList.add('is-show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastPill.classList.remove('is-show'), 2200);
  }

  function stopCruise() {
    if (!state.cruising) return;
    state.cruising = false;
    cancelAnimationFrame(state.cruiseRaf);
    state.cruiseRaf = 0;
    updateCruiseButton();
  }

  function updateCruiseButton() {
    const t = I18N[state.lang];
    const btn = document.getElementById('btnAutoCruise');
    const lbl = document.getElementById('uiNavCruise');
    const ico = document.getElementById('icoCruise');
    btn.classList.toggle('is-cruising', state.cruising);
    lbl.textContent = state.cruising ? t.navCruiseStop : t.navCruise;
    ico.innerHTML = state.cruising
      ? '<rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/>'
      : '<polygon points="6 4 20 12 6 20 6 4"/>';
  }

  function startCruise() {
    if (state.cruising) {
      stopCruise();
      return;
    }
    const maxScroll = Math.max(1, scroller.scrollWidth - scroller.clientWidth);
    if (scroller.scrollLeft >= maxScroll - 6) {
      scroller.scrollLeft = 0;
    }
    state.cruising = true;
    state.lastFrameTs = performance.now();
    updateCruiseButton();

    const step = (ts) => {
      if (!state.cruising) return;
      const dt = Math.min(64, ts - state.lastFrameTs);
      state.lastFrameTs = ts;
      const maxS = Math.max(1, scroller.scrollWidth - scroller.clientWidth);
      scroller.scrollLeft = Math.min(maxS, scroller.scrollLeft + dt * 0.14);
      updateScrollHud();
      if (scroller.scrollLeft >= maxS - 1) {
        stopCruise();
        return;
      }
      state.cruiseRaf = requestAnimationFrame(step);
    };
    state.cruiseRaf = requestAnimationFrame(step);
  }

  function updateScrollHud() {
    const maxS = Math.max(1, scroller.scrollWidth - scroller.clientWidth);
    const ratio = Math.max(0, Math.min(1, scroller.scrollLeft / maxS));
    const pct = Math.round(ratio * 100);
    progressFill.style.width = Math.max(6, pct) + '%';
    pctLabel.textContent = pct + '%';

    const leftX = scroller.scrollLeft;
    const rightX = leftX + scroller.clientWidth;
    const visible = DATA.contributors.filter((c) => c.x >= leftX - 40 && c.x <= rightX + 40);
    if (visible.length > 0) {
      const a = visible[0].firstCreatedAt.slice(5, 10).replace('-', '.');
      const b = visible[visible.length - 1].firstCreatedAt.slice(5, 10).replace('-', '.');
      const includesNext = rightX >= DATA.nextNodeX - 120;
      rangeLabel.textContent = includesNext ? a + ' – NEXT' : a + ' – ' + b;
    } else if (rightX >= DATA.nextNodeX - 180) {
      rangeLabel.textContent = '12.22 – NEXT';
    }
  }

  function renderSvgStage() {
    const key = state.lang + '-' + state.theme;
    const savedLeft = scroller.scrollLeft;
    svgHost.innerHTML = hydrateSvg(SVGS[key]);
    scroller.scrollLeft = savedLeft;

    svgHost.querySelectorAll('.contrib-card').forEach((el) => {
      el.addEventListener('click', (ev) => {
        if (wasDragged) return;
        ev.stopPropagation();
        const login = el.getAttribute('data-login');
        if (login) focusContributor(login, false);
      });
    });

    const nextGroup = svgHost.querySelector('.next-milestone-group');
    if (nextGroup) {
      nextGroup.style.cursor = 'pointer';
      nextGroup.addEventListener('click', () => {
        if (wasDragged) return;
        window.open('https://github.com/' + DATA.repoSlug + '/blob/main/CONTRIBUTING.md', '_blank', 'noopener,noreferrer');
      });
    }

    syncFocusedHighlight();
    updateScrollHud();
  }

  function syncFocusedHighlight() {
    svgHost.querySelectorAll('.contrib-card.is-focused').forEach((el) => el.classList.remove('is-focused'));
    if (state.selectedLogin) {
      const target = svgHost.querySelector('.contrib-card[data-login="' + CSS.escape(state.selectedLogin) + '"]');
      if (target) target.classList.add('is-focused');
    }
    wallGrid.querySelectorAll('.wall-card').forEach((btn) => {
      btn.classList.toggle('is-selected', btn.getAttribute('data-login') === state.selectedLogin);
    });
  }

  function renderDetailDrawer() {
    if (!state.selectedLogin) {
      detailDrawer.classList.remove('is-open');
      detailDrawer.innerHTML = '';
      return;
    }
    const c = DATA.contributors.find((item) => item.login === state.selectedLogin);
    if (!c) return;
    const t = I18N[state.lang];
    const prsHtml = c.prs
      .map(
        (pr) =>
          '<div class="detail-pr-item">' +
            '<div class="detail-pr-main">' +
              '<a class="detail-pr-num" href="https://github.com/' + DATA.repoSlug + '/pull/' + pr.number + '" target="_blank" rel="noreferrer">#' + pr.number + '</a>' +
              '<span class="detail-pr-title">' + esc(pr.title) + '</span>' +
            '</div>' +
            '<span class="detail-pr-date">' + esc(pr.createdAt.slice(0, 10)) + '</span>' +
          '</div>'
      )
      .join('');

    const extraNote =
      c.cherryPickNotes && c.cherryPickNotes.length > 0
        ? '<div class="detail-git-note">' +
            esc(t.detailGitExtra) +
            c.cherryPickNotes
              .map((n) => (n.prNumber ? '#' + n.prNumber + ' (' + n.date + ')' : n.hash + ' (' + n.date + ')') + ' ' + n.subject)
              .map(esc)
              .join(' · ') +
          '</div>'
        : '';

    detailDrawer.innerHTML =
      '<div class="detail-head">' +
        '<div class="detail-user">' +
          '<img src="' + c.avatarDataUri + '" alt="' + esc(c.login) + '" />' +
          '<div>' +
            '<div class="detail-user-name">@' + esc(c.login) + (c.name ? ' <span style="font-weight:500;color:var(--text-secondary)">· ' + esc(c.name) + '</span>' : '') + '</div>' +
            '<div class="detail-user-meta">' +
              esc(t.detailFirst) + ': ' + esc(c.firstCreatedAt.slice(0, 10)) +
              ' · ' + esc(t.detailMergedCount) + ': ' + c.totalMergedPrs +
              (c.gitCommitsOnMain ? ' · ' + esc(t.detailMainCommits) + ': ' + c.gitCommitsOnMain : '') +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div style="display:flex;align-items:center;gap:8px;">' +
          '<a class="action-btn" href="https://github.com/' + encodeURIComponent(c.login) + '" target="_blank" rel="noreferrer">' + esc(t.detailProfile) + '</a>' +
          '<button type="button" class="action-btn" id="btnCloseDetail">' + esc(t.detailClose) + '</button>' +
        '</div>' +
      '</div>' +
      '<div class="detail-pr-list">' + prsHtml + '</div>' +
      extraNote;

    detailDrawer.classList.add('is-open');
    document.getElementById('btnCloseDetail').addEventListener('click', () => {
      state.selectedLogin = null;
      syncFocusedHighlight();
      renderDetailDrawer();
    });
  }

  function focusContributor(login, shouldScroll = true) {
    stopCruise();
    const c = DATA.contributors.find((item) => item.login === login);
    if (!c) return;
    state.selectedLogin = login;
    syncFocusedHighlight();
    renderDetailDrawer();

    if (shouldScroll) {
      const targetLeft = Math.max(0, c.x - scroller.clientWidth / 2);
      scroller.scrollTo({ left: targetLeft, behavior: 'smooth' });
      const frame = document.querySelector('.gh-frame');
      if (frame && window.scrollY > frame.offsetTop + 140) {
        frame.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }
  }

  function renderWall() {
    const q = state.query.trim().toLowerCase();
    let list = DATA.contributors.slice();
    if (q) {
      list = list.filter((c) => {
        if (c.login.toLowerCase().includes(q)) return true;
        if (c.labelZh.toLowerCase().includes(q) || c.labelEn.toLowerCase().includes(q)) return true;
        return c.prs.some((p) => ('#' + p.number).includes(q) || p.title.toLowerCase().includes(q));
      });
    }
    if (state.sort === 'prs') {
      list.sort((a, b) => b.totalMergedPrs - a.totalMergedPrs || a.index - b.index);
    } else {
      list.sort((a, b) => a.index - b.index);
    }

    wallGrid.innerHTML = list
      .map((c) => {
        const label = state.lang === 'zh' ? c.labelZh : c.labelEn;
        const badgeCls = c.totalMergedPrs > 5 ? 'wall-pr-badge is-high' : 'wall-pr-badge';
        const prText = c.totalMergedPrs > 1 ? c.totalMergedPrs + ' PRs' : '#' + c.firstPrNumber;
        return (
          '<button type="button" class="wall-card' + (state.selectedLogin === c.login ? ' is-selected' : '') + '" data-login="' + esc(c.login) + '">' +
            '<img src="' + c.avatarDataUri + '" alt="' + esc(c.login) + '" />' +
            '<div class="wall-card-info">' +
              '<div class="wall-card-top">' +
                '<span class="wall-login">@' + esc(c.login) + '</span>' +
                '<span class="' + badgeCls + '">' + esc(prText) + '</span>' +
              '</div>' +
              '<div class="wall-meta">' + esc(c.firstCreatedAt.slice(5, 10) + ' · ' + label) + '</div>' +
            '</div>' +
          '</button>'
        );
      })
      .join('');

    wallGrid.querySelectorAll('.wall-card').forEach((btn) => {
      btn.addEventListener('click', () => {
        const login = btn.getAttribute('data-login');
        if (login) focusContributor(login, true);
      });
    });
  }

  function applyTextsAndTheme() {
    const t = I18N[state.lang];
    document.documentElement.setAttribute('data-theme', state.theme);
    document.documentElement.setAttribute('data-lang', state.lang);
    document.documentElement.lang = state.lang === 'zh' ? 'zh-CN' : 'en';

    document.getElementById('uiStudioTitle').textContent = t.studioTitle;
    document.getElementById('uiStudioSub').textContent = t.studioSub;
    document.getElementById('uiCopyBtnTop').textContent = t.copyBtnTop;
    document.getElementById('uiCopyBtnBox').textContent = t.copyBtnBox;
    document.getElementById('uiMetricLabel1').textContent = t.metricLabel1;
    document.getElementById('uiMetricNote1').textContent = t.metricNote1;
    document.getElementById('uiMetricLabel2').textContent = t.metricLabel2;
    document.getElementById('uiMetricNote2').textContent = t.metricNote2;
    document.getElementById('uiMetricLabel3').textContent = t.metricLabel3;
    document.getElementById('uiMetricNote3').textContent = t.metricNote3;
    document.getElementById('uiMetricLabel4').textContent = t.metricLabel4;
    document.getElementById('uiMetricNote4').textContent = t.metricNote4;
    document.getElementById('uiGhFileName').textContent = t.ghFileName;
    document.getElementById('uiViewportLabel').textContent = t.viewportLabel;
    document.getElementById('uiCtxTopTitle').textContent = t.ctxTopTitle;
    document.getElementById('uiCtxTopDesc').textContent = t.ctxTopDesc;
    document.getElementById('uiCtxTopList').innerHTML = t.ctxTopList;
    document.getElementById('uiTimelineHeading').textContent = t.timelineHeading;
    document.getElementById('uiTimelineTag').textContent = t.timelineTag;
    document.getElementById('uiNavStart').textContent = t.navStart;
    document.getElementById('uiNavDec').textContent = t.navDec;
    document.getElementById('uiNavNext').textContent = t.navNext;
    document.getElementById('uiGestureHint').textContent = t.gestureHint;
    document.getElementById('uiSnippetHead').textContent = t.snippetHead;
    document.getElementById('mdSnippetCode').textContent = t.mdSnippet;
    document.getElementById('uiCtxFooterLeft').innerHTML = t.footerLeft;
    document.getElementById('uiCtxFooterRight').textContent = t.footerRight;
    document.getElementById('uiWallTitle').textContent = t.wallTitle;
    searchInput.placeholder = t.searchPlaceholder;
    document.getElementById('btnSortChrono').textContent = t.sortChrono;
    document.getElementById('btnSortPrs').textContent = t.sortPrs;

    document.getElementById('btnLangZh').classList.toggle('is-active', state.lang === 'zh');
    document.getElementById('btnLangEn').classList.toggle('is-active', state.lang === 'en');
    document.getElementById('btnThemeDark').classList.toggle('is-active', state.theme === 'dark');
    document.getElementById('btnThemeLight').classList.toggle('is-active', state.theme === 'light');

    updateCruiseButton();
    renderSvgStage();
    renderWall();
    if (state.selectedLogin) renderDetailDrawer();
  }

  async function copyMarkdownSnippet() {
    const text = I18N[state.lang].mdSnippet;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    showToast(I18N[state.lang].copiedToast);
  }

  // 鼠标滚轮横向滚动 + 触控板双指横滑
  scroller.addEventListener(
    'wheel',
    (ev) => {
      const absX = Math.abs(ev.deltaX);
      const absY = Math.abs(ev.deltaY);
      if (absY > absX && absY > 0) {
        ev.preventDefault();
        stopCruise();
        scroller.scrollLeft += ev.deltaY * 1.15;
        updateScrollHud();
      } else if (absX > 0) {
        stopCruise();
      }
    },
    { passive: false }
  );

  // 鼠标按住拖拽平滑滑动
  let isDown = false;
  let wasDragged = false;
  let startX = 0;
  let startScrollLeft = 0;

  scroller.addEventListener('pointerdown', (ev) => {
    if (ev.button !== 0) return;
    stopCruise();
    isDown = true;
    wasDragged = false;
    startX = ev.clientX;
    startScrollLeft = scroller.scrollLeft;
    scroller.classList.add('is-dragging');
  });
  window.addEventListener('pointermove', (ev) => {
    if (!isDown) return;
    const dx = ev.clientX - startX;
    if (Math.abs(dx) > 4) wasDragged = true;
    scroller.scrollLeft = startScrollLeft - dx;
    updateScrollHud();
  });
  window.addEventListener('pointerup', () => {
    if (!isDown) return;
    isDown = false;
    scroller.classList.remove('is-dragging');
    setTimeout(() => { wasDragged = false; }, 30);
  });

  scroller.addEventListener('scroll', updateScrollHud, { passive: true });

  // 按钮绑定
  document.getElementById('btnLangZh').addEventListener('click', () => { state.lang = 'zh'; applyTextsAndTheme(); });
  document.getElementById('btnLangEn').addEventListener('click', () => { state.lang = 'en'; applyTextsAndTheme(); });
  document.getElementById('btnThemeDark').addEventListener('click', () => { state.theme = 'dark'; applyTextsAndTheme(); });
  document.getElementById('btnThemeLight').addEventListener('click', () => { state.theme = 'light'; applyTextsAndTheme(); });
  document.getElementById('btnCopyMdTop').addEventListener('click', copyMarkdownSnippet);
  document.getElementById('btnCopyMdBox').addEventListener('click', copyMarkdownSnippet);

  document.getElementById('btnJumpStart').addEventListener('click', () => {
    stopCruise();
    scroller.scrollTo({ left: 0, behavior: 'smooth' });
  });
  document.getElementById('btnJumpDec').addEventListener('click', () => {
    stopCruise();
    scroller.scrollTo({ left: Math.max(0, DATA.decStartX - 180), behavior: 'smooth' });
  });
  document.getElementById('btnJumpNext').addEventListener('click', () => {
    stopCruise();
    scroller.scrollTo({ left: scroller.scrollWidth, behavior: 'smooth' });
  });
  document.getElementById('btnAutoCruise').addEventListener('click', startCruise);

  searchInput.addEventListener('input', () => {
    state.query = searchInput.value;
    renderWall();
  });
  document.getElementById('btnSortChrono').addEventListener('click', () => {
    state.sort = 'chrono';
    document.getElementById('btnSortChrono').classList.add('is-active');
    document.getElementById('btnSortPrs').classList.remove('is-active');
    renderWall();
  });
  document.getElementById('btnSortPrs').addEventListener('click', () => {
    state.sort = 'prs';
    document.getElementById('btnSortPrs').classList.add('is-active');
    document.getElementById('btnSortChrono').classList.remove('is-active');
    renderWall();
  });

  // 暴露最小只读调试钩子供无头浏览器验收使用
  window.__acvTimelinePreview = {
    setTheme(theme) { state.theme = theme; applyTextsAndTheme(); },
    setLang(lang) { state.lang = lang; applyTextsAndTheme(); },
    scrollToStart() { stopCruise(); scroller.scrollLeft = 0; updateScrollHud(); },
    scrollToDec() { stopCruise(); scroller.scrollLeft = Math.max(0, DATA.decStartX - 180); updateScrollHud(); },
    scrollToEnd() { stopCruise(); scroller.scrollLeft = scroller.scrollWidth; updateScrollHud(); },
    focusContributor(login) { focusContributor(login, true); },
    getMeta() {
      return {
        theme: state.theme,
        lang: state.lang,
        scrollLeft: scroller.scrollLeft,
        scrollWidth: scroller.scrollWidth,
        clientWidth: scroller.clientWidth,
        contributorCount: DATA.contributors.length,
        totalMergedPrs: DATA.totalExternalMergedPrs
      };
    }
  };

  applyTextsAndTheme();
})();
</script>
</body>
</html>`;
}

async function main() {
  const opts = parseCliArgs(process.argv.slice(2));
  if (!fs.existsSync(opts.input)) {
    throw new Error(`Input contributor JSON not found: ${opts.input}`);
  }

  const rawJson = JSON.parse(fs.readFileSync(opts.input, 'utf8'));
  const baseContributors = Array.isArray(rawJson.contributors) ? rawJson.contributors : [];
  if (baseContributors.length === 0) {
    throw new Error('Input contributor JSON contains 0 contributors.');
  }

  // 1. 同步扫描 git log origin/main 交叉核验外部提交者 / cherry-pick / Co-authored-by
  const gitScan = scanGitOriginMainContributors(opts.gitRepo, baseContributors);

  const mergedList = baseContributors.map((c) => {
    const gitSt = gitScan.statsByLogin.get(c.login);
    const curated = CURATED_LABELS[c.login];
    return {
      ...c,
      labelZh: curated ? curated.zh : autoCompactLabel(c.firstPrTitle, 'zh'),
      labelEn: curated ? curated.en : autoCompactLabel(c.firstPrTitle, 'en'),
      gitCommitsOnMain: gitSt ? gitSt.commitCount : 0,
      gitCoAuthoredCount: gitSt ? gitSt.coAuthoredCount : 0,
      cherryPickNotes: gitSt ? gitSt.cherryPickNotes : []
    };
  });

  // 如 git log 中发现尚未收录的新外部真实作者，自动纳入
  for (const extra of gitScan.extraOnlyInGit.values()) {
    mergedList.push({
      ...extra,
      labelZh: autoCompactLabel(extra.firstPrTitle, 'zh'),
      labelEn: autoCompactLabel(extra.firstPrTitle, 'en'),
      gitCommitsOnMain: 1,
      gitCoAuthoredCount: 0,
      cherryPickNotes: []
    });
  }

  // 严格按首次提交/合入时间从早到晚精确排序（2026-11-11 #3 @anyu0804 起至 2026-12-22 最新）
  mergedList.sort((a, b) => {
    const ta = new Date(a.firstCreatedAt).getTime();
    const tb = new Date(b.firstCreatedAt).getTime();
    if (ta !== tb) return ta - tb;
    return (a.firstPrNumber || 999999) - (b.firstPrNumber || 999999);
  });

  const totalExternalMergedPrs = mergedList.reduce((acc, c) => acc + (Number(c.totalMergedPrs) || 0), 0);

  // 2. 并发抓取 GitHub 64px 真实头像并转为内联 Base64 Data URI（带高质感几何首字母 SVG 兜底）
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

  // 3. 计算精密时间轴几何坐标
  const layout = computeTimelineLayout(enrichedContributors);

  // 4. 渲染全部动态 SVG（独立导出主深/浅 SVG 带双语眉标致意；预览台内嵌纯中/纯英四套完整 SVG）
  const standaloneDarkSvg = renderTimelineSvg(layout, {
    theme: 'dark',
    lang: 'en',
    bilingualFooter: true,
    idPrefix: 'acv-dark',
    totalPrs: totalExternalMergedPrs
  });
  const standaloneLightSvg = renderTimelineSvg(layout, {
    theme: 'light',
    lang: 'en',
    bilingualFooter: true,
    idPrefix: 'acv-light',
    totalPrs: totalExternalMergedPrs
  });

  const previewSvgs = {
    zhDark: renderTimelineSvg(layout, {
      theme: 'dark',
      lang: 'zh',
      idPrefix: 'pv-zh-dark',
      totalPrs: totalExternalMergedPrs
    }),
    zhLight: renderTimelineSvg(layout, {
      theme: 'light',
      lang: 'zh',
      idPrefix: 'pv-zh-light',
      totalPrs: totalExternalMergedPrs
    }),
    enDark: renderTimelineSvg(layout, {
      theme: 'dark',
      lang: 'en',
      idPrefix: 'pv-en-dark',
      totalPrs: totalExternalMergedPrs
    }),
    enLight: renderTimelineSvg(layout, {
      theme: 'light',
      lang: 'en',
      idPrefix: 'pv-en-light',
      totalPrs: totalExternalMergedPrs
    })
  };

  // 5. 构建单文件零外链双语真机预览台 HTML
  const appIcons = {
    dark: readAssetDataUri('assets/icon-dark.png', 'image/png'),
    light: readAssetDataUri('assets/icon-light.png', 'image/png')
  };
  const previewHtml = buildPreviewHtml({
    layout,
    contributors: enrichedContributors,
    totalMergedPrs: totalExternalMergedPrs,
    gitMeta: { scannedCommits: gitScan.scannedCommits, extraOnlyInGitCount: gitScan.extraOnlyInGit.size },
    svgs: previewSvgs,
    appIcons
  });

  // 6. 写入输出目录与仓库 docs/assets 目录
  fs.mkdirSync(opts.outputDir, { recursive: true });
  const darkSvgPath = path.join(opts.outputDir, 'contributors-timeline-dark.svg');
  const lightSvgPath = path.join(opts.outputDir, 'contributors-timeline-light.svg');
  const htmlPath = path.join(opts.outputDir, 'README贡献者动态可滑动时间轴-双语真机预览台.html');

  fs.writeFileSync(darkSvgPath, standaloneDarkSvg, 'utf8');
  fs.writeFileSync(lightSvgPath, standaloneLightSvg, 'utf8');
  fs.writeFileSync(htmlPath, previewHtml, 'utf8');

  if (opts.repoAssetsDir && path.resolve(opts.repoAssetsDir) !== path.resolve(opts.outputDir)) {
    fs.mkdirSync(opts.repoAssetsDir, { recursive: true });
    fs.writeFileSync(path.join(opts.repoAssetsDir, 'contributors-timeline-dark.svg'), standaloneDarkSvg, 'utf8');
    fs.writeFileSync(path.join(opts.repoAssetsDir, 'contributors-timeline-light.svg'), standaloneLightSvg, 'utf8');
  }

  const summary = {
    generatedAt: new Date().toISOString(),
    outputDir: opts.outputDir,
    contributorCount: enrichedContributors.length,
    totalExternalMergedPrs,
    firstContributor: {
      login: enrichedContributors[0].login,
      pr: enrichedContributors[0].firstPrNumber,
      date: enrichedContributors[0].firstCreatedAt.slice(0, 10)
    },
    latestContributor: {
      login: enrichedContributors[enrichedContributors.length - 1].login,
      pr: enrichedContributors[enrichedContributors.length - 1].firstPrNumber,
      date: enrichedContributors[enrichedContributors.length - 1].firstCreatedAt.slice(0, 10)
    },
    svgDimensions: { width: layout.SVG_W, height: layout.SVG_H },
    avatars: {
      githubFetched: githubAvatarCount,
      fallbackSvg: fallbackAvatarCount
    },
    gitCrossCheck: {
      repo: opts.gitRepo,
      scannedCommits: gitScan.scannedCommits,
      extraOnlyInGitCount: gitScan.extraOnlyInGit.size
    },
    files: {
      html: { path: htmlPath, bytes: fs.statSync(htmlPath).size },
      darkSvg: { path: darkSvgPath, bytes: fs.statSync(darkSvgPath).size },
      lightSvg: { path: lightSvgPath, bytes: fs.statSync(lightSvgPath).size }
    }
  };

  if (opts.metaOut) {
    fs.mkdirSync(path.dirname(opts.metaOut), { recursive: true });
    fs.writeFileSync(opts.metaOut, JSON.stringify(summary, null, 2), 'utf8');
  }

  console.log(JSON.stringify(summary, null, 2));
}

main().catch((err) => {
  console.error('[generate-contributors-timeline] Fatal:', err);
  process.exit(1);
});
