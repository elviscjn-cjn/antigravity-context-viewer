# v1.0.37

**简体中文** · [English](#v1037-en)

<details open>
<summary><b>简体中文</b></summary>

### 本次提供以下安装包

- **插件版** `antigravity-context-viewer_1.0.37_plugin.zip`. 跨平台通用, 解压后目录名为 `context-viewer`, 放入 `~/.gemini/config/plugins/` 后在 Antigravity 左侧 Customizations / Plugins 中启用即可.
- **旧版自动更新兼容包** `antigravity-context-viewer_1.0.37_native-plugin.zip`. 供留在 `context-meter` 文件夹的旧版插件应用内自动更新使用, 手动下载插件版请优先选择上方的 `_plugin.zip`.
- **标准版** `antigravity-context-viewer_1.0.37_<os>_<arch>.zip`. 保持原有安装与使用方式.
- **VS Code 扩展包** `antigravity-context-viewer_1.0.37.vsix`. 供 Visual Studio Code 通过 `code --install-extension` 或从 VSIX 安装使用, 并写入同一份 `checksums.txt`.

### 主要更新

- **新增防长链静默进度汇报边干边说独立开关与外部同源 Hook 无损备份接管**. 关联 Issue #286 与 PR #300. 在设置页压缩后上下文恢复下方新增独立可选开关, 支持多步静默调用工具时自动轻推简短进度汇报且关闭即一键无损剥离, 同时自动备份接管外部已安装的同源回水脚本与 `GEMINI.md` 标记块, 消除双装冲突.
- **修复精简模式下开启右侧边栏时聊天顶栏按钮两行叠放问题**. 关联 PR #301. 在 `main.js`, `styles.css` 与 `compact-right-pane.js` 完成 JS 与 CSS 双重隔离, 纯精简模式下展开内置浏览器或辅助侧边栏时不再将完整面板头部动作栏并入聊天顶栏.
- **修复 Antigravity 2.41.1 下 Tab 下一句预测输入角色错位变成预测 AI 回答的问题**. 关联 PR #302. 适配 2.41.1 `user-message` 与 `agent-response` 真实聊天 DOM 节点提取, 剔除屏幕阅读器前缀, 思考耗时与底部时间栏噪声, 新增末尾为用户消息时自动弃权及 AI 答复口吻双重硬拦截.
- **修复常驻 `live-host` 旧路由 `404` 未回退主进程 IPC 导致设置页开关偶发卡在未读取置灰的问题**. 关联 PR #302. 补齐桌面端 Electron IPC 优先调用, 失败自动回退与设置页全子页预热读取.

### 致谢

- 感谢 `mylovesaber` 提出 `Issue #286` 并分享 `AGY Harness Hook Tricks` 实践研究 `https://agy-harness-hook-tricks.pages.dev/`.
- Antigravity 界面汉化基于 Antigravity-Chinese-Localization. 感谢 aabbWei 与 antigravity-cn-community 贡献者.

</details>

<details id="v1037-en">
<summary><b>English</b></summary>

### Included Packages

- **Plugin Edition** `antigravity-context-viewer_1.0.37_plugin.zip`. Cross-platform bundle extracting to `context-viewer/` inside `~/.gemini/config/plugins/` and activating from Antigravity Customizations / Plugins.
- **Legacy Auto-Update Compatibility Bundle** `antigravity-context-viewer_1.0.37_native-plugin.zip`. Used for in-app auto-updates from older plugin installs remaining in the `context-meter` folder. For manual downloads, choose `_plugin.zip` above.
- **Standard Edition** `antigravity-context-viewer_1.0.37_<os>_<arch>.zip`. Preserves the standard installation flow.
- **VS Code Extension** `antigravity-context-viewer_1.0.37.vsix`. Installable in Visual Studio Code via `code --install-extension` or Install from VSIX, included in `checksums.txt`.

### Highlights

- **Add Independent Anti-Silence Progress Nudge Toggle and Non-Destructive External Same-Origin Hook Takeover**. Related to Issue #286 and PR #300. Adds an independent optional toggle below Post-Compact Context Rehydration in Settings, gently prompting brief progress updates during long silent multi-step tool chains and cleanly removing all injected pieces when turned off, while automatically backing up and taking over externally installed same-origin rehydrate scripts and `GEMINI.md` marker blocks to eliminate dual-install conflicts.
- **Fix Chat Header Button Two-Row Stacking When Opening the Right Sidebar in Compact Mode**. Related to PR #301. Adds dual JS and CSS isolation across `main.js`, `styles.css`, and `compact-right-pane.js` so expanding the built-in browser or auxiliary sidebar in pure Compact Mode no longer merges full-panel header action bars into the chat top bar.
- **Fix Tab Next-Prompt Prediction Misidentifying Speaker Roles and Predicting AI Replies on Antigravity 2.41.1**. Related to PR #302. Adapts extraction to real 2.41.1 `user-message` and `agent-response` chat DOM nodes, strips screen-reader prefixes, thinking duration, and footer timestamp noise, and adds automatic abstention when the trailing turn is a user message plus dual hard blocking against AI reply phrasing.
- **Fix Stale Persistent `live-host` `404` Routes Failing to Fall Back to Main-Process IPC and Leaving Settings Toggles Disabled**. Related to PR #302. Adds Electron IPC-first invocation on desktop with automatic fallback on failure and pre-warmed state reads across all Settings subpages.

### Credits

- Thanks to `mylovesaber` for filing `Issue #286` and sharing the `AGY Harness Hook Tricks` field guide at `https://agy-harness-hook-tricks.pages.dev/`.
- Antigravity UI localization is based on Antigravity-Chinese-Localization. Thanks to aabbWei and antigravity-cn-community contributors.

</details>
