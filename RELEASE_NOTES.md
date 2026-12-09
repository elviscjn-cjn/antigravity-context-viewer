# v1.0.15

**简体中文** · [English](#v1015-en)

<details open>
<summary><b>简体中文</b></summary>

### 本次提供两个发行版本

- **插件版** `antigravity-context-viewer_1.0.15_plugin.zip`. 跨平台通用，解压后目录名为 `context-viewer`，放入 `~/.gemini/config/plugins/` 后在 Antigravity 左侧 Customizations / Plugins 中启用即可，客户端升级后无需重新安装. 支持仅使用右侧辅助栏与 Plugins 面板，也可按需开启主窗口界面挂载.
- **旧版自动更新兼容包** `antigravity-context-viewer_1.0.15_native-plugin.zip`. 供 v1.0.13 及留在 `context-meter` 文件夹的插件版应用内自动更新使用，手动下载插件版请优先选择上方的 `_plugin.zip`.
- **标准版** `antigravity-context-viewer_1.0.15_<os>_<arch>.zip`. 保持原有安装与使用方式，适合继续沿用旧版工作流的用户.
- **VS Code 扩展包** `antigravity-context-viewer_1.0.15.vsix`. 供 Visual Studio Code 通过 `code --install-extension` 或「从 VSIX 安装」使用，并写入同一份 `checksums.txt`（不影响桌面端自动更新选择安装包）.

### 新功能与体验改进

- **精简面板上下文跳转与安全只读查看**. 在右侧「概览」精简面板、展开子项及输入框上方上下文浮层中，点击记忆文件、技能或 MCP 说明/工具定义时，后台仅凭扫描生成的项目编号校验真实路径（限制在本次扫描目录内且仅允许 `.md`/`.json`，超出 1 MB 截断提示）并在面板内以纯文本只读视图显示内容，附带返回按钮与「在文件夹中显示」入口. 支持纯键盘聚焦/打开/返回、20 种语言与阿拉伯语 RTL 布局，定时刷新与快速连点不丢状态、切换会话自动重置；无具体对应文件的汇总项保持不可点击.
- **VS Code 扩展（#142）**. 补齐 Visual Studio Code 扩展源码与打包脚本，提供状态栏摘要、左侧活动栏视图与编辑器标签页完整看板，支持 20 种语言、多窗口按工作区隔离会话（不拿其他项目会话顶替）、按项目编号在 VS Code 编辑器打开记忆文件、深浅色主题跟随与重载后状态恢复，并隐藏桌面端专属功能（修改 `app.asar`、客户端汉化、后台自动切号、免 TUN 代理、内核增强与上下文长度解锁）. 扩展停用或窗口关闭后清理全部定时器与本地桥接服务.
- **Antigravity 2.39.0 全面适配与 2.38.0 双向兼容**. 兼容 2.39.0 合并后的权限菜单预设排序、新侧栏固定与状态筛选、统一搜索与命令面板设置跳转、原生对话分支入口自动隐显与分支会话用量去重、个人 Gemini API 密钥请求与账号配额/自动切号隔离、5 小时滚动限额识别、免 TUN 本地回环地址放行与防自循环代理、Windows 外置 `icon.ico` 重打包保持，以及增量合并上游 `v2.39.0` 客户端汉化词典并保护搜索高亮文件名与代码不被误译.
- **标准版客户端更新自动恢复修复**. Windows 与 Linux 标准版新安装默认开启自动恢复（macOS 与插件版默认关闭，旧版未明确关闭的升级用户通过面板提示自主选择），卸载还原仅停止守护而不改写用户偏好，安装程序运行期间自动等待且不持有目录句柄；仅当检测到官方更新器刚在 45 秒内以 `--updated` 拉起新版窗口且兼容检查通过、安装程序已退出且该版本未自动重启过时，才以正常关闭窗口方式优雅重启一次以直接加载已恢复插件（不会强杀进程，超时、用户自开或无法判定启动时间均不关闭窗口并改发多语种系统通知）；同时调整 Auto Guard `PreToolUse` 钩子在护栏开启且读取/解析异常时主动返回 `deny`（fail-closed），适配 2.39.0 钩子出错自动放行策略.
- **会话详情侧栏（#220）**. 接管会话标题栏右上角 `⋮` 按钮以在右侧停靠会话详情，可查看环境、上下文分类占用、调整自动压缩阈值、查看输出文件与只读 MCP 连接器名称（空或仅含 BOM 的配置文件视为未配置，不再误报无法读取），并支持与原生插件面板并排及拖拽调宽. 概览面板、会话详情侧栏与完整模式上下文页对同一会话统一显示一致的已用数值、占比、分类占用与「自动」压缩阈值文案；保留原生 `⋮` 菜单的鼠标、键盘与 `Shift`/`Alt` 直达入口，侧栏异常或关闭插件后自动恢复原生菜单；扩展插件列表改为用户点击后再读取，避免自动闪现菜单或抢走焦点；窗口隐藏或抽屉关闭时自动停止刷新，分屏时独立绑定各自会话，补齐技能、远程控制、云端等全部 20 种语言译文. 插件面板语言与客户端语言可以不同.
- **项目内记忆（#222）**. 为本地项目提供默认关闭、按需开启的 Markdown 记忆管理，按日期分组查看、编辑和删除笔记，暂停后 Agent 不再读取规则但保留历史笔记、重开后恢复. 严格限定只读写当前项目的 `.agents/project-memory/` 与 `.agents/rules/agy-project-memory.md`，拒绝覆盖用户自写同名规则，外部修改冲突时提示不覆盖，切换项目自动关闭旧弹窗且不修改旧项目. 界面明确提示笔记位于项目文件夹内可能随 Git 提交，请勿保存密码或密钥，且不会自动修改 `.gitignore`. 插件版支持本地项目文件夹内的自动收集与记忆管理（远程 SSH 窗口不收集，未开启项目不创建任何文件），标准版额外支持无项目（No Project）记忆且等待上限收紧至 300ms、关闭时完全直通.
- **侧栏会话右键菜单模式切换与插件版适配（#227）**. 会话设置页新增增强模式、兼容模式与原始模式三种侧栏右键菜单选项，默认保持增强模式不变. 原生插件版（免改盘模式）自动检测主进程钩子能力，在不支持兼容模式时停用该选项并说明原因，防止误选无效. 同时补齐多条侧栏右键菜单中文译文并明确「分支会话」表述，避免与 Git 分支混淆.

### 问题修复

- **免 TUN 代理启动前检测、自动回退直连与校验增强（#225）**.
  - **启动前检测与自动回退**. 覆盖 Windows 快捷方式、登录启动项、独立免 TUN 启动器、插件内重启按钮、macOS、Linux 与标准版主进程：每次启动客户端前复用健康检测校验已保存的代理（端口未通时短暂重试最多 5 秒，正常时几乎无额外延迟）. 地址无效、端口连不上、协议握手失败（如 `https://` 填到普通 HTTP 端口）或需要认证时，仅本次启动跳过插件代理以保证能正常启动与登录，不修改用户保存的代理设置，代理恢复后下次启动自动重新使用；代理本身正常仅上游较慢或返回 502 时继续使用代理. 注意：依赖代理保护网络隐私的用户需知晓，代理不可用时该次启动会不经过插件设置的代理. 进入客户端后会在主界面、网络与代理页及仅侧栏模式显示一次脱敏状态提示（不含用户名与密码）. 更新到 v1.0.15 时会自动将旧版启动脚本刷新为新版，无需重新保存代理.
  - **保存前校验与直连恢复**. 自动规范化缺少 `//` 或省略协议头的代理地址（默认 `http://`），启用前探测本地端口与协议，支持带用户名和密码的 SOCKS5 代理检测及 HTTP 407 单独提示，并在含认证信息时明确提示桌面主窗口不支持带密码代理（界面请求不会走该代理，建议使用免密码本地端口）；误用 `https://` 连 HTTP 端口时拒绝启用并建议改用 `http://`. 设置页新增「关闭代理并恢复直连」按钮，命令行支持 `node cli.js proxy:disable`，切换模式后再改/关代理严格保留各启动入口原有调试端口状态，全部提示支持 20 种语言.
- **插件后台进程自动退出、防重复注入与临时文件清理**. 客户端退出后插件后台进程会在确认所属客户端离开后自动退出（跨平台统一判断，不误退于瞬时抖动或系统休眠恢复），同一客户端窗口只由单个活跃后台进程负责且多实例互不干扰，避免后台残留占用 CPU 或反复重载界面；账号与头像写入改用带随机后缀的原子替换、遇短暂锁冲突自动重试并在启动时清理过期的死亡进程临时文件. 提醒：从旧版更新到 v1.0.15 后建议重启一次电脑，清掉旧版留下的后台进程.
- **原生插件版 macOS/跨平台 3 项修复（#231）**.
  - 重启客户端前清理 `ELECTRON_RUN_AS_NODE` 等 Node 子进程变量，macOS 与 Linux 按精确可执行路径定位目标进程并排除自身，避免误伤当前脚本或其他安装位置导致重启失效.
  - 侧栏隐藏状态的提示条与 Toast 强制折叠不占高度，消除空白横条.
  - 上下文上限代理启用前先严格校验证书并探测上游连通性（不关闭 TLS 证书校验），启动检测失败或运行期 60 秒内连续 2 次故障（或证书不受信任）时自动切回原上游地址并仅本次暂时停用而不关闭用户已保存的开关；启动时接口暂未就绪会真正有限次重试，等待期间用户关闭、修改上限或退出时立即取消后台恢复且以用户最后操作为准；切回原地址失败时保留本地代理继续透明转发，并在侧栏与「网络与代理」设置页以 20 种语言清晰显示上下文上限当前状态与脱敏失败原因.
- **输入预测与下一句预测按当前会话隔离（留言板 #161）**. 将输入框上下文采集、缓存与后端查询严格绑定到当前聚焦输入框所属会话与项目（含分屏与子代理面板），禁止回退读取整页 DOM，切换会话后丢弃过期预测，修复不同项目间预测串会话问题.
- **模型用量直接列出未映射原始模型编号（#228）**. 本地记录带有 `MODEL_PLACEHOLDER_*` 等未映射原始编号的用量按编号单独列出（如「未知模型 (MODEL_PLACEHOLDER_M999)」），图例、图表、提示框、分组与个人主页模型表全部一致；真正无编号记录与对账差额仍归入「未标明模型」，总用量与每日用量保持不变. 旧汇总中已丢失编号的历史记录无法补回，且本地仅反映记录到的编号、不能证明服务端实际调用模型.
- **Windows 设置页子进程无窗化与查询短缓存**. 为全部后台子进程补齐 `windowsHide: true`（保持用户主动打开的终端可见），切换设置子页按需刷新并短时缓存，消除 Windows 切页闪黑窗现象.
- **Swarm 子 Agent 菜单与浅色设置左侧导航主题跟随**. 修复浅色主题下备用 Auto 菜单出现深底深字的问题，以及深色切浅色后设置左侧导航残留静态深色变量导致选中项与未选中项文字过淡的问题，实时跟随宿主明暗主题保持清晰对比度.
- **缺少浏览器启动程序时的异步错误保护（#226）**. 为 CLI 界面与账号模块打开外部链接的 `spawn` 调用补齐异步 `error` 事件监听，避免缺少 `xdg-open` 等命令时崩溃.
- **macOS 免改盘体验优化（#230）**. 优化独立 Node 探测（排除 Electron，Homebrew Cellar 优先回退同前缀稳定软链并校验版本不低于 `22.4`），重建 `.app` 启动器前仅清理插件旧入口再签名，`autostart:enable` 支持 `--no-launch`、`--relaunch`、`--chinese` 与 `--keep-alive`，并补充单 Dock 图标用法.

### 致谢

- 感谢 Ofri Peretz（@ofri-peretz）提交 #226.
- 感谢 @davidfu-dev 贡献 VS Code 扩展初版参考实现（#142）.
- 感谢 张旻昊（@keaihh0325）提交 #227.
- 感谢 @NUTTCHGROUP 提交 #220 与 #222.
- 感谢 @over-star（#225）、@jackgojo931-cyber（#228、#229）、@xinluoxueyuan（#230）、@Blackwatch927（#231）、@Jask0b 与 @mandyssanctuary-cloud（留言板 #161）的详细反馈与排查.
- Antigravity 界面汉化基于 Antigravity-Chinese-Localization. 感谢 aabbWei 与 antigravity-cn-community 贡献者.

</details>

<details id="v1015-en">
<summary><b>English</b></summary>

### Two Editions Included

- **Plugin Edition** `antigravity-context-viewer_1.0.15_plugin.zip`. Cross-platform bundle extracting to `context-viewer/` inside `~/.gemini/config/plugins/` and activating from Antigravity Customizations / Plugins, surviving client updates. Works in sidebar-only mode or with full main-window UI enabled.
- **Legacy Auto-Update Compatibility Bundle** `antigravity-context-viewer_1.0.15_native-plugin.zip`. Used for in-app auto-updates from v1.0.13 and plugins remaining in the `context-meter` folder; for manual downloads, choose `_plugin.zip` above.
- **Standard Edition** `antigravity-context-viewer_1.0.15_<os>_<arch>.zip`. Preserves the existing installation flow and behavior for users who prefer the classic setup.
- **VS Code Extension** `antigravity-context-viewer_1.0.15.vsix`. Installable in Visual Studio Code via `code --install-extension` or "Install from VSIX...", included in `checksums.txt` without affecting desktop auto-update asset selection.

### New Features & Improvements

- **Compact panel context file jump & read-only viewer**. Clicking memory files, skills, or MCP instruction/tool entries in the right Overview compact panel, expanded subrows, or composer context popover resolves each item strictly by scan-issued ID within scanned roots (`.md`/`.json` only, truncated safely past 1 MB) and opens an in-panel plain-text read-only viewer with Back and Reveal in Folder controls. Supports keyboard navigation, 20 languages with Arabic RTL, state preservation across refreshes, rapid-click race handling, and session-switch reset; aggregate counts without a target file remain non-clickable.
- **VS Code extension (#142)**. Adds a Visual Studio Code extension and `.vsix` builder with status bar summary, Activity Bar sidebar view, and editor-tab dashboard across 20 languages, per-workspace session isolation across windows, opening local memory/skill/MCP files directly in the VS Code editor by item ID, light/dark theme sync, window-reload restoration, full timer/bridge cleanup on deactivate, and desktop-only features hidden/disabled.
- **Antigravity 2.39.0 compatibility while keeping 2.38.0 support**. Adapted to the merged 2.39.0 permissions menu ordering, updated sidebar pinning and status filtering, unified search/command palette settings results, automatic native conversation fork detection with cross-session usage deduplication, personal Gemini API key quota/auto-switch isolation, 5-hour rolling limit classification, loopback proxy bypass and self-loop guard, unpacked Windows `icon.ico` preservation, and an incremental upstream `v2.39.0` Chinese localization merge with search-highlight filename/code protection.
- **Standard edition auto-recovery & Auto Guard fail-closed hardening**. Standard edition auto-recovery is now enabled by default on new Windows/Linux installs (off by default on macOS and Plugin edition, with a one-time panel prompt for ambiguous legacy disabled configs), uninstall preserves user preference while cleanly stopping the daemon without holding directory handles, and recovery waits for the host installer to exit. When the official updater launches a fresh `--updated` window within 45s after overwriting the plugin (and compatibility checks pass, the installer has exited, and this version has not yet been auto-restarted), the daemon performs a single graceful window close and relaunch so the recovered plugin loads immediately (never force-killing processes; user-opened windows, windows older than 45s or with unknown start time, and close timeouts fall back to a localized system notification). Auto Guard `PreToolUse` hooks explicitly return `deny` on malformed input when enabled to match 2.39.0's fail-open hook error behavior.
- **Conversation Details Sidebar (#220)**. Docks conversation details beside native plugin panes from the titlebar `⋮` trigger, displaying environment, categorized context usage, auto-compaction threshold control, outputs, and read-only MCP connector names (treating empty or BOM-only config files as no connectors rather than unreadable), with drag resizing. Aligns used tokens, percentages, category breakdowns, and Auto threshold wording consistently across the Overview panel, Conversation Details sidebar, and Full Context view for the same conversation; preserves native `⋮` menu access via mouse, keyboard, and `Shift`/`Alt` bypass, falls back to the native menu on error or disable, loads conversation plugins on explicit click to avoid menu flashes or focus theft, pauses refresh when hidden, scopes split panes independently, and localizes all labels including Skills, Remote Control, and Cloud across 20 languages. Plugin panel language can differ from the client interface language.
- **Project Memory (#222)**. Adds opt-in, default-off dated Markdown memory management for local projects with view, edit, delete, pause, and resume support. Strictly scopes file access to `.agents/project-memory/` and `.agents/rules/agy-project-memory.md` within the active local project, refuses to overwrite user-authored rule files or externally modified notes, closes stale dialogs immediately on project switch, warns that notes inside `.agents/` may be committed to Git (never store secrets; `.gitignore` is never modified automatically), and localizes all UI and dates across 20 languages. Plugin edition supports automatic capture and memory management in local project folders (remote SSH windows and disabled projects are never touched); Standard edition also supports No Project memory with synchronous bypass when off and a 300ms timeout cap when enabled.
- **Sidebar conversation context menu modes & native plugin adaptation (#227)**. Added Enhanced, Compatible, and Native sidebar context menu mode options in Conversation settings while keeping Enhanced as the default. Native plugin mode detects main-process hook availability, disables Compatible mode with a clear reason when unsupported, and falls back safely. Also added missing sidebar menu translations and clarified Chinese Fork labels.

### Fixes

- **Pre-launch proxy probe, direct fallback, and validation hardening (#225)**.
  - **Pre-launch check and fallback**. Across Windows shortcuts, Run login entries, standalone No-TUN launchers, in-plugin relaunch, macOS, Linux, and the Standard edition main process, the saved proxy is verified before launching Antigravity (brief retries up to 5s on closed ports; near-zero overhead when healthy). If the URL is invalid, port is unreachable, handshake fails (such as `https://` on a plain HTTP port), or authentication fails, the plugin proxy is skipped for that launch only so the client can still start and sign in without modifying saved settings (healthy proxies with slow or 502 upstreams continue to be used). Privacy note: if you rely on the plugin proxy for network privacy, note that an unavailable proxy causes that launch to bypass the plugin proxy. A redacted status notice (without credentials) appears once in the main window, on the Network & Proxy page, and in sidebar-only mode. Updating to v1.0.15 automatically upgrades older launcher scripts without re-saving proxy settings.
  - **Save-time validation and direct recovery**. Normalized proxy URLs missing `//` or scheme, probed ports/protocols before enabling with authenticated SOCKS5 and HTTP 407 checks, warned when credentials are present that the desktop window bypasses authenticated proxy URLs, added one-click Disable Proxy & Restore Direct and `node cli.js proxy:disable`, preserved existing debug port flags across mode switches and proxy changes, and localized all proxy messages across 20 languages.
- **Automatic background process exit, single-owner injection & temp file cleanup**. Plugin background processes now detect when their owning Antigravity client exits and shut down automatically across Windows, macOS, and Linux (tolerating brief hiccups and sleep/wake cycles), coordinate single-owner injection per window while isolating multiple Antigravity instances so stale processes do not repeatedly reload the UI, and use randomized atomic writes with brief retry plus startup cleanup for stale dead-process account temp files. Note: after updating from an older version to v1.0.15, please restart your computer once to clear any leftover background processes from the previous version.
- **Native plugin macOS & cross-platform fixes (#231)**.
  - Stripped Node child-only env vars (`ELECTRON_RUN_AS_NODE`, etc.) before relaunch and matched target processes strictly by exact executable path while excluding the launcher shell itself.
  - Collapsed hidden sidecar banners and toasts cleanly so no blank bar remains.
  - Added strict TLS pre-enable upstream probe and automatic fallback for the CloudCode context-limit proxy: startup probe failures or 2 consecutive runtime errors within 60s (or immediate untrusted certificate errors) pause the proxy for the current session without turning off the saved user switch, transient startup failures retry finitely until ready without self-cancelling, user disable/save/exit during startup restore cancels the background restore cleanly so the latest user action always wins, failed re-saves or fallbacks restore the original upstream (keeping local passthrough active if restoration fails), and both the sidebar and Network & Proxy settings page clearly display the current context-limit status across 20 languages.
- **Session-scoped typing & next-prompt prediction (Issue #161)**. Strictly scoped composer turn extraction, caches, and backend lookups to the active composer's session and project (including split panes and sub-agent dialogs), preventing cross-project prediction leakage.
- **Individual raw model IDs in usage breakdown (#228)**. Unmapped raw IDs such as `MODEL_PLACEHOLDER_*` are now listed individually (e.g. `Unknown model (MODEL_PLACEHOLDER_M999)`) consistently across charts, legends, tooltips, groupings, and profile tables while keeping totals identical; records truly missing an ID and reconciliation deltas remain under Unattributed. Historical summaries that already lost raw IDs cannot be reconstructed, and displayed IDs only reflect locally recorded values rather than proving server-side routing.
- **Hidden Windows background subprocesses & short settings query cache**. Added `windowsHide: true` to background subprocesses while keeping user-launched terminals visible and cached per-tab settings queries to eliminate console flashes.
- **Swarm sub-agent fallback Auto menu & light-theme settings sidebar contrast**. Fixed light-theme contrast on the fallback Auto composer menu and prevented stale dark RGB samples from overriding host theme variables on the settings sidebar navigation after switching to light theme.
- **Async spawn error handling when browser launchers are missing (#226)**. Added async `error` listeners to external URL `spawn` calls in CLI UI and accounts modules.
- **macOS zero-patch improvements (#230)**. Preferred active standalone Node (`>= 22.4`) with stable Homebrew symlink resolution, cleaned only plugin-created launcher entries before signing, extended `autostart:enable` flags, and documented single Dock icon usage.

### Credits

- Thanks to Ofri Peretz (@ofri-peretz) for contributing #226.
- Thanks to @davidfu-dev for the initial VS Code extension reference implementation (#142).
- Thanks to 张旻昊 (@keaihh0325) for contributing #227.
- Thanks to @NUTTCHGROUP for contributing #220 and #222.
- Thanks to @over-star (#225), @jackgojo931-cyber (#228, #229), @xinluoxueyuan (#230), @Blackwatch927 (#231), @Jask0b, and @mandyssanctuary-cloud (Issue #161) for detailed reports and diagnostics.
- Antigravity UI localization is based on Antigravity-Chinese-Localization. Thanks to aabbWei and antigravity-cn-community contributors.

</details>
