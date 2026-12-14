# v1.0.29

**简体中文** · [English](#v1029-en)

<details open>
<summary><b>简体中文</b></summary>

### 本次提供以下安装包

- **插件版** `antigravity-context-viewer_1.0.29_plugin.zip`. 跨平台通用, 解压后目录名为 `context-viewer`, 放入 `~/.gemini/config/plugins/` 后在 Antigravity 左侧 Customizations / Plugins 中启用即可.
- **旧版自动更新兼容包** `antigravity-context-viewer_1.0.29_native-plugin.zip`. 供留在 `context-meter` 文件夹的旧版插件应用内自动更新使用, 手动下载插件版请优先选择上方的 `_plugin.zip`.
- **标准版** `antigravity-context-viewer_1.0.29_<os>_<arch>.zip`. 保持原有安装与使用方式.
- **VS Code 扩展包** `antigravity-context-viewer_1.0.29.vsix`. 供 Visual Studio Code 通过 `code --install-extension` 或从 VSIX 安装使用, 并写入同一份 `checksums.txt`.

### 主要更新

- **SQLite 复合索引下推与冷热账本流式引擎升级**. 为 SQLite 时间窗口查询与归档清理引入 `UNION ALL` 复合索引下推, 补齐冷归档提取归并, 热加冷流式导出与 Top-300 最小堆剪枝, 并优化存储锁与空闲历史对齐短路路径. `buildAccountUsageBreakdown` 升级为 `O(1)` 流式累加器, 保持 `All == Desktop + CLI` 单趟成本严格守恒并隔离跨账号 `custom_plan` 与时钟回拨边界.
- **全链路消除空值清零陷阱, 独立池隔离与 `cacheWrite` 精算**. 全链路修复 `Number(null) === 0` 导致的配额清零与重置误判, 隔离 `Carbon / Argon` 独立池与 Gemini 主行配额, 加固流速预测, 温度与 Webhook 冷却边界. 在请求表, 洞察视图, 跨会话洞察, 每日对比, 模型速度对比与实时悬浮覆盖层全量补齐稀疏 `cacheWrite` 计费, 缓存命中率与大小写无关作用域对齐, 并硬锁定套餐页官方档位乘数.
- **500Hz 高刷工作台渲染快路径与全界面 `@container` 容器查询升级**. `Full Studio` 面向 500Hz 高刷显示器引入 `requestAnimationFrame` 单帧合并快路径, 睡眠唤醒 `dt` 钳制, 悬浮提示几何缓存, 搜索索引预计算缓存, 抽屉几何同步与 `prefers-reduced-motion` 动态响应. 第 2 界面 `Turn Stream`, 第 3 界面 `Agent Collab Hub`, 热力图, 速度对比, 项目记忆与设置页全面迁移至 `@container` 容器查询, 补齐跨重绘焦点保持, 中文 IME 与 `Esc` 搜索保护及等价快照零冗余重绘.
- **Remote Control MCP Sidecar 实装, WSL2 只读诊断与 macOS 原生启动器自愈**. `sidecars/panel/mcp-entry.mjs` 正式桥接 `lib/meter-mcp.js`, 支持双帧 `Content-Length` 保活, 实时 `AccountsManager.getOverviewState` 嵌套配额池读取, `healthyBackupCount`, 停用与失效账号告警, `snake_case` 与字典池兼容, 以及全链路脱敏 `lib/wsl-bridge-utils.js` WSL2 只读跨端桥接诊断. 完善 macOS 免改盘工具链与启动器自愈闭环, 覆盖两阶段 `detritus xattr` 与 `entitlements` 恢复, 失效 `LaunchAgent` Node 路径自愈, `ElectronAsarIntegrity` XML 作用域解析及 `Volta` / `XDG_DATA_HOME` / `nodenv` / `n` / `AG_NODE_PATH` 稳定版优先探测.

### 致谢

- 感谢社区成员针对 `#224`, `#230`, `#242` 与 `#275` 提供的深度反馈与真机复现信息.
- Antigravity 界面汉化基于 Antigravity-Chinese-Localization. 感谢 aabbWei 与 antigravity-cn-community 贡献者.

</details>

<details id="v1029-en">
<summary><b>English</b></summary>

### Included Packages

- **Plugin Edition** `antigravity-context-viewer_1.0.29_plugin.zip`. Cross-platform bundle extracting to `context-viewer/` inside `~/.gemini/config/plugins/` and activating from Antigravity Customizations / Plugins.
- **Legacy Auto-Update Compatibility Bundle** `antigravity-context-viewer_1.0.29_native-plugin.zip`. Used for in-app auto-updates from older plugin installs remaining in the `context-meter` folder. For manual downloads, choose `_plugin.zip` above.
- **Standard Edition** `antigravity-context-viewer_1.0.29_<os>_<arch>.zip`. Preserves the standard installation flow.
- **VS Code Extension** `antigravity-context-viewer_1.0.29.vsix`. Installable in Visual Studio Code via `code --install-extension` or Install from VSIX, included in `checksums.txt`.

### Highlights

- **SQLite compound index pushdown and streaming hot-plus-cold ledger engine**. Adds `UNION ALL` compound index pushdown for SQLite time-window queries and archive migration, cold-archive extract merging, streaming hot-plus-cold exports, Top-300 min-heap pruning, and storage-lock plus idle history alignment short-circuits. Upgrades `buildAccountUsageBreakdown` to an `O(1)` streaming accumulator with strict single-pass `All == Desktop + CLI` cost conservation, cross-account `custom_plan` isolation, and clock-rollback guards.
- **End-to-end null-zero quota guard, isolated pools, and complete `cacheWrite` accounting**. Eliminates `Number(null) === 0` quota zeroing across the entire pipeline, isolates `Carbon / Argon` pools from the main Gemini row, and hardens pacing, thermal, and Webhook cooldown bounds. Completes sparse `cacheWrite` billing, cache hit rates, and case-insensitive scope alignment across requests table, insights, cross-session insights, daily compare, model speed compare, and live call overlays while locking official plan multipliers.
- **500Hz high-refresh studio fast path and full `@container` query responsiveness**. Adds `requestAnimationFrame` coalescing, sleep-wake `dt` clamping, tooltip geometry caching, precomputed search index caching, drawer geometry sync, and live `prefers-reduced-motion` tracking in `Full Studio`. Migrates `Turn Stream`, `Agent Collab Hub`, heatmap, speed compare, project memory, and settings pages to `@container` queries with focus preservation across rerenders, IME and `Esc` search protection, and zero redundant polling rerenders.
- **Remote Control MCP Sidecar integration, read-only WSL2 diagnostics, and macOS native launcher self-healing**. Wires `sidecars/panel/mcp-entry.mjs` to `lib/meter-mcp.js` with dual-frame `Content-Length` keepalive, live `AccountsManager.getOverviewState` nested pool bridging, `healthyBackupCount`, suspended and auth-invalid advisories, `snake_case` and object-map pool parsing, and redacted read-only WSL2 bridge diagnostics via `lib/wsl-bridge-utils.js`. Closes macOS launcher self-healing loops with two-phase `detritus xattr` and `entitlements` recovery, stale `LaunchAgent` Node path repair, scoped `ElectronAsarIntegrity` XML parsing, and stable-first Node discovery across `Volta`, `XDG_DATA_HOME`, `nodenv`, `n`, and `AG_NODE_PATH`.

### Credits

- Thanks to community contributors for deep feedback and real-device verification across `#224`, `#230`, `#242`, and `#275`.
- Antigravity UI localization is based on Antigravity-Chinese-Localization. Thanks to aabbWei and antigravity-cn-community contributors.

</details>
