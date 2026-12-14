# v1.0.25

**简体中文** · [English](#v1025-en)

<details open>
<summary><b>简体中文</b></summary>

### 本次提供以下安装包

- **插件版** `antigravity-context-viewer_1.0.25_plugin.zip`. 跨平台通用, 解压后目录名为 `context-viewer`, 放入 `~/.gemini/config/plugins/` 后在 Antigravity 左侧 Customizations / Plugins 中启用即可.
- **旧版自动更新兼容包** `antigravity-context-viewer_1.0.25_native-plugin.zip`. 供留在 `context-meter` 文件夹的旧版插件应用内自动更新使用, 手动下载插件版请优先选择上方的 `_plugin.zip`.
- **标准版** `antigravity-context-viewer_1.0.25_<os>_<arch>.zip`. 保持原有安装与使用方式.
- **VS Code 扩展包** `antigravity-context-viewer_1.0.25.vsix`. 供 Visual Studio Code 通过 `code --install-extension` 或「从 VSIX 安装」使用, 并写入同一份 `checksums.txt`.

### 问题修复

- **修复上下文汇总页「近 7 天用量」柱状图底部悬空、与纵坐标 `0` 基线未对齐的问题 (#269)**. 清理 `.ag-ci-usage-cols` 与 `.ag-ci-usage-bars` 上残留混挂的旧版固定高度类名 `.ag-ci-range-bars` 与 `.ag-ci-range-pair`, 解除高卡片拉伸场景下绝对定位容器被旧规则 `height: 136px` 锁死在画布上方导致的柱体悬空与刻度错位. 显式补齐绘图画布、柱列容器与双柱包裹层的 `width: 100%`、`height: 100%` 与 `box-sizing: border-box` 约束, 并将 `100%` 顶线对齐画布顶边 `top: 0`, 使 7 天双柱底部与 `0` 基线和左右纵坐标 `0` 刻度齐平, 全量程柱高与左右纵坐标刻度严格对应.

### 致谢

- 感谢 @Frank-Joe-99 在 `#269` 反馈上下文汇总页近 7 天用量柱状图底部与纵坐标未对齐问题并附上清晰截图.
- Antigravity 界面汉化基于 Antigravity-Chinese-Localization. 感谢 aabbWei 与 antigravity-cn-community 贡献者.

</details>

<details id="v1025-en">
<summary><b>English</b></summary>

### Included Packages

- **Plugin Edition** `antigravity-context-viewer_1.0.25_plugin.zip`. Cross-platform bundle extracting to `context-viewer/` inside `~/.gemini/config/plugins/` and activating from Antigravity Customizations / Plugins.
- **Legacy Auto-Update Compatibility Bundle** `antigravity-context-viewer_1.0.25_native-plugin.zip`. Used for in-app auto-updates from older plugin installs remaining in the `context-meter` folder. For manual downloads, choose `_plugin.zip` above.
- **Standard Edition** `antigravity-context-viewer_1.0.25_<os>_<arch>.zip`. Preserves the standard installation flow.
- **VS Code Extension** `antigravity-context-viewer_1.0.25.vsix`. Installable in Visual Studio Code via `code --install-extension` or "Install from VSIX...", included in `checksums.txt`.

### Fixes

- **Fixed misaligned bars floating above the `0` baseline in the Context Insights "Last 7 Days Usage" chart (#269)**. Removed legacy `.ag-ci-range-bars` and `.ag-ci-range-pair` class assignments and fixed-height `136px` rules that over-constrained the absolutely positioned `.ag-ci-usage-cols` container when the overview card stretched taller. Added explicit `width: 100%`, `height: 100%`, and `box-sizing: border-box` rules to the plot canvas, column track, and bar pair containers, and aligned the `100%` top gridline to `top: 0` so all bar bottoms sit flush on the `0` baseline and align accurately with both Y-axis tick scales.

### Credits

- Thanks to @Frank-Joe-99 for reporting the Last 7 Days Usage chart baseline misalignment with clear screenshots in `#269`.
- Antigravity UI localization is based on Antigravity-Chinese-Localization. Thanks to aabbWei and antigravity-cn-community contributors.

</details>
