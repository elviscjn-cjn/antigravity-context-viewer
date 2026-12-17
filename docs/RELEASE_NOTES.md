# v1.0.44

**简体中文** · [English](#v1044-en)

<details open>
<summary><b>简体中文</b></summary>

### 本次提供以下安装包

- **插件版** `antigravity-context-viewer_1.0.44_plugin.zip`. 跨平台通用, 解压后目录名为 `context-viewer`, 放入 `~/.gemini/config/plugins/` 后在 Antigravity 左侧 Customizations / Plugins 中启用即可.
- **旧版自动更新兼容包** `antigravity-context-viewer_1.0.44_native-plugin.zip`. 供留在 `context-meter` 文件夹的旧版插件应用内自动更新使用, 手动下载插件版请优先选择上方的 `_plugin.zip`.
- **标准版** `antigravity-context-viewer_1.0.44_<os>_<arch>.zip`. 保持原有安装与使用方式.
- **VS Code 扩展包** `antigravity-context-viewer_1.0.44.vsix`. 供 Visual Studio Code 通过 `code --install-extension` 或从 VSIX 安装使用, 并写入同一份 `checksums.txt`.

### 主要更新

- **按 Glisse 原版光学折射与高刷解析弹簧重构设置页液态玻璃导航栏**. 移植 `0kzh/glisse` 帧率无关的闭式二阶阻尼谐振子解析弹簧与拖拽松手切换机制, 彻底消除拖拽途中同步重排设置分组卡片与每帧读写宽度带来的掉帧卡顿, 在 `60Hz` 至 `500Hz` 屏幕上全程纯 `transform` 合成层满帧运行, 并将轨道与滑块升级为高通透清澈玻璃加同源 SVG `feDisplacementMap` Snell 定律圆角边缘折射水滴凸透镜与物理法线镜面高光环.
- **全局最高优先级强制绑定 Tab 填入预测**. 将预测按键监听提升至顶层 `window` 捕获阶段并清除隐藏 `listbox` 与 `aria-expanded` 带来的假阳性拦截, 只要输入框展示可见预测建议即优先抢占原生 `Tab` 焦点切换并 `0ms` 同步原子写入草稿, 同时补齐 Lexical 失焦 `ClipboardEvent` 粘贴与下一帧复核双保险.
- **修复浅色主题确认弹窗穿透与多处输入框布局及边界溢出问题 `#313`**. 为风险二次确认弹窗拆分独立实心底板变量以消除浅色主题半透明灰底穿透, 统一隔离对话流内联 `ask_question` 交互式问答卡片并修正 `.ag-typing-fx-layer` 相对定位包含块, 同时保护普通对话输入框编辑区与底部工具栏原生垂直间距并施加圆角 `clip-path` 与 `overflow` 严格裁切以杜绝动态背景波浪及星尘粒子越界溢出.

### 致谢

- Antigravity 界面汉化基于 Antigravity-Chinese-Localization. 感谢 aabbWei 与 antigravity-cn-community 贡献者.

</details>

<details id="v1044-en">
<summary><b>English</b></summary>

### Included Packages

- **Plugin Edition** `antigravity-context-viewer_1.0.44_plugin.zip`. Cross-platform bundle extracting to `context-viewer/` inside `~/.gemini/config/plugins/` and activating from Antigravity Customizations / Plugins.
- **Legacy Auto-Update Compatibility Bundle** `antigravity-context-viewer_1.0.44_native-plugin.zip`. Used for in-app auto-updates from older plugin installs remaining in the `context-meter` folder. For manual downloads, choose `_plugin.zip` above.
- **Standard Edition** `antigravity-context-viewer_1.0.44_<os>_<arch>.zip`. Preserves the standard installation flow.
- **VS Code Extension** `antigravity-context-viewer_1.0.44.vsix`. Installable in Visual Studio Code via `code --install-extension` or Install from VSIX, included in `checksums.txt`.

### Highlights

- **Authentic Glisse Liquid Glass Refraction and 500Hz Analytical Spring Tabs**. Ports `0kzh/glisse` closed-form second-order damped harmonic oscillator springs and release-to-commit drag scrubbing to eliminate mid-drag DOM panel reflows and per-frame width mutations for full-refresh compositor motion across `60Hz` to `500Hz` displays, paired with high-translucency glass tracks, same-root SVG `feDisplacementMap` Snell bezel refraction waterdrop lenses, and physical normal specular rim highlights.
- **Top-Priority Window-Capture Tab Prediction Fill**. Elevates `Tab` acceptance to top-level `window` capture priority and removes false-positive hidden `listbox` and `aria-expanded` blocks so visible predictions always preempt native `Tab` focus cycling with `0ms` synchronous draft insertion plus blurred Lexical `ClipboardEvent` paste verification.
- **Light-Theme Confirmation Modal and Composer Boundary Fixes `#313`**. Separates opaque modal surface tokens to fix grey backdrop bleed-through in light theme, isolates inline `ask_question` tool cards across status bar, glow, dynamic background, and prediction controllers while anchoring static FX host containers, and preserves native composer vertical spacing with rounded `clip-path` and `overflow` clipping so waves and particles never bleed outside rounded borders.

### Credits

- Antigravity UI localization is based on Antigravity-Chinese-Localization. Thanks to aabbWei and antigravity-cn-community contributors.

</details>
