# v1.0.18

**简体中文** · [English](#v1018-en)

<details open>
<summary><b>简体中文</b></summary>

### 本次提供以下安装包

- **插件版** `antigravity-context-viewer_1.0.18_plugin.zip`. 跨平台通用，解压后目录名为 `context-viewer`，放入 `~/.gemini/config/plugins/` 后在 Antigravity 左侧 Customizations / Plugins 中启用即可.
- **旧版自动更新兼容包** `antigravity-context-viewer_1.0.18_native-plugin.zip`. 供留在 `context-meter` 文件夹的旧版插件应用内自动更新使用，手动下载插件版请优先选择上方的 `_plugin.zip`.
- **标准版** `antigravity-context-viewer_1.0.18_<os>_<arch>.zip`. 保持原有安装与使用方式.
- **VS Code 扩展包** `antigravity-context-viewer_1.0.18.vsix`. 供 Visual Studio Code 通过 `code --install-extension` 或「从 VSIX 安装」使用，并写入同一份 `checksums.txt`.

### 架构精简与体验改进

- **设置页全面简洁化、单滚动条重构与模型设置重构**. 宿主原生 Settings 左侧收敛为 `Context Viewer`、`账号与额度`、`模型设置` 三个清晰一级入口，主设置页改为顶部 5 大吸顶扁平分类标签原地直出开关，采用不透字纯净底色与全弹窗唯一单滚动条，收敛关闭按钮仅键盘聚焦显示焦点环，消除内外双层滚动条重叠、底边透字与首尾裁切. 移除「模型设置」左栏冗余下拉框，收敛当前模式与目标状态为紧凑双列，6 宫格主数值与约束附注分层排版防断词劈裂，补齐 6 档预设当前激活态高亮并完整展示底部自定义长度输入框.
- **账号套餐识别修复、实测倒推容量校准与 API 价值 (`$`) 统计**. 补齐已登录与登记账号真实套餐识别，清理 `PRO` 徽章多余的 `1x` 前缀，配额子卡片周期统一为 `Gemini 5H / 7D` 与 `Claude / GPT 5H / 7D` 消除截断并优化左列舒展排版与操作列对齐. 移除跨账号与手选档位推算可用 Token 的错误逻辑，改为严格基于本账号本机真实消耗倒推（含当前配额周期账本直算），并新增各账号累计/近 7 天及各配额池等效官方 API 美元价值 (`$`) 与满池/剩余可用 API 价值统计.
- **生产力默认配置校准、细节打磨与完整/精简模式切换修复**. 全新默认开启侧栏底部账号快捷卡、个人用量主页、长代码块自动折叠、侧栏快捷置顶图钉、底部紧凑状态栏与回复尾标，同时默认关闭渲染特效与预测类（全部完整保留在设置页供按需开启）. 精简模式右栏数值与百分比采用等宽数字列严格垂直对齐，优化左下角账号快捷卡对比度与侧栏置顶悬停平滑省略. 移除与原生概览重叠的「会话详情」右侧抽屉并归还顶栏 `⋮` 原生菜单，修复完整模式停靠辅助栏切回精简模式时标签页卡死留大片死黑的问题.

### 社区贡献合入与稳定性修复

- **Windows `targetKey` 大小写归一化与老用户备份回退兼容（#248）**. 归一化 Windows 路径大小写避免同一宿主分裂出重复 `watch` / `live-host` 守护，同时在未命中新哈希备份时自动回退衔接旧版大小写敏感原版备份.
- **VS Code 扩展同步与精简 IDE 渲染包构建（#249）**. 同步最新能力矩阵、20 语言按需加载与精简 IDE 渲染包构建，显著缩小 `.vsix` 体积并优化启动体验.
- **防止回复尾部遥测微标被挤压为单字竖排（#250）**. 加固 `.ag-cm-turn-footer` 抗 Flex 挤压单行省略并在底栏隐藏时提供独立样式兜底注入.

### 致谢

- 感谢 @c30w 贡献 Windows `targetKey` 路径大小写归一化以防止重复守护进程互抢的修复（#248）.
- 感谢 @davidfu-dev 贡献 VS Code 扩展同步、精简 IDE 渲染包构建与 20 语言按需加载优化（#249）.
- 感谢 @Cloudy0717 贡献回复尾部遥测微标抗 Flex 挤压单行省略与独立样式兜底修复（#250）.
- Antigravity 界面汉化基于 Antigravity-Chinese-Localization. 感谢 aabbWei 与 antigravity-cn-community 贡献者.

</details>

<details id="v1018-en">
<summary><b>English</b></summary>

### Included Packages

- **Plugin Edition** `antigravity-context-viewer_1.0.18_plugin.zip`. Cross-platform bundle extracting to `context-viewer/` inside `~/.gemini/config/plugins/` and activating from Antigravity Customizations / Plugins.
- **Legacy Auto-Update Compatibility Bundle** `antigravity-context-viewer_1.0.18_native-plugin.zip`. Used for in-app auto-updates from older plugin installs remaining in the `context-meter` folder; for manual downloads, choose `_plugin.zip` above.
- **Standard Edition** `antigravity-context-viewer_1.0.18_<os>_<arch>.zip`. Preserves the standard installation flow.
- **VS Code Extension** `antigravity-context-viewer_1.0.18.vsix`. Installable in Visual Studio Code via `code --install-extension` or "Install from VSIX...", included in `checksums.txt`.

### Streamlined Architecture & UX

- **Streamlined Settings with sticky tabs, single scrollbar, and redesigned Model Settings**. Consolidated native Settings sidebar entries into `Context Viewer`, `Accounts & Quota`, and `Model Settings`, rebuilt the main settings page with 5 sticky flat category tabs that reveal toggles in place on an opaque bleed-free surface with a single outer scrollbar, and scoped the close-button focus ring to `:focus-visible`. Removed the redundant dropdown in Model Settings, condensed the mode and target summary into a clean two-column header, separated primary values from constraint notes to avoid awkward wrapping, added clear active highlighting across the 6 presets, and kept the custom length input cleanly visible.
- **Accurate plan tier detection, self-calibrated token runway, and API value (`$`) tracking**. Fixed active and saved account plan tier detection, removed the redundant `1x` prefix from `PRO` badges, standardized quota sub-card titles to `Gemini 5H / 7D` and `Claude / GPT 5H / 7D` without truncation, and tightened left-column readability and right-column action alignment. Removed cross-account and manual-tier pool borrowing so remaining token estimates strictly derive from each account's own local consumption (including current-window ledger calibration), and added cumulative, 7-day, and per-pool equivalent official API dollar value (`$`) tracking and runway estimates.
- **Balanced productivity defaults, UI polish, and clean Full-to-Compact switching**. Enabled high-frequency productivity tools by default (bottom-left account card, personal usage home, auto-collapse long code blocks, sidebar quick-pin, compact composer bar, and turn footer stats) while keeping visual effects and prediction features off by default and fully toggleable in Settings. Aligned Compact right-pane numbers and percentages with `tabular-nums`, improved bottom-left account card contrast and sidebar pin hover ellipsis, removed the redundant Conversation Details drawer to restore the native titlebar `⋮` menu, and fixed auxiliary side-panel black-screen residue when switching from Full Mode back to Compact Mode.

### Community PRs & Stability Fixes

- **Windows `targetKey` casing normalization with legacy backup fallback (#248)**. Normalized Windows path casing to prevent duplicate `watch` / `live-host` daemons, while automatically falling back to legacy case-sensitive base backups on upgrade.
- **VS Code extension sync and slim IDE renderer bundle (#249)**. Synchronized the latest bridge capabilities, added on-demand 20-locale loading, and built a slimmed IDE renderer bundle to shrink `.vsix` size and improve startup speed.
- **Prevented turn footer badge vertical collapse (#250)**. Hardened `.ag-cm-turn-footer` against narrow Flex squeezing with single-line ellipsis and independent style injection when the composer bar is hidden.

### Credits

- Thanks to @c30w for normalizing Windows `targetKey` path casing to prevent duplicate host-guard daemons (#248).
- Thanks to @davidfu-dev for synchronizing the VS Code extension, slim IDE renderer bundle, and on-demand 20-locale loading (#249).
- Thanks to @Cloudy0717 for preventing turn footer badge vertical collapse and adding standalone style fallback (#250).
- Antigravity UI localization is based on Antigravity-Chinese-Localization. Thanks to aabbWei and antigravity-cn-community contributors.

</details>
