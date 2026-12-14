# v1.0.26

**简体中文** · [English](#v1026-en)

<details open>
<summary><b>简体中文</b></summary>

### 本次提供以下安装包

- **插件版** `antigravity-context-viewer_1.0.26_plugin.zip`. 跨平台通用, 解压后目录名为 `context-viewer`, 放入 `~/.gemini/config/plugins/` 后在 Antigravity 左侧 Customizations / Plugins 中启用即可.
- **旧版自动更新兼容包** `antigravity-context-viewer_1.0.26_native-plugin.zip`. 供留在 `context-meter` 文件夹的旧版插件应用内自动更新使用, 手动下载插件版请优先选择上方的 `_plugin.zip`.
- **标准版** `antigravity-context-viewer_1.0.26_<os>_<arch>.zip`. 保持原有安装与使用方式.
- **VS Code 扩展包** `antigravity-context-viewer_1.0.26.vsix`. 供 Visual Studio Code 通过 `code --install-extension` 或从 VSIX 安装使用, 并写入同一份 `checksums.txt`.

### 主要更新

- **自主研发三界面 UI/UX 重构**. 全新设计会话内检视工作台 `Context Anatomy` 上下文解剖与 `Turn Stream` 请求流谱, 将初始上下文、技能与规则原文、单步请求输入输出和缓存断点拆解展示. 重构跨会话上下文汇总大盘与 12 卡完整上下文面板布局, 调整 `Tokens & Cost` 卡片高度确保 `Thinking` 明细完整展示, 同步统一设置页 `会话内检视视图` 与 21 种语言词典文案.
- **适配 Antigravity `2.40.0` 与实用修复 (#271)**. 支持 Antigravity `2.40.0` 原生插件本地回环互认、侧栏手动配额刷新同步至主窗、空会话场景顶栏模式切换按钮兜底以及每日用量胶囊点击固定展示.
- **21 国语言高清宣传图与 README 体系升级**. 全新实拍并生成全部 21 种语言的 `21 x 8 = 168` 张高清 WebP 宣传图, 同步升级根目录 `README.md` 与 `docs/readme/` 下全部 20 份多语言说明文档为统一功能导览与速查版式.

### 致谢

- 感谢 @xiaosus001 对 `PR #271` 及相关体验改进的贡献与反馈.
- Antigravity 界面汉化基于 Antigravity-Chinese-Localization. 感谢 aabbWei 与 antigravity-cn-community 贡献者.

</details>

<details id="v1026-en">
<summary><b>English</b></summary>

### Included Packages

- **Plugin Edition** `antigravity-context-viewer_1.0.26_plugin.zip`. Cross-platform bundle extracting to `context-viewer/` inside `~/.gemini/config/plugins/` and activating from Antigravity Customizations / Plugins.
- **Legacy Auto-Update Compatibility Bundle** `antigravity-context-viewer_1.0.26_native-plugin.zip`. Used for in-app auto-updates from older plugin installs remaining in the `context-meter` folder. For manual downloads, choose `_plugin.zip` above.
- **Standard Edition** `antigravity-context-viewer_1.0.26_<os>_<arch>.zip`. Preserves the standard installation flow.
- **VS Code Extension** `antigravity-context-viewer_1.0.26.vsix`. Installable in Visual Studio Code via `code --install-extension` or Install from VSIX, included in `checksums.txt`.

### Highlights

- **Original three-surface UI/UX redesign**. Introduces the newly designed in-session inspection views (`Context Anatomy` and `Turn Stream`) to separate opening context, skill/rule source text, per-step inputs, and cache breaks. Refreshes the cross-session Context Summary dashboard and the 12-card Full Studio layout, expands `Tokens & Cost` card height so the `Thinking` row renders without clipping, and aligns settings labels (`In-session telemetry views`) across all 21 UI languages.
- **Antigravity `2.40.0` compatibility and fixes (#271)**. Adapts native-plugin loopback origin handshake for Antigravity `2.40.0`, forwards manual sidebar quota refreshes to the main window, adds an empty-session toolbar fallback for the overview mode toggle, and pins the daily usage pill popover on click.
- **21-language WebP promo visuals and README refresh**. Generates `21 x 8 = 168` localized WebP feature posters across all 21 UI languages and upgrades `README.md` plus all 20 localized guides under `docs/readme/` to the unified feature-tour and quick-reference layout.

### Credits

- Thanks to @xiaosus001 for contributing `PR #271` and related improvements.
- Antigravity UI localization is based on Antigravity-Chinese-Localization. Thanks to aabbWei and antigravity-cn-community contributors.

</details>
