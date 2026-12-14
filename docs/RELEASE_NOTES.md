# v1.0.30

**简体中文** · [English](#v1030-en)

<details open>
<summary><b>简体中文</b></summary>

### 本次提供以下安装包

- **插件版** `antigravity-context-viewer_1.0.30_plugin.zip`. 跨平台通用, 解压后目录名为 `context-viewer`, 放入 `~/.gemini/config/plugins/` 后在 Antigravity 左侧 Customizations / Plugins 中启用即可.
- **旧版自动更新兼容包** `antigravity-context-viewer_1.0.30_native-plugin.zip`. 供留在 `context-meter` 文件夹的旧版插件应用内自动更新使用, 手动下载插件版请优先选择上方的 `_plugin.zip`.
- **标准版** `antigravity-context-viewer_1.0.30_<os>_<arch>.zip`. 保持原有安装与使用方式.
- **VS Code 扩展包** `antigravity-context-viewer_1.0.30.vsix`. 供 Visual Studio Code 通过 `code --install-extension` 或从 VSIX 安装使用, 并写入同一份 `checksums.txt`.

### 主要更新

- **彻底修复速度对比页面分段按钮滑块宽度溢出覆盖相邻控件 `#279`**. 移除了 `.ag-spd-seg-indicator` 旧版 `width: 1px` 叠加 `scaleX(width)` 导致边框与圆角横向拉伸 2 至 3 倍的问题, 改为显式 `box-sizing: border-box` 像素宽高加 `translate3d` 定位, 并为 `.ag-spd-seg` 补充 `box-sizing: border-box` 与 `overflow: hidden` 边界保护. 同步补齐展开深入分析实验室, 切换世代跃迁哑铃 `1v1` 与 `1vN 全池倍率发散`, 切换语言主题及 `ResizeObserver` 尺寸变化时的滑块几何重算, 同时为设置页 `.ag-ns-seg-indicator` 加固 `border-box` 防护.
- **新增真实无头 Chromium 浅色与深色双主题几何回归测试**. 新增 `tests/meter-issue279-speed-segmented-indicator-geometry.test.js`, 在真实 Chromium 渲染环境中通过 `getBoundingClientRect` 逐项验证顶部速率与统计分段, 世代跃迁哑铃 `1v1` 与 `1vN 全池倍率发散` 滑块与激活按钮误差在 `1.5px` 以内, 零越界父容器且零覆盖右侧锚点基准控件.

### 致谢

- 感谢 `@TimeseekerKK` 反馈 `#279` 并提供清晰的 Windows 浅色主题复现路径与界面截图.
- Antigravity 界面汉化基于 Antigravity-Chinese-Localization. 感谢 aabbWei 与 antigravity-cn-community 贡献者.

</details>

<details id="v1030-en">
<summary><b>English</b></summary>

### Included Packages

- **Plugin Edition** `antigravity-context-viewer_1.0.30_plugin.zip`. Cross-platform bundle extracting to `context-viewer/` inside `~/.gemini/config/plugins/` and activating from Antigravity Customizations / Plugins.
- **Legacy Auto-Update Compatibility Bundle** `antigravity-context-viewer_1.0.30_native-plugin.zip`. Used for in-app auto-updates from older plugin installs remaining in the `context-meter` folder. For manual downloads, choose `_plugin.zip` above.
- **Standard Edition** `antigravity-context-viewer_1.0.30_<os>_<arch>.zip`. Preserves the standard installation flow.
- **VS Code Extension** `antigravity-context-viewer_1.0.30.vsix`. Installable in Visual Studio Code via `code --install-extension` or Install from VSIX, included in `checksums.txt`.

### Highlights

- **Fix segmented control indicator width overflow covering adjacent controls in Model Speed Compare `#279`**. Replaces the legacy `width: 1px` plus `scaleX(width)` transform on `.ag-spd-seg-indicator` that stretched bordered indicators by 2x to 3x and distorted border radius, switching to explicit `box-sizing: border-box` pixel width and height with `translate3d` positioning plus `box-sizing: border-box` and `overflow: hidden` bounds on `.ag-spd-seg`. Ensures indicator geometry resyncs when expanding Deep Dive Lab, switching Generation Leap Dumbbell `1v1` and `1vN` modes, changing language or theme, or resizing via `ResizeObserver`, and hardens `.ag-ns-seg-indicator` with `border-box`.
- **Add headless Chromium light and dark geometry regression tests**. Adds `tests/meter-issue279-speed-segmented-indicator-geometry.test.js` asserting real `getBoundingClientRect` alignment within `1.5px`, zero parent overflow, zero overlap against the adjacent Anchor Baseline control, and unit `matrix.a` scale across light and dark themes.

### Credits

- Thanks to `@TimeseekerKK` for reporting `#279` with clear Windows light-theme reproduction steps and screenshots.
- Antigravity UI localization is based on Antigravity-Chinese-Localization. Thanks to aabbWei and antigravity-cn-community contributors.

</details>
