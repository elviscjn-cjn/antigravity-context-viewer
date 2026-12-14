# v1.0.28

**简体中文** · [English](#v1028-en)

<details open>
<summary><b>简体中文</b></summary>

### 本次提供以下安装包

- **插件版** `antigravity-context-viewer_1.0.28_plugin.zip`. 跨平台通用, 解压后目录名为 `context-viewer`, 放入 `~/.gemini/config/plugins/` 后在 Antigravity 左侧 Customizations / Plugins 中启用即可.
- **旧版自动更新兼容包** `antigravity-context-viewer_1.0.28_native-plugin.zip`. 供留在 `context-meter` 文件夹的旧版插件应用内自动更新使用, 手动下载插件版请优先选择上方的 `_plugin.zip`.
- **标准版** `antigravity-context-viewer_1.0.28_<os>_<arch>.zip`. 保持原有安装与使用方式.
- **VS Code 扩展包** `antigravity-context-viewer_1.0.28.vsix`. 供 Visual Studio Code 通过 `code --install-extension` 或从 VSIX 安装使用, 并写入同一份 `checksums.txt`.

### 主要更新

- **精准套餐档位识别与全链路 API 价值流式对账**. 优先读取实时配额快照与 CloudCode `snake_case` `user_tier` / `plan_status` 精准区分 Ultra 与 Pro 档位乘数, 消除误套参考档位. 通过真实本地用量斜率倒推剩余可用 Token 与校准池容, 隔离 Carbon / Argon 独立池, 钳制离群校准并防护过期 `resetAtMs` 误切号. 热库与冷归档 SQLite 流式读取全账本并将 `cache-write` 单价纳入每日, 区间, 混合与速度全链路成本核算.
- **SQLite 索引下推与运行时性能内存硬上限加固**. 为 SQLite 会话查询, 会话详情与 CLI 账本全面引入 `source` 与时间窗口 B-Tree 索引下推, 减少大账本扫描开销. 引入写纪元 LRU 缓存与 `0` 字节 WAL 签名感知, 补强 `state.vscdb` 多键重试与 Windows 瞬态重命名重试, 对全部运行时缓存设置硬上限防止 OOM.
- **设置页交互自洽与三界面 12 卡工作台窄栏自适应及全键盘导航**. 终极压制嵌套双滚动条并补齐就近重启入口, 数字输入空值安全回退与模态框 Tab 焦点环闭环, 完善色块与滑块本地化 `aria-labelledby` / `aria-valuetext`. 在完整保留原创三界面架构的基础上融合容器查询窄栏自适应, 等价快照防冗余重绘, 跨重绘焦点保持, 方向键与 `Home` / `End` / `Alt+Arrow` 全键盘导航及 `blur` / `Esc` / `dispose` 手势清理.
- **脱敏 Remote Control MCP 远程多账号联动与 macOS 工具链自愈增强**. 新增 `lib/meter-mcp.js` 脱敏 Remote Control MCP 服务模块 `#242`, 支持默认只读查询, 最低活跃池预测, 受控切号联动 Webhook 与自包含浅色深色 MCP App 面板, 强化 Stdio UTF-8 / BOM 分帧与异常容错. 升级 macOS 免改盘工具链 `#230`, 覆盖 `Homebrew` keg / `nvm` 别名链 / `fnm` / `Volta` / `asdf` / `mise` 多级 Node 探测, Mach-O 唯一临时后缀与 `Info.plist` 防护及 `codesign` 自动自愈.

### 致谢

- 感谢社区成员针对 `#230`, `#242` 与 `#275` 提供的深度反馈与真机复现信息.
- Antigravity 界面汉化基于 Antigravity-Chinese-Localization. 感谢 aabbWei 与 antigravity-cn-community 贡献者.

</details>

<details id="v1028-en">
<summary><b>English</b></summary>

### Included Packages

- **Plugin Edition** `antigravity-context-viewer_1.0.28_plugin.zip`. Cross-platform bundle extracting to `context-viewer/` inside `~/.gemini/config/plugins/` and activating from Antigravity Customizations / Plugins.
- **Legacy Auto-Update Compatibility Bundle** `antigravity-context-viewer_1.0.28_native-plugin.zip`. Used for in-app auto-updates from older plugin installs remaining in the `context-meter` folder. For manual downloads, choose `_plugin.zip` above.
- **Standard Edition** `antigravity-context-viewer_1.0.28_<os>_<arch>.zip`. Preserves the standard installation flow.
- **VS Code Extension** `antigravity-context-viewer_1.0.28.vsix`. Installable in Visual Studio Code via `code --install-extension` or Install from VSIX, included in `checksums.txt`.

### Highlights

- **Accurate account tier detection, real-slope remaining token estimation, and full-ledger API Value reconciliation**. Prioritizes live quota snapshots and CloudCode `snake_case` `user_tier` / `plan_status` parsing to match Ultra and Pro multipliers accurately. Estimates remaining tokens from real local usage slopes with isolated Carbon / Argon pools, outlier clamping, and stale `resetAtMs` auto-switch protection. Streams hot JSON and cold SQLite archives end to end with `cache-write` pricing across daily, interval, hybrid, and throughput views.
- **SQLite B-Tree index pushdown, write-epoch LRU caching, and hard memory bounds**. Pushes `source` and time-window predicates down into SQLite B-Tree indexes across session queries, session details, and CLI ledgers. Adds write-epoch LRU caching with zero-byte WAL signature awareness, `state.vscdb` multi-key retry, Windows transient rename retry, and strict upper bounds on all runtime caches to prevent OOM.
- **Settings UX coherence, narrow-pane container adaptation, and full keyboard navigation**. Eliminates nested double scrollbars, adds inline restart triggers, prevents empty numeric inputs from clamping to zero, and closes modal Tab focus traps with localized `aria-labelledby` / `aria-valuetext` labels. Preserves the original three-surface architecture while integrating container-query responsiveness, redundant-rerender skipping, focus restoration, arrow / `Home` / `End` / `Alt+Arrow` keyboard workflows, and `blur` / `Esc` / `dispose` gesture cleanup.
- **Redacted Remote Control MCP module and macOS patchless toolchain self-healing**. Adds `lib/meter-mcp.js` for `#242` with read-only-by-default remote quota queries, lowest active pool forecasting, gated account switching with Webhook notifications, light/dark MCP App HTML views, and resilient UTF-8 / BOM Stdio framing. Upgrades macOS patchless tooling `#230` with multi-tier Node discovery across `Homebrew` kegs, `nvm` alias chains, `fnm`, `Volta`, `asdf`, and `mise`, Mach-O temp-file and `Info.plist` safeguards, and automatic `codesign` recovery.

### Credits

- Thanks to community contributors for deep feedback and real-device verification across `#230`, `#242`, and `#275`.
- Antigravity UI localization is based on Antigravity-Chinese-Localization. Thanks to aabbWei and antigravity-cn-community contributors.

</details>
