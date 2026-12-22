<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/icon-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="assets/icon-light.png" />
    <img src="assets/icon-dark.png" alt="Antigravity Context Viewer" width="64" valign="middle" />
  </picture>
  &nbsp;Antigravity Context Viewer
</h1>

<p align="center">
  <a href="https://github.com/elviscjn-cjn/antigravity-context-viewer/stargazers"><img src="https://img.shields.io/github/stars/elviscjn-cjn/antigravity-context-viewer?style=flat-square&amp;label=%E2%98%85&amp;color=3375cb" alt="GitHub Stars" /></a>
  <a href="https://github.com/elviscjn-cjn/antigravity-context-viewer"><img src="https://img.shields.io/badge/Star%20%E6%94%AF%E6%8C%81%E9%A1%B9%E7%9B%AE-%E2%98%85-d4a537?style=flat-square&amp;logo=github" alt="Star 支持项目" /></a>
  <a href="https://github.com/elviscjn-cjn/antigravity-context-viewer/releases"><img src="https://img.shields.io/github/v/release/elviscjn-cjn/antigravity-context-viewer?style=flat-square&amp;color=16866d" alt="Latest Release" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-08C?style=flat" alt="License: MIT" /></a>
  <a href="#configure"><img src="https://img.shields.io/badge/UI-21%20languages-6863c7?style=flat-square" alt="21 UI languages" /></a>
  <img src="https://img.shields.io/badge/Windows%20%7C%20macOS%20%7C%20Linux-4493F8?style=flat-square" alt="Supported Platforms: Windows, macOS, Linux" />
  <a href="https://x.com/nan_elvis"><img src="https://img.shields.io/badge/%40nan__elvis-000000?style=flat-square&amp;logo=x&amp;logoColor=white" alt="X @nan_elvis" /></a>
</p>

<p align="center">
  <sub>
    <b>简体中文</b> · <a href="docs/readme/README.zh-TW.md">繁體中文</a> · <a href="docs/readme/README.en.md">English</a> · <a href="docs/readme/README.ja.md">日本語</a> · <a href="docs/readme/README.ko.md">한국어</a> · <a href="docs/readme/README.es.md">Español</a> · <a href="docs/readme/README.fr.md">Français</a> · <a href="docs/readme/README.de.md">Deutsch</a> · <a href="docs/readme/README.pt-BR.md">Português (Brasil)</a> · <a href="docs/readme/README.it.md">Italiano</a><br />
    <a href="docs/readme/README.ru.md">Русский</a> · <a href="docs/readme/README.uk.md">Українська</a> · <a href="docs/readme/README.ar.md">العربية</a> · <a href="docs/readme/README.hi.md">हिन्दी</a> · <a href="docs/readme/README.id.md">Bahasa Indonesia</a> · <a href="docs/readme/README.vi.md">Tiếng Việt</a> · <a href="docs/readme/README.th.md">ไทย</a> · <a href="docs/readme/README.tr.md">Türkçe</a> · <a href="docs/readme/README.nl.md">Nederlands</a> · <a href="docs/readme/README.pl.md">Polski</a> · <a href="docs/readme/README.nb-NO.md">Norsk bokmål</a>
  </sub>
</p>

<h2 align="center">看清每一轮请求占用了多少上下文</h2>

<p align="center">在 Antigravity 会话里查看原文和缓存命中情况. 从本地账本追踪用量、额度和模型速度.</p>

<!-- BEGIN_LATEST_RELEASE_MID -->
<p align="center"><b>🔥 最新版本 v1.0.98 (2026-12-22)</b> · 精简/完整无染色纯图标 15ms 秒切与 Rust 会话扫描加速；新增一键提意见 Issue / 加功能 PR 直达入口；Windows 退出无缝热更；动态背景零卡死；语言服务重启防丢设置；周额度跨重置 v3 自愈 · <a href="docs/RELEASE_NOTES.md">完整更新说明</a></p>
<!-- END_LATEST_RELEASE_MID -->

<p align="center"><b><a href="#install">快速安装</a> &nbsp; · &nbsp; <a href="#tour">功能导览</a> &nbsp; · &nbsp; <a href="#configure">配置速查</a> &nbsp; · &nbsp; <a href="#agents">交给 AI 安装</a> &nbsp; · &nbsp; <a href="#contributing">参与共建</a> &nbsp; · &nbsp; <a href="https://github.com/elviscjn-cjn/antigravity-context-viewer/releases">下载发行包</a></b></p>

<p align="center"><a href="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.97-live/zh-CN/hero.webp"><img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.97-live/zh-CN/hero.webp" width="1040" alt="Antigravity 真实桌面客户端三栏界面与十二卡工作台" /></a></p>

<a id="tour"></a>

## 功能导览

全部配图均为真实桌面客户端 1:1 实拍, 演示数据使用虚构账号和工作区. 点击图片可查看大图.

### 01　从上下文占用追到原文

精简概览与顶栏常驻遥测胶囊实时呈现 5 分钟缓存倒计时、TTFT 首字延迟、流式速度与距 97% 压缩线的余量. 打开十二卡可定制工作台可自由拖拽排序与调整列宽, 在上下文解剖中通过 WizTree 存储格子下钻直读技能、规则、MCP 与文件原文. 在请求流谱中点选单步或框选区间, 在协同面板以 Astro 编队查看多代理分工并本地生成交接提示词.

<p align="center"><a href="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.97-live/zh-CN/feature-context.webp"><img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.97-live/zh-CN/feature-context.webp" width="960" alt="十二卡可定制工作台与上下文解剖 WizTree 下钻" /></a></p>

### 02　判断本周额度能否撑到重置

对照共享池的 5H 和 7D 双窗口, 结合本地消耗估算剩余 Token 与耗尽时间. 从左侧栏账号卡片直接展开多账号悬浮快切浮窗, 查看 Pro 与 Ultra 方案快照及自动切号规则. 在模型横向比较中按多档日期窗口对比多模型首字延迟与流式生成速度.

<p align="center"><a href="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.97-live/zh-CN/feature-usage-quota.webp"><img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.97-live/zh-CN/feature-usage-quota.webp" width="960" alt="多账号快捷切号、5H 与 7D 额度预测和多模型速度对比" /></a></p>

### 03　从一天的用量定位到会话

顶部五格指标条与四大周期汇总卡并列呈现累计、今日、本月与年度体量. 在跨会话汇总中合并桌面端与 CLI 本地账本, 按日期范围、项目、工具、技能或命令筛选会话. 在分析子页中核查按模型成本分布、API 参考价值、请求级明细台账、缓存记录与多币种订阅核算.

<p align="center"><a href="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.97-live/zh-CN/feature-analytics-cost.webp"><img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.97-live/zh-CN/feature-analytics-cost.webp" width="960" alt="个人用量主页跨会话汇总、按模型成本分布与请求明细台账" /></a></p>

### 04　五大周期多维读透 Token 活动

覆盖每天 52 周自适应分位热力图、近 19 周热力加柱图与近四月日历, 每周趋势与七日拆解, 每月脉冲波形、周际山脊与月相刻盘三视图, 今年 12 个月年度总览以及累计总量全周期曲线. 热力图底部直接标出五档真实 Token 区间数值, 五档色阶支持逐格独立自定义.

<p align="center"><a href="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.97-live/zh-CN/feature-monthly-charts.webp"><img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.97-live/zh-CN/feature-monthly-charts.webp" width="960" alt="52 周自适应分位热力图五档区间图例与月度多维脉冲波形" /></a></p>

### 05　在对话中继续工作

输入框支持四色极光流光、Tab 实时打字幽灵预测与对话草稿可选恢复. 回复内内置 4 档响应式本地媒体画廊与缩放灯箱, 支持长代码块自动折叠、右键定位本地文件与任意轮次分支. 左侧栏提供 45° 快捷置顶图钉与九态实时状态胶囊, 支持精选轮次导出 Markdown、PDF 或 HTML, 并可用独立 cli-ui 看板并排查看多命令行会话.

<p align="center"><a href="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.97-live/zh-CN/feature-interactions.webp"><img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.97-live/zh-CN/feature-interactions.webp" width="960" alt="输入框四色流光、幽灵预测、代码块折叠与响应式本地媒体画廊" /></a></p>

### 06　按工作区配置面板与外部模型

原生集成独立 Context Viewer 设置分类页, 分别保存精简和完整模式预设. 内置外部模型 API 直连配置中心（支持 11 大官方品牌矢量图标自动挂载与子代理路由）、模型独立上下文预算、压缩后自动记忆回注、WSL2 原生插件跨端自动桥接、两阶段原子在线更新自愈、24K 流光黑金主题与 5K 纪念赛博铭牌及 21 种面板语言. 桌面端专属能力及适用条件见下方说明.

<p align="center"><a href="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.97-live/zh-CN/feature-settings.webp"><img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.97-live/zh-CN/feature-settings.webp" width="960" alt="原生集成设置页、11 品牌外部模型直连中心、独立预算与 24K 流光黑金" /></a></p>

<details>
<summary><b>展开高清界面总览</b></summary>

<a href="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.97-live/zh-CN/overview-grid.webp"><img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.97-live/zh-CN/overview-grid.webp" width="100%" alt="Antigravity Context Viewer 全部真机功能界面总览" /></a>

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
| 界面 | 设置 → Context Viewer → 语言与关于 | 面板有 21 种语言. 可选深色、浅色、跟随宿主或 24K 流光黑金主题. |

## 使用边界、平台兼容与界面语言

- **上下文与代理边界**：上下文设置的实际效果取决于模型、客户端及服务端限制，不代表所有模型都能无限扩容. 模型设置列表用于配置上下文预算，不会替代客户端切换实际聊天模型. 免 TUN 功能需要可用的本地代理，不是免费网络服务.
- **插件面板 21 种语言**：面板与 VS Code 扩展内置 **21 种界面语言**（简体中文、繁體中文、English、日本語、한국어、Español、Français、Deutsch、Português (Brasil)、Italiano、Русский、Українська、العربية、हिन्दी、Bahasa Indonesia、Tiếng Việt、ไทย、Türkçe、Nederlands、Polski、Norsk bokmål）即时切换与持久保存，覆盖全部页签、图表、价格账单与设置页（`src/renderer/i18n.js`）.
- **客户端汉化与授权说明**：桌面端界面语言支持切换 **简体中文** 或 **英文原版**. Antigravity 界面汉化基于 [Antigravity-Chinese-Localization](https://github.com/antigravity-cn-community/Antigravity-Chinese-Localization)（在 Release `v2.34.0` 基础上增量合并至 `v2.39.0+`，保留既有定制词条），感谢 aabbWei 与 antigravity-cn-community 贡献者. 完整 MIT 许可证与版权声明见随包附带的 [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md). 因外部繁体词典仓库 `qqxpee/antigravity2-cn` 未声明开源许可证，本版本未内置客户端繁體词典，繁體中文选项仅作用于插件自身面板.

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

> [!IMPORTANT] **AI 智能体执行与验证边界规范（见 [`AGENTS.md`](AGENTS.md)）**：
> - **无需外部依赖**：内置纯原生 Node.js ASAR 解包/封包引擎（[`lib/asar-engine.js`](lib/asar-engine.js)），无需执行 `npm install`.
> - **`node cli.js live` 验证范围说明**：CDP 免改盘热注入仅用于加载前端渲染层检查 UI 排版与文案，无法更新运行中进程的主进程钩子（`lib/meter-main.js`）、预加载桥接接口或后台模块，请勿将其当作完整升级验证.
> - **请勿在对话内强杀宿主进程**：在 Antigravity 会话内执行时，不要关闭或终止 `Antigravity.exe`；持久化安装后由用户手动完全退出并重启客户端后再核查 `status`.
> - **汉化与上下文边界**：安装器通过 SHA-256 校验未修改文件以防止误伤其他补丁. 显示预算变更与补丁加载均不等于真实超长请求已被服务端通过.

---

<a id="install"></a>

## 快速开始 (Quick Start)

选择一种方式即可. 只想在桌面端查看用量时优先选原生插件.

<details open>
<summary><b>01　原生插件 · 保持 app.asar 原样</b></summary>

- **手动解压安装**：前往 [GitHub Releases](https://github.com/elviscjn-cjn/antigravity-context-viewer/releases) 下载 `antigravity-context-viewer_<版本号>_plugin.zip`，将其中的 `context-viewer` 文件夹解压到 `~/.gemini/config/plugins/`，随后在 Antigravity 客户端左侧 `Customizations / Plugins` 中启用即可.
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

- **Windows**：安装 / 更新双击运行 [`install.bat`](install.bat)；卸载 / 还原双击运行 [`uninstall.bat`](uninstall.bat). 宿主官方更新后将由常驻守护在安全窗口自动备份新版并恢复插件.
- **macOS / Linux**：安装 / 更新运行 `./install.sh`（[`install.sh`](install.sh)）；卸载 / 还原运行 `./uninstall.sh`（[`uninstall.sh`](uninstall.sh)）.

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

如果旧版插件目录里的 `cli.js` 不认识 `update` 或 `install-plugin`，请从 [GitHub Releases](https://github.com/elviscjn-cjn/antigravity-context-viewer/releases) 下载最新版本解压后运行. 插件更新与 Antigravity 客户端更新相互独立. macOS 签名若已受损，请先换回官方客户端再启用原生插件或 `watch`.

</details>

<details>
<summary><b>04　VS Code · 在编辑器中查看工作区</b></summary>

已在 **Visual Studio Code** 上完成实测，支持 21 种界面语言与多窗口工作区严格隔离.

- **从 Release 安装**：在 [GitHub Releases](https://github.com/elviscjn-cjn/antigravity-context-viewer/releases) 下载 `antigravity-context-viewer_<版本号>.vsix`，执行 `code --install-extension antigravity-context-viewer_<版本号>.vsix`，或在 VS Code 扩展面板右上角菜单选择「从 VSIX 安装」.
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
├── README.md / LICENSE / THIRD_PARTY_NOTICES.md # 中文主文档、开源协议与第三方声明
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
└── docs/                                   # 设计文档、更新日志、贡献者名单与 20 语 docs/readme/
```

---

## 安全说明与原生窗口辅助程序 (Security & Transparency)

- **用途说明**：Windows 发布包中的可选组件 `scripts/cli-window-helper.exe`（唯一源码 [`scripts/cli-window-helper.cs`](scripts/cli-window-helper.cs)）仅用于在从面板一键启动 `agy` CLI 时定位新控制台窗口、按当前工作区居中并激活前台焦点，不包含任何联网、持久化或后台驻留逻辑.
- **构建来源可追溯（Git 无预编译二进制）**：源码仓库不跟踪预编译 `scripts/cli-window-helper.exe`. 发布产物中的二进制仅通过 GitHub Actions（`.github/workflows/release.yml`）在 `windows-latest` 运行器使用 `.NET Framework 4.0` 现场编译并核对 `.sha256`，或本地打包/安装时调用 `csc.exe` 编译到系统临时目录.
- **手动重编命令**：可随时审计源码并用 Windows 自带 `.NET Framework 4.0` 本地重编：
  ```powershell
  C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe /nologo /target:exe /platform:anycpu /optimize+ /out:scripts\cli-window-helper.exe scripts\cli-window-helper.cs
  ```
- **安全软件告警与免杀软降级**：因约 15 KB 的未数字签名原生程序调用了窗口前景控制 API，部分杀毒引擎可能触发启发式提示. 若不希望保留 `.exe` 或被拦截，无需关闭安全软件，直接删除 `scripts/cli-window-helper.exe` 或 `%LOCALAPPDATA%\AntigravityContextMeter\cli-window-helper.exe` 即可，`lib/meter-cli-launcher.js` 会自动降级为标准控制台 `cmd.exe /d /k`，CLI 功能照常工作.

---

<a id="contributing"></a>

## 参与共建与 PR 规范 (Contributing)

我们非常欢迎每一位用户与开发者参与建设, 不管是一条真实的使用反馈还是一份扎实的代码提交, 都会被认真对待:

- **提 Issue 与功能建议（无需懂代码）**: 日常使用中遇到的任何异常、交互别扭或新点子, 欢迎随时在 [Issues](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues) 或 [#161 综合留言板](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/161) 反馈.
- **提交 Pull Request（先阅读规范再动笔）**: 为了对所有用户的客户端稳定性负责, 准备提交代码前请务必先认真阅读 **[`CONTRIBUTING.md`（参与共建与 PR 准入指南）](CONTRIBUTING.md)** 与 [`AGENTS.md`](AGENTS.md). 开发自测期间请先挂 **Draft PR**, 完成自动化测试、21 国多语言与清洁度自检后再切换为 **Ready for review** 进入正式评审（如遇 `lib/meter-renderer.js` 构建产物冲突无需手工硬解, 合入时维护者会统一重编）. 所有合入贡献均会在 Release Notes 与下方贡献者墙永久署名致谢.

---

## 社区、贡献署名与支持 (Community & Acknowledgements)

- **[LINUX DO](https://linux.do/)**：本项目支持并认可 LINUX DO 社区，欢迎各位社区佬友交流探讨.
- **上下文解锁原方案**：感谢 **Linux.do @23375** 公布的上下文长度限制分析与修补思路（<https://linux.do/t/topic/3117832>）.
- **PR #3（多模式上下文解锁 & agy CLI 工具链）**：感谢 **[@anyu0804](https://github.com/anyu0804)** 贡献 `ORIG / CONST / DYN` 模式、实验覆盖门禁分析、`cli_serializer_max_ctx` 对齐及跨平台 `unlock/` 工具与文档.
- **PR #4（系统增强中心与防幻觉提示词）**：感谢 **[@Jia131313](https://github.com/Jia131313)** 贡献系统提示词 `0~4` 档位精简、防幻觉约束、中文会话标题、品牌展示与推荐配置体系.
- **PR #7 / #12（模型剩余配额圆环、双窗口与主题/Opt-in 保护）**：感谢 **[@Azreal2021](https://github.com/Azreal2021)** 与 **[@Andrew-liu](https://github.com/Andrew-liu)**.
- **PR #9（2.31+ 模型计价、共享池匹配与三源账本实时同步）**：感谢 **[@MoiraToki](https://github.com/MoiraToki)**.
- **PR #11（沙箱 Preload 汉化配置门禁安全读取）**：感谢 **[@yinshengphy](https://github.com/yinshengphy)**.
- **PR #13（弹窗动态锚点定位与展开防抖动）**：感谢 **[@nocoo](https://github.com/nocoo)**.
- **PR #14（macOS 兼容适配评估参考）**：感谢 **[@nokiy](https://github.com/nokiy)**.
- **Issue #17（`cli-window-helper` VirusTotal 检测溯源、文档透明度与 Windows CI 源码构建建议）**：感谢 **[@riandycandra](https://github.com/riandycandra)**.
- **PR #21（繁体中文面板译文精细优化）**：感谢 **[@U1tr0n-Lee](https://github.com/U1tr0n-Lee)**.
- **Issue #22（GitHub API 限流时官方 Atom/Web 更新回退方案）**：感谢 **[@zhao33079-zhao](https://github.com/zhao33079-zhao)**.
- **v0.9.0 代码合入贡献者**：感谢 **[@Tswatery](https://github.com/Tswatery)**（[PR #38](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/38) · [PR #53](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/53) · [PR #32](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/32)）、**[@Kisaragi-Mio-0127](https://github.com/Kisaragi-Mio-0127)**（[PR #47](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/47) · [Issue #46](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/46)）、**[@feizaodemon](https://github.com/feizaodemon)**（[PR #52](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/52) · [PR #72](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/72)）与 **[@yuanyang749](https://github.com/yuanyang749)**（[PR #57](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/57)）.
- **v0.9.0 采纳方案与兼容性贡献者**：感谢 **[@JYPYYy](https://github.com/JYPYYy)**（[PR #35](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/35) · [PR #36](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/36) · [PR #37](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/37)）、**[@Nymph-Beta](https://github.com/Nymph-Beta)**（[Issue #42](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/42) · [PR #43](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/43) · [PR #48](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/48) · [PR #71](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/71)）、**[@Staaaying](https://github.com/Staaaying)**（[PR #70](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/70) · [PR #74](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/74) · [PR #79](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/79)）、**[@paojiaoleshenghuo](https://github.com/paojiaoleshenghuo)**（[PR #27](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/27)）、**[@Fengsuid](https://github.com/Fengsuid)**（[PR #55](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/55)）、**[@1-pluto1](https://github.com/1-pluto1)**（[PR #60](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/60)）、**[@lllhhhh](https://github.com/lllhhhh)**（[PR #63](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/63)）、**[@unie774](https://github.com/unie774)**（[PR #64](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/64)）、**[@XiangZheng2283](https://github.com/XiangZheng2283)**（[Issue #75](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/75) · [PR #76](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/76)）、**[@BetterThanAny](https://github.com/BetterThanAny)**（[Issue #77](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/77)）、**[@jinyue806](https://github.com/jinyue806)**（[Issue #78](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/78)）、**[@Jeffgithub0029](https://github.com/Jeffgithub0029)**（[Issue #80](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/80)）、**[@x1051445024](https://github.com/x1051445024)**（[PR #61](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/61) · [Issue #50](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/50)）、**[@Hirasawa8](https://github.com/Hirasawa8)**（[PR #66](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/66)）、**[@shixin08052](https://github.com/shixin08052)**（[PR #67](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/67)）、**[@Xuhang0607](https://github.com/Xuhang0607)**（[PR #68](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/68)）、**[@Jemiking](https://github.com/Jemiking)**（[PR #69](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/69)）与 **[@awu5425](https://github.com/awu5425)**（[PR #73](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/73)），以及 **[@MoiraToki](https://github.com/MoiraToki)**（[PR #34](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/34)）.
- **早期 PR 贡献者补充署名**：感谢 **[@Lopution](https://github.com/Lopution)**（[PR #26](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/26)）、**[@huron09280](https://github.com/huron09280)**（[PR #28](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/28) · [PR #143](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/143)）、**[@kyrie21z](https://github.com/kyrie21z)**（[PR #30](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/30)）、**[@startips](https://github.com/startips)**（[PR #31](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/31)）、**[@LC9999216](https://github.com/LC9999216)**（[PR #65](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/65)）、**[@zaneS085](https://github.com/zaneS085)**（[PR #67](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/67)）、**[@Minggle](https://github.com/Minggle)**（[PR #81](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/81)）、**[@Evander-8](https://github.com/Evander-8)**（[PR #83](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/83) · [PR #96](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/96)）、**[@lilicocon](https://github.com/lilicocon)**（[PR #87](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/87)）、**[@Radiummm](https://github.com/Radiummm)**（[PR #88](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/88)）、**[@ltppp](https://github.com/ltppp)**（[PR #90](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/90)）、**[@tihonovaaybeniz-code](https://github.com/tihonovaaybeniz-code)**（[PR #92](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/92)）、**[@specific-person](https://github.com/specific-person)**（[PR #94](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/94)）、**[@Viel0320](https://github.com/Viel0320)**（[PR #103](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/103)）与 **[@Uki1206](https://github.com/Uki1206)**（[PR #105](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/105)）.
- **v0.9.4 周期 PR 贡献者**：感谢 **[@YL1N](https://github.com/YL1N)**（[PR #155](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/155) · [PR #168](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/168)）、**[@c30w](https://github.com/c30w)**（[PR #167](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/167)）、**[@molo-wzq](https://github.com/molo-wzq)**（[PR #165](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/165)）、**[@xavix-bit](https://github.com/xavix-bit)**（[PR #163](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/163)）、**[@davidfu-dev](https://github.com/davidfu-dev)**（[PR #159](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/159)）、**[@shingoxy](https://github.com/shingoxy)**（[PR #157](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/157)）、**[@nanyeglm](https://github.com/nanyeglm)**（[PR #148](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/148)）、**[@NearCai](https://github.com/NearCai)**（[PR #130](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/130) · [PR #137](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/137) · [PR #138](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/138)）、**[@Suzukitakeko](https://github.com/Suzukitakeko)**（[PR #132](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/132) · [PR #133](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/133)）、**[@pinelliazz](https://github.com/pinelliazz)**（[PR #131](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/131)）、**[@fanglaosi](https://github.com/fanglaosi)**（[PR #134](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/134)）、**[@deity6](https://github.com/deity6)**（[PR #121](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/121)）、**[@lzk1999](https://github.com/lzk1999)**（[PR #120](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/120)）与 **[@Boyi-Yu](https://github.com/Boyi-Yu)**（[PR #169](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/169)）.
- **v0.9.6–v1.0.0 周期 PR 与问题定位贡献者**：感谢 **[@lautumn1990](https://github.com/lautumn1990)**（[PR #174](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/174) · [PR #176](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/176)）、**[@feizaodemon](https://github.com/feizaodemon)**（[PR #177](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/177) · [PR #178](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/178)）、**[@JacyWang1128](https://github.com/JacyWang1128)**（[PR #180](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/180)）、**[@mbzmr](https://github.com/mbzmr)**（[PR #182](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/182) · [PR #183](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/183) · [PR #190](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/190)）、**[@rikfish163-rgb](https://github.com/rikfish163-rgb)**（[PR #184](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/184) · [PR #191](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/191)）、**[@Cshvee](https://github.com/Cshvee)**（[PR #185](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/185) · [Issue #186](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/186)）、**[@keaihh0325](https://github.com/keaihh0325)**（[PR #187](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/187)）、**[@Leo-John233](https://github.com/Leo-John233)** 与 **[@wyl2607](https://github.com/wyl2607)**.
- **v1.0.1 周期 PR 与问题定位贡献者**：感谢 **[@wenbaolu6666-design](https://github.com/wenbaolu6666-design)**（[PR #196](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/196) · [Issue #195](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/195)）、**[@rikfish163-rgb](https://github.com/rikfish163-rgb)**（[PR #191](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/191)）、**[@awasllll0317](https://github.com/awasllll0317)**（[Issue #192](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/192)）与 **[@EucalyZ](https://github.com/EucalyZ)**（[Issue #193](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/193)）.
- **v1.0.2–v1.0.23 周期 PR 与问题定位贡献者**：感谢 **[@NUTTCHGROUP](https://github.com/NUTTCHGROUP)**（[PR #199](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/199) · [PR #200](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/200) · [PR #220](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/220) · [PR #221](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/221) · [PR #222](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/222) · [PR #223](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/223)）、**[@XiangYu-BD](https://github.com/XiangYu-BD)**（[PR #205](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/205)）、**[@china-ztl](https://github.com/china-ztl)**（[PR #209](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/209)）、**[@ofri-peretz](https://github.com/ofri-peretz)**（[PR #226](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/226)）、**[@keaihh0325](https://github.com/keaihh0325)**（[PR #227](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/227)）、**[@c30w](https://github.com/c30w)**（[PR #236](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/236) · [PR #248](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/248)）、**[@Blackwatch927](https://github.com/Blackwatch927)**（[PR #239](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/239) · [PR #241](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/241) · [PR #254](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/254) · [PR #255](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/255) · [PR #256](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/256)）、**[@Jia131313](https://github.com/Jia131313)**（[PR #240](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/240)）、**[@EucalyZ](https://github.com/EucalyZ)**（[PR #243](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/243)）、**[@Norman-w](https://github.com/Norman-w)**（[PR #247](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/247) · [Issue #246](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/246)）、**[@davidfu-dev](https://github.com/davidfu-dev)**（[PR #249](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/249)）、**[@Cloudy0717](https://github.com/Cloudy0717)**（[PR #250](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/250) · [PR #257](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/257)）、**[@2730184513](https://github.com/2730184513)**（[PR #260](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/260) · [PR #261](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/261)）、**[@pinelliazz](https://github.com/pinelliazz)**（[PR #262](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/262) · [Issue #252](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/252)）、**[@M-Yi-M](https://github.com/M-Yi-M)**（[Issue #266](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/266)）、**[@RingoCrystal](https://github.com/RingoCrystal)**（[Issue #264](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/264) · [Issue #265](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/265)）、**[@songerzj](https://github.com/songerzj)**（[Issue #263](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/263)）、**[@Dabuguo9jiaru](https://github.com/Dabuguo9jiaru)**（[Issue #242](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/242)）与 **[@xinluoxueyuan](https://github.com/xinluoxueyuan)**（[Issue #230](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/230)）.
- **客户端界面汉化上游**：Antigravity 界面汉化基于 [Antigravity-Chinese-Localization](https://github.com/antigravity-cn-community/Antigravity-Chinese-Localization)（Release `v2.34.0`），感谢 aabbWei 与 antigravity-cn-community 贡献者. 许可与版权声明见 [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).

### 👥 贡献者头像墙 (Contributor Avatars)

按首个 PR 或问题贡献顺序排列. 点击头像跳转对应 GitHub 主页.

<p align="center">
  <a href="https://github.com/anyu0804" title="anyu0804"><img src="https://github.com/anyu0804.png?size=80" width="40" height="40" alt="anyu0804"></a>
  <a href="https://github.com/Jia131313" title="Jia131313"><img src="https://github.com/Jia131313.png?size=80" width="40" height="40" alt="Jia131313"></a>
  <a href="https://github.com/x1051445024" title="x1051445024"><img src="https://github.com/x1051445024.png?size=80" width="40" height="40" alt="x1051445024"></a>
  <a href="https://github.com/Azreal2021" title="Azreal2021"><img src="https://github.com/Azreal2021.png?size=80" width="40" height="40" alt="Azreal2021"></a>
  <a href="https://github.com/MoiraToki" title="MoiraToki"><img src="https://github.com/MoiraToki.png?size=80" width="40" height="40" alt="MoiraToki"></a>
  <a href="https://github.com/yinshengphy" title="yinshengphy"><img src="https://github.com/yinshengphy.png?size=80" width="40" height="40" alt="yinshengphy"></a>
  <a href="https://github.com/Andrew-liu" title="Andrew-liu"><img src="https://github.com/Andrew-liu.png?size=80" width="40" height="40" alt="Andrew-liu"></a>
  <a href="https://github.com/nocoo" title="nocoo"><img src="https://github.com/nocoo.png?size=80" width="40" height="40" alt="nocoo"></a>
  <a href="https://github.com/nokiy" title="nokiy"><img src="https://github.com/nokiy.png?size=80" width="40" height="40" alt="nokiy"></a>
  <a href="https://github.com/U1tr0n-Lee" title="U1tr0n-Lee"><img src="https://github.com/U1tr0n-Lee.png?size=80" width="40" height="40" alt="U1tr0n-Lee"></a>
  <a href="https://github.com/JYPYYy" title="JYPYYy"><img src="https://github.com/JYPYYy.png?size=80" width="40" height="40" alt="JYPYYy"></a>
  <a href="https://github.com/Lopution" title="Lopution"><img src="https://github.com/Lopution.png?size=80" width="40" height="40" alt="Lopution"></a>
  <a href="https://github.com/paojiaoleshenghuo" title="paojiaoleshenghuo"><img src="https://github.com/paojiaoleshenghuo.png?size=80" width="40" height="40" alt="paojiaoleshenghuo"></a>
  <a href="https://github.com/huron09280" title="huron09280"><img src="https://github.com/huron09280.png?size=80" width="40" height="40" alt="huron09280"></a>
  <a href="https://github.com/kyrie21z" title="kyrie21z"><img src="https://github.com/kyrie21z.png?size=80" width="40" height="40" alt="kyrie21z"></a>
  <a href="https://github.com/startips" title="startips"><img src="https://github.com/startips.png?size=80" width="40" height="40" alt="startips"></a>
  <a href="https://github.com/Tswatery" title="Tswatery"><img src="https://github.com/Tswatery.png?size=80" width="40" height="40" alt="Tswatery"></a>
  <a href="https://github.com/Nymph-Beta" title="Nymph-Beta"><img src="https://github.com/Nymph-Beta.png?size=80" width="40" height="40" alt="Nymph-Beta"></a>
  <a href="https://github.com/Kisaragi-Mio-0127" title="Kisaragi-Mio-0127"><img src="https://github.com/Kisaragi-Mio-0127.png?size=80" width="40" height="40" alt="Kisaragi-Mio-0127"></a>
  <a href="https://github.com/feizaodemon" title="feizaodemon"><img src="https://github.com/feizaodemon.png?size=80" width="40" height="40" alt="feizaodemon"></a>
  <a href="https://github.com/Fengsuid" title="Fengsuid"><img src="https://github.com/Fengsuid.png?size=80" width="40" height="40" alt="Fengsuid"></a>
  <a href="https://github.com/yuanyang749" title="yuanyang749"><img src="https://github.com/yuanyang749.png?size=80" width="40" height="40" alt="yuanyang749"></a>
  <a href="https://github.com/1-pluto1" title="1-pluto1"><img src="https://github.com/1-pluto1.png?size=80" width="40" height="40" alt="1-pluto1"></a>
  <a href="https://github.com/lllhhhh" title="lllhhhh"><img src="https://github.com/lllhhhh.png?size=80" width="40" height="40" alt="lllhhhh"></a>
  <a href="https://github.com/unie774" title="unie774"><img src="https://github.com/unie774.png?size=80" width="40" height="40" alt="unie774"></a>
  <a href="https://github.com/LC9999216" title="LC9999216"><img src="https://github.com/LC9999216.png?size=80" width="40" height="40" alt="LC9999216"></a>
  <a href="https://github.com/Hirasawa8" title="Hirasawa8"><img src="https://github.com/Hirasawa8.png?size=80" width="40" height="40" alt="Hirasawa8"></a>
  <a href="https://github.com/zaneS085" title="zaneS085"><img src="https://github.com/zaneS085.png?size=80" width="40" height="40" alt="zaneS085"></a>
  <a href="https://github.com/Xuhang0607" title="Xuhang0607"><img src="https://github.com/Xuhang0607.png?size=80" width="40" height="40" alt="Xuhang0607"></a>
  <a href="https://github.com/Jemiking" title="Jemiking"><img src="https://github.com/Jemiking.png?size=80" width="40" height="40" alt="Jemiking"></a>
  <a href="https://github.com/Staaaying" title="Staaaying"><img src="https://github.com/Staaaying.png?size=80" width="40" height="40" alt="Staaaying"></a>
  <a href="https://github.com/awu5425" title="awu5425"><img src="https://github.com/awu5425.png?size=80" width="40" height="40" alt="awu5425"></a>
  <a href="https://github.com/XiangZheng2283" title="XiangZheng2283"><img src="https://github.com/XiangZheng2283.png?size=80" width="40" height="40" alt="XiangZheng2283"></a>
  <a href="https://github.com/Minggle" title="Minggle"><img src="https://github.com/Minggle.png?size=80" width="40" height="40" alt="Minggle"></a>
  <a href="https://github.com/Evander-8" title="Evander-8"><img src="https://github.com/Evander-8.png?size=80" width="40" height="40" alt="Evander-8"></a>
  <a href="https://github.com/lilicocon" title="lilicocon"><img src="https://github.com/lilicocon.png?size=80" width="40" height="40" alt="lilicocon"></a>
  <a href="https://github.com/Radiummm" title="Radiummm"><img src="https://github.com/Radiummm.png?size=80" width="40" height="40" alt="Radiummm"></a>
  <a href="https://github.com/ltppp" title="ltppp"><img src="https://github.com/ltppp.png?size=80" width="40" height="40" alt="ltppp"></a>
  <a href="https://github.com/tihonovaaybeniz-code" title="tihonovaaybeniz-code"><img src="https://github.com/tihonovaaybeniz-code.png?size=80" width="40" height="40" alt="tihonovaaybeniz-code"></a>
  <a href="https://github.com/specific-person" title="specific-person"><img src="https://github.com/specific-person.png?size=80" width="40" height="40" alt="specific-person"></a>
  <a href="https://github.com/Viel0320" title="Viel0320"><img src="https://github.com/Viel0320.png?size=80" width="40" height="40" alt="Viel0320"></a>
  <a href="https://github.com/Uki1206" title="Uki1206"><img src="https://github.com/Uki1206.png?size=80" width="40" height="40" alt="Uki1206"></a>
  <a href="https://github.com/lzk1999" title="lzk1999"><img src="https://github.com/lzk1999.png?size=80" width="40" height="40" alt="lzk1999"></a>
  <a href="https://github.com/deity6" title="deity6"><img src="https://github.com/deity6.png?size=80" width="40" height="40" alt="deity6"></a>
  <a href="https://github.com/NearCai" title="NearCai"><img src="https://github.com/NearCai.png?size=80" width="40" height="40" alt="NearCai"></a>
  <a href="https://github.com/pinelliazz" title="pinelliazz"><img src="https://github.com/pinelliazz.png?size=80" width="40" height="40" alt="pinelliazz"></a>
  <a href="https://github.com/Suzukitakeko" title="Suzukitakeko"><img src="https://github.com/Suzukitakeko.png?size=80" width="40" height="40" alt="Suzukitakeko"></a>
  <a href="https://github.com/fanglaosi" title="fanglaosi"><img src="https://github.com/fanglaosi.png?size=80" width="40" height="40" alt="fanglaosi"></a>
  <a href="https://github.com/nanyeglm" title="nanyeglm"><img src="https://github.com/nanyeglm.png?size=80" width="40" height="40" alt="nanyeglm"></a>
  <a href="https://github.com/YL1N" title="YL1N"><img src="https://github.com/YL1N.png?size=80" width="40" height="40" alt="YL1N"></a>
  <a href="https://github.com/shingoxy" title="shingoxy"><img src="https://github.com/shingoxy.png?size=80" width="40" height="40" alt="shingoxy"></a>
  <a href="https://github.com/davidfu-dev" title="davidfu-dev"><img src="https://github.com/davidfu-dev.png?size=80" width="40" height="40" alt="davidfu-dev"></a>
  <a href="https://github.com/xavix-bit" title="xavix-bit"><img src="https://github.com/xavix-bit.png?size=80" width="40" height="40" alt="xavix-bit"></a>
  <a href="https://github.com/molo-wzq" title="molo-wzq"><img src="https://github.com/molo-wzq.png?size=80" width="40" height="40" alt="molo-wzq"></a>
  <a href="https://github.com/c30w" title="c30w"><img src="https://github.com/c30w.png?size=80" width="40" height="40" alt="c30w"></a>
  <a href="https://github.com/Boyi-Yu" title="Boyi-Yu"><img src="https://github.com/Boyi-Yu.png?size=80" width="40" height="40" alt="Boyi-Yu"></a>
  <a href="https://github.com/lautumn1990" title="lautumn1990"><img src="https://github.com/lautumn1990.png?size=80" width="40" height="40" alt="lautumn1990"></a>
  <a href="https://github.com/JacyWang1128" title="JacyWang1128"><img src="https://github.com/JacyWang1128.png?size=80" width="40" height="40" alt="JacyWang1128"></a>
  <a href="https://github.com/mbzmr" title="mbzmr"><img src="https://github.com/mbzmr.png?size=80" width="40" height="40" alt="mbzmr"></a>
  <a href="https://github.com/Leo-John233" title="Leo-John233"><img src="https://github.com/Leo-John233.png?size=80" width="40" height="40" alt="Leo-John233"></a>
  <a href="https://github.com/wyl2607" title="wyl2607"><img src="https://github.com/wyl2607.png?size=80" width="40" height="40" alt="wyl2607"></a>
  <a href="https://github.com/rikfish163-rgb" title="rikfish163-rgb"><img src="https://github.com/rikfish163-rgb.png?size=80" width="40" height="40" alt="rikfish163-rgb"></a>
  <a href="https://github.com/Cshvee" title="Cshvee"><img src="https://github.com/Cshvee.png?size=80" width="40" height="40" alt="Cshvee"></a>
  <a href="https://github.com/keaihh0325" title="keaihh0325"><img src="https://github.com/keaihh0325.png?size=80" width="40" height="40" alt="keaihh0325"></a>
  <a href="https://github.com/wenbaolu6666-design" title="wenbaolu6666-design"><img src="https://github.com/wenbaolu6666-design.png?size=80" width="40" height="40" alt="wenbaolu6666-design"></a>
  <a href="https://github.com/awasllll0317" title="awasllll0317"><img src="https://github.com/awasllll0317.png?size=80" width="40" height="40" alt="awasllll0317"></a>
  <a href="https://github.com/EucalyZ" title="EucalyZ"><img src="https://github.com/EucalyZ.png?size=80" width="40" height="40" alt="EucalyZ"></a>
  <a href="https://github.com/NUTTCHGROUP" title="NUTTCHGROUP"><img src="https://github.com/NUTTCHGROUP.png?size=80" width="40" height="40" alt="NUTTCHGROUP"></a>
  <a href="https://github.com/XiangYu-BD" title="XiangYu-BD"><img src="https://github.com/XiangYu-BD.png?size=80" width="40" height="40" alt="XiangYu-BD"></a>
  <a href="https://github.com/china-ztl" title="china-ztl"><img src="https://github.com/china-ztl.png?size=80" width="40" height="40" alt="china-ztl"></a>
  <a href="https://github.com/ofri-peretz" title="ofri-peretz"><img src="https://github.com/ofri-peretz.png?size=80" width="40" height="40" alt="ofri-peretz"></a>
  <a href="https://github.com/Blackwatch927" title="Blackwatch927"><img src="https://github.com/Blackwatch927.png?size=80" width="40" height="40" alt="Blackwatch927"></a>
  <a href="https://github.com/Norman-w" title="Norman-w"><img src="https://github.com/Norman-w.png?size=80" width="40" height="40" alt="Norman-w"></a>
  <a href="https://github.com/Cloudy0717" title="Cloudy0717"><img src="https://github.com/Cloudy0717.png?size=80" width="40" height="40" alt="Cloudy0717"></a>
  <a href="https://github.com/2730184513" title="2730184513"><img src="https://github.com/2730184513.png?size=80" width="40" height="40" alt="2730184513"></a>
  <a href="https://github.com/M-Yi-M" title="M-Yi-M"><img src="https://github.com/M-Yi-M.png?size=80" width="40" height="40" alt="M-Yi-M"></a>
  <a href="https://github.com/RingoCrystal" title="RingoCrystal"><img src="https://github.com/RingoCrystal.png?size=80" width="40" height="40" alt="RingoCrystal"></a>
  <a href="https://github.com/songerzj" title="songerzj"><img src="https://github.com/songerzj.png?size=80" width="40" height="40" alt="songerzj"></a>
  <a href="https://github.com/Dabuguo9jiaru" title="Dabuguo9jiaru"><img src="https://github.com/Dabuguo9jiaru.png?size=80" width="40" height="40" alt="Dabuguo9jiaru"></a>
  <a href="https://github.com/xinluoxueyuan" title="xinluoxueyuan"><img src="https://github.com/xinluoxueyuan.png?size=80" width="40" height="40" alt="xinluoxueyuan"></a>
</p>

## 作者

[ELVISCHEN](https://github.com/elviscjn-cjn) · [X @nan_elvis](https://x.com/nan_elvis).
