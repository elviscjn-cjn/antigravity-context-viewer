# v1.0.17

**简体中文** · [English](#v1017-en)

<details open>
<summary><b>简体中文</b></summary>

### 本次提供以下安装包

- **插件版** `antigravity-context-viewer_1.0.17_plugin.zip`. 跨平台通用，解压后目录名为 `context-viewer`，放入 `~/.gemini/config/plugins/` 后在 Antigravity 左侧 Customizations / Plugins 中启用即可.
- **旧版自动更新兼容包** `antigravity-context-viewer_1.0.17_native-plugin.zip`. 供留在 `context-meter` 文件夹的旧版插件应用内自动更新使用，手动下载插件版请优先选择上方的 `_plugin.zip`.
- **标准版** `antigravity-context-viewer_1.0.17_<os>_<arch>.zip`. 保持原有安装与使用方式.
- **VS Code 扩展包** `antigravity-context-viewer_1.0.17.vsix`. 供 Visual Studio Code 通过 `code --install-extension` 或「从 VSIX 安装」使用，并写入同一份 `checksums.txt`.

### 性能优化与问题修复

- **大账本 SQLite 热存储、冷归档与速度聚合桶（#243, #193）**. 当账本超过 8MB 时自动迁移至基于内置 `node:sqlite` (WAL) 的热存储，使单次请求入账与按会话查询走索引点查点写，并在迁移后自动增量补合外部或旧版写入 `pricing_ledger_v1.json` 的新记录. 支持将超期明细迁出至 `.cold-archive.sqlite` 冷归档且全量历史汇总与会话查询自动合并读取不丢账，修复 SQLite 模式下的账号归属修复前备份并保持低版本 Node 回退至流式 JSON 路径. 超过 5000 条上限的历史有效速度样本按维度聚合为 `speedAggregateBuckets`，兼顾载荷体积与跨维度测速统计准确度.
- **同步主窗口上下文预算面板与本地上下文上限代理运行策略（#241, #239, #231）**. 在宿主未打静态改写且本地 CloudCode 上下文上限代理运行中时，主窗口能力参考卡、统一模式各模型预测表、顶部状态栏与会话概览胶囊同步展示真实代理生效上限（支持 `dynamic`、比例与固定值，并保持 `<32K` 小模型跳过与静态改写优先级不变）. 标准版同步打通主进程 IPC 与预加载桥接，双形态均在常规扫描链路零额外轮询实时同步代理状态.
- **宿主或独立 `agy` 更新后按需自动补回内核增强（#240）**. 在 `recover` 健康检查与 `install` 流程中对比已保存的内核增强意图与各内核二进制实际状态，仅在宿主或独立 `agy` 更新导致补丁丢失时按需重打，无意图或无漂移时零写入.
- **修复 macOS 原生插件启动器 Dock 空白图标（#244）**. 统一原生插件启动器、免 TUN 启动器与 Dock 启动器三处 `.app` 的图标候选查找顺序（`icon.icns` -> `electron.icns` -> `AppIcon.icns`），确保在 `codesign` 重签前写入 `AppIcon.icns`，并在补齐此前缺失图标后静默调用 `lsregister -f` 刷新缓存.
- **修复 macOS LaunchAgent `ProcessType=Background` 导致客户端被锁死在能效小核（#247, #246）**. 统一将 macOS LaunchAgent 的 `ProcessType` 设为 `Interactive` 并补齐 `AbandonProcessGroup=true`，避免 `watch --relaunch` 拉起的客户端进程树触发 `PRI=4T` 后台节流；重跑启用流程时自动无损升级磁盘旧版 `Background` plist 并完整保留原有参数.
- **完整面板顶栏全宽重构与 `Esc` 关闭标签页闭环修复**. 废除 `syncAuxHeaderFit` 中 `document.elementFromPoint` 盲扫逻辑，改为精确可见按钮矩形垂直相交测量，消除右侧辅助栏大宽屏下右侧 60% 留白空洞；统一顶栏 `[标签页 | 并排]`、预设胶囊、定制、布局说明与 `⇄ 精简模式` 高度圆角和中性亮面设计语言，隐藏停靠态冗余 `×` 按钮，并修复在完整面板按 `Esc` 只隐藏内容区而留黑板空壳的问题.
- **落实极简默认配置减法（#161）**. 全新默认安装仅开启完整上下文面板、精简上下文面板及基础入口，其余 19 项附加功能（含输入框流光、打字预测与星光粒子、底部状态栏、尾标统计、长代码块折叠、四视角、个人主页、悬浮球、状态胶囊与侧栏状态、右键增强、三态主题切换、后台与每轮自动查额度、悬浮分享按钮默认 `'off'` 以及新增的每轮分支/侧栏快捷置顶/侧栏底部账号卡开关）均改为默认关闭、按需开启.

### 致谢

- 感谢 @Jia131313 贡献宿主或 `agy` 更新后自动补回已保存内核增强的修复（#240）.
- 感谢 @Blackwatch927 贡献主窗口上下文预算面板与本地反代运行策略的同步修复（#241）.
- 感谢 @EucalyZ 贡献基于 `node:sqlite` 的热账本、冷归档与无损速度聚合桶优化（#243, #193）.
- 感谢 @Jeffgithub0029 报告 macOS 原生插件启动器 Dock 空白图标问题（#244）.
- 感谢 @Norman-w 贡献 macOS LaunchAgent `ProcessType=Interactive` 与旧 plist 无损升级修复（#247, #246）.
- Antigravity 界面汉化基于 Antigravity-Chinese-Localization. 感谢 aabbWei 与 antigravity-cn-community 贡献者.

</details>

<details id="v1017-en">
<summary><b>English</b></summary>

### Included Packages

- **Plugin Edition** `antigravity-context-viewer_1.0.17_plugin.zip`. Cross-platform bundle extracting to `context-viewer/` inside `~/.gemini/config/plugins/` and activating from Antigravity Customizations / Plugins.
- **Legacy Auto-Update Compatibility Bundle** `antigravity-context-viewer_1.0.17_native-plugin.zip`. Used for in-app auto-updates from older plugin installs remaining in the `context-meter` folder; for manual downloads, choose `_plugin.zip` above.
- **Standard Edition** `antigravity-context-viewer_1.0.17_<os>_<arch>.zip`. Preserves the standard installation flow.
- **VS Code Extension** `antigravity-context-viewer_1.0.17.vsix`. Installable in Visual Studio Code via `code --install-extension` or "Install from VSIX...", included in `checksums.txt`.

### Performance & Fixes

- **SQLite hot ledger, cold archive, and lossless speed buckets (#243, #193)**. Automatically migrates ledgers at or above 8 MB to a built-in `node:sqlite` (WAL) store for indexed O(1) call recording and cascade queries, incrementally absorbs records later appended to `pricing_ledger_v1.json`, supports moving aged records into `.cold-archive.sqlite` while preserving full history totals and session queries, backs up live SQLite data before attribution repair, and retains streaming JSON fallback when SQLite is disabled. Aggregates valid speed samples beyond the 5000-entry window into `speedAggregateBuckets` to bound IPC payload size while keeping cross-dimension speed statistics accurate.
- **Synced main-window context budget panel with local CloudCode context proxy runtime policy (#241, #239, #231)**. When the host has no static patch and the local CloudCode context limit proxy is active, the capability reference card, unified projection table, client status bar, and session overview capsule reflect the active proxy limit (`dynamic`, percentage, and fixed rules while preserving the `<32K` tiny-model skip guard and static-patch precedence). Standard Edition now exposes matching main-process IPC and preload bindings, and both editions sync proxy state on regular scans without extra polling.
- **Reapply saved kernel enhancements after host or standalone `agy` updates (#240)**. Compares saved kernel enhancement intent against actual binary patch status during healthy `recover` and `install` runs, reapplying patches only when drift is detected and performing zero writes otherwise.
- **Fixed blank Dock icon for macOS native plugin launcher (#244)**. Unified macOS `.app` icon lookup order (`icon.icns` -> `electron.icns` -> `AppIcon.icns`) across native plugin, no-TUN, and Dock launchers, wrote `AppIcon.icns` prior to `codesign`, and invoked `lsregister -f` silently when restoring a previously missing icon.
- **Fixed macOS LaunchAgent `ProcessType=Background` CPU throttling (#247, #246)**. Unified macOS LaunchAgent `ProcessType` to `Interactive`, added `AbandonProcessGroup=true`, and added lossless in-place upgrades for legacy `Background` plists while preserving existing `ProgramArguments`.
- **Full-width auxiliary header redesign and `Esc` tab-close fix**. Replaced `document.elementFromPoint` probing in `syncAuxHeaderFit` with exact vertical-overlap geometry checks to eliminate the 60% right-side blank void on wide side panels, unified control heights, radii, and neutral active states across the merged header, hid redundant docked close buttons, and fixed `Esc` hiding `#panel` without closing the native `Context Viewer` tab.
- **Minimal-by-default configuration cleanup (#161)**. Fresh installs now enable only the Full and Compact context panels plus core entry points by default; 19 optional add-on features (including composer glow, typing prediction FX, composer bar, turn footer stats, code block collapse, four-view tabs, profile home, radial orb, status pill and sidebar status, context menus, topbar theme switcher, auto/per-turn quota queries, share button defaulting to `'off'`, and new switches for turn branching, sidebar quick pin, and sidebar account widget) default to off until enabled on demand.

### Credits

- Thanks to @Jia131313 for contributing saved kernel enhancement drift recovery after host or `agy` updates (#240).
- Thanks to @Blackwatch927 for synchronizing the main-window context budget panel with local CloudCode proxy policies (#241).
- Thanks to @EucalyZ for contributing the `node:sqlite` hot ledger, cold archive, and lossless speed bucket optimizations (#243, #193).
- Thanks to @Jeffgithub0029 for reporting the blank macOS native plugin launcher Dock icon (#244).
- Thanks to @Norman-w for contributing the macOS LaunchAgent `ProcessType=Interactive` and legacy plist upgrade fix (#247, #246).
- Antigravity UI localization is based on Antigravity-Chinese-Localization. Thanks to aabbWei and antigravity-cn-community contributors.

</details>

---

# v1.0.16

**简体中文** · [English](#v1016-en)

<details open>
<summary><b>简体中文</b></summary>

### 本次提供以下安装包

- **插件版** `antigravity-context-viewer_1.0.16_plugin.zip`. 跨平台通用，解压后目录名为 `context-viewer`，放入 `~/.gemini/config/plugins/` 后在 Antigravity 左侧 Customizations / Plugins 中启用即可.
- **旧版自动更新兼容包** `antigravity-context-viewer_1.0.16_native-plugin.zip`. 供留在 `context-meter` 文件夹的旧版插件应用内自动更新使用，手动下载插件版请优先选择上方的 `_plugin.zip`.
- **标准版** `antigravity-context-viewer_1.0.16_<os>_<arch>.zip`. 保持原有安装与使用方式.
- **VS Code 扩展包** `antigravity-context-viewer_1.0.16.vsix`. 供 Visual Studio Code 通过 `code --install-extension` 或「从 VSIX 安装」使用，并写入同一份 `checksums.txt`.

### 新功能与体验改进

- **长代码块自动折叠与底部操作栏（#236）**. 聊天区超过设定行数（默认 12 行）的代码块自动折叠为紧凑预览，紧贴代码块底部提供「展开代码 / 收起代码」与纯文本「复制」按钮，同时兼容 Antigravity 原生 `.md-code-surface` 与标准 Markdown `<pre><code>` 结构，不与右上角原生复制按钮冲突. 完整支持 20 种面板语言与阿拉伯语 RTL 布局，并在设置中提供总开关与折叠行数配置（关闭后立即恢复原样），观察器限定聊天消息区、避开输入框与插件面板并支持流式节流与窗口隐藏暂停，标准版与插件版行为一致.

### 问题修复

- **修复输入框流光边框盖住插件浮层面板（#233）**. 将输入框流光画布与 CSS 降级层挂载回输入框所在的宿主主容器层叠上下文（`div.relative.z-0`），并将流光层级收敛至高于输入框且低于插件浮层宿主（`z-index: 20`）与右侧原生概览浮层（`z-index: 30`）；容器存在会截断 `fixed` 定位的样式时自动回退至 `document.body` 并保持层级低于插件浮层. 深色主题流光改用真实透明 alpha 合成而非依赖跨层叠上下文的 `mix-blend-mode: screen`，避免在透明主容器或动态背景上出现黑底矩形. 保留原有流光动画效果，不再穿过当前会话用量面板、模型额度看板、状态栏悬停卡片或窄屏概览面板与文件查看器.
- **修复 Antigravity 2.39.0 无项目对话开启项目记忆后发不出消息（#234）**. 在向 2.39.0 `@bufbuild/protobuf` v2 请求注入无项目记忆分段时，按 `CustomPromptSection` 的 `placement` oneof 形态构造并剥离修改路径上的 `$typeName`，交由 ConnectRPC 按运行时 schema 自动补齐嵌套类型与默认值，同时保持 2.38.0 非 `$typeName` 普通对象形态兼容. 注入或本地编码阶段发生异常时自动放弃注入、改用原始请求发送，并在插件诊断日志中记录不含记忆正文的脱敏错误信息. 同步补齐固定压缩阈值在 2.39.0 新建 `CascadeConfig` 与 `CheckpointConfig` 时的默认字段.
- **修复 `watch` 模式下 `--no-launch` 顺带关闭 `--relaunch`（#230）**. 拆分 `--no-launch` 与 `--relaunch` 的职责：`--no-launch` 仅表示客户端未启动时不主动拉起；当客户端已在无调试端口状态下运行且显式传入 `--relaunch` 时，常驻守护进程按客户端主进程标识（PID 与启动时间）对每个进程最多优雅关闭并重拉一次，与更新后自动重启记录互相独立. 重开后若新进程仍无调试端口则不再重复拉起；连续两次接管未拿到调试端口时暂停自动接管并发送一次系统通知，待用户手动以调试端口打开客户端或重启守护后恢复；存在运行中对话时按不低于 10 秒间隔等待结束后再接管，且共用不强杀、安装程序运行时不动及内部会话不动等安全规则. Windows 与 Linux 自动恢复行为保持不变.
- **优化聊天输入框连续打字性能（#230）**. 移除流光与下一句预测组件在输入框上的逐字 `characterData` 监听，合并同帧冗余光标测量并缓存编辑器排版与会话词元提取结果；将流光动画帧中的容器几何与层级检查改为按脏标记与低频周期触发，避免每帧重复触发布局回流；汉化与主 DOM 观察器在活跃输入框打字期间直接短路非必要重扫，且关闭功能时及时断开相关观察器.
- **修复 Windows 插件版点击「重启客户端」后未带调试端口重开导致主窗口界面未挂载（#235）**. 修复 Windows 启动器在 `detached: true` 下拉起 PowerShell 5.1 触发空跑退出且不执行 WMI 重启、以及开启免 TUN 代理时 `relaunch-job.json` 含大小写重复键（`HTTP_PROXY` / `http_proxy` 等）导致 PowerShell 5.1 `ConvertFrom-Json` 报错中断的两处问题；同时在 Sidecar 进程优先定位当前运行中的客户端主程序、在强杀残留进程后等待完全退出再重开、使插件面板优先复用 `window.sidecar.fetch` 并补全 20 种语言的下一步操作提示.
- **优化大账本与多会话场景的 CPU、内存与磁盘占用（#193）**. 将大型 `pricing_ledger_v1.json` 改为 UTF-8 字节流式读取并停止长期常驻主进程内存缓存，同时保持原账本格式不变并建立按会话划分的侧边字节偏移索引以供单会话时间线切片读取，并自动安全清理早于正式账本且无锁占用的遗留临时文件；将历史用量缓存校验改为异步分批磁盘签名、移除 300 秒空闲强制失效上限并增加持久化结果快照、单文件 `transcript` 扫描缓存与速度元数据缓存；当仅有单个会话文件变化而账本与数据库未变时走增量快路径，不重读整份账本；为已完成检查但缺失字段的旧会话数据库记录 `checkedDbSig`，避免每次重算重复扫盘读取上百个旧 `.db`；将历史全量重算迁移至短生命周期独立子进程并通过临时文件回传，隔离主进程瞬时内存峰值；将子代理数据库查询改为按单文件 `size:mtime` 增量缓存的轻量 `trajectory_metadata_blob` 读取；对插件版首次大轨迹扫描改为摘要加 `GetCascadeTrajectorySteps` 分页拉取并缓存空闲会话与轮次状态，本机回环扫描优先直连本地 Language Server 避免借道主页面触发 32 MB 载荷超限循环，暂停 `0×0` 隐藏侧栏 iframe 的定时轮询并放宽稳态复核间隔；在渲染层修复空闲时打字光效持续补粒子导致 500Hz 空转、输入框流光每帧重复 `setAttribute` 触发 DOM 观察器与稳态节流提前唤醒引发双倍 rAF 问题，对高刷新率屏幕动效增加帧率上限，输入框流光与状态栏空闲圆点呼吸动画共用同一套 30 秒无操作休眠机制（休眠时流光静态保帧、空闲圆点停在满亮状态且无运行动画，任意键盘/鼠标/聚焦交互即时恢复），并在窗口隐藏或最小化时暂停巡检、轮询与动画.
- **修复插件版点击「恢复原始 app.asar」报 `ENOENT, not found in ...app.asar`（#238）**. 插件后台进程运行在 Electron 的 Node 环境中，普通 `fs` 会把 `.asar` 路径接管为虚拟目录导致读写失败；已将卸载恢复、安装检测、状态读取、标准版安装与自动恢复路径的全部 `.asar` 文件操作统一改为 `original-fs` (`getRawFs`). 恢复前严格验证同版本官方原版备份与 SHA256（无备份、校验失败或版本不匹配时不动原文件并给出清晰提示），写回时通过同目录临时文件与原子重命名替换防止写一半损坏原文件，客户端运行占用时自动安排在完全退出后原子完成并复核 SHA256，同时更新全部 20 种语言的通俗横幅与状态提示文案.
- **修复上下文上限代理开启后找不到模型并支持按模型动态与比例上限（#239, #231）**. 将 `SetCloudCodeURL` 请求字段修正为宿主实际识别的 `url` 并在切换后主动调用 `GetMendelFlags` 立即生效，避免上游地址置空引发 `unsupported protocol scheme ""` 与 `No Model Selected`；对齐 `/v1internal:fetchAvailableModels` 的模型级 `modelExperiments.experiments` 与 `CheckpointConfig` (`max_token_limit`) 改写契约，新增 `dynamic`（默认，按 `maxTokens - max(maxOutputTokens, 40000)` 动态计算）、`10%`–`100%` 比例与 `K`/`M` 固定值规则并兼容旧版整数配置，同时对超出模型物理可用窗口的固定值自动封顶、对可用输入窗口不足 `32K` 的小模型自动跳过不改写，更新全部 20 种语言设置提示.

### 致谢

- 感谢 @fz999999 报告输入框流光遮挡问题（#233）.
- 感谢 @wlixill 报告和定位无项目对话开启项目记忆后的消息编码报错（#234）.
- 感谢 @xinluoxueyuan 对 macOS 自动重拉与输入框打字卡顿的实测反馈（#230）.
- 感谢 @LiangDongXing-cn 报告插件版点击重启客户端后主窗口界面未挂载的问题（#235）.
- 感谢 @EucalyZ 报告并协助定位大账本与多会话场景下的整体卡顿问题（#193）.
- 感谢 @c30w 贡献长代码块自动折叠与底部操作栏功能（#236）.
- 感谢 @sunny-zhe 报告插件版恢复原始 `app.asar` 报 `ENOENT` 的问题（#238）.
- 感谢 @Blackwatch927 定位并修复上下文上限代理 `SetCloudCodeURL` 契约与按模型动态/比例上限计算（#239, #231）.
- Antigravity 界面汉化基于 Antigravity-Chinese-Localization. 感谢 aabbWei 与 antigravity-cn-community 贡献者.

</details>

<details id="v1016-en">
<summary><b>English</b></summary>

### Included Packages

- **Plugin Edition** `antigravity-context-viewer_1.0.16_plugin.zip`. Cross-platform bundle extracting to `context-viewer/` inside `~/.gemini/config/plugins/` and activating from Antigravity Customizations / Plugins.
- **Legacy Auto-Update Compatibility Bundle** `antigravity-context-viewer_1.0.16_native-plugin.zip`. Used for in-app auto-updates from older plugin installs remaining in the `context-meter` folder; for manual downloads, choose `_plugin.zip` above.
- **Standard Edition** `antigravity-context-viewer_1.0.16_<os>_<arch>.zip`. Preserves the standard installation flow.
- **VS Code Extension** `antigravity-context-viewer_1.0.16.vsix`. Installable in Visual Studio Code via `code --install-extension` or "Install from VSIX...", included in `checksums.txt`.

### New Features

- **Auto-collapse long chat code blocks with bottom action bar (#236)**. Automatically collapses chat code blocks exceeding the configured line threshold (default 12 lines) into a compact preview with bottom Expand/Collapse and plain-text Copy buttons, supporting both Antigravity native `.md-code-surface` and standard Markdown `<pre><code>` blocks without conflicting with the native top-right copy button. Includes full 20-language localization with Arabic RTL layout, live settings controls for toggling and line threshold (restoring immediately when disabled), a chat-scoped observer that skips the composer, plugin UI, and file viewers with streaming throttling and hidden-window pause, and identical behavior in both Standard and Plugin editions.

### Fixes

- **Fixed composer glow border overlapping plugin overlay panels (#233)**. Mounted the composer glow WebGL canvas and CSS fallback inside the composer's host container stacking context (`div.relative.z-0`) at a layer above the composer and strictly below the plugin overlay host (`z-index: 20`) and native right overview overlay (`z-index: 30`), with a safe fallback to `document.body` when the container traps `fixed` positioning. Switched dark-theme glow rendering to true transparent alpha compositing instead of relying on cross-stacking-context `mix-blend-mode: screen`, preventing an opaque black rectangle over transparent shells and dynamic backgrounds. Preserves the glow animation while preventing it from drawing across the session usage panel, quota board, status bar mini cards, or narrow-screen overview panel and file viewer.
- **Fixed message send failure in Antigravity 2.39.0 No Project chats with Project Memory enabled (#234)**. Builds the injected `CustomPromptSection` using the protobuf v2 `placement` oneof shape and strips `$typeName` along the mutated path so ConnectRPC normalizes nested schemas and defaults at runtime, while keeping plain-object compatibility for 2.38.0. Automatically falls back to the original request if injection or local encoding fails and writes a sanitized diagnostic log entry without memory contents. Also initializes missing protobuf v2 default fields when creating `CascadeConfig` and `CheckpointConfig` for fixed compaction limits.
- **Fixed `--no-launch` disabling `--relaunch` in `watch` mode (#230)**. Decoupled `--no-launch` and `--relaunch`: `--no-launch` now only prevents launching a stopped client, while an already-running client without CDP is gracefully relaunched at most once per host main process (tracked by PID and start time, isolated from post-update auto-restart records). Relaunched processes that still lack CDP are skipped; two consecutive failures pause automatic takeover with a one-time system notification until the user manually opens a CDP-enabled client or restarts the watch daemon; active conversations are polled at intervals of at least 10 seconds and taken over once idle, while sharing graceful-quit, installer-busy, and inside-host-session guards. Windows and Linux auto-recovery behavior remains unchanged.
- **Improved continuous typing responsiveness in the chat composer (#230)**. Removed per-keystroke `characterData` observers from composer glow and typing prediction, coalesced duplicate same-frame caret reads, cached editor typography and session token extraction, avoided per-frame layout/style queries in composer glow animation ticks, short-circuited active-editor typing mutations in localization and host DOM observers, and disconnected inactive feature observers when disabled.
- **Fixed Windows plugin edition failing to relaunch with debug port when clicking "Restart client" (#235)**. Fixed two silent Windows relaunch failures where spawning PowerShell 5.1 with `detached: true` exited immediately without invoking WMI relaunch, and case-colliding proxy env keys (`HTTP_PROXY` / `http_proxy`, etc.) in `relaunch-job.json` broke PowerShell 5.1 `ConvertFrom-Json`. Also preferred the running Antigravity binary from the Sidecar process, waited for force-stopped processes to exit before relaunching, preferred `window.sidecar.fetch` in the panel UI, and added explicit next-step button guidance across all 20 locales.
- **Reduced CPU, memory, and disk overhead with large ledgers and hundreds of sessions (#193)**. Switched large `pricing_ledger_v1.json` parsing to a UTF-8 byte-stream reader without retaining multi-megabyte ledgers permanently in memory, preserved the on-disk ledger format while adding a sidecar per-cascade byte-offset index for single-session timeline reads, and safely cleaned stale unlocked `.tmp` files older than the live ledger. Replaced synchronous history disk signatures with batched async stat checks, removed the 300-second forced idle expiry, added persisted history snapshot, per-file transcript, and DB speed metadata caches, added a transcript-only incremental fast path when the ledger and databases are unchanged, stored `checkedDbSig` to skip repeatedly scanning old `.db` files without missing metadata, moved full history recomputation into a short-lived isolated child process passing results via temp file to keep main-process peak memory flat, and switched subagent DB discovery to incremental per-file `trajectory_metadata_blob` reads. For Plugin Edition, paginated initial large trajectory scans via `GetCascadeTrajectorySteps`, cached idle conversation and turn-state probes, connected directly to local loopback Language Server instead of proxying huge payloads through the main renderer (preventing repeated 32 MB limit retries), paused polling in hidden `0×0` sidecar iframes, and slowed steady-state re-verification intervals. In the renderer, settled idle typing particles to 0 rAF, eliminated redundant per-frame `setAttribute` DOM mutations and double-rAF throttle jitter in composer glow, shared a single 30-second inactivity sleep timer between composer glow and the idle status-dot breathing animation (holding the glow frame and keeping the idle dot steady at full brightness with zero active animations until any keyboard, pointer, or focus interaction wakes them immediately), capped high-refresh-rate FX loops, memoized hot extractions, and paused timers, polling, and animations when the window is hidden or minimized.
- **Fixed `ENOENT, not found in ...app.asar` when clicking "Restore original app.asar" in Plugin Edition (#238)**. Because the plugin sidecar runs inside Electron's Node runtime where standard `fs` intercepts `.asar` paths as virtual directories, switched all `.asar` file operations across restore, migration detection, status checks, installation, and host recovery to `original-fs` (`getRawFs`). Enforced verified official backup and SHA256 checks before restoring (leaving `app.asar` untouched with clear guidance when missing, corrupted, or version-mismatched), replaced direct streaming overwrites with same-directory temp-file verification and atomic rename to prevent partial writes, scheduled automatic post-exit atomic restore when the running client locks `app.asar`, and updated plain-language migration banner and status messages across all 20 languages.
- **Fixed CloudCode context limit proxy breaking model selection and added per-model dynamic and percentage limits (#239, #231)**. Corrected the `SetCloudCodeURL` RPC payload field to `url` and triggered `GetMendelFlags` immediately after switching so changes take effect without waiting up to 60 seconds or leaving the upstream URL empty (`unsupported protocol scheme ""` / `No Model Selected`). Aligned `/v1internal:fetchAvailableModels` rewriting to per-model `modelExperiments.experiments` `CheckpointConfig` (`max_token_limit`), added `dynamic` (default `maxTokens - max(maxOutputTokens, 40000)`), `10%`–`100%` percentage, and `K`/`M` fixed rules while preserving legacy integer rules, automatically capped fixed overrides to each model's physical ceiling and skipped tiny models whose usable input ceiling is below `32K`, and updated guidance across all 20 locales.

### Credits

- Thanks to @fz999999 for reporting the composer glow stacking issue (#233).
- Thanks to @wlixill for reporting and pinpointing the No Project memory protobuf v2 encoding error (#234).
- Thanks to @xinluoxueyuan for hands-on testing feedback on macOS relaunch and composer typing lag (#230).
- Thanks to @LiangDongXing-cn for reporting the plugin edition main-window mount failure after clicking Restart client (#235).
- Thanks to @EucalyZ for reporting and diagnosing performance overhead with large ledgers and session histories (#193).
- Thanks to @c30w for contributing the long code block auto-collapse feature (#236).
- Thanks to @sunny-zhe for reporting the Plugin Edition `ENOENT` error when restoring the original `app.asar` (#238).
- Thanks to @Blackwatch927 for diagnosing and fixing the CloudCode context limit proxy `SetCloudCodeURL` contract and adding dynamic/percentage context limits (#239, #231).
- Antigravity UI localization is based on Antigravity-Chinese-Localization. Thanks to aabbWei and antigravity-cn-community contributors.

</details>
