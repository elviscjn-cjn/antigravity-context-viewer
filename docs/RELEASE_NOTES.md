# v1.0.39

**简体中文** · [English](#v1039-en)

<details open>
<summary><b>简体中文</b></summary>

### 本次提供以下安装包

- **插件版** `antigravity-context-viewer_1.0.39_plugin.zip`. 跨平台通用, 解压后目录名为 `context-viewer`, 放入 `~/.gemini/config/plugins/` 后在 Antigravity 左侧 Customizations / Plugins 中启用即可.
- **旧版自动更新兼容包** `antigravity-context-viewer_1.0.39_native-plugin.zip`. 供留在 `context-meter` 文件夹的旧版插件应用内自动更新使用, 手动下载插件版请优先选择上方的 `_plugin.zip`.
- **标准版** `antigravity-context-viewer_1.0.39_<os>_<arch>.zip`. 保持原有安装与使用方式.
- **VS Code 扩展包** `antigravity-context-viewer_1.0.39.vsix`. 供 Visual Studio Code 通过 `code --install-extension` 或从 VSIX 安装使用, 并写入同一份 `checksums.txt`.

### 主要更新

- **修复 Antigravity 2.41.1 下动态光学背景思考极光光效被顶层 `.agy-shell` 容器遮挡消失的问题**. 关联 Issue #307. 适配 2.41.1 新增 `browser-hole-ancestor` 等深层壳包装结构, 将 `dynamic-bg.js` 中 `resolveChatStageElement` 与 `applyDomSurfaceMarks` 的祖先回溯深度上限从 16 层扩展至 40 层并增加 `.agy-shell` 祖先透明标记兜底与无损卸载清理, 解决第 17 层顶层壳保留不透明底色遮盖底层 WebGL 极光画布的问题.

### 致谢

- 感谢 `RingoCrystal` 在 `Issue #307` 提供详尽的 DevTools 逐层采样数据并精准锁定第 17 层 `.agy-shell` 遮挡根因.
- Antigravity 界面汉化基于 Antigravity-Chinese-Localization. 感谢 aabbWei 与 antigravity-cn-community 贡献者.

</details>

<details id="v1039-en">
<summary><b>English</b></summary>

### Included Packages

- **Plugin Edition** `antigravity-context-viewer_1.0.39_plugin.zip`. Cross-platform bundle extracting to `context-viewer/` inside `~/.gemini/config/plugins/` and activating from Antigravity Customizations / Plugins.
- **Legacy Auto-Update Compatibility Bundle** `antigravity-context-viewer_1.0.39_native-plugin.zip`. Used for in-app auto-updates from older plugin installs remaining in the `context-meter` folder. For manual downloads, choose `_plugin.zip` above.
- **Standard Edition** `antigravity-context-viewer_1.0.39_<os>_<arch>.zip`. Preserves the standard installation flow.
- **VS Code Extension** `antigravity-context-viewer_1.0.39.vsix`. Installable in Visual Studio Code via `code --install-extension` or Install from VSIX, included in `checksums.txt`.

### Highlights

- **Fix Dynamic Optical Background Thinking Aurora Glow Being Occluded by Top-Level `.agy-shell` on Antigravity 2.41.1**. Related to Issue #307. Adapts `dynamic-bg.js` to deeper 2.41.1 host shell wrappers including `browser-hole-ancestor` by extending the ancestor traversal limit in `resolveChatStageElement` and `applyDomSurfaceMarks` from 16 to 40 hops with explicit `.agy-shell` ancestor transparency marking and clean teardown, preventing the 17th-level opaque shell background from covering the underlying WebGL aurora canvas.

### Credits

- Thanks to `RingoCrystal` for providing detailed DevTools layer sampling in `Issue #307` and pinpointing the 17th-level `.agy-shell` occlusion root cause.
- Antigravity UI localization is based on Antigravity-Chinese-Localization. Thanks to aabbWei and antigravity-cn-community contributors.

</details>
