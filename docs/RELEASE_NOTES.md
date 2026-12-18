# v1.0.47

**简体中文** · [English](#v1047-en)

<details open>
<summary><b>简体中文</b></summary>

### 本次提供以下安装包

- **插件版** `antigravity-context-viewer_1.0.47_plugin.zip`. 跨平台通用, 解压后目录名为 `context-viewer`, 放入 `~/.gemini/config/plugins/` 后在 Antigravity 左侧 Customizations / Plugins 中启用即可.
- **旧版自动更新兼容包** `antigravity-context-viewer_1.0.47_native-plugin.zip`. 供留在 `context-meter` 文件夹的旧版插件应用内自动更新使用, 手动下载插件版请优先选择上方的 `_plugin.zip`.
- **标准版** `antigravity-context-viewer_1.0.47_<os>_<arch>.zip`. 保持原有安装与使用方式.
- **VS Code 扩展包** `antigravity-context-viewer_1.0.47.vsix`. 供 Visual Studio Code 通过 `code --install-extension` 或从 VSIX 安装使用, 并写入同一份 `checksums.txt`.

### 主要更新

- **彻底移除 Liquid Glass 标签栏与分段胶囊竖条纹栅格并统一纯白纯黑透明底景**. 从渲染器样式源码中彻底删除遗留的 `--ag-ns-glass-track-texture` 变量与 `repeating-linear-gradient` `6px` 竖条纹栅格, 将浅色与深色模式下的底槽、静止滑块与滑动凸透镜统一设为零不透明度全透明填充, 使浅色模式直接透出纯白 `#FFFFFF` 页面底色且深色模式直接透出纯黑 `#181818` 页面底色, 仅保留精细物理法线折射亮边与自然悬浮投影.
- **新增无竖条纹栅格与纯透明底景自动化防回退断言**. 在液态玻璃回归测试套件中补充源码级与计算样式双重门禁断言, 永久拦截任何竖条纹渐变纹理或灰底雾化填充回退.

### 致谢

- Antigravity 界面汉化基于 Antigravity-Chinese-Localization. 感谢 aabbWei 与 antigravity-cn-community 贡献者.

</details>

<details id="v1047-en">
<summary><b>English</b></summary>

### Included Packages

- **Plugin Edition** `antigravity-context-viewer_1.0.47_plugin.zip`. Cross-platform bundle extracting to `context-viewer/` inside `~/.gemini/config/plugins/` and activating from Antigravity Customizations / Plugins.
- **Legacy Auto-Update Compatibility Bundle** `antigravity-context-viewer_1.0.47_native-plugin.zip`. Used for in-app auto-updates from older plugin installs remaining in the `context-meter` folder. For manual downloads, choose `_plugin.zip` above.
- **Standard Edition** `antigravity-context-viewer_1.0.47_<os>_<arch>.zip`. Preserves the standard installation flow.
- **VS Code Extension** `antigravity-context-viewer_1.0.47.vsix`. Installable in Visual Studio Code via `code --install-extension` or Install from VSIX, included in `checksums.txt`.

### Highlights

- **Removed All Vertical Grid Stripes from Liquid Glass Tabs and Pills for Pure White and Pure Black Transparent Backdrops**. Completely deletes the legacy `--ag-ns-glass-track-texture` token and `6px` `repeating-linear-gradient` vertical stripe grid from the renderer stylesheet, unifying track, resting pill, and sliding convex lens backgrounds to zero-fill full transparency across both light and dark themes so light mode reveals the pure white `#FFFFFF` surface and dark mode reveals the pure black `#181818` host canvas framed solely by specular Fresnel rims and soft floating elevation.
- **Added Zero-Stripe and Pure-Backdrop Regression Guards**. Extends the Liquid Glass test suite with source and computed-style assertions blocking any reintroduction of repeating stripe textures or tinted track fills.

### Credits

- Antigravity UI localization is based on Antigravity-Chinese-Localization. Thanks to aabbWei and antigravity-cn-community contributors.

</details>
