# v1.0.34

**简体中文** · [English](#v1034-en)

<details open>
<summary><b>简体中文</b></summary>

### 本次提供以下安装包

- **插件版** `antigravity-context-viewer_1.0.34_plugin.zip`. 跨平台通用, 解压后目录名为 `context-viewer`, 放入 `~/.gemini/config/plugins/` 后在 Antigravity 左侧 Customizations / Plugins 中启用即可.
- **旧版自动更新兼容包** `antigravity-context-viewer_1.0.34_native-plugin.zip`. 供留在 `context-meter` 文件夹的旧版插件应用内自动更新使用, 手动下载插件版请优先选择上方的 `_plugin.zip`.
- **标准版** `antigravity-context-viewer_1.0.34_<os>_<arch>.zip`. 保持原有安装与使用方式.
- **VS Code 扩展包** `antigravity-context-viewer_1.0.34.vsix`. 供 Visual Studio Code 通过 `code --install-extension` 或从 VSIX 安装使用, 并写入同一份 `checksums.txt`.

### 主要更新

- **首日完整适配 Antigravity 2.41.1 客户端与全新 Gate 3B 上下文解锁架构**. 适配 2.41.1 新拆分的 `config.applyCheckpointExperimentOverride` 子函数与翻转后的 `jz` 分支极性, 在 x86-64 上等长替换为 `jmp` 无条件跳转并在 arm64 上同步支持 `cbz` 与 `tbz` 转为 `b` 跳转, 同步更新 Node 引擎与 Python 脚本, 完整保留动态透传, 固定上限, 默认模式互切与字节级无损还原.
- **全新重塑「模型横向比较」一体式舞台与 8 大实战对比基准**. 全面升级综合实测总榜, 速度 × 首字, 速度 × 成本, 任务耗时竞速实时动画与可拖拽长度滑块, Agent 多步会话, 思考与缓存, 1v1 胜率擂台, 长上下文与 SLA 8 大维度. 新增自定义模型组合预设, 散点画布实现零文字重叠并配备底部颜色图例, 同时修复顶部时间区间双端滑块零回弹并支持轨道点击快速跳转.
- **精简模式原地零闪烁交互与原生上下文浮层精雕**. 精简模式进度条与分类行改为原地增量更新实现零闪烁点按高亮, 模式感知一键呼出右侧原生概览彻底消灭 `右侧面板内容加载失败` 报错框. 原生上下文浮层去除多余垂直滚动条一次性完整直出, 顶部同行齐平 `24x24` 侧边栏小图标并紧贴官方 `用量` 原生风格, 同时彻底隔离并自动收起精简模式跨会话右侧纯黑空壳侧边栏.
- **外部模型配置体验与全局微交互全面打磨**. 外部模型设置置顶并提供常驻快捷入口, 支持 `language_server` 零冷却计划内热重启与选模型菜单即时刷新, 新增一键移除所有模型与 DeepSeek `1214` 官方模型映射. 全局应用按钮本体升级 `✓ 已应用` 状态机, 恢复左上角三段式明暗主题切换, 并为全插件布尔开关统一注入 `180ms` 顺滑阻尼动效.
- **彻底根治 Issue #287 客户端静止高磁盘 IO 与孤儿临时文件**. 修复 Antigravity 静止状态下后台持续高频率写入磁盘的问题, 根治 Windows 下 `EPERM rename` 死循环并在启动与落盘阶段自动清扫历史遗留的孤儿 `.tmp` 文件.
- **macOS 单 App 一体化副本, Intel Mac 支持与局域网代理自动回退**. 合并 PR #288 新增 macOS 单 App 一体化副本打包模式与 Intel Mac `Mach-O x86-64` 上下文解锁及内核增强支持. 合并 PR #289 在 macOS 15+ 与 26 局域网代理被本地网络策略拦截时自动回退 `electron.net` 转发并剥离已解压编码头.

### 致谢

- 感谢 AizawaHikaru233 贡献 macOS 单 App 副本, Intel Mac 支持与局域网代理 `electron.net` 自动回退 PR #288 与 PR #289.
- 感谢 fly19260817 反馈并协助定位 Issue #287 客户端静止磁盘高 IO 问题.
- Antigravity 界面汉化基于 Antigravity-Chinese-Localization. 感谢 aabbWei 与 antigravity-cn-community 贡献者.

</details>

<details id="v1034-en">
<summary><b>English</b></summary>

### Included Packages

- **Plugin Edition** `antigravity-context-viewer_1.0.34_plugin.zip`. Cross-platform bundle extracting to `context-viewer/` inside `~/.gemini/config/plugins/` and activating from Antigravity Customizations / Plugins.
- **Legacy Auto-Update Compatibility Bundle** `antigravity-context-viewer_1.0.34_native-plugin.zip`. Used for in-app auto-updates from older plugin installs remaining in the `context-meter` folder. For manual downloads, choose `_plugin.zip` above.
- **Standard Edition** `antigravity-context-viewer_1.0.34_<os>_<arch>.zip`. Preserves the standard installation flow.
- **VS Code Extension** `antigravity-context-viewer_1.0.34.vsix`. Installable in Visual Studio Code via `code --install-extension` or Install from VSIX, included in `checksums.txt`.

### Highlights

- **Day-one full support for Antigravity 2.41.1 and the updated Gate 3B context unlock architecture**. Adapts to the extracted `config.applyCheckpointExperimentOverride` function and inverted `jz` branch polarity by patching `jz` to equal-length `jmp` on x86-64 and `cbz` or `tbz` to `b` on arm64 across both the Node engine and Python tool while preserving dynamic, fixed, default switching and byte-exact restoration.
- **Overhauled unified Model Comparison stage with 8 practical benchmark views**. Rebuilds Overall Leaderboard, Speed vs TTFT, Speed vs Cost, live animated Task Duration Race with draggable output length slider, Agent Multi-step Sessions, Thinking and Cache, 1v1 Win-Rate Arena, and Long Context and SLA. Adds custom model combination presets, zero-overlap scatter plots with bottom color legends, and zero-snapback dual-handle date range sliders with track click jump.
- **Flicker-free Compact Mode interaction and refined native context popover**. Updates Compact Mode progress bars and breakdown rows in place for zero-flicker click highlights, and uses mode-aware native overview triggers to eliminate right-pane load failure alerts. Removes vertical scrolling in the native context popover for full-height display with a top-aligned `24x24` sidebar icon matching native Usage styling, while isolating and auto-collapsing empty black sidebar shells across sessions in Compact Mode.
- **Polished External Models workflow and global micro-interactions**. Pins External Models settings with a persistent entry, adds zero-cooldown planned `language_server` hot restarts with immediate model picker refresh, supports one-click removal of all external models, and adds DeepSeek `1214` official model mapping. Upgrades apply buttons with an inline `✓ Applied` state machine, restores the top-left 3-way theme switcher, and standardizes `180ms` damped transitions across all toggle switches.
- **Eliminate Issue #287 idle disk IO storms and orphan temp files**. Resolves continuous background disk writes while Antigravity sits idle, stops Windows `EPERM rename` retry loops, and automatically sweeps stale `.tmp` orphan files.
- **macOS single-App copy mode, Intel Mac unlock support, and LAN proxy fallback**. Merges PR #288 for macOS single-App bundle copy packaging and Intel Mac `Mach-O x86-64` context unlock and kernel enhancement support. Merges PR #289 to automatically fall back to `electron.net` when macOS 15+ or 26 blocks main-process LAN proxy connections.

### Credits

- Thanks to AizawaHikaru233 for contributing macOS single-App copy mode, Intel Mac support, and LAN proxy `electron.net` fallback in PR #288 and PR #289.
- Thanks to fly19260817 for reporting and helping diagnose Issue #287 idle disk IO spikes.
- Antigravity UI localization is based on Antigravity-Chinese-Localization. Thanks to aabbWei and antigravity-cn-community contributors.

</details>
