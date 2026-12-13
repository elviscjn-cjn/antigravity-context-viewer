# v1.0.22

**简体中文** · [English](#v1022-en)

<details open>
<summary><b>简体中文</b></summary>

### 本次提供以下安装包

- **插件版** `antigravity-context-viewer_1.0.22_plugin.zip`. 跨平台通用, 解压后目录名为 `context-viewer`, 放入 `~/.gemini/config/plugins/` 后在 Antigravity 左侧 Customizations / Plugins 中启用即可.
- **旧版自动更新兼容包** `antigravity-context-viewer_1.0.22_native-plugin.zip`. 供留在 `context-meter` 文件夹的旧版插件应用内自动更新使用, 手动下载插件版请优先选择上方的 `_plugin.zip`.
- **标准版** `antigravity-context-viewer_1.0.22_<os>_<arch>.zip`. 保持原有安装与使用方式.
- **VS Code 扩展包** `antigravity-context-viewer_1.0.22.vsix`. 供 Visual Studio Code 通过 `code --install-extension` 或「从 VSIX 安装」使用, 并写入同一份 `checksums.txt`.

### 新功能与体验改进

- **开场固定底座税 (`Harness Ballast Ratio`) 占比微标与常驻项拆解**. 在精简面板上下文拆解区与完整会话面板来源构成区新增开场固定底座税 (`System Prompt` + `Tool Declarations` + `Rules / Memory / Skills`) 占当前请求上下文窗口的比例计算 (`computeHarnessBallastRatio`). 当常驻底座占比达到 `35%` 或 `50%` 以上时自动展示温和提示与分级琥珀色预警微标, 悬停可查看前三大常驻底座分项 Token 体量及精简未用 MCP 工具或规则文件的可执行建议, 占比低于 `35%` 时保持静默不打扰, 完整覆盖全部 21 种界面语言.
- **全账本写缓存 (`cacheWriteTokens`) 聚合恒等式闭环与中途写缓存倍增微标**. 补齐历史账本扫描、多范围视图 (`scopedTotals`)、分模型统计 (`modelStats`)、子代理统计 (`subagentStats`) 与完整会话面板 Token 费用卡片中的 `cacheWriteTokens` 字段聚合, 使 `totalTokens = freshInputTokens + cacheReadTokens + cacheWriteTokens + outputTokens + thoughtTokens` 在所有统计口径下严格闭合且零双计. 当单次中途重热写缓存体量超过 `50k` Tokens 且高于新输入均值时自动标记中途写缓存倍增提示 (`midSessionCacheRewrite`), 帮助直观识别断缓存引发的计费开销, 覆盖全部 21 种界面语言.

### 性能优化与问题修复

- **修复内置 PDF 查看器浏览高文本密度文档时的主线程卡死与内存暴涨 (#265)**. 定位并消除插件注入宿主 Light DOM (`document.head`) 样式表中的全部 `:has(...)` 选择器, 改用挂载期同步维护的 $O(1)$ 显式状态属性与 `:focus-within` 标准伪类, 解决宿主内置 PDF.js `TextLayer` 渲染上万个逐词 `<span>` 期间循环调用挂载在 `document.body` 上的 `<canvas class="hiddenCanvasElement">` `ctx.measureText()` 时触发 Blink 全树二次方 `Document::UpdateStyleAndLayoutTree` (`O(N^2)` 样式重算) 导致渲染进程持续数十秒满核卡死的问题. 同步在渲染器全部 `MutationObserver` 与界面汉化运行时 (`i18n-runtime.js`) 中对 PDF 查看器容器 (`.textLayer`、`.pdf-viewport`、`.annotationLayer`、`.page-container`、`pdf-text-layer`) 建立一级短路豁免及大容器 `textContent` 读取护栏, 既避免论文英文正文被词典误译或二次方拼接分配内存, 又使 10 页高密度学术 PDF (`21,700` 个 `<span>`) 实测渲染耗时从卡死超时恢复至原生同级的 `440ms ~ 620ms` 区间并保持满帧滚动.

### 致谢

- 感谢 @RingoCrystal 提供详尽的内置 PDF 查看器高文本密度文档渲染卡顿、模块排除对照及 Chromium 渲染进程 CPU / 内存剖析数据 (`#265`).
- Antigravity 界面汉化基于 Antigravity-Chinese-Localization. 感谢 aabbWei 与 antigravity-cn-community 贡献者.

</details>

<details id="v1022-en">
<summary><b>English</b></summary>

### Included Packages

- **Plugin Edition** `antigravity-context-viewer_1.0.22_plugin.zip`. Cross-platform bundle extracting to `context-viewer/` inside `~/.gemini/config/plugins/` and activating from Antigravity Customizations / Plugins.
- **Legacy Auto-Update Compatibility Bundle** `antigravity-context-viewer_1.0.22_native-plugin.zip`. Used for in-app auto-updates from older plugin installs remaining in the `context-meter` folder; for manual downloads, choose `_plugin.zip` above.
- **Standard Edition** `antigravity-context-viewer_1.0.22_<os>_<arch>.zip`. Preserves the standard installation flow.
- **VS Code Extension** `antigravity-context-viewer_1.0.22.vsix`. Installable in Visual Studio Code via `code --install-extension` or "Install from VSIX...", included in `checksums.txt`.

### New Features & UX Improvements

- **Harness Ballast Ratio badge and Top-3 resident breakdown**. Added `computeHarnessBallastRatio` to measure the share of fixed resident harness overhead (`System Prompt` + `Tool Declarations` + `Rules / Memory / Skills`) within the active context window across both the compact breakdown view and the Full Session Panel sources card. Quietly surfaces informational (`>= 35%`) or amber warning (`>= 50%`) badges with a hover breakdown of the top 3 resident components and actionable tips for trimming unused MCP servers or global rules while remaining hidden below `35%`, localized across all 21 UI languages.
- **End-to-end `cacheWriteTokens` ledger identity closure and mid-session cache rewrite alert**. Propagated `cacheWriteTokens` across transcript ledger aggregation, `scopedTotals`, per-model stats (`modelStats`), per-agent stats (`subagentStats`), and Full Session Panel token/cost cards so `totalTokens = freshInputTokens + cacheReadTokens + cacheWriteTokens + outputTokens + thoughtTokens` closes deterministically across every view without double-counting. Added a `midSessionCacheRewrite` indicator when mid-session cache re-warming writes exceed `50k` tokens above normal fresh-input baselines, localized across all 21 UI languages.

### Performance & Fixes

- **Eliminated built-in PDF viewer main-thread freeze and memory spike on dense text PDFs (#265)**. Removed all `:has(...)` selectors from stylesheets injected into the host Light DOM (`document.head`), replacing them with $O(1)$ explicitly synchronized `data-*` state attributes and standard `:focus-within` pseudo-classes. This prevents Blink from triggering quadratic full-document `UpdateStyleAndLayoutTree` recalculations (`O(N^2)`) on every `ctx.measureText()` call against PDF.js's body-attached `<canvas class="hiddenCanvasElement">` while appending tens of thousands of word-level `.textLayer span` elements. Also added $O(1)$ target-level `MutationObserver` short-circuits and `childElementCount` `textContent` guards for PDF viewer containers (`.textLayer`, `.pdf-viewport`, `.annotationLayer`, `.page-container`, `pdf-text-layer`) across the renderer and `i18n-runtime.js`, preventing paper text mistranslation and memory churn while bringing 10-page dense PDF (`21,700` spans) render times back down to native parity (`440ms ~ 620ms`) at 60fps.

### Credits

- Thanks to @RingoCrystal for the thorough reproduction report, module isolation matrix, and `CrRendererMain` CPU/memory telemetry on built-in PDF viewer stalls (`#265`).
- Antigravity UI localization is based on Antigravity-Chinese-Localization. Thanks to aabbWei and antigravity-cn-community contributors.

</details>
