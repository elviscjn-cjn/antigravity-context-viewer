# v1.0.16

**简体中文** · [English](#v1016-en)

<details open>
<summary><b>简体中文</b></summary>

### 本次提供以下安装包

- **插件版** `antigravity-context-viewer_1.0.16_plugin.zip`. 跨平台通用，解压后目录名为 `context-viewer`，放入 `~/.gemini/config/plugins/` 后在 Antigravity 左侧 Customizations / Plugins 中启用即可.
- **旧版自动更新兼容包** `antigravity-context-viewer_1.0.16_native-plugin.zip`. 供留在 `context-meter` 文件夹的旧版插件应用内自动更新使用，手动下载插件版请优先选择上方的 `_plugin.zip`.
- **标准版** `antigravity-context-viewer_1.0.16_<os>_<arch>.zip`. 保持原有安装与使用方式.
- **VS Code 扩展包** `antigravity-context-viewer_1.0.16.vsix`. 供 Visual Studio Code 通过 `code --install-extension` 或「从 VSIX 安装」使用，并写入同一份 `checksums.txt`.

### 问题修复

- **修复输入框流光边框盖住插件浮层面板（#233）**. 将输入框流光画布与 CSS 降级层挂载回输入框所在的宿主主容器层叠上下文（`div.relative.z-0`），并将流光层级收敛至高于输入框且低于插件浮层宿主（`z-index: 20`）与右侧原生概览浮层（`z-index: 30`）；容器存在会截断 `fixed` 定位的样式时自动回退至 `document.body` 并保持层级低于插件浮层. 保留原有流光动画效果，不再穿过当前会话用量面板、模型额度看板、状态栏悬停卡片或窄屏概览面板与文件查看器.

### 致谢

- 感谢 @fz999999 报告输入框流光遮挡问题（#233）.
- Antigravity 界面汉化基于 Antigravity-Chinese-Localization. 感谢 aabbWei 与 antigravity-cn-community 贡献者.

</details>

<details id="v1016-en">
<summary><b>English</b></summary>

### Included Packages

- **Plugin Edition** `antigravity-context-viewer_1.0.16_plugin.zip`. Cross-platform bundle extracting to `context-viewer/` inside `~/.gemini/config/plugins/` and activating from Antigravity Customizations / Plugins.
- **Legacy Auto-Update Compatibility Bundle** `antigravity-context-viewer_1.0.16_native-plugin.zip`. Used for in-app auto-updates from older plugin installs remaining in the `context-meter` folder; for manual downloads, choose `_plugin.zip` above.
- **Standard Edition** `antigravity-context-viewer_1.0.16_<os>_<arch>.zip`. Preserves the standard installation flow.
- **VS Code Extension** `antigravity-context-viewer_1.0.16.vsix`. Installable in Visual Studio Code via `code --install-extension` or "Install from VSIX...", included in `checksums.txt`.

### Fixes

- **Fixed composer glow border overlapping plugin overlay panels (#233)**. Mounted the composer glow WebGL canvas and CSS fallback inside the composer's host container stacking context (`div.relative.z-0`) at a layer above the composer and strictly below the plugin overlay host (`z-index: 20`) and native right overview overlay (`z-index: 30`), with a safe fallback to `document.body` when the container traps `fixed` positioning. Preserves the glow animation while preventing it from drawing across the session usage panel, quota board, status bar mini cards, or narrow-screen overview panel and file viewer.

### Credits

- Thanks to @fz999999 for reporting the composer glow stacking issue (#233).
- Antigravity UI localization is based on Antigravity-Chinese-Localization. Thanks to aabbWei and antigravity-cn-community contributors.

</details>
