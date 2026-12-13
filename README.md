<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/icon-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="assets/icon-light.png" />
    <img src="assets/icon-dark.png" alt="Antigravity Context Viewer" width="64" valign="middle" />
  </picture>
  &nbsp;Antigravity Context Viewer
</h1>

<p align="center">
  <a href="https://github.com/elviscjn-cjn/antigravity-context-viewer/stargazers"><img src="https://img.shields.io/github/stars/elviscjn-cjn/antigravity-context-viewer?style=flat&amp;label=%E2%98%85&amp;color=08C" alt="GitHub Stars" /></a>
  <a href="https://github.com/elviscjn-cjn/antigravity-context-viewer/releases"><img src="https://img.shields.io/github/v/release/elviscjn-cjn/antigravity-context-viewer?style=flat&amp;color=2EA043" alt="Latest Release" /></a>
  <a href="https://github.com/elviscjn-cjn/antigravity-context-viewer/releases"><img src="https://img.shields.io/github/downloads/elviscjn-cjn/antigravity-context-viewer/total?style=flat&amp;color=08C" alt="Total Downloads" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-08C?style=flat" alt="License: MIT" /></a>
  <img src="https://img.shields.io/badge/Windows%20%7C%20macOS%20%7C%20Linux-4493F8?style=flat-square" alt="Supported Platforms: Windows, macOS, Linux" />
</p>

<p align="center">
  <sub>
    <b>简体中文</b> · <a href="docs/readme/README.zh-TW.md">繁體中文</a> · <a href="README.en.md">English</a> · <a href="README.ja.md">日本語</a> · <a href="README.ko.md">한국어</a> · <a href="README.es.md">Español</a> · <a href="docs/readme/README.fr.md">Français</a> · <a href="docs/readme/README.de.md">Deutsch</a> · <a href="docs/readme/README.pt-BR.md">Português (Brasil)</a> · <a href="docs/readme/README.it.md">Italiano</a><br />
    <a href="docs/readme/README.ru.md">Русский</a> · <a href="docs/readme/README.uk.md">Українська</a> · <a href="docs/readme/README.ar.md">العربية</a> · <a href="docs/readme/README.hi.md">हिन्दी</a> · <a href="docs/readme/README.id.md">Bahasa Indonesia</a> · <a href="docs/readme/README.vi.md">Tiếng Việt</a> · <a href="docs/readme/README.th.md">ไทย</a> · <a href="docs/readme/README.tr.md">Türkçe</a> · <a href="docs/readme/README.nl.md">Nederlands</a> · <a href="docs/readme/README.pl.md">Polski</a> · <a href="docs/readme/README.nb-NO.md">Norsk bokmål</a>
  </sub>
</p>

<h2 align="center">看清 Antigravity 的每一笔上下文与 Token.</h2>

<p align="center">
  给 Antigravity 桌面客户端补齐上下文监控、模型额度看板、生成速度对比、历史用量统计与原生设置增强.<br />
  开箱即用，零外部依赖，完整支持持久化安装与免改盘运行.
</p>

<h3 align="center">
  <a href="#-快速开始-quick-start"><ins>快速安装</ins></a>
  &nbsp;·&nbsp;
  <a href="#-给-ai-智能体的一键安装指令-for-ai-agents"><ins>AI 一键安装</ins></a>
  &nbsp;·&nbsp;
  <a href="https://github.com/elviscjn-cjn/antigravity-context-viewer/releases"><ins>下载 Release →</ins></a>
</h3>

<p align="center">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/zh-CN/hero.webp" alt="Antigravity Context Viewer 个人用量主页与核心看板总览" width="960" />
</p>

## 核心功能 (Features)

<table>
<tr>
<td width="46%" valign="middle">

### 会话面板与模型上下文设置

按预设或自定义布局，把最关心的 Token 构成、耗时、趋势与执行轨迹集中在一屏. 支持按模型分别保存上下文预算，清晰区分本地保存值与服务端实际预算，并在独立页签追踪上下文压缩进度.

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/zh-CN/feature-context.webp" alt="会话面板、模型上下文设置与压缩进度演示" width="100%" />
</td>
</tr>
<tr>
<td width="46%" valign="middle">

### 个人用量主页、额度看板与速度对比

按累计、今日、本月与年度查看桌面端及 CLI 用量，支持 5 档活跃热力图逐格自定义调色. 顶栏与看板实时展示共享额度池的 5 小时及每周余量与重置倒计时，并基于本机历史对比各模型输出速度（tok/s）与首字延迟（TTFT）.

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/zh-CN/feature-usage-quota.webp" alt="个人用量主页、模型额度看板与速度对比演示" width="100%" />
</td>
</tr>
<tr>
<td width="46%" valign="middle">

### 按模型统计、费用参考与缓存收益

按模型拆解新增输入、缓存读取与命中率. 根据已记录用量换算 API 参考金额并与订阅成本对照（仅作参考，不代表实际扣费）. 支持逐条检查实时请求与缓存复用收益.

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/zh-CN/feature-analytics-cost.webp" alt="按模型统计、API 参考金额、实时请求与缓存记录演示" width="100%" />
</td>
</tr>
<tr>
<td width="46%" valign="middle">

### 月度趋势可视化

内置月度脉冲波形、月度周际山脊与月相刻盘三种统计视图. 一屏对比每日起伏、每周活跃分布与月度高消耗节点.

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/zh-CN/feature-monthly-charts.webp" alt="月度脉冲波形、周际山脊与月相刻盘可视化演示" width="100%" />
</td>
</tr>
<tr>
<td width="46%" valign="middle">

### 流光动效、花瓣菜单与高效对话

支持四色输入框流光自定义、顶栏圆环展开花瓣快捷菜单. 在任意回复处一键「分支到新聊天」沿用上文另起思路，并在输入框按 `Tab` 接住下一句预测.

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/zh-CN/feature-interactions.webp" alt="输入框流光预览、花瓣快捷菜单、分支到新聊天与下一句预测演示" width="100%" />
</td>
</tr>
<tr>
<td width="46%" valign="middle">

### 原生设置中心与多账号增强

9 大设置分类直接融入 Antigravity 原生设置目录. 涵盖外观与多语言、五槽位顶栏与胶囊、底栏与回复统计、多账号额度管理、压缩与回答规则、免 TUN 本地代理以及更新恢复与故障诊断.

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/zh-CN/feature-settings.webp" alt="原生设置目录、外观语言、顶栏胶囊、账号管理、压缩规则与网络代理演示" width="100%" />
</td>
</tr>
</table>

<details>
<summary><b>展开查看全套功能界面总览图</b></summary>
<br />
<p align="center">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/zh-CN/overview-grid.webp" alt="Antigravity Context Viewer 全套界面总览" width="100%" />
</p>
</details>

---

## 使用边界、平台兼容与界面语言

- **上下文与代理边界**：上下文设置的实际效果取决于模型、客户端及服务端限制，不代表所有模型都能无限扩容. 模型设置列表用于配置上下文预算，不会替代客户端切换实际聊天模型. 免 TUN 功能需要可用的本地代理，不是免费网络服务.
- **插件面板 21 种语言**：面板内置 **21 种界面语言**（简体中文、繁體中文、English、日本語、한국어、Español、Français、Deutsch、Português (Brasil)、Italiano、Русский、Українська、العربية、हिन्दी、Bahasa Indonesia、Tiếng Việt、ไทย、Türkçe、Nederlands、Polski、Norsk bokmål）即时切换与持久保存，覆盖全部页签、图表、价格账单与设置页（`src/renderer/i18n.js`）.
- **v0.9.6–v1.0.0 周期 PR 与问题定位贡献者**：感谢 **[@lautumn1990](https://github.com/lautumn1990)**（[PR #174](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/174) · [PR #176](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/176)）、**[@feizaodemon](https://github.com/feizaodemon)**（[PR #177](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/177) · [PR #178](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/178)）、**[@JacyWang1128](https://github.com/JacyWang1128)**（[PR #180](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/180)）、**[@mbzmr](https://github.com/mbzmr)**（[PR #182](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/182) · [PR #183](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/183) · [PR #190](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/190)）、**[@rikfish163-rgb](https://github.com/rikfish163-rgb)**（[PR #184](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/184) · [PR #191](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/191)）、**[@Cshvee](https://github.com/Cshvee)**（[PR #185](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/185) · [Issue #186](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/186)）、**[@keaihh0325](https://github.com/keaihh0325)**（[PR #187](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/187)）、**[@Leo-John233](https://github.com/Leo-John233)** 与 **[@wyl2607](https://github.com/wyl2607)**.
- **v1.0.1 周期 PR 与问题定位贡献者**：感谢 **[@wenbaolu6666-design](https://github.com/wenbaolu6666-design)**（[PR #196](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/196) · [Issue #195](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/195)）、**[@rikfish163-rgb](https://github.com/rikfish163-rgb)**（[PR #191](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/191)）、**[@awasllll0317](https://github.com/awasllll0317)**（[Issue #192](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/192)）与 **[@EucalyZ](https://github.com/EucalyZ)**（[Issue #193](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/193)）.
- **客户端汉化与授权说明**：桌面端界面语言支持切换 **简体中文** 或 **英文原版**. Antigravity 界面汉化基于 [Antigravity-Chinese-Localization](https://github.com/antigravity-cn-community/Antigravity-Chinese-Localization)（在 Release `v2.34.0` 基础上增量合并至 `v2.39.0`，保留既有定制与 `2.38.0` 词条），感谢 aabbWei 与 antigravity-cn-community 贡献者. 完整 MIT 许可证与版权声明见随包附带的 [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md). 因外部繁体词典仓库 `qqxpee/antigravity2-cn` 未声明开源许可证，本版本未内置客户端繁體词典，繁體中文选项仅作用于插件自身面板.

<details>
<summary><b>macOS 签名保护与免改盘运行时汉化边界说明</b></summary>

目前主要在 Windows 桌面客户端实机验证. macOS 兼容与完整性校验边界如下:

- **2.34.0 窗口加载锚点 (`loadHubWindowUrl`)**：已同步适配并通过跨平台安装/升级/还原自动化测试验证.
- **macOS `ElectronAsarIntegrity` 与应用包签名**：`node cli.js check` 会预检签名和 ASAR 完整性. 对启用 `ElectronAsarIntegrity` 或带发行方签名的 `.app`，`install` 和 `recover` 默认拦截改盘并推荐免改盘 **`node cli.js watch`**. 改写 `app.asar` 会影响签名验证，可能导致客户端或定时任务的 `language_server` 无法启动.
- **CDP 免改盘运行时汉化限制**：通过 `watch` / `live --chinese` / `chinese:enable --live` 或免改盘模式下的 Context Viewer 设置面板开关注入的运行时汉化完全运行于本机回环 CDP 渲染层，不修改 `app.asar` 与 `language_server`. 默认仅注入主渲染窗口与 Antigravity 内置白名单 `plugin://` 子框架（不波及第三方 Marketplace UI 插件与自定义 MCP App）；**Electron 原生顶栏菜单（File/Edit/View）、系统托盘菜单与 OS 原生弹窗** 无法通过 CDP 汉化；关闭免改盘汉化后需刷新（`Cmd/Ctrl+R`）或重启窗口以恢复英文原版 DOM；停用/卸载时运行 `node cli.js chinese:disable --live && node cli.js stop-watch && node cli.js autostart:disable` 即可完整移除，官方签名始终保持未修改状态.
- **macOS 单原版 Dock 图标 + LaunchAgent 自动接管用法**：如果不想在 Dock 中同时保留包装启动器和原版 Antigravity 两个图标，可先运行 `node cli.js launcher:remove` 移除包装启动器，Dock 仅保留官方 `Antigravity` 一个图标，然后启用常驻 LaunchAgent：`node cli.js autostart:enable --live-only --no-launch --relaunch --keep-alive --force`（如已通过 `chinese:enable` 启用简体中文会自动带上 `--chinese`，也可显式传入 `--chinese`）. 此模式点击原版 Dock 图标时会自动带调试端口接管挂载，按 `Cmd+Q` 退出时也不会自动重新弹出客户端.
- **实机未覆盖说明**：本版构建期无 macOS 物理实机，macOS 上真实冷启动、Keychain/TCC 系统签名表现与真机 `watch` 交互仍待社区实际反馈核实. IDE 专属支持正在规划开发.
- **2.34.0–2.39.0 客户端兼容与实机验证边界**：已在 Windows 11 桌面端 Antigravity `2.38.0` 与 `2.39.0` 官方原包上实机验证标准版与插件版，适配 2.39.0 合并权限菜单、新侧栏与自定义排序分组、统一搜索设置跳转、原生对话分支与用量去重、个人 Gemini API 密钥隔离、5 小时滚动限额、外置 `icon.ico` 重打包保持与 `PreToolUse` 护栏异常主动拒绝（fail-closed）. 客户端带 `--remote-debugging-port` 启动后运行 `node cli.js watch --live-only` 或 `node cli.js live` 进行免改盘挂载，全程不改写 `app.asar` 且文件 SHA-256 保持不变，支持桥接断连恢复、DOM 丢失恢复与客户端重启恢复. 免改盘模式适用功能包括右栏会话详情、内置上下文浮层入口、同口径本轮变化、独立缓存读取展示、原生消息跳转高亮、原生设置搜索、模型额度与历史用量看板及本机 CDP 运行时汉化. 限制条件为客户端需带调试端口启动并依赖本机回环桥接或后台守护进程，不包含需改写 `app.asar` 主进程钩子与预加载层的离线持久化能力.

</details>

---

## 🤖 给 AI 智能体的一键安装指令 (For AI Agents)

如果你将本仓库交给 AI 助手安装，只需对 AI 说：**“读取仓库里的 `AGENTS.md` 或 `README.md`，帮我安装这个上下文查看器与 Token 看板”**。

AI 智能体只需在仓库根目录执行以下命令完成持久化安装，**涉及主进程/预加载/新模块升级时必须完全重启客户端**：

```bash
# 1. 持久化写入 ASAR 与全部插件模块
node cli.js install

# 2. 完全退出所有 Antigravity 窗口（含系统托盘图标中的“退出”）并重新打开

# 3. 重启后验证安装与模块运行状态
node cli.js status
```

> [!IMPORTANT] **AI 智能体执行与验证边界规范（见 [`AGENTS.md`](AGENTS.md)）**：
> - **无需外部依赖**：内置原生 Node.js ASAR 解包/封包引擎（[`asar-engine.js`](asar-engine.js)），无需执行 `npm install`。
> - **`node cli.js live` 验证范围说明**：CDP 免改盘热注入（以及安装器附带的热挂载）**仅能加载前端渲染层，用来检查 UI 排版与静态/渲染文案**；无法更新运行中进程的主进程钩子 (`meter-main.js`)、预加载桥接接口 (`preload`) 或新后台模块 (`meter-enhance.js`)，切勿把 `live` 热注入当作完整升级验证。
> - **请勿在对话内强杀宿主进程**：在 Antigravity 会话内执行时，切勿关闭或杀死 `Antigravity.exe`；持久化安装后需由用户手动完全退出并重启客户端后再核查 `status`。
> - **汉化与上下文边界**：安装器检查未修改文件的 SHA-256，以检测对其他补丁内容的意外修改。显示预算变更与补丁加载均不等于真实超长请求已被服务端通过。

---

## 🚀 快速开始 (Quick Start)

### 方式一：一键脚本（适合日常手动安装）

- **Windows**：
  - 安装 / 更新：双击运行 [`install.bat`](install.bat)
  - 卸载 / 还原：双击运行 [`uninstall.bat`](uninstall.bat)
- **macOS / Linux**：
  - 安装 / 更新：`./install.sh`
  - 卸载 / 还原：`./uninstall.sh`

### 方式二：CLI 命令行管理器

```bash
# 1. 环境健康预检（自动探测 Node、Antigravity 安装路径、CDP 端口与 Python）
node cli.js check

# 2. 一键安装（ASAR 持久化注入 + 当前运行窗口 CDP 即时热生效）
node cli.js install

# 3. 仅对当前运行窗口进行 CDP 免改盘热挂载（客户端未运行时支持自动带调试端口拉起；v2.33.0+ 已裸开时外置终端支持 --relaunch 优雅重开）
node cli.js live
node cli.js live --relaunch

# 3b. 免改盘后台守护模式（Windows/macOS 通用，保留官方原始签名与 app.asar；随窗口刷新自动重挂）
#     追加 --live-only 强制纯免改盘守护（即使曾安装过旧补丁也不改写 app.asar）；--chinese 开启本机 CDP 运行时简体中文注入
node cli.js watch
node cli.js watch --live-only
node cli.js watch --chinese
node cli.js stop-watch

# 3d. 免改盘开启/关闭客户端简体中文（macOS 签名保护下自动走 CDP 运行时模式，不修改 app.asar）
node cli.js chinese:enable --live
node cli.js chinese:disable --live

# 3c. 检查并下载免改盘更新，watch 会接手验证后的新版本
node cli.js update --check-only
node cli.js update

# 4. 查看当前安装状态与实时会话上下文用量
node cli.js status

# 5. 一键无损还原安装前的原始 app.asar
node cli.js restore

# 6. 指定自定义客户端路径安装（与第三方改包/其他补丁共存时可追加 --pure-meter-only 仅注入纯监控，跳过代理与汉化钩子）
node cli.js install --path "<path-to-app.asar>"
node cli.js install --path "<path-to-app.asar>" --pure-meter-only

# 7. 查看 / 应用 / 还原系统增强（提示词档位、中文标题、客户端语言与品牌展示）
node cli.js enhance-status
node cli.js enhance --tier 3 --chinese-title on --brand-title english
node cli.js enhance-restore
```

如果旧版插件目录里的 `cli.js` 不认识 `update`，请从 [GitHub Releases](https://github.com/elviscjn-cjn/antigravity-context-viewer/releases) 下载包含该命令的插件包，解压到新目录后在该目录运行 `node cli.js watch`。插件更新与 Antigravity 客户端更新独立。macOS 签名已经损坏时，先换回官方客户端并确认定时任务可运行，再使用 `watch`。

### 方式三：VS Code 扩展（.vsix）

目前仅对 **Visual Studio Code** 完成了实测，其他编辑器暂不在已验证范围内.

- **从 Release 安装**：在 [GitHub Releases](https://github.com/elviscjn-cjn/antigravity-context-viewer/releases) 下载 `antigravity-context-viewer_<版本号>.vsix`，然后执行：
  ```bash
  code --install-extension antigravity-context-viewer_<版本号>.vsix
  ```
  或在 VS Code 扩展面板右上角菜单选择「从 VSIX 安装」.
- **从源码构建**：
  ```bash
  node scripts/build-renderer.js
  node scripts/build-vscode.js
  ```
  生成的 `.vsix` 位于 `dist/vscode/`.
- **功能边界**：
  - 支持在 VS Code 状态栏、左侧活动栏视图与独立编辑器标签页查看当前工作区的 Antigravity 会话上下文、Token 历史与模型额度，支持多窗口按工作区隔离会话、21 种界面语言以及按文件编号在 VS Code 编辑器中打开本机记忆文件、技能与 MCP 说明.
  - 需要本机运行中的 Antigravity 本地服务才能获取实时会话与额度；未连接或当前工作区无会话时仍可打开本机上下文文件清单.
  - 仅适用于 Antigravity 桌面客户端的功能（修改 `app.asar`、客户端汉化、后台自动切号、免 TUN 代理、内核增强与上下文长度解锁）在 VS Code 扩展中不会显示，也不会执行.

---

## 🧪 自动化测试 (Testing)

```bash
npm test
```

测试覆盖 Token 去重、服务端超限、会话切换、存储失败、代理配置、订阅设置与渲染层状态. 附件扫描测试可单独运行 `python -m unittest attachment_scan_test.py`. 自动化测试不替代宿主客户端中的安装与界面验证.

---

## 📁 仓库结构 (Repository Structure)

```text
antigravity-context-viewer/
├── assets/                                 # 品牌图标与宣传动图素材
│   ├── icon-dark.png / icon-light.png      # 深浅主题自适应图标
│   └── promo/                              # README Hero 主图与 6 组 Animated WebP 功能演示
├── asar-engine.js                          # 无需外部依赖的纯原生 Node.js ASAR 打包/解包引擎
├── cli.js                                  # 统一命令行接口 (install / live / watch / status / check / restore / enhance*)
├── install.js                              # ASAR 注入与运行时热挂载调度器
├── restore.js                              # 原始备份校验与无损还原调度器
├── meter-main.js                           # Electron 主进程窗口钩子与只读 IPC 通道
├── meter-core.js                           # 上下文估算、Token 统计与分词引擎
├── meter-context-unlock.js                 # 桌面端/CLI 上下文长度模式改写与安全还原引擎
├── meter-enhance.js                        # 系统提示词 0~4 档、防幻觉与中文标题等长替换引擎
├── i18n/                                   # 客户端简体中文化词典与运行时 (zh-CN.json / i18n-runtime.js)
├── unlock/                                 # PR #3 跨平台解锁工具与文档 (language-server & agy-cli)
├── meter-renderer.js                       # 渲染层构建产物
├── src/renderer/                           # 渲染层源码
├── scripts/                                # 构建、发布打包与基准测试
├── meter-collector.js                      # 本地会话归档读取与附件提取收集器
├── attachment_scan.py                      # 全格式附件只读分析核心脚本 (Office / PDF / Code)
├── AGENTS.md                               # AI 智能体专用一键安装与校验指南
├── install.bat / install.sh                # 一键安装入口脚本
└── uninstall.bat / .sh                     # 一键卸载与还原入口脚本
```

---

## 🛡️ 安全说明与原生窗口辅助程序 (Security & Transparency)

- **用途说明**：Windows 发布包中的可选组件 `scripts/cli-window-helper.exe`（唯一源码 [scripts/cli-window-helper.cs](scripts/cli-window-helper.cs)）仅用于在从插件弹窗一键启动 `agy` CLI 时定位新控制台窗口、按当前工作区居中并激活前台焦点，不包含任何联网、持久化或后台驻留逻辑。
- **构建来源可追溯（Git 零预编译二进制）**：源码仓库已将预编译 `scripts/cli-window-helper.exe` 移出 Git 跟踪。发布产物中的二进制仅通过以下两种途径从 `scripts/cli-window-helper.cs` 现场构建并做 SHA-256 校验：
  1. GitHub Actions（`.github/workflows/release.yml`）在 `windows-latest` 运行器上使用 `.NET Framework 4.0` 现场编译并生成 `.sha256` 校验文件，跨作业校验一致后打入 Windows ZIP 包；
  2. 本地运行 `node scripts/package-release.js` 或从源码工作树执行 `node cli.js install` 时，直接调用本地 `csc.exe` 将源码编译到系统临时目录（不写入工作树、不使用残留 `.exe`）。
- **工具链与手动重编命令**：基于 Windows 自带 `.NET Framework 4.0` 编译，可随时自行审计源码并本地重编：
  ```powershell
  C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe /nologo /target:exe /platform:anycpu /optimize+ /out:scripts\cli-window-helper.exe scripts\cli-window-helper.cs
  ```
- **常见安全软件检测说明**：由于该程序是约 15 KB 的未数字签名原生辅助二进制且调用了 `keybd_event`、`AttachThreadInput`、`AllowSetForegroundWindow`、`CreateToolhelp32Snapshot` 与 `Process.Start("cmd.exe")`，部分杀毒引擎可能报启发式可疑告警（注：CI 现场编译旨在确保构建来源可追溯，但**不代表所有杀软引擎一定会停止触发告警**）。
- **无需关闭杀软的可选降级**：如果您不希望保留任何 `.exe` 或其被安全软件拦截，无需关闭安全软件，也无需购买签名证书，可直接删除 `cli-window-helper.exe`（位于安装目录 `scripts/cli-window-helper.exe` 或 `%LOCALAPPDATA%\AntigravityContextMeter\cli-window-helper.exe`）。`meter-cli-launcher.js` 检测到 helper 缺失或失败时会自动降级为直接启动标准 Windows 控制台 `cmd.exe /d /k`，CLI 启动与对话能力完全正常（仅不再自动居中或强制置顶窗口）。

---

## 🤝 社区、贡献署名与支持 (Community & Acknowledgements)

- **[LINUX DO](https://linux.do/)**：本项目支持并认可 LINUX DO 社区，欢迎各位社区佬友交流探讨。
- **上下文解锁原方案**：感谢 **Linux.do @23375** 公布的上下文长度限制分析与修补思路（<https://linux.do/t/topic/3117832>）。
- **PR #3（多模式上下文解锁 & agy CLI 工具链）**：感谢 **[@anyu0804](https://github.com/anyu0804)** 贡献 `ORIG / CONST / DYN` 模式、实验覆盖门禁分析、`cli_serializer_max_ctx` 对齐及跨平台 `unlock/` 工具与文档。
- **PR #4（系统增强中心与防幻觉提示词）**：感谢 **[@Jia131313](https://github.com/Jia131313)** 贡献系统提示词 `0~4` 档位精简、防幻觉约束、中文会话标题、品牌展示与推荐配置体系。
- **PR #7 / #12（模型剩余配额圆环、双窗口与主题/Opt-in 保护）**：感谢 **[@Azreal2021](https://github.com/Azreal2021)** 与 **[@Andrew-liu](https://github.com/Andrew-liu)**。
- **PR #9（2.31+ 模型计价、共享池匹配与三源账本实时同步）**：感谢 **[@MoiraToki](https://github.com/MoiraToki)**。
- **PR #11（沙箱 Preload 汉化配置门禁安全读取）**：感谢 **[@yinshengphy](https://github.com/yinshengphy)**。
- **PR #13（弹窗动态锚点定位与展开防抖动）**：感谢 **[@nocoo](https://github.com/nocoo)**。
- **PR #14（macOS 兼容适配评估参考）**：感谢 **[@nokiy](https://github.com/nokiy)**。
- **Issue #17（`cli-window-helper` VirusTotal 检测溯源、文档透明度与 Windows CI 源码构建建议）**：感谢 **[@riandycandra](https://github.com/riandycandra)**。
- **PR #21（繁体中文面板译文精细优化）**：感谢 **[@U1tr0n-Lee](https://github.com/U1tr0n-Lee)**。
- **Issue #22（GitHub API 限流时官方 Atom/Web 更新回退方案）**：感谢 **[@zhao33079-zhao](https://github.com/zhao33079-zhao)**。
- **v0.9.0 代码合入贡献者**：感谢 **[@Tswatery](https://github.com/Tswatery)**（[PR #38](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/38) · [PR #53](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/53) · [PR #32](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/32)）、**[@Kisaragi-Mio-0127](https://github.com/Kisaragi-Mio-0127)**（[PR #47](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/47) · [Issue #46](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/46)）、**[@feizaodemon](https://github.com/feizaodemon)**（[PR #52](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/52) · [PR #72](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/72)）与 **[@yuanyang749](https://github.com/yuanyang749)**（[PR #57](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/57)）。
- **v0.9.0 采纳方案与兼容性贡献者**：感谢 **[@JYPYYy](https://github.com/JYPYYy)**（[PR #35](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/35) · [PR #36](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/36) · [PR #37](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/37)）、**[@Nymph-Beta](https://github.com/Nymph-Beta)**（[Issue #42](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/42) · [PR #43](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/43) · [PR #48](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/48) · [PR #71](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/71)）、**[@Staaaying](https://github.com/Staaaying)**（[PR #70](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/70) · [PR #74](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/74) · [PR #79](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/79)）、**[@paojiaoleshenghuo](https://github.com/paojiaoleshenghuo)**（[PR #27](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/27)）、**[@Fengsuid](https://github.com/Fengsuid)**（[PR #55](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/55)）、**[@1-pluto1](https://github.com/1-pluto1)**（[PR #60](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/60)）、**[@lllhhhh](https://github.com/lllhhhh)**（[PR #63](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/63)）、**[@unie774](https://github.com/unie774)**（[PR #64](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/64)）、**[@XiangZheng2283](https://github.com/XiangZheng2283)**（[Issue #75](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/75) · [PR #76](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/76)）、**[@BetterThanAny](https://github.com/BetterThanAny)**（[Issue #77](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/77)）、**[@jinyue806](https://github.com/jinyue806)**（[Issue #78](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/78)）、**[@Jeffgithub0029](https://github.com/Jeffgithub0029)**（[Issue #80](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/80)）、**[@x1051445024](https://github.com/x1051445024)**（[PR #61](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/61) · [Issue #50](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/50)）、**[@Hirasawa8](https://github.com/Hirasawa8)**（[PR #66](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/66)）、**[@shixin08052](https://github.com/shixin08052)**（[PR #67](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/67)）、**[@Xuhang0607](https://github.com/Xuhang0607)**（[PR #68](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/68)）、**[@Jemiking](https://github.com/Jemiking)**（[PR #69](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/69)）与 **[@awu5425](https://github.com/awu5425)**（[PR #73](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/73)），以及 **[@MoiraToki](https://github.com/MoiraToki)**（[PR #34](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/34)）。
- **早期 PR 贡献者补充署名**：感谢 **[@Lopution](https://github.com/Lopution)**（[PR #26](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/26)）、**[@huron09280](https://github.com/huron09280)**（[PR #28](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/28) · [PR #143](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/143)）、**[@kyrie21z](https://github.com/kyrie21z)**（[PR #30](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/30)）、**[@startips](https://github.com/startips)**（[PR #31](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/31)）、**[@LC9999216](https://github.com/LC9999216)**（[PR #65](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/65)）、**[@zaneS085](https://github.com/zaneS085)**（[PR #67](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/67)）、**[@Minggle](https://github.com/Minggle)**（[PR #81](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/81)）、**[@Evander-8](https://github.com/Evander-8)**（[PR #83](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/83) · [PR #96](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/96)）、**[@lilicocon](https://github.com/lilicocon)**（[PR #87](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/87)）、**[@Radiummm](https://github.com/Radiummm)**（[PR #88](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/88)）、**[@ltppp](https://github.com/ltppp)**（[PR #90](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/90)）、**[@tihonovaaybeniz-code](https://github.com/tihonovaaybeniz-code)**（[PR #92](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/92)）、**[@specific-person](https://github.com/specific-person)**（[PR #94](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/94)）、**[@Viel0320](https://github.com/Viel0320)**（[PR #103](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/103)）与 **[@Uki1206](https://github.com/Uki1206)**（[PR #105](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/105)）。
- **v0.9.4 周期 PR 贡献者**：感谢 **[@YL1N](https://github.com/YL1N)**（[PR #155](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/155) · [PR #168](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/168)）、**[@c30w](https://github.com/c30w)**（[PR #167](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/167)）、**[@molo-wzq](https://github.com/molo-wzq)**（[PR #165](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/165)）、**[@xavix-bit](https://github.com/xavix-bit)**（[PR #163](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/163)）、**[@davidfu-dev](https://github.com/davidfu-dev)**（[PR #159](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/159)）、**[@shingoxy](https://github.com/shingoxy)**（[PR #157](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/157)）、**[@nanyeglm](https://github.com/nanyeglm)**（[PR #148](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/148)）、**[@NearCai](https://github.com/NearCai)**（[PR #130](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/130) · [PR #137](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/137) · [PR #138](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/138)）、**[@Suzukitakeko](https://github.com/Suzukitakeko)**（[PR #132](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/132) · [PR #133](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/133)）、**[@pinelliazz](https://github.com/pinelliazz)**（[PR #131](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/131)）、**[@fanglaosi](https://github.com/fanglaosi)**（[PR #134](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/134)）、**[@deity6](https://github.com/deity6)**（[PR #121](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/121)）、**[@lzk1999](https://github.com/lzk1999)**（[PR #120](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/120)）与 **[@Boyi-Yu](https://github.com/Boyi-Yu)**（[PR #169](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/169)）。
- **v0.9.6–v1.0.0 周期 PR 与问题定位贡献者**：感谢 **[@lautumn1990](https://github.com/lautumn1990)**（[PR #174](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/174) · [PR #176](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/176)）、**[@feizaodemon](https://github.com/feizaodemon)**（[PR #177](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/177) · [PR #178](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/178)）、**[@JacyWang1128](https://github.com/JacyWang1128)**（[PR #180](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/180)）、**[@mbzmr](https://github.com/mbzmr)**（[PR #182](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/182) · [PR #183](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/183) · [PR #190](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/190)）、**[@rikfish163-rgb](https://github.com/rikfish163-rgb)**（[PR #184](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/184) · [PR #191](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/191)）、**[@Cshvee](https://github.com/Cshvee)**（[PR #185](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/185) · [Issue #186](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/186)）、**[@keaihh0325](https://github.com/keaihh0325)**（[PR #187](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/187)）、**[@Leo-John233](https://github.com/Leo-John233)** 与 **[@wyl2607](https://github.com/wyl2607)**.
- **v1.0.1 周期 PR 与问题定位贡献者**：感谢 **[@wenbaolu6666-design](https://github.com/wenbaolu6666-design)**（[PR #196](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/196) · [Issue #195](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/195)）、**[@rikfish163-rgb](https://github.com/rikfish163-rgb)**（[PR #191](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/191)）、**[@awasllll0317](https://github.com/awasllll0317)**（[Issue #192](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/192)）与 **[@EucalyZ](https://github.com/EucalyZ)**（[Issue #193](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/193)）.
- **客户端界面汉化上游**：Antigravity 界面汉化基于 [Antigravity-Chinese-Localization](https://github.com/antigravity-cn-community/Antigravity-Chinese-Localization)（Release `v2.34.0`），感谢 aabbWei 与 antigravity-cn-community 贡献者. 许可与版权声明见 [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).

### 👥 贡献者头像墙 (Contributor Avatars)

按首个 PR 提交顺序排列. 点击头像跳转对应 GitHub 主页.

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
</p>

## 作者

[ELVISCHEN](https://github.com/elviscjn-cjn).
