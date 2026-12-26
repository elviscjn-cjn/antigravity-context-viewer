# 参与共建与 PR 准入指南 · Contributing Guide

**简体中文** · [English](#contributing-guide-en)

欢迎来到 **Antigravity Context Viewer** 社区. 这个项目能从最初的轻量看板一步步打磨成今天的功能体系, 离不开每一位朋友提的真实痛点、脑洞建议与代码贡献.

我们把这份指南写得既坦诚又清晰, 目标只有一个: **零门槛欢迎每一位用户的真实反馈, 同时用认真的工程标准守护好所有用户手里的稳定体验.**

---

## 一. 不会写代码也能参与建设: 热烈欢迎提 Issue 与想法

你完全不需要懂插件源码就能帮这个项目变得更好.

- **遇到 Bug 或体验别扭**: 只要附带你的客户端版本、插件版本、截图或复现步骤在 [Issues](https://github.com/elvisc06/antigravity-context-viewer/issues) 或 [#161 综合留言板](https://github.com/elvisc06/antigravity-context-viewer/issues/161) 告诉我们, 每一条真实反馈都会被认真阅读和跟进.
- **功能脑洞与交互建议**: 觉得哪张图表不够直观、哪个工作流还能更顺手, 直接开 Issue 聊你的真实使用场景即可.
- **请勿刷空洞占坑评论**: 请不要在 Issue 下仅回复一句无实质内容的 `Working on a fix for this now` 却没有根因分析或代码进展, 把协作空间留给真正认真排查的朋友.

---

## 二. 提交 Pull Request 前请先认真做好这 4 步

如果你愿意动手写代码提交 PR, 非常欢迎加入贡献者行列. 所有合入的 PR 都会在 Release Notes 与 README 贡献者墙中永久署名致谢. 为确保你的心血能顺利合入, 动笔前请务必认真阅读并遵守以下协作约定:

1. **先读透上下文、UI 组件库规范与配色引擎再动笔**
   - 请先阅读仓库根目录的 [`AGENTS.md`](AGENTS.md)、[`docs/UI_COMPONENT_SPEC.md`](docs/UI_COMPONENT_SPEC.md) 与目标模块源码, 弄清数据流向与跨端边界（核心采集、账本与本地代理位于 `lib/`, 面板渲染层源码位于 `src/renderer/`, 原生插件宿主位于 `sidecars/panel/`, VS Code 扩展位于 `ide/vscode/`）.
   - **UI 改动硬性前置条件**: 凡涉及界面组件、弹窗、二级菜单、开关、下拉或卡片的新增与改造, 必须优先复用 [`docs/UI_COMPONENT_SPEC.md`](docs/UI_COMPONENT_SPEC.md) 中既有的组件规范与公共控件, 并完整接入 [`src/renderer/colors.js`](src/renderer/colors.js) 配色引擎令牌（如 `--ag-panel-popover-bg`、`--ag-panel-popover-fg`、`--ag-host-fg`、`--ag-host-border`、`--ag-host-control-border`、`--ag-host-accent*`、`--ag-panel-row-bg` 等）, 监听 `ag-host-theme-palette-change` 同步多主题与自定义配色, 请勿裸用 `var(--popover, #...)` 或硬编码暗/浅底色绕过配色引擎.
   - 先检索近期开放及已合并的 Issues / PRs, 复用仓库既有的存储、主题令牌、横向导航与多语言工具函数, 避免重复造轮子或用硬塞补丁破坏已有功能.
2. **未完成自测前请挂 `Draft`, 完全就绪后再切 `Ready for review`**
   - 还在边写边改、补测试或自我走查的 PR, 创建时请统一选择 **Draft Pull Request**（标题可前缀 `[WIP]`）.
   - 我们严格尊重贡献者的开发节奏, 不会提前抢合 `Draft` 状态的 PR. 当你确认代码、测试与多语言全部自检通过后, 请主动点击 **Ready for review**, 我们会第一时间启动正式评审.
3. **只改 `src/renderer/` 源码即可, 无需被构建产物冲突劝退**
   - `lib/meter-renderer.js` 是由 `npm run build:renderer` 自动生成的单文件打包产物.
   - 本地开发测试时请运行 `npm run build:renderer` 验证效果. 若因主分支迭代导致 `lib/meter-renderer.js` 出现合并冲突, 你无需耗费精力手工解决该产物冲突, 只要确保 `src/renderer/` 源码干净无误, 合入时维护者会统一基于最新主线重新构建.
4. **一个 PR 聚焦解决一类明确问题**
   - 尽量保持每个 PR 职责单一、边界清晰, 不要在同一 PR 中混入无关的大范围格式化或未说明的顺手重构.

---

## 三. PR 合入的 6 条硬核质量准入线

我们非常珍视大家的贡献热情, 但为了对成千上万日常开着客户端干活的用户负责, **只有同时满足以下 6 条工程准入标准的 PR 才会被合入主分支**:

| 准入维度 | 必须达成的具体标准与本地自检命令 | 为什么必须严格把关 |
| :--- | :--- | :--- |
| **1. 防回归与自动化测试** | 修复 Bug 或新增功能必须补充对应的 `node:test` 自动化测试 (`tests/*.test.js`), 并运行 `npm test` 确保既有功能无退化 | 插件横跨标准版、原生插件版与 VS Code 三端, 缺少测试守护的改动极易在后续迭代中静默损坏其他模块 |
| **2. 多语言与 UI 组件库 / 配色引擎强制接入** | 所有用户可见新文案必须接入多语言字典并通过 `npm run check:locales` 与 `npm run check:i18n-strict`; **所有 UI 改动必须复用 [`docs/UI_COMPONENT_SPEC.md`](docs/UI_COMPONENT_SPEC.md) 既有组件规范并接入 `colors.js` 配色引擎令牌（`--ag-panel-popover-bg`、`--ag-host-*`、`--ag-panel-*` 等）, 通过 `npm run check:ui-theme` 静态门禁**并在原生深色、原生浅色与自定义配色主题下验证一致性 | 杜绝新建浮层/菜单遗漏配色引擎导致视觉割裂, 确保全球多语言与多主题用户获得一致的原生视觉质感 |
| **3. 免外部重依赖与宿主安全** | 运行时坚持使用 Node.js 内置模块（`>= 22.4.0`）与仓库内置引擎, 不擅自引入第三方 npm 运行时依赖; Windows 后台子进程必须声明 `windowsHide: true` 与有限超时, 请勿强杀宿主客户端 | 保持发行包开箱即用、无黑框弹窗闪烁且不干扰用户正在运行的会话 |
| **4. 性能与磁盘写入卫生** | 高频轮询路径必须具备签名脏检查或内容未变免写盘保护, 窗口处于后台隐藏态（`document.hidden`）时应跳过非必要的 DOM 重绘与动画帧循环 | 避免后台空转占用 CPU、点击开关整页抽动或高频无效重写磨损固态硬盘 |
| **5. 隐私脱敏与仓库清洁度** | 提交前必须通过 `npm run check:clean`, 禁止提交本机绝对路径、真实账号邮箱、OAuth / API 密钥、本地转录日志或临时调试产物 | 守护贡献者本人与全体社区用户的账号凭据与隐私安全 |
| **6. 完整证据与验收清单** | PR 正文须按模板写明根因或背景、核心改动与本地实测验证结果, 并如实勾选 `- [x]` 任务验收清单 | 让代码评审有据可查、高效透明, 加速合入与正式版交付 |

---

## 四. 本地快速自检命令速查

提交或将 PR 切换为 `Ready for review` 前, 建议在仓库根目录依次执行以下门禁自检:

```sh
npm run build:renderer
npm run check:locales
npm run check:i18n-strict
npm run check:ui-theme
npm run check:ui-theme -- --diff-base origin/main
npm test
npm run check:clean
```

如果你是第一次给本项目提 PR, 遇到某项多语言脚本或测试门禁不太熟悉, 完全不用有心理负担 — 先提交 `Draft` PR 并在评论里说明卡点, 我们很乐意给出具体的修改建议陪你一起打磨过关.

---

<a id="contributing-guide-en"></a>

## Contributing Guide (English)

Welcome to **Antigravity Context Viewer**. Whether you are reporting a bug, suggesting an idea, or writing code, your participation is warmly appreciated. This guide explains how anyone can contribute easily while keeping quality standards clear and rigorous so every release stays fast and reliable.

### 1. Issues & Ideas Are Always Welcome (No Coding Required)

- **Bug Reports & UX Rough Edges**: Open an [Issue](https://github.com/elvisc06/antigravity-context-viewer/issues) or leave a note on the [#161 Community Board](https://github.com/elvisc06/antigravity-context-viewer/issues/161) with your client version, plugin version, screenshots, or steps to reproduce.
- **Feature Proposals**: Share your real workflow pain points before jumping straight into large architectural changes.
- **No Empty Claim Comments**: Please avoid posting placeholder comments like `Working on a fix for this now` without actual root-cause findings or code progress.

### 2. Four Habits Before Opening a Pull Request

1. **Read the Architecture, UI Component Spec & Theme Engine First**: Review [`AGENTS.md`](AGENTS.md), [`docs/UI_COMPONENT_SPEC.md`](docs/UI_COMPONENT_SPEC.md), and surrounding modules (`lib/` for core/proxy/ledger logic, `src/renderer/` for UI modules, `sidecars/panel/` for the native plugin host, `ide/vscode/` for the VS Code extension). **Mandatory UI Precondition**: Any UI addition or update (menus, popovers, dialogs, switches, cards, controls) must reuse existing primitives from [`docs/UI_COMPONENT_SPEC.md`](docs/UI_COMPONENT_SPEC.md) and consume `src/renderer/colors.js` theme-engine tokens (`--ag-panel-popover-bg`, `--ag-panel-popover-fg`, `--ag-host-fg`, `--ag-host-border`, `--ag-host-control-border`, `--ag-host-accent*`, `--ag-panel-row-bg`, etc.) instead of bare `var(--popover, ...)` or hardcoded surface hex colors.
2. **Use `Draft` While Iterating, Switch to `Ready for review` When Done**: Keep work-in-progress PRs in **Draft** status while you are still testing or polishing. We will never prematurely merge a Draft PR. Switch it to **Ready for review** once all checks pass.
3. **Focus on `src/renderer/` Source Files**: `lib/meter-renderer.js` is generated by `npm run build:renderer`. Build it locally for testing, and do not worry if upstream commits cause bundle conflicts in `lib/meter-renderer.js` — maintainers will rebuild the bundle cleanly from source during integration.
4. **Keep Scope Focused**: Solve one well-defined problem per PR without unrelated reformatting.

### 3. Six Merge Criteria for Pull Requests

To keep the plugin rock-solid across desktop, native plugin, and VS Code editions, a PR is eligible for merge only when all six criteria below are met:

| Area | Requirement & Local Verification | Why It Matters |
| :--- | :--- | :--- |
| **1. Zero Regression & Automated Tests** | Include targeted `node:test` coverage in `tests/*.test.js` and ensure `npm test` passes without breaking existing behavior | Protects dozens of cross-edition modules from silent regressions |
| **2. Multi-Language i18n & Mandatory UI Component / Theme-Engine Integration** | Wire all user-facing strings through the i18n dictionaries (`npm run check:locales` & `npm run check:i18n-strict`); **all UI changes must reuse [`docs/UI_COMPONENT_SPEC.md`](docs/UI_COMPONENT_SPEC.md) component conventions, bind surfaces/controls to `src/renderer/colors.js` theme-engine tokens (`--ag-panel-popover-bg`, `--ag-host-*`, `--ag-panel-*`), pass `npm run check:ui-theme`**, and verify stock dark, stock light, and custom panel themes | Eliminates unstyled dark/light popovers that bypass the theme engine and preserves native consistency & WCAG contrast across all themes |
| **3. Zero Heavy Dependencies & Host Safety** | Stick to Node.js built-ins (`>= 22.4.0`) without adding runtime npm packages; pass `windowsHide: true` and bounded timeouts on Windows subprocesses, and never kill a running host client | Keeps bundles lightweight, flicker-free, and non-disruptive |
| **4. Performance & Disk Hygiene** | Guard polling paths with signature dirty-checking and unchanged-write skipping; suspend non-essential DOM repaints/animations while `document.hidden === true` | Prevents idle CPU drain, layout jitter, and unnecessary SSD write amplification |
| **5. Privacy & Cleanliness Gate** | Pass `npm run check:clean` with zero local machine paths, personal emails, tokens, API keys, transcripts, or scratch artifacts | Protects contributor and user credentials |
| **6. Clear Evidence & Task Checklist** | Document root cause, key changes, and verification outputs in the PR description with all `- [x]` checklist items completed | Enables fast, transparent code review and batched release delivery |

If this is your first contribution and you run into a check failure, feel free to open a Draft PR and ask — we are happy to help you get it across the finish line.
