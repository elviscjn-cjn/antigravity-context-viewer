# v1.0.15

**简体中文** · [English](#v1015-en)

<details open>
<summary><b>简体中文</b></summary>

### 本次提供两个发行版本

- **插件版** `antigravity-context-viewer_1.0.15_plugin.zip`. 跨平台通用，解压后目录名为 `context-viewer`，放入 `~/.gemini/config/plugins/` 后在 Antigravity 左侧 Customizations / Plugins 中启用即可，客户端升级后无需重新安装. 支持仅使用右侧辅助栏与 Plugins 面板，也可按需开启主窗口界面挂载.
- **旧版自动更新兼容包** `antigravity-context-viewer_1.0.15_native-plugin.zip`. 供 v1.0.13 及留在 `context-meter` 文件夹的插件版应用内自动更新使用，手动下载插件版请优先选择上方的 `_plugin.zip`.
- **标准版** `antigravity-context-viewer_1.0.15_<os>_<arch>.zip`. 保持原有安装与使用方式，适合继续沿用旧版工作流的用户.

### 问题修复与体验改进

- **侧栏会话右键菜单模式切换与插件版适配（#227）**. 会话设置页新增增强模式、兼容模式与原始模式三种侧栏右键菜单选项，默认保持增强模式不变. 原生插件版（免改盘模式）自动检测主进程钩子能力，在不支持兼容模式时停用该选项并说明原因，防止误选无效. 同时补齐多条侧栏右键菜单中文译文并明确「分支会话」表述，避免与 Git 分支混淆.
- **免 TUN 代理校验、协议纠正与一键恢复直连（#225）**. 自动规范化缺少 `//` 或省略协议头的代理地址（默认 `http://`），启用前探测本地端口与协议，支持检测带用户名和密码的 SOCKS5 代理及 HTTP 407 认证失败单独提示，并在地址带用户名或密码时明确提示桌面主窗口不支持带认证信息的代理地址（界面请求不会走该代理，建议使用免密码本地端口）；区分端口/协议错误与上游较慢或 502（后者允许启用并提示），并统一脱敏防止日志与报错输出密码；误用 `https://` 连 HTTP 代理端口时拒绝启用并建议改用 `http://`. 设置页新增「关闭代理并恢复直连」按钮，命令行支持免改盘运行 `node cli.js proxy:disable`，开关或修改代理时保持各启动入口原有调试端口状态、不改动未修改过的入口，修复 Windows 登录启动项还原时丢失原始参数的问题，并按稳定状态码以 20 种语言显示全部代理提示.
- **Windows 设置页子进程无窗化与查询短缓存**. 为全部后台用途子进程补齐 `windowsHide: true`（保持用户主动打开的终端可见），切换设置子页时按当前子页按需刷新并加入短时缓存与去重，消除 Windows 上切页闪黑窗的现象.
- **Swarm 子 Agent 输入框 Auto 菜单主题跟随**. 修复浅色主题下插件挂载的备用 Auto 菜单出现深色背景叠加深色文字的问题，实时跟随宿主明暗主题保持高对比度.
- **模型列表「未标明模型」本地化与说明（#228）**. 个人主页模型表、缓存概览、热力图详情与 CLI 监控全部改用 20 种语言翻译后的「未标明模型」替代原始内部键 `__unattributed__`，并补充简短说明指出该项仅表示本地记录缺少模型字段.
- **缺少浏览器启动程序时的异步错误保护（#226）**. 为 CLI 界面与账号模块通过系统启动器打开外部链接的 `spawn` 调用补齐异步 `error` 事件监听，避免系统缺少 `xdg-open` 等命令时进程崩溃.
- **macOS 免改盘体验优化（#230）**. Node 探测调整为优先复用当前运行中的独立 Node（排除 Electron；位于 Homebrew Cellar 版本目录时优先改用同前缀指向自身的稳定入口如 `/opt/homebrew/bin/node`、`/usr/local/bin/node` 或 `opt/node@22/bin/node`，避免升级清理后失效），其次遍历 `PATH`，最后回退固定路径，且逐一校验可执行与版本不低于 `22.4`. 重新生成 macOS 启动器 `.app` 前仅清理插件自建的旧入口文件再签名，保留用户文件. `autostart:enable` 开放 `--no-launch`、`--relaunch`、`--chinese` 与可选 `--keep-alive`，已启用简体中文时自动附带 `--chinese`，并在文档中补充单原版 Dock 图标用法.

### 致谢

- 感谢 Ofri Peretz 提交 #226 贡献.
- 感谢 张旻昊（@keaihh0325）提交 #227 贡献.
- Antigravity 界面汉化基于 Antigravity-Chinese-Localization. 感谢 aabbWei 与 antigravity-cn-community 贡献者.

</details>

<details id="v1015-en">
<summary><b>English</b></summary>

### Two Editions Included

- **Plugin Edition** `antigravity-context-viewer_1.0.15_plugin.zip`. Cross-platform bundle extracting to `context-viewer/` inside `~/.gemini/config/plugins/` and activating from Antigravity Customizations / Plugins, surviving client updates. Works in sidebar-only mode or with full main-window UI enabled.
- **Legacy Auto-Update Compatibility Bundle** `antigravity-context-viewer_1.0.15_native-plugin.zip`. Used for in-app auto-updates from v1.0.13 and plugins remaining in the `context-meter` folder; for manual downloads, choose `_plugin.zip` above.
- **Standard Edition** `antigravity-context-viewer_1.0.15_<os>_<arch>.zip`. Preserves the existing installation flow and behavior for users who prefer the classic setup.

### Fixes & Improvements

- **Sidebar conversation context menu modes & native plugin adaptation (#227)**. Added Enhanced, Compatible, and Native sidebar context menu mode options in Conversation settings while keeping Enhanced as the default. Native plugin mode detects main-process hook availability, disables Compatible mode with a clear reason when unsupported, and falls back safely. Also added missing sidebar menu translations and clarified Chinese Fork labels to avoid confusion with Git branches.
- **TUN-free proxy normalization, pre-enable verification, and direct recovery (#225)**. Normalized proxy URLs missing `//` or a scheme (defaulting to `http://`), probed port and protocol before enabling with connectivity checks for authenticated SOCKS5 proxies and dedicated HTTP 407 auth messages, and warned when credentials are present that the desktop window does not support authenticated proxy URLs (UI requests bypass it; use an unauthenticated local proxy port instead). Distinguished port/protocol failures from slow or 502 upstreams (allowing enablement with a notice), redacted proxy credentials from errors/logs/responses, and rejected `https://` on plain HTTP ports while suggesting `http://`. Added a one-click Disable Proxy & Restore Direct button in Settings and zero-patch `node cli.js proxy:disable` recovery that preserves each launch entry's existing debug flag, leaves untouched entries unmodified, restores original Windows Run login arguments, and localizes all proxy messages across 20 languages via stable status codes.
- **Hidden Windows background subprocesses & short settings query cache**. Added `windowsHide: true` across background subprocess calls while keeping intentional user terminals visible, scoped settings page refreshes to the active subpage with short-lived caching and deduplication to eliminate console flashes on Windows.
- **Swarm sub-agent fallback Auto menu theme sync**. Fixed the plugin fallback Auto composer menu showing dark background with dark text in light theme by syncing active light/dark theme styling in real time.
- **Localized unattributed model display & note (#228)**. Replaced raw `__unattributed__` keys with localized labels across all 20 languages in the profile model table, cache overview, heatmap details, and CLI monitor, with a short note clarifying that it only means local records lack a model field.
- **Async spawn error handling when browser launchers are missing (#226)**. Attached async `error` listeners to external URL `spawn` calls in the CLI UI and account modules so missing launchers such as `xdg-open` no longer crash the process.
- **macOS zero-patch improvements (#230)**. Updated Node discovery to prefer the active standalone Node runtime (excluding Electron, resolving Homebrew Cellar paths to a verified same-prefix stable symlink such as `/opt/homebrew/bin/node`, `/usr/local/bin/node`, or `opt/node@22/bin/node` so upgrades do not break autostart), then `PATH`, then fixed paths, verifying each candidate executes and meets `>= 22.4`. Cleaned only plugin-created stale launcher entries before ad-hoc signing without touching user files. Extended `autostart:enable` with `--no-launch`, `--relaunch`, `--chinese`, and optional `--keep-alive`, automatically passing `--chinese` when Simplified Chinese is enabled, and documented the single Dock icon workflow.

### Credits

- Thanks to Ofri Peretz for contributing #226.
- Thanks to 张旻昊 (@keaihh0325) for contributing #227.
- Antigravity UI localization is based on Antigravity-Chinese-Localization. Thanks to aabbWei and antigravity-cn-community contributors.

</details>
