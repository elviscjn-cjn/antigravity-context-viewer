<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../../assets/icon-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="../../assets/icon-light.png" />
    <img src="../../assets/icon-dark.png" alt="Antigravity Context Viewer" width="64" valign="middle" />
  </picture>
  &nbsp;Antigravity Context Viewer
</h1>

<p align="center">
  <a href="https://github.com/elvisc06/antigravity-context-viewer/stargazers"><img src="https://img.shields.io/github/stars/elvisc06/antigravity-context-viewer?style=flat-square&amp;label=%E2%98%85&amp;color=3375cb" alt="GitHub Stars" /></a>
  <a href="https://github.com/elvisc06/antigravity-context-viewer"><img src="https://img.shields.io/badge/Star%20%E6%94%AF%E6%8C%81%E9%A1%B9%E7%9B%AE-%E2%98%85-d4a537?style=flat-square&amp;logo=github" alt="Star 支持项目" /></a>
  <a href="https://github.com/elvisc06/antigravity-context-viewer/releases"><img src="https://img.shields.io/github/v/release/elvisc06/antigravity-context-viewer?style=flat-square&amp;color=16866d" alt="Latest Release" /></a>
  <a href="../../LICENSE"><img src="https://img.shields.io/badge/license-MIT-08C?style=flat" alt="License: MIT" /></a>
  <a href="#configure"><img src="https://img.shields.io/badge/UI-21%20languages-6863c7?style=flat-square" alt="21 UI languages" /></a>
  <img src="https://img.shields.io/badge/Windows%20%7C%20macOS%20%7C%20Linux-4493F8?style=flat-square" alt="Supported Platforms: Windows, macOS, Linux" />
  <a href="https://x.com/nan_elvis"><img src="https://img.shields.io/badge/%40nan__elvis-000000?style=flat-square&amp;logo=x&amp;logoColor=white" alt="X @nan_elvis" /></a>
</p>

<p align="center">
  <sub>
    <a href="../../README.md">English</a> · <b>简体中文</b> · <a href="README.zh-TW.md">繁體中文</a> · <a href="README.ja.md">日本語</a> · <a href="README.ko.md">한국어</a> · <a href="README.es.md">Español</a> · <a href="README.fr.md">Français</a> · <a href="README.de.md">Deutsch</a> · <a href="README.pt-BR.md">Português (Brasil)</a> · <a href="README.it.md">Italiano</a><br />
    <a href="README.ru.md">Русский</a> · <a href="README.uk.md">Українська</a> · <a href="README.ar.md">العربية</a> · <a href="README.hi.md">हिन्दी</a> · <a href="README.id.md">Bahasa Indonesia</a> · <a href="README.vi.md">Tiếng Việt</a> · <a href="README.th.md">ไทย</a> · <a href="README.tr.md">Türkçe</a> · <a href="README.nl.md">Nederlands</a> · <a href="README.pl.md">Polski</a> · <a href="README.nb-NO.md">Norsk bokmål</a>
  </sub>
</p>

<h2 align="center">看清每一轮请求占用了多少上下文</h2>

<p align="center">在 Antigravity 会话里查看原文和缓存命中情况. 从本地账本追踪用量、额度和模型速度.</p>

<!-- BEGIN_LATEST_RELEASE_MID -->
<p align="center"><b>最新版本 v1.1.82 (2026-12-26)</b> · 修复 CDP 热更新或关闭汉化时 Electron 隔离上下文 preload 旧观察器抢改闪回 (#577), 支持思考/工作计时标题 0ms 同步翻写 (#574), 加固侧边栏汇总锚点防误挂与透明毛玻璃输入卡流光识别 (#573, #575), 并补齐 Antigravity 2.42+ 模型选择器推理档位边界 (#576) · <a href="../../docs/RELEASE_NOTES.md">完整更新说明</a></p>
<!-- END_LATEST_RELEASE_MID -->

<p align="center"><b><a href="#install">快速安装</a> &nbsp; · &nbsp; <a href="#tour">功能导览</a> &nbsp; · &nbsp; <a href="#configure">配置速查</a> &nbsp; · &nbsp; <a href="#agents">交给 AI 安装</a> &nbsp; · &nbsp; <a href="#contributing">参与共建</a> &nbsp; · &nbsp; <a href="https://github.com/elvisc06/antigravity-context-viewer/releases">下载发行包</a></b></p>

<p align="center"><a href="https://raw.githubusercontent.com/elvisc06/antigravity-context-viewer/promo-assets/v1.0.97-live/zh-CN/hero.webp"><img src="https://raw.githubusercontent.com/elvisc06/antigravity-context-viewer/promo-assets/v1.0.97-live/zh-CN/hero.webp" width="1040" alt="Antigravity 真实桌面客户端三栏界面与十二卡工作台" /></a></p>

<a id="tour"></a>

## 功能导览

全部配图均为真实桌面客户端 1:1 实拍, 演示数据使用虚构账号和工作区. 点击图片可查看大图.

### 01　从上下文占用追到原文

精简概览与顶栏常驻遥测胶囊实时呈现 5 分钟缓存倒计时、TTFT 首字延迟、流式速度与距 97% 压缩线的余量. 打开十二卡可定制工作台可自由拖拽排序与调整列宽, 在上下文解剖中通过 WizTree 存储格子下钻直读技能、规则、MCP 与文件原文. 在请求流谱中点选单步或框选区间, 在协同面板以 Astro 编队查看多代理分工并本地生成交接提示词.

<p align="center"><a href="https://raw.githubusercontent.com/elvisc06/antigravity-context-viewer/promo-assets/v1.0.97-live/zh-CN/feature-context.webp"><img src="https://raw.githubusercontent.com/elvisc06/antigravity-context-viewer/promo-assets/v1.0.97-live/zh-CN/feature-context.webp" width="960" alt="十二卡可定制工作台与上下文解剖 WizTree 下钻" /></a></p>

### 02　判断本周额度能否撑到重置

对照共享池的 5H 和 7D 双窗口, 结合本地消耗估算剩余 Token 与耗尽时间. 从左侧栏账号卡片直接展开多账号悬浮快切浮窗, 查看 Pro 与 Ultra 方案快照及自动切号规则. 在模型横向比较中按多档日期窗口对比多模型首字延迟与流式生成速度.

<p align="center"><a href="https://raw.githubusercontent.com/elvisc06/antigravity-context-viewer/promo-assets/v1.0.97-live/zh-CN/feature-usage-quota.webp"><img src="https://raw.githubusercontent.com/elvisc06/antigravity-context-viewer/promo-assets/v1.0.97-live/zh-CN/feature-usage-quota.webp" width="960" alt="多账号快捷切号、5H 与 7D 额度预测和多模型速度对比" /></a></p>

### 03　从一天的用量定位到会话

顶部五格指标条与四大周期汇总卡并列呈现累计、今日、本月与年度体量. 在跨会话汇总中合并桌面端与 CLI 本地账本, 按日期范围、项目、工具、技能或命令筛选会话. 在分析子页中核查按模型成本分布、API 参考价值、请求级明细台账、缓存记录与多币种订阅核算.

<p align="center"><a href="https://raw.githubusercontent.com/elvisc06/antigravity-context-viewer/promo-assets/v1.0.97-live/zh-CN/feature-analytics-cost.webp"><img src="https://raw.githubusercontent.com/elvisc06/antigravity-context-viewer/promo-assets/v1.0.97-live/zh-CN/feature-analytics-cost.webp" width="960" alt="个人用量主页跨会话汇总、按模型成本分布与请求明细台账" /></a></p>

### 04　五大周期多维读透 Token 活动

覆盖每天 52 周自适应分位热力图、近 19 周热力加柱图与近四月日历, 每周趋势与七日拆解, 每月脉冲波形、周际山脊与月相刻盘三视图, 今年 12 个月年度总览以及累计总量全周期曲线. 热力图底部直接标出五档真实 Token 区间数值, 五档色阶支持逐格独立自定义.

<p align="center"><a href="https://raw.githubusercontent.com/elvisc06/antigravity-context-viewer/promo-assets/v1.0.97-live/zh-CN/feature-monthly-charts.webp"><img src="https://raw.githubusercontent.com/elvisc06/antigravity-context-viewer/promo-assets/v1.0.97-live/zh-CN/feature-monthly-charts.webp" width="960" alt="52 周自适应分位热力图五档区间图例与月度多维脉冲波形" /></a></p>

### 05　在对话中继续工作

输入框支持四色极光流光、Tab 实时打字幽灵预测与对话草稿可选恢复. 回复内内置 4 档响应式本地媒体画廊与缩放灯箱, 支持长代码块自动折叠、右键定位本地文件与任意轮次分支. 左侧栏提供 45° 快捷置顶图钉与九态实时状态胶囊, 支持精选轮次导出 Markdown、PDF 或 HTML, 并可用独立 cli-ui 看板并排查看多命令行会话.

<p align="center"><a href="https://raw.githubusercontent.com/elvisc06/antigravity-context-viewer/promo-assets/v1.0.97-live/zh-CN/feature-interactions.webp"><img src="https://raw.githubusercontent.com/elvisc06/antigravity-context-viewer/promo-assets/v1.0.97-live/zh-CN/feature-interactions.webp" width="960" alt="输入框四色流光、幽灵预测、代码块折叠与响应式本地媒体画廊" /></a></p>

### 06　按工作区配置面板与外部模型

原生集成独立 Context Viewer 设置分类页, 分别保存精简和完整模式预设. 内置外部模型 API 直连配置中心（支持 11 大官方品牌矢量图标自动挂载与子代理路由）、模型独立上下文预算、压缩后自动记忆回注、WSL2 原生插件跨端自动桥接、两阶段原子在线更新自愈、24K 流光黑金主题与 5K 纪念赛博铭牌及 21 种面板语言. 桌面端专属能力及适用条件见下方说明.

<p align="center"><a href="https://raw.githubusercontent.com/elvisc06/antigravity-context-viewer/promo-assets/v1.0.97-live/zh-CN/feature-settings.webp"><img src="https://raw.githubusercontent.com/elvisc06/antigravity-context-viewer/promo-assets/v1.0.97-live/zh-CN/feature-settings.webp" width="960" alt="原生集成设置页、11 品牌外部模型直连中心、独立预算与 24K 流光黑金" /></a></p>

### 07　无需切出客户端：内置全仓库 Issue 话题频道与 PR 实时广场

在左侧会话栏直接打开内置社区讨论广场, 实时同步浏览全仓库每一条 Issue 话题与代码 PR. 顶部支持双轨实时弹幕 (`0.5x`–`2.0x` 顺滑调速并可直接发射上屏同步至 `#161` 综合讨论厅), 左栏支持仅填标题 1 秒创建新话题, 右栏原生渲染 GitHub Markdown、图片与 GIF 动图、点击灯箱放大预览、引用回复与单色矢量 Reactions 互动. 左下角切号卡片内配备 21 国圆形国旗 3D 滚屏选语言, 并支持拖出独立的悬浮额度条随时盯盘.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../assets/feature-community-hub-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="../assets/feature-community-hub-light.svg" />
    <img src="../assets/feature-community-hub-dark.svg" width="960" alt="内置全仓库 GitHub Issue 与 PR 实时社区广场、双轨弹幕、1 秒仅标题开帖、21 国国旗 3D 滚屏与可拖拽独立额度悬浮窗" />
  </picture>
</p>

<details>
<summary><b>展开高清界面总览</b></summary>

<a href="https://raw.githubusercontent.com/elvisc06/antigravity-context-viewer/promo-assets/v1.0.97-live/zh-CN/overview-grid.webp"><img src="https://raw.githubusercontent.com/elvisc06/antigravity-context-viewer/promo-assets/v1.0.97-live/zh-CN/overview-grid.webp" width="100%" alt="Antigravity Context Viewer 全部真机功能界面总览" /></a>

</details>

<a id="configure"></a>

## 架构与配置速查

| 要查看或调整的内容 | 入口 | 数据来源与边界 |
| --- | --- | --- |
| 单次请求 | 会话顶栏 → 上下文解剖 / 请求流谱 | 使用本次会话的请求与可用原文. 缓存倒计时是估算值. |
| 历史用量 | 个人主页 → 上下文汇总 | 本地 SQLite 账本. API 参考价值不代表实际扣费. |
| 额度与账号 | 设置 → 账号与额度 | 以客户端返回的快照为准. 备用账号数据可能滞后. 自动切换受客户端限制. |
| 外部模型 | 设置 → 模型 → 外部模型 API 直连 | 支持 11 大官方品牌预设自动挂载与子代理路由. 计费以对应上游服务商为准. |
| 模型预算 | 设置 → 模型 → 按模型分别设置 | 本地 CloudCode 代理按模型应用配置. 实际上限由客户端和服务端决定. |
| 压缩恢复 | 设置 → Context Viewer → 压缩与内核 | Rehydrate 从本地记录回注最多 45 KB. 需可用的 Python 环境. |
| 跨端与更新 | 设置 → Context Viewer → 语言与关于 | WSL2 远程模式自动桥接 Windows 宿主账本. 在线更新采用两阶段原子切换与校验恢复. |
| 社区讨论 | 左侧会话栏 → 社区讨论 | 同步全仓库 Issue 与 PR 列表. 支持双轨弹幕、仅标题 1 秒开帖、图片/GIF 跟帖与 Reactions. |
| 界面 | 设置 → Context Viewer → 语言与关于 | 面板有 21 种语言, 亦可在切号卡片内滑动 21 国国旗 3D 滚屏切换. 可选深色、浅色、跟随宿主或 24K 流光黑金主题. |

## 使用边界、平台兼容与界面语言

- **上下文与代理边界**：上下文设置的实际效果取决于模型、客户端及服务端限制，不代表所有模型都能无限扩容. 模型设置列表用于配置上下文预算，不会替代客户端切换实际聊天模型. 免 TUN 功能需要可用的本地代理，不是免费网络服务.
- **插件面板 21 种语言**：面板与 VS Code 扩展内置 **21 种界面语言**（简体中文、繁體中文、English、日本語、한국어、Español、Français、Deutsch、Português (Brasil)、Italiano、Русский、Українська、العربية、हिन्दी、Bahasa Indonesia、Tiếng Việt、ไทย、Türkçe、Nederlands、Polski、Norsk bokmål）即时切换与持久保存，覆盖全部页签、图表、价格账单与设置页（`src/renderer/i18n.js`）.
- **客户端汉化与授权说明**：桌面端界面语言支持切换 **简体中文** 或 **英文原版**. Antigravity 界面汉化基于 [Antigravity-Chinese-Localization](https://github.com/antigravity-cn-community/Antigravity-Chinese-Localization)（在 Release `v2.34.0` 基础上增量合并至 `v2.39.0+`，保留既有定制词条），感谢 aabbWei 与 antigravity-cn-community 贡献者. 完整 MIT 许可证与版权声明见随包附带的 [`THIRD_PARTY_NOTICES.md`](../../THIRD_PARTY_NOTICES.md). 因外部繁体词典仓库 `qqxpee/antigravity2-cn` 未声明开源许可证，本版本未内置客户端繁體词典，繁體中文选项仅作用于插件自身面板.

<details>
<summary><b>2.34.0–2.40.0+ 平台兼容与 macOS 签名保护边界说明</b></summary>

已在 Windows 桌面客户端实机验证标准版、原生插件版与 VS Code 扩展，并针对 macOS / Linux 提供跨平台守护与免改盘运行时支持：

- **Antigravity `2.34.0–2.40.0+` 核心兼容**：完整适配 `2.34.0` 窗口加载锚点（`loadHubWindowUrl`）、`2.39.0` 合并权限菜单与 5 小时滚动限额、`2.40.0` 双槽位凭据（`slottedTokenStorage`）原子切号与三栏并排缩放. 内置高密度 PDF 学术文档满帧顺滑豁免（Issue #265）、Windows `BaseWindow + WebContentsView` 顶栏空白区 DPI 安全拖拽与双击最大化（Issue #266）、以及 macOS `LaunchAgent` `Interactive` 防小核限频（Issue #246）.
- **macOS `ElectronAsarIntegrity` 与应用包签名**：`node cli.js check` 会预检签名与 ASAR 完整性. 对启用 `ElectronAsarIntegrity` 或带发行方签名的 `.app`，默认优先推荐使用**官方原生插件模式**或免改盘 **`node cli.js watch`**，避免改写 `app.asar` 破坏代码签名与 `language_server` 定时任务.
- **CDP 免改盘运行时汉化限制**：通过原生插件 Sidecar、`watch` / `live --chinese` 或 `chinese:enable --live` 注入的运行时汉化完全运行于本机回环 CDP 渲染层，不修改 `app.asar` 与 `language_server`. 默认仅注入主渲染窗口与 Antigravity 内置白名单 `plugin://` 子框架；Electron 原生顶栏菜单、系统托盘菜单与 OS 原生弹窗无法通过 CDP 汉化；关闭后刷新（`Cmd/Ctrl+R`）或重启窗口即可恢复英文原版 DOM.
- **macOS 单原版 Dock 图标 + LaunchAgent 自动接管**：如希望 Dock 仅保留官方 `Antigravity` 图标，可运行 `node cli.js launcher:remove` 后启用常驻 LaunchAgent：`node cli.js autostart:enable --live-only --no-launch --relaunch --keep-alive --force`. 点击原版 Dock 图标时自动带调试端口接管挂载，按 `Cmd+Q` 退出时不会自动重新弹出客户端.

</details>

---

<a id="agents"></a>

## 给 AI 智能体的一键安装指令 (For AI Agents)

如果你将本仓库交给 AI 助手安装，只需对 AI 说：**「读取仓库里的 `AGENTS.md` 或 `README.md`，帮我安装这个上下文查看器与 Token 看板」**.

AI 智能体可在仓库根目录按需选择官方原生插件模式（免改盘首选）或标准 ASAR 持久化安装，**涉及主进程/预加载/新模块升级时必须完全重启客户端**：

```bash
# 方式 A（推荐）：安装为官方原生插件（免改盘，不修改 app.asar）
node cli.js install-plugin

# 方式 B：标准 ASAR 持久化安装与常驻守护
node cli.js install

# 完全退出所有 Antigravity 窗口（含系统托盘图标中的“退出”）并重新打开后验证状态
node cli.js status
```

> [!IMPORTANT] **AI 智能体执行与验证边界规范（见 [`AGENTS.md`](../../AGENTS.md)）**：
> - **无需外部依赖**：内置纯原生 Node.js ASAR 解包/封包引擎（[`lib/asar-engine.js`](../../lib/asar-engine.js)），无需执行 `npm install`.
> - **`node cli.js live` 验证范围说明**：CDP 免改盘热注入仅用于加载前端渲染层检查 UI 排版与文案，无法更新运行中进程的主进程钩子（`lib/meter-main.js`）、预加载桥接接口或后台模块，请勿将其当作完整升级验证.
> - **请勿在对话内强杀宿主进程**：在 Antigravity 会话内执行时，不要关闭或终止 `Antigravity.exe`；持久化安装后由用户手动完全退出并重启客户端后再核查 `status`.
> - **汉化与上下文边界**：安装器通过 SHA-256 校验未修改文件以防止误伤其他补丁. 显示预算变更与补丁加载均不等于真实超长请求已被服务端通过.

---

<a id="install"></a>

## 快速开始 (Quick Start)

选择一种方式即可. 只想在桌面端查看用量时优先选原生插件.

<details open>
<summary><b>01　原生插件 · 保持 app.asar 原样</b></summary>

- **手动解压安装**：前往 [GitHub Releases](https://github.com/elvisc06/antigravity-context-viewer/releases) 下载 `antigravity-context-viewer_<版本号>_plugin.zip`，将其中的 `context-viewer` 文件夹解压到 `~/.gemini/config/plugins/`，随后在 Antigravity 客户端左侧 `Customizations / Plugins` 中启用即可.
- **命令行一键安装与卸载**：在源码仓库或解压目录运行：

```bash
# 安装官方原生插件（同步写入 ~/.gemini/config/plugins/context-viewer）
node cli.js install-plugin

# 卸载官方原生插件并清理启动参数
node cli.js uninstall-plugin
```

- **WSL2 远程模式支持（WSL2 Remote Mode）**：在 Antigravity 2.x 中切换到 WSL2 远程工作区时，在 WSL2 终端内解压发行包并运行一次 `./install-plugin.sh`（或 `node cli.js install-plugin`），将插件部署到 WSL 内的 `~/.gemini/config/plugins/context-viewer/` 即可. 插件在 WSL2 下运行时会自动探测并桥接 Windows 宿主侧的历史额度账本、多账号列表、宿主配置与状态目录；如 Windows 用户目录位于自定义盘或非默认挂载点，可通过 `AG_METER_WIN_USERPROFILE` 或 `AG_METER_STATE_DIR` 环境变量指定.

</details>

<details>
<summary><b>02　安装脚本 · 持久安装与更新恢复</b></summary>

- **Windows**：安装 / 更新双击运行 [`install.bat`](../../install.bat)；卸载 / 还原双击运行 [`uninstall.bat`](../../uninstall.bat). 宿主官方更新后将由常驻守护在安全窗口自动备份新版并恢复插件.
- **macOS / Linux**：安装 / 更新运行 `./install.sh`（[`install.sh`](../../install.sh)）；卸载 / 还原运行 `./uninstall.sh`（[`uninstall.sh`](../../uninstall.sh)）.

</details>

<details>
<summary><b>03　命令行 · 预检、临时挂载和还原</b></summary>

```bash
# 1. 环境健康预检（自动探测 Node、Antigravity 安装路径、CDP 端口与 Python）
node cli.js check

# 2. 官方原生插件安装 / 卸载（免改盘首选）
node cli.js install-plugin
node cli.js uninstall-plugin

# 3. 标准 ASAR 一键安装（持久化注入 + 当前运行窗口 CDP 热生效）与无损还原
node cli.js install
node cli.js restore

# 4. 仅对当前运行窗口进行 CDP 免改盘热挂载或后台守护
node cli.js live
node cli.js live --relaunch
node cli.js watch --live-only
node cli.js watch --chinese
node cli.js stop-watch

# 5. 查看安装状态、终端用量统计与按指定账号单号隔离启动 agy CLI
node cli.js status
node cli.js usage
node cli.js launch-cli --account <email>

# 6. 检查并应用更新 / 免改盘运行时简体中文开关
node cli.js update --check-only
node cli.js update
node cli.js chinese:enable --live
node cli.js chinese:disable --live

# 7. 指定自定义路径安装与系统增强管理（提示词档位、中文标题、客户端语言与品牌展示）
node cli.js install --path "<path-to-app.asar>" --pure-meter-only
node cli.js enhance-status
node cli.js enhance --tier 3 --title on --brand english
node cli.js enhance-restore
```

如果旧版插件目录里的 `cli.js` 不认识 `update` 或 `install-plugin`，请从 [GitHub Releases](https://github.com/elvisc06/antigravity-context-viewer/releases) 下载最新版本解压后运行. 插件更新与 Antigravity 客户端更新相互独立. macOS 签名若已受损，请先换回官方客户端再启用原生插件或 `watch`.

</details>

<details>
<summary><b>04　VS Code · 在编辑器中查看工作区</b></summary>

已在 **Visual Studio Code** 上完成实测，支持 21 种界面语言与多窗口工作区严格隔离.

- **从 Release 安装**：在 [GitHub Releases](https://github.com/elvisc06/antigravity-context-viewer/releases) 下载 `antigravity-context-viewer_<版本号>.vsix`，执行 `code --install-extension antigravity-context-viewer_<版本号>.vsix`，或在 VS Code 扩展面板右上角菜单选择「从 VSIX 安装」.
- **从源码构建**：运行 `npm run build:renderer && node scripts/build-vscode.js`，生成的 `.vsix` 位于 `dist/vscode/`.
- **功能边界**：支持在 VS Code 状态栏、左侧活动栏视图与独立编辑器标签页查看当前工作区的 Antigravity 会话上下文、Token 历史与模型额度，支持会话导出与按文件编号在编辑器打开本机记忆、技能与 MCP 文档. 仅适用于 Antigravity 桌面客户端的功能（修改 `app.asar`、客户端汉化、后台自动切号、免 TUN 代理、内核增强与上下文长度解锁）在 VS Code 扩展中不显示也不执行.

</details>


---

## 自动化测试 (Testing)

```bash
npm test
```

运行 `npm test` 执行全量回归与清洁检查，覆盖双形态面板、SQLite 账本、多账号双槽位切号、原生插件迁移、VS Code 扩展、发布包平铺兼容与渲染层交互. 附件扫描测试可运行 `python -m unittest tests/attachment_scan_test.py`. 自动化测试不替代宿主客户端中的真机安装与界面验证.

---

## 仓库结构 (Repository Structure)

```text
antigravity-context-viewer/
├── cli.js                                  # 统一命令行总入口（自动适配源码 lib/ 与发布包平铺双布局）
├── package.json / plugin.json / mcp_config.json # 清单与官方插件元数据
├── AGENTS.md                               # AI 智能体安装、开发与验证规范
├── README.md / LICENSE / THIRD_PARTY_NOTICES.md # 英文主文档、开源协议与第三方声明
├── install.bat / install.sh / uninstall.*  # 跨平台一键安装与还原脚本
├── lib/                                    # 内部运行时模块（40 个核心 JS/PY，打包时自动平铺向后兼容）
│   ├── asar-engine.js                      # 纯原生 Node.js ASAR 解包/封包引擎
│   ├── install.js / restore.js / host-guard.js # ASAR 安装、无损还原与宿主更新常驻守护
│   ├── native-plugin-installer.js / live-host.js / live-i18n.js # 官方插件部署、回环桥接与运行时汉化
│   ├── meter-main.js / meter-core.js / meter-collector.js / meter-storage.js # 主进程钩子、分词核算与 SQLite 账本
│   ├── meter-accounts.js / meter-webhook.js / meter-cli-launcher.js # 双槽位原子切号、Webhook 与单号隔离 CLI
│   ├── meter-session-export.js / meter-context-unlock.js / meter-enhance.js # 会话导出、上下文解锁与增强
│   ├── meter-renderer.js                   # 渲染层构建产物（由 src/renderer/ 构建生成）
│   └── attachment_scan.py                  # 全格式附件只读分析脚本（Office / PDF / Code）
├── src/renderer/                           # 渲染层源码（精简面板、12 卡完整面板、21 语 locales/ 等）
├── sidecars/panel/                         # Antigravity 官方 Sidecar 面板与轻量 MCP 保活入口
├── ide/vscode/                             # VS Code 扩展源码与 21 国语言 package.nls.*.json
├── i18n/                                   # 客户端简体中文词典与运行时引擎
├── autoguard/ / rehydrate/ / unlock/       # 护栏 Hook、压缩恢复 Hook 与上下文解锁工具链
├── scripts/                                # 构建、6 平台+插件+VSIX 打包、静态门禁与 scripts/installers/
├── tests/                                  # 全部 143 个自动化回归测试与 Python 附件扫描测试
├── assets/                                 # 品牌深浅图标与扩展素材
└── docs/                                   # 设计文档、更新日志、贡献者名单与 21 语 docs/readme/
```

---

## 安全说明与原生窗口辅助程序 (Security & Transparency)

- **用途说明**：Windows 发布包中的可选组件 `scripts/cli-window-helper.exe`（唯一源码 [`scripts/cli-window-helper.cs`](../../scripts/cli-window-helper.cs)）仅用于在从面板一键启动 `agy` CLI 时定位新控制台窗口、按当前工作区居中并激活前台焦点，不包含任何联网、持久化或后台驻留逻辑.
- **构建来源可追溯（Git 无预编译二进制）**：源码仓库不跟踪预编译 `scripts/cli-window-helper.exe`. 发布产物中的二进制仅通过 GitHub Actions（`.github/workflows/release.yml`）在 `windows-latest` 运行器使用 `.NET Framework 4.0` 现场编译并核对 `.sha256`，或本地打包/安装时调用 `csc.exe` 编译到系统临时目录.
- **手动重编命令**：可随时审计源码并用 Windows 自带 `.NET Framework 4.0` 本地重编：
  ```powershell
  C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe /nologo /target:exe /platform:anycpu /optimize+ /out:scripts\cli-window-helper.exe scripts\cli-window-helper.cs
  ```
- **安全软件告警与免杀软降级**：因约 15 KB 的未数字签名原生程序调用了窗口前景控制 API，部分杀毒引擎可能触发启发式提示. 若不希望保留 `.exe` 或被拦截，无需关闭安全软件，直接删除 `scripts/cli-window-helper.exe` 或 `%LOCALAPPDATA%\AntigravityContextMeter\cli-window-helper.exe` 即可，`lib/meter-cli-launcher.js` 会自动降级为标准控制台 `cmd.exe /d /k`，CLI 功能照常工作.

---

<a id="star-summit"></a>

## 冲向 5,000 ★ 山顶 · 真诚求一颗你的 Star

<p align="center">
  <a href="https://github.com/elvisc06/antigravity-context-viewer/stargazers">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/elvisc06/antigravity-context-viewer/live-assets/star-climb-5000-dark.svg" />
      <source media="(prefers-color-scheme: light)" srcset="https://raw.githubusercontent.com/elvisc06/antigravity-context-viewer/live-assets/star-climb-5000-light.svg" />
      <img src="https://raw.githubusercontent.com/elvisc06/antigravity-context-viewer/live-assets/star-climb-5000-dark.svg" width="960" alt="西西弗斯推发光星辰巨石登顶 5,000 Star 山峰 — 点击前往 GitHub 点亮 Star" />
    </picture>
  </a>
  <br />
  <a href="https://github.com/elvisc06/antigravity-context-viewer/stargazers">
    <img src="https://img.shields.io/github/stars/elvisc06/antigravity-context-viewer?style=flat-square&amp;logo=github&amp;label=Live%20Stars&amp;color=f59e0b" alt="Live GitHub Stars" />
  </a>
</p>

<p align="center">
  开源持续高频迭代 110+ 个版本确实不易, 每一个细节修复都是日夜打磨出来的. 如果这个插件每天都在帮你看清上下文、省下额度、顺手好用, 求你顺手点亮仓库右上角那颗 <b>★ Star</b> 推我一把 — 冲向 5,000 ★ 山顶真的非常需要你的这一颗 Star.
</p>

<p align="center">
  日常迭代与新想法欢迎关注 <a href="https://x.com/nan_elvis"><b>X @nan_elvis</b></a>, 也可以直接在 Antigravity 客户端左侧栏打开内置 <b>社区讨论</b> 广场（或直达 <a href="https://github.com/elvisc06/antigravity-context-viewer/issues/161">#161 综合讨论厅</a>）交流 AI 使用心得与提出新需求.<br />
  <sub><i>感谢每一位点亮 Star 的支持者, 你可在插件面板角落查看你的支持者纪念编号.</i></sub>
</p>

---

<a id="contributing"></a>

## 贡献者与参与共建

<sub>横向滑动查看 5 段高清大字号时间轴画卷（覆盖 2026.11 至最新全部 43 位外部贡献者与 101 笔已采纳 PR）. 累计超过 5 个已合并 PR 以琥珀金重点色标示. 最右端虚线立柱为你预留.</sub>

<table><tr><td valign="top">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../assets/contributors-timeline-s1-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="../assets/contributors-timeline-s1-light.svg" />
  <img src="../assets/contributors-timeline-s1-dark.svg" width="900" height="490" alt="Antigravity Context Viewer 贡献者时间轴 第 1/5 段 (11.11-11.14)" />
</picture><br />
<sub><code>Phase&#160;01&#160;·&#160;11.11&#8209;11.14&#160;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#160;1/5</code></sub>
</td><td valign="top">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../assets/contributors-timeline-s2-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="../assets/contributors-timeline-s2-light.svg" />
  <img src="../assets/contributors-timeline-s2-dark.svg" width="900" height="490" alt="Antigravity Context Viewer 贡献者时间轴 第 2/5 段 (11.14-11.19)" />
</picture><br />
<sub><code>Phase&#160;02&#160;·&#160;11.14&#8209;11.19&#160;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#160;2/5</code></sub>
</td><td valign="top">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../assets/contributors-timeline-s3-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="../assets/contributors-timeline-s3-light.svg" />
  <img src="../assets/contributors-timeline-s3-dark.svg" width="900" height="490" alt="Antigravity Context Viewer 贡献者时间轴 第 3/5 段 (11.20-12.08)" />
</picture><br />
<sub><code>Phase&#160;03&#160;·&#160;11.20&#8209;12.08&#160;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#160;3/5</code></sub>
</td><td valign="top">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../assets/contributors-timeline-s4-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="../assets/contributors-timeline-s4-light.svg" />
  <img src="../assets/contributors-timeline-s4-dark.svg" width="900" height="490" alt="Antigravity Context Viewer 贡献者时间轴 第 4/5 段 (12.09-12.14)" />
</picture><br />
<sub><code>Phase&#160;04&#160;·&#160;12.09&#8209;12.14&#160;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#160;4/5</code></sub>
</td><td valign="top">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../assets/contributors-timeline-s5-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="../assets/contributors-timeline-s5-light.svg" />
  <img src="../assets/contributors-timeline-s5-dark.svg" width="900" height="490" alt="Antigravity Context Viewer 贡献者时间轴 第 5/5 段 (12.16-12.23 与预留坐标)" />
</picture><br />
<sub><code>Phase&#160;05&#160;·&#160;12.16&#8209;NEXT&#160;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#160;5/5</code></sub>
</td></tr></table>

欢迎参与共建. 提交 PR 前请先阅读 [`CONTRIBUTING.md`](../../CONTRIBUTING.md). 开源许可与上游署名（含 [Antigravity-Chinese-Localization](https://github.com/antigravity-cn-community/Antigravity-Chinese-Localization) 作者 aabbWei 与 antigravity-cn-community, 以及可选全员额度重置公告数据源 [Gemini Resets](https://gemini-resets.com/zh-CN?ref=gh-agy-context-viewer)）详见 [`THIRD_PARTY_NOTICES.md`](../../THIRD_PARTY_NOTICES.md).

<a id="sponsor"></a>

## 请我喝杯咖啡

这个项目本身就是为爱发电. 随着使用人数越来越多. 后面想持续开发迭代把它做得更好. 平时为了多账号和多模型环境实测维护养了不少 Ultra / Pro 和 Plus 订阅. 目前累计已经用了 200 多亿 Token.

如果这个工具帮到了你. 欢迎通过 **[爱发电 (Afdian)](https://afdian.com/a/elvis06)**（支持支付宝 / 微信）、扫描下方微信赞赏码或加密货币地址请我喝杯咖啡. 赞赏都会用来回血续会员和贴补开发成本. 非常感谢支持.

<p align="center">
  <img src="../assets/wechat-sponsor.jpg" width="220" alt="微信赞赏码" />
</p>

| 网络 | 支持币种 | 收款地址 |
| --- | --- | --- |
| **EVM** (BEP-20 / Arbitrum / Base / ERC-20) | USDT / USDC / ETH（推荐 BEP-20 / Arbitrum / Base，手续费最低） | `0xB447760C1dd8EF37eEE20e3e54e51F1641DDFFE7` |
| **TRON** (TRC-20) | USDT / TRX | `TJWmxx3BogGUn2Zwgh952q4AmPDau6xVbJ` |
| **Solana** | USDT / USDC / SOL | `DNDDTgpQ6GAPDQymSY9TnWcfVvavQ5tACHV6Pk1sBDks` |

<details>
<summary><b>展开加密货币收款二维码（EVM · TRON · Solana）</b></summary>
<br />
<table>
  <tr>
    <td align="center" width="220">
      <img src="../assets/sponsor-evm-qr.png" width="180" alt="EVM 收款二维码 (BEP-20 / Arbitrum / Base / ERC-20)" /><br />
      <b>EVM</b><br />
      <sub>BEP-20 · Arbitrum · Base · ERC-20</sub>
    </td>
    <td align="center" width="220">
      <img src="../assets/sponsor-tron-qr.png" width="180" alt="TRON TRC-20 收款二维码" /><br />
      <b>TRON (TRC-20)</b><br />
      <sub>USDT · TRX</sub>
    </td>
    <td align="center" width="220">
      <img src="../assets/sponsor-solana-qr.png" width="180" alt="Solana 收款二维码" /><br />
      <b>Solana</b><br />
      <sub>USDT · USDC · SOL</sub>
    </td>
  </tr>
</table>
</details>

---

## 作者

[ELVISCHEN](https://github.com/elvisc06) · [X @nan_elvis](https://x.com/nan_elvis) · [爱发电](https://afdian.com/a/elvis06).
