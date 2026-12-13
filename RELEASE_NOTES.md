# v1.0.23

**简体中文** · [English](#v1023-en)

<details open>
<summary><b>简体中文</b></summary>

### 本次提供以下安装包

- **插件版** `antigravity-context-viewer_1.0.23_plugin.zip`. 跨平台通用, 解压后目录名为 `context-viewer`, 放入 `~/.gemini/config/plugins/` 后在 Antigravity 左侧 Customizations / Plugins 中启用即可.
- **旧版自动更新兼容包** `antigravity-context-viewer_1.0.23_native-plugin.zip`. 供留在 `context-meter` 文件夹的旧版插件应用内自动更新使用, 手动下载插件版请优先选择上方的 `_plugin.zip`.
- **标准版** `antigravity-context-viewer_1.0.23_<os>_<arch>.zip`. 保持原有安装与使用方式.
- **VS Code 扩展包** `antigravity-context-viewer_1.0.23.vsix`. 供 Visual Studio Code 通过 `code --install-extension` 或「从 VSIX 安装」使用, 并写入同一份 `checksums.txt`.

### 问题修复与兼容改进

- **修复 Windows 下 `BaseWindow + WebContentsView` 顶栏空白区无法拖拽与双击最大化窗口的问题 (#266)**. 在 Antigravity `2.35.2+` 及 `2.38 ~ 2.40+` 使用 `BaseWindow` 承载子层 `WebContentsView` 时, 子视图内的 CSS `-webkit-app-region` 无法透传至父窗口的 `WM_NCHITTEST`, 导致顶栏空白区退化为普通客户区. 本次在 Preload 层暴露 `windowDragAction` 与 `windowDragMove` 安全桥接, 在主进程 `resolveTargetWindow` 中新增 `BaseWindow.getAllWindows()` 与 `contentView.children` 递归反查, 并基于主进程 `screen.getCursorScreenPoint()` 与 `BaseWindow.setBounds()` 实现按窗口会话隔离的 DPI 稳定拖拽、最大化窗口拖动超过 `5px` 后按光标水平比例还原吸附、以及双击空白区切换最大化与还原.
- **渲染层空白区安全过滤与按需事件挂载**. 仅在非 macOS 桌面宿主环境中启用顶栏拖拽回退, 严格跳过窗口边缘 `6px` 系统缩放带、右上角窗口控制按钮区、顶栏交互控件、插件胶囊节点及声明 `no-drag` 的子元素. 空闲状态不常驻 `mousemove` 监听, 仅在按下空白区期间通过 `requestAnimationFrame` 合帧上报移动, 松开左键、窗口失焦、页面隐藏或插件暂停销毁时立即释放临时监听器并结束会话, 与原生标题栏拖拽共存互不干扰.

### 致谢

- 感谢 @M-Yi-M 在 `#266` 提供的详尽 Windows `BaseWindow + WebContentsView` 命中测试根因剖析与 IPC 修复方案参考.
- Antigravity 界面汉化基于 Antigravity-Chinese-Localization. 感谢 aabbWei 与 antigravity-cn-community 贡献者.

</details>

<details id="v1023-en">
<summary><b>English</b></summary>

### Included Packages

- **Plugin Edition** `antigravity-context-viewer_1.0.23_plugin.zip`. Cross-platform bundle extracting to `context-viewer/` inside `~/.gemini/config/plugins/` and activating from Antigravity Customizations / Plugins.
- **Legacy Auto-Update Compatibility Bundle** `antigravity-context-viewer_1.0.23_native-plugin.zip`. Used for in-app auto-updates from older plugin installs remaining in the `context-meter` folder. For manual downloads, choose `_plugin.zip` above.
- **Standard Edition** `antigravity-context-viewer_1.0.23_<os>_<arch>.zip`. Preserves the standard installation flow.
- **VS Code Extension** `antigravity-context-viewer_1.0.23.vsix`. Installable in Visual Studio Code via `code --install-extension` or "Install from VSIX...", included in `checksums.txt`.

### Fixes & Compatibility

- **Fixed unable-to-drag and double-click maximize on Windows `BaseWindow + WebContentsView` titlebars (#266)**. On Antigravity `2.35.2+` and `2.38 ~ 2.40+` windows hosted inside a `BaseWindow` with child `WebContentsView` layers, CSS `-webkit-app-region` does not propagate to the parent window `WM_NCHITTEST`, causing blank titlebar areas to fall back to `HTCLIENT`. Added `windowDragAction` and `windowDragMove` preload IPC bridges, extended main-process `resolveTargetWindow` with recursive `BaseWindow.getAllWindows()` and `contentView.children` lookup, and implemented per-window DPI-safe dragging via `screen.getCursorScreenPoint()` and `BaseWindow.setBounds()`, including `5px` threshold unmaximize with cursor-proportional anchor snap and double-click maximize toggle.
- **Safe blank-area hit filtering and on-demand listener lifecycle in renderer**. Enabled only on non-macOS desktop hosts while excluding the `6px` window resize edges, top-right window control buttons, interactive titlebar elements, plugin capsules, and `no-drag` descendants. No idle `mousemove` listener is attached. Temporary listeners attach only while dragging with `requestAnimationFrame` coalescing and tear down immediately on mouse release, window blur, page hide, plugin suspension, or dispose, staying non-intrusive when native titlebar dragging already works.

### Credits

- Thanks to @M-Yi-M for the thorough Windows `BaseWindow + WebContentsView` hit-testing root-cause analysis and IPC design reference in `#266`.
- Antigravity UI localization is based on Antigravity-Chinese-Localization. Thanks to aabbWei and antigravity-cn-community contributors.

</details>
