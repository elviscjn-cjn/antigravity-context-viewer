# v1.0.54

**简体中文** · [English](#v1054-en)

<details open>
<summary><b>简体中文</b></summary>

### 本次提供以下安装包

- **插件版** `antigravity-context-viewer_1.0.54_plugin.zip`. 跨平台通用, 解压后目录名为 `context-viewer`, 放入 `~/.gemini/config/plugins/` 后在 Antigravity 左侧 Customizations / Plugins 中启用即可.
- **旧版自动更新兼容包** `antigravity-context-viewer_1.0.54_native-plugin.zip`. 供留在 `context-meter` 文件夹的旧版插件应用内自动更新使用, 手动下载插件版请优先选择上方的 `_plugin.zip`.
- **标准版** `antigravity-context-viewer_1.0.54_<os>_<arch>.zip`. 保持原有安装与使用方式.
- **VS Code 扩展包** `antigravity-context-viewer_1.0.54.vsix`. 供 Visual Studio Code 通过 `code --install-extension` 或从 VSIX 安装使用, 并写入同一份 `checksums.txt`.

### 主要更新

- **修复每日今日此刻对比昨日同刻失效并支持分时账本自动回填**. 将每日分时对比状态持久化至后端 `daily_usage_compare_v1.json`, 解决 Antigravity 2.x 重启分配随机本地端口导致 `localStorage` 历史检查点丢失的问题, 同时支持从持久化请求账本与 `task_quota_history_v1.json` 自动回填 1 分钟级 Token 与 5H / 7D 额度分时数据, 消除早于昨日首次开窗时段的空值盲区, 并补齐多窗格克隆底栏「每日」胶囊同步与点击固定双轨对比卡片刷新交互.

### 致谢

- Antigravity 界面汉化基于 Antigravity-Chinese-Localization. 感谢 aabbWei 与 antigravity-cn-community 贡献者.

</details>

<details id="v1054-en">
<summary><b>English</b></summary>

### Included Packages

- **Plugin Edition** `antigravity-context-viewer_1.0.54_plugin.zip`. Cross-platform bundle extracting to `context-viewer/` inside `~/.gemini/config/plugins/` and activating from Antigravity Customizations / Plugins.
- **Legacy Auto-Update Compatibility Bundle** `antigravity-context-viewer_1.0.54_native-plugin.zip`. Used for in-app auto-updates from older plugin installs remaining in the `context-meter` folder. For manual downloads, choose `_plugin.zip` above.
- **Standard Edition** `antigravity-context-viewer_1.0.54_<os>_<arch>.zip`. Preserves the standard installation flow.
- **VS Code Extension** `antigravity-context-viewer_1.0.54.vsix`. Installable in Visual Studio Code via `code --install-extension` or Install from VSIX, included in `checksums.txt`.

### Highlights

- **Persistent Intraday Daily Same-Time Comparison and 1-Minute Ledger Backfill**. Persists daily intraday comparison checkpoints in backend `daily_usage_compare_v1.json` so yesterday baselines survive random local port restarts in Antigravity 2.x, automatically backfills 1-minute intraday Token and 5H / 7D quota buckets from persistent request ledgers and `task_quota_history_v1.json` without false blank gaps before first window launch, and syncs split-pane `.ag-csb-pane-clone` daily badges with an interactive pinned dual-bar comparison card.

### Credits

- Antigravity UI localization is based on Antigravity-Chinese-Localization. Thanks to aabbWei and antigravity-cn-community contributors.

</details>
