# v1.0.48

**简体中文** · [English](#v1048-en)

<details open>
<summary><b>简体中文</b></summary>

### 本次提供以下安装包

- **插件版** `antigravity-context-viewer_1.0.48_plugin.zip`. 跨平台通用, 解压后目录名为 `context-viewer`, 放入 `~/.gemini/config/plugins/` 后在 Antigravity 左侧 Customizations / Plugins 中启用即可.
- **旧版自动更新兼容包** `antigravity-context-viewer_1.0.48_native-plugin.zip`. 供留在 `context-meter` 文件夹的旧版插件应用内自动更新使用, 手动下载插件版请优先选择上方的 `_plugin.zip`.
- **标准版** `antigravity-context-viewer_1.0.48_<os>_<arch>.zip`. 保持原有安装与使用方式.
- **VS Code 扩展包** `antigravity-context-viewer_1.0.48.vsix`. 供 Visual Studio Code 通过 `code --install-extension` 或从 VSIX 安装使用, 并写入同一份 `checksums.txt`.

### 主要更新

- **全插件字体族与字重全面改细对齐原生客户端规范**. 移除全部渲染模块中硬编码的自定义覆盖字体栈与强制灰度抗锯齿声明, 统一动态继承宿主客户端原生的 `Google Sans Flex` 字体栈与 `350` 基础字重, 并将设置页标签栏、分段胶囊、设置行标题、顶栏胶囊、悬浮面板、右侧栏与完整工作台等全部界面的粗体字重全面收敛至 `350` 至 `500` 纤细阶梯, 彻底消除 Windows 下的粗黑笔画粘连与突兀感.
- **新增设置左栏 Context Viewer 官方简笔画风格双叠卡品牌图标**. 在原生设置弹窗左栏 `Context Viewer` 项左侧新增 `16x16`、`1.5` 细线宽的双叠圆角卡加分段胶囊条品牌简笔画 `SVG` 图标, 并为同列插件左栏导航项补齐同规格简笔画图标、原生 `6px` 间距与深浅色未选中至选中态色彩过渡, 实现与上方官方导航列零像素偏差对齐.

### 致谢

- Antigravity 界面汉化基于 Antigravity-Chinese-Localization. 感谢 aabbWei 与 antigravity-cn-community 贡献者.

</details>

<details id="v1048-en">
<summary><b>English</b></summary>

### Included Packages

- **Plugin Edition** `antigravity-context-viewer_1.0.48_plugin.zip`. Cross-platform bundle extracting to `context-viewer/` inside `~/.gemini/config/plugins/` and activating from Antigravity Customizations / Plugins.
- **Legacy Auto-Update Compatibility Bundle** `antigravity-context-viewer_1.0.48_native-plugin.zip`. Used for in-app auto-updates from older plugin installs remaining in the `context-meter` folder. For manual downloads, choose `_plugin.zip` above.
- **Standard Edition** `antigravity-context-viewer_1.0.48_<os>_<arch>.zip`. Preserves the standard installation flow.
- **VS Code Extension** `antigravity-context-viewer_1.0.48.vsix`. Installable in Visual Studio Code via `code --install-extension` or Install from VSIX, included in `checksums.txt`.

### Highlights

- **Aligned Full-Plugin Thin Typography with the Native Antigravity Client**. Removes hardcoded custom font-family overrides and forced grayscale font-smoothing across all `35` renderer modules, dynamically inheriting the host `Google Sans Flex` font stack and `350` base weight while recalibrating tabs, segmented pills, setting rows, topbar badges, popovers, sidebars, and studio views to a clean `350` to `500` weight hierarchy with zero heavy bold clumping on Windows.
- **Added Native Line-Art Context Viewer Brand Logo in Settings Sidebar**. Introduces a `16x16` `1.5` stroke-width dual-card line-art brand `SVG` icon to the left of `Context Viewer` in the host Settings sidebar alongside matching line-art icons, native `6px` column gap, and muted-to-foreground theme transitions across sibling plugin navigation entries for zero-pixel column alignment with official items.

### Credits

- Antigravity UI localization is based on Antigravity-Chinese-Localization. Thanks to aabbWei and antigravity-cn-community contributors.

</details>
