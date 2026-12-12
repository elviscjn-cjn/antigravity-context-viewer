# v1.0.19

**简体中文** · [English](#v1019-en)

<details open>
<summary><b>简体中文</b></summary>

### 本次提供以下安装包

- **插件版** `antigravity-context-viewer_1.0.19_plugin.zip`. 跨平台通用，解压后目录名为 `context-viewer`，放入 `~/.gemini/config/plugins/` 后在 Antigravity 左侧 Customizations / Plugins 中启用即可.
- **旧版自动更新兼容包** `antigravity-context-viewer_1.0.19_native-plugin.zip`. 供留在 `context-meter` 文件夹的旧版插件应用内自动更新使用，手动下载插件版请优先选择上方的 `_plugin.zip`.
- **标准版** `antigravity-context-viewer_1.0.19_<os>_<arch>.zip`. 保持原有安装与使用方式.
- **VS Code 扩展包** `antigravity-context-viewer_1.0.19.vsix`. 供 Visual Studio Code 通过 `code --install-extension` 或「从 VSIX 安装」使用，并写入同一份 `checksums.txt`.

### 新功能与体验改进

- **完整面板 12 张卡片图形比例、直觉手势、双模交互与文字去雾升级**. 「请求明细」顶部费用与耗时双向柱状图加高并采用抗离群值 P90 双段自适应比例，消除单笔异常大请求将常规请求压成平线的问题. 清除总览 KPI 与全面板蓝色文字背后的模糊发光阴影（`text-shadow`）并改用清晰微跳动反馈，同时新增矮画布防裁切悬浮提示层. 全局移除十字准星光标（`crosshair`），统一为命中元素手型单选（`pointer`）、空白区抓手（`grab`）与按住抓握框选（`grabbing`），静态诊断行恢复默认指针. 「文件」格子矩阵支持直觉单选每个活跃格子（含 `Shift` 多格组合与再点取消）及二维矩形框选，修复多行内存页格折行框选定位，为瀑布图与耗时速度分布图补齐单选加框选双模交互，并加入跨卡单选亮框与 `180ms` 非匹配平滑阻尼暗化过渡. 移除拖拽期间更新屏蔽与屏外隐藏，实现同帧实时自适应重排与 `ResizeObserver` 自驱动闭环.
- **全量设置项交互重构与视觉参数智能折叠**. 修复 `Auto 智能审批护栏` 徽章读取卡滞并在已开启态支持点击档位切换、未安装态自动停用按钮. 消除「回答与工具使用规则」双重数字前缀，提供一键「应用并重启语言服务」与「立即重启语言服务」（默认排除独立 CLI 进程保障会话不断），并打通「自动生成简体中文会话标题」即拨生效. 合并冲突的「主窗五槽位胶囊」与「右上角用量呈现」为单一三态分段器并保持底层双向兼容，为「面板与顶栏」「侧栏与对话」补齐父子从属置灰联动，关闭「打字预测光效」或「动态光学背景」时自动折叠子参数并保留常驻「迎接界面彩色 Logo」开关. 补齐自动压缩阈值 `%` 单位、免 TUN 待重启一键「立即重启客户端」、界面语言「当前已生效」置灰防误触及「账号与额度」「模型设置」去重与即时保存校验.

### 性能优化与问题修复

- **Antigravity 2.40.0 全面适配与多账号切号闭环（#251, #253, #242, PR #256, PR #257）**. 完整支持 `2.40.0` `slottedTokenStorage` 双槽位凭据（`gemini:antigravity` 与 `gemini:antigravity-unified` 及 `~/.gemini/antigravity-unified-session`）读写、导入、自动回滚与 `app_storage.json` 账号标识同步，优化 `hostPid` 变更后的切号核验收敛并修复跨宿主版本升级备份复用隐患（`#251`, `#253`）. Windows 端打开 OAuth 登录链接改用 `rundll32.exe` 与环境变量传递 PowerShell 回退方案，修复 `cmd /c start` 截断 `&` 查询参数导致的 `response_type` 缺失报错（`#251`）. 快捷切号后左下角活跃账号胶囊即时自动同步（`PR #257`）. 单账号独立 CLI 启动隔离目录同步落盘双槽位凭据并隔离环境变量，防止穿透回落读取全局默认账号（`#242`）. Windows 火绒与 Defender ASR 环境下重启客户端优先经桌面 `explorer.exe` `ShellExecute` 拉起独立 Node 重启 Worker 并附带启动回执与 WMI 降级（`PR #256`）.
- **右上角原生顶栏零色差融合、`2.40.0` 三栏并排恢复与设置单滚动条修复（PR #255）**. 全主题（常规深浅色与动态光学背景）统一主工作区顶栏、右上角窗口按钮外包壳与辅助面板底色（`--ag-host-chat-bg` 实时采样与光学背景毛玻璃穿透），消除交界与右上角异色补丁. 完整恢复 `2.40.0` 新建标签页与内置浏览器的三栏并排布局、`0..46px` 三栏顶栏齐平、`[⇄ 互换]` 左右调换及分栏拖拽每帧实时自适应重排. 为全部插件设置页补齐 `[data-native-scrollbar]` 协同标注并压平外层重复滚动，消除设置弹窗双竖向滚动条. 修复精简模式切回完整模式时恢复 `#fsp-root` 可见性，消除内容区空白塌缩（`PR #255`）.
- **免 TUN 上下文代理隧道修复（PR #254）**. 免 TUN 代理模式下上下文上限本地代理改用专属隧道 `Agent` 替代 `agent: false` 配 `createConnection`，修复在未开启 TUN 时被代理绕过导致探测超时的问题（`PR #254`）.

### 致谢

- 感谢 @Blackwatch927 贡献免 TUN 上下文代理专属隧道 Agent 修复（`PR #254`）、精简模式切回完整模式恢复 `#fsp-root` 可见性（`PR #255`）以及 Windows 经 `explorer.exe` `ShellExecute` 拉起独立 Node 重启 Worker 修复（`PR #256`）.
- 感谢 @Cloudy0717 贡献快捷切号后左下角活跃账号胶囊即时自动同步修复（`PR #257`）.
- 感谢反馈 `#251`、`#253`、`#193` 帮助定位问题与验证修复的社区用户.
- Antigravity 界面汉化基于 Antigravity-Chinese-Localization. 感谢 aabbWei 与 antigravity-cn-community 贡献者.

</details>

<details id="v1019-en">
<summary><b>English</b></summary>

### Included Packages

- **Plugin Edition** `antigravity-context-viewer_1.0.19_plugin.zip`. Cross-platform bundle extracting to `context-viewer/` inside `~/.gemini/config/plugins/` and activating from Antigravity Customizations / Plugins.
- **Legacy Auto-Update Compatibility Bundle** `antigravity-context-viewer_1.0.19_native-plugin.zip`. Used for in-app auto-updates from older plugin installs remaining in the `context-meter` folder; for manual downloads, choose `_plugin.zip` above.
- **Standard Edition** `antigravity-context-viewer_1.0.19_<os>_<arch>.zip`. Preserves the standard installation flow.
- **VS Code Extension** `antigravity-context-viewer_1.0.19.vsix`. Installable in Visual Studio Code via `code --install-extension` or "Install from VSIX...", included in `checksums.txt`.

### New Features & UX Improvements

- **Full-panel 12-card robust scaling, intuitive pointer gestures, dual-mode selection, and de-fogged KPI typography**. Raised the Request Details dual-sided cost/latency bar charts with an outlier-resistant P90 piecewise adaptive scale so single large requests no longer flatten normal bars into thin lines. Removed blurry blue `text-shadow` glow from Overview KPIs and panel values in favor of crisp micro-bump feedback, and added a floating DOM tooltip layer (`#fsp-ftip`) to prevent clipping on compact canvases. Replaced all `crosshair` cursors across the panel with `pointer` on interactive targets, `grab` on brushable empty space, `grabbing` while dragging, and `default` on static diagnostics. Upgraded the Files matrix to support direct single-cell selection (including `Shift` multi-select and toggle-off) plus 2D marquee selection, fixed multi-row Memory Map wrap selection, added dual click + marquee selection to Waterfall and Speed Distribution, and introduced cross-card active highlighting with smooth `180ms` damping on non-matching items. Enabled frame-by-frame split-drag reflow driven by `ResizeObserver` without right-side blanks or jump-on-release.
- **Comprehensive settings UX overhaul and smart FX collapsing**. Fixed the `Auto Approval Guard` badge stuck on reading, enabled instant tier switching when active, and disabled irrelevant actions when uninstalled. Removed duplicated numeric prefixes from prompt tiers, added one-click "Apply & Restart LS" and "Restart LS Now" buttons (excluding standalone CLI processes by default), and wired the Chinese session title toggle to take effect immediately. Consolidated the 5-slot capsule and topbar usage toggles into one unified three-way segmented control with full backward compatibility, added parent-child disabled dimming across Panel & Topbar and Sidebar & Chat controls, and collapsed Typing Prediction Glow and Dynamic Optical Background sub-parameters when off while keeping the Welcome Color Logo toggle permanently accessible. Added inline `%` suffixes, one-click "Restart Client Now" for pending no-TUN restarts, "Currently Active" guarding on matching host languages, and clean state gating in Accounts & Quota and Model Settings.

### Performance & Fixes

- **Full Antigravity 2.40.0 compatibility and multi-account switch loop (#251, #253, #242, PR #256, PR #257)**. Added complete read/write/import/rollback support for `2.40.0` `slottedTokenStorage` (`gemini:antigravity` and `gemini:antigravity-unified` plus `~/.gemini/antigravity-unified-session`) and `app_storage.json` synchronization, improved `hostPid` convergence after restart, and prevented reusing older host backups across upgrades (`#251`, `#253`). Replaced `cmd /c start` on Windows with `rundll32.exe url.dll,FileProtocolHandler` and an `AG_OPEN_URL` PowerShell fallback to eliminate `&` query parameter truncation and missing `response_type` OAuth errors (`#251`). Added immediate active-account sync on the bottom-left sidebar capsule after quick switching (`PR #257`). Synced dual-slot credentials and isolated environment variables inside standalone single-account CLI launch directories to prevent fallback to global default accounts (`#242`). Updated Windows client relaunch to spawn a detached Node worker via desktop `explorer.exe` `ShellExecute` with startup acknowledgement and WMI fallback for Huorong and Defender ASR environments (`PR #256`).
- **Zero-delta native topbar integration, `2.40.0` three-column layout recovery, and single-scrollbar Settings (#255)**. Unified the main workspace topbar, top-right window control wrappers, and auxiliary panel canvas across standard light/dark themes (`--ag-host-chat-bg` live sampling) and Dynamic Optical Background frosted glass mode, eliminating mismatched rectangular patches. Restored full `2.40.0` three-column side-by-side support for New Tab and Built-in Browser, `0..46px` header alignment, `[⇄ Swap]` pane switching, and real-time split-drag reflow. Added `[data-native-scrollbar]` coordination across all plugin settings pages and flattened outer scroll containers to remove double vertical scrollbars. Restored `#fsp-root` visibility when switching from Compact Mode back to Full Mode (`PR #255`).
- **Dedicated tunnel Agent for no-TUN CloudCode context proxy (PR #254)**. Switched the local CloudCode context proxy to a dedicated tunnel `Agent` instead of `agent: false` with `createConnection`, resolving proxy-bypass probe timeouts when TUN mode is disabled (`PR #254`).

### Credits

- Thanks to @Blackwatch927 for contributing the dedicated tunnel `Agent` fix for no-TUN CloudCode proxy (`PR #254`), `#fsp-root` visibility recovery when switching back from Compact Mode (`PR #255`), and the Windows `explorer.exe` `ShellExecute` detached relaunch worker fix (`PR #256`).
- Thanks to @Cloudy0717 for contributing immediate sidebar active-account synchronization after quick account switching (`PR #257`).
- Thanks to community users for reporting and helping verify `#251`, `#253`, and `#193`.
- Antigravity UI localization is based on Antigravity-Chinese-Localization. Thanks to aabbWei and antigravity-cn-community contributors.

</details>
