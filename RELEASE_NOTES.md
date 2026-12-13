# v1.0.20

**简体中文** · [English](#v1020-en)

<details open>
<summary><b>简体中文</b></summary>

### 本次提供以下安装包

- **插件版** `antigravity-context-viewer_1.0.20_plugin.zip`. 跨平台通用, 解压后目录名为 `context-viewer`, 放入 `~/.gemini/config/plugins/` 后在 Antigravity 左侧 Customizations / Plugins 中启用即可.
- **旧版自动更新兼容包** `antigravity-context-viewer_1.0.20_native-plugin.zip`. 供留在 `context-meter` 文件夹的旧版插件应用内自动更新使用, 手动下载插件版请优先选择上方的 `_plugin.zip`.
- **标准版** `antigravity-context-viewer_1.0.20_<os>_<arch>.zip`. 保持原有安装与使用方式.
- **VS Code 扩展包** `antigravity-context-viewer_1.0.20.vsix`. 供 Visual Studio Code 通过 `code --install-extension` 或「从 VSIX 安装」使用, 并写入同一份 `checksums.txt`.

### 新功能与体验改进

- **新增挪威语 Bokmål (`nb-NO`) 完整本地化, 界面语言扩展至 21 种 (#252)**. 全量覆盖渲染面板 `5854` 条词典词条与 `122` 条运行时短语、常驻守护系统通知、原生 Sidecar 面板、VS Code 扩展命令清单 (`package.nls.nb.json`、`package.nls.nb-no.json`、`package.nls.no.json`) 及多语言文档 (`docs/readme/README.nb-NO.md`), 完整支持 `nb`、`nb-NO`、`no`、`no-NO` 语言标识自动归一化与 `nb-NO` 本地日期格式.
- **单账号独立 CLI 启动真隔离与凭据安全加固 (#242)**. 采用 `agy` 原生 `--app_data_dir` 相对子目录参数搭配 `AGY_CLI_FORCE_FILE_TOKEN_STORAGE=1` 纯文件令牌存储, 在完全保留用户真实 `HOME` / `USERPROFILE` 与开发工具链环境的前提下, 于隔离目录以 `0700` / `0600` 最小权限同步落盘三槽位 OAuth 凭据文件 (含 `jetski-standalone-oauth-token`), 消除回落系统凭据管理器读取桌面活跃账号的串号问题. 移除 macOS / Linux 终端启动命令与 Windows 临时启动脚本中的明文令牌参数, `launch-cli --dry-run` 预览自动掩码为末尾 4 位指纹, Windows 启动批处理改用每次独立文件名并在运行后自动清理.
- **多补丁共存纯监控安装参数放行 (#245)**. `node cli.js install` 正式支持 `--pure-meter-only` 参数并补充文档说明, 与第三方客户端定制包或其他补丁共存时可仅注入上下文监控核心钩子, 跳过免 TUN 代理与界面汉化钩子挂载.

### 性能优化与问题修复

- **超长会话压缩释放量实测回填与写缓存账单恒等式闭环 (#258, PR #261)**. 拦截高于压缩前上下文用量的虚高宿主估算值并自动回退本地中位估算, 在压缩检查点后首笔有效完成请求到达时按实测输入与读写缓存账单回填压缩后上下文并锁定终态, 修复超长会话压缩完成后永久显示「已释放 0 · 0.0%」的问题. 全链路闭合 `cacheCreationInputTokens` 写缓存与 `totalTokens`、缓存命中率分母、`cacheBreak` 断缓存判定及参考 API 费用计算, 消除高写缓存轮次总 Token 小于上下文占用或缓存命中率虚高的统计偏差.
- **超大 `.jsonl` 账本 1MB 块流式增量解析与完整面板空闲轮询削峰**. 将大体积对话记录与时间线扫描升级为 1MB 固定复用缓冲块按字节流式逐行解析, 将数百 MB 对话文件的解析峰值内存收敛至常数级, 补齐跨块 32 字节滚动锚点校验、超 32MB 单行行号占位对齐、时间线缓存 `inode` 与首尾指纹替换自愈及无换行合法 JSON 尾行即时摄入. 完整面板空闲轮询升级为零分配 32 位 FNV-1a 全量滚动哈希短路机制, 在静置会话保持零重算的同时确保中间请求账单回填、任务步骤状态更新与主题语言切换零漏检即时刷新.
- **支持 `~/.gemini/config` 目录联结 (NTFS Junction) 与目录软链接 (#259, PR #260)**. 修复将 `~/.gemini/config` 迁移至非系统盘并通过 Windows NTFS Junction 或目录符号链接挂载时, `Rehydrate` (改善有损压缩) 与 `AutoGuard` (智能审批护栏) 被误判为符号链接越界并误报 `hooks.json` 配置损坏的问题, 同时保留对配置目录内部子路径软链越界与 macOS 大小写不敏感 APFS 卷的安全校验.

### 致谢

- 感谢 @2730184513 贡献超长会话压缩后实测账单回填修复 (`PR #261`, `#258`) 以及 `~/.gemini/config` 目录联结与软链接兼容修复 (`PR #260`, `#259`).
- 感谢 @pinelliazz 提出挪威语 Bokmål 本地化建议 (`#252`).
- 感谢 @Dabuguo9jiaru (`#242`) 与 @uxhao-o (`#245`) 提供详尽的实机测试反馈与共存验证方案.
- Antigravity 界面汉化基于 Antigravity-Chinese-Localization. 感谢 aabbWei 与 antigravity-cn-community 贡献者.

</details>

<details id="v1020-en">
<summary><b>English</b></summary>

### Included Packages

- **Plugin Edition** `antigravity-context-viewer_1.0.20_plugin.zip`. Cross-platform bundle extracting to `context-viewer/` inside `~/.gemini/config/plugins/` and activating from Antigravity Customizations / Plugins.
- **Legacy Auto-Update Compatibility Bundle** `antigravity-context-viewer_1.0.20_native-plugin.zip`. Used for in-app auto-updates from older plugin installs remaining in the `context-meter` folder; for manual downloads, choose `_plugin.zip` above.
- **Standard Edition** `antigravity-context-viewer_1.0.20_<os>_<arch>.zip`. Preserves the standard installation flow.
- **VS Code Extension** `antigravity-context-viewer_1.0.20.vsix`. Installable in Visual Studio Code via `code --install-extension` or "Install from VSIX...", included in `checksums.txt`.

### New Features & UX Improvements

- **Full Norwegian Bokmål (`nb-NO`) localization across 21 UI languages (#252)**. Added complete translations for all `5,854` renderer dictionary keys and `122` runtime UI phrases, persistent watch-daemon system notifications, native Sidecar panel strings, VS Code extension command manifests (`package.nls.nb.json`, `package.nls.nb-no.json`, `package.nls.no.json`), and documentation (`docs/readme/README.nb-NO.md`), with automatic normalization for `nb`, `nb-NO`, `no`, and `no-NO` locale codes and native `nb-NO` date formatting.
- **True multi-account CLI profile isolation and credential hardening (#242)**. Adopted `agy`'s native `--app_data_dir` relative profile subdirectory flag paired with `AGY_CLI_FORCE_FILE_TOKEN_STORAGE=1`, writing three-slot OAuth token files (including `jetski-standalone-oauth-token`) with `0700` / `0600` permissions while preserving the user's real `HOME` / `USERPROFILE` and developer toolchains without OS keyring fallback. Stripped all plaintext OAuth tokens from macOS / Linux terminal launch commands and Windows runner scripts, masked `launch-cli --dry-run` token previews to trailing 4-character fingerprints, and switched Windows runner scripts to unique per-launch filenames with automatic post-run self-deletion.
- **Coexistence-friendly `--pure-meter-only` CLI install flag (#245)**. Whitelisted and documented `node cli.js install --pure-meter-only` so users running custom client builds or third-party patches can inject context telemetry hooks alone while skipping proxy and localization hooks.

### Performance & Fixes

- **Post-compaction measured token backfill and `cacheCreationInputTokens` billing identity closure (#258, PR #261)**. Rejected inflated post-compaction host estimates that exceed pre-compaction context occupancy, falling back to local median estimates until the first valid completed post-checkpoint request backfills and locks actual measured context savings—fixing sessions stuck showing `0 · 0.0%` released after compaction. Closed the `cacheCreationInputTokens` accounting identity across `totalTokens`, cache hit rate denominators, `cacheBreak` detection, and reference API cost calculation.
- **1MB chunked `.jsonl` streaming parser and FNV-1a full rolling-hash idle poll short-circuiting**. Upgraded large transcript and timeline readers to scan line-by-line in reusable 1MB byte chunks for constant peak memory on multi-hundred-MB logs, complete with cross-chunk 32-byte rolling anchors, `>32MB` oversized line index preservation, timeline `inode` + header/tail replacement self-healing, and immediate ingestion of trailing un-newlined valid JSON records. Upgraded Full Session Panel idle polling to a zero-allocation 32-bit FNV-1a rolling hash over all calls, turns, subagent links, task statuses, context inventory items, and compaction events, resetting cleanly on theme or language changes.
- **NTFS Junction and directory symlink support for `~/.gemini/config` (#259, PR #260)**. Fixed false-positive `symlinkBlocked` rejections and bogus `hooks.json` corruption warnings in `Rehydrate` and `AutoGuard` when `~/.gemini/config` or an ancestor directory is mounted via a Windows NTFS Junction or directory symlink, while preserving child-path symlink escape checks and case-insensitive macOS APFS compatibility.

### Credits

- Thanks to @2730184513 for contributing the post-compaction measured token backfill fix (`PR #261`, `#258`) and `~/.gemini/config` NTFS Junction / directory symlink support (`PR #260`, `#259`).
- Thanks to @pinelliazz for suggesting Norwegian Bokmål localization (`#252`).
- Thanks to @Dabuguo9jiaru (`#242`) and @uxhao-o (`#245`) for detailed real-device testing feedback and patch-coexistence verification.
- Antigravity UI localization is based on Antigravity-Chinese-Localization. Thanks to aabbWei and antigravity-cn-community contributors.

</details>
