# v1.1.88

<details open>
<summary><b>简体中文</b></summary>

### 本次提供以下安装包

- **插件版** `antigravity-context-viewer_1.1.88_plugin.zip`. 跨平台通用, 解压后目录名为 `context-viewer`, 放入 `~/.gemini/config/plugins/` 后在 Antigravity 左侧 Customizations / Plugins 中启用即可.
- **旧版自动更新兼容包** `antigravity-context-viewer_1.1.88_native-plugin.zip`. 供留在 `context-meter` 文件夹的旧版插件应用内自动更新使用. 手动下载插件版请优先选择上方的 `_plugin.zip`.
- **标准版** `antigravity-context-viewer_1.1.88_<os>_<arch>.zip`. 保持原有安装与使用方式.
- **VS Code 扩展包** `antigravity-context-viewer_1.1.88.vsix`. 供 Visual Studio Code 通过 `code --install-extension` 或从 VSIX 安装使用, 并写入同一份 `checksums.txt`.

### 主要更新

- **主窗口四大常驻壳层与三大全屏浮层全面接入「轻量省内存模式」(`#572` 深化)**. 为左上角三态主题开关、顶栏状态胶囊、顶栏形态指示器、侧边栏账号配额浮卡及命令导航面板、存储清理中心、媒体预览灯箱共 7 大模块统一接入 `data-ag-lite-mode="true"` 双通道联动与对称解绑, 开启轻量模式时即时卸载全部 69 处 `backdrop-filter` 毛玻璃合成层与微过渡动画并切换为深浅双主题高对比度实色面板, 关闭轻量模式无损恢复; 同时对齐 32 语国旗 3D 滚轮无障碍焦点环与桌面指针失焦拖拽保护.
- **存储清理中心搜索框焦点保护与媒体灯箱缩放拖拽交互加固**. 加固存储清理中心在后台扫描与回收回包期间对搜索框同一 DOM 实例、光标选区、IME 组词及分类图例按钮焦点的原地保留, 并补齐容器焦点正向 Tab 闭环; 修复媒体灯箱双指捏合光标锚点缩放与拖拽松手多路径 `grabbing` 光标恢复.
- **热力图写缓存口径闭合、双分屏流式打字特效隔离与批量翻译锚点防串污染**. 将活跃热力图 `dailyMap` 签名升级为零分配 64 位键序无关对称累加器并完整闭合 `cacheWrite` 悬停明细与顶部总 Token; 恢复双分屏 60 层深层流式子树缓存动态刷新以确保右分栏流式生成期不干扰左栏输入; 加固实时步骤翻译 Single-Flight 占位锚点丢失时的 `originCacheKey` 隔离与 64 层 `WeakMap` 禁用容器缓存, 并继续优化.

### 致谢

- Antigravity 界面汉化基于 Antigravity-Chinese-Localization. 感谢 aabbWei 与 antigravity-cn-community 贡献者.

</details>

<details id="v1188-en">
<summary><b>English</b></summary>

### Included Packages

- **Plugin Edition** `antigravity-context-viewer_1.1.88_plugin.zip`. Cross-platform bundle extracting to `context-viewer/` inside `~/.gemini/config/plugins/` and activating from Antigravity Customizations / Plugins.
- **Legacy Auto-Update Compatibility Bundle** `antigravity-context-viewer_1.1.88_native-plugin.zip`. Used for in-app auto-updates from older plugin installs remaining in the `context-meter` folder. For manual downloads, choose `_plugin.zip` above.
- **Standard Edition** `antigravity-context-viewer_1.1.88_<os>_<arch>.zip`. Preserves the standard installation flow.
- **VS Code Extension** `antigravity-context-viewer_1.1.88.vsix`. Installable in Visual Studio Code via `code --install-extension` or Install from VSIX, included in `checksums.txt`.

### Highlights

- **Full-Window Lite Low-Memory Mode Compositor Unload Across 4 Persistent Shell Widgets & 3 Overlays (`#572` Follow-Up)**. Extended `data-ag-lite-mode="true"` dual-channel synchronization and symmetric teardown across the tri-state theme switch, topbar status pill, morph indicator toolbar, sidebar account/quota popovers, command palette & nav, session storage modal, and media lightbox—unloading all 69 remaining `backdrop-filter` blur passes into high-contrast opaque surfaces in dark/light themes while aligning 32-locale flag-wheel accessibility and lost-focus pointer drag cancellation.
- **Storage Center Search Focus/IME Preservation & Media Lightbox Pinch-Zoom Polish**. Preserved search input DOM identity, selection ranges, IME composition, and category-legend button focus across background storage scans with a complete forward/reverse Tab focus trap; restored multi-path pointer-release cursor recovery and cursor-anchored pinch-zoom clamping in the media lightbox.
- **Order-Independent Heatmap `cacheWrite` Closure, Split-Pane Streaming FX Isolation & Single-Flight Translation Anchor Guard**. Upgraded heatmap `dailyMap` fingerprinting to a zero-allocation 64-bit order-independent accumulator with strict `cacheWrite` tooltip-to-header token closure; restored dynamic 60-layer split-pane streaming subtree cache refreshes in typing FX; hardened `meter-step-translator` Single-Flight `originCacheKey` isolation on corrupted mask anchors and expanded `WeakMap` forbidden-ancestor caching to 64 levels, with continued optimizations.

### Credits

- Antigravity UI localization is based on Antigravity-Chinese-Localization. Thanks to aabbWei and antigravity-cn-community contributors.

</details>

## v1.1.88 - 2026-12-26

### 简体中文
- 为左上角三态主题开关、状态胶囊、形态工具栏、侧栏账号浮卡及命令导航、存储清理中心、媒体灯箱共 7 大模块全面接入轻量省内存模式 (`#572`), 即时卸载 69 处毛玻璃合成层并切换为双主题高对比实色底板, 同时对齐 32 语国旗滚轮无障碍与指针失焦保护.
- 加固存储清理中心后台回包时的搜索框实例/选区/IME 组词与分类图例焦点原地保护及 Tab 闭环, 并修复媒体灯箱双指捏合锚点缩放与松手光标恢复.
- 升级热力图零分配键序无关对称哈希与 `cacheWrite` 总分闭合, 恢复双分屏 60 层流式子树打字特效隔离, 并加固批量翻译 Single-Flight 锚点异常防串污染与 64 层 `WeakMap` 祖先缓存, 并继续优化.

### English
- Linked 4 persistent shell widgets (tri-state theme switch, status pill, morph toolbar, sidebar account popovers) and 3 fullscreen overlays (command palette, storage center, media lightbox) to Lite Low-Memory Mode (`#572`), unloading 69 `backdrop-filter` layers into high-contrast opaque surfaces and aligning 32-locale wheel accessibility.
- Preserved storage-center search input DOM identity, selection, IME state, and legend focus across background refreshes, and fixed media-lightbox cursor-anchored pinch zoom and drag-release cursor recovery.
- Upgraded heatmap fingerprinting to a zero-allocation order-independent accumulator with `cacheWrite` total closure, restored 60-layer split-pane streaming typing-FX isolation, and hardened Single-Flight translation anchor isolation with 64-level `WeakMap` ancestor caching, with continued optimizations.

## v1.1.87 - 2026-12-26

### 简体中文
- 修复开启外部自定义模型与自动重连时 `GetUserStatus` 引发的自解绑循环 (`#582`), 补齐默认 `autoRebind=false` 首次目录刷新后的无条件重绑闭环、并发停用 `bindGeneration` 死端口防护及回声免疫指数退避.
- 为代码块折叠栏居中小箭头手柄补齐轻量省内存模式联动、`320px` 窄分屏防碰撞居中 Grid、深浅双主题高对比度 (`> 7.0:1`) 与双击/拖拽防误选文本保护.
- 对齐 CloudCode 双窗配额 `Orchestrator (Neon)` 模型合成与过滤回归校验, 并收紧 `acv-native` 条件编译边界实现零警告 Release 构建, 并继续优化.

### English
- Fixed the custom-model `GetUserStatus` self-unbind loop (`#582`), ensuring unconditional post-refresh `SetCloudCodeURL` re-assertion even when `autoRebind` is off, `bindGeneration` liveness guards against dead-port rebinds during `stop()`, and echo-immune exponential backoff.
- Added Lite Low-Memory Mode linkage, a `320px` collision-free three-track Grid, `> 7.0:1` dual-theme contrast, and drag text-selection guards to the code-block collapse center chevron handle.
- Aligned CloudCode dual-window quota pool contracts with `Orchestrator (Neon)` synthesis and gated test-only `acv-native` helpers for zero-warning release builds, with continued optimizations.

## v1.1.86 - 2026-12-26

### 简体中文
- 重构侧边栏「最近会话」分区对齐宿主原生单流滚动、字号、PR/固定/磁盘徽标与单一菜单入口, 新增「最近发送 (`last_user_prompt`)」默认排序及支持自动解冻与轻量模式联动的 `Order-Frozen, Data-Live` 原地防跳刷新 (`#578`, `#579`).
- 将压缩后水合升级为 `14,000 B` 指针模式与 `[Tool streak]` 折叠并 1:1 同步原生 `acv-native` Rust 引擎, 新增内置防死循环硬熔断与异步子代理/后台任务唤醒豁免的 `Stop` 空输出 1-shot 守护及历史托管脚本无损自动升级 (`#580`, `#581`), 并继续优化.

### English
- Rebuilt Sidebar Recent Sessions with native single-stream scrolling, typography tokens, mirrored PR/pin/disk badges, default `Last Sent (last_user_prompt)` sorting, and auto-unfreezing / Lite-Mode-aware `Order-Frozen, Data-Live` in-place DOM updates (`#578`, `#579`).
- Slimmed post-compaction rehydration to a `14,000 B` pointer mode with `[Tool streak]` folding across both Python and native `acv-native` Rust engines, added a loop-safe / async-wakeup-exempt 1-shot `Stop` empty-response guard, and enabled lossless background managed hook upgrades (`#580`, `#581`), with continued optimizations.

## v1.1.85 - 2026-12-26

### 简体中文
- 修复默认 Node 22/24 无 `node:ffi` 运行时下 Windows 媒体同级图库的 `+H` / `+S` 隐藏系统属性过滤与 `>4000` 超大目录单遍流式居中窗口, 对 `>=248` 超长路径及受限环境平滑回退 `opendir`.
- 调和自定义模型多档退化单模型时的孤儿 `baseEffort` / `levelSlots` 清理与干净单槽位模型内联切至 `none` 的 `slug` 恒定锚定, 并支持冲突子槽位自动重分配自愈.
- 对齐独立 `proto-pack-c` 与 `full-session-panel` 内嵌副本的文件热点原处二次点击 Toggle 收起逻辑, 并完善命令面板导航布局切换按钮的单链早停节流校验, 并继续优化.

### English
- Restored Windows `+H` / `+S` hidden/system media filtering and `>4000` single-pass UTF-16LE streaming sibling windows on default Node 22/24 runtimes without `node:ffi`, with seamless `opendir` fallback on `>=248` long paths.
- Reconciled custom-model orphan `baseEffort` / `levelSlots` cleanup on grouped-to-single downgrades with stable `baseEffort` slug anchoring across inline `none` switches and automatic sub-slot conflict healing.
- Synchronized second-click in-place preview toggle dismissal between standalone `proto-pack-c` and `full-session-panel`, and aligned single-timer chained early-stop layout calibration in `command-palette-and-nav`, with continued optimizations.

## v1.1.84 - 2026-12-26

### 简体中文
- 为实时工作步骤翻译器的 `0ms` 思考/工作秒表、动作前缀、子代理消息与动态思考折叠头补齐全部 31 种非英语语言母语级自然语序本地化, 消除非中文界面语言下误回退简体中文的问题并修复同原文重写重翻.
- 协调 HTTPS 代理隧道下官方公网 Webhook 平台域名的本地无外网 DNS 穿透与私网/元数据 IP SSRF 拦截, 补齐冷启动首次告警系统代理异步预热及全路径 `tunnelSocket` 销毁保护.
- 统一收紧 `live-i18n` 与 `live-host` 本地 CDP WebSocket 校验为严格明文 `ws:`、无账密凭据、显式合法端口与精确 IPv4/IPv6 回环地址, 并加固隔离上下文异常/超时分支清理, 并继续优化.

### English
- Added native word-order localization across all 31 non-English languages for `0ms` live thinking/working timers, action prefixes, subagent messages, and collapsible thought headers in `work-steps-translator`, eliminating Simplified Chinese fallback on non-Chinese UIs.
- Reconciled HTTPS proxy tunnel DNS SSRF prechecks for trusted public Webhook platforms under restricted local DNS while blocking private/loopback/metadata IPs and untrusted host errors, paired with cold-start system proxy warmup and full-path `tunnelSocket` teardown.
- Enforced strict plaintext `ws:`, credential-free, explicit-port IPv4/IPv6 loopback validation across `live-i18n` and `live-host` CDP endpoints and hardened isolated-context error/timeout cleanup, with continued optimizations.

## v1.1.83 - 2026-12-26

### 简体中文
- 加固存储清理保险箱两阶段 `staging` 事务在磁盘 I/O 或 `ENOSPC` 中断下的保留列举与原子防覆盖还原闭环, 并补齐 `unlink` 前逐级无软链接、`realpath` 与文件指纹二次 TOCTOU 复核.
- 为后台 Node 运行时探测内联锁定 `windowsHide: true`, 并为插件延迟 `app.asar` 恢复与常驻守护补齐 `.asar` 虚拟路径拦截、外部脚本回退及 `spawn` 异常监听防护.
- 为悬浮球、主会话面板与紧凑右侧栏补齐 Windows `<= -30000` 最小化离屏零样式写入停帧、`focus` 单帧唤醒补绘及轻量省内存模式 (`#572`) 深度联动, 并继续优化.

### English
- Preserved signed two-phase `staging` vault manifests across mid-reclaim I/O or `ENOSPC` interruptions for lossless `COPYFILE_EXCL` recovery of missing files, paired with pre-`unlink` TOCTOU symlink/junction, `realpath`, and file-identity re-verification.
- Enforced inline `windowsHide: true` on background runtime probes and hardened deferred ASAR restore and host-guard daemons with `.asar` virtual-path rejection, external script fallback, and `spawn` error guards.
- Suspended DOM style writes and rAF loops while minimized (`<= -30000`) with single-frame `focus` wake recovery across the floating orb, Full Session Panel, and Compact Right Pane, and linked both panels into `Lite Low-Memory Mode` (`#572`), with continued optimizations.

## v1.1.82 - 2026-12-26

### 简体中文
- 修复 `live-i18n` 通过 CDP 热更新或关闭客户端汉化时未销毁 Electron 隔离上下文 `preload` 旧观察器导致动态文案闪回旧翻译的问题 (`#577`), 并补齐 Antigravity 2.42+ 模型选择器推理档位与 Orchestrator 边界 (`#576`).
- 为实时思考与工作计时标题增加 `0ms` 有界同步本地翻写快路径, 消除读秒更新时的 `240ms` 英文闪烁 (`#574`).
- 加固侧边栏「上下文汇总」锚点防误挂会话行与定位类剥离自愈 (`#573`), 支持透明毛玻璃输入卡 `.surface-composer-card` 流光识别与热重载单例守护 (`#575`), 并继续优化.

### English
- Disposed Electron Isolated Context preload `i18n-runtime.js` observers during CDP hot-updates and disables to stop cross-world translation reverts (`#577`), and added Antigravity 2.42+ model-selector effort/orchestrator boundaries (`#576`).
- Added a bounded `0ms` synchronous local translation fast-path for live thinking/working timer headers to eliminate `240ms` debounce flashes (`#574`).
- Guarded Sidebar Insights anchor mounting against conversation rows and positioning class bleed (`#573`), added glassmorphic `.surface-composer-card` detection and hot-reload singleton cleanup in `composer-glow` (`#575`), with continued optimizations.

## v1.1.81 - 2026-12-26

### 简体中文
- 重构 29 个扩展语言包为共享键表与按需单语种 LRU 懒解析 (`#572`), 桌面渲染包体积缩减约 `5.2 MiB`、国际化模块 V8 常驻堆内存下降 `40%+`, 默认简繁英三语零扩展包解析.
- 为主进程、Sidecar、运行时汉化与 Collector 增加大体积源码瞬态释放、字典空闲回收与历史会话重型缓存主动裁剪 (`#572`).
- 在设置页「外观与主题」顶部新增一键「轻量省内存模式 (关闭动效)」开关 (32 语种覆盖), 一键卸载三大画布光效显存、关闭全局毛玻璃合成层并收紧快照槽位, 同时引入 `120ms` 会话切换错峰防掉帧与 VS Code 小组件作用域修复, 并继续优化.

### English
- Packed 29 extension locale bundles with a shared key table and lazy 2-slot LRU hydration (`#572`), shrinking the desktop renderer bundle by `~5.2 MiB`, cutting i18n V8 resident heap by `40%+`, and keeping default `zh-CN` / `zh-TW` / `en` startup at zero extension `JSON.parse` calls.
- Added transient TTL release for large renderer source buffers, idle eviction for runtime localization bundles, and periodic Sidecar/Collector idle memory trimming (`#572`).
- Added a one-click 32-language `Lite Low-Memory Mode (Disable Motion & Blur)` switch in Appearance settings to unload canvas effects, disable `backdrop-filter` blur layers, and trim frontend snapshot caches, paired with `120ms` view-switch frame coalescing and a VS Code Execution Trace widget scoping fix, with continued optimizations.

## v1.1.80 - 2026-12-26

### 简体中文
- 优化 52/53 周活跃热力图与用量计费中心跨年分桶精度及全部 32 语种月份标题防碰撞布局, 引入 20,000+ 历史账本记录 `O(1)` 签名短路、371 格单一事件委托与零回流复用浮窗.
- 为执行轨迹 `Turn Clips` 新增三级像素宽度文字适配以消除窄块半截数字裁剪, 并为多代理协同面板引入 60+ 代理编队 FNV-1a 短路、事件委托与隐藏容器惰性补绘.
- 为模型测速竞技场与洞察视图新增休眠畸变及离群噪声样本清洗, 配套 FNV-1a 轮询短路与原地无闪烁 DOM 复用, 并继续优化.

### English
- Hardened cross-year 52/53-week Heatmap bucketing and 32-language month header collision avoidance, adding midnight-aware `O(1)` 20,000-entry short-circuits, zero per-cell listeners, and zero-reflow delegated tooltips across Heatmap and Usage & Billing Center.
- Added three-tier pixel-width label fitting on Execution Trace `Turn Clips` to eliminate partial digit clipping, alongside `O(1)` FNV-1a poll short-circuits, event delegation, and hidden/`0x0` deferral for 60+ agent fleets in Agent Collaboration Hub.
- Added physical outlier sample sanitization and FNV-1a in-place flicker-free DOM reuse across Model Speed Arena and Insights views, with continued optimizations.

## v1.1.79 - 2026-12-26

### 简体中文
- 修复长跨度会话下执行轨迹瀑布流时间标尺刻度重叠与同轮次峰值标记重复刷屏问题, 支持多小时 `h:mm:ss` 自适应像素间距、全量保留压缩事件及轨道胶囊优先级防碰撞布局.
- 加固配额看板与左下角侧栏账号浮层数值解析, 严格区分真实 `0%` 耗尽与未采样/瞬态失败空值, 按账号稳态保留上次有效百分比或展示中性 `--` 占位符.
- 消除 Founders Gold 星标解锁卡片五态视觉歧义并防止瞬态网络限流撤销已解锁状态, 保护设置页与账号备注编辑框 (含 IME 组词期) 在后台刷新时的焦点与选区, 并继续优化.

### English
- Eliminated Execution Trace ruler label overlaps and duplicate per-turn cost spike flags on multi-hour sessions via width-aware `h:mm:ss` tick stepping, full compaction retention, and priority-based horizontal flag collision avoidance.
- Hardened Quota Board and Sidebar Account popover parsing to distinguish genuine `0%` exhaustion from unhydrated or transient null payloads, retaining per-account last-valid stale snapshots or neutral `--` placeholders.
- Disambiguated Founders Gold five-state badge visuals so transient network/rate-limit errors never downgrade unlocked status, and preserved active input focus, IME composition, and selection ranges across background settings refreshes, with continued optimizations.

## v1.1.78 - 2026-12-26

### 简体中文
- 为请求账本表、执行轨迹瀑布流与 WizTree 上下文树图引入 2,000+ 步长会话 `O(1)` 签名短路、容器事件委托、隐藏容器惰性跳过与有界缓存回收, 大幅降低稳态轮询重绘开销.
- 为代码折叠居中折线小箭头新增键盘方向键渐进高度步进、`Home`/`End` 快捷开合、AI 流式追加代码期原地平滑更新 (不打断活跃拖拽与已复制绿色胶囊反馈) 以及失焦安全收敛.
- 支持通过 `DevToolsActivePort` Browser WebSocket 管道回退发现主工作台窗口并跳过 `data:` 启动冻结页, 修复系统锁屏或窗口休眠冻结时 `cli.js live` 与 `status` 的诊断提示, 并继续优化.

### English
- Optimized Request Ledger, Execution Trace Waterfall, and WizTree Context Inspector for 2,000+ step sessions with `O(1)` FNV-1a signature short-circuits, container event delegation, hidden/`0x0` lazy deferral, and bounded caches.
- Added keyboard progressive height stepping (`ArrowDown`/`ArrowUp`, `Shift+Arrow`, `Home`, `End`), uninterrupted in-place updates during live AI code streaming, and safe `pointercancel`/`blur` drag recovery on collapsed code block chevrons.
- Added `DevToolsActivePort` Browser WebSocket target discovery fallback, skipped `data:`/splash placeholder pages, and reported accurate `pageFrozen` diagnostics when the desktop window is suspended under OS screen lock, with continued optimizations.

## v1.1.77 - 2026-12-26

### 简体中文
- 合入输入框草稿备份磁盘占用分析与快速清理 (PR #569, #568), 支持顶栏浮层与存储清理中心清理当前会话草稿、孤儿草稿及二次确认清空全部草稿, 配套 SHA-256 回收保险箱一键还原与原地平滑刷新.
- 合入会话书签磁盘持久化与存储 GC 管控 (PR #571, #570), 支持跨随机端口留存、配置同步、Sidecar 路由白名单、WSL2 多根目录离线防误删、跨会话 DOM 隔离与书签抽屉窄屏防溢出布局.
- 补齐存储清理中心草稿、书签及保险箱事务提示的全部 32 种界面语言母语译文, 微调代码折叠小箭头半展开停靠朝向, 并继续优化.

### English
- Merged composer draft backup disk usage inspection and quick cleanup (PR #569, #568) across the topbar storage popover and Storage Cleanup Center with current-session/orphan/clear-all actions, SHA-256 vault undo, and in-place smooth row updates.
- Merged disk-persisted session bookmarks and storage GC governance (PR #571, #570) with port-rotation survival, config sync, Sidecar route allowlisting, WSL2 multi-root offline safety guards, cross-session DOM isolation, and responsive drawer layout polish.
- Completed 32-language native localization parity across Storage Cleanup Center draft, bookmark, and vault transaction notices, refined partial drag-stop chevron orientation on collapsed code blocks, with continued optimizations.

## v1.1.76 - 2026-12-26

### 简体中文
- 将代码折叠栏右侧文字胶囊按钮升级为水平居中的纯折线小箭头手柄, 同时支持轻点一键完整展开/收回与按住上下实时跟手拖拽调节代码高度 (支持中间高度停靠与首尾锁态).
- 优化千步长会话切换延迟 (#516): 净化时间线热缓存指纹并按会话隔离账本纪元, 后台 History Worker 空闲保活延长至 10 分钟并支持单 `.db` 增量索引, 前端快照扩容至 64 槽 6 小时并优化压缩横幅有界检测、星标分片与回合尾标线性对齐.
- 对齐会话视口底部渐隐遮罩全宽边界, 消除出血宽表格滚至输入框上方时的左右两翼露白断层, 并继续优化.

### English
- Replaced the collapsed code block text button with a horizontally centered polyline chevron handle supporting both single-click full toggle and live press-and-drag vertical height scrubbing with intermediate stops.
- Reduced long-session switching latency (#516) by stabilizing timeline hot-cache fingerprints per session, extending History Worker keep-alive to 10 minutes with per-file incremental `.db` indexing, expanding renderer session snapshots to 64 slots / 6h TTL, and bounding DOM compaction/star/turn-footer passes.
- Aligned the conversation bottom fade mask across the full `md-table-bleed` width to eliminate unmasked table wings above the composer, with continued optimizations.

## v1.1.75 - 2026-12-26

### 简体中文
- 修复「Gemini 池最快重置优先」排序混入 5H 短窗口与 Carbon 子池时间戳的问题, 统一按 `shared_gemini_main` 有效 7D 周重置时间升序排列, 同批次 60 秒内按 7D 余量降序比较.
- 合入自动会话状态持久化加固 (PR #567), 独立存储会话状态并保护跨工作区多窗口运行态、退窗 `keepalive` 合并刷盘与云同步拉取安全回滚.
- 为 GitHub Star 解锁验证与实时思考过程汉化新增系统代理冷启动异步预热, 升级翻译双域名健康粘性复用、渐进退避冷却与行内代码整句协同翻译, 并继续优化.

### English
- Fixed Fastest Reset account sorting to rank strictly by active `shared_gemini_main` 7D weekly reset timestamps without 5H short-window or Carbon sub-pool interference, breaking <=60s ties by higher 7D remaining quota.
- Merged auto session status persistence hardening (PR #567) with isolated lock-guarded storage, cross-workspace active-session protection, unload `keepalive` flush rescue, and safe cloud-pull rollback handling.
- Added async system proxy warm-up for GitHub Star verification and live thought translation, introducing sticky healthy translation host reuse, progressive cooldown backoff, and inline-code sentence co-masking, with continued optimizations.

## v1.1.74 - 2026-12-26

### 简体中文
- 为折叠代码块操作栏「复制」按钮新增右锚点固定、自然向左延展的圆角暗橄榄绿胶囊 (`#2E342B`) 与柔和鼠尾草绿纯折线对勾 (`#7FB766`) 平滑淡入淡出反馈动效, 全程零位移不挤跳邻近展开按钮.
- 补齐浅色主题同色相低饱和绿色调自适应、`prefers-reduced-motion` 即时切换、剪贴板失败不伪造成功态保护以及全部 32 种界面语言实时切换对齐, 并继续优化.

### English
- Added a right-anchored, leftward-extending rounded dark-olive (`#2E342B`) copy confirmation animation with a muted sage polyline checkmark (`#7FB766`) and smooth fade-in/fade-out on collapsed code block bars without shifting adjacent expand buttons.
- Added adaptive low-saturation sage colors for light themes, `prefers-reduced-motion` instant switching, honest failure feedback without forged success states, and live switching parity across all 32 UI languages, with continued optimizations.

## v1.1.73 - 2026-12-26

### 简体中文
- 在「账号与额度」Shadow DOM 内补齐顶部刷新按钮旋转规则, 并将单账号与顶部刷新图标统一恢复为连续匀速 `760ms linear infinite` 旋转动画 (保留减少动态效果保护).
- 新增 `data-ag-ac-batch-spinning` 状态协调, 防止重绘或单行收尾提前清除顶部批量刷新转圈, 并继续优化.

### English
- Added scoped shadow-DOM spin rules for the top account refresh button and restored continuous `760ms linear infinite` rotation across row and top refresh icons with reduced-motion support.
- Added `data-ag-ac-batch-spinning` coordination so re-renders and individual row completions never strip batch refresh spinning early, with continued optimizations.

## v1.1.72 - 2026-12-26

### 简体中文
- 图片预览灯箱新增点击中央舞台空白区域与外围暗色遮罩退出查看, 具备防拖拽误关与倍速菜单优先收起保护.
- 为深浅色灯箱弹窗与中央舞台补齐不透明主题基底色与加深毛玻璃遮罩, 消除半透明主题下背后聊天文字穿透问题, 并继续优化.

### English
- Added click-to-close on the blank stage area and outer backdrop in the media preview lightbox with drag-safe and dropdown-first dismissal guards.
- Added opaque dark/light stage backing and deeper backdrop blur so underlying conversation text never bleeds through translucent themes, with continued optimizations.

## v1.1.71 - 2026-12-26

### 简体中文
- 修复同时开启右侧内置浏览器时图片预览灯箱与设置弹窗被压盖的问题. 接入宿主 `wcvBrowser.setPortalOverlayOpen` 引用集合避让并兼容旧宿主 `setOverlayActive` 回退及卸载自动释放.
- 优化图片灯箱连续切图时的避让保持逻辑以消除闪现, 并继续优化.

### English
- Fixed the built-in browser view overlapping the media preview lightbox and settings modal via reference-counted `wcvBrowser.setPortalOverlayOpen` coordination, `setOverlayActive` fallback on older hosts, and automatic release on close or dispose.
- Kept portal overlay active across consecutive lightbox slide opens to prevent flicker, with continued optimizations.

## v1.1.70 - 2026-12-26

### 简体中文
- 将「社交媒体重置」置顶至「账号与额度」最上方并升级为记住折叠状态的大标题卡片 (默认关闭零外部请求), 改用 `announcedAt` 时间差计算精确分钟与小时级相对时间 (#551).
- 新增默认顺序、Gemini 池最快重置优先 (有余量优先且 0% 靠后)、高余量优先与低余量优先四档持久化排序, 支持带 4 种矢量小标签的防 XSS 账号备注、隐私掩码与搜索联动, 并恢复原生插件模式 4 路微错峰并发刷新.
- 统一升级全项目 11 处核心面板与列表为持久 DOM 原地微光刷新与满整圈缓动旋转 + 对勾完成微反馈, 消除整卡重建抽搐、骨架屏塌陷、重复回到底部按钮与额度条 180ms 归零跳变, 并兼容 `prefers-reduced-motion` 与最小化休眠以继续优化.

### English
- Pinned Social Media Resets to the top of Accounts & Quota as a collapsible section with persisted state (off by default with zero external requests) and accurate `announcedAt` minute/hour relative timestamps (#551).
- Added 4-mode persisted account sorting (Default, Fastest Reset with remaining Gemini quota prioritized ahead of 0% pools, High Quota First, Low Quota First), XSS-safe inline notes with four vector tags, privacy masking, search integration, and 4-way micro-staggered concurrent `Refresh All` in native plugin mode.
- Unified 11 core surfaces onto persistent-DOM in-place shimmer refreshes with >=500ms full-turn eased spins and checkmark feedback, eliminating full-card rebuilds, skeleton layout collapse, duplicate Community Lounge scroll-to-bottom buttons, and 180ms zero-drain quota jumps while honoring `prefers-reduced-motion` and minimized zero-GPU sleep with continued optimizations.

## v1.1.69 - 2026-12-25

### 简体中文
- 为 `.ag-ac-partial-history-banner` 及关联 `[hidden]` 元素补齐显式隐藏样式, 修复「账号与额度」页顶部残留空心黄色边框条的问题.
- 强化对话页悬浮提问与书签导航胶囊的挂载守卫, 防止在登录、账号验证及「选择计划」等非会话拦截界面穿透显示.
- 统一规范化官方仓库地址至 `elvisc06/antigravity-context-viewer`, 校准请求缓存命中统计口径, 拦截损坏翻译占位锚点写入缓存, 补齐社区表情回应失败回滚, 并降低思考期与 120Hz 流式输出期间的导航毛玻璃、侧栏监听与代码块扫描开销以继续优化.

### English
- Enforced explicit `[hidden]` suppression on `.ag-ac-partial-history-banner` and companion elements to eliminate the empty amber border box below API Value on Accounts & Quota.
- Tightened conversation-view guards for the floating prompt/bookmark navigation capsule so it never leaks onto login, account-verification, or plan-selection screens.
- Aligned canonical repository references to `elvisc06/antigravity-context-viewer`, refined request cache-hit accounting, blocked malformed translation anchors from persistent caches, added community reaction failure rollback, and reduced 120Hz streaming observer and thinking-state glass overhead with continued optimizations.

## v1.1.68 - 2026-12-25

### 简体中文
- 适配 Antigravity 2.43.1 `thinking-collapsible-trigger` / `thinking-collapsible-content` 兄弟折叠结构与超长思考段落完整键值映射, 修复展开后的思考摘要正文未翻译问题并严格隔离 `planner-response-text` 正式回答 (#563).
- 修复 `/compact` 压缩完成后发送新消息进入 `PreInvocation` 或出现完成横幅时上一轮末尾压缩旋转提示滞留不消失的问题, 并区分手动压缩与自动压缩状态文案.
- 实现忙碌期打字预测 O(1) 零回流短路、实时翻译打字突发让路、顶栏与侧栏浮层思考期毛玻璃降耗及空闲合成层/隐藏画布回收、长会话尾部逆序扫描与折叠精简面板退避休眠以继续优化.

### English
- Added Antigravity 2.43.1 sibling `thinking-collapsible-trigger` / `thinking-collapsible-content` recognition and long-paragraph key preservation for expanded thinking summary translation while strictly isolating `planner-response-text` formal replies (#563).
- Cleared the turn-footer compacting indicator immediately upon compaction completion or next-turn `PreInvocation` / user prompt advancement without waiting for streaming tokens, and differentiated manual vs. auto-compaction labels.
- Delivered busy-host zero-reflow typing predictor short-circuits, typing-burst translation yields, thinking-state topbar/sidebar glass fallbacks with idle compositor and `0x0`/`1x1` canvas reclamation, O(1) reverse turn scanning, and folded right-pane backoff sleep with continued optimizations.

## v1.1.67 - 2026-12-25

### 简体中文
- 为动态光学背景新增均衡省电 / 超低功耗 / 原生高刷三档渲染策略与思考极光硬件平滑缩放, 移除双缓冲保留与 `backdrop-filter` 过渡动画, 并优化输入框流光着色器早退与 `1.5x` DPR 收敛以大幅降低思考态 GPU 占用.
- 在思考结束及输入框流光、打字预测光效空闲隐藏后立即将离屏 WebGL / Canvas 缓冲区归零或缩至 `1x1`, 消除思考后内存长期滞留.
- 将打字光效光标几何读取合并为单帧单次测量、移除击键同步回流并在打字突发窗口期暂停根级极光变量写入与气泡毛玻璃重算, 根除思考时打字掉帧.
- 集成完整面板多轮压缩标记聚合、存储清理失败原子回滚、分栏分割线导航避让 (#559) 及 2.43.1 启动底板层 CDP 跳过与单目标超时隔离以继续优化.

### English
- Added Balanced / Eco Power / Native High-Refresh rendering policies with hardware-upsampled thinking aurora, disabled WebGL `preserveDrawingBuffer` and `backdrop-filter` transitions, and added Composer Glow interior fragment early-exit with `1.5x` DPR capping to cut thinking-state GPU load.
- Reclaimed detached and idle offscreen WebGL/Canvas buffers (`0x0` / `1x1`) immediately after thinking or focus loss to eliminate lingering memory overhead.
- Coalesced typing-FX caret reads to one `rAF` pass per frame, eliminated synchronous keystroke reflows, and paused root aurora variable writes plus historical bubble blur resampling during typing bursts.
- Integrated Full Panel multi-compaction marker aggregation, atomic storage-reclaim rollback, splitter-safe navigation guards (#559), and Antigravity 2.43.1 non-workbench CDP backdrop filtering with continued optimizations.

## v1.1.66 - 2026-12-25

### 简体中文
- 同步新版 Antigravity 2.43.1 全部 30 种客户端语言并完整保留既有 21 种语言 (合计 32 种语言, 含纯矢量圆形国旗滚轮、守护通知、Sidecar 与 VS Code 扩展), 未手动指定时默认自动跟随客户端与系统语言并实时联动.
- 为「最近会话」补齐行内归档与更多操作按钮及完整客户端原生会话右键菜单 (归档、删除、原地重命名、仅固定此对话、固定整个项目、标记为未读/已读、复制对话名称/对话 ID/项目名称、分支会话、分屏).
- 将「批量管理」旁 `Ctrl 扫过即选` 微动提示改为进入批量模式后弹出显示、退出即收起, 并修复侧贴提问悬浮导航条向右收起越界残影问题.
- 支持 2.43.1 大头部会话工作区扫描与双栏 `cascadeId` 解析、工作区音视频预览 `206 Range` 分片与 UTF-16 解码、`.ts` 纯文本安全打开以及状态栏焦点、最小化唤醒和单附件草稿恢复以继续优化.

### English
- Synced all 30 Antigravity 2.43.1 client locales while preserving existing 21 plugin locales (32 total languages across UI dictionaries, circular vector flag wheels, host-guard notifications, Sidecar, and VS Code), defaulting to automatic client/system language following when not manually overridden.
- Completed inline hover actions and full native context-menu parity on Recent Sessions (Archive, Delete, inline Rename, Pin Conversation, Pin Entire Project, Mark Unread/Read, Copy Name/ID/Project, Fork, and Split).
- Switched the Batch Management `Ctrl` sweep hint to display on batch-mode activation only, and added strict right-edge clipping and collapse choreography to the turn-navigation capsule.
- Added 256 KB CLI transcript workspace scanning with `2.43.1` split-pane `cascadeId` support, HTTP `206 Range` media previews and UTF-16 decoding, safe text opening for `.ts` snippets, flat toolbar focus guards, Windows `-30000` wakeups, and single-file attachment restore with continued optimizations.

## v1.1.65 - 2026-12-25

### 简体中文
- 修复长对话回到顶部圆钮在浅色及系统/宿主深浅交叉主题下显示为黑底黑箭头的对比度问题, 并补齐命令面板 `prefers-color-scheme: light` 的深色反向锁定 (#562).
- 修复本地 LS CSRF 轮换在 `callQuotaAutoStart` 中误触发 6 小时账号封禁并支持 `127.0.0.1 / ::1` CDP 双栈回退, 统一 Sidecar `resolvePluginModule` 解析并支持 Windows 右通配符 `NO_PROXY` 与 macOS 缩写 CIDR.
- 在还原旧版补丁 ASAR 前显式停止对应 `host-guard` 守护进程, 并为批量会话管理补齐多账号 CLI `profiles/*` 与 WSL2 目录发现.
- 修复工作区文件树单击正常 HTML 未放行的问题, 隔离 `2.43.1` 双栏 `+` 菜单实例与双栏批量动作坞定位, 重构动态背景读写分离管线并为预测幽灵字挂载 `ResizeObserver` 以继续优化.

### English
- Fixed black-on-black scroll-to-top arrow contrast across host/OS light-dark theme combinations and added dark-theme inverse guards to command-palette `prefers-color-scheme: light` rules (#562).
- Prevented local LS CSRF rotations from triggering 6-hour account blocks with `127.0.0.1 / ::1` CDP fallback, unified Sidecar `resolvePluginModule` lookups, and supported Windows right-wildcard `NO_PROXY` rules and macOS shorthand CIDRs.
- Stopped target `host-guard` daemons before restoring legacy ASARs, and expanded batch session discovery across isolated CLI `profiles/*` and WSL2 directories.
- Restored single-click safe HTML opening in the workspace tree, isolated `2.43.1` split-pane `+` menus and batch docks, refactored dynamic-background DOM marking into a two-phase pipeline, and added `ResizeObserver` tracking to next-prompt ghost text with continued optimizations.

## v1.1.64 - 2026-12-25

### 简体中文
- 新增「上下文占用比例 >= X%」且「空闲等待时长 >= Y 分钟」双条件桌面端自动压缩功能 (默认关闭, 含零抢输入焦点守卫、生成态跳过与 10 分钟防循环冷却, #161).
- 分离 Webhook 日/月预算告警去重键并加固代理隧道 DNS 失败拦截与自建 Bark 短密钥遮罩, 补齐上下文解锁 Worker 路径隔离环境变量同步及 SQLite/Profile 热力图缓存写入口径对齐.
- 修复未打开设置弹窗时 120Hz 流式输出误触发全文档查询的热路径泄漏, 过滤代码块高亮叶子突变与非输入区滚动重测, 支持 `2.43.1` 非焦点分栏虚拟滚动挂载分享按钮并补齐最小化 `focus` 唤醒以继续优化.

### English
- Added dual-condition desktop auto-compaction combining context usage threshold (`>= X%`) and idle wait minutes (`>= Y min`, off by default, with zero focus stealing and 10-minute anti-loop cooldowns, #161).
- Scoped webhook budget deduplication by `daily / monthly` period with fail-closed proxy DNS checks and Bark short-key masking, isolated context-unlock worker state env vars, and reconciled SQLite/Profile heatmap cache-write accounting.
- Short-circuited 120Hz chat mutations when Settings is closed, filtered code-highlight leaf mutations and non-composer scroll reflows, mounted share buttons across unfocused `2.43.1` virtualized split panes, and wired minimized `focus` wakeups with continued optimizations.

## v1.1.63 - 2026-12-25

### 简体中文
- 为 `meter-ledger-export` 与 `requests-table` 补齐 `ide` 三端来源识别与筛选, 并在导出、计费、上下文检视器与右栏会话水位中统一扣减 `inputIncludesCache` 及已含缓存写入.
- 为 `createIdeBridge` 全路由与后台定时器透传隔离 `stateDir / homeDir` 防越权覆盖, 支持 `vscode-webview` 与 IPv6 `[::1]` 视频流票据并改用 Node 原生目录流支持 Windows 超长路径.
- 支持新机带口令 `pull` 加密凭据云备份直接恢复凭据, 递归保留 `settings` 深层本地敏感键并为云同步 HTTP 请求增加总墙钟超时保护.
- 将工作步骤翻译 `TreeWalker` 升级为 `FILTER_REJECT` 整代码块子树 O(1) 剪枝, 修复 `2.43.1` `/c/_new+<uuid>` 分屏槽位映射并统一多模块最小化静默以继续优化.

### English
- Added `ide` source attribution and filtering to `meter-ledger-export` and `requests-table`, and unified `inputIncludesCache` / `cacheCreationTokensIncluded` deductions across exports, billing, Context Inspector, and right-pane watermarks.
- Enforced `stateDir / homeDir` isolation across all `createIdeBridge` routes and timers, added `vscode-webview` and IPv6 `[::1]` video ticket streaming, and replaced Windows `cmd.exe` scanning with native long-path `fs` + `lstat` guards.
- Restored encrypted credentials on fresh-device cloud `pull` with a valid passphrase, recursively preserved deep local secrets on non-credential imports, and added hard wall-clock HTTP timeouts.
- Upgraded `work-steps-translator` `TreeWalker` with `FILTER_REJECT` O(1) subtree pruning, aligned `2.43.1` `/c/_new+<uuid>` split-pane view mapping, and unified minimized sleep guards with continued optimizations.

## v1.1.62 - 2026-12-25

### 简体中文
- 修复共用代理出口触发 `api.github.com` 403 限流且网页回退 TLS 握手断连导致的在线更新失败, 补齐握手断连重试与直连回退、`raw.githubusercontent.com` 独立 CDN 回退及已知目标版本确定性 SHA-256 校验直装 (#560).
- 支持多个中转站/服务商配置同名外部模型时自动附加服务商区分标识并按独立 `slot` 绑定内联思考档位防串台, 同步已保存档位状态并支持 `2.43.1` 双栏触发器与双菜单挂载及 120Hz 消息流快跳.
- 去重 `custom-generation` Claude 流式 `tool_use` 调用并分离外部模型参考单价占位提示, 原子落盘启动器配置与 `bypassed` 代理状态并为 `readExternalToolsIndex` 增加外部 Node SQLite 回退.
- 联动刷新套餐用量芯片筛选合计与 5x 套餐识别, 恢复 Recent-N 侧栏快照缓存并适配 `2.43.1` `__TSR_ROUTER__`, 冻结最小化测速与社区轮询并支持 `[::1]` 本地媒体以继续优化.

### English
- Fixed in-app update failures under shared-proxy GitHub 403 rate limits and TLS handshake disconnects via pre-response retry/direct fallback, `raw.githubusercontent.com` CDN fallback, and known-version deterministic SHA-256 verified installs (#560).
- Disambiguated identical external model names across multiple providers with provider badges and isolated effort `slot` bindings, synced saved inline effort state, and mounted `2.43.1` split-pane menus with 120Hz message fast-skip.
- Deduplicated Claude streaming `tool_use` blocks, separated reference pricing placeholders, persisted launcher records and `bypassed` proxy states atomically, and added external Node SQLite fallback for `readExternalToolsIndex`.
- Synced Usage Billing filter-chip card totals with 5x tier recognition, restored Recent-N sidebar snapshot O(1) caching with `2.43.1` `__TSR_ROUTER__` support, and paused minimized speed/community loops with `[::1]` media allowlisting and continued optimizations.

## v1.1.61 - 2026-12-25

### 简体中文
- 支持 CLI 监控器、启动器与存储体检扫描 `JETSKI_APP_DATA_DIR` 及多账号 `profiles` 目录, 消除相似邮箱目录碰撞并保护 SQLite `.db` 会话文件.
- 为 Remote Control MCP 补齐 Antigravity 2.43.1 `shared_gemini_helium` 瓶颈告警与推荐排序, 并在 `meter-workspace-fs` 中拦截本地运行态令牌与 CLI 凭据读取.
- 支持双模共存状态下 `host-guard` 升级热重启并修复 Windows 尾反斜杠引号转义, 保持社区广场 401 降级缓存槽与增量游标一致.
- 修复 `2.43.1` 双栏非聚焦窗格导出标题串台并保持 `_new` 分叉双栏拓扑, 消除 120Hz Pointer/Mouse 双绑与离屏最小化空跑, 统一环形图、趋势与热力图的 `cacheWriteTokens` 统计并继续优化.

### English
- Added `JETSKI_APP_DATA_DIR` and `profiles` scanning across CLI monitor/launcher and storage stats, prevented email directory collisions, and protected SQLite `.db` session files.
- Added Antigravity 2.43.1 `shared_gemini_helium` advisories in Remote Control MCP and blocked runtime token/credential reads in `meter-workspace-fs`.
- Enabled `host-guard` hot-restarts in dual-coexist mode, fixed Windows trailing-backslash quoting, and stabilized community 401 cache slots and incremental cursors.
- Isolated `2.43.1` split-pane export titles and `_new` branch topologies, deduplicated 120Hz pointer/mouse listeners with minimized sleep/focus wakeups, and reconciled `cacheWriteTokens` across ring charts, trends, and heatmaps with continued optimizations.

## v1.1.60 - 2026-12-25

### 简体中文
- 修复 `live-host` 带查询参数的 POST 路由匹配与热缓存失效, 支持 `[::1]` 回环探活接管及 Sidecar 自定义模型 `stateDir` 隔离.
- 支持 Antigravity 2.43.1 `CORTEX_STEP_TYPE_*` 结构化消息全文检索与 WSL 只读发现, 统一批量管理与检索的默认标签状态目录.
- 记录任务额度实际命中池 `effectivePoolKey` 防止回退主池并发重复记账, 使 `asar-engine` 显式 `stateDir` 优先于宿主自身路径并隔离异地备份 `.unpacked`.
- 保持窗口离屏最小化时 `morph-indicator-toolbar` 动画暂停并收敛 `2.43.1` 双栏辅助标签样式作用域, 支持五额度池其余项聚合、套餐折叠浮层关闭与多语言地区名及 Swarm 看板增量缓存并继续优化.

### English
- Matched query-parameterized `live-host` POST routes via `routePath`, enabled IPv6 `[::1]` loopback health/shutdown probes, and isolated Sidecar custom-model `stateDir`.
- Indexed Antigravity 2.43.1 `CORTEX_STEP_TYPE_*` structured messages with read-only WSL discovery and unified default tag `stateDir` across batch and search modules.
- Tracked `effectivePoolKey` in `meter-task-quota` to prevent fallback-pool double billing and honored isolated `options.stateDir` targets in `asar-engine`.
- Kept minimized `morph-indicator-toolbar` animations paused, scoped `2.43.1` aux-tab styles per `.agy-sheet`, aggregated 5+ quota pools with localized plan region wheels, and cached Swarm JSONL fingerprints with continued optimizations.

## v1.1.59 - 2026-12-25

### 简体中文
- 支持请求明细账本与套餐用量按筛选条件跨热库与冷归档导出 CSV / JSON, 补齐额度新鲜度与部分归档历史提示、并发额度刷新池、每日/每月 USD 费用预算 Webhook 预警 (含 Slack) 及顶栏提示胶囊隐藏开关 (#549).
- 为 `cli.js usage` 新增 `--daily`、`--monthly`、`--since`、`--until` 与 CSV 导出能力, 并升级 21 语抗断连 CLI 浏览器看板 (#548), 继续优化.

### English
- Added filtered CSV and JSON exports for Request Ledger and Usage Billing across hot and cold archives, quota freshness and partial-archive indicators, bounded concurrent account refreshes, daily/monthly USD spend-cap webhook alerts with Slack support, and a dismissible header star pill (#549).
- Added `--daily`, `--monthly`, `--since`, `--until`, and CSV output to `cli.js usage` alongside a localized 21-language resilient CLI Dashboard (#548), with continued optimizations.

## v1.1.58 - 2026-12-25

### 简体中文
- 修复单账号连续使用期间 30 分钟同号硬切段与 3 分钟静态心跳超窗导致的 `unattributed` 误判, 并支持窗口内与补齐权威时间记录的幂等自动恢复 (#558).
- 加固本地 CloudCode 代理环回 Host 与非浏览器来源校验, 异步化会话批量预览并在部分回滚时隔离正常会话, 收敛公共路径、GitHub 请求与单飞缓存模块 (#547).
- 支持 macOS 签名后生成校验原生产物 SHA-256 清单与发布构建证明 (#546), 修复 HTTP CONNECT 隧道访问 IP 目标的 TLS 证书身份保留并增强测试稳定性 (#550), 继续优化.

### English
- Prevented 30-minute same-account session splits and stale 3-minute heartbeat attribution drops during continuous single-account usage, with idempotent recovery for window-verified ledger records (#558).
- Guarded local CloudCode proxy loopback/origin headers, made batch previews asynchronous with scoped partial-delete rescue manifests, and consolidated shared path, GitHub HTTP, and Sidecar single-flight modules (#547).
- Verified post-signing native SHA-256 manifests with release provenance (#546) and preserved IP-literal TLS identity across HTTP CONNECT tunnels (#550), with continued optimizations.

## v1.1.57 - 2026-12-25

### 简体中文
- 为 `--disk-only` 改盘注入模式补齐「配置备份与跨设备同步」全部 8 条路由的 Electron Preload 与主进程 IPC 桥接, 消除导出、导入、快照与同步操作报 `LIVE_BRIDGE_UNAVAILABLE` 的问题 (#557), 并继续优化.

### English
- Bridged all 8 Config Backup & Cross-Device Sync routes over Electron Preload and main-process IPC so export, import, snapshots, and cross-device sync work natively in `--disk-only` ASAR mode without `LIVE_BRIDGE_UNAVAILABLE` errors (#557), with continued optimizations.

## v1.1.56 - 2026-12-25

### 简体中文
- 在自动起跑池枚举中纳入 `shared_gemini_helium` 以渲染看板徽章, 修复多池评估首池超时饿死次池及丢失 `clientModelConfigs` 的问题.
- 为上下文解锁幂等返回补齐外部 CLI 配置自愈与 128k 上限保留, 在存储还原中拦截 `staging` 残留事务并限制解压字节上限.
- 支持项目记忆文件无损保留尾部自定义 Markdown 段落并重算编辑哈希, 补齐记忆弹窗输入法 `Escape` 守卫.
- 升级右键菜单与调色盘的多栏流式缓存、单击普通文件新标签联动、动态背景 `2.43.1` 焦点分栏跟随与长会话消息跳过及社区图片默认分支透传并继续优化.

### English
- Added `shared_gemini_helium` to auto-start quota pools and prevented earlier pool timeouts from starving subsequent pools or dropping `clientModelConfigs`.
- Synced external CLI configs on idempotent context unlocks and blocked `staging` vault restores with `maxOutputLength` decompression caps.
- Preserved trailing custom Markdown in Project Memory files, recomputed edited note hashes, and guarded IME `Escape` keystrokes.
- Upgraded multi-pane caches in Context Menu Hub and Color Picker, focused `2.43.1` split-pane tracking and zero message-walk reflows in Dynamic Background, and explicit branch/cache handling in community uploads with continued optimizations.

## v1.1.55 - 2026-12-25

### 简体中文
- 新增自定义 OpenAI 兼容预测端点的下一句预测与实时补全独立输出 Token 上限及推理强度设置, 并在空正文长度截断时展示本地化提示 (#556).
- 为 `local-api` 补齐 `127.0.0.1` 与 `::1` 双栈 CDP 探测及 WebSocket 分片清理, 修复 `live-i18n` 汉化关闭态单独切换品牌标题的热更新校验.
- 支持 `meter-quota-ledger` 与 `meter-collector` 将 Antigravity 2.43.1 独立 Helium 账单归入 `shared_gemini_helium` 窗口, 统一时间轴回退写缓存统计与记忆路径隔离.
- 为 `typing-prediction-fx`、`composer-glow` 与 `insights-and-views` 升级多栏集合缓存与 48 层深层流式子树跳过, 并在侧栏挂载后挂起 `body` 观察器.
- 阻断浏览独立全屏页时 `typing-predictor` 对 `Tab`/`Escape` 的误拦截与后台请求, 消歧 `2.43.1` `/c/_new+_new` 双新建分栏草稿目标并继续优化.

### English
- Added independent output token limits and `reasoning_effort` settings for custom OpenAI-compatible prediction endpoints with localized truncation diagnostics (#556).
- Added dual-stack `127.0.0.1` / `::1` CDP discovery and WebSocket fragment resets in `local-api`, plus `brandOnly` metadata initialization in `live-i18n`.
- Routed Antigravity 2.43.1 Helium ledger calls to dedicated `shared_gemini_helium` windows, unified timeline cache-write summaries, and isolated `standaloneMemoryPath`.
- Upgraded multi-pane 48-level chat-stream filtering across `typing-prediction-fx`, `composer-glow`, and `insights-and-views`, suspending `body` observers after sidebar mount.
- Prevented `typing-predictor` from intercepting `Tab`/`Escape` on standalone full-page views, disambiguated `/c/_new+_new` split-pane drafts, and delivered continued optimizations.

## v1.1.54 - 2026-12-25

### 简体中文
- 前置过滤工作步骤翻译禁译区以消除 120Hz 流式定时器抖动, 保留路由切换首帧扫描与 Antigravity 2.43.1 双栏可见会话在途翻译.
- 按 `2.43.1` 焦点分栏 `cascadeId` 隔离提问导航计数与跳转, 并在最佳余量切号评分中纳入独立 Helium 与 Carbon 配额池.
- 修正用量计费复合推理档位族名剥离、速度对比汇总桶缓存 Token 透传与 120Hz 滑条节流, 以及 Swarm 拓扑图 `childCid` 寻址与有向连线.
- 校验支持者编号印章写入结果并平滑对齐前端与导出仓库展示 URL 至 `elvisc06`, 加固 `install`/`restore` 状态隔离、Webhook 多群去重、NTFS 空间统计复核与配置同步异常自动回滚并继续优化.

### English
- Bypassed forbidden streaming subtrees in `work-steps-translator` to stop 120Hz timer churn while preserving first-frame and visible `2.43.1` split-pane translations.
- Scoped Question Navigation to the focused `2.43.1` split pane and included independent Helium and Carbon pools in balanced account scoring.
- Normalized compound effort suffixes in Usage Billing, preserved cache tokens with throttled range sliders in Model Speed Compare, and fixed directed edges in Swarm topology graphs.
- Guarded supporter machine-seal writes, aligned repository display URLs to `elvisc06`, and hardened `install`/`restore` `stateDir` isolation, Webhook deduplication, NTFS storage refreshes, and atomic config-sync rollbacks with continued optimizations.

## v1.1.53 - 2026-12-25

### 简体中文
- 校准 CLI 看板今日与本月 Token KPI 统计周期及缓存命中率写缓存分母, 补齐纯 CLI 会话工作区反查与 companion 退出信号解绑.
- 支持 `cloudcode-proxy` 重开时惰性重建 Keep-Alive 直连连接池与探活隧道即时回收, 加固外部 `GEMINI.md` 备份还原与 Windows `py -3` 参数透传.
- 拦截 `evaluateAutoSwitch` 候选刷新后的手动切号与配额重置并发误切, 并在自动切号目标与 Webhook 标签中纳入 `2.43.1` 独立 Helium 配额池.
- 将单轮净写缓存计入右侧栏上下文占用与透视仪轨道, 配对 `2.43.1` 双栏聚焦文件侧栏与动态新分栏代码折叠, 修复请求明细表全局 `Escape` 劫持与设置页监听泄漏并继续优化.

### English
- Separated today and monthly token KPIs with cache-write hit-rate denominators in CLI dashboards, and added `agCliDir/brain` workspace lookup plus companion signal cleanup.
- Lazily recreated direct Keep-Alive agents in `cloudcode-proxy` with probe tunnel cleanup, hardened external `GEMINI.md` backup restoration, and forwarded Windows `py -3` probe args.
- Guarded `evaluateAutoSwitch` against manual switches and quota resets during async candidate polling, and added `2.43.1` `shared_gemini_helium` auto-switch targets and Webhook labels.
- Included net cache-write tokens in per-turn context usage and inspector tracks, paired `2.43.1` split-pane aux tabs and dynamic code-collapse roots, fixed global `Escape` hijacking in `requests-table` and settings listener leaks, and delivered continued optimizations.

## v1.1.52 - 2026-12-25

### 简体中文
- 修复原生设置页开启「达到阈值时自动发送压缩命令」后阈值数字输入框停留在禁用态无法编辑的问题, 并避免输入途中按键抢发保存打断编辑 (#555).
- 继续优化整体流畅性与稳定性.

### English
- Fixed the auto-compact threshold number input remaining disabled after enabling auto-compaction in native Settings and deferred threshold persistence to commit events (#555).
- Delivered continued performance and stability optimizations.

## v1.1.51 - 2026-12-25

### 简体中文
- 锚定单槽位外部模型 `baseEffort` 以保持切换推理档位时 `slug` 恒定, 为 IDE 桥接补齐自动查额门禁、`[::1]` 回环与 `stateDir` 透传.
- 为社区多图并发上传增加串行队列与 409 重试, 闭环原生插件安装器摘要时序并补齐 128 位 IPv6 CIDR `NO_PROXY` 与 HTTP 隧道回收.
- 为下一句预测接入跨账号缓存隔离与 OAuth 刷新原子合并, 兼容 Antigravity 2.43.1 `CORTEX_STEP_TYPE_*` 步骤并按分栏隔离运行态检测.
- 消除 120Hz 流式吐字期 `plugin-gate` 子树重算与 `status-pill` 常驻 `aria-live` 开销, 保护 `2.43.1` 双栏 `_new` 槽位与含点导出文件名并继续优化.

### English
- Preserved stable single-slot custom model slugs across inline effort changes and added auto-quota gates, `[::1]` loopbacks, and `stateDir` propagation in `ide-bridge`.
- Serialized concurrent multi-image community uploads with 409 retries, aligned native plugin marker digests, and added IPv6 CIDR `NO_PROXY` matching with HTTP tunnel cleanup.
- Isolated Next Prompt caches per account with atomic OAuth store merges, `2.43.1` `CORTEX_STEP_TYPE_*` parsing, and per-pane generation scoping.
- Eliminated 120Hz streaming subtree churn in `plugin-gate` and `aria-live` AXTree overhead in `status-pill`, preserved `2.43.1` `_new` split-pane slots and dotted export filenames, and delivered continued optimizations.

## v1.1.50 - 2026-12-25

### 简体中文
- 修复升级后历史手动设定的会话待办状态被默认隐藏的问题, 并在手动设置会话状态时当帧开启侧栏状态图标与顶栏状态标签显示 (#553).
- 修复精简模式下开启或手动设定会话状态后顶栏状态标签仍被模式预设拦截不显示的问题并继续优化 (#553).

### English
- Restored visibility for previously saved manual session statuses across upgrades and auto-activated sidebar status icons and topbar status pills upon manual status assignment (#553).
- Unblocked topbar session status pills in Compact mode and delivered continued optimizations (#553).

## v1.1.49 - 2026-12-25

### 简体中文
- 适配独立面板 Antigravity 2.43.1 双栏会话同步与代理实时开关状态, 修复 MCP stdio 半截分片定帧与 Batch 异常响应.
- 为 `live-host` 补齐 IPv6 `[::1]` 回环支持与看板实例自愈, 优化超 500 张大目录媒体灯箱的居中对称滑动切片.
- 为 `AutoGuard` 接入跨进程 `hooks.json` 文件锁, 限定 Windows 重启仅终止匹配 `ExecutablePath` 的目标宿主进程并加固开机自启转义.
- 拦截 Gist `truncated` 残缺半包解析并联动刷新采集器缓存, 阻断外部模型下拉框 `Escape` 穿透, 过滤紧凑热力图 120Hz 无关滚动并继续优化.

### English
- Synced native Sidecar panels across Antigravity 2.43.1 split-pane routes with live proxy status checks, partial MCP `Content-Length` framing, and batch error replies.
- Added IPv6 `[::1]` loopback support and dashboard self-healing in `live-host`, and centered large-directory sibling media slices around the active item.
- Added cross-process `hooks.json` locking in `AutoGuard`, scoped Windows host relaunches to exact `ExecutablePath` targets, and hardened `autostart` escaping.
- Guarded truncated GitHub Gist pulls with collector cache invalidation, contained External Models dropdown `Escape` events, filtered unrelated 120Hz scrolls in Compact Heatmaps, and delivered continued optimizations.

## v1.1.48 - 2026-12-25

### 简体中文
- 保留 Antigravity 2.43.1 双栏 `/c/_new+<uuid>` 空白槽位顺序并升级主观察器 4 槽 MRU 容器缓存.
- 打通独立 `Gemini Helium` 配额组在 `baseModels` 与多账号快照中的余量映射, 隔离无槽位退役模型单价并钳制多协议缓存 Token.
- 支持本地 API 与 Swarm 探针 IPv6 `[::1]` 环回通信, 复核社区 `gh` 网页授权状态并补齐外部原生 Gemini 步骤翻译协议.
- 优化协同面板激活子页签惰性重绘与草稿横幅局部观察范围, 修复配额看板拾色器失焦销毁与完整面板文件雷达同名碰撞并继续优化.

### English
- Preserved ordered `_new` slots in Antigravity 2.43.1 split-pane routes and upgraded `hostDomObserver` to a 4-slot MRU container cache.
- Propagated dedicated `Gemini Helium` quota percentages across `baseModels` and account snapshots, isolated slotless retired pricing entries, and clamped multi-vendor cache tokens.
- Enabled IPv6 `[::1]` loopbacks across `local-api` and Swarm discovery, verified `gh` web login status with proxy env forwarding, and added native Gemini `generateContent` step translation.
- Deferred hidden Collaboration Hub sub-tab renders, scoped Composer Draft observers to local panes, fixed Quota Board native color-picker `blur` teardown, disambiguated duplicate basenames in Full Panel File Radar, and delivered continued optimizations.

## v1.1.47 - 2026-12-25

### 简体中文
- 合并桌面与 CLI 多数据目录的同会话清理候选与跨目录还原, 补齐追加写步骤目录体积校验与空临时子目录清理.
- 为宿主恢复透传 `stateDir` 并对 `installation.json` 加文件锁增量合并, 补齐 macOS 语言服务重启祖先 PID 保护与 Linux 大小写缓存键.
- 为代理隧道 WebDAV 增加内网与云元数据 SSRF 预检, 支持外部 Webhook 经系统代理投递, 并升级 `5h` 账本窗口校验与 CDP 热汉化同源缓存.
- 消除 120Hz 内核徽章无状态词全页扫描与双栏右屏侧栏观察击穿, 保留双栏切焦点图片画廊队列, 对齐完整面板 `cacheWrite` 水位命中率口径并继续优化.

### English
- Merged multi-directory session cleanup candidates with cross-directory vault restores, append-log size probes, and empty `tasks`/`tmp`/`cache` subtree pruning.
- Propagated `stateDir` in host recovery with file-locked `installation.json` merges, macOS Language Server ancestor protection, and Linux case-sensitive cache keys.
- Added WebDAV proxy-tunnel SSRF prechecks, proxy-aware Webhook delivery, `5h` quota-ledger `windowKey` export validation, and origin-scoped CDP live-i18n caching.
- Eliminated 120Hz Kernel X-Ray wildcard scans and split-pane sidebar observer leaks, preserved Media Lightbox queues across `?focused=` switches, aligned Full Panel `cacheWrite` context ratios, and delivered continued optimizations.

## v1.1.46 - 2026-12-25

### 简体中文
- 为本地代理补齐解压体积上限与轻量级 Brotli 重压缩, 分离上下文覆盖开关状态并修复自定义模型 Responses 多轮文本块类型.
- 为 CLI 会话与锁文件补齐 `0o600` 原子写盘与全子命令 `--state-dir` 隔离, 加固 TLS 探活校验与本地看板无 shell 唤起及 PID 复核.
- 修复构成条多未知分组同键覆盖与语言缓存, 合帧 120Hz 横向滚轮滚动, 清理模型测速与洞察全屏页的闲置全局监听.
- 消除主区 `Ctrl` 悬停命中风暴, 适配 Antigravity 2.43.1 双栏焦点窗格的存储胶囊与书签星标绑定, 保护会话时间线超长瀑布画布并继续优化.

### English
- Bounded CloudCode decompression buffers with fast Brotli recompression, decoupled context-override toggles, and fixed Responses `output_text` parts plus namespaced Claude budget matching.
- Enforced `0o600` atomic CLI session files, full `--state-dir` subcommand propagation, TLS probe verification, and shell-free PID-verified CLI UI browser launches.
- Preserved multiple unknown Context Breakdown groups across 21 locales, coalesced 120Hz horizontal wheel scrolling, and removed idle global listeners in Model Speed Arena and Context Insights.
- Eliminated main-area `Ctrl` sweep hit-test storms, anchored Antigravity 2.43.1 split-pane storage pills and bookmark stars to focused panes, guarded Session Timeline waterfall canvases on long sessions, and delivered continued optimizations.

## v1.1.45 - 2026-12-25

### 简体中文
- 为 `hooks.json` 加入跨流程文件锁并在关闭防沉默提醒时自动还原用户外部脚本备份, 为嵌入式 Python 下载加入 HTTPS 域名白名单校验.
- 为社区后端创建 Issue 与 PR 补齐敏感路径和密钥拦截, 修复 Windows `gh.exe` `--input` JSON 传参与严格代理隧道 Socket 释放.
- 保护原地恢复 `--in-place` 下的宿主 `dist/assets` 目录, 扩展全运行时模块构建指纹并免除 WSL 单用户跨盘同步遍历阻塞.
- 将 `cacheWrite` 纳入账单中心总 Token 与配额单价口径, 修复协同中心输入法搜索锁死与双栏 `+` 菜单误卸载, 断开社区页就绪后的全文档观察器并继续优化.

### English
- Added file-locked `hooks.json` transactions, automatic `.external.bak` restoration on Anti-Silence Nudge disable, and HTTPS redirect whitelists for embedded Python downloads.
- Enforced sensitive-path/token guards on backend Issue/PR submissions, Win32 `gh.exe` `--input` JSON payloads, auth-scoped ETags, and strict-proxy tunnel socket cleanup.
- Protected host `dist/assets` directories during `--in-place` restores, expanded runtime module build hashes, and avoided synchronous `/mnt/*` scans on single-user WSL setups.
- Included `cacheWrite` tokens in Usage Billing totals, preserved active IME search inputs in Agent Collaboration Hub and split-pane `+` menu state, disconnected mounted Community Lounge body observers, and delivered continued optimizations.

## v1.1.44 - 2026-12-25

### 简体中文
- 为主进程 3 条同步与覆盖层 IPC 补齐主帧发送者鉴权, 纳管配置文件监视器释放并为 PDF 导出窗口增加超时销毁护栏.
- 补齐 Antigravity 2.43.1 `Gemini Helium` 任务配额归池与估算历史时间戳保留, 兼容多厂商缓存读取字段计费并阻断切号离线串显.
- 修复自定义套餐保存覆盖其他设置与跨账号串读问题, 为滚轮搜索框加入输入法合成态守卫, 并为双栏顶栏环形 SVG 分配独立渐变 ID.
- 清理关闭态视觉特效的全局监听与流式观察开销, 适配左向多联 4K 屏负坐标阈值, 回收设置页 WebGL 预览资源并继续优化.

### English
- Enforced main-frame sender checks on 3 IPC handlers, tracked host config watchers for clean teardown, and added PDF render timeouts.
- Added Antigravity 2.43.1 `Gemini Helium` task-quota pool mapping, multi-vendor cache-read token accounting, and cross-account fallback guards.
- Preserved existing settings on custom plan saves with per-email isolation, added CJK IME guards to wheel search inputs, and isolated split-pane Morph ring SVG IDs.
- Detached disabled-FX global listeners and observers, raised Windows minimization coordinate thresholds to `-30000` for multi-4K setups, disposed Host Settings WebGL previews, and delivered continued optimizations.

## v1.1.43 - 2026-12-25

### 简体中文
- 补齐工作区只读预览的本机 OAuth 凭据黑名单, 移除侧栏票据 HTML 预览的 `allow-same-origin` 标志, 并支持右键路径剥离 `:L42` 与 `(12, 4)` 行列号后缀.
- 升级 CLI 启动器三阶段账号匹配与跨进程文件锁, 保护 JSONC 外部配置文件不被异常覆写, 并收敛冷启动离线代理探测超时.
- 适配 Antigravity 2.43.1 双栏预测槽位绑定、多视图流式短路与焦点切换队列保活, 保留独立 `Gemini Helium` 池自动计时配置.
- 修复空快照覆盖昨日同刻对比回填额度与夏令时跨日统计, 合并右栏同 `callId` 步骤索引并继续优化.

### English
- Expanded workspace preview credential blacklists, removed `allow-same-origin` from ticketed HTML preview iframes, and stripped `:L42`/`(12, 4)` line suffixes before extension guards.
- Added three-tier CLI account matching and file-locked companion registries, protected JSONC external configs during context-unlock sync, and bounded cold-start offline proxy probes.
- Paired Antigravity 2.43.1 split-pane predictors and multi-pane streaming observers, preserved collapse/translation queues on `?focused=` switches, and retained `shared_gemini_helium` autostart pools.
- Protected daily quota backfill against empty snapshots across DST transitions, merged delayed `stepIndex` records by `callId`, and delivered continued optimizations.

## v1.1.42 - 2026-12-25

### 简体中文
- 为 Win32 PowerShell 回退恢复脚本补齐前置写锁探测, 支持 `config.json` JSONC 容错解析并加固宿主守护 Win32 参数转义与通知 XML 净化.
- 升级侧边栏双栏多视图 120Hz 流式短路并移除 `Shift` 释放重排, 在筛选、最近会话与分支回退跳转中保留双栏结构, 修复状态胶囊跨会话归档按钮复位与悬浮球视口夹紧.
- 支持 Windows 下导出 WSL2 会话日志与 Markdown 标识符无损渲染, 为热力图周/累计视图补齐数据签名短路与宽度缓存复用.
- 为自定义模型网关接入异步解压与孤儿槽位重锚, 收敛本地探测超时、合并 IDE 桥接进程查询并继续优化.

### English
- Added lock-first probing in Win32 PowerShell deferred restore scripts, JSONC config parsing tolerance, and Win32 argv/XML escaping in Host Guard.
- Enabled multi-pane 120Hz streaming short-circuits across sidebars without `Shift`-release reflows, preserved 2.43.1 split-pane routing across sidebar/branch navigation, and fixed cross-session status-pill archive resets and floating-orb viewport clamping.
- Added WSL2 session-export path discovery, word-boundary inline Markdown guards, and `data-sig` short-circuiting across weekly and cumulative heatmaps.
- Migrated custom-model request decompression to bounded async streams, cloned local-API JSONC cache reads, coalesced IDE-bridge PID queries, and delivered continued optimizations.

## v1.1.41 - 2026-12-25

### 简体中文
- 为系统 Node 状态库探测引入正负缓存, 采集历史会话时跳过 `annotations` 全目录扫描, 并异步化系统代理与 WSL 目录探测以消除主线程阻塞.
- 支持服务端拆分的独立 `Gemini Helium` 配额池核算, 隔离额度看板扩展池颜色槽位并对齐精简右栏与侧栏圆环的显式池路由.
- 准确配对 Antigravity 2.43.1 双栏分屏输入框草稿恢复, 将存储清理升级为两阶段保险箱清单事务并统一项目记忆 `CRLF` 归一化.
- 补齐代理网络流背压控制、隧道 `AbortSignal` 销毁与社区讨论鉴权隔离缓存并继续优化.

### English
- Cached external Node SQLite binary resolution, skipped full `annotations` directory scans on uncached session switches, and moved system-proxy and WSL discovery off the main thread.
- Added dedicated `Gemini Helium` quota-pool accounting, isolated extra-pool color slots in Quota Board, and aligned explicit `poolKey` routing across Compact Right Pane and sidebar dual rings.
- Paired Antigravity 2.43.1 split-pane composer drafts per pane, upgraded storage reclamation to a two-phase manifest vault transaction, and normalized `CRLF` project-memory edits and active ledger lock paths.
- Added stream backpressure and `AbortSignal` proxy-tunnel teardown, isolated community feed caches by auth state, and delivered continued optimizations.

## v1.1.40 - 2026-12-25

### 简体中文
- 在「账号与额度」新增默认关闭的 Gemini 全员额度重置公告可选开关与展示卡（#551, 支持 21 种语言与动态 `New` / `v1.1.40` 版本标签, 数据来自 Gemini Resets）.
- 将加密备份导出、预览与导入切换为异步 PBKDF2 非阻塞路径, 加固滚动快照读取校验、并发同步原子合并、无凭据导入本地代理与 Webhook 机密保留及公网同步代理隧道转发.
- 修复 MCP 远控配置目录读取与超限帧分片丢弃, 补齐原生 Sidecar 社区鉴权路由, 并在 Sidecar、命令面板、悬浮导航与媒体灯箱全面适配 Antigravity 2.43.1 双栏分屏焦点解析与原图还原.
- 消除修饰键连发触发的悬浮导航重排风暴与输入法选词误触, 排除批量管理栏对右侧原生辅助面板的误挂载并继续优化.

### English
- Added an opt-in, default-off Gemini global quota-reset announcement toggle and card in Accounts & Quota (#551, across 21 locales with dynamic `New` and `v1.1.40` version tags, data from Gemini Resets).
- Switched encrypted config backup export, preview, and import to non-blocking async PBKDF2, hardened snapshot readability guards, atomic sync state merging, local proxy/webhook secret preservation, and proxy-tunneled cloud sync.
- Fixed MCP remote-control config path resolution and oversized stdio frame draining, added native Sidecar community-auth routes, and aligned Antigravity 2.43.1 split-pane session focus and original media resolution across Sidecar, Command Palette, floating nav, and Media Lightbox.
- Eliminated modifier-repeat floating-nav reflow storms, guarded CJK IME composition keys in Command Palette, excluded right-hand native aux panes from batch bar fallback mounting, and delivered continued optimizations.

## v1.1.39 - 2026-12-25

### 简体中文
- 优化会话时间线、完整面板及 Swarm（升级完整模式左上角悬浮四界面之一的时间线, 支持全轮次耗时展开、2D 自由矩形边界吸附框选、毫秒级深度缩放及因果调用树右侧对齐瀑布流时间条、因果连接线与悬停详情, 并将 21 语界面内的完整工作台统一改名为完整面板）.
- 全项目统一「二次点击原处取消选中与关闭详情」Toggle 交互规范, 覆盖顶栏视图切换、会话时间线、完整面板 12 卡及各统计与社区面板, 并为新增设置项标注动态 `New` 与真实引入版本号.
- 优化对话流式输出期运行状态徽章节点缓存与请求明细表隐藏态 `Escape` 热键隔离, 统一请求排序器字段口径.
- 加固内核调优 Worker 串行隔离与原子备份、CLI 2.43.1 `Gemini Helium` 预算对齐、启动器容灾回退与 AutoGuard 物理路径边界校验并继续优化.

### English
- Improved the session Timeline view (one of the four top-left floating session views in Full Mode) with expanded per-turn clips, 2D free-rectangle magnetic snap selection, millisecond-depth zoom, and row-aligned causal call-tree waterfall bars, connectors, and hover tooltips, while renaming Full Studio to Full Panel across 21 locales.
- Unified second-click toggle deselection and detail-drawer dismissal across the session view switcher, Timeline, all 12 Full Panel cards, Swarm, Community, and analytics panels, with dynamic `New` and introduced-version tags on new settings.
- Cached streaming chat running-badge targets for in-place updates, scoped Requests Table `Escape` handling to visible panels, and aligned request-sorter cache-write and timestamp normalization.
- Hardened enhance-worker isolation and atomic backups, Antigravity 2.43.1 `Gemini Helium` CLI budget resolution, launcher directory/proxy fallbacks, and AutoGuard `realpath` symlink guards with continued optimizations.

## v1.1.38 - 2026-12-25

### 简体中文
- 加固会话批量管理 `EBUSY` 原子回滚、跨进程文件锁合并及 120Hz `Ctrl` 扫动单帧布局合流与最近会话行兼容.
- 增强存储清理中心受管 `brain` 目录与软链安全校验、跨进程 `mtimeMs` 缓存热重载及 2.43.1 双分屏焦点会话同步.
- 建立左侧栏多模块同帧共享 Fiber/Redux 提取缓存, 补齐最近会话子菜单键盘无障碍, 修复超长会话代码块容量淘汰截断残留并完善工作步骤正体中文词库.
- 升级额度自启动损坏状态自愈与 2.43.1 `Helium` 轻量探测选型、上下文解锁按路径分桶缓存、原生安装器轻量文件锁探测及大体积 Swarm 看板尾部流式读取并继续优化.

### English
- Hardened atomic backup rollback, cross-process file locking, and single-frame 120Hz `Ctrl` sweep positioning in Session Batch Manager.
- Enforced managed `brain` path and symlink guards, `mtimeMs` cache hot-reloading, and Antigravity 2.43.1 focused split-pane session resolution in Storage Cleanup Center.
- Added single-frame shared Fiber/Redux sidebar extraction caching, recent-sessions submenu keyboard navigation, LRU code-block collapse cleanup, and Traditional Chinese work-step localization.
- Improved Quota Autostart state self-healing and `Helium` pool probing, bucketed Context Unlock process caching, lightweight deferred ASAR lock probing, and tail-window Swarm `board.jsonl` streaming with continued optimizations.

## v1.1.37 - 2026-12-25

### 简体中文
- 加固多账号自动切号单飞锁与切号提交纪元防回滚, 支持 Antigravity 2.43.1 `helium`/`carbon` 独立池规则持久化, 并支持 `hostGuard` 双模共存健康状态对齐与文件锁释放后自动追新升级.
- 修复外部模型 SSE 流式输入计费覆盖与中断归账、Keepalive 断流错误帧闭合、多档分组思考模型快切 `Off` 及 2.43.1 `Gemini Helium` 子代理槽位推断.
- 优化热力图、账单中心与模型测速擂台的跨年/夏令时日期分桶准确性及 120Hz 悬停单帧合流防同步回流.
- 完善双分屏会话导出与 2.43.1 `CORTEX_STEP_TYPE_*` 结构化消息及压缩摘要导出、轮次分支观察器短路、项目记忆双分屏与 `Esc` 草稿保护及继续优化.

### English
- Hardened multi-account auto-switch single-flight locking, switch-commit epoch guards, Antigravity 2.43.1 independent pool rule persistence, and lock-safe `hostGuard` version catch-up upgrades.
- Fixed external model SSE input-usage preservation and abort accounting, keepalive error-frame closure, grouped thinking `Off` quick-switching, and `Gemini Helium` subagent slot inference.
- Improved cross-year/DST calendar accuracy and 120Hz hover frame coalescing across Heatmap, Usage Billing Center, and Model Speed Arena.
- Enhanced split-pane session export and 2.43.1 `CORTEX_STEP_TYPE_*` structured step/compaction export, Turn Branch observer filtering, and Project Memory split-pane and `Esc` draft protection with continued optimizations.

## v1.1.36 - 2026-12-25

### 简体中文
- 精简顶栏为「对话 | 时间线 | 完整工作台 | Swarm | ...」一体化胶囊（移除上下文解剖与请求流谱页签并将右侧更多按钮收进同一胶囊）, 修复 Antigravity 2.43.1 更新重启（`--updated`）后原生 `sidecar` 与 `hostGuard` 守护共存自动装回.
- 新增社区讨论编辑器 `Ctrl+V` 粘贴剪贴板图片、文件拖放与本地选图自动上传并即时渲染预览与跟帖图片, 保留 HTTPS 链接输入兜底.
- 优化 macOS 120Hz 思考流期间悬浮层毛玻璃合成降载与光效 30fps 节流稳帧以降低 GPU 占用; 为应用内更新新增 GitHub API 限流提示与按版本标签直拼下载兜底, 修复 Linux `relaunchDesktopHost` 代理脚本换行拼接并强化 `custom-models.js` 等 sidecar 依赖清单门禁.
- 补齐 Antigravity 2.43.1 `Gemini Helium` (`m556`-`m559`) 计价与精简主力池识别、跨周期额度重置分段归因、账本单条损坏记录容错与 SQLite 账号分区同步、Windows 实体滚轮 3D 国旗语言步进及继续优化.

### English
- Streamlined the session topbar into a unified `Chat | Timeline | Full Studio | Swarm | ...` capsule and fixed native `sidecar` + `hostGuard` post-update (`--updated`) auto-recovery coexistence on Antigravity 2.43.1.
- Added direct `Ctrl+V` clipboard paste, drag-and-drop, and file-picker image uploads with live preview and thread rendering in Community discussions.
- Reduced macOS 120Hz thinking-state GPU usage via streaming `backdrop-filter` calming and 30fps glow throttling, added rate-limit guidance and deterministic tag asset URL fallbacks for in-app updates, fixed Linux `relaunchDesktopHost` POSIX newline joining, and enforced mandatory sidecar dependency manifest checks.
- Completed Antigravity 2.43.1 `Gemini Helium` (`m556`-`m559`) pricing and compact pool matching, two-segment quota reset attribution, single-record ledger fault isolation with SQLite partition syncing, and Windows line-mode mouse wheel stepping on the 3D flag roller with continued optimizations.

## v1.1.35 - 2026-12-25

### 简体中文
- 新增左侧栏「最近会话」Top-N 动态滑窗与原生自定义菜单融合 (#538 / PR #539), 升级批量管理 3 模式 `Ctrl`/左键扫动连续多选与键帽微动画引导, 重构存储清理中心圆角主题复选框并消除统计卡单字孤行折行.
- 严格隔离提问导航浮条与最大化底部 `Ask anything` 浮动框防跨页穿透, 落地窄留白 `16x40px` 贴边拉耳自动折叠与无滞留归位 (#540 / PR #541)、书签星标动态会话绑定 (#536 / PR #537)、收藏星一次性永久引导及代码块原生头部快捷操作与安全打开门禁 (#542 / PR #543).
- 修复全景看板框选详情抽屉紧贴当前视口右侧消除下方黑洞, 为全部设置项标注真实引入版本号与动态 `New` 角标, 统一全局缓存命中率公式并在 Antigravity 2.43.1 下加固 `acv-native` `FILE_SHARE_DELETE`、16 MiB 有界流式读取、macOS 启动器与继续优化.

### English
- Added the sidebar Recent Sessions top-N sliding window (#538 / PR #539), 3-mode `Ctrl`/drag sweep multi-select with compact keycap hint in Batch Manage, and theme-aligned custom checkboxes in Storage Cleanup.
- Isolated chat-only floating nav and maximized composer from standalone pages, added `16x40px` edge-ear prose-gutter auto-collapse (#540 / PR #541), dynamic bookmark star session binding (#536 / PR #537), one-time persistent star guidance, and native `.md-code-surface` header code-block quick actions with safe snippet opening (#542 / PR #543).
- Anchored range-selection inspector drawers to the active viewport right edge, added per-setting introduced version tags and auto-expiring `New` badges, unified cache hit-rate formulas, and hardened `acv-native` `FILE_SHARE_DELETE` and 16 MiB bounded JSONL streaming on Antigravity 2.43.1 with continued optimizations.

## v1.1.34 - 2026-12-24

### 简体中文
- 统一应用内更新网页回退解析器 (`parseExpandedAssetsHtml` / `parseLatestReleaseHtml` / `parseReleasesAtom`) 对 `OFFICIAL_REPO_ALIASES` 新旧官方仓库路径的校验 (#535).
- 为 `meter-cli-companion` 新增 `acp`/`mcp` 与无 TTY 管道零轮询透传模式并移除无控制台 `cmd.exe` 标题派生, 彻底消除多并发 ACP 会话内存膨胀, 并完成 Antigravity `2.43.1` 客户端兼容性验证与继续优化.

### English
- Aligned `parseExpandedAssetsHtml`, `parseLatestReleaseHtml`, and `parseReleasesAtom` with `OFFICIAL_REPO_ALIASES` for reliable web-fallback updates across repository redirects (#535).
- Enabled zero-poll passive passthrough for `acp`/`mcp` and headless non-TTY `meter-cli-companion` invocations, verified Antigravity `2.43.1` compatibility, and delivered continued performance and stability optimizations.

## v1.1.33 - 2026-12-24

### 简体中文
- 加固本地媒体预览祖先重解析点白名单校验与同视频流端口复用、工作区跨目录敏感私钥路径黑名单与空闲预览端口回收、MCP 大帧同步与异步启动判错及解锁 Worker 串行隔离.
- 补齐跨账号任务分段独立并发重叠计算与结算快照单调校验、切号额度兜底防跨号回填、下一句预测 429 冷却无条件生效、步骤翻译脱锚防跨文件串词缓存及流式思考尾部追加完整重译.
- 实现原生设置液态玻璃标签脱离 DOM 自动销毁全局监听、导航对齐命中缓存跳过同步回流、追问粒子隐藏休眠及存储清理中心搜索框保焦点局部刷新与双弹窗循环焦点环, 继续优化整体流畅性与稳定性.

### English
- Enforced strict ancestor junction whitelists and video ticket reuse in media preview, sensitive credential path blocks and idle server cleanup in workspace FS, MCP stdio large-frame guards, and serialized unlock Worker tasks.
- Added per-segment task concurrency across account switches, account-scoped quota fallbacks, unconditional CloudCode 429 cooldowns, cross-file cache-poisoning guards in step translation, and full re-translation on streaming suffix appends.
- Auto-disposed detached settings pill listeners, skipped `getBoundingClientRect` reflows on nav-align cache hits, suspended hidden particle loops, and preserved search input focus with `Tab` focus traps across Storage Cleanup and Batch modals alongside continued performance and stability optimizations.

## v1.1.32 - 2026-12-24

### 简体中文
- 将 `live-host` 页面探测缓存改为同源签名消除切会话重复 CDP 探针, 加固 Sidecar 启动信号收敛、切模式纪元防重注入与单飞 LRU 缓存, 升级 `host-guard` 排他锁与 `inno_updater.exe` 识别、全局文件锁残锁自愈及 WSL2 单引号安全转义.
- 实现社区讨论按帖隔离加载序号与发帖写纪元防抹除、实时弹幕原区与克隆区 `50%:50%` 对称注入与克隆禁焦, 配额活动看板隐藏态挂起滚动捕获与延迟重绘并为插件总门控补齐纪元守卫.
- 校准多联 4K 副屏 `<= -30000` 最小化阈值、悬浮球贴边比例缩放与动画中途落点采样、变形顶栏收起子按钮禁焦与方向键导航及右栏分屏 `24px` 滞回防抖, 继续优化整体流畅性与稳定性.

### English
- Eliminated redundant CDP probes across same-origin SPA session switches, hardened Sidecar mid-boot shutdown, `mountModeEpoch` guards, and LRU read caches, and upgraded exclusive `host-guard` locks, `inno_updater.exe` detection, stale file-lock recovery, and POSIX-safe WSL2 quoting.
- Isolated Community Hub load sequences and mutation epochs per thread, paired symmetric `50%:50%` live danmaku insertions with `tabIndex=-1` clones, suspended Quota Activity scroll hooks while hidden, and added transition-epoch guards to `plugin-gate`.
- Supported left-side multi-4K displays (`<= -30000`), edge-proportional floating-orb scaling, non-focusable collapsed toolbar sub-buttons with arrow-key navigation, and `24px` split-width hysteresis with continued performance and stability optimizations.

## v1.1.31 - 2026-12-24

### 简体中文
- 在严格不越出 `256px` 最小左侧栏边界 (`186px → 248px`) 前提下将顶栏三态主题切换胶囊优化至 `62×26 px` (#531 / #532), 支持状态筛选面板下的批量多选与 9 态批量修改/清除会话状态及一键无损撤销 (#533 / #534), 收紧空框打字预测与追问全局 `Tab` 门禁不劫持非编辑器控件焦点并补齐动态背景 WebGL 丢失恢复与双滚轮防粘连.
- 升级 CLI-UI 看板为全字段 HTML 转义与事件委托并补齐回环 `Host`/CSRF 鉴权, 修复 Windows 含括号目录 CLI 启动脚本语法退出与三平台 `spawn` 异常监听, 加固会话导出扩展名约束与 GitHub 设备流取消纪元防回写.
- 升级 ASAR 流式临时文件原子封包与缺失 `unpacked` 完整性校验、回环 `local-api` 跨分片 UTF-8 解码与 WebSocket 帧长上限及跨时区对账与夏令时午夜账本对齐, 继续优化整体流畅性与稳定性.

### English
- Enlarged the compact topbar tri-state theme switch to `62×26 px` strictly inside the `256px` minimum sidebar bound (#531 / #532), enabled status-filtered batch multi-select and 9-state batch status editing with lossless undo (#533 / #534), prevented empty-composer ghost suggestions from hijacking non-editor `Tab` focus traversal, and added WebGL context-loss recovery plus wheel drag resilience.
- Hardened CLI-UI with escaped `dataset` delegation and loopback `Host`/CSRF validation, fixed parenthesized Windows CLI batch paths and cross-platform detached `spawn` error handling, and added format extension locks to session export plus cancellation epochs to GitHub device-flow auth.
- Added streaming atomic ASAR packaging with missing-`unpacked` checks, multi-chunk UTF-8 `local-api` decoding with CDP WebSocket frame bounds, and timezone/DST midnight ledger alignment with continued performance and stability optimizations.

## v1.1.30 - 2026-12-24

### 简体中文
- 修复侧栏 3D 国旗语言滚轮失焦拖拽粘连与账号按钮嵌套并实现三步 `Tab` 直达, 合并快捷置顶单链轮询防连点反转, 移除侧栏双模块全局 `pointermove` 同步回流并补齐状态胶囊全键盘导航.
- 保护项目记忆编辑期未保存草稿不被后台刷新或切语言清空, 补齐提单门户授权代次防回写、右键子菜单触发行定锚与 Shadow 弹窗焦点环及流式嵌套代码块外层自动解折.
- 补齐 SOCKS5 代理 IPv6 `ATYP=0x04` 二进制编码与统一超时销毁、Webhook 发送成功后扣减冷却与短密钥脱敏、Windows `:L42` 行号文件定位兼容及原生插件无 BOM 原子写入与失败回滚, 继续优化整体流畅性与稳定性.

### English
- Hardened the 21-flag 3D language wheel with pointer-capture recovery, `aria-activedescendant` 3-stop Tab focus, and unnested account actions, unified quick-pin timers, removed global `pointermove` reflow scans, and added full keyboard navigation to Status Pills.
- Preserved active Project Memory `textarea` drafts across background refreshes, added auth-epoch guards to the Issue/PR portal, anchored context submenus to trigger rows with Shadow dialog focus traps, and auto-detached outer collapse bars on streaming nested `pre` blocks.
- Added SOCKS5 IPv6 `ATYP=0x04` encoding and deadline socket cleanup, committed Webhook cooldowns only after HTTP delivery with expanded path/hash masking, supported `:L42` suffixes on Windows file reveal, and hardened BOM-free native plugin rollbacks with continued performance and stability optimizations.

## v1.1.29 - 2026-12-24

### 简体中文
- 为插件内部检查更新与下载安装包新增代理网络支持, 在版本更新设置卡片内提供自动系统/插件代理 (含失败回退直连)、自定义 HTTP/SOCKS5 代理与仅直连三种模式并打通全链路下载透传 (#530).
- 对齐三端清单版本一致性校验并继续优化整体流畅性与稳定性.

### English
- Added proxy-network support for in-app update checks and package downloads, providing Automatic system/plugin proxy detection (with direct fallback), Custom HTTP/SOCKS5 proxy input, and Direct mode right inside the update settings card (#530).
- Aligned manifest version parity checks with continued performance and stability optimizations.

## v1.1.28 - 2026-12-24

### 简体中文
- 修复输入框选取 `/` 斜杠或 `@` 提及补全菜单按 `Enter` 时误启动悬浮球 TTFT 首字计时与发送流光的问题, 补齐发送快捷键模式与输入法组合态校验 (#524 / #526).
- 升级会话顶部状态胶囊与侧边栏自动监测为多态有限状态机 (FSM), 完整覆盖进行中、待确认、异常阻塞、暂停与已完成终态并保护手动标注优先级 (#525 / #527).
- 加固单张上传图片高清原图渐进升级并解除思维链单行工作步骤内联图片画廊水平截断, 同时完整保留灯箱触控板双指捏合与光标锚点缩放并继续优化整体流畅性与稳定性 (#528 / #529).

### English
- Guarded floating-orb TTFT timers and composer send glow against `Enter` keydowns inside `/` slash and `@` mention completion menus, honoring send-shortcut modes and IME composition guards (#524 / #526).
- Upgraded automatic session status detection in the top status pill and sidebar to a deterministic multi-state FSM covering running, waiting-approval, error, paused, canceled, and completed turns with manual-override protection (#525 / #527).
- Hardened single-image HD progressive upgrades and escaped thinking-step inline image galleries from horizontal truncation while retaining trackpad pinch-to-zoom lightbox scaling and continued performance and stability optimizations (#528 / #529).

## v1.1.27 - 2026-12-24

### 简体中文
- 修复外部模型保存漏存 `thinking`/`budget`/`codex` 与快捷切换思考等级篡改 `deepseek` 协议、重写品牌 SVG 唯一渐变 ID 防变黑, 并加固支持者 Star 验证 (兼容 `@用户名`/主页链接、`elvisc06` 仓库改名回退、复用已授权令牌与 `gh` CLI 突破共享 IP 限流及代理失败直连重试).
- 修复继续打字误清已绑草稿附件与中文输入法切会话 `isComposing` 停存, 新增媒体灯箱触控板双指捏合与光标锚点缩放, 补齐导出弹窗转义与 `afterprint` 保帧及十二卡工作台指针捕获、窄屏双列防锁死与轮次分支跨会话防强跳.
- 修复 IDE HTTP 桥接跨 TCP 分片截断 UTF-8 中文、VS Code 扩展切会话刷新代次门控与记忆回注行首对齐及结构化消息提取, 继续优化整体流畅性与稳定性.

### English
- Preserved `thinking`/`budget`/`codex` fields and `deepseek` protocols in external models, assigned unique SVG gradient IDs per cloned brand icon, and hardened supporter Star verification across `@handle`/profile URLs, `elvisc06` rename fallbacks, local GitHub token / `gh` CLI rate-limit recovery, and direct-connection proxy fallback.
- Preserved bound composer draft attachments on typing, reset IME `isComposing` across session switches, added trackpad pinch-to-zoom and cursor-anchored lightbox scaling, and hardened Session Export escaping/`afterprint`, 12-card Studio pointer capture/24-grid math, and non-disruptive turn branching.
- Fixed multi-chunk UTF-8 decoding in `ide-bridge`, VS Code session-switch epoch gating, and line-aligned/structured memory rehydration, with continued performance and stability optimizations.

## v1.1.26 - 2026-12-24

### 简体中文
- 统一批量管理与全文检索的 `session_user_tags_v1.json` 存储结构并支持热重载, 新增会话增量索引尾部锚点回退检测与 `force` 排队, 加固批量迁移路径边界与 SQLite 流式账本繁忙锁退避重试.
- 解耦 Sidecar 本地快照刷新与远端手动查额度门禁并补齐代次守卫, 实现热力图浮层动态尺寸防越界、计费中心保 Canvas 局部更新与跨屏高 DPI 重绘、全页视图返回对话滚动焦点还原及右栏文件 Tab 保存保持光标与独立键盘关闭按钮.
- 消除额度看板与模型竞速在深层隐藏态下的动画帧空转与同步回流, 修复特殊字符模型 ID 渲染兼容并继续优化整体流畅性与稳定性.

### English
- Unified `session_user_tags_v1.json` schema across batch and search modules with `mtimeMs` hot-reload, added tail-anchor rollback detection and queued `force` rebuilds for incremental search indexing, and hardened batch migration path containment and SQLite `SQLITE_BUSY` streaming retry guards.
- Decoupled Sidecar local snapshot refreshes from manual remote quota probes with epoch gating, added dynamic heatmap tooltip sizing, preserved Canvas instances with DPR listeners on billing toggles, and restored native chat scroll/focus across full-page views and `Ctrl+S` file-tab saves.
- Eliminated hidden-panel `requestAnimationFrame` and synchronous reflow churn across Quota Board and Model Speed Compare, fixed special-character model ID lookups, and continued performance and stability optimizations.

## v1.1.25 - 2026-12-24

### 简体中文
- 修复悬浮额度窗与标签栏指针捕获粘连、弹窗重入双触发 `Escape` 与焦点逃逸、面板切语后代码块操作栏与思考步骤翻译缓存未即时切换及分屏提问导航胶囊动态尺寸观察重绑, 并统一配置备份定制复选框与后台弹幕零空转休眠.
- 加固切号凭据、热会话印记与 CLI 设置并发 `0o600` 原子写入、账号页刷新额度代次守卫、大响应流式背压保护、异步 `PBKDF2` 云同步远端防误覆盖检测及 Remote Control 隔离实例 PID 锁与停止工具.
- 继续优化整体流畅性与运行稳定性.

### English
- Fixed floating quota window and tab-strip pointer-capture sticking, modal re-entry `Escape` listener leaks and focus trapping, live language updates across mounted code-block actions and work-step translation caches, dynamic split-pane `ResizeObserver` rebinding, custom checkbox alignment, and zero-CPU background danmaku sleep.
- Hardened `0o600` atomic persistence across account credentials, live-session stamps, and concurrent CLI settings merges, generation-gated manual quota refreshes, `>16MB` proxy streaming backpressure, async `PBKDF2` cloud-sync `ERR_REMOTE_NEWER` protection, and isolated Remote Control PID lifecycle management.
- Continued performance and stability optimizations.

## v1.1.24 - 2026-12-24

### 简体中文
- 新增配置一键备份导出导入 (支持 AES-256-GCM 凭据加密)、本地 10 份滚动安全快照回滚及本地同步目录 / GitHub 私有 Gist / WebDAV 三通道跨设备云同步并对齐 21 国语言 (`7,887` 键) (#523).
- 深度根治千步历史长会话切换间歇性 2 秒停顿 (#516): 主进程移除 `did-start-loading` 误复位、过滤子框架页内导航、统一 60 秒零 IPC 冷却并补齐 `trigger`/`ipcMs` 诊断日志, 渲染层打通单窗格切会话 `sessionSnapshotCache` 锚点命中、有界压缩横幅扫描、长会话尾标 6.5ms 帧预算分片、9 路子模块观察器聊天子树 O(1) 短路 (`73.55ms -> 0.56ms`), 采集器新增 32 槽指纹热缓存 (`173.65ms -> 0.31ms`), 并在 `Ctrl+K` 内置一键复制零隐私脱敏切会话耗时报告.
- 打通手机端 Remote Control 多账号动态 MCP 设置开关与免重启拉起备用账号独立 `agy --remote-control` 实例及 Webhook 脱敏重连通知 (#242).

### English
- Added Configuration Backup Export/Import (with AES-256-GCM credential encryption), 10-slot rolling local snapshot rollback, and 3-channel cross-device sync (Custom Folder, private GitHub Gist, WebDAV) across 21 languages (`7,887` keys) (#523).
- Eliminated historical long-session switch stalls (#516) via main-process 60s zero-IPC cooldown armor (`did-start-loading` reset removal, subframe filtering, `trigger`/`ipcMs` logging), single-pane `sessionSnapshotCache` anchor hits, bounded compaction text extraction, 6.5ms time-sliced turn footers, 9-module `MutationObserver` chat-burst isolation (`73.55ms -> 0.56ms`), a 32-slot collector fingerprint LRU cache (`173.65ms -> 0.31ms`), and a `Ctrl+K` zero-PII redacted switch timing profiler.
- Delivered dynamic `custom_plan_v1.json` MCP toggles and `launch_account_remote_control` isolated backup-account Remote Control launching + redacted Webhook notifications (#242).

# v1.1.23

<details open>
<summary><b>简体中文</b></summary>

### 本次提供以下安装包

- **插件版** `antigravity-context-viewer_1.1.23_plugin.zip`. 跨平台通用, 解压后目录名为 `context-viewer`, 放入 `~/.gemini/config/plugins/` 后在 Antigravity 左侧 Customizations / Plugins 中启用即可.
- **旧版自动更新兼容包** `antigravity-context-viewer_1.1.23_native-plugin.zip`. 供留在 `context-meter` 文件夹的旧版插件应用内自动更新使用. 手动下载插件版请优先选择上方的 `_plugin.zip`.
- **标准版** `antigravity-context-viewer_1.1.23_<os>_<arch>.zip`. 保持原有安装与使用方式.
- **VS Code 扩展包** `antigravity-context-viewer_1.1.23.vsix`. 供 Visual Studio Code 通过 `code --install-extension` 或从 VSIX 安装使用, 并写入同一份 `checksums.txt`.

### 主要更新

- **移除全局 `body:has()` 布局树重算瓶颈、宿主字体 5 秒 TTL 缓存与非主框架加载守卫 (#521, #515)**. 移除 `command-palette-and-nav.js` 中 11 条全局 `body:has(...:not([hidden]))` 选择器, 改用根节点轻量属性 `html[data-ag-nav-obscured="true"]` 驱动零延迟隐藏, 实测 3 秒 `UpdateLayoutTree` 耗时从 `414.1ms` 降至 `29.8ms` (下降 `92.8%`, 单次最大重算元素从 `6,311` 降至 `20`). 同时为 `syncHostTypographyCssVars()` 增加 5 秒 TTL 缓存 (支持主题变更即时失效刷新) 跳过高频重复 `getComputedStyle(document.body)`, 并在 `lib/meter-main.js` 的 `onDidStartLoading` 中增加 `wc.isLoadingMainFrame() === false` 守卫以防子框架加载击穿 60 秒页内探活冷却.
- **虚拟列表逐帧稳像提问跳转、单调去重星标与贴边收起态悬停滑出 (#520, #522)**. 过滤嵌套在 `user-message` 内的 `user-input-step` 消除双星标与双倍计数, 修正增量队列保持正向单调 `data-ag-step-index`, 新增视口感知 `resolveNavigationTarget` 与 900ms 逐帧追踪稳像滚动 (免疫虚拟列表顶部旧消息卸载导致的 `scrollHeight` 骤减冲底, 到顶自动触发加载更早历史并续跳, 21 语 `7,787` 键同步补齐边界轻提示), 支持文档级 `.ag-msg-star` 点击收藏、贴边收起态鼠标靠近自动滑出展开 (`hover-to-peek`, 离开 500ms 平滑收回) 以及 `document.hidden` 后台静默跳过几何重算 `rAF` 调度.

### 致谢

- Antigravity 界面汉化基于 Antigravity-Chinese-Localization. 感谢 aabbWei 与 antigravity-cn-community 贡献者, 以及提交高性能与交互打磨 PR 的 zhoujinha (#521)、liujunchao-nju (#520) 与 wzdxhd (#522).

</details>

<details id="v1123-en">
<summary><b>English</b></summary>

### Included Packages

- **Plugin Edition** `antigravity-context-viewer_1.1.23_plugin.zip`. Cross-platform bundle extracting to `context-viewer/` inside `~/.gemini/config/plugins/` and activating from Antigravity Customizations / Plugins.
- **Legacy Auto-Update Compatibility Bundle** `antigravity-context-viewer_1.1.23_native-plugin.zip`. Used for in-app auto-updates from older plugin installs remaining in the `context-meter` folder. For manual downloads, choose `_plugin.zip` above.
- **Standard Edition** `antigravity-context-viewer_1.1.23_<os>_<arch>.zip`. Preserves the standard installation flow.
- **VS Code Extension** `antigravity-context-viewer_1.1.23.vsix`. Installable in Visual Studio Code via `code --install-extension` or Install from VSIX, included in `checksums.txt`.

### Highlights

- **Zero `body:has()` Layout-Tree Thrashing, 5s TTL Host Typography Cache & Main-Frame Loading Guard (#521, #515)**. Replaced all 11 global `body:has(...:not([hidden]))` rules in `command-palette-and-nav.js` with a lightweight root attribute `html[data-ag-nav-obscured="true"]`—cutting 3-second `UpdateLayoutTree` cost by `92.8%` (`414.1ms -> 29.8ms`, max elements recalculated per pass `6,311 -> 20`). Added a 5-second TTL cache to `syncHostTypographyCssVars()` (with instant invalidation on theme palette changes) to avoid redundant `getComputedStyle(document.body)` calls, and guarded `onDidStartLoading` in `lib/meter-main.js` with `wc.isLoadingMainFrame() === false` so subframe loads do not reset the 60s SPA probe cooldown.
- **Drift-Compensated Question Jumps Across Virtualized Chat Lists, Monotonic Star Deduplication & Hover-to-Peek Edge Dock (#520, #522)**. Deduplicated nested `user-input-step` nodes inside `user-message`, preserved forward monotonic `data-ag-step-index` ordering across incremental slices, replaced fixed-offset smooth scrolling with viewport-aware `resolveNavigationTarget` + 900ms element-tracking drift compensation (preventing virtual-list top unmounts from clamping downward jumps to the bottom and auto-loading older history at the top, synced across all 21 languages / `7,787` keys), added delegated `.ag-msg-star` bookmark clicks, hover-to-peek auto-expansion when edge-collapsed (`500ms` grace collapse), and `document.hidden` `rAF` geometry skipping.

### Credits

- Antigravity UI localization is based on Antigravity-Chinese-Localization. Thanks to aabbWei, antigravity-cn-community contributors, zhoujinha (#521), liujunchao-nju (#520), and wzdxhd (#522).

</details>

## v1.1.23 - 2026-12-24

### 简体中文
- 移除 `command-palette-and-nav.js` 中全部 11 条全局 `body:has()` 选择器改用 `html[data-ag-nav-obscured="true"]` 压降 `92.8%` `UpdateLayoutTree` 耗时, 为 `syncHostTypographyCssVars` 增加 5 秒 TTL 缓存并在 `lib/meter-main.js` 补齐 `isLoadingMainFrame() === false` 守卫 (#521, #515).
- 修复虚拟列表长会话中上一提问/下一提问跳楼层与下翻冲底问题, 消除嵌套 `user-input-step` 双星标并补齐文档级 `.ag-msg-star` 点击委托、贴边收起态鼠标靠近自动滑出展开 (`hover-to-peek`)、21 语 `7,787` 键边界轻提示与 `document.hidden` 后台跳过几何重算 (#520, #522), 新增 `tests/meter-nav-capsule-jump-and-autodock.test.js`.

### English
- Replaced all 11 global `body:has()` rules in `command-palette-and-nav.js` with `html[data-ag-nav-obscured="true"]` (`UpdateLayoutTree` time ↓92.8%), added a 5s TTL cache to `syncHostTypographyCssVars`, and guarded `onDidStartLoading` with `isLoadingMainFrame() === false` (#521, #515).
- Added drift-compensated prev/next question navigation across virtualized chat lists, nested `user-input-step` star deduplication, delegated `.ag-msg-star` clicks, hover-to-peek edge auto-expansion, 21-language boundary toasts (`7,787` keys), and `document.hidden` geometry `rAF` skipping (#520, #522), covered by `tests/meter-nav-capsule-jump-and-autodock.test.js`.

# v1.1.22

<details open>
<summary><b>简体中文</b></summary>

### 本次提供以下安装包

- **插件版** `antigravity-context-viewer_1.1.22_plugin.zip`. 跨平台通用, 解压后目录名为 `context-viewer`, 放入 `~/.gemini/config/plugins/` 后在 Antigravity 左侧 Customizations / Plugins 中启用即可.
- **旧版自动更新兼容包** `antigravity-context-viewer_1.1.22_native-plugin.zip`. 供留在 `context-meter` 文件夹的旧版插件应用内自动更新使用. 手动下载插件版请优先选择上方的 `_plugin.zip`.
- **标准版** `antigravity-context-viewer_1.1.22_<os>_<arch>.zip`. 保持原有安装与使用方式.
- **VS Code 扩展包** `antigravity-context-viewer_1.1.22.vsix`. 供 Visual Studio Code 通过 `code --install-extension` 或从 VSIX 安装使用, 并写入同一份 `checksums.txt`.

### 主要更新

- **11 项桌面端细粒度 UI 元素显隐开关与关闭态零观察器开销 (#519)**. 在设置面板新增 11 项默认开启的独立显隐开关并完整覆盖全部 21 种语言 (共 `7,784` 个字典键) 与设置页关键词搜索 (在嵌入式 IDE 中自动隐藏仅桌面端适用的开关). 顶栏新增 7 项开关 (`classicTopbarShowQuota`、`classicTopbarShowContext`、`classicTopbarShowSpeed`、`classicTopbarShowTokens`、`classicTopbarShowCli`、`topbarOverviewModeToggleEnabled`、`topbarStorageBadgeEnabled`), 支持按需精简顶栏各指标单元并在全关时自动卸载容器. 侧栏与对话新增 4 项联动开关 (`sidebarCommunityEntryEnabled`、`sidebarBatchManageEnabled`、`sidebarStorageBadgeEnabled`、`questionNavCapsuleEnabled`), 关闭时同步卸载对应入口 DOM、消息楼层收藏星标 `.ag-msg-star` 及关联的 `MutationObserver` / `ResizeObserver` 或冷启动磁盘扫描, 同时完整保留 `Ctrl+K` 命令面板与快捷键按需调用能力.

### 致谢

- Antigravity 界面汉化基于 Antigravity-Chinese-Localization. 感谢 aabbWei 与 antigravity-cn-community 贡献者, 以及提交 #519 完整 11 项细粒度显隐开关与 21 国语言对齐 PR 的 Aemilia-Lia.

</details>

<details id="v1122-en">
<summary><b>English</b></summary>

### Included Packages

- **Plugin Edition** `antigravity-context-viewer_1.1.22_plugin.zip`. Cross-platform bundle extracting to `context-viewer/` inside `~/.gemini/config/plugins/` and activating from Antigravity Customizations / Plugins.
- **Legacy Auto-Update Compatibility Bundle** `antigravity-context-viewer_1.1.22_native-plugin.zip`. Used for in-app auto-updates from older plugin installs remaining in the `context-meter` folder. For manual downloads, choose `_plugin.zip` above.
- **Standard Edition** `antigravity-context-viewer_1.1.22_<os>_<arch>.zip`. Preserves the standard installation flow.
- **VS Code Extension** `antigravity-context-viewer_1.1.22.vsix`. Installable in Visual Studio Code via `code --install-extension` or Install from VSIX, included in `checksums.txt`.

### Highlights

- **11 Granular Desktop UI Visibility Toggles with Zero-Observer Overhead When Disabled (#519)**. Added 11 backward-compatible (default `true`) visibility switches in Settings across all 21 UI languages (`7,784` locale keys) with full settings-search indexing and automatic hiding in embedded IDE hosts. Includes 7 titlebar switches (`classicTopbarShowQuota`, `classicTopbarShowContext`, `classicTopbarShowSpeed`, `classicTopbarShowTokens`, `classicTopbarShowCli`, `topbarOverviewModeToggleEnabled`, `topbarStorageBadgeEnabled`) and 4 sidebar/conversation switches (`sidebarCommunityEntryEnabled`, `sidebarBatchManageEnabled`, `sidebarStorageBadgeEnabled`, `questionNavCapsuleEnabled`). Turning off a switch unmounts its DOM nodes (including `.ag-msg-star` message bookmark stars when the Question Navigation Capsule is disabled) and disconnects associated `MutationObserver` / `ResizeObserver` watchers or startup disk-size scans while keeping `Ctrl+K` commands and keyboard shortcuts available on demand.

### Credits

- Antigravity UI localization is based on Antigravity-Chinese-Localization. Thanks to aabbWei, antigravity-cn-community contributors, and Aemilia-Lia for contributing #519.

</details>

## v1.1.22 - 2026-12-24

### 简体中文
- 合入并融合 11 项桌面端细粒度界面显隐开关 (覆盖经典顶栏五单元、概览模式切换键、顶栏/侧栏磁盘占用微标、侧栏社区讨论与批量管理入口、提问导航悬浮条及消息楼层收藏星标, 21 语 `7,784` 键全对齐), 关闭时同步卸载 DOM 与观察器并保留 `Ctrl+K` 及快捷键按需调用 (#519), 新增 `tests/meter-ui-element-visibility-toggles.test.js`.

### English
- Added 11 granular desktop UI visibility toggles across titlebar cells, mode toggle, topbar/sidebar storage badges, sidebar Community/Batch entries, and the Question Navigation Capsule + `.ag-msg-star` bookmark stars across all 21 languages (`7,784` keys), unmounting DOM nodes and disconnecting observers when disabled while preserving `Ctrl+K` and keyboard shortcuts (#519), covered by `tests/meter-ui-element-visibility-toggles.test.js`.

# v1.1.21

<details open>
<summary><b>简体中文</b></summary>

### 本次提供以下安装包

- **插件版** `antigravity-context-viewer_1.1.21_plugin.zip`. 跨平台通用, 解压后目录名为 `context-viewer`, 放入 `~/.gemini/config/plugins/` 后在 Antigravity 左侧 Customizations / Plugins 中启用即可.
- **旧版自动更新兼容包** `antigravity-context-viewer_1.1.21_native-plugin.zip`. 供留在 `context-meter` 文件夹的旧版插件应用内自动更新使用. 手动下载插件版请优先选择上方的 `_plugin.zip`.
- **标准版** `antigravity-context-viewer_1.1.21_<os>_<arch>.zip`. 保持原有安装与使用方式.
- **VS Code 扩展包** `antigravity-context-viewer_1.1.21.vsix`. 供 Visual Studio Code 通过 `code --install-extension` 或从 VSIX 安装使用, 并写入同一份 `checksums.txt`.

### 主要更新

- **空闲态 GPU / 渲染进程零无限动画空转与 Windows 裸盘符文件 URI 规范化 (#515)**. 移除三态主题开关 4 层光晕旋转 (`agTriGlowSpin`)、支持者纪念徽章常态扫光 (`agFounderBadgeSheen`)、顶栏五槽位隐藏沙漏与待机表针微摆、底栏空闲圆点及多模块静止态的常驻 `infinite` CSS 动画与常驻 `will-change`, 仅在悬停、聚焦、切换过渡或真实流式生成时按需激活并在隐藏态立即停帧, 使静止空闲态活跃动画数与 `requestAnimationFrame` 空转数双双归零, 显著压低高刷屏下的 `gpu-process` 与 `renderer` CPU 占用. 同时新增幂等 `normalizePathToFileUri()` 并在宿主请求拦截器的 4 条传输通道中对 `StatUri`、`ReadDir` 等 10 个 `LanguageServerService` 文件系统 RPC 自动将裸 Windows 盘符路径 (`C:/...`) 规范化为标准 `file:///C:/...` URI, 消除 `unknown uri scheme` 侧栏文件打开报错.
- **90 分钟长运行千步会话切换零卡顿重构与插件停用态硬样式门禁 (#516, #515)**. 在 `lib/meter-main.js` 中为存活 `webContents` 的 `did-navigate-in-page` 页内路由跳转引入 60 秒零探针冷却与 1.2 秒空闲窗口只读轻量探活, 避免在 React 挂载千步会话关键帧争抢主线程. 同时将 `command-palette-and-nav`、`work-steps-translator`、`media-lightbox`、`code-block-collapse`、`turn-branch`、`session-storage-ui` 与 `session-batch-manager` 全面改造为 O(1) 新增节点入队、每帧 6ms 时间切片消费、切路由即刻丢弃旧队列及离树节点自动剪枝与有界 LRU 缓存 (实测 2,000 步巨型会话突发挂载回调仅 `4.79ms`). 在 `plugin-gate.js` 与 `main.js` 补齐 `data-ag-plugin-disabled="true"` 全局硬样式门禁与停用态守卫, 确保在宿主 Plugins 中停用插件后进入对话不再冒出任何顶栏控件.
- **精简模式文件预览保活、顶栏碰撞避让与守护重启自定义模型保留 (#512)**. 扩展 `hasRealActiveNativeAuxContent()` 精准识别原生文件标签、代码/Diff 预览与 `SKILL.md` 正文, 确保精简模式下点击聊天文件或切换左栏时右侧文件预览正常展开不塌缩为 `0px`, 且关闭右栏后仍自动释放残留 `flex-basis` 空白壳. 解耦 `customWindowControls` 下的顶栏右上角碰撞避让, 并在守护进程 `relaunchTargetHostAfterRecovery()` 中按大小写无关剔除 `AG_METER_STATE_DIR`, 防止自动重启客户端后自定义模型配置丢失.
- **提问导航悬浮条显示开关、贴边收起、一键隐藏与设置弹窗自动避让 (#513, #514, #517, #518)**. 在设置页「侧栏与对话」与 `Ctrl+K` 命令面板中新增「显示提问导航悬浮条」双向同步开关 (对齐全部 21 种语言), 在悬浮胶囊上直接内置「贴边收起/展开」小把手 (窄屏 `<520px` 自动避让) 与 `×` 一键隐藏按钮, 并将胶囊层级降至 `z-index: 900` 配合 CSS+JS 双重检测, 在打开设置页、账号与额度弹窗、全屏独立页或外部模态对话框时零延迟自动隐藏.

### 致谢

- Antigravity 界面汉化基于 Antigravity-Chinese-Localization. 感谢 aabbWei 与 antigravity-cn-community 贡献者, 感谢提交高质量 PR 的 buyaoqifiyiyi (#512, #513) 与 Jzhiyshen (#518), 以及提供详尽日志、采样栈与体验反馈的 Tumbler47 (#514, #516)、zhoujinha (#515) 与 oppenyes (#517).

</details>

<details id="v1121-en">
<summary><b>English</b></summary>

### Included Packages

- **Plugin Edition** `antigravity-context-viewer_1.1.21_plugin.zip`. Cross-platform bundle extracting to `context-viewer/` inside `~/.gemini/config/plugins/` and activating from Antigravity Customizations / Plugins.
- **Legacy Auto-Update Compatibility Bundle** `antigravity-context-viewer_1.1.21_native-plugin.zip`. Used for in-app auto-updates from older plugin installs remaining in the `context-meter` folder. For manual downloads, choose `_plugin.zip` above.
- **Standard Edition** `antigravity-context-viewer_1.1.21_<os>_<arch>.zip`. Preserves the standard installation flow.
- **VS Code Extension** `antigravity-context-viewer_1.1.21.vsix`. Installable in Visual Studio Code via `code --install-extension` or Install from VSIX, included in `checksums.txt`.

### Highlights

- **Zero Idle GPU/Renderer Infinite Animations & Windows Bare-Drive File URI Normalization (#515)**. Removed perpetual idle `infinite` CSS animations and standing `will-change` layers across the tri-state theme switch (`4x agTriGlowSpin`), supporter badge sheen (`agFounderBadgeSheen`), hidden toolbar hourglass/gauge idle sway, idle composer dot, and background panels—activating motion strictly on hover, focus, transition, or active streaming so idle `getAnimations()` and `rAF` drop to `0` and cut high-refresh `gpu-process` / `renderer` CPU drain. Added idempotent `normalizePathToFileUri()` normalization across all 4 host transport channels for 10 `LanguageServerService` filesystem RPCs (`StatUri`, `ReadDir`, etc.) to convert bare Windows drive paths (`C:/...`) into RFC 8089 `file:///C:/...` URIs and eliminate `unknown uri scheme` errors when opening sidebar or skill files.
- **90-Minute Long-Session Switch De-Stalling & Disabled-Plugin CSS Kill-Switch (#516, #515)**. Added a 60s zero-probe SPA `did-navigate-in-page` cooldown and deferred 1.2s lightweight idle liveness check in `lib/meter-main.js`, and refactored `command-palette-and-nav`, `work-steps-translator`, `media-lightbox`, `code-block-collapse`, `turn-branch`, `session-storage-ui`, and `session-batch-manager` to O(1) incremental `addedNodes` queuing with a `<= 6ms` per-frame slice budget, instant queue cancellation on route switch, detached-node pruning, and bounded LRU caches (`4.79ms` mutation callback on a 2,000-step burst). Reinforced `plugin-gate.js` and `main.js` with a `data-ag-plugin-disabled="true"` CSS kill-switch and suspension guards so zero topbar widgets reappear while the plugin is disabled.
- **Compact Mode File Preview Preservation, Titlebar Collision Padding & Recovery Relaunch Custom Models (#512)**. Expanded `hasRealActiveNativeAuxContent()` to preserve native file tabs, code/diff editors, and `SKILL.md` previews in Compact mode without collapsing to `0px` while still releasing empty `flex-basis` void shells on close, decoupled titlebar collision padding under `customWindowControls`, and stripped daemon `AG_METER_STATE_DIR` case-insensitively during `relaunchTargetHostAfterRecovery()` so custom model configurations stay intact.
- **Question Navigation Capsule Toggle, Edge Collapse, Inline Close & Zero-Latency Modal Auto-Hide (#513, #514, #517, #518)**. Added a synchronized `Show Question Navigation Capsule` toggle in Settings -> Sidebar & Chat and the `Ctrl+K` command palette across all 21 languages, added inline edge-collapse (with automatic `<520px` narrow-pane compact docking) and `×` quick-hide buttons directly on `.ag-nav-capsule`, and lowered capsule `z-index` to `900` with zero-latency CSS+JS auto-hiding whenever Settings, Accounts & Quota, full-page views, or external `[aria-modal="true"]` dialogs open.

### Credits

- Antigravity UI localization is based on Antigravity-Chinese-Localization. Thanks to aabbWei, antigravity-cn-community contributors, PR authors buyaoqifiyiyi (#512, #513) and Jzhiyshen (#518), and issue reporters Tumbler47 (#514, #516), zhoujinha (#515), and oppenyes (#517).

</details>

## v1.1.21 - 2026-12-24

### 简体中文
- 清除三态主题开关、支持者徽章、五槽位胶囊、状态丸等模块在空闲静止态下的常驻 `infinite` CSS 动画与 `will-change`, 使静止态活跃动画数与 `rAF` 归零以消除高刷屏 `gpu-process` / `renderer` 高 CPU 占用, 并在 4 条宿主请求通道中将 `StatUri`、`ReadDir` 等文件系统 RPC 的裸 Windows 盘符路径自动规范化为 `file:///C:/...` URI (#515).
- 为 `meter-main.js` 的 `did-navigate-in-page` 增加 60 秒页内切换零探针冷却, 将 7 个会话内容观察器重构为 O(1) 入队 + 6ms 分帧时间切片 + 有界缓存以消除 90 分钟长运行后切千步会话卡死 8–13 秒的问题, 并在 `plugin-gate.js` 与 `main.js` 补齐插件 Disabled 态全局硬样式门禁 (#516).
- 合入并强化精简模式原生文件预览防 `0px` 塌缩、顶栏右上角避让与守护重启剔除 `AG_METER_STATE_DIR` 保留自定义模型修复 (#512).
- 合入并扩展提问导航悬浮条显示开关 (21 语对齐)、胶囊贴边收起与 `×` 一键隐藏微按钮及 `z-index: 900` 设置页/账号弹窗零延迟自动避让隐藏 (#513, #514, #517, #518).

### English
- Eliminated standing idle `infinite` CSS animations and `will-change` layers across the tri-state theme switch, supporter badge, five-slot toolbar, and status widgets (`0` idle animations / `0` idle `rAF`), and normalized bare Windows drive paths into RFC 8089 `file:///C:/...` URIs across 10 `LanguageServerService` filesystem RPCs (#515).
- Added a 60s SPA `did-navigate-in-page` zero-probe cooldown, refactored 7 session DOM observers into O(1) incremental `<= 6ms` time-sliced queues with bounded LRU caches to eliminate 8–13s stalls after 90m runtime on 1,758-step chats, and enforced a Disabled-state CSS kill-switch in `plugin-gate.js` and `main.js` (#516).
- Preserved Compact-mode native file previews without `0px` collapse, decoupled `customWindowControls` titlebar collision padding, and stripped daemon `AG_METER_STATE_DIR` on recovery relaunches so custom models persist (#512).
- Added the 21-language Question Navigation Capsule visibility switch, inline edge-collapse & `×` quick-hide controls, and `z-index: 900` zero-latency auto-hiding over Settings, Accounts & Quota, full-page views, and external modals (#513, #514, #517, #518).

# v1.1.20

<details open>
<summary><b>简体中文</b></summary>

### 本次提供以下安装包

- **插件版** `antigravity-context-viewer_1.1.20_plugin.zip`. 跨平台通用, 解压后目录名为 `context-viewer`, 放入 `~/.gemini/config/plugins/` 后在 Antigravity 左侧 Customizations / Plugins 中启用即可.
- **旧版自动更新兼容包** `antigravity-context-viewer_1.1.20_native-plugin.zip`. 供留在 `context-meter` 文件夹的旧版插件应用内自动更新使用. 手动下载插件版请优先选择上方的 `_plugin.zip`.
- **标准版** `antigravity-context-viewer_1.1.20_<os>_<arch>.zip`. 保持原有安装与使用方式.
- **VS Code 扩展包** `antigravity-context-viewer_1.1.20.vsix`. 供 Visual Studio Code 通过 `code --install-extension` 或从 VSIX 安装使用, 并写入同一份 `checksums.txt`.

### 主要更新

- **官方插件包源头内置权威校验标记与手动覆盖升级自动自愈 (#510)**. 在 `scripts/package-release.js` 的 `packagePluginBundle` 与 `packageNativePluginBundle` 中源头生成并打包内置权威 `.context-meter-native-plugin.json` (含全部关键运行时文件的字节大小与 SHA-256 校验值), 使用户手动解压官方 `_plugin.zip` 覆盖旧版目录时直接同步更新隐藏标记文件. 同时在 `lib/native-plugin-installer.js` 的 `inspectNativePluginIntegrity` 与 `inspectNativeMigrationStatus` 中新增干净手动覆盖升级自动识别与原位标记自愈逻辑 (当全部必需文件齐全无临时残余且 `plugin.json`、`package.json`、`meter-renderer.js` 三端版本完全一致仅遗留旧版 marker 时自动刷新对齐, 同时对真正半覆盖或缺失损坏目录继续严格触发修复), 解决从旧版手动覆盖升级后反复误报「本地插件文件不完整」及反复提示安装同版本更新的问题.

### 致谢

- Antigravity 界面汉化基于 Antigravity-Chinese-Localization. 感谢 aabbWei 与 antigravity-cn-community 贡献者, 以及详尽反馈并协助定位 #510 隐藏标记文件滞留根因的 TimeseekerKK.

</details>

<details id="v1120-en">
<summary><b>English</b></summary>

### Included Packages

- **Plugin Edition** `antigravity-context-viewer_1.1.20_plugin.zip`. Cross-platform bundle extracting to `context-viewer/` inside `~/.gemini/config/plugins/` and activating from Antigravity Customizations / Plugins.
- **Legacy Auto-Update Compatibility Bundle** `antigravity-context-viewer_1.1.20_native-plugin.zip`. Used for in-app auto-updates from older plugin installs remaining in the `context-meter` folder. For manual downloads, choose `_plugin.zip` above.
- **Standard Edition** `antigravity-context-viewer_1.1.20_<os>_<arch>.zip`. Preserves the standard installation flow.
- **VS Code Extension** `antigravity-context-viewer_1.1.20.vsix`. Installable in Visual Studio Code via `code --install-extension` or Install from VSIX, included in `checksums.txt`.

### Highlights

- **Pre-Baked Authoritative Integrity Marker in Official Plugin Zips & Automatic Stale-Marker Reconciliation After Manual Overlay Upgrades (#510)**. `packagePluginBundle` and `packageNativePluginBundle` in `scripts/package-release.js` now embed an authoritative `.context-meter-native-plugin.json` with exact byte sizes and SHA-256 `fileDigests` so manual zip extraction directly overwrites legacy marker files. In addition, `inspectNativePluginIntegrity` and `inspectNativeMigrationStatus` in `lib/native-plugin-installer.js` now detect clean manual overlay upgrades (all required files present, zero temp residues, and `plugin.json`, `package.json`, and `meter-renderer.js` strictly aligned on the new version while only the hidden marker lags behind) and atomically reconcile the marker in place—eliminating false incomplete-file warnings and same-version update loops while still flagging genuinely partial or corrupted directories.

### Credits

- Antigravity UI localization is based on Antigravity-Chinese-Localization. Thanks to aabbWei, antigravity-cn-community contributors, and TimeseekerKK for the detailed SHA-256 diagnosis on #510.

</details>

## v1.1.20 - 2026-12-24

### 简体中文
- 在 `scripts/package-release.js` 生成的 `_plugin.zip` 与 `_native-plugin.zip` 中源头内置权威 `.context-meter-native-plugin.json` 文件摘要清单, 并在 `lib/native-plugin-installer.js` 中对三端版本一致的完整手动解压覆盖目录自动原位自愈刷新滞后标记及 `installedVersion`, 消除手动覆盖更新后反复提示文件不完整与发现同版本更新的问题 (#510), 新增 `tests/meter-issue510-manual-overlay-marker-reconcile.test.js`.

### English
- Pre-baked authoritative `.context-meter-native-plugin.json` SHA-256 digests into `_plugin.zip` and `_native-plugin.zip` in `scripts/package-release.js`, and added automatic in-place stale-marker reconciliation for clean manual overlay upgrades in `lib/native-plugin-installer.js` to eliminate false incomplete-file warnings and same-version update loops (#510), covered by `tests/meter-issue510-manual-overlay-marker-reconcile.test.js`.

# v1.1.19

<details open>
<summary><b>简体中文</b></summary>

### 本次提供以下安装包

- **插件版** `antigravity-context-viewer_1.1.19_plugin.zip`. 跨平台通用, 解压后目录名为 `context-viewer`, 放入 `~/.gemini/config/plugins/` 后在 Antigravity 左侧 Customizations / Plugins 中启用即可.
- **旧版自动更新兼容包** `antigravity-context-viewer_1.1.19_native-plugin.zip`. 供留在 `context-meter` 文件夹的旧版插件应用内自动更新使用. 手动下载插件版请优先选择上方的 `_plugin.zip`.
- **标准版** `antigravity-context-viewer_1.1.19_<os>_<arch>.zip`. 保持原有安装与使用方式.
- **VS Code 扩展包** `antigravity-context-viewer_1.1.19.vsix`. 供 Visual Studio Code 通过 `code --install-extension` 或从 VSIX 安装使用, 并写入同一份 `checksums.txt`.

### 主要更新

- **直接调用 `setDisplayMode('compact')` 零空白壳收口与顶栏存储明细浮层逃逸裁剪**. 将 `revealCompactOverviewPaneIfClosed` 空壳回收与概览唤醒下沉至 `setDisplayMode('compact')` 核心层确保任意入口切回精简模式均零右侧空白死区, 将 `#ag-topbar-storage-wrap` 优先锚定至 `pane-titlebar-toolbar` 起点避开右上角原生窗口控制三键, 并把 `#ag-topbar-storage-popover` 挂载至 `document.body` 脱离 `@container/titlebar` 裁剪 (附 160ms 悬停桥接、一键复制当前会话四分类占用摘要与独立全页自动隐藏).
- **长会话提问书签浮条自适应右缘避让与全主题高对比代码块胶囊按钮**. 新增 `syncNavCapsuleGeometry` 实时追踪 `[data-testid="conversation-view"]` 右边界, 在展开右侧精简概览面板或完整工作台侧边栏时自动左移贴靠对话区右内侧并在独立全页自动隐藏, 同时将宿主代码块 `.ag-cb-bar` 与 `.ag-cb-btn` 升级为基于 `currentColor` 的深浅双主题高对比圆角胶囊样式.
- **输入框感知防碰撞单行批量动作坞与多选态快捷键**. 为左栏 `批量管理` 按钮与批量操作项补充 `white-space: nowrap` 防止窄栏折字, 将 `.ag-sbm-dock` 改为在对话主区水平居中并自动悬浮于底部聊天输入框上方 14px 单行排布, 新增多选态非输入焦点下 `Ctrl+A` 一键全选可见会话与 `Escape` 一键退出多选, 并补齐 `tests/rsi-r6-visual-overlap-and-popover-escape.test.js` 回归测试.

### 致谢

- Antigravity 界面汉化基于 Antigravity-Chinese-Localization. 感谢 aabbWei 与 antigravity-cn-community 贡献者.

</details>

<details id="v1119-en">
<summary><b>English</b></summary>

### Included Packages

- **Plugin Edition** `antigravity-context-viewer_1.1.19_plugin.zip`. Cross-platform bundle extracting to `context-viewer/` inside `~/.gemini/config/plugins/` and activating from Antigravity Customizations / Plugins.
- **Legacy Auto-Update Compatibility Bundle** `antigravity-context-viewer_1.1.19_native-plugin.zip`. Used for in-app auto-updates from older plugin installs remaining in the `context-meter` folder. For manual downloads, choose `_plugin.zip` above.
- **Standard Edition** `antigravity-context-viewer_1.1.19_<os>_<arch>.zip`. Preserves the standard installation flow.
- **VS Code Extension** `antigravity-context-viewer_1.1.19.vsix`. Installable in Visual Studio Code via `code --install-extension` or Install from VSIX, included in `checksums.txt`.

### Highlights

- **Zero-Void Direct `setDisplayMode('compact')` Recovery, Toolbar-Anchored Disk Pill & Container-Query-Escaped Breakdown Popover**. Unified `revealCompactOverviewPaneIfClosed` inside `setDisplayMode('compact')` so programmatic and shortcut transitions never leave an empty right aux shell, anchored `#ag-topbar-storage-wrap` at the start of `pane-titlebar-toolbar` clear of native window controls, and mounted `#ag-topbar-storage-popover` on `document.body` to escape `@container/titlebar` clipping with 160ms hover bridging, 1-click session storage Markdown summary copy, and standalone-page auto-hide.
- **Conversation-Pane Right-Edge Tracking for Question/Bookmark Nav Capsule & High-Contrast Code-Block Pills**. Added `syncNavCapsuleGeometry` to track `[data-testid="conversation-view"]` right bounds alongside open Overview or Full Studio sidebars and auto-hide on standalone pages, and upgraded `.ag-cb-bar` / `.ag-cb-btn` to `currentColor`-based dark/light high-contrast pills.
- **Composer-Aware Collision-Free Single-Row Batch Action Dock & Selection Shortcuts**. Added `white-space: nowrap` to sidebar batch controls, centered `.ag-sbm-dock` horizontally over the conversation pane 14px above the composer in a single non-wrapping row, added `Ctrl+A` select-all and `Escape` exit shortcuts in batch mode, and added `tests/rsi-r6-visual-overlap-and-popover-escape.test.js`.

### Credits

- Antigravity UI localization is based on Antigravity-Chinese-Localization. Thanks to aabbWei and antigravity-cn-community contributors.

</details>

## v1.1.19 - 2026-12-24

### 简体中文
- 将 `revealCompactOverviewPaneIfClosed` 下沉至 `setDisplayMode('compact')` 根治直接编程切回精简模式时的右侧辅助栏空壳残留, 修复顶栏磁盘占用胶囊在 `@container/titlebar` 下的锚定位置并将 `#ag-topbar-storage-popover` 挂于 `document.body` 视口自适应展开 (新增一键复制当前会话占用摘要与独立全页自动隐藏).
- 新增 `syncNavCapsuleGeometry` 使右侧提问书签浮条实时跟随对话主区右边界左移避让概览与工作台侧边栏并在独立全页自动隐藏, 同时将宿主代码块 `.ag-cb-bar` / `.ag-cb-btn` 升级为全主题高对比胶囊样式.
- 修复左栏批量管理按钮窄宽断字并将 `.ag-sbm-dock` 改为对话区居中悬浮于输入框上方 14px 单行排布, 新增多选态 `Ctrl+A` 全选与 `Escape` 退出快捷键及 `tests/rsi-r6-visual-overlap-and-popover-escape.test.js`.

### English
- Unified `revealCompactOverviewPaneIfClosed` inside `setDisplayMode('compact')` to eliminate residual right aux shells on direct mode switches, anchored the topbar disk usage pill at the start of `pane-titlebar-toolbar` clear of window controls, and mounted `#ag-topbar-storage-popover` on `document.body` to escape `@container/titlebar` clipping with 1-click summary copy and standalone-page auto-hide.
- Added `syncNavCapsuleGeometry` so the floating question/bookmark capsule tracks the conversation pane right edge alongside open sidebars and auto-hides on standalone pages, and upgraded `.ag-cb-bar` / `.ag-cb-btn` to `currentColor` high-contrast pills.
- Added `white-space: nowrap` to sidebar batch buttons, centered `.ag-sbm-dock` in a single non-wrapping row 14px above the chat composer, added `Ctrl+A` / `Escape` batch shortcuts, and added `tests/rsi-r6-visual-overlap-and-popover-escape.test.js`.

# v1.1.18

<details open>
<summary><b>简体中文</b></summary>

### 本次提供以下安装包

- **插件版** `antigravity-context-viewer_1.1.18_plugin.zip`. 跨平台通用, 解压后目录名为 `context-viewer`, 放入 `~/.gemini/config/plugins/` 后在 Antigravity 左侧 Customizations / Plugins 中启用即可.
- **旧版自动更新兼容包** `antigravity-context-viewer_1.1.18_native-plugin.zip`. 供留在 `context-meter` 文件夹的旧版插件应用内自动更新使用. 手动下载插件版请优先选择上方的 `_plugin.zip`.
- **标准版** `antigravity-context-viewer_1.1.18_<os>_<arch>.zip`. 保持原有安装与使用方式.
- **VS Code 扩展包** `antigravity-context-viewer_1.1.18.vsix`. 供 Visual Studio Code 通过 `code --install-extension` 或从 VSIX 安装使用, 并写入同一份 `checksums.txt`.

### 主要更新

- **全局流畅度重构、53% Shadow DOM 瘦身与 30ms 内零黑洞模式秒切**. 挂载新版 `#fsp-root` 工作台时跳过旧版 `#ctx-bento-grid` 重复渲染, 引入 `computeMemoizedSessionBreakdown` 步级指纹缓存、隐藏设置页按需渲染、`getPalette` 计算样式 TTL 缓存、精简态心跳静默短路与 16 会话 LRU 回收, 将 Shadow DOM 节点压减 53.3% (`10,125 -> 4,724`) 且点击同步切入耗时压至 `30.5ms`. 同时在完整切回精简模式时立即释放宿主百分比弹性壳宽度 (`rightVoidPx = 0`), 彻底消除右侧空白黑洞.
- **右侧工作台侧边栏自愈拖宽 (`340px–680px`)、窄宽自适应排版与布局防抖修复**. 修复多轮切换后 `#dock-aux-resizer` 隐藏状态与 `<340px` 过窄锁死问题并增加自动安全宽度恢复, 实现 `<460px` 双列与 `<300px` 单列 KPI 自适应卡片、命令审计单空态收敛、固定比例零跳动图片预览灯箱、左栏 `Ctrl+1..5` 残留快捷键徽标自愈、右上角窗口控制区悬浮球避让及宽幅底栏展示.
- **13 项核心指标统一数据源与双缓存口径规范**. 新增 `lib/meter-metrics-spec.js` 与 `docs/METRICS_SPECIFICATION.md`, 统一全界面上下文占用率为 1 位小数百分比, 明确区分 `本轮缓存` 与 `累计缓存` 双标签展示, 并收敛多账号额度回退链路.
- **全能型会话批量管理、实时磁盘占用清理中心与 `Ctrl+K` 四维检索实用套件 (21 国语言对齐)**. 新增左栏会话批量多选动作坞 (支持批量置顶、归档、`#tag` 标签、状态切换、合并导出、跨窗口交接简报、带 SHA-256 备份与一键撤销的跨项目无损迁移及安全删除), 新增左栏占用微标、顶栏四分类悬浮磁盘明细与存储清理中心 (含空间膨胀健康快诊顾问与安全回收过期临时缓存), 新增 `Ctrl+K` 全局命令面板、中英双字组全文 + `#tag` 组合检索、代码块另存为与表格 TSV 提取、长会话上下问跳转与书签及自定义快捷键, 全链路打通 ASAR Preload IPC、`live-host` 与原生插件 Sidecar.

### 致谢

- Antigravity 界面汉化基于 Antigravity-Chinese-Localization. 感谢 aabbWei 与 antigravity-cn-community 贡献者.

</details>

<details id="v1118-en">
<summary><b>English</b></summary>

### Included Packages

- **Plugin Edition** `antigravity-context-viewer_1.1.18_plugin.zip`. Cross-platform bundle extracting to `context-viewer/` inside `~/.gemini/config/plugins/` and activating from Antigravity Customizations / Plugins.
- **Legacy Auto-Update Compatibility Bundle** `antigravity-context-viewer_1.1.18_native-plugin.zip`. Used for in-app auto-updates from older plugin installs remaining in the `context-meter` folder. For manual downloads, choose `_plugin.zip` above.
- **Standard Edition** `antigravity-context-viewer_1.1.18_<os>_<arch>.zip`. Preserves the standard installation flow.
- **VS Code Extension** `antigravity-context-viewer_1.1.18.vsix`. Installable in Visual Studio Code via `code --install-extension` or Install from VSIX, included in `checksums.txt`.

### Highlights

- **Global Smoothness Refactoring, 53.3% Shadow DOM Reduction, and Sub-Frame Zero-Void Mode Switching**. Skipped duplicate legacy `#ctx-bento-grid` rendering when `#fsp-root` is mounted, added `computeMemoizedSessionBreakdown`, lazy settings rendering, `getPalette` computed-style TTL caching, idle heartbeat short-circuiting, and 16-entry LRU cache compaction (`10,125 -> 4,724` Shadow DOM nodes, `30.5ms` average click switch). Collapsed percentage flex host shells on `Full -> Compact` transitions (`rightVoidPx = 0`) to eliminate right-side blank voids.
- **Self-Healing `340px–680px` Aux Dock Resizer, Narrow-Width Responsive Layout, and Zero-Jitter Lightbox**. Restored `#dock-aux-resizer` visibility across rapid mode cycles with automatic `<340px -> 380px` safe width recovery, responsive 2-col/1-col KPI grids, single Command Audit empty state, fixed-ratio zero-shift media lightbox, stuck `Ctrl+1..5` sidebar shortcut badge healing, top-right window-controls orb exclusion, and full-width bottom status bar.
- **Unified 13-Metric Specification and Distinct Turn vs. Cumulative Cache Labels**. Added `lib/meter-metrics-spec.js` and `docs/METRICS_SPECIFICATION.md` enforcing 1-decimal context percentages, explicit Turn Cache vs. Cumulative Cache labeling, and account-scoped quota fallback.
- **Session Batch Manager, Live Disk Usage & Storage Cleanup Center, and `Ctrl+K` Productivity Suite (21 Locales)**. Added multi-select session batch actions (pin, archive, `#tag`, status, export, cross-window handoff brief, and SHA-256 vaulted undoable cross-project migration/delete), sidebar disk micro-badges with topbar 4-category breakdown popover and Storage Cleanup Center (with Storage Health Quick-Advisor), plus `Ctrl+K` command palette, CJK bigram + `#tag` 4D search, code Save As / Markdown TSV table extractor, question navigation/bookmarks, and customizable shortcuts across ASAR IPC, `live-host`, and native plugin sidecar.

### Credits

- Antigravity UI localization is based on Antigravity-Chinese-Localization. Thanks to aabbWei and antigravity-cn-community contributors.

</details>

## v1.1.18 - 2026-12-24

### 简体中文
- 完成全局流畅度重构与渲染瘦身, 跳过旧版重复 Bento 渲染并引入步级分解记忆化、隐藏面板懒渲染、`getPalette` TTL 缓存、精简态静默心跳短路、`MutationObserver` 零自激重入锁与 16 会话 LRU 缓存回收, Shadow DOM 节点减少 53.3% (`10,125 -> 4,724`), `Compact <-> Full` 连续 20 次切换零右侧黑洞 (`rightVoidPx = 0`).
- 修复右侧辅助侧边栏 `#dock-aux-resizer` 显隐与 `<340px` 过窄自愈恢复 (`340px / 380px / 680px` 自由拖宽), 实装窄宽 `2 列 / 1 列` 自适应 KPI 卡片、顶栏紧邻标签排序 (`对话 / 上下文解剖 / 请求流谱 / 时间线 / 完整工作台 / 编队`)、`>150` 行请求流谱虚拟滚动、固定比例零抽搐灯箱、左栏残留快捷键徽标自愈、右上角悬浮球避让及 `lib/meter-metrics-spec.js` 十三项统一指标口径.
- 新增会话批量多选管理与跨项目无损迁移 (`lib/meter-session-batch.js` + `src/renderer/session-batch-manager.js`)、会话实时磁盘占用微标与存储清理中心及空间膨胀快诊 (`lib/meter-session-storage-stats.js` + `src/renderer/session-storage-ui.js`)、`Ctrl+K` 全局命令面板与中英 `#tag` 四维检索/代码块另存为/表格 TSV 提取/长会话书签导航 (`lib/meter-session-search-index.js` + `src/renderer/command-palette-and-nav.js`), 全量补齐 21 国语言包 (`7,756` 键) 与 ASAR / `live-host` / Sidecar 三端路由.

### English
- Shipped global performance refactoring skipping duplicate legacy Bento rendering, adding memoized session breakdown, lazy hidden-panel rendering, `getPalette` TTL caching, compact heartbeat short-circuiting, reentrancy-locked `MutationObserver` filtering, and 16-entry LRU cache compaction (`53.3%` fewer Shadow DOM nodes; `0px` right void across 20 `Full <-> Compact` cycles).
- Fixed `#dock-aux-resizer` visibility and `<340px -> 380px` safe width self-healing across `340px–680px` drag ranges, added narrow-width 2-col/1-col responsive KPI grids, adjacent topbar view tabs, `>150`-row virtualized request table, zero-jitter fixed-flex lightbox, sidebar shortcut badge healing, top-right orb exclusion, and the 13-metric `lib/meter-metrics-spec.js` specification.
- Added Session Batch Manager & SHA-256 vaulted undoable cross-project migration, live per-session disk micro-badges & Storage Cleanup Center with Bloat Health Quick-Advisor, and `Ctrl+K` Command Palette with CJK bigram + `#tag` 4D search, code Save As, TSV table extraction, question bookmarks, and customizable shortcuts across all 21 locales (`7,756` keys) and ASAR / `live-host` / Sidecar bridges.

# v1.1.17

<details open>
<summary><b>简体中文</b></summary>

### 本次提供以下安装包

- **插件版** `antigravity-context-viewer_1.1.17_plugin.zip`. 跨平台通用, 解压后目录名为 `context-viewer`, 放入 `~/.gemini/config/plugins/` 后在 Antigravity 左侧 Customizations / Plugins 中启用即可.
- **旧版自动更新兼容包** `antigravity-context-viewer_1.1.17_native-plugin.zip`. 供留在 `context-meter` 文件夹的旧版插件应用内自动更新使用. 手动下载插件版请优先选择上方的 `_plugin.zip`.
- **标准版** `antigravity-context-viewer_1.1.17_<os>_<arch>.zip`. 保持原有安装与使用方式.
- **VS Code 扩展包** `antigravity-context-viewer_1.1.17.vsix`. 供 Visual Studio Code 通过 `code --install-extension` 或从 VSIX 安装使用, 并写入同一份 `checksums.txt`.

### 主要更新

- **修复仓库更名 `elvisc06/antigravity-context-viewer` 后在线更新资产校验拦截与外链白名单问题 (#509)**. 在 `lib/meter-collector.js` 的 `isOfficialAssetDownloadUrl`、`lib/meter-core.js` 的 `isValidExternalUrl` 与 `src/renderer/quick-issue-pr-portal.js` 的 `isSafeHttpsUrl` 中同时兼容新官方路径 `elvisc06/antigravity-context-viewer` 与历史路径 `elviscjn-cjn/antigravity-context-viewer`, 并继续严格拦截非官方仓库与路径穿越. 注意 `v1.1.16` 及更早版本内置旧版单路径校验会拦截新仓库下载地址, 旧版用户请手动下载本版资产包或重新执行一次安装命令完成升级, 升至 `v1.1.17` 后即可恢复应用内一键自动更新.
- **社区讨论与支持者铭牌支持 HTTP 301/302/307/308 安全重定向跟随、ETag 304 与离线缓存兜底 (#509)**. 在 `lib/meter-community-submit.js` 与 `lib/meter-star-badge.js` 中新增最多 4 跳的受信任 GitHub 域名重定向自动跟随与 `/repositories/1079825753` 规范前缀内存记忆, 同步兼容 `elvisc06` 仓库作者标识与 Star 列表校验. 同时引入 `ETag / If-None-Match` 零配额条件请求、限流重置倒计时提示、401 失效凭证自动降级匿名只读、指数退避重连及本地持久化缓存兜底 (`缓存于 xx:xx`), 断网或限流时完整保留上次同步数据不再清零.

### 致谢

- Antigravity 界面汉化基于 Antigravity-Chinese-Localization. 感谢 aabbWei 与 antigravity-cn-community 贡献者, 以及反馈并协助定位 #509 的 jasonslg 与 1254qwer.

</details>

<details id="v1117-en">
<summary><b>English</b></summary>

### Included Packages

- **Plugin Edition** `antigravity-context-viewer_1.1.17_plugin.zip`. Cross-platform bundle extracting to `context-viewer/` inside `~/.gemini/config/plugins/` and activating from Antigravity Customizations / Plugins.
- **Legacy Auto-Update Compatibility Bundle** `antigravity-context-viewer_1.1.17_native-plugin.zip`. Used for in-app auto-updates from older plugin installs remaining in the `context-meter` folder. For manual downloads, choose `_plugin.zip` above.
- **Standard Edition** `antigravity-context-viewer_1.1.17_<os>_<arch>.zip`. Preserves the standard installation flow.
- **VS Code Extension** `antigravity-context-viewer_1.1.17.vsix`. Installable in Visual Studio Code via `code --install-extension` or Install from VSIX, included in `checksums.txt`.

### Highlights

- **Dual-Owner Official Asset Download Verification and External URL Whitelists After Repository Owner Rename (#509)**. Updated `isOfficialAssetDownloadUrl` in `lib/meter-collector.js`, `isValidExternalUrl` in `lib/meter-core.js`, and `isSafeHttpsUrl` in `src/renderer/quick-issue-pr-portal.js` to accept both `elvisc06/antigravity-context-viewer` and legacy `elvisc06/antigravity-context-viewer` while preserving strict third-party and path-traversal rejection. Users on `v1.1.16` or earlier whose local updater still enforces the legacy single-owner check should manually download `v1.1.17` or re-run the install script once; subsequent in-app updates work seamlessly.
- **4-Hop HTTP 301/302/307/308 Redirect Following, ETag 304 Conditional Caching, and Persistent Offline Fallback for Community Hub & Star Badge (#509)**. Added trusted GitHub redirect following with `/repositories/1079825753` canonical prefix caching in `lib/meter-community-submit.js` and `lib/meter-star-badge.js`, dual-owner recognition for `elvisc06`, `ETag / If-None-Match` 304 zero-quota hits, tri-state diagnostics (`rate_limited` countdown, `auth_expired` automatic anonymous downgrade, `network_offline`), exponential backoff, and persistent cached thread display instead of zeroing out counts.

### Credits

- Antigravity UI localization is based on Antigravity-Chinese-Localization. Thanks to aabbWei, antigravity-cn-community contributors, jasonslg, and 1254qwer.

</details>

## v1.1.27

<details open>
<summary><b>简体中文</b></summary>

### 本次提供以下安装包

- **插件版** `antigravity-context-viewer_1.1.27_plugin.zip`. 跨平台通用, 解压后目录名为 `context-viewer`, 放入 `~/.gemini/config/plugins/` 后在 Antigravity 左侧 Customizations / Plugins 中启用即可.
- **旧版自动更新兼容包** `antigravity-context-viewer_1.1.27_native-plugin.zip`. 供留在 `context-meter` 文件夹的旧版插件应用内自动更新使用. 手动下载插件版请优先选择上方的 `_plugin.zip`.
- **标准版** `antigravity-context-viewer_1.1.27_<os>_<arch>.zip`. 保持原有安装与使用方式.
- **VS Code 扩展包** `antigravity-context-viewer_1.1.27.vsix`. 供 Visual Studio Code 通过 `code --install-extension` 或从 VSIX 安装使用, 并写入同一份 `checksums.txt`.

### 主要更新

- **外部模型配置保全、品牌渐变图标防黑与支持者 Star 验证加固**. 修复外部模型配置中心保存时漏存 `thinking`、`budget` 与 `codex` 字段、清空自定义单价无法回退参考价及快捷切换思考强度将 `deepseek` 协议改写为 `chat` 的缺陷, 新增探测请求代次取消机制与卡片平级无障碍按钮; 为克隆挂载的品牌 SVG 图标重写唯一渐变 ID 防止隐藏容器导致 Gemini / Qwen / MiniMax / Meta 渐变图标变黑并过滤聊天流式观察器重扫; 全面加固支持者 Star 验证链路, 自动兼容 `@用户名` 与 GitHub 主页链接输入、兼容仓库改名 `elvisc06` 路由回退、复用本地已授权 GitHub 令牌与只读 `gh` CLI 突破共享代理出口 IP 匿名限流, 并在代理隧道异常时自动降级直连重试.
- **草稿附件与输入法保护、媒体灯箱双指捏合缩放与十二卡工作台栅格加固**. 修复输入框绑定文件附件后继续打字导致草稿附件列表被清空及中文输入法组合态直接切换会话导致 `isComposing` 卡死停存的问题; 媒体预览灯箱支持触控板双指捏合与围绕鼠标光标锚点平滑缩放; 会话导出弹窗补齐属性安全转义、焦点环与 `afterprint` 打印帧保活; 十二卡完整工作台补齐拖拽指针捕获、窄屏双列动态最小宽防锁死与 24 栅格行宽守恒, 轮次分支异步返回时若已切换对话不再强制跳走打断当前操作.
- **跨端桥接与继续优化**. 修复 `ide-bridge` HTTP 服务跨 TCP 分片拼接多字节 UTF-8 中文产生乱码及销毁后孤儿端口释放问题, 为 VS Code 扩展补齐切换固定会话的刷新代次门控, 修复记忆回注尾部扫描行首对齐丢首条摘要及结构化消息提取盲区, 继续优化整体流畅性与稳定性.

### 致谢

- Antigravity 界面汉化基于 Antigravity-Chinese-Localization. 感谢 aabbWei、antigravity-cn-community 贡献者及在 `#161` 反馈 Star 识别体验的 yfy2333.

</details>

<details id="v1127-en">
<summary><b>English</b></summary>

### Included Packages

- **Plugin Edition** `antigravity-context-viewer_1.1.27_plugin.zip`. Cross-platform bundle extracting to `context-viewer/` inside `~/.gemini/config/plugins/` and activating from Antigravity Customizations / Plugins.
- **Legacy Auto-Update Compatibility Bundle** `antigravity-context-viewer_1.1.27_native-plugin.zip`. Used for in-app auto-updates from older plugin installs remaining in the `context-meter` folder. For manual downloads, choose `_plugin.zip` above.
- **Standard Edition** `antigravity-context-viewer_1.1.27_<os>_<arch>.zip`. Preserves the standard installation flow.
- **VS Code Extension** `antigravity-context-viewer_1.1.27.vsix`. Installable in Visual Studio Code via `code --install-extension` or Install from VSIX, included in `checksums.txt`.

### Highlights

- **External Model Config Fidelity, Unique Brand SVG Gradient IDs & Resilient Supporter Star Verification**. Preserved `thinking`, `budget`, and `codex` fields on external model saves, preserved `deepseek` protocols during quick effort switches under file locks, added cancellable provider model detection and unnested ARIA card controls, assigned unique gradient IDs per cloned brand SVG so hidden containers never black out Gemini / Qwen / MiniMax / Meta icons, and hardened supporter Star verification to accept `@handle` or GitHub profile URLs, fall back across the `elvisc06` repository rename, reuse authorized local GitHub tokens / read-only `gh` CLI on rate-limited shared proxy IPs, and retry direct connections when proxy tunnels fail.
- **Composer Draft Attachment & IME Protection, Trackpad Pinch-to-Zoom Lightbox & 24-Column Studio Grid**. Preserved bound file attachments on subsequent typing, reset stuck `isComposing` state when switching sessions mid-IME composition, enabled trackpad pinch-to-zoom (`ctrlKey + wheel`) and cursor-anchored scaling in the media lightbox, added HTML escaping, focus trapping, and `afterprint` frame retention to Session Export, and hardened 12-card Full Studio pointer capture, narrow split-column minimums, 24-column row conservation, and non-disruptive background turn branching.
- **IDE Bridge UTF-8 Safety & Continued Optimizations**. Fixed multi-chunk `Buffer.concat` UTF-8 decoding and `dispose()` server cleanup in `lib/ide-bridge.js`, added `refreshMutationEpoch` gating in the VS Code extension, preserved line-aligned first records and structured content arrays in memory rehydration, and continued performance and stability optimizations.

### Credits

- Antigravity UI localization is based on Antigravity-Chinese-Localization. Thanks to aabbWei, antigravity-cn-community contributors, and yfy2333 (#161).

</details>

## v1.1.27 - 2026-12-24

### 简体中文
- 修复外部模型保存漏存 `thinking`/`budget`/`codex` 与快捷切换思考等级篡改 `deepseek` 协议、重写品牌 SVG 唯一渐变 ID 防变黑, 并加固支持者 Star 验证 (兼容 `@用户名`/主页链接、`elvisc06` 仓库改名回退、复用已授权令牌与 `gh` CLI 突破共享 IP 限流及代理失败直连重试).
- 修复继续打字误清已绑草稿附件与中文输入法切会话 `isComposing` 停存, 新增媒体灯箱触控板双指捏合与光标锚点缩放, 补齐导出弹窗转义与 `afterprint` 保帧及十二卡工作台指针捕获、窄屏双列防锁死与轮次分支跨会话防强跳.
- 修复 IDE HTTP 桥接跨 TCP 分片截断 UTF-8 中文、VS Code 扩展切会话刷新代次门控与记忆回注行首对齐及结构化消息提取, 继续优化整体流畅性与稳定性.

### English
- Preserved `thinking`/`budget`/`codex` fields and `deepseek` protocols in external models, assigned unique SVG gradient IDs per cloned brand icon, and hardened supporter Star verification across `@handle`/profile URLs, `elvisc06` rename fallbacks, local GitHub token / `gh` CLI rate-limit recovery, and direct-connection proxy fallback.
- Preserved bound composer draft attachments on typing, reset IME `isComposing` across session switches, added trackpad pinch-to-zoom and cursor-anchored lightbox scaling, and hardened Session Export escaping/`afterprint`, 12-card Studio pointer capture/24-grid math, and non-disruptive turn branching.
- Fixed multi-chunk UTF-8 decoding in `ide-bridge`, VS Code session-switch epoch gating, and line-aligned/structured memory rehydration, with continued performance and stability optimizations.

## v1.1.26 - 2026-12-24

### 简体中文
- 统一批量管理与全文检索的 `session_user_tags_v1.json` 存储结构并支持热重载, 新增会话增量索引尾部锚点回退检测与 `force` 排队, 加固批量迁移路径边界与 SQLite 流式账本繁忙锁退避重试.
- 解耦 Sidecar 本地快照刷新与远端手动查额度门禁并补齐代次守卫, 实现热力图浮层动态尺寸防越界、计费中心保 Canvas 局部更新与跨屏高 DPI 重绘、全页视图返回对话滚动焦点还原及右栏文件 Tab 保存保持光标与独立键盘关闭按钮.
- 消除额度看板与模型竞速在深层隐藏态下的动画帧空转与同步回流, 修复特殊字符模型 ID 渲染兼容并继续优化整体流畅性与稳定性.

### English
- Unified `session_user_tags_v1.json` schema across batch and search modules with `mtimeMs` hot-reload, added tail-anchor rollback detection and queued `force` rebuilds for incremental search indexing, and hardened batch migration path containment and SQLite `SQLITE_BUSY` streaming retry guards.
- Decoupled Sidecar local snapshot refreshes from manual remote quota probes with epoch gating, added dynamic heatmap tooltip sizing, preserved Canvas instances with DPR listeners on billing toggles, and restored native chat scroll/focus across full-page views and `Ctrl+S` file-tab saves.
- Eliminated hidden-panel `requestAnimationFrame` and synchronous reflow churn across Quota Board and Model Speed Compare, fixed special-character model ID lookups, and continued performance and stability optimizations.

## v1.1.25 - 2026-12-24

### 简体中文
- 修复悬浮额度窗与标签栏指针捕获粘连、弹窗重入双触发 `Escape` 与焦点逃逸、面板切语后代码块操作栏与思考步骤翻译缓存未即时切换及分屏提问导航胶囊动态尺寸观察重绑, 并统一配置备份定制复选框与后台弹幕零空转休眠.
- 加固切号凭据、热会话印记与 CLI 设置并发 `0o600` 原子写入、账号页刷新额度代次守卫、大响应流式背压保护、异步 `PBKDF2` 云同步远端防误覆盖检测及 Remote Control 隔离实例 PID 锁与停止工具.
- 继续优化整体流畅性与运行稳定性.

### English
- Fixed floating quota window and tab-strip pointer-capture sticking, modal re-entry `Escape` listener leaks and focus trapping, live language updates across mounted code-block actions and work-step translation caches, dynamic split-pane `ResizeObserver` rebinding, custom checkbox alignment, and zero-CPU background danmaku sleep.
- Hardened `0o600` atomic persistence across account credentials, live-session stamps, and concurrent CLI settings merges, generation-gated manual quota refreshes, `>16MB` proxy streaming backpressure, async `PBKDF2` cloud-sync `ERR_REMOTE_NEWER` protection, and isolated Remote Control PID lifecycle management.
- Continued performance and stability optimizations.

## v1.1.24 - 2026-12-24

### 简体中文
- 新增配置一键备份导出导入 (支持 AES-256-GCM 凭据加密)、本地 10 份滚动安全快照回滚及本地同步目录 / GitHub 私有 Gist / WebDAV 三通道跨设备云同步并对齐 21 国语言 (`7,887` 键) (#523).
- 深度根治千步历史长会话切换间歇性 2 秒停顿 (#516): 主进程移除 `did-start-loading` 误复位、过滤子框架页内导航、统一 60 秒零 IPC 冷却并补齐 `trigger`/`ipcMs` 诊断日志, 渲染层打通单窗格切会话 `sessionSnapshotCache` 锚点命中、有界压缩横幅扫描、长会话尾标 6.5ms 帧预算分片、9 路子模块观察器聊天子树 O(1) 短路 (`73.55ms -> 0.56ms`), 采集器新增 32 槽指纹热缓存 (`173.65ms -> 0.31ms`), 并在 `Ctrl+K` 内置一键复制零隐私脱敏切会话耗时报告.
- 打通手机端 Remote Control 多账号动态 MCP 设置开关与免重启拉起备用账号独立 `agy --remote-control` 实例及 Webhook 脱敏重连通知 (#242).

### English
- Added Configuration Backup Export/Import (with AES-256-GCM credential encryption), 10-slot rolling local snapshot rollback, and 3-channel cross-device sync (Custom Folder, private GitHub Gist, WebDAV) across 21 languages (`7,887` keys) (#523).
- Eliminated historical long-session switch stalls (#516) via main-process 60s zero-IPC cooldown armor (`did-start-loading` reset removal, subframe filtering, `trigger`/`ipcMs` logging), single-pane `sessionSnapshotCache` anchor hits, bounded compaction text extraction, 6.5ms time-sliced turn footers, 9-module `MutationObserver` chat-burst isolation (`73.55ms -> 0.56ms`), a 32-slot collector fingerprint LRU cache (`173.65ms -> 0.31ms`), and a `Ctrl+K` zero-PII redacted switch timing profiler.
- Delivered dynamic `custom_plan_v1.json` MCP toggles and `launch_account_remote_control` isolated backup-account Remote Control launching + redacted Webhook notifications (#242).

# v1.1.23

<details open>
<summary><b>简体中文</b></summary>

### 本次提供以下安装包

- **插件版** `antigravity-context-viewer_1.1.23_plugin.zip`. 跨平台通用, 解压后目录名为 `context-viewer`, 放入 `~/.gemini/config/plugins/` 后在 Antigravity 左侧 Customizations / Plugins 中启用即可.
- **旧版自动更新兼容包** `antigravity-context-viewer_1.1.23_native-plugin.zip`. 供留在 `context-meter` 文件夹的旧版插件应用内自动更新使用. 手动下载插件版请优先选择上方的 `_plugin.zip`.
- **标准版** `antigravity-context-viewer_1.1.23_<os>_<arch>.zip`. 保持原有安装与使用方式.
- **VS Code 扩展包** `antigravity-context-viewer_1.1.23.vsix`. 供 Visual Studio Code 通过 `code --install-extension` 或从 VSIX 安装使用, 并写入同一份 `checksums.txt`.

### 主要更新

- **移除全局 `body:has()` 布局树重算瓶颈、宿主字体 5 秒 TTL 缓存与非主框架加载守卫 (#521, #515)**. 移除 `command-palette-and-nav.js` 中 11 条全局 `body:has(...:not([hidden]))` 选择器, 改用根节点轻量属性 `html[data-ag-nav-obscured="true"]` 驱动零延迟隐藏, 实测 3 秒 `UpdateLayoutTree` 耗时从 `414.1ms` 降至 `29.8ms` (下降 `92.8%`, 单次最大重算元素从 `6,311` 降至 `20`). 同时为 `syncHostTypographyCssVars()` 增加 5 秒 TTL 缓存 (支持主题变更即时失效刷新) 跳过高频重复 `getComputedStyle(document.body)`, 并在 `lib/meter-main.js` 的 `onDidStartLoading` 中增加 `wc.isLoadingMainFrame() === false` 守卫以防子框架加载击穿 60 秒页内探活冷却.
- **虚拟列表逐帧稳像提问跳转、单调去重星标与贴边收起态悬停滑出 (#520, #522)**. 过滤嵌套在 `user-message` 内的 `user-input-step` 消除双星标与双倍计数, 修正增量队列保持正向单调 `data-ag-step-index`, 新增视口感知 `resolveNavigationTarget` 与 900ms 逐帧追踪稳像滚动 (免疫虚拟列表顶部旧消息卸载导致的 `scrollHeight` 骤减冲底, 到顶自动触发加载更早历史并续跳, 21 语 `7,787` 键同步补齐边界轻提示), 支持文档级 `.ag-msg-star` 点击收藏、贴边收起态鼠标靠近自动滑出展开 (`hover-to-peek`, 离开 500ms 平滑收回) 以及 `document.hidden` 后台静默跳过几何重算 `rAF` 调度.

### 致谢

- Antigravity 界面汉化基于 Antigravity-Chinese-Localization. 感谢 aabbWei 与 antigravity-cn-community 贡献者, 以及提交高性能与交互打磨 PR 的 zhoujinha (#521)、liujunchao-nju (#520) 与 wzdxhd (#522).

</details>

<details id="v1123-en">
<summary><b>English</b></summary>

### Included Packages

- **Plugin Edition** `antigravity-context-viewer_1.1.23_plugin.zip`. Cross-platform bundle extracting to `context-viewer/` inside `~/.gemini/config/plugins/` and activating from Antigravity Customizations / Plugins.
- **Legacy Auto-Update Compatibility Bundle** `antigravity-context-viewer_1.1.23_native-plugin.zip`. Used for in-app auto-updates from older plugin installs remaining in the `context-meter` folder. For manual downloads, choose `_plugin.zip` above.
- **Standard Edition** `antigravity-context-viewer_1.1.23_<os>_<arch>.zip`. Preserves the standard installation flow.
- **VS Code Extension** `antigravity-context-viewer_1.1.23.vsix`. Installable in Visual Studio Code via `code --install-extension` or Install from VSIX, included in `checksums.txt`.

### Highlights

- **Zero `body:has()` Layout-Tree Thrashing, 5s TTL Host Typography Cache & Main-Frame Loading Guard (#521, #515)**. Replaced all 11 global `body:has(...:not([hidden]))` rules in `command-palette-and-nav.js` with a lightweight root attribute `html[data-ag-nav-obscured="true"]`—cutting 3-second `UpdateLayoutTree` cost by `92.8%` (`414.1ms -> 29.8ms`, max elements recalculated per pass `6,311 -> 20`). Added a 5-second TTL cache to `syncHostTypographyCssVars()` (with instant invalidation on theme palette changes) to avoid redundant `getComputedStyle(document.body)` calls, and guarded `onDidStartLoading` in `lib/meter-main.js` with `wc.isLoadingMainFrame() === false` so subframe loads do not reset the 60s SPA probe cooldown.
- **Drift-Compensated Question Jumps Across Virtualized Chat Lists, Monotonic Star Deduplication & Hover-to-Peek Edge Dock (#520, #522)**. Deduplicated nested `user-input-step` nodes inside `user-message`, preserved forward monotonic `data-ag-step-index` ordering across incremental slices, replaced fixed-offset smooth scrolling with viewport-aware `resolveNavigationTarget` + 900ms element-tracking drift compensation (preventing virtual-list top unmounts from clamping downward jumps to the bottom and auto-loading older history at the top, synced across all 21 languages / `7,787` keys), added delegated `.ag-msg-star` bookmark clicks, hover-to-peek auto-expansion when edge-collapsed (`500ms` grace collapse), and `document.hidden` `rAF` geometry skipping.

### Credits

- Antigravity UI localization is based on Antigravity-Chinese-Localization. Thanks to aabbWei, antigravity-cn-community contributors, zhoujinha (#521), liujunchao-nju (#520), and wzdxhd (#522).

</details>

## v1.1.23 - 2026-12-24

### 简体中文
- 移除 `command-palette-and-nav.js` 中全部 11 条全局 `body:has()` 选择器改用 `html[data-ag-nav-obscured="true"]` 压降 `92.8%` `UpdateLayoutTree` 耗时, 为 `syncHostTypographyCssVars` 增加 5 秒 TTL 缓存并在 `lib/meter-main.js` 补齐 `isLoadingMainFrame() === false` 守卫 (#521, #515).
- 修复虚拟列表长会话中上一提问/下一提问跳楼层与下翻冲底问题, 消除嵌套 `user-input-step` 双星标并补齐文档级 `.ag-msg-star` 点击委托、贴边收起态鼠标靠近自动滑出展开 (`hover-to-peek`)、21 语 `7,787` 键边界轻提示与 `document.hidden` 后台跳过几何重算 (#520, #522), 新增 `tests/meter-nav-capsule-jump-and-autodock.test.js`.

### English
- Replaced all 11 global `body:has()` rules in `command-palette-and-nav.js` with `html[data-ag-nav-obscured="true"]` (`UpdateLayoutTree` time ↓92.8%), added a 5s TTL cache to `syncHostTypographyCssVars`, and guarded `onDidStartLoading` with `isLoadingMainFrame() === false` (#521, #515).
- Added drift-compensated prev/next question navigation across virtualized chat lists, nested `user-input-step` star deduplication, delegated `.ag-msg-star` clicks, hover-to-peek edge auto-expansion, 21-language boundary toasts (`7,787` keys), and `document.hidden` geometry `rAF` skipping (#520, #522), covered by `tests/meter-nav-capsule-jump-and-autodock.test.js`.

# v1.1.22

<details open>
<summary><b>简体中文</b></summary>

### 本次提供以下安装包

- **插件版** `antigravity-context-viewer_1.1.22_plugin.zip`. 跨平台通用, 解压后目录名为 `context-viewer`, 放入 `~/.gemini/config/plugins/` 后在 Antigravity 左侧 Customizations / Plugins 中启用即可.
- **旧版自动更新兼容包** `antigravity-context-viewer_1.1.22_native-plugin.zip`. 供留在 `context-meter` 文件夹的旧版插件应用内自动更新使用. 手动下载插件版请优先选择上方的 `_plugin.zip`.
- **标准版** `antigravity-context-viewer_1.1.22_<os>_<arch>.zip`. 保持原有安装与使用方式.
- **VS Code 扩展包** `antigravity-context-viewer_1.1.22.vsix`. 供 Visual Studio Code 通过 `code --install-extension` 或从 VSIX 安装使用, 并写入同一份 `checksums.txt`.

### 主要更新

- **11 项桌面端细粒度 UI 元素显隐开关与关闭态零观察器开销 (#519)**. 在设置面板新增 11 项默认开启的独立显隐开关并完整覆盖全部 21 种语言 (共 `7,784` 个字典键) 与设置页关键词搜索 (在嵌入式 IDE 中自动隐藏仅桌面端适用的开关). 顶栏新增 7 项开关 (`classicTopbarShowQuota`、`classicTopbarShowContext`、`classicTopbarShowSpeed`、`classicTopbarShowTokens`、`classicTopbarShowCli`、`topbarOverviewModeToggleEnabled`、`topbarStorageBadgeEnabled`), 支持按需精简顶栏各指标单元并在全关时自动卸载容器. 侧栏与对话新增 4 项联动开关 (`sidebarCommunityEntryEnabled`、`sidebarBatchManageEnabled`、`sidebarStorageBadgeEnabled`、`questionNavCapsuleEnabled`), 关闭时同步卸载对应入口 DOM、消息楼层收藏星标 `.ag-msg-star` 及关联的 `MutationObserver` / `ResizeObserver` 或冷启动磁盘扫描, 同时完整保留 `Ctrl+K` 命令面板与快捷键按需调用能力.

### 致谢

- Antigravity 界面汉化基于 Antigravity-Chinese-Localization. 感谢 aabbWei 与 antigravity-cn-community 贡献者, 以及提交 #519 完整 11 项细粒度显隐开关与 21 国语言对齐 PR 的 Aemilia-Lia.

</details>

<details id="v1122-en">
<summary><b>English</b></summary>

### Included Packages

- **Plugin Edition** `antigravity-context-viewer_1.1.22_plugin.zip`. Cross-platform bundle extracting to `context-viewer/` inside `~/.gemini/config/plugins/` and activating from Antigravity Customizations / Plugins.
- **Legacy Auto-Update Compatibility Bundle** `antigravity-context-viewer_1.1.22_native-plugin.zip`. Used for in-app auto-updates from older plugin installs remaining in the `context-meter` folder. For manual downloads, choose `_plugin.zip` above.
- **Standard Edition** `antigravity-context-viewer_1.1.22_<os>_<arch>.zip`. Preserves the standard installation flow.
- **VS Code Extension** `antigravity-context-viewer_1.1.22.vsix`. Installable in Visual Studio Code via `code --install-extension` or Install from VSIX, included in `checksums.txt`.

### Highlights

- **11 Granular Desktop UI Visibility Toggles with Zero-Observer Overhead When Disabled (#519)**. Added 11 backward-compatible (default `true`) visibility switches in Settings across all 21 UI languages (`7,784` locale keys) with full settings-search indexing and automatic hiding in embedded IDE hosts. Includes 7 titlebar switches (`classicTopbarShowQuota`, `classicTopbarShowContext`, `classicTopbarShowSpeed`, `classicTopbarShowTokens`, `classicTopbarShowCli`, `topbarOverviewModeToggleEnabled`, `topbarStorageBadgeEnabled`) and 4 sidebar/conversation switches (`sidebarCommunityEntryEnabled`, `sidebarBatchManageEnabled`, `sidebarStorageBadgeEnabled`, `questionNavCapsuleEnabled`). Turning off a switch unmounts its DOM nodes (including `.ag-msg-star` message bookmark stars when the Question Navigation Capsule is disabled) and disconnects associated `MutationObserver` / `ResizeObserver` watchers or startup disk-size scans while keeping `Ctrl+K` commands and keyboard shortcuts available on demand.

### Credits

- Antigravity UI localization is based on Antigravity-Chinese-Localization. Thanks to aabbWei, antigravity-cn-community contributors, and Aemilia-Lia for contributing #519.

</details>

## v1.1.22 - 2026-12-24

### 简体中文
- 合入并融合 11 项桌面端细粒度界面显隐开关 (覆盖经典顶栏五单元、概览模式切换键、顶栏/侧栏磁盘占用微标、侧栏社区讨论与批量管理入口、提问导航悬浮条及消息楼层收藏星标, 21 语 `7,784` 键全对齐), 关闭时同步卸载 DOM 与观察器并保留 `Ctrl+K` 及快捷键按需调用 (#519), 新增 `tests/meter-ui-element-visibility-toggles.test.js`.

### English
- Added 11 granular desktop UI visibility toggles across titlebar cells, mode toggle, topbar/sidebar storage badges, sidebar Community/Batch entries, and the Question Navigation Capsule + `.ag-msg-star` bookmark stars across all 21 languages (`7,784` keys), unmounting DOM nodes and disconnecting observers when disabled while preserving `Ctrl+K` and keyboard shortcuts (#519), covered by `tests/meter-ui-element-visibility-toggles.test.js`.

# v1.1.21

<details open>
<summary><b>简体中文</b></summary>

### 本次提供以下安装包

- **插件版** `antigravity-context-viewer_1.1.21_plugin.zip`. 跨平台通用, 解压后目录名为 `context-viewer`, 放入 `~/.gemini/config/plugins/` 后在 Antigravity 左侧 Customizations / Plugins 中启用即可.
- **旧版自动更新兼容包** `antigravity-context-viewer_1.1.21_native-plugin.zip`. 供留在 `context-meter` 文件夹的旧版插件应用内自动更新使用. 手动下载插件版请优先选择上方的 `_plugin.zip`.
- **标准版** `antigravity-context-viewer_1.1.21_<os>_<arch>.zip`. 保持原有安装与使用方式.
- **VS Code 扩展包** `antigravity-context-viewer_1.1.21.vsix`. 供 Visual Studio Code 通过 `code --install-extension` 或从 VSIX 安装使用, 并写入同一份 `checksums.txt`.

### 主要更新

- **空闲态 GPU / 渲染进程零无限动画空转与 Windows 裸盘符文件 URI 规范化 (#515)**. 移除三态主题开关 4 层光晕旋转 (`agTriGlowSpin`)、支持者纪念徽章常态扫光 (`agFounderBadgeSheen`)、顶栏五槽位隐藏沙漏与待机表针微摆、底栏空闲圆点及多模块静止态的常驻 `infinite` CSS 动画与常驻 `will-change`, 仅在悬停、聚焦、切换过渡或真实流式生成时按需激活并在隐藏态立即停帧, 使静止空闲态活跃动画数与 `requestAnimationFrame` 空转数双双归零, 显著压低高刷屏下的 `gpu-process` 与 `renderer` CPU 占用. 同时新增幂等 `normalizePathToFileUri()` 并在宿主请求拦截器的 4 条传输通道中对 `StatUri`、`ReadDir` 等 10 个 `LanguageServerService` 文件系统 RPC 自动将裸 Windows 盘符路径 (`C:/...`) 规范化为标准 `file:///C:/...` URI, 消除 `unknown uri scheme` 侧栏文件打开报错.
- **90 分钟长运行千步会话切换零卡顿重构与插件停用态硬样式门禁 (#516, #515)**. 在 `lib/meter-main.js` 中为存活 `webContents` 的 `did-navigate-in-page` 页内路由跳转引入 60 秒零探针冷却与 1.2 秒空闲窗口只读轻量探活, 避免在 React 挂载千步会话关键帧争抢主线程. 同时将 `command-palette-and-nav`、`work-steps-translator`、`media-lightbox`、`code-block-collapse`、`turn-branch`、`session-storage-ui` 与 `session-batch-manager` 全面改造为 O(1) 新增节点入队、每帧 6ms 时间切片消费、切路由即刻丢弃旧队列及离树节点自动剪枝与有界 LRU 缓存 (实测 2,000 步巨型会话突发挂载回调仅 `4.79ms`). 在 `plugin-gate.js` 与 `main.js` 补齐 `data-ag-plugin-disabled="true"` 全局硬样式门禁与停用态守卫, 确保在宿主 Plugins 中停用插件后进入对话不再冒出任何顶栏控件.
- **精简模式文件预览保活、顶栏碰撞避让与守护重启自定义模型保留 (#512)**. 扩展 `hasRealActiveNativeAuxContent()` 精准识别原生文件标签、代码/Diff 预览与 `SKILL.md` 正文, 确保精简模式下点击聊天文件或切换左栏时右侧文件预览正常展开不塌缩为 `0px`, 且关闭右栏后仍自动释放残留 `flex-basis` 空白壳. 解耦 `customWindowControls` 下的顶栏右上角碰撞避让, 并在守护进程 `relaunchTargetHostAfterRecovery()` 中按大小写无关剔除 `AG_METER_STATE_DIR`, 防止自动重启客户端后自定义模型配置丢失.
- **提问导航悬浮条显示开关、贴边收起、一键隐藏与设置弹窗自动避让 (#513, #514, #517, #518)**. 在设置页「侧栏与对话」与 `Ctrl+K` 命令面板中新增「显示提问导航悬浮条」双向同步开关 (对齐全部 21 种语言), 在悬浮胶囊上直接内置「贴边收起/展开」小把手 (窄屏 `<520px` 自动避让) 与 `×` 一键隐藏按钮, 并将胶囊层级降至 `z-index: 900` 配合 CSS+JS 双重检测, 在打开设置页、账号与额度弹窗、全屏独立页或外部模态对话框时零延迟自动隐藏.

### 致谢

- Antigravity 界面汉化基于 Antigravity-Chinese-Localization. 感谢 aabbWei 与 antigravity-cn-community 贡献者, 感谢提交高质量 PR 的 buyaoqifiyiyi (#512, #513) 与 Jzhiyshen (#518), 以及提供详尽日志、采样栈与体验反馈的 Tumbler47 (#514, #516)、zhoujinha (#515) 与 oppenyes (#517).

</details>

<details id="v1121-en">
<summary><b>English</b></summary>

### Included Packages

- **Plugin Edition** `antigravity-context-viewer_1.1.21_plugin.zip`. Cross-platform bundle extracting to `context-viewer/` inside `~/.gemini/config/plugins/` and activating from Antigravity Customizations / Plugins.
- **Legacy Auto-Update Compatibility Bundle** `antigravity-context-viewer_1.1.21_native-plugin.zip`. Used for in-app auto-updates from older plugin installs remaining in the `context-meter` folder. For manual downloads, choose `_plugin.zip` above.
- **Standard Edition** `antigravity-context-viewer_1.1.21_<os>_<arch>.zip`. Preserves the standard installation flow.
- **VS Code Extension** `antigravity-context-viewer_1.1.21.vsix`. Installable in Visual Studio Code via `code --install-extension` or Install from VSIX, included in `checksums.txt`.

### Highlights

- **Zero Idle GPU/Renderer Infinite Animations & Windows Bare-Drive File URI Normalization (#515)**. Removed perpetual idle `infinite` CSS animations and standing `will-change` layers across the tri-state theme switch (`4x agTriGlowSpin`), supporter badge sheen (`agFounderBadgeSheen`), hidden toolbar hourglass/gauge idle sway, idle composer dot, and background panels—activating motion strictly on hover, focus, transition, or active streaming so idle `getAnimations()` and `rAF` drop to `0` and cut high-refresh `gpu-process` / `renderer` CPU drain. Added idempotent `normalizePathToFileUri()` normalization across all 4 host transport channels for 10 `LanguageServerService` filesystem RPCs (`StatUri`, `ReadDir`, etc.) to convert bare Windows drive paths (`C:/...`) into RFC 8089 `file:///C:/...` URIs and eliminate `unknown uri scheme` errors when opening sidebar or skill files.
- **90-Minute Long-Session Switch De-Stalling & Disabled-Plugin CSS Kill-Switch (#516, #515)**. Added a 60s zero-probe SPA `did-navigate-in-page` cooldown and deferred 1.2s lightweight idle liveness check in `lib/meter-main.js`, and refactored `command-palette-and-nav`, `work-steps-translator`, `media-lightbox`, `code-block-collapse`, `turn-branch`, `session-storage-ui`, and `session-batch-manager` to O(1) incremental `addedNodes` queuing with a `<= 6ms` per-frame slice budget, instant queue cancellation on route switch, detached-node pruning, and bounded LRU caches (`4.79ms` mutation callback on a 2,000-step burst). Reinforced `plugin-gate.js` and `main.js` with a `data-ag-plugin-disabled="true"` CSS kill-switch and suspension guards so zero topbar widgets reappear while the plugin is disabled.
- **Compact Mode File Preview Preservation, Titlebar Collision Padding & Recovery Relaunch Custom Models (#512)**. Expanded `hasRealActiveNativeAuxContent()` to preserve native file tabs, code/diff editors, and `SKILL.md` previews in Compact mode without collapsing to `0px` while still releasing empty `flex-basis` void shells on close, decoupled titlebar collision padding under `customWindowControls`, and stripped daemon `AG_METER_STATE_DIR` case-insensitively during `relaunchTargetHostAfterRecovery()` so custom model configurations stay intact.
- **Question Navigation Capsule Toggle, Edge Collapse, Inline Close & Zero-Latency Modal Auto-Hide (#513, #514, #517, #518)**. Added a synchronized `Show Question Navigation Capsule` toggle in Settings -> Sidebar & Chat and the `Ctrl+K` command palette across all 21 languages, added inline edge-collapse (with automatic `<520px` narrow-pane compact docking) and `×` quick-hide buttons directly on `.ag-nav-capsule`, and lowered capsule `z-index` to `900` with zero-latency CSS+JS auto-hiding whenever Settings, Accounts & Quota, full-page views, or external `[aria-modal="true"]` dialogs open.

### Credits

- Antigravity UI localization is based on Antigravity-Chinese-Localization. Thanks to aabbWei, antigravity-cn-community contributors, PR authors buyaoqifiyiyi (#512, #513) and Jzhiyshen (#518), and issue reporters Tumbler47 (#514, #516), zhoujinha (#515), and oppenyes (#517).

</details>

## v1.1.21 - 2026-12-24

### 简体中文
- 清除三态主题开关、支持者徽章、五槽位胶囊、状态丸等模块在空闲静止态下的常驻 `infinite` CSS 动画与 `will-change`, 使静止态活跃动画数与 `rAF` 归零以消除高刷屏 `gpu-process` / `renderer` 高 CPU 占用, 并在 4 条宿主请求通道中将 `StatUri`、`ReadDir` 等文件系统 RPC 的裸 Windows 盘符路径自动规范化为 `file:///C:/...` URI (#515).
- 为 `meter-main.js` 的 `did-navigate-in-page` 增加 60 秒页内切换零探针冷却, 将 7 个会话内容观察器重构为 O(1) 入队 + 6ms 分帧时间切片 + 有界缓存以消除 90 分钟长运行后切千步会话卡死 8–13 秒的问题, 并在 `plugin-gate.js` 与 `main.js` 补齐插件 Disabled 态全局硬样式门禁 (#516).
- 合入并强化精简模式原生文件预览防 `0px` 塌缩、顶栏右上角避让与守护重启剔除 `AG_METER_STATE_DIR` 保留自定义模型修复 (#512).
- 合入并扩展提问导航悬浮条显示开关 (21 语对齐)、胶囊贴边收起与 `×` 一键隐藏微按钮及 `z-index: 900` 设置页/账号弹窗零延迟自动避让隐藏 (#513, #514, #517, #518).

### English
- Eliminated standing idle `infinite` CSS animations and `will-change` layers across the tri-state theme switch, supporter badge, five-slot toolbar, and status widgets (`0` idle animations / `0` idle `rAF`), and normalized bare Windows drive paths into RFC 8089 `file:///C:/...` URIs across 10 `LanguageServerService` filesystem RPCs (#515).
- Added a 60s SPA `did-navigate-in-page` zero-probe cooldown, refactored 7 session DOM observers into O(1) incremental `<= 6ms` time-sliced queues with bounded LRU caches to eliminate 8–13s stalls after 90m runtime on 1,758-step chats, and enforced a Disabled-state CSS kill-switch in `plugin-gate.js` and `main.js` (#516).
- Preserved Compact-mode native file previews without `0px` collapse, decoupled `customWindowControls` titlebar collision padding, and stripped daemon `AG_METER_STATE_DIR` on recovery relaunches so custom models persist (#512).
- Added the 21-language Question Navigation Capsule visibility switch, inline edge-collapse & `×` quick-hide controls, and `z-index: 900` zero-latency auto-hiding over Settings, Accounts & Quota, full-page views, and external modals (#513, #514, #517, #518).

# v1.1.20

<details open>
<summary><b>简体中文</b></summary>

### 本次提供以下安装包

- **插件版** `antigravity-context-viewer_1.1.20_plugin.zip`. 跨平台通用, 解压后目录名为 `context-viewer`, 放入 `~/.gemini/config/plugins/` 后在 Antigravity 左侧 Customizations / Plugins 中启用即可.
- **旧版自动更新兼容包** `antigravity-context-viewer_1.1.20_native-plugin.zip`. 供留在 `context-meter` 文件夹的旧版插件应用内自动更新使用. 手动下载插件版请优先选择上方的 `_plugin.zip`.
- **标准版** `antigravity-context-viewer_1.1.20_<os>_<arch>.zip`. 保持原有安装与使用方式.
- **VS Code 扩展包** `antigravity-context-viewer_1.1.20.vsix`. 供 Visual Studio Code 通过 `code --install-extension` 或从 VSIX 安装使用, 并写入同一份 `checksums.txt`.

### 主要更新

- **官方插件包源头内置权威校验标记与手动覆盖升级自动自愈 (#510)**. 在 `scripts/package-release.js` 的 `packagePluginBundle` 与 `packageNativePluginBundle` 中源头生成并打包内置权威 `.context-meter-native-plugin.json` (含全部关键运行时文件的字节大小与 SHA-256 校验值), 使用户手动解压官方 `_plugin.zip` 覆盖旧版目录时直接同步更新隐藏标记文件. 同时在 `lib/native-plugin-installer.js` 的 `inspectNativePluginIntegrity` 与 `inspectNativeMigrationStatus` 中新增干净手动覆盖升级自动识别与原位标记自愈逻辑 (当全部必需文件齐全无临时残余且 `plugin.json`、`package.json`、`meter-renderer.js` 三端版本完全一致仅遗留旧版 marker 时自动刷新对齐, 同时对真正半覆盖或缺失损坏目录继续严格触发修复), 解决从旧版手动覆盖升级后反复误报「本地插件文件不完整」及反复提示安装同版本更新的问题.

### 致谢

- Antigravity 界面汉化基于 Antigravity-Chinese-Localization. 感谢 aabbWei 与 antigravity-cn-community 贡献者, 以及详尽反馈并协助定位 #510 隐藏标记文件滞留根因的 TimeseekerKK.

</details>

<details id="v1120-en">
<summary><b>English</b></summary>

### Included Packages

- **Plugin Edition** `antigravity-context-viewer_1.1.20_plugin.zip`. Cross-platform bundle extracting to `context-viewer/` inside `~/.gemini/config/plugins/` and activating from Antigravity Customizations / Plugins.
- **Legacy Auto-Update Compatibility Bundle** `antigravity-context-viewer_1.1.20_native-plugin.zip`. Used for in-app auto-updates from older plugin installs remaining in the `context-meter` folder. For manual downloads, choose `_plugin.zip` above.
- **Standard Edition** `antigravity-context-viewer_1.1.20_<os>_<arch>.zip`. Preserves the standard installation flow.
- **VS Code Extension** `antigravity-context-viewer_1.1.20.vsix`. Installable in Visual Studio Code via `code --install-extension` or Install from VSIX, included in `checksums.txt`.

### Highlights

- **Pre-Baked Authoritative Integrity Marker in Official Plugin Zips & Automatic Stale-Marker Reconciliation After Manual Overlay Upgrades (#510)**. `packagePluginBundle` and `packageNativePluginBundle` in `scripts/package-release.js` now embed an authoritative `.context-meter-native-plugin.json` with exact byte sizes and SHA-256 `fileDigests` so manual zip extraction directly overwrites legacy marker files. In addition, `inspectNativePluginIntegrity` and `inspectNativeMigrationStatus` in `lib/native-plugin-installer.js` now detect clean manual overlay upgrades (all required files present, zero temp residues, and `plugin.json`, `package.json`, and `meter-renderer.js` strictly aligned on the new version while only the hidden marker lags behind) and atomically reconcile the marker in place—eliminating false incomplete-file warnings and same-version update loops while still flagging genuinely partial or corrupted directories.

### Credits

- Antigravity UI localization is based on Antigravity-Chinese-Localization. Thanks to aabbWei, antigravity-cn-community contributors, and TimeseekerKK for the detailed SHA-256 diagnosis on #510.

</details>

## v1.1.20 - 2026-12-24

### 简体中文
- 在 `scripts/package-release.js` 生成的 `_plugin.zip` 与 `_native-plugin.zip` 中源头内置权威 `.context-meter-native-plugin.json` 文件摘要清单, 并在 `lib/native-plugin-installer.js` 中对三端版本一致的完整手动解压覆盖目录自动原位自愈刷新滞后标记及 `installedVersion`, 消除手动覆盖更新后反复提示文件不完整与发现同版本更新的问题 (#510), 新增 `tests/meter-issue510-manual-overlay-marker-reconcile.test.js`.

### English
- Pre-baked authoritative `.context-meter-native-plugin.json` SHA-256 digests into `_plugin.zip` and `_native-plugin.zip` in `scripts/package-release.js`, and added automatic in-place stale-marker reconciliation for clean manual overlay upgrades in `lib/native-plugin-installer.js` to eliminate false incomplete-file warnings and same-version update loops (#510), covered by `tests/meter-issue510-manual-overlay-marker-reconcile.test.js`.

# v1.1.19

<details open>
<summary><b>简体中文</b></summary>

### 本次提供以下安装包

- **插件版** `antigravity-context-viewer_1.1.19_plugin.zip`. 跨平台通用, 解压后目录名为 `context-viewer`, 放入 `~/.gemini/config/plugins/` 后在 Antigravity 左侧 Customizations / Plugins 中启用即可.
- **旧版自动更新兼容包** `antigravity-context-viewer_1.1.19_native-plugin.zip`. 供留在 `context-meter` 文件夹的旧版插件应用内自动更新使用. 手动下载插件版请优先选择上方的 `_plugin.zip`.
- **标准版** `antigravity-context-viewer_1.1.19_<os>_<arch>.zip`. 保持原有安装与使用方式.
- **VS Code 扩展包** `antigravity-context-viewer_1.1.19.vsix`. 供 Visual Studio Code 通过 `code --install-extension` 或从 VSIX 安装使用, 并写入同一份 `checksums.txt`.

### 主要更新

- **直接调用 `setDisplayMode('compact')` 零空白壳收口与顶栏存储明细浮层逃逸裁剪**. 将 `revealCompactOverviewPaneIfClosed` 空壳回收与概览唤醒下沉至 `setDisplayMode('compact')` 核心层确保任意入口切回精简模式均零右侧空白死区, 将 `#ag-topbar-storage-wrap` 优先锚定至 `pane-titlebar-toolbar` 起点避开右上角原生窗口控制三键, 并把 `#ag-topbar-storage-popover` 挂载至 `document.body` 脱离 `@container/titlebar` 裁剪 (附 160ms 悬停桥接、一键复制当前会话四分类占用摘要与独立全页自动隐藏).
- **长会话提问书签浮条自适应右缘避让与全主题高对比代码块胶囊按钮**. 新增 `syncNavCapsuleGeometry` 实时追踪 `[data-testid="conversation-view"]` 右边界, 在展开右侧精简概览面板或完整工作台侧边栏时自动左移贴靠对话区右内侧并在独立全页自动隐藏, 同时将宿主代码块 `.ag-cb-bar` 与 `.ag-cb-btn` 升级为基于 `currentColor` 的深浅双主题高对比圆角胶囊样式.
- **输入框感知防碰撞单行批量动作坞与多选态快捷键**. 为左栏 `批量管理` 按钮与批量操作项补充 `white-space: nowrap` 防止窄栏折字, 将 `.ag-sbm-dock` 改为在对话主区水平居中并自动悬浮于底部聊天输入框上方 14px 单行排布, 新增多选态非输入焦点下 `Ctrl+A` 一键全选可见会话与 `Escape` 一键退出多选, 并补齐 `tests/rsi-r6-visual-overlap-and-popover-escape.test.js` 回归测试.

### 致谢

- Antigravity 界面汉化基于 Antigravity-Chinese-Localization. 感谢 aabbWei 与 antigravity-cn-community 贡献者.

</details>

<details id="v1119-en">
<summary><b>English</b></summary>

### Included Packages

- **Plugin Edition** `antigravity-context-viewer_1.1.19_plugin.zip`. Cross-platform bundle extracting to `context-viewer/` inside `~/.gemini/config/plugins/` and activating from Antigravity Customizations / Plugins.
- **Legacy Auto-Update Compatibility Bundle** `antigravity-context-viewer_1.1.19_native-plugin.zip`. Used for in-app auto-updates from older plugin installs remaining in the `context-meter` folder. For manual downloads, choose `_plugin.zip` above.
- **Standard Edition** `antigravity-context-viewer_1.1.19_<os>_<arch>.zip`. Preserves the standard installation flow.
- **VS Code Extension** `antigravity-context-viewer_1.1.19.vsix`. Installable in Visual Studio Code via `code --install-extension` or Install from VSIX, included in `checksums.txt`.

### Highlights

- **Zero-Void Direct `setDisplayMode('compact')` Recovery, Toolbar-Anchored Disk Pill & Container-Query-Escaped Breakdown Popover**. Unified `revealCompactOverviewPaneIfClosed` inside `setDisplayMode('compact')` so programmatic and shortcut transitions never leave an empty right aux shell, anchored `#ag-topbar-storage-wrap` at the start of `pane-titlebar-toolbar` clear of native window controls, and mounted `#ag-topbar-storage-popover` on `document.body` to escape `@container/titlebar` clipping with 160ms hover bridging, 1-click session storage Markdown summary copy, and standalone-page auto-hide.
- **Conversation-Pane Right-Edge Tracking for Question/Bookmark Nav Capsule & High-Contrast Code-Block Pills**. Added `syncNavCapsuleGeometry` to track `[data-testid="conversation-view"]` right bounds alongside open Overview or Full Studio sidebars and auto-hide on standalone pages, and upgraded `.ag-cb-bar` / `.ag-cb-btn` to `currentColor`-based dark/light high-contrast pills.
- **Composer-Aware Collision-Free Single-Row Batch Action Dock & Selection Shortcuts**. Added `white-space: nowrap` to sidebar batch controls, centered `.ag-sbm-dock` horizontally over the conversation pane 14px above the composer in a single non-wrapping row, added `Ctrl+A` select-all and `Escape` exit shortcuts in batch mode, and added `tests/rsi-r6-visual-overlap-and-popover-escape.test.js`.

### Credits

- Antigravity UI localization is based on Antigravity-Chinese-Localization. Thanks to aabbWei and antigravity-cn-community contributors.

</details>

## v1.1.19 - 2026-12-24

### 简体中文
- 将 `revealCompactOverviewPaneIfClosed` 下沉至 `setDisplayMode('compact')` 根治直接编程切回精简模式时的右侧辅助栏空壳残留, 修复顶栏磁盘占用胶囊在 `@container/titlebar` 下的锚定位置并将 `#ag-topbar-storage-popover` 挂于 `document.body` 视口自适应展开 (新增一键复制当前会话占用摘要与独立全页自动隐藏).
- 新增 `syncNavCapsuleGeometry` 使右侧提问书签浮条实时跟随对话主区右边界左移避让概览与工作台侧边栏并在独立全页自动隐藏, 同时将宿主代码块 `.ag-cb-bar` / `.ag-cb-btn` 升级为全主题高对比胶囊样式.
- 修复左栏批量管理按钮窄宽断字并将 `.ag-sbm-dock` 改为对话区居中悬浮于输入框上方 14px 单行排布, 新增多选态 `Ctrl+A` 全选与 `Escape` 退出快捷键及 `tests/rsi-r6-visual-overlap-and-popover-escape.test.js`.

### English
- Unified `revealCompactOverviewPaneIfClosed` inside `setDisplayMode('compact')` to eliminate residual right aux shells on direct mode switches, anchored the topbar disk usage pill at the start of `pane-titlebar-toolbar` clear of window controls, and mounted `#ag-topbar-storage-popover` on `document.body` to escape `@container/titlebar` clipping with 1-click summary copy and standalone-page auto-hide.
- Added `syncNavCapsuleGeometry` so the floating question/bookmark capsule tracks the conversation pane right edge alongside open sidebars and auto-hides on standalone pages, and upgraded `.ag-cb-bar` / `.ag-cb-btn` to `currentColor` high-contrast pills.
- Added `white-space: nowrap` to sidebar batch buttons, centered `.ag-sbm-dock` in a single non-wrapping row 14px above the chat composer, added `Ctrl+A` / `Escape` batch shortcuts, and added `tests/rsi-r6-visual-overlap-and-popover-escape.test.js`.

# v1.1.18

<details open>
<summary><b>简体中文</b></summary>

### 本次提供以下安装包

- **插件版** `antigravity-context-viewer_1.1.18_plugin.zip`. 跨平台通用, 解压后目录名为 `context-viewer`, 放入 `~/.gemini/config/plugins/` 后在 Antigravity 左侧 Customizations / Plugins 中启用即可.
- **旧版自动更新兼容包** `antigravity-context-viewer_1.1.18_native-plugin.zip`. 供留在 `context-meter` 文件夹的旧版插件应用内自动更新使用. 手动下载插件版请优先选择上方的 `_plugin.zip`.
- **标准版** `antigravity-context-viewer_1.1.18_<os>_<arch>.zip`. 保持原有安装与使用方式.
- **VS Code 扩展包** `antigravity-context-viewer_1.1.18.vsix`. 供 Visual Studio Code 通过 `code --install-extension` 或从 VSIX 安装使用, 并写入同一份 `checksums.txt`.

### 主要更新

- **全局流畅度重构、53% Shadow DOM 瘦身与 30ms 内零黑洞模式秒切**. 挂载新版 `#fsp-root` 工作台时跳过旧版 `#ctx-bento-grid` 重复渲染, 引入 `computeMemoizedSessionBreakdown` 步级指纹缓存、隐藏设置页按需渲染、`getPalette` 计算样式 TTL 缓存、精简态心跳静默短路与 16 会话 LRU 回收, 将 Shadow DOM 节点压减 53.3% (`10,125 -> 4,724`) 且点击同步切入耗时压至 `30.5ms`. 同时在完整切回精简模式时立即释放宿主百分比弹性壳宽度 (`rightVoidPx = 0`), 彻底消除右侧空白黑洞.
- **右侧工作台侧边栏自愈拖宽 (`340px–680px`)、窄宽自适应排版与布局防抖修复**. 修复多轮切换后 `#dock-aux-resizer` 隐藏状态与 `<340px` 过窄锁死问题并增加自动安全宽度恢复, 实现 `<460px` 双列与 `<300px` 单列 KPI 自适应卡片、命令审计单空态收敛、固定比例零跳动图片预览灯箱、左栏 `Ctrl+1..5` 残留快捷键徽标自愈、右上角窗口控制区悬浮球避让及宽幅底栏展示.
- **13 项核心指标统一数据源与双缓存口径规范**. 新增 `lib/meter-metrics-spec.js` 与 `docs/METRICS_SPECIFICATION.md`, 统一全界面上下文占用率为 1 位小数百分比, 明确区分 `本轮缓存` 与 `累计缓存` 双标签展示, 并收敛多账号额度回退链路.
- **全能型会话批量管理、实时磁盘占用清理中心与 `Ctrl+K` 四维检索实用套件 (21 国语言对齐)**. 新增左栏会话批量多选动作坞 (支持批量置顶、归档、`#tag` 标签、状态切换、合并导出、跨窗口交接简报、带 SHA-256 备份与一键撤销的跨项目无损迁移及安全删除), 新增左栏占用微标、顶栏四分类悬浮磁盘明细与存储清理中心 (含空间膨胀健康快诊顾问与安全回收过期临时缓存), 新增 `Ctrl+K` 全局命令面板、中英双字组全文 + `#tag` 组合检索、代码块另存为与表格 TSV 提取、长会话上下问跳转与书签及自定义快捷键, 全链路打通 ASAR Preload IPC、`live-host` 与原生插件 Sidecar.

### 致谢

- Antigravity 界面汉化基于 Antigravity-Chinese-Localization. 感谢 aabbWei 与 antigravity-cn-community 贡献者.

</details>

<details id="v1118-en">
<summary><b>English</b></summary>

### Included Packages

- **Plugin Edition** `antigravity-context-viewer_1.1.18_plugin.zip`. Cross-platform bundle extracting to `context-viewer/` inside `~/.gemini/config/plugins/` and activating from Antigravity Customizations / Plugins.
- **Legacy Auto-Update Compatibility Bundle** `antigravity-context-viewer_1.1.18_native-plugin.zip`. Used for in-app auto-updates from older plugin installs remaining in the `context-meter` folder. For manual downloads, choose `_plugin.zip` above.
- **Standard Edition** `antigravity-context-viewer_1.1.18_<os>_<arch>.zip`. Preserves the standard installation flow.
- **VS Code Extension** `antigravity-context-viewer_1.1.18.vsix`. Installable in Visual Studio Code via `code --install-extension` or Install from VSIX, included in `checksums.txt`.

### Highlights

- **Global Smoothness Refactoring, 53.3% Shadow DOM Reduction, and Sub-Frame Zero-Void Mode Switching**. Skipped duplicate legacy `#ctx-bento-grid` rendering when `#fsp-root` is mounted, added `computeMemoizedSessionBreakdown`, lazy settings rendering, `getPalette` computed-style TTL caching, idle heartbeat short-circuiting, and 16-entry LRU cache compaction (`10,125 -> 4,724` Shadow DOM nodes, `30.5ms` average click switch). Collapsed percentage flex host shells on `Full -> Compact` transitions (`rightVoidPx = 0`) to eliminate right-side blank voids.
- **Self-Healing `340px–680px` Aux Dock Resizer, Narrow-Width Responsive Layout, and Zero-Jitter Lightbox**. Restored `#dock-aux-resizer` visibility across rapid mode cycles with automatic `<340px -> 380px` safe width recovery, responsive 2-col/1-col KPI grids, single Command Audit empty state, fixed-ratio zero-shift media lightbox, stuck `Ctrl+1..5` sidebar shortcut badge healing, top-right window-controls orb exclusion, and full-width bottom status bar.
- **Unified 13-Metric Specification and Distinct Turn vs. Cumulative Cache Labels**. Added `lib/meter-metrics-spec.js` and `docs/METRICS_SPECIFICATION.md` enforcing 1-decimal context percentages, explicit Turn Cache vs. Cumulative Cache labeling, and account-scoped quota fallback.
- **Session Batch Manager, Live Disk Usage & Storage Cleanup Center, and `Ctrl+K` Productivity Suite (21 Locales)**. Added multi-select session batch actions (pin, archive, `#tag`, status, export, cross-window handoff brief, and SHA-256 vaulted undoable cross-project migration/delete), sidebar disk micro-badges with topbar 4-category breakdown popover and Storage Cleanup Center (with Storage Health Quick-Advisor), plus `Ctrl+K` command palette, CJK bigram + `#tag` 4D search, code Save As / Markdown TSV table extractor, question navigation/bookmarks, and customizable shortcuts across ASAR IPC, `live-host`, and native plugin sidecar.

### Credits

- Antigravity UI localization is based on Antigravity-Chinese-Localization. Thanks to aabbWei and antigravity-cn-community contributors.

</details>

## v1.1.18 - 2026-12-24

### 简体中文
- 完成全局流畅度重构与渲染瘦身, 跳过旧版重复 Bento 渲染并引入步级分解记忆化、隐藏面板懒渲染、`getPalette` TTL 缓存、精简态静默心跳短路、`MutationObserver` 零自激重入锁与 16 会话 LRU 缓存回收, Shadow DOM 节点减少 53.3% (`10,125 -> 4,724`), `Compact <-> Full` 连续 20 次切换零右侧黑洞 (`rightVoidPx = 0`).
- 修复右侧辅助侧边栏 `#dock-aux-resizer` 显隐与 `<340px` 过窄自愈恢复 (`340px / 380px / 680px` 自由拖宽), 实装窄宽 `2 列 / 1 列` 自适应 KPI 卡片、顶栏紧邻标签排序 (`对话 / 上下文解剖 / 请求流谱 / 时间线 / 完整工作台 / 编队`)、`>150` 行请求流谱虚拟滚动、固定比例零抽搐灯箱、左栏残留快捷键徽标自愈、右上角悬浮球避让及 `lib/meter-metrics-spec.js` 十三项统一指标口径.
- 新增会话批量多选管理与跨项目无损迁移 (`lib/meter-session-batch.js` + `src/renderer/session-batch-manager.js`)、会话实时磁盘占用微标与存储清理中心及空间膨胀快诊 (`lib/meter-session-storage-stats.js` + `src/renderer/session-storage-ui.js`)、`Ctrl+K` 全局命令面板与中英 `#tag` 四维检索/代码块另存为/表格 TSV 提取/长会话书签导航 (`lib/meter-session-search-index.js` + `src/renderer/command-palette-and-nav.js`), 全量补齐 21 国语言包 (`7,756` 键) 与 ASAR / `live-host` / Sidecar 三端路由.

### English
- Shipped global performance refactoring skipping duplicate legacy Bento rendering, adding memoized session breakdown, lazy hidden-panel rendering, `getPalette` TTL caching, compact heartbeat short-circuiting, reentrancy-locked `MutationObserver` filtering, and 16-entry LRU cache compaction (`53.3%` fewer Shadow DOM nodes; `0px` right void across 20 `Full <-> Compact` cycles).
- Fixed `#dock-aux-resizer` visibility and `<340px -> 380px` safe width self-healing across `340px–680px` drag ranges, added narrow-width 2-col/1-col responsive KPI grids, adjacent topbar view tabs, `>150`-row virtualized request table, zero-jitter fixed-flex lightbox, sidebar shortcut badge healing, top-right orb exclusion, and the 13-metric `lib/meter-metrics-spec.js` specification.
- Added Session Batch Manager & SHA-256 vaulted undoable cross-project migration, live per-session disk micro-badges & Storage Cleanup Center with Bloat Health Quick-Advisor, and `Ctrl+K` Command Palette with CJK bigram + `#tag` 4D search, code Save As, TSV table extraction, question bookmarks, and customizable shortcuts across all 21 locales (`7,756` keys) and ASAR / `live-host` / Sidecar bridges.

# v1.1.17 - 2026-12-24

### 简体中文
- 修复仓库更名为 `elvisc06/antigravity-context-viewer` 后在线更新器 `isOfficialAssetDownloadUrl` 拒绝安装及外链白名单拦截问题 (#509), 同时兼容新旧双仓库路径并保持第三方地址与路径穿越严格拦截 (`v1.1.16` 及更早版本用户手动覆盖升级一次即可恢复应用内自动更新).
- 为 `lib/meter-community-submit.js` 与 `lib/meter-star-badge.js` 补齐 4 跳 `301/302/307/308` 受信任 GitHub 重定向跟随、`/repositories/1079825753` 规范前缀记忆、`elvisc06` 作者与 Star 列表双名校验、`ETag / HTTP 304` 条件缓存、限流倒计时与持久化离线缓存兜底, 新增 `tests/meter-issue509-repo-rename-and-update.test.js` 与 `tests/rsi-github-301-etag-cache.test.js`.

### English
- Fixed in-app update asset URL verification (`isOfficialAssetDownloadUrl`) and external URL whitelists after the repository owner rename to `elvisc06/antigravity-context-viewer` (#509), supporting both current and legacy official repo paths (`v1.1.16` and earlier installs require a one-time manual update or script re-run).
- Added 4-hop `301/302/307/308` GitHub redirect following, `/repositories/1079825753` canonical prefix caching, `elvisc06` owner/star recognition, `ETag / HTTP 304` conditional requests, rate-limit countdowns, and persistent offline cache fallback in Community Hub and Star Badge, with regression suites `tests/meter-issue509-repo-rename-and-update.test.js` and `tests/rsi-github-301-etag-cache.test.js`.

## v1.1.16 - 2026-12-24

### 简体中文
- 在社区讨论全屏富文本回帖框 `.ag-cl-composer.is-rich` 顶部新增 2×5 极简裸点阵高度拉伸把手 `.ag-cl-composer-resize-grip` (`data-testid="ag-cl-composer-resize-grip"`, `28×10` 10 圆点无外框 SVG, `cursor: ns-resize`), 禁用 `textarea` 原生右下角缩放角标, 实现常态/悬浮/按压拖拽三态反馈与 500Hz 指针合帧拉高、边界夹紧、`ag_cl_composer_height_v1` 持久化及双击还原 `78px`.
- 在编辑器工具栏最右侧新增对角展开/收起按钮 (`data-testid="ag-cl-composer-expand-toggle"`), 支持 `78px <-> 240px` 一键切换并与预览区同步高度, 补齐 21 国多语言无障碍提示并新增 `tests/meter-community-composer-bare-dot-grip.test.js` 回归测试.

### English
- Added a minimalist bare 2×5 dot-matrix top resize grip (`.ag-cl-composer-resize-grip`, `data-testid="ag-cl-composer-resize-grip"`) above the Community Hub rich composer with tri-state hover/active feedback, disabled native textarea resize handle, 500Hz rAF pointer dragging clamped to `[60px, maxH]`, `ag_cl_composer_height_v1` persistence, and double-click reset to `78px`.
- Added a pure line-art diagonal expand/restore toggle at the right end of the composer toolbar (`data-testid="ag-cl-composer-expand-toggle"`) switching between `78px` and `240px` in sync with the preview pane, complete with 21-locale labels and `tests/meter-community-composer-bare-dot-grip.test.js`.

## v1.1.15 - 2026-12-24

### 简体中文
- 社区讨论右侧讨论串新增底部居中悬浮胶囊 `.ag-cl-jump-bottom-pill` (`data-testid="ag-cl-jump-bottom-btn"`), 楼层头部配套紧凑到底部按钮 (`data-testid="ag-cl-stream-jump-bottom"`) 并复用至悬浮小卡模式, 支持 `> 64px` 显隐、`> 3200px` 长楼层瞬达平滑滚底、纯线条 SVG、`:active` 物理按压缩放与 21 语种完整对齐.
- 社区讨论左栏头部新增收起按钮 `.ag-cl-collapse-left-btn` (`data-testid="ag-cl-collapse-left-btn"`), 收起后通过 `.ag-cl-hub-grid.is-left-collapsed` 撑满右侧全宽聊天讨论区并持久化至 `ag_cl_left_collapsed_v1`, 右栏主楼与新建页头部按需展示「话题广场」一键展开胶囊 `.ag-cl-expand-left-btn`.
- 在 `src/renderer/insights-and-views.js` 与 `src/renderer/community-lounge.js` 的独立页隔离规则中隐藏 `[data-testid="toggle-aux-sidebar"]` 等原生顶栏残留按钮并校准 `ag-standalone-titlebar-mask` 右边界, 完整保留系统窗口控制三键, 退出独立页后立即恢复原状, 并新增 `tests/meter-community-collapse-scrollbottom-and-auxhide.test.js` 回归校验.

### English
- Added the centered floating jump-to-bottom pill (`.ag-cl-jump-bottom-pill`), stream-header compact button (`data-testid="ag-cl-stream-jump-bottom"`), and floating-card jump-to-bottom support in Community Hub with `> 64px` visibility threshold, `> 3200px` fast-forward smooth scroll, pure line-art SVG icons, tactile `:active` scale feedback, and 21-locale translations.
- Added left topic/PR channel sidebar collapse/expand controls (`.ag-cl-collapse-left-btn` and `.ag-cl-expand-left-btn`) with `ag_cl_left_collapsed_v1` persistence so the right discussion and composer pane expands to full width when collapsed.
- Hid `[data-testid="toggle-aux-sidebar"]` and adjacent native session titlebar actions on standalone fullpages while preserving `[data-testid="custom-window-controls"]` and clean `ag-standalone-titlebar-mask` alignment, with full regression coverage in `tests/meter-community-collapse-scrollbottom-and-auxhide.test.js`.

## v1.1.14 - 2026-12-24

### 简体中文
- 将左上角顶栏三态深浅切换胶囊 (`#ag-theme-tri-switch-host`) 由 `82x26px` 收窄为 `56x21px` (`TRACK_W=296`, `TRACK_H=112`, `THUMB_W=88`, `THUMB_H=96`, `TRAVEL_PX=192`, `CANVAS_CSS=68`, `ZOOM=0.19`), 调整 `.stop-hints` 内边距 `0 4px` 与 `.anchor` 偏移 `8px` 实现三档中心 (`52 / 148 / 244`) 同心对齐.
- 在 `src/renderer/main.js` 将挂载 `marginLeft` 收敛为 `0px` 直接复用宿主 `gap-1`, 使胶囊右缘稳停在 `242px` (位于 `256px` 左侧边栏分界线以内 14px), 并新增 `tests/meter-theme-tri-switch-compact-bounds.test.js` 回归校验.

### English
- Compacted the topbar tri-state theme switch capsule (`#ag-theme-tri-switch-host`) from `82x26px` to `56x21px` (`TRACK_W=296`, `TRACK_H=112`, `THUMB_W=88`, `THUMB_H=96`, `TRAVEL_PX=192`, `CANVAS_CSS=68`, `ZOOM=0.19`) with `0 4px` stop-hint padding and `8px` anchor offsets for concentric three-stop alignment (`52 / 148 / 244`).
- Changed `marginLeft` to `0px` in `ensureMenuBarThemeSwitch()` (`src/renderer/main.js`) so the capsule rests at `left=186px`, `right=242px` inside the `256px` left sidebar divider, and added `tests/meter-theme-tri-switch-compact-bounds.test.js`.

## v1.1.13 - 2026-12-24

### 简体中文
- 恢复顶栏精简/完整切换键 (`#ag-overview-mode-toggle-btn`) `28x28` 正圆中性悬浮底圈、原生深碳圆角胶囊提示与 `scale(0.88)` 物理按压下沉反馈, 并同步补齐 `.panel-mode-switch-btn`、`.ag-ctb-full` 与 `.ag-cp-hdr-switch-btn` 的按压态交互.
- 合入社区 PR #508 (`@buyaoqifiyiyi`): 在 `lib/custom-generation.js` 中对 `responses` 协议收到 `response.completed` / `response.incomplete` 终态事件并产出末帧后及时结束下游 SSE, 避免上游保活拖尾并保留 Chat Completions 尾部 usage 读取.
- 将三份 README 贡献者时间轴升级为 5 段 `920x500` 大字号横向滑动画卷（覆盖 43 位外部贡献者与 101 笔已采纳 PR）, 并为 5,000 Star 推球攀登图接入 `generate-star-climb-svg.mjs`、`sync-star-climb-svg.yml` 与独立 `live-assets` 分支实时同步.

### English
- Restored the `28x28` circular neutral hover ring, body-mounted dark pill tooltip, and `scale(0.88)` physical press depression on `#ag-overview-mode-toggle-btn`, along with matching press feedback across `.panel-mode-switch-btn`, `.ag-ctb-full`, and `.ag-cp-hdr-switch-btn`.
- Merged community PR #508 (`@buyaoqifiyiyi`): ended downstream SSE streams immediately after `response.completed` / `response.incomplete` terminal events for the `responses` protocol in `lib/custom-generation.js` while preserving cleanup and Chat Completions trailing usage reads.
- Upgraded README contributors timelines to a 5-segment `920x500` large-font horizontal scroll strip (43 external contributors, 101 merged PRs) and wired live GitHub Star climb SVG sync via `generate-star-climb-svg.mjs`, `sync-star-climb-svg.yml`, and the orphan `live-assets` branch.

## v1.1.12 - 2026-12-24

### 简体中文
- 修复顶部额度条偶发不显示问题 (#507): 新增 O(1) 顶栏自愈函数 `ensureTopbarUsageStripMounted()` 并接入 `flushHostDomMutationCheck` 快慢双路径、`syncRadialOrbVisibility` 全页退出恢复、`renderQuotaBoard` 异步额度回调与 `tick` 巡检, 过滤祖先 `display: none` 隐藏顶栏缓存并支持 `pane-titlebar-toolbar` 延迟按钮水合容器兜底, 同时覆盖 5 槽位胶囊与经典顶栏模式并新增 `tests/meter-issue507-topbar-quota-selfheal.test.js`.
- 合入社区 PR #506 (关联 #503 / #504): 修复精简模式下打开完整工作台时 `data-panel-docked="true"` 被误移除导致压缩为 416px 窄条的问题, 并在 `tests/meter-workbench-overview-and-perf.test.js` 补齐基于真实 `lib/meter-renderer.js` 的完整 E2E 回归测试. 感谢 @1051784102 反馈与 @Leon40818 贡献.

### English
- Fixed intermittent missing topbar quota strips (#507): added O(1) `ensureTopbarUsageStripMounted()` across `flushHostDomMutationCheck` fast/slow paths, `syncRadialOrbVisibility` fullpage exit restoration, `renderQuotaBoard` async quota refreshes, and `tick()` sweeps, filtered hidden cached headers with `isTopbarAnchorNodeVisible()`, added a `pane-titlebar-toolbar` container fallback for both capsule and classic topbar styles, and added `tests/meter-issue507-topbar-quota-selfheal.test.js`.
- Merged community PR #506 (related to #503 / #504): preserved `data-panel-docked="true"` for compact-mode Full Workbench overlays and added built-renderer Chromium E2E coverage in `tests/meter-workbench-overview-and-perf.test.js`. Thanks to @1051784102 and @Leon40818.

## v1.1.11 - 2026-12-23

### 简体中文
- 建立 Sidecar 与 `live-host` 双层测试态外部唤起拦截防线 (`isExternalOpenBlockedInTestMode`), 同步加固 `meter-accounts`、`meter-community-submit`、`meter-file-reveal`、`meter-cli-ui`、`meter-cli-launcher`、`meter-main` 与 `ide-bridge` 全部未 mock 外部打开入口及控制字符 URL 校验, 防止自动化测试弹出宿主机浏览器.
- 新增 `scripts/isolated-env-guard.js` 隔离运行器防环境变量分裂校验器, 并将 `tests/meter-open-external-testmode-guard.test.js`、`tests/meter-lib-external-launch-guards.test.js` 与 `tests/meter-isolated-runner-env-contract.test.js` 注册进 `scripts/run-tests.js`.

### English
- Added dual-layer test-mode external launch blocking (`isExternalOpenBlockedInTestMode`) in `lib/live-host.js` and `sidecars/panel/main.mjs`, hardened all remaining external browser/file/terminal launch paths and control-character URL validation across `meter-accounts`, `meter-community-submit`, `meter-file-reveal`, `meter-cli-ui`, `meter-cli-launcher`, `meter-main`, and `ide-bridge`, and eliminated accidental browser popups during automated tests.
- Added the `scripts/isolated-env-guard.js` split-brain environment contract validator and registered `tests/meter-open-external-testmode-guard.test.js`, `tests/meter-lib-external-launch-guards.test.js`, and `tests/meter-isolated-runner-env-contract.test.js` in `scripts/run-tests.js`.

## v1.1.10 - 2026-12-23

### 简体中文
- 修复 Electron Preload 隔离世界与 Sidecar CDP 主世界因 `window` 隔离但共享 `document` 导致的双实例 60fps 乒乓互删左侧栏按钮问题. 在 `src/renderer/main.js` 落地跨 JS 世界 DOM 事件单例互斥协议 (`ag-context-meter:cross-world-supersede`), 在 `src/renderer/community-lounge.js` 与 `src/renderer/insights-and-views.js` 实现同 ID 健康在位按钮无损收编与捕获阶段点击接管 (即时兼容未重启的旧版 Preload 窗口), 并在 `lib/live-host.js` 的 `inspectPageInjectionState` 中识别共享 DOM 的 Preload 版本号以杜绝同版本重复注入, 同步在 `tests/meter-v119-sidebar-community-mount-selfheal.test.js` 补齐 600ms 零互删与跨世界停机真浏览器回归测试.

### English
- Resolved the 60fps cross-world ping-pong removal loop between Electron Preload (Isolated World) and Sidecar CDP (Main World) instances competing over left sidebar buttons. Added the `ag-context-meter:cross-world-supersede` DOM singleton handshake in `src/renderer/main.js`, lossless in-place adoption with capture-phase click takeover in `src/renderer/community-lounge.js` and `src/renderer/insights-and-views.js` for un-restarted legacy Preload windows, and shared-DOM Preload version detection in `lib/live-host.js` (`inspectPageInjectionState`), backed by new real-browser cross-world zero-removal regression tests.

## v1.1.9 - 2026-12-23

### 简体中文
- 修复左侧栏「社区讨论」(`#ag-sidebar-community-btn`) 与「上下文汇总」(`#ag-sidebar-insights-btn`) 在 `Ctrl+R` 刷新、精简模式 (`displayMode === 'compact'`)、原生插件 `#sidebar-plugin-nav-items` 二次 reconcile 及整棵 `.bg-sidebar` 容器替换时的偶发漏挂与延迟挂载问题. 新增 O(1) 零回流 `ensureSidebarCustomNavEntriesMounted()` 巡检、文档级冷启动/整栏替换引导观察器、`subtree: true` 监测及四场景真浏览器自愈回归测试 `tests/meter-v119-sidebar-community-mount-selfheal.test.js`.

### English
- Eliminated intermittent missing or delayed left sidebar mounts for Community Hub (`#ag-sidebar-community-btn`) and Context Summary (`#ag-sidebar-insights-btn`) across `Ctrl+R` reloads, Compact Mode, native `#sidebar-plugin-nav-items` reconcile passes, and full `.bg-sidebar` DOM replacements. Added O(1) zero-reflow `ensureSidebarCustomNavEntriesMounted()` checks, document-level boot/detach observers, `subtree: true` sidebar observation, and the 4-scenario real-browser test `tests/meter-v119-sidebar-community-mount-selfheal.test.js`.

## v1.1.8 - 2026-12-23

### 简体中文
- 合入社区 PR #504 (Closes #503): 将完整工作台顶部 01 概览卡默认最小高度展开至 `254 / 258 / 260 px` 实现 12 格 KPI 与迷你折线 0 裁切, 新增按 `(ledgerSig, dataRev)` 共享的 12 卡数据归一化与画布几何缓存、首帧 3 卡渐进分帧挂载、纯几何 `resize` 直通与防回弹、`resumeVisible()` 隐藏期恢复以及 `< 140ms` 高频亮暗主题连切单次尾帧 `rAF` 合并重绘.
- 合入社区 PR #505: 在原生 Sidecar 单次 CDP 探活中附带校验运行时汉化存活态与配置签名, 修复顶层页面冷启动 `non_host_page` 被内置 iframe 掩盖的问题, 实现原地刷新、冷启动竞态与内置 `plugin://` 子框架的自动汉化自愈恢复, 同时完整保留 `v1.1.7` 冷启动防双反代抢绑护栏. 感谢 @Leon40818 与 @ruohaoli63 贡献.

### English
- Merged community PR #504 (Closes #503): expanded Full Workbench 01 Overview KPI card default height to `254 / 258 / 260 px` for zero clipping, added shared `(ledgerSig, dataRev)` 12-card data and canvas geometry caching, progressive 3-card first-frame mounting, pure geometry `resize` bypass with anti-snapback, `resumeVisible()` hidden-period catch-up, and coalesced `< 140ms` rapid light/dark theme burst redraws.
- Merged community PR #505: piggybacked runtime localization liveness and config signature checks onto single-eval Sidecar CDP probes, prevented builtin iframes from masking `non_host_page` cold-boot pages, and self-healed CDP runtime localization across reloads, cold-boot races, and builtin `plugin://` subframes while preserving all `v1.1.7` cold-boot anti-hijack proxy guards. Thanks to @Leon40818 and @ruohaoli63.

## v1.1.7 - 2026-12-23

### 简体中文
- 修复冷启动 CloudCode 双反代抢绑打断首屏 `get_auth_status` 跳回 `/onboarding` 问题, 静态挂载时仅内存同步规则不发冗余 `SetCloudCodeURL` RPC, Sidecar / `live-host` 自动礼让宿主 `--cloud_code_endpoint` 本地反代, 并同步双写 `~/.gemini/antigravity/antigravity-unified-session` 槽位标志.
- 根治全窗口动态光学背景激活期间滚动左侧会话列表导致的已置顶会话标题与时间重影问题 (#500), 将左侧栏毛玻璃抽离至 `::before` 独立背板、保护吸顶分组头遮蔽底色、屏蔽全窗口沉浸期滚动 `mask-image` 通道并清理静止态冗余 GPU 合成层.
- 合入社区 PR #502 (Closes #501) 修复输入草稿跨项目与首轮发送幽灵恢复条, 建立权威项目作用域解析、Turn-1 防回写确认窗、15 秒首轮对齐及同编辑器跨项目草稿与附件迁移. 感谢 @TimeseekerKK 与 @Leon40818 反馈及贡献.

### English
- Prevented cold-boot dual CloudCode proxy hijacks from canceling initial `get_auth_status` requests (`syncLs: false` memory override sync when statically attached, Sidecar/`live-host` yield to host `--cloud_code_endpoint`, and Hub `antigravity-unified-session` flag sync).
- Fixed pinned sidebar conversation title and timestamp ghosting while scrolling under full-window dynamic backgrounds (#500) by moving sidebar frosted glass to an isolated `::before` backdrop, preserving sticky section-header opacity, clearing full-immersive scroller `mask-image`, and trimming idle GPU layers.
- Merged community PR #502 (Closes #501) fixing Composer draft cross-project ghost banners and Turn-1 send races with authoritative scope resolution, async clear protection, 15s first-turn reconciliation, and text/attachment retarget migration. Thanks to @TimeseekerKK and @Leon40818.

## v1.1.6 - 2026-12-23

### 简体中文
- 修复「社区讨论」创建 Issue / PR 后在左栏闪现消失并被切回置顶 `#161` 的同步竞态问题. 后端在 REST API 与 `gh-cli` 双通道新增 `upsertCreatedThreadIntoSnapshots` 写穿内存与磁盘快照并返回归一化 `thread`/`author`/`body`, 将 `computeSafeSinceIso` 回退余量扩大至 `60s`; 前端引入 3 分钟 `recentlyCreatedThreads` 保活合并池、创建后自动放行筛选与搜索框、定位新帖并自动聚焦右侧底部回复框直接开聊, 并将后台核对延后 `2500ms`. 同步新增 `tests/meter-community-create-optimistic-pin.test.js` 后端与真 Chromium E2E 回归测试.

### English
- Fixed the Community Hub sync race where newly created Issues and PRs flickered out of the left list and jumped back to pinned `#161`. Added backend `upsertCreatedThreadIntoSnapshots` write-through across REST API and `gh-cli` channels with normalized `thread`/`author`/`body` payloads and a `60s` `computeSafeSinceIso` lookback; added a 3-minute client `recentlyCreatedThreads` merge pool, filter/search reset, direct thread focus into the reply composer, and a `2500ms` deferred background sync, verified by `tests/meter-community-create-optimistic-pin.test.js`.

## v1.1.5 - 2026-12-23

### 简体中文
- 合入社区 PR #496 (Closes #495), 修复 Antigravity 2.43+ 单张上传图片发送后灯箱先显示低清模糊缩略图再变高清的问题. 过滤与 `displaySrc` 一致的降级 Fiber URL 防止短路 Layer 1, 新增有界跨发送 LRU 映射 `thumbHdStore` (`24` 条 / `48 MiB`) 与候选优先级, 将 Fiber 遍历深度提升至 `28`, 支持非零 `byteOffset` `Uint8Array` 切片、`Wwd` `props.media[index]` 索引与 `button[aria-label]` 文件名提示, 并完整保留用户上传视频灯箱直览能力 (#478). 感谢 @Leon40818 贡献.

### English
- Merged community PR #496 (Closes #495) fixing single uploaded image Lightbox thumbnail fallback after send on Antigravity 2.43+. Filtered degraded Fiber URLs matching `displaySrc` to prevent Layer 1 short-circuiting, added a bounded cross-send LRU `thumbHdStore` (`24` entries / `48 MiB`) with candidate priority, raised Fiber depth to `28` with non-zero `byteOffset` `Uint8Array` slicing, `Wwd` `props.media[index]`, and `button[aria-label]` filename hints, while preserving inline user-uploaded video Lightbox previews (#478). Thanks to @Leon40818 for contributing.

## v1.1.4 - 2026-12-23

### 简体中文
- 合入社区 PR #454 (#449) 并将完整工作台 (Packs A-D)、精简右侧面板与所有浮层统一接入宿主主题配色引擎, 同步对齐 `readHostThemeConfigAsync` 的 `themeFilesSig` 缓存签名, 并修正创始流光金浅色模式全场景 WCAG AA+ 文字对比度 (#463).
- 修复 OpenAI Responses 协议长思考与工具回合未转发推理流及无 SSE 保活导致 300s 499 超时问题 (#489), 新增 `15s` SSE `: keepalive` 心跳; 同步优化 `scripts/build-renderer.js` 将 VS Code IDE 精简包压至约 `7.03 MiB`.
- 合入社区 PR #483 (#480) 重构图文辅助讲解 Python 探测与 PEP 668 隔离受管 venv 及 `uv pip` / `ensurepip` 多安装器分流; 合入 PR #478 (#475) 支持文件灯箱直览用户上传视频附件; 合入 PR #494 (#493) 修复嵌套代码块折叠 AND 门锁死与假折叠条.
- 合流双贡献者 PR #481 与 PR #488 (#487) 消除设置页语言下拉 10px 空白扁条并升级顶层 Body Portal 居中 3D 环形滚轮; 合入 PR #486 (#484) 将底栏 5 张悬浮详情卡迁至顶层 Body Portal 防止被输入框流光覆盖; 合入 PR #485 (#482) 为完整工作台 `keydown` 增加 `contenteditable`/IME 保护并补齐 21 国 `unattributedAccount` 译文.
- 合入 PR #492 (#491) 与 PR #477 (#474) 在完整工作台保留会话顶栏与四视角浮条、守卫主输入框最小高度并释放残留 `inert`; 合入 PR #479 (#476) 并根治 #490, 全量加固 0x0 透明 Portal 外壳、macOS 标题栏避让与 FSP 四套 Pack 悬浮提示 `[hidden]` 默认隐藏.

### English
- Merged PR #454 (#449) unifying Full Workbench (Packs A-D), Compact Pane, and overlay theming across all built-in and external JSONC themes with `themeFilesSig` L3 cache alignment, plus WCAG AA+ light-mode Founder Gold typography contrast fixes (#463).
- Fixed OpenAI Responses streaming reasoning deltas and added 15s SSE `: keepalive` heartbeats to prevent 300s 499 timeouts (#489), while tightening IDE slim bundle builds in `scripts/build-renderer.js` to ~`7.03 MiB`.
- Merged PR #483 (#480) for PEP 668 plugin-managed isolated Visual Explain venvs and `uv pip`/`ensurepip` routing, PR #478 (#475) for inline user-uploaded video Lightbox previews, and PR #494 (#493) for nested `<pre>` code-block collapse isolation.
- Integrated dual-contributor PR #481 & PR #488 (#487) fixing the 10px ghost language bar with a centered top-layer circular 3D wheel, PR #486 (#484) moving composer status bar float cards into a top-layer body portal above composer glow, and PR #485 (#482) adding `contenteditable`/IME keydown guards plus 21-language `unattributedAccount`.
- Merged PR #492 (#491) and PR #477 (#474) preserving studio top chrome, enforcing composer min-height, and releasing stale `inert`, alongside PR #479 (#476) and #490 fixes hardening 0x0 transparent body portals, macOS titlebar masks, and default-hidden FSP Packs A-D tooltips.

## v1.1.3 - 2026-12-23

### 简体中文
- 全链路交互响应速度重构. 21 国矢量国旗 3D 滚轮改为单击任意语种一步确认并丝滑收起, 面板语言切换采用可见优先与隐藏面板惰性分片刷新并移除冗余全量账本重算, 首帧反馈压至约 `14ms` 单帧内.
- 全插件设置开关、分段器与下拉菜单实现点击当帧乐观反馈、节点池复用与失败精准回滚. 主进程与桥接层新增 `savePluginSettingsAsync` / `safeWriteJsonAsync` 异步微批合并落盘, 消除同步文件锁阻塞.
- 全局常驻 `MutationObserver` 补齐插件自有节点短路过滤、单帧合批与先读后写两阶段调度, 消除写后自激与强制同步回流. 顶栏精简与完整切换键全状态保持零颜色变化.
- 内置全仓库 100% 全量 GitHub Issues & PRs 双向社区广场独立全页, 对齐客户端原生背景色, 支持仅输标题极简开 Issue、`0.5x`–`2.0x` 可调速弹幕、图片与 GIF 灯箱预览及完整 GFM 跟帖.
- 全项目面板接入滚动锚点保位防跳回顶部守卫, 繁體中文更新为 HK 紫荆旗, 切号菜单语言行恢复纯文字, 并完整适配 Antigravity `2.43.0`.

### English
- Full-plugin interaction latency overhaul: one-click confirmation on the 21-flag 3D language wheel, visible-first + lazy-sliced `applyPanelLanguage` (~`14ms` single-frame feedback without redundant 365-day ledger recalculation), optimistic single-frame switches/dropdowns with failure rollback, and non-blocking coalesced `savePluginSettingsAsync` / `safeWriteJsonAsync` persistence.
- Hardened persistent `MutationObserver` modules with plugin-subtree O(1) filtering, rAF batching, and read-then-write phase separation to prevent self-trigger storms and forced reflows; locked Compact/Full mode toggle buttons to zero color tint across all states.
- Shipped the standalone left-sidebar full-repo GitHub Issues & PRs Community Hub aligned to the native host background palette (title-only 1-second Issue creation, `0.5x`–`2.0x` danmaku, inline GFM images/GIFs with Lightbox, vector reactions), global scroll-anchor preservation, HK Bauhinia vector flag for `zh-TW`, text-only account language row, and Antigravity `2.43.0` compatibility.

## v1.1.2 - 2026-12-23

### 简体中文
- 修复「侧栏救援」快捷入口设置在「左侧会话栏」(`sidebar-panel-bar`) 时图标靠最左、文字偏居中的间距错位问题 (#471). 统一左侧会话栏与左侧主导航两处入口采用 `flex-start` 左对齐、紧凑 `6px`–`14px` 图标文字间距与不拉伸标签, 排除居中「新建会话」胶囊采样并同步深浅双主题文字色与图标纵轴对齐. 感谢 @TimeseekerKK 反馈.

### English
- Fixed the left-sidebar Panel Rescue shortcut icon-to-label spacing misalignment in `sidebar-panel-bar` mode (#471), unifying `flex-start` alignment, compact `6px`–`14px` icon-to-label spacing, centered New Chat capsule exclusion, horizontal icon alignment, and instant dark/light theme color parity. Thanks to @TimeseekerKK for reporting.

## v1.1.1 - 2026-12-22

### 简体中文
- 模型额度看板 `#panel-quota` 升级为默认屏幕居中、可拖拽移动、右下角自由缩放且外部打字常驻不误关的独立悬浮窗口, 其余下拉面板紧贴顶栏底边对齐零浮空.
- 重写「最近的套餐用量 & 重置历史记录」为 100% 底层真实 SQLite `quota_boundary_snapshots` 原生采样链路 (覆盖 `weekly` 与 `5h`), 彻底废除估算蓝柱与假重置线, 并修复右上角刷新数据双转圈与实时配额联动刷新.
- 为全项目分段滑块与页面按钮补齐 `!important` 宿主样式隔离、激活底块对比度与延迟挂载自动同步; 完整切精简自动关闭右侧辅助边栏零留白、可靠展开概览面板并彻底去除模式切换键蓝底.
- 主对话顶部四视图胶囊栏改为紧凑 `fit-content` 不透明实心底色, 消除幽灵横向滚动条、点击滑飞与透字; 社区直通提交工作台统一为原生深碳风格与磁吸分段标签, 全项目升级定制圆角复选框.
- 仓库根 `README.md` 切换为英文首选主文档, 简体中文迁至 `docs/readme/README.zh-CN.md`, 同步全量 22 份多语言导航栏零死链.
- 修复 Windows 下 `Reveal in File Explorer` 启动 `explorer.exe` 因 `windowsHide: true` 导致窗口隐藏无响应的问题 (#470). 感谢 @linyang78 精准定位.
- 合入社区 PR #466 修复原生插件模式在线更新状态与热重载交接, 合入社区 PR #469 (#468) 修复多轮发送草稿漏清与超限附件拒收误弹恢复条. 感谢 @Blackwatch927 与 @Leon40818 贡献.

### English
- Upgraded `#panel-quota` into a centered, draggable, resizable floating Model Quota window that stays open while typing in chat, and aligned all remaining dropdown popovers flush to the host top bar.
- Rewrote recent plan usage and reset history to read strictly from underlying SQLite `quota_boundary_snapshots` (`weekly` and `5h`), retiring synthetic estimates and fixing the double refresh spinner with live quota sync.
- Added `!important` host CSS immunity, active-pill contrast, and deferred mount sync to all segmented sliders and action buttons; auto-closed the right auxiliary sidebar on Full-to-Compact switch with zero gap, reliable Overview reveal, and zero blue toggle tint.
- Compacted the top four-view pill bar to `fit-content` with solid opaque backing (no ghost scrollbars, click drift, or text bleed), unified the inline community composer with native dark-carbon styling and magnetic tabs, and rolled out custom rounded checkboxes project-wide.
- Promoted English to root `README.md`, moved Simplified Chinese to `docs/readme/README.zh-CN.md`, and synchronized all 22 localized README navigation bars with zero broken links.
- Fixed Windows `Reveal in File Explorer` spawning a hidden Explorer window by setting `windowsHide: false` for `explorer.exe` (#470). Thanks to @linyang78 for diagnosing.
- Merged community PR #466 (native plugin update hot-reload state handoff) and PR #469 / #468 (Lexical/route draft cleanup and >20 MiB rejected-attachment verification). Thanks to @Blackwatch927 and @Leon40818 for contributing.

## v1.1.0 - 2026-12-22

### 简体中文
- 精简切完整模式无条件直接打开并嵌入右侧边栏, 彻底消除覆盖主对话文字的临时浮窗, 并与原生 `[data-testid="overview-panel"]` 平滑协同.
- 修复设置侧栏 `Context Viewer` 分组小标题字号偏大变亮白问题, 全插件字体栈与字重阶梯实时同步并对齐原生客户端, 同时修正设置侧栏 `"System"` 分组译名为 `"系统"`.
- 全项目所有连续拖动拉杆滑块 `<input type="range">` 接入纯 GPU 悬停微弹放大发光环与纯数学 `--ag-range-pct` 填充轨道动态追踪, 主对话顶部四视图切换栏与设置页导航栏接入指针悬停磁吸追随与 `130ms` 无感保活切页动效.
- 合入社区 PR #461 (#458), 精简模式支持可选开启新会话自动展开右侧概览面板 (默认关闭, 尊重当前会话手动关闭与冷却保护). 感谢 @Jeffgithub0029 贡献.
- 合入社区 PR #464, 修复 Antigravity 2.42+ 周期鉴权重置导致的上下文上限代理静默失绑问题, 并在双端与 21 国语言设置中新增默认关闭的「防失绑自动重连」开关 (具备回声冷却、流式生成推迟与 7 分钟零流量指数退避). 感谢 @Blackwatch927 贡献.
- 合入社区 PR #465, 修复浮层与整页模式顶栏操作区和预设栏叠层及 472px 窄浮层裁切, 并消除流光黑金主题顶栏 14px 位移留白. 感谢 @Blackwatch927 贡献.
- 恢复输入框流光关闭时状态栏空闲圆点共用的 30 秒休眠定时器, 优化总览/趋势卡画布批量读写消除拖拽同步回流, 并修复下一句多行预测首次同步撑高偏矮裁切问题.

### English
- Made Compact-to-Full switching unconditionally dock and open directly in the right `aux` sidebar, eliminating the legacy fallback overlay over chat text while coordinating with `[data-testid="overview-panel"]`.
- Fixed the oversized bright-white `Context Viewer` section header in the host settings sidebar, aligned plugin font stacks and weights to live `--ag-host-font-family`, and corrected the `"System"` sidebar label in Simplified Chinese.
- Added pure-GPU hover glow dynamics (`scale(1.18)`) and zero-reflow `--ag-range-pct` track tracking to all `<input type="range">` sliders, plus magnetic pointer hover and `130ms` keep-alive transitions for four-view and settings navigation.
- Merged community PR #461 (#458) adding opt-in auto-open for the compact Overview panel on new sessions across all 21 UI languages. Thanks to @Jeffgithub0029 for contributing.
- Merged community PR #464 fixing Antigravity 2.42+ periodic auth resets breaking context-proxy binding and adding an opt-in (default off) Auto-Rebind toggle across all 21 UI languages. Thanks to @Blackwatch927 for contributing.
- Merged community PR #465 fixing popover/page top-bar and preset-bar overlap, narrow 472px popover clipping, and the 14px Founders Gold header offset gap. Thanks to @Blackwatch927 for contributing.
- Restored the shared 30-second idle-sleep timer when Composer Glow is disabled, batched Overview/Trend canvas reads to eliminate drag reflows, and fixed first-pass multiline next-prompt height normalization.

## v1.0.99 - 2026-12-22

### 简体中文
- 右侧完整面板顶栏单排融合与并排主对话四视图条防越界, 精简切完整改为单次挂载、屏外卡片 `content-visibility: auto` 与 120ms 纯 GPU 过渡, 消除回退浮窗遮挡聊天区并统一右上角纯双线性图标.
- 新增插件内直接撰写 Issue / PR 工作台, 支持 `gh auth login --web` 与纯 Node GitHub OAuth Device Flow 浏览器免密一键验证直发, 底部提供应用内直发、携带正文跳 GitHub 网页及前往 X (`@nan_elvis`) 三渠道入口.
- 全项目滑块接入指针悬停 GPU 磁吸追随并去除高频容器冗余大面积毛玻璃, 个人主页 7 大页签升级为常驻外壳 + DOM 保活池 + 账本 Memo 缓存与 135ms 方向感知微滑入切换.
- 全界面与 21 国语言包清理 32 种 Windows 彩色立体 Emoji 统一替换为 `1.45px` 单色线性矢量 SVG（保留 `>_` CLI 终端符号）.
- 修复 Windows 快捷方式 COM 返回 `",0"` 导致 `Antigravity.lnk` 回退为 `wscript.exe` 图标的问题并自动自愈历史记录; 优化 IDE 精简包体积与 Windows 测试运行器兼容.

### English
- Unified the full-panel right sidebar top bar into a single `nowrap` row, clamped split-pane four-view strips to the chat column width, and switched Compact/Full mode toggles to single-mount attachment with offscreen `content-visibility: auto`, 120ms GPU opacity fade, and a neutral dual-line icon.
- Added an in-app Issue/PR composer with dual-engine passwordless GitHub browser auth (`gh auth login --web` and pure Node OAuth Device Flow) plus three submission channels (in-app submit, prefilled GitHub Web, and X `@nan_elvis`).
- Added global GPU magnetic hover sliders across segmented controls, removed heavy redundant blur layers on high-frequency surfaces, and rebuilt the 7 profile tabs with a persistent DOM keep-alive pool, memoized ledger cache, and 135ms directional transitions.
- Replaced 32 Windows color emojis across the UI and all 21 locales with `1.45px` monochrome stroke SVGs while preserving the `>_` CLI symbol.
- Fixed Windows COM `",0"` shortcut `IconLocation` pollution causing `wscript.exe` icon fallback with automatic self-healing, trimmed desktop-only CSS from the IDE slim renderer bundle, and hardened the Windows test runner.

## v1.0.98 - 2026-12-22

### 简体中文
- 优化顶栏精简/完整模式切换为无染色纯图标并启用 `<25ms` 乐观秒切, 同时新增 Rust `acv-native session-digest` 高速流式会话扫描与 LRU 缓存（自动回退 JS 实现）.
- 新增插件内「提意见 Issue / 加功能 PR」快速直达入口, 支持自动附带版本与运行环境信息及一键复制 AI 协作提示词, 覆盖 21 国语言.
- 新增 Windows `app.asar` 锁定时的退出延迟原子热更能力 (#443, #444).
- 修复开启「动态光学背景」切换旧会话触发观察器死循环与 WebGL 上下文泄漏卡死的问题 (#445, #447). 感谢 @linbainian 反馈.
- 修复重启语言服务后前端设置意外回退默认值的问题 (#446, #448). 感谢 @awasllll0317 反馈.
- 优化工作台密集压缩标签防重叠与窄浮窗边界裁切 (#451, #455), 修复经典热力图跨年与 RTL 月轴及折线悬停追随 (#452, #456), 并升级周额度跨重置隔离与 SQLite v3 幂等自愈 (#453, #457).

### English
- Replaced the topbar Compact/Full toggle with a neutral dual-state icon and optimistic `<25ms` switching, and added the Rust `acv-native session-digest` streaming scanner with LRU cache and automatic JS fallback.
- Added in-app Quick Issue and PR contribution portals across compact, panel, and settings views with prefilled runtime diagnostics and 21-language coverage.
- Added deferred atomic Windows ASAR update staging on client exit when `app.asar` is locked (#443, #444).
- Fixed Dynamic Optical Background observer loops and WebGL context leaks freezing the client when switching to older sessions (#445, #447). Thanks to @linbainian for reporting.
- Fixed frontend settings resetting to defaults after a Language Server restart (#446, #448). Thanks to @awasllll0317 for reporting.
- Hardened dense compaction label layout and ShadowRoot tooltip clamping (#451, #455), fixed classic heatmap month-axis alignment, RTL isolation, smooth line hover tracking, and units (#452, #456), and upgraded weekly quota accounting with cross-account/cross-pool isolation and SQLite v3 self-healing (#453, #457).

## v1.0.97 - 2026-12-22

### 简体中文
- 更新 21 国语言 `README` 桌面客户端实机界面演示图集并优化顶栏与外观面板交互细节.

### English
- Updated `README` live desktop client screenshots across all 21 locales and refined header and appearance panel interaction details.

## v1.0.96 - 2026-12-22

### 简体中文
- 优化面板顶栏与外观主题细节, 新增 24K 流光黑金配色与输入框流光联动预设及一处 5K 里程碑纪念彩蛋.

### English
- Refined panel header and appearance theme details, adding a 24K gilded accent preset synced with composer glow alongside a hidden 5K milestone Easter egg.

## v1.0.95 - 2026-12-22

### 简体中文
- 优化紧凑横向胶囊筛选条交互、会话视图浮块避让与暖浅色主题色度识别 (#422, #423). 为 8 处紧凑横向筛选条引入独立底槽 4px 细滚动条与鼠标滚轮横滑支持, 支持会话内检视浮块自动避让 `Ctrl+F` 查找栏, 并优化顶栏主题切换性能. 感谢 @Leon40818 贡献.
- 新增本地文件安全分级打开、侧栏一键救援、工作区文件树三态右键菜单与大体积本地 HTML 流式预览页签 (#424, #425). 支持普通文档原生透传、脚本纯文本安全查看与可执行程序定位防护, 新增 `meter-workspace-fs.js` 工作区文件树管理及受控回环沙箱 HTML 预览页签（内置敏感目录与凭据后缀隔离防护）. 感谢 @Leon40818 贡献.
- 新增对话输入框未发送草稿与附件可选本地暂存恢复及分级动画提示气泡 (#426, #427). 默认保持关闭以保护隐私, 开启后支持自定义保存间隔、保留天数、容量上限与原生目录迁移, 并在切换会话或客户端重启后提供轻量横幅一键恢复文字与附件. 感谢 @Leon40818 贡献.
- 新增对话内本机图片与视频 4 档响应式画廊及多主题自适应毛玻璃高清灯箱 (#428, #429). 自动跟随宿主 4 档对话宽度与侧栏拖拽重排, 支持同目录兄弟媒体翻页、无级缩放旋转、视频首帧抽帧与受控回环流式播放, 并配备离屏滚动容器自动回收. 感谢 @Leon40818 贡献.
- 新增可逆的「图文辅助讲解」提示词规则引导与本机 Python 虚拟环境优先探测及白名单一键装包面板 (#430, #431). 支持在 `~/.gemini/GEMINI.md` 受控起止标记内无损启停图文讲解引导, 自动优先发现 `VIRTUAL_ENV`、`uv`、`.venv`、Poetry、pyenv 与 Conda 环境并提供 4 项绘图依赖白名单安装及开发者零体积测试样本生成器. 感谢 @Leon40818 贡献.

### English
- Improved compact horizontal filter strips with 4px bottom-gutter scrollbars and mouse-wheel horizontal scrolling, added automatic `Ctrl+F` find-bar avoidance for session view tabs, and refined warm-light theme chroma detection and topbar theme-switch performance (#422, #423). Thanks to @Leon40818 for contributing.
- Added tiered safe local file opening, native-parity sidebar rescue, three-context workspace file-tree menus, and streaming loopback HTML preview tabs with sensitive-file isolation while preserving native PDF/Markdown previews (#424, #425). Thanks to @Leon40818 for contributing.
- Added opt-in local persistence and one-click recovery for unsent chat composer drafts and attachments (disabled by default for privacy) with custom folder migration and tiered animated toast notifications (#426, #427). Thanks to @Leon40818 for contributing.
- Added a 4-tier responsive inline media gallery adapting to host conversation width presets and a multi-theme frosted HD lightbox with sibling navigation, video poster extraction, origin-bound range streaming, and disconnected observer pruning (#428, #429). Thanks to @Leon40818 for contributing.
- Added reversible Visual Explanation prompt guidance in `~/.gemini/GEMINI.md`, virtual-environment-first Python discovery with allowlisted plotting package installation, and a zero-bundle-impact developer test fixture generator (#430, #431). Thanks to @Leon40818 for contributing.

## v1.0.94 - 2026-12-22

### 简体中文
- 修复原生插件在线更新过程中因提前写入 `plugin.json` 触发宿主同秒热重启旧 Sidecar 进程而导致大文件拷贝中断、残留零字节 `.ag-plug-*.tmp` 临时文件、Windows 进程文件锁冲突以及前后端多版本文件混用却仍提示已是最新版本的问题 (#435). 升级 `native-plugin-installer.js` 为两阶段压轴原子落盘与 `fsync` 物理刷盘（确保 `meter-renderer.js` 等全部业务模块先于宿主热重载触发清单完成写入且 `plugin.json` 压轴提交）, 新增 Windows 锁定文件同目录改名退避（`.ag-old-*.bak`）与残留清扫, 并在 `inspectNativePluginIntegrity`、`checkUpdateAsync` 与 `applyUpdateAsync` 中加入跨版本文件混用自检与同版本一键覆盖自愈通道. 感谢 @TimeseekerKK 与 @jasonslg 反馈.
- 新增原生插件模式（`native-plugin`）对 Antigravity 2.x WSL2 远程模式的跨系统自动桥接支持 (#224). 在 WSL2 内运行插件 Sidecar 时自动探测并桥接 Windows 宿主侧已有的 `%LOCALAPPDATA%\AntigravityContextMeter`（共享历史额度账本、多账号列表与插件设置）及 `%APPDATA%\Antigravity` 宿主配置, 兼容自定义挂载盘与环境变量覆盖, 并补充 `install-plugin.sh` 检测提示与中英 `README` 指引. 感谢 @msz20010907 建议.

### English
- Fixed native-plugin online updates getting interrupted mid-copy when writing `plugin.json` early triggered an immediate host Sidecar restart, as well as Windows file-lock errors and mixed-version directories falsely reporting as up to date (#435). Switched `native-plugin-installer.js` to two-phase `fsync` staging so all runtime and renderer payloads settle before committing host reload triggers (`plugin.json` last), added Windows rename-aside (`.ag-old-*.bak`) lock handling and orphan `.ag-plug-*.tmp` cleanup, and enabled `inspectNativePluginIntegrity` with same-version repair installs in `checkUpdateAsync` and `applyUpdateAsync`. Thanks to @TimeseekerKK and @jasonslg for reporting.
- Added automatic Windows-to-WSL2 host bridge support for `native-plugin` mode in Antigravity 2.x WSL2 remote workspaces (#224). Automatically bridges existing Windows `%LOCALAPPDATA%\AntigravityContextMeter` quota ledgers, account lists, and `%APPDATA%\Antigravity` host data when running inside WSL2, alongside `install-plugin.sh` detection hints and bilingual `README` documentation. Thanks to @msz20010907 for suggesting.

## v1.0.93 - 2026-12-21

### 简体中文
- 修复开启「动态光学背景」后在对话输入框输入 `@` 或 `/` 不显示自动补全弹窗的问题 (#433). 移除 `dynamic-bg.js` 对输入框容器施加的 `overflow: hidden` 裁切覆盖并保持 `overflow: visible`, 保障 Antigravity 2.42 挂载在输入框内部向上溢出的 `[data-mention-menu]` 引用与斜杠命令浮层在深浅双主题下正常弹出且不被透明化或遮挡. 感谢 @linbainian 反馈.

### English
- Fixed `@` mention and `/` slash-command autocomplete popups failing to appear inside the chat composer when Dynamic Optical Background is enabled (#433). Replaced `overflow: hidden` overrides on composer containers in `dynamic-bg.js` with `overflow: visible` and excluded `[data-mention-menu]` listboxes from inner-surface clearing so upward-overflowing autocomplete menus render properly in both dark and light themes. Thanks to @linbainian for reporting.

## v1.0.92 - 2026-12-21

### 简体中文
- 修复接入外部模型后打开模型选择菜单时外部模型偶发消失无法选择的问题 (#161). 在 `cloudcode-proxy.js` 绑定本地反代后主动调用 `GetUserStatus({ forceRefresh: true })` 刷新宿主模型配置缓存, 为已启用外部模型的场景豁免上游瞬时超时自动停用与预探测阻断, 新增 `ensureLanguageServerBound` 在切换账号或语言服务重启换端口后自动重绑反代, 并在 `model-icons.js` 适配 Antigravity 2.42 `model-selector-panel` 容器及打开菜单缺失外部模型时的单次自动刷新自愈. 感谢 @QQQtsamle 反馈.
- 新增中英双语社区参与共建与 PR 准入指南 [`CONTRIBUTING.md`](../CONTRIBUTING.md) 并升级 PR 提交模板与中英 `README` 共建入口. 明确无门槛欢迎用户提交 Issue 反馈与建议, 同时规范 `Draft` 至 `Ready for review` 评审节奏、源码与构建产物分工以及自动化测试、21 国多语言、主题对比度、后台性能与隐私脱敏六项合入准入标准.

### English
- Fixed external models intermittently disappearing from the native model selector menu after configuration (#161). Triggered `GetUserStatus({ forceRefresh: true })` immediately upon binding the local `cloudcode-proxy` to refresh cached model configs, exempted active external-model setups from transient upstream auto-disable and boot-probe blocking, added `ensureLanguageServerBound` to automatically rebind across account switches or Language Server port changes, and updated `model-icons.js` for Antigravity 2.42 `model-selector-panel` containers with single-shot auto-refresh self-healing when custom models are missing on menu open. Thanks to @QQQtsamle for reporting.
- Added the bilingual [`CONTRIBUTING.md`](../CONTRIBUTING.md) guide alongside an updated Pull Request template and `README` Contributing section, welcoming community bug reports and feature ideas while documenting the `Draft` -> `Ready for review` workflow and six engineering merge criteria.

## v1.0.91 - 2026-12-21

### 简体中文
- 修复同周期上游配额快照微幅回弹导致的周与 5H 额度账本假跨重置虚高及每日对比棘轮复计问题 (#419, #420). 在 `meter-quota-ledger.js`、`meter-task-quota.js` 与 `daily-usage-compare.js` 中引入 v2 同周期低水位追踪 (`cycle_min_fraction` / `cycle_min_ts_ms`) 与 5 分钟同 `resetAtMs` 重置临界滞后保护, 严格区分真实重置、`>5pp` 合法恢复与 `<=5pp` 多副本抖动回弹, 并将整周等效 Token 容量估算升级为同周期单调上包络端点对齐以消除分母重复计费低估. 感谢 @Leon40818 贡献.
- 新增旧版 v1 配额槽位账本与 `daily_usage_compare_v1.json` 基于原始边界快照的受控幂等自愈闭环 (#419, #420). 支持在查询、导出与首次写同步时自动从 `quota_boundary_snapshots` 校准历史虚高记录并原子升级至 `accountingVersion: 2`, 严格遵守 14 天保留窗口、头尾 30 分钟截断守卫与防旧日复活约束.
- 修复 52 周经典热力图跨年首月不足 3 列时吞掉次月坐标标签的问题 (#419, #420). 在完整与精简热力图中自动跳过过窄的首列残留月标签, 确保跨年窗口完整显示 `1月` 至 `12月` 全部月份坐标且零重叠.

### English
- Fixed weekly and 5H quota ledger false-reset inflation and daily-comparison ratchet double-counting caused by same-cycle upstream fraction rebounds (#419, #420). Introduced v2 same-cycle low-watermark tracking (`cycle_min_fraction` / `cycle_min_ts_ms`) and 5-minute rollover-lag guards across `meter-quota-ledger.js`, `meter-task-quota.js`, and `daily-usage-compare.js`, strictly distinguishing real cycle resets and `>5pp` recoveries from `<=5pp` replica oscillations while aligning weekly equivalent token capacity estimates to the same-cycle upper monotonic envelope. Thanks to @Leon40818.
- Added idempotent v1-to-v2 self-healing reconciliation for legacy SQLite quota slots and `daily_usage_compare_v1.json` backed by raw `quota_boundary_snapshots` (#419, #420), honoring the 14-day retention window, 30-minute head/tail truncation guards, and zero stale-day resurrection.
- Fixed the 52-week classic heatmap month axis skipping the first full month (e.g., missing January) when the leading partial month spans fewer than 3 columns across both full and compact views (#419, #420).

## v1.0.90 - 2026-12-21

### 简体中文
- 提速压缩后上下文重水合与自动守护引擎的文件元数据缓存及免无变重写. 为 `meter-rehydrate.js` 的转录日志与检查点读取建立按 `(mtimeMs, size)` 校验的有界 LRU 缓存以消除高频钩子重复解析开销, 并为 `meter-autoguard.js` 守护状态快照接入相同内容免磁盘重写快速路径与超龄 `.tmp` 回收.
- 优化开机自启探测短周期记忆化与任务级配额快照免无变落盘. 为 `autostart.js` 跨平台启动项状态查询建立短时 TTL 记忆化缓存并在启用或关闭变更后即时失效, 统一补齐 Windows 后台子进程隐藏与超时守卫, 同时将 `meter-task-quota.js` 配额记录持久化升级为未变化零重写模式以降低固态硬盘写放大.
- 加固 CLI 伴随守护死进程注册表自动回收与适配器尾部流式扫描. 为 `meter-cli-companion.js` 活跃会话进程注册表补充存活探测与已退出死 PID 自动垃圾回收防止长期运行条目累积, 并优化 `meter-cli-adapter.js` 日志尾部窗口读取与后台子进程 `windowsHide` 保护.
- 新增 99 进位版本引擎、四处清单同构与渲染构建管线全链路发布契约门禁. 锁定 `1.0.99 -> 1.1.0` 进位算术与标准 SemVer 双向兼容边界, 并自动校验主包、原生插件包、VS Code 扩展包与模块回退版本号同构及多语言字典完整性.

### English
- Accelerated post-compaction context rehydration and auto-guard persistence. Added `(mtimeMs, size)`-validated bounded LRU metadata caching to `meter-rehydrate.js` transcript/checkpoint readers and wired `meter-autoguard.js` state persistence to unchanged-content write skipping with stale `.tmp` cleanup.
- Added short-TTL memoization with write-through invalidation and `windowsHide: true` subprocess timeout guards to `autostart.js`, while upgrading `meter-task-quota.js` snapshot persistence to skip redundant disk rewrites when serialized state is unchanged.
- Hardened `meter-cli-companion.js` with automatic dead-PID garbage collection across the companion process registry and optimized bounded tail scanning and `windowsHide: true` process hygiene in `meter-cli-adapter.js`.
- Added the full release-engineering contract gate covering `99`-carry version progression (`1.0.99 -> 1.1.0`), 4-manifest version parity (`package.json`, `plugin.json`, `ide/vscode/package.json`, `lib/modules-config.js`), and renderer bundle integrity.

## v1.0.89 - 2026-12-21

### 简体中文
- 优化顶栏状态胶囊的紧凑快照签名短路与后台隐藏态静默合并. 对会话标识、运行态、百分比文案、档位色调、折叠形态、明暗主题、语种与动效偏好建立紧凑签名以在无变化轮询期间实现 O1 零 DOM 重写, 并在窗口隐藏态静默合并更新补丁与取消在途动画帧直至恢复可见时自动单次补刷.
- 升级跨会话全局洞察大盘的快照记忆化与已展开档案卡片保状态脏检查. 对日消耗聚合与高频榜快照建立数据源签名记忆化, 并在渲染入口增加顶层脏检查与后台隐藏态休眠唤醒机制, 无变化轮询期间跳过整块大盘重建以完整保留用户已展开的会话档案卡片状态.
- 提速脉冲趋势火花线投影的有界 LRU 记忆化缓存. 基于点集与画布几何紧凑签名为 `projectTrendSparklinePoints` 建立容量 32 的有界 LRU 投影缓存并返回冻结坐标与路径结果, 消除悬停擦洗与无新轮次轮询期间对百轮 SVG 路径字符串的重复计算.

### English
- Added compact snapshot-signature `O(1)` dirty-checking and hidden-tab patch coalescing to `status-pill.js`, skipping redundant DOM updates on unchanged polls and flushing a single merged render upon visibility resume.
- Memoized `buildEffectiveCrossSessionInsights` and added top-level render dirty-checking with hidden-tab hibernation to `cross-session-insights.js`, preserving expanded `.csi-archive-card.is-expanded` DOM nodes across periodic polls without full section rebuilds.
- Cached `projectTrendSparklinePoints` projections in a `32`-entry bounded LRU keyed by `buildTrendPointsSignature` with frozen coordinate/path outputs, eliminating repeated multi-hundred-turn SVG `pathD` / `areaD` recomputation during hover scrubbing and idle polls.

## v1.0.88 - 2026-12-21

### 简体中文
- 修复「模型横向比较」、热力图子视图胶囊条与计费中心下拉弹层的横向溢出导航及第三方主题对比度对齐问题 (#412, #413). 将模型横评单行日期预设与已选模型芯片条接入共享 `AGHStripNav` 横向导航组件以强力隐藏宿主滚动条、提供边缘渐隐与左右翻页及滚轮横滑并在切视图时保留滚动偏移, 将模型选择器与热力图及计费中心弹层全面接入 `#350` 自适应表面与高对比令牌以通过 Nord 与浅色主题下的 WCAG AA 对比度校验, 并统一热力图相邻两排分段切换为 `999px` 胶囊圆角. 感谢 @Leon40818 贡献.
- 优化插件开关门禁与配额滚动守卫的后台隐藏态静默及状态签名短路. 在窗口隐藏态挂起门禁观察器与边界几何测量并在恢复可见时单帧合并补刷, 对门禁启用态同步引入签名脏检查跳过无变属性重写, 并加固被动滚动监听与零泄漏解绑.
- 提速 IDE 桥接快照元数据有界缓存与运行时环境探测短周期记忆化. 为 IDE 桥接的高频本地快照与设置读取建立按规范化路径加 `(mtimeMs, size)` 校验的有界 LRU 深拷贝缓存, 并为 Python 与 Node 运行时环境探测引入短时 TTL 记忆化缓存及 Windows 后台子进程隐藏与超时保护.

### English
- Fixed horizontal strip overflow navigation, segmented pill consistency, and custom-theme WCAG AA contrast across **Model Speed Compare**, **Usage Heatmap**, and **Usage & Billing** (#412, #413). Wired single-row date-preset and model-chip strips to shared `AGHStripNav.enhanceHorizontalStrip` while preserving `scrollLeft` across view switches, connected model picker, heatmap, and billing popovers to `#350` adaptive surface/contrast tokens with neutral search focus borders, and unified adjacent heatmap sub-view pills to `999px` capsule geometry. Thanks to @Leon40818.
- Upgraded `plugin-gate.js` and `quota-scroll-guard.js` with hidden-tab observer/reflow suspension, single-frame visibility resume coalescing, compact state-signature dirty-checking, passive scroll listeners, and leak-free teardown.
- Accelerated `ide-bridge.js` snapshot reads with a `64`-entry `(mtimeMs, size)`-validated deep-clone LRU cache, and added `30s` short-TTL memoization with `windowsHide: true` subprocess timeout guards to `runtime-check.js`.

## v1.0.87 - 2026-12-21

### 简体中文
- 提速启动器配置与调试端口探测的有界元数据缓存及后台进程隐藏保护. 为启动器配置、快捷方式记录、启动脚本与 `DevToolsActivePort` 探测建立按规范化路径与 `(mtimeMs, size)` 校验的有界 LRU 深拷贝缓存并在写盘或删除时即时失效, 同时为 Windows 后台子进程统一补齐隐藏与超时守卫.
- 优化侧栏状态条隐藏态零唤醒休眠与宿主设置导航对齐的计算样式快照缓存. 为侧栏状态条引入紧凑状态签名短路并在窗口隐藏态挂起观察器与定时器直至恢复可见时单帧合并补刷, 同时为宿主设置左栏导航对齐增加隐藏态跳过与同主题同几何窗口期内的计算样式快照复用以消除重复强制同步回流.
- 加固 CDP 运行时热汉化连接确定性回收与历史会话标题元数据有界缓存. 确保热汉化所有 CDP 客户端探测与注入分支在异常或超时路径下确定性关闭连接与定时器并对活跃同签名目标提供短周期防抖, 同时为采集器的历史会话标题提取建立容量 512 的文件元数据有界 LRU 缓存以消除排行榜刷新的重复读盘开销.

### English
- Accelerated launcher configuration, shortcut records, startup scripts, and `DevToolsActivePort` probing with a `32`-entry `(mtimeMs, size)`-validated deep-clone LRU cache and immediate write/delete invalidation, alongside enforced `windowsHide: true` and timeout guards for Windows background subprocesses.
- Upgraded Sidebar Status with compact snapshot-signature `O(1)` short-circuiting and hidden-tab observer/timer suspension with single-frame resume flushing, while caching sibling `getComputedStyle` snapshots in Host Settings sidebar navigation alignment to eliminate repeated forced synchronous reflows.
- Hardened deterministic `finally` CDP client and timer teardown plus short-TTL active-target probe debouncing in `live-i18n.js`, and added a `512`-entry `(mtimeMs, size)`-validated bounded LRU cache for resolved historical conversation titles in `meter-collector.js`.

## v1.0.86 - 2026-12-21

### 简体中文
- 优化存储引擎 `safeWriteJsonIfChangedSync` 相同内容免重写快速路径与超龄临时文件安全回收. 在开启免无变写入选项且目标文件字节长度匹配时, 优先比对读取缓存或磁盘原文字节并在完全一致时跳过创建 `.tmp` 与原子重命名以减少固态硬盘写放大及 Windows 杀软瞬态锁竞争, 同时新增 `pruneStaleJsonTempFilesSync` 精确回收已退出进程遗留的超龄孤儿 `.tmp` 文件.
- 新增全插件多控制器 200 轮连续往返切换与隐藏休眠零泄漏压力门禁套件. 对右栏精简面板、分支到新聊天控制器、三态主题切换器、顶栏形态指示器、子代理协作中枢、实时内核透视及执行轨迹执行 200 轮挂载、隐藏休眠、唤醒与销毁循环压测, 并验证色彩、多语言、模型计价、品牌图标与 ASAR 头部等全部有界 LRU 缓存在超量随机键冲击下严格收敛零膨胀.

### English
- Added a zero-write unchanged JSON fast path (`safeWriteJsonIfChangedSync` / `skipIfUnchanged: true`) to `lib/meter-storage.js` that compares cached or on-disk bytes when file size matches to eliminate redundant `.tmp` writes, SSD write amplification, and transient Windows file-lock contention, alongside `pruneStaleJsonTempFilesSync` for safe aged orphan `.tmp` garbage collection.
- Added a `200`-cycle multi-controller mount / hidden-hibernation / resume / teardown zero-leak stress gate verifying `0` leaked listeners, timers, rAF handles, or injected DOM nodes across Compact Right Pane, Turn-Branch, Tri-State Theme Switch, Morph Indicator, Agent Collab Hub, Kernel X-Ray, and Execution Trace, plus strict upper-bound capacity enforcement across all backend/renderer LRU caches.

## v1.0.85 - 2026-12-21

### 简体中文
- 提速 CLI 终端会话扫描的文件元数据有界缓存. 为 `scanCliSessions` 对历史 CLI 会话日志的摘要解析建立按规范化绝对路径与 `(mtimeMs, size)` 校验的有界 LRU 缓存并返回隔离深拷贝, 在数百场历史会话轮询期间跳过对未变更文件的重复开盘读取, 同时在单次扫描内复用模型上下文预算查询.
- 优化侧栏快捷置顶控制器的后台隐藏态零唤醒休眠与合成层微动效. 在窗口隐藏态挂起 `MutationObserver` 子树扫描、语种切换与定时同步并在恢复可见时单帧合并补刷, 增加动作容器挂载状态 O1 脏检查自愈, 并补齐按钮 `translate3d` 合成层微过渡、按压反馈、键盘焦点高亮与减少动态效果降级规则.
- 升级图表调色板与透明度及渐变派生色值的有界记忆化缓存. 按主题、调色板键与参数签名缓存 `getVizToken`、`getVizAlphaColor`、`getVizGradientStops`、`getVizDerivedTokens` 及颜色通道解析结果并返回深冻结或隔离拷贝, 消除高频图表帧重绘时的重复色彩字符串拆解开销.

### English
- Accelerated `scanCliSessions` with a `512`-entry `(mtimeMs, size)`-validated bounded LRU cache returning isolated deep copies for unchanged historical CLI session transcripts while reusing per-scan model context-budget lookups.
- Suspended Sidebar Quick-Pin `MutationObserver` subtree scans and periodic syncs while `document.visibilityState === 'hidden'` with single-frame visibility resume coalescing, `O(1)` container mount dirty-checking, and GPU `translate3d` / `opacity` micro-transitions with `:active`, `:focus-visible`, and `prefers-reduced-motion` support.
- Memoized `chart-palette.js` token, alpha, gradient-stop, derived-token, and RGB parsing lookups in a `128`-entry bounded LRU cache returning deep-frozen or cloned results to eliminate per-frame string parsing overhead across charts.

## v1.0.84 - 2026-12-21

### 简体中文
- 提速宿主版本与备份恢复状态探测的元数据有界缓存. 为宿主归档版本解析、骨架预检、渲染器构建指纹以及安装与守卫备份元数据读取建立按规范化路径加 `(mtimeMs, size)` 校验的有界 LRU 缓存, 文件未变更时跳过重复解包与读盘并在宿主客户端升级改写时即时失效重解析.
- 优化模块化安装器的前后置 JavaScript 语法校验缓存与超龄临时文件安全回收. 按源码长度与 SHA-256 摘要缓存合法脚本的 `vm.Script` 语法校验结果以实现重复校验 O1 命中且非法语法绝不入缓存, 同时严格限制过期临时文件清扫仅清理本安装器生成的超龄孤儿 `.tmp` 文件.
- 升级配额活动热力图分位数划档记忆化与极端异常数值防护. 为日消耗序列分位数划档建立紧凑签名缓存以避免轮询期间重复克隆排序, 对非有限值、负数与超大百分比峰值执行安全有限夹紧防止属性污染, 并补齐色阶抽屉交互按钮的键盘焦点与减少动态效果降级规则.

### English
- Accelerated host recovery and version probing with `(mtimeMs, size)`-validated bounded LRU caching across host archive `package.json` inspection, preflight skeleton validation, renderer build fingerprints, and `installation.json` / `guard-state.json` metadata reads, invalidating immediately upon host client updates.
- Added length + SHA-256 bounded LRU caching (`64` entries) for `vm.Script` pre/post-patch JavaScript syntax checks in `modular-installer.js` without caching invalid syntax errors, alongside narrowly scoped stale `.tmp` cleanup preserving host archives, backups, and active writes.
- Memoized daily quota-activity quantile bucketing via compact data/threshold signatures, clamped `NaN` / `Infinity` / negative / `> 1000%` extreme values to keep SVG/DOM attributes finite, and added `:focus-visible` and `prefers-reduced-motion: reduce` support to palette drawer controls.

## v1.0.83 - 2026-12-21

### 简体中文
- 提速统一模块配置中心 `loadModulesConfig` 的文件元数据有界深拷贝缓存. 基于规范化配置路径与 `(mtimeMs, size)` 建立有界 LRU 缓存并通过 `structuredClone` 返回独立深拷贝快照以跳过高频轮询下的重复磁盘读取与结构校验, 在配置写入、文件缺失或损坏时即时失效并严格保留历史配置迁移与损坏保护行为.
- 优化模型配额看板的紧凑状态签名短路与后台隐藏态静默. 对池类型、百分比、重置时刻、展开态、色阶模式、明暗主题与语种计算紧凑签名, 数据未变时直接跳过 20 格进度条与 70px 小时圆盘的冗余 DOM 重写, 并在窗口隐藏态暂停圆盘更新与动画定时器启动直至恢复可见时自动补刷.
- 升级插件设置搜索索引多语种记忆化缓存与账号管理搜索单帧保焦点刷新. 为设置项全文搜索索引建立按语种隔离的有界 LRU 缓存与预置小写检索字段以消除每次击键重复建树, 并为账号管理页搜索框接入单帧 `requestAnimationFrame` 合并过滤与焦点光标选区恢复.

### English
- Accelerated `loadModulesConfig` in the unified module configuration center with `(mtimeMs, size)`-validated bounded LRU caching returning `structuredClone` deep copies to eliminate redundant disk reads and schema validation during status polling, with immediate invalidation on config writes and intact corruption fail-closed semantics.
- Optimized the Model Quota Board with compact state-signature dirty-checking to skip no-op `20`-cell battery bar and `70px` dial `stroke-dashoffset` DOM writes on unchanged snapshots, alongside hidden-tab animation timer suspension and automatic visibility resume refreshing.
- Added per-locale bounded LRU memoization with pre-normalized search tokens for `buildPluginSettingsSearchIndex`, plus single-frame `requestAnimationFrame` filter coalescing with focus and selection restoration for the Account Management search input.

## v1.0.82 - 2026-12-21

### 简体中文
- 优化「上下文汇总」全页与左栏导航的后台隐藏态零唤醒休眠、计算样式采样缓存与百场会话账本聚合记忆化. 在窗口隐藏态挂起左栏宿主观察器、主题与尺寸观察器的同步重排并在恢复可见时单帧合并补刷, 为左栏官方导航项样式对齐引入同主题同参考节点尺寸快照缓存以消除重复 `getComputedStyle` 强制回流, 并为全页搜索提供单帧 `requestAnimationFrame` 合并与会话账本富化、统计和排序三层签名记忆化加速.
- 升级右侧辅助面板页签共存快切控制器的隐藏态休眠、挂载状态签名短路与无障碍微过渡. 在窗口隐藏态暂停页签栏观察器并在恢复可见时单帧补刷, 当页签挂载与激活态签名未变时跳过冗余 DOM 属性重写, 同时加固页签与快切胶囊的合成层微过渡、键盘焦点高亮及减少动态效果静默规则.
- 提速「模型提供方」远端模型检测列表预计算搜索与保焦点局部刷新. 为远端检测出的数百个候选模型预计算规范化搜索串并缓存筛选结果, 输入搜索词时通过单帧 `requestAnimationFrame` 原地刷新检测网格以保持输入框焦点与光标零丢失, 并彻底清理样式表中的紫色回退色值.

### English
- Accelerated the **Context Summary** full page and left-sidebar entry with zero-wake observer hibernation while `document.visibilityState === 'hidden'`, single-frame visibility resume flushing, 2000ms computed-style snapshot caching to eliminate redundant `getComputedStyle` forced reflows, and 3-tier signature memoization across `800+` session enrichment, aggregation, and sorting.
- Upgraded the right-side **Auxiliary Panel Quick-Switch** controller with hidden-state `MutationObserver` / `ResizeObserver` suspension, active-tab state-signature dirty-checking to skip no-op DOM attribute writes, and `opacity` / `transform` micro-transitions with `:focus-visible` and `prefers-reduced-motion` support.
- Optimized **Model Providers** remote model discovery filtering via precomputed normalized search keys, result memoization, focus-preserving single-frame `requestAnimationFrame` grid updates, and complete removal of `#7c5cff` purple fallback tokens.

## v1.0.81 - 2026-12-21

### 简体中文
- 优化会话监控网格拖拽与八向自由拉伸的帧级几何合并及合成层碰撞让位. 将高频指针移动与预设胶囊拖拽统一收敛至单帧 `requestAnimationFrame` 批处理, 在手势起点一次性缓存容器与兄弟卡片矩形并严格按先读后写顺序更新样式, 被推开卡片统一采用 GPU `translate3d` 位移且在减少动态效果模式下自动移除倾斜与弹性缩放.
- 提速顶栏形态指示器紧凑签名短路与三态主题切换器 GPU 滑块及键盘焦点导航. 为顶栏形态指示器引入全字段紧凑快照签名以避免无变化轮询期间的冗余 DOM 读写并在窗口隐藏态静默合并, 同时为三态主题切换器升级 `translate3d` 滑块过渡、按压微缩放反馈、`ArrowLeft` / `ArrowRight` / `Home` / `End` 循环键盘流与零泄漏卸载.
- 升级「分支到新聊天」控制器与右栏精简面板的后台隐藏态零唤醒休眠及 React Fiber 查找缓存. 在窗口隐藏态挂起消息工具栏与精简右栏的 DOM 突变帧调度并在恢复可见时单帧合并补刷, 为宿主分支服务与路由的 Fiber 向上查找增加 `WeakMap` 短时缓存, 并将滚动监听升级为被动捕获模式配合 GPU 合成层微动效.

### English
- Accelerated session dashboard grid drag-reordering and 8-way free resizing with single-frame `requestAnimationFrame` coalescing, gesture-start sibling `DOMRect` caching with strict read-before-write batching, GPU `translate3d` collision displacement, and `prefers-reduced-motion` tilt/scale suppression.
- Added compact state-signature `O(1)` short-circuiting and hidden-tab coalescing to the Morph Indicator Toolbar, alongside GPU `translate3d` thumb transitions, tactile `:active` micro-feedback, `ArrowLeft` / `ArrowRight` / `Home` / `End` roving keyboard navigation, and leak-free disposal for the Tri-State Theme Switch.
- Upgraded the Turn-Branch controller and Compact Right Pane with zero-wake observer hibernation while `document.visibilityState === 'hidden'`, single-frame visibility resume flushing, short-TTL `WeakMap` caching for React Fiber host service/router lookups, passive scroll listeners, and GPU `opacity`/`transform` menu transitions.

## v1.0.80 - 2026-12-21

### 简体中文
- 优化原生二进制探测缓存、macOS 完整性探针复用、上下文解锁流式句柄回收与极窄终端防崩溃. 为原生二进制探测与 macOS Mach-O / ASAR 完整性检查增加基于文件元数据的安全复用缓存, 将上下文解锁与增强扫描升级为流式分块读取并在所有分支确定性关闭文件描述符, 为原生插件安装器建立摘要比对增量部署与事务回滚, 并消除 CLI 极窄终端宽度下的负数重复异常.
- 加固后端千轮长会话导出文件名跨平台净化与原生插件 Sidecar 单飞复用及孤儿进程自退. 为会话导出采用数组线性拼装与原子重命名落盘, 拦截 Windows 保留设备名及 UTF-8 代理对中间截断, 并为原生插件 Sidecar 后端只读聚合接口引入短窗口在途请求合并及父进程断连句柄清理.
- 提速多账号中心概览快照变更纪元记忆化与状态数据库缓存淘汰. 为高频轮询的多账号 `getOverviewState` 建立基于内部变更纪元的短窗口深拷贝快照缓存并在任意账号或配置写入时即时失效, 同时将 SQLite 状态数据库读取缓存升级为有界单条淘汰以避免整表清空抖动.
- 新增全栈 21 国语言极长译文与阿拉伯语 RTL 双向排版防破版及 48 核心模块公开契约门禁套件. 对全部 21 种语言 7,049 键执行占位符集合严格对齐、特殊替换符压测、RTL 数值方向隔离与全仓 48 个安装器依赖模块导出契约自动化验证.

### English
- Accelerated native-binary probing, macOS Mach-O/ASAR integrity checks, streaming context-unlock file-handle cleanup, and narrow-terminal CLI rendering via `(mtimeMs, size)`-validated probe caches, deterministic `finally` descriptor closing, incremental digest-checked native-plugin deployment with transactional rollback, and safe repeat clamping under `cols < 40`.
- Hardened backend `1,000+` turn session-export filename sanitization and Native Plugin Sidecar lifecycle management with linear array assembly, Windows reserved device-name (`CON`/`PRN`/`AUX`/`NUL`/`COM*`/`LPT*`) and UTF-16 surrogate-pair truncation guards, Single-Flight read coalescing, and orphan-process timer cleanup.
- Memoized Multi-Account `getOverviewState()` snapshots via mutation-epoch tracking with deep-cloned short-TTL reuse and instant write invalidation, alongside bounded single-entry LRU eviction for state-database reads.
- Added an end-to-end `21`-language (`7,049` keys) RTL/long-translation resilience and `48`-module public API contract test gate verifying placeholder parity, `$&` replacement safety, Arabic numeric isolation, and isolated module loading.

## v1.0.79 - 2026-12-21

### 简体中文
- 提速色彩空间解析、WCAG 2.1 对比度二分求解与 7,049 键多语言模板渲染. 为 `hex`、`rgb()`、CSS Color 4 `hsl()` / `oklch()` 解析与对比度派生调色板建立有界 LRU 记忆化缓存并防止外部引用污染, 为 21 国语言 `t(key, vars)` 增加无参直返与带参占位符模板预编译缓存, 并提供单遍无正则 HTML 安全转义快速路径.
- 优化安装器、还原器、快捷方式启动器与运行时探测缓存及完整性保护. 为大体积渲染构建包与宿主核心摘要计算引入基于文件元数据的复用缓存并在文件改写后即时失效重算, 加固还原写盘失败时的快照原子回滚与过期临时文件清理, 并确保快捷方式修补与运行时探测子进程隐藏执行且附带超时保护.
- 加固本地文件资源管理器定位安全防注入、主进程生命周期回收以及服务商与角色目录 O1 索引. 在文件定位入口拦截空字节、控制字符、危险协议与远程 UNC 伪装, 为内置服务商预设目录和原生思考档位角色映射建立冻结 `Map` 查表索引, 并确保窗口关闭或热重载卸载时释放全部主进程句柄.
- 升级 VS Code 扩展状态栏防闪与后台折叠省电推送, 并新增全栈 10,000 轮长会话压力基准验证. 为 VS Code 状态栏引入属性签名脏检查避免悬浮提示闪烁, 在侧边栏面板折叠不可见时挂起状态推送并在恢复可见时即时补推, 内存缓存 21 语扩展字典, 并验证 10,000 轮 `transcript.jsonl` 流式增量续读平均每批低于 0.2ms 且无未关闭文件句柄.

### English
- Accelerated color parsing, WCAG 2.1 binary-search contrast solving, and `7,049`-key i18n interpolation via bounded immutable LRU memoization across `hex`/`rgb`/`hsl()`/`oklch()` palettes, zero-regex fast paths for static translation keys and HTML escaping, and precompiled placeholder token templates.
- Optimized installer, restorer, desktop launcher patching, and runtime probes with `(mtimeMs, size)`-validated build-hash caching, atomic snapshot rollback on post-write verification failure, stale `.tmp` cleanup, and `windowsHide` subprocess timeout guards.
- Hardened file-explorer reveal sanitization against null bytes, control characters, dangerous URI schemes, and remote UNC spoofing, built frozen `O(1)` lookup maps for provider catalogs and role-picker slots, and ensured full Electron main-process listener cleanup on window close or hot reload.
- Upgraded VS Code extension status-bar dirty-checking to prevent tooltip flicker, suspended Webview `postMessage` pushes while collapsed with `0ms` visibility resume, cached locale bundles in memory, and added a `10,000`-turn full-stack stress benchmark verifying `< 0.2ms` incremental batch reads with zero leaked file descriptors.

## v1.0.78 - 2026-12-21

### 简体中文
- 提速 ASAR 头部索引缓存、宿主升级自愈守卫与跨平台自启探测. 为 ASAR 引擎引入有界 LRU 头部索引缓存与畸形包偏移越界拦截, 在宿主守卫与恢复流程中复用未变更归档的已验证摘要并安全清理过期临时文件, 同时强化 Windows 后台子进程隐藏与自启状态短时缓存.
- 优化前端宿主传输单飞合并、全界面按键按压反馈与文本输入框聚焦一致性. 为只读前端传输通道增加在途请求合并与超时清理, 将门禁及配额滚动监听升级为被动模式, 补齐完整面板容量轨与请求行按压反馈, 并统一移除各页面文本输入框聚焦时的外圈强调色选定框.
- 升级预测粒子后台休眠、超长输入预测尾部截断与右栏会话及项目记忆原地更新. 在窗口隐藏态与减少动态效果模式下停用粒子帧循环, 将预测几何对齐合并至单帧先读后写, 对数万字符超长输入框启用有界尾部窗口截断与 LRU 加速, 并为预设看板、项目记忆与右栏会话引入签名脏检查以保持焦点稳定.
- 加速万轮账本计价、品牌矢量图标缓存以及代理、Webhook、Swarm 与 WSL 桥接吞吐. 为模型计价与品牌 SVG Data URI 解析建立有界 LRU 缓存, 加固本地代理探测套接字回收与 Webhook 错误日志密钥脱敏, 并实现百节点 Swarm 拓扑线性索引构建、CLI 大日志尾部定长块读取及 WSL 路径映射缓存.

### English
- Accelerated ASAR header indexing, host-upgrade recovery guards, and cross-platform autostart checks via bounded LRU ASAR header caching with offset/traversal validation, verified digest reuse for unchanged archives, stale temp-file cleanup, and `windowsHide` subprocess enforcement.
- Upgraded frontend transport read-path Single-Flight coalescing, passive scroll/gate listeners, request-sort dropdown viewport flipping, subtle `:active` press feedback across Full Session Overview bars and rows, and clean border-only text-input focus states without outer accent rings.
- Suspended Next-Prompt particle loops while hidden or under `prefers-reduced-motion`, batched alignment geometry into single-frame read-then-write passes, bounded `typing-predictor` scanning to a constant-time trailing window on large drafts, and preserved focus via in-place DOM diffing across Preset Board, Project Memory, and Right-Pane Session cards.
- Added bounded LRU memoization for `10,000+` turn model pricing and brand SVG Data URIs, deterministic socket teardown in local proxy probes, URL secret redaction in Webhook logs, linear `O(N)` Swarm topology indexing, bounded tail-chunk CLI log reading, and WSL UNC path caching.

## v1.0.77 - 2026-12-21

### 简体中文
- 加固本地 CloudCode 代理与外部模型 SSE 流式多字节解码韧性. 使用 `StringDecoder` 处理跨 TCP 分片截断的中文与 Emoji 多字节序列及跨片换行符以防止乱码, 将流式缓冲与工具入参累积改为数组线性归并, 在客户端中途断连时即时释放上游连接与套接字, 并为 `custom-models` 配置读取增加基于文件元数据的深拷贝缓存.
- 优化主渲染入口观察器后台休眠、快捷悬浮球 GPU 跟手吸附与辅助栏切换微交互. 在窗口隐藏态挂起主入口与设置观察器的几何重算并在恢复可见时单帧合并补刷, 对尺寸观察引入整数像素未变短路, 并升级悬浮球 `requestAnimationFrame` 合成层跟手拖拽、靠边弹性吸附与极小视口防出界夹紧.
- 提速上下文预算拆解、趋势折线、宿主设置导航与实时工作步骤汉化流水线. 为预算分桶引擎增加指标签名记忆化与上下文拆解条保悬停增量更新, 为趋势图补充极值防溢出保护, 为工作步骤汉化建立 `WeakMap` 节点级跳过与有界 LRU 加 Single-Flight 合并缓存, 并为设置子页切换补齐轻量 GPU 过渡.
- 强化外置 Live-Host 路由单飞复用、CLI 终端状态栏防闪与 MCP 协议边界安全. 为高频只读本地接口提供在途请求合并与写后即时失效, 抑制 CLI 监控器相同状态帧的重复终端刷写, 并加固 MCP 传输层对超大载荷与畸形 JSON-RPC 报文的安全拦截及后续帧自动恢复.

### English
- Hardened CloudCode proxy and external-model SSE streaming resilience with `StringDecoder` multi-byte UTF-8 boundary handling across arbitrary TCP chunks, linear array-based delta accumulation, immediate upstream stream teardown on client abort, Keep-Alive connection pooling, and stat-keyed deep-cloned `custom-models` config caching.
- Optimized main renderer observer sleep, radial quick-orb GPU drag snapping, and auxiliary switch micro-interactions by suspending layout/DOM observer work while hidden with single-frame resume coalescing, integer-pixel `ResizeObserver` short-circuiting, `translate3d` drag tracking, and small-viewport clamping.
- Accelerated Context Budget Engine, Context Breakdown bars, Trend Pulse, Host Settings navigation, and Live Work-Steps Translation via signature memoization, hover-preserving DOM diffing, `WeakMap` translated-node skipping, bounded LRU + Single-Flight phrase caching, and subtle GPU subpage transitions.
- Strengthened Live-Host / Local API read-path Single-Flight coalescing with write invalidation, suppressed redundant identical-frame ANSI writes in the CLI monitor, and added oversized-frame recovery and malformed payload guards to the MCP JSON-RPC transport.

## v1.0.76 - 2026-12-21

### 简体中文
- 升级完整会话总览子组件渲染性能与 GPU 合成层微动效. 为子代理协作中枢、上下文层级透视器、执行轨迹甘特图与实时内核透视面板引入单帧 `requestAnimationFrame` 几何批处理与后台隐藏态动画自动挂起, 统一采用 GPU 合成层 `translate3d` 平滑过渡与按钮微缩放按压反馈, 并完整支持 `prefers-reduced-motion` 无障碍静默降级.
- 优化请求明细表、命令审计、昨日同刻对比、深碳下拉弹层与横向导航条交互响应. 为高频请求表格与审计卡片建立增量脏检查及超长路径安全折行保护, 升级定制下拉菜单与横向导航条的视口边界防溢出翻转、全键盘焦点流及 GPU 合成层顺滑开合过渡.
- 加速配额账本、任务额度聚合与下一句预测全链路单飞去重缓存. 为后端配额账本与任务级消耗统计增加增量索引与热路径快照缓存以减少大账本重复扫描开销, 并为下一句预测前后端建立 Single-Flight 并发合并与 LRU 秒返缓存, 配合 GPU 微入场过渡及用户输入首字 0ms 瞬时消隐.

### English
- Upgraded Full Session Overview sub-widgets including Agent Collaboration Hub, Context Inspector, Execution Trace, and Live Kernel X-Ray with single-frame `requestAnimationFrame` geometry batching, background animation suspension, GPU compositor `translate3d` transitions, subtle `:active` press feedback, and `prefers-reduced-motion` accessibility fallbacks.
- Eliminated layout reflows across Requests Table, Command Audit widgets, Same-Time Yesterday comparison, custom Dark-Carbon Dropdowns, and Horizontal Strip Navigation via incremental DOM dirty-checking, overflow-safe path wrapping, viewport-aware popover flipping, and full keyboard focus navigation.
- Accelerated Quota Ledger, Task Quota aggregation, and Next-Prompt Prediction end-to-end with incremental hot-path snapshot indexing, backend and renderer Single-Flight request deduplication, bounded LRU instant-hit caching, GPU micro-entrance motion, and `0ms` instant dismissal on first user keystroke.

## v1.0.75 - 2026-12-21

### 简体中文
- 优化打字预测光标几何读写分离与后端长会话 64KB 流式增量扫描. 为打字预测引擎引入基于 `WeakMap` 与单帧纪元的 `DOMRect` 几何缓存及纯读取后批量写样式管线以消除输入回流, 保持 IME 与语音输入 0ms 瞬时清除零残影, 同时将后端配置存储升级为基于文件元数据的有界克隆快照缓存并将长会话 `transcript.jsonl` 升级为 64KB 定长块流式增量解析与未闭合半行无损续读.
- 优化使用情况计费中心、AI 订阅 3D 滚轮与模型提供方面板渲染及微动效. 合并计费柱图悬停与 3D 景深国家币种滚轮测宽至单帧 `requestAnimationFrame`, 为模型提供方列表引入细粒度原地脏检查防止焦点跳失, 并补齐各弹层 GPU 合成层开合过渡与键盘 `Escape` 焦点归还.
- 加速多模型胜率擂台核密度计算、超长代码块折叠、右键菜单边界翻转与千轮会话导出. 为胜率擂台 KDE 曲线点建立样本签名记忆化缓存避免缩放悬停重复浮点重算, 优化流式与万行大代码块高度判定及折叠视口锚定, 强化右键菜单四边防溢出与全键盘导航, 并为长会话 Markdown 导出增加动态反引号升阶转义防破版.
- 实现思考流光与动态背景后台零占用, 并打磨侧栏状态置顶、消息分支及原生插件独立面板零闪烁增量刷新. 在窗口后台不可见态挂起流光与动态背景全部帧循环实现零空闲耗电, 为长会话侧栏与消息分支 `MutationObserver` 引入 O1 幂等短路, 并重构原生插件独立面板轮询为原地增量更新消除悬停与滚动复位闪烁.

### English
- Eliminated typing-prediction layout reflows via per-frame `WeakMap` `DOMRect` caching and strict read-then-write batching with `0ms` instant clearing on IME or voice input, while upgrading backend JSON stores to stat-keyed cloned caches and `transcript.jsonl` parsing to `64KB` chunked incremental streaming with partial-tail recovery.
- Optimized Usage & Billing charts, the 3D blur country/currency wheel, and Model Providers rendering with `requestAnimationFrame` geometry coalescing, focus-preserving fine-grained DOM diffing, GPU compositor transitions, and `Escape` focus restoration.
- Memoized N-model KDE density curves in Model Speed Compare, optimized `10,000+` line code-block collapse measurement with scroll anchoring, hardened context-menu viewport flip and keyboard navigation, and added dynamic backtick fence escalation for long-session Markdown exports.
- Suspended Composer Glow and Dynamic Background animation loops while backgrounded for zero idle CPU/GPU usage, added `O(1)` dataset short-circuiting to sidebar status/pin and turn-branch observers, and refactored the Native Plugin Sidecar panel to update metrics in place without `innerHTML` flicker.

## v1.0.74 - 2026-12-21

### 简体中文
- 优化完整会话总览面板 12 张监控卡片渲染性能、后台休眠与 GPU 合成层交互微动效. 将面板与网格布局内全部 `ResizeObserver` 回调统一收敛至 `requestAnimationFrame` 单帧合并与整数像素尺寸短路跳过, 在面板隐藏或窗口转入后台不可见态时自动挂起动态帧循环实现零空闲开销, 并为 12 张卡片视图切换胶囊、单维纯色柱切换、抽屉及弹窗补齐 GPU 合成层平滑过渡、按压微缩放回弹、极端零值或超大峰值防溢出保护与 `prefers-reduced-motion` 无障碍降级.
- 消除精简右栏、顶栏五槽位胶囊及侧栏账号快捷卡空闲轮询噪声并统一官方会员头像圆环. 为高频指标刷新引入细粒度签名脏检查杜绝相同数值重复改写 DOM, 在页面不可见态自动降频挂起周期巡检并在恢复可见时即时补检, 升级各浮层与刷新按键的 GPU 合成层开合旋转动效与键盘 `Escape` 焦点归位, 同时恢复账号管理页与全站一致的官方蓝加淡薰衣草会员头像渐变圆环.
- 消除个人主页 7x52 热力图、分时段折线及会话四视图指针悬停扫描期间的强制同步回流, 并大幅缩减 VS Code 扩展精简渲染包体积. 引入指针交互会话级容器矩形缓存与单帧 `translate3d` 准星悬浮卡定位实现悬停移动零回流, 加固空账本与超 1B 峰值四边防裁切夹紧并对齐全站细字重上限, 同时从 IDE 精简构建目标中剥离桌面专属巨型模块使 VS Code Webview 渲染包体积立减 1.77 MB.

### English
- Optimized rendering performance, background hibernation, and GPU compositor micro-animations across all 12 monitoring cards in the Full Session Overview panel. Coalesces all `ResizeObserver` callbacks into single `requestAnimationFrame` ticks with integer-pixel short-circuiting, suspends animation loops while hidden or backgrounded for zero idle overhead, and upgrades view toggles, single-metric bar switches, drawers, tactile `:active` feedback, extreme-value guards, and `prefers-reduced-motion` fallbacks.
- Eliminated idle polling and redundant DOM writes across the Compact Right Pane, 5-slot Morph Toolbar, and Sidebar Account Card while restoring the unified official blue-lavender paid avatar ring on the Accounts page. Adds fine-grained dirty checks, background visibility throttling, smooth GPU popover and refresh spin transitions, and `Escape` focus restoration.
- Removed forced synchronous layout reflows during pointer hover across the 7x52 Activity Heatmap, time-slot trend crosshairs, and session inspection views via session-scoped container rect caching and `requestAnimationFrame`-batched `translate3d` positioning, hardened empty-ledger and `>1B` peak boundary clamping, unified `font-weight <= 500`, and trimmed 1.77 MB from the VS Code IDE slim Webview bundle by excluding desktop-only modules.

## v1.0.73 - 2026-12-21

### 简体中文
- 恢复账号管理页原版蓝紫渐变 PRO 胶囊徽标. 移除账号管理与切换页对 PRO 套餐徽标的暗碳银蓝覆写样式, 与侧栏底部账号栏及套餐页保持像素级一致的官方电光蓝紫渐变圆角胶囊视觉.
- 修复账号可用模型底层核实链路, 精准识别新上架的 Gemini Helium 与 Orchestrator 并剔除已下架模型. 直连 CloudCode 查询严格以客户端聊天模型选择器专属白名单 `agentModelSorts` 为准, 移除混入后台画图列表 `imageGenerationModelIds` 与内部路由表 `tieredModelIds` 的旧逻辑, 补齐 `Gemini Helium` 主池归属与客户端 `Orchestrator` 编排入口识别, 同时彻底拦截已在 Antigravity 下架的 `3.8 Flash`、`3.1 Flash Image`、`3.5 Flash Lite` 及 `Argon` 系列.
- 严格隔离用户外接自定义模型与 Google 账号自带模型. 在宿主快照同步、套餐模型核实与前端标签解析全链路剥离 `cv-*` 前缀、动态扩展槽位及第三方外接厂商模型如 `DeepSeek`, 确保每个 Google 账号下方仅展示该套餐在 Antigravity 原生客户端真实可用的模型清单.

### English
- Restored the original electric blue-to-violet gradient `PRO` pill badge on the Accounts & Quota page, removing the dark slate-blue override so `PRO` tier badges match the sidebar account bar and plan page pixel for pixel.
- Aligned live account model verification with the Antigravity client model picker chain. Restricts direct CloudCode `fetchAvailableModels` filtering strictly to `agentModelSorts` instead of merging internal `imageGenerationModelIds` or `tieredModelIds`, adds full `Gemini Helium` main-pool mapping and `Orchestrator` preset detection, and filters out retired or internal models including `3.8 Flash`, `3.1 Flash Image`, `3.5 Flash Lite`, and `Argon`.
- Isolated external user-configured custom models from Google account native model verification. Strips `cv-*` custom provider entries, `M1500+` dynamic placeholders, and third-party external vendors such as `DeepSeek` during host snapshot sync and capability derivation so account badges strictly reflect native Antigravity client entitlements.

## v1.0.72 - 2026-12-21

### 简体中文
- 优化底部与回复区悬浮详情卡片防误关体验. 悬浮卡片改为距触发按钮 8px 就近贴合锚定并支持空间不足自动翻转, 引入 16px 安全垫凸包三角走廊与 280ms 悬停意图锁定桥, 鼠标从精简底栏移向昨日同刻对比浮窗途经输入框或回复脚标时不再被中途抢占跳走或闪退.
- 修复开启直连 Google 接口后未登录备用账号额度刷新与套餐可用模型实时核实, 并消除布尔开关点击整页抽动. 打通备用账号直连与本地代理隧道透传及 401 自动刷新令牌重试, 刷新后即时回填最新 5H 与 7D 配额快照, 账号卡片下方改为按实测模型池快照动态标出当前套餐真实可用模型家族, 清理头像装饰残留并将开关与 PRO 徽标统一为克制深碳银蓝与钴蓝令牌, 同时将设置页与套餐用量中心的布尔开关改为原地增量状态切换以彻底消除整页重排闪烁.
- 统一 Token 活动与分时段折线定制主题控件并重塑准星悬浮小卡. 将周额度池原生下拉框与分时段折线原生系统日期框全面替换为深浅双主题自适应圆角下拉菜单与 248px 多语言定制日历浮层, 清除激活胶囊紫色描边, 移除选定时段的白色粗框并升级为 1.25px 竖向虚线准星加自动避让边界的对比详情悬浮小卡.
- 升级模型实测对比多模型同场胜率擂台并修复 60fps 任务耗时竞速与 Agent 多步滑块丝滑度. 胜率擂台支持勾选任意 N 款模型同场叠绘速度分布曲线、P50 中位线、综合胜率领跑榜与可聚焦 N 乘 N 矩阵并完整覆盖 21 国界面语言, 任务耗时竞速支持从 50 tok 至 4000 tok 原地 60fps 平滑推进扫描游标与各模型实时耗时进度条, Agent 多步会话滑块升级连续跟手原地更新无断触卡顿.
- 融合通用外部主题 WCAG 2.1 对比度求解器与横向胶囊条防遮挡滚轮导航, 关闭 `#390`、`#391`、`#392`、`#393` 并致谢整合 `#394`、`#395`、`#396`、`#397`.

### English
- Improved hover comparison card stability with `8px` proximity anchoring, automatic viewport flip, a `16px`-padded convex safe hover triangle corridor, and a `280ms` intent lock bridge so moving the pointer from the compact bottom status bar into the floating card never triggers mid-path hijacking or premature dismissal.
- Restored direct Google quota refresh for signed-out standby accounts with end-to-end proxy tunnel forwarding, automatic `401` refresh-token retry, and immediate post-refresh overview sync. Replaced static model tags beneath account rows with live verified plan-available model badges, removed legacy avatar decorations and purple badge tints, and refactored boolean toggle switches across Settings and Usage & Billing to update DOM state in place without full-container re-render jank.
- Replaced native `<select>` pool menus and native `<input type="date">` pickers in Token Activity with custom themed dropdowns and a `248px` localized calendar popover, removed purple pill borders, and replaced white selection boxes on time-slot trend charts with a `1.25px` dashed vertical crosshair and boundary-aware floating tooltip card.
- Upgraded the Model Speed Compare 1v1 arena to an arbitrary N-model simultaneous KDE distribution arena with overall win-rate standings and focusable N-by-N matrices across all 21 UI languages, fixed 60fps in-place `50 -> 4000 tok` playback in Task Latency Race, and eliminated DOM rebuild lag while dragging the Agent multi-step threshold slider.
- Integrated the universal 18-step WCAG 2.1 theme contrast solver, horizontal chip-strip wheel/overflow navigation with lifecycle cleanup, and UI component specification docs, closing `#390`, `#391`, `#392`, `#393` and integrating `#394`, `#395`, `#396`, `#397`.

## v1.0.71 - 2026-12-21

### 简体中文
- 完整会话总览面板全部 12 张定稿监控卡片原装架构升级并消除宿主紫色穿透, 合入 `#388`. 将全部 12 张定稿交互卡片的深碳与浅白中性墨色样式、单行顶栏、Canvas 可视化引擎与整数行高台账整体装入客户端. 顶栏预设栏新增快捷 `+` 新建自定义预设胶囊, 面板卡片配置弹窗补齐成对的全选与全不选按钮及空态引导, 顶部会话视角标签栏与配置复选框统一改为中性墨色令牌. 上下文解剖搭载基于最小像素面积阈值的动态聚合与多层点击下钻以消除密集碎格, 子代理协作回归官方 Swarm 简笔画小机器人四态动效与四视图融合方案, 完整覆盖 21 国界面语言.
- 修复 AI 订阅与额度详情中选择美区与美元后跳回欧洲与欧元的优先级与滚轮点击问题. 解除 3D 国家滚轮视口在按下阶段提前捕获指针导致非中心行单击被吞没的问题, 支持单击任意可见国家或币种行一步直接确认并切换分类时自动保持已选国家, 同时确保持久化与轮询合并时用户显式选定的账号地区与订阅国家优先于宿主探测值.

### English
- Upgraded all 12 approved monitoring cards in the Full Session Overview panel with modular prototype engines and neutral carbon ink tokens, merging `#388`. Brings the full approved single-row headers, Canvas visualizers, and whole-row snapped tables into the client without host purple accent bleed, adds a quick `+` custom preset creator in the top preset bar, pairs Select All and Deselect All actions with an empty-state guide in the card configurator, eliminates tiny treemap fragments in Context Breakdown via minimum pixel-area aggregation and multi-level drill-down, and restores the Swarm line-art robot 4-view Subagent Collaboration module across all 21 UI languages.
- Fixed billing country selection reverting from US and USD back to EU and EUR in AI Subscription & Quota Details. Defers 3D blur wheel pointer capture until actual drag movement so single-clicking any visible row confirms immediately, preserves active selections across continent tabs, and prioritizes user-selected account and billing countries over host live fallback values.

## v1.0.70 - 2026-12-21

### 简体中文
- 完整会话总览面板 12 张监控卡片与交互动效全面升级, 合入 `#386`. 全局引入中性微透墨色框选与 160ms 阻尼吸附、单维指标点击纯色柱切换与自适应坐标轴、整数行高滚动收边与三列底边对齐. 会话概览补齐 4 阶段临界转折色折线与连续进度条. 耗时与速度锁定清透钴蓝生成段. 上下文解剖提供 5 种平实工程视图与 WizTree 风格多层嵌套空间格点击下钻. 文件雷达支持 4 种视图切换. 命令审计锁定钴蓝翡翠配色与脉冲柱单维切换. 子代理协作升级呆萌小机器人 SVG 四态微动画、明亮活力与硬核暗灰双配色切换及多行零截断工位编队. 技术信息与附件新增 5 种表现手法及采集延迟波形框选与底部诊断条、右侧详情抽屉实时采样联动, 完整覆盖 21 国界面语言.
- 重塑原生插件独立面板紧凑无紫界面并对齐模型提供方体验. 消除大面积留白、旧版紫色按钮与未汉化控件, 模型提供方升级为胶囊总开关与带彩色品牌图标的横向分段切换, 支持窄屏单列自适应与多账号滚动列表整数行收边.
- 修复对话结束与空框聚焦时下一句追问预测触发受阻问题, 进一步响应 `#161` 社区反馈. 解除对话完成自动追问预测对输入框焦点与光标末尾的前置限制, 并在前端虚拟滚动未抽全最近轮次时自动衔接后端真实会话轨迹提取上下文.
- 完成全站零回归体检加固. 补齐设置搜索 3 项预测后端索引、消除连续快速打字防抖期的逐键 DOM 观察开销、修复账号页列表与卡片视图分段切换回调、补齐速度对比中文无衬线回退字体并按需挂载设置弹窗透传监听.

### English
- Overhauled all 12 monitoring cards and micro-animations in the Full Session Overview panel, merging `#386`. Introduces neutral translucent ink brush selection with 160ms damped snapping, single-metric solid-color bar toggling with adaptive axis scaling, whole-row table scroll snapping, and pixel-aligned three-column bottom edges. Adds 4-stage threshold sparklines and continuous task progress bars to Session Overview, clear cobalt generation segments to Latency & Speed, 5 plain-named views with WizTree-style nested treemap drill-down to Context Breakdown, 4 views to File Radar, Cobalt-Emerald palette and single-metric pulse bars to Command Audit, playful robot SVG micro-animations with Vibrant/Slate dual palettes and multi-row zero-truncation pods to Subagent Collaboration, and 5 visual modes plus brush-linked diagnostics and drawer inspection to Technical Info & Attachments across all 21 UI languages.
- Redesigned the Native Plugin Sidecar panel with a compact zero-purple layout and unified Model Providers controls featuring pill toggles, brand-icon segmented provider tabs, narrow-width single-column adaptation, and whole-row account list snapping.
- Restored reliable next-prompt follow-up predictions upon turn completion and empty-editor focus, addressing `#161` feedback by lifting strict focus and caret-end preconditions for empty-composer follow-ups and falling back to backend session timeline turns when virtualized DOM turns are incomplete.
- Hardened cross-module regression stability across settings search indexing, zero-observer rapid typing debounce, account list/card view switching, Chinese sans-serif font fallbacks, and on-demand host settings listeners.

## v1.0.69 - 2026-12-20

### 简体中文
- 彻底消除客户端右上角窗口控制三键与侧栏切换键在常规非思考态、右侧栏收起态、浅色与第三方自定义主题下的矩形灰底色差补丁块, 同时完整保留原生悬停微亮胶囊与关闭键红色高亮反馈, 并加固窄窗口下顶栏按钮单行防挤压排布.
- 修复原生插件模式下开启预测输入、对话结束下一句预测及实时工作步骤翻译时因调用未定义函数 `resolveLiveHttpUrl` 导致的请求失败问题, 统一接入带本地令牌鉴权与宿主传输优先级的标准桥接通道, 并在设置页预测输入卡片底部新增最近一次请求异常低调状态回显, 感谢 `@TimeseekerKK` 在 `#161` 提供的详尽复现诊断数据.

### English
- Eliminated rectangular gray background patches around the top-right window control buttons and auxiliary sidebar toggle across normal non-thinking states, collapsed sidebar states, light mode, and custom third-party themes while preserving native hover highlights and single-line narrow-titlebar button alignment.
- Fixed `resolveLiveHttpUrl is not defined` failures affecting inline typing prediction, next-prompt follow-up prediction, and live work-step translation in Native Plugin mode by routing through the authenticated `postLiveHttpEndpoint` transport bridge and surfacing non-intrusive last-error diagnostics inside the Typing Prediction settings card. Thanks to `@TimeseekerKK` in `#161`.

## v1.0.68 (2026-12-20)

### 简体中文
- 打通上下文洞察 8 周热力图、「使用情况和计费」中心与模型额度看板的全站数据联动, 合入 `#375`. 上下文洞察 8 周热力图实时同步个人用量主页的色阶分档阈值与 5 档区间提示. 「使用情况和计费」复用真实周额度观测账本还原跨周消耗下降与重置曲线并展示整周等效 Token 容量参考. 模型额度看板在显式开启自动起计且窗口满额未走表时显示轻量状态角标, 默认关闭时保持零打扰, 完整覆盖 21 国界面语言.
- 优化个人用量周额度图表的当前可见日期窗口汇总统计、保留空月坐标并将整周等效容量统一简化为清爽的 `M` 单位展示, 合入 `#380`.
- 修复自动起计探测在 2 分钟执行租约到期至 30 分钟窗口内准确显示为「冷却中」状态, 并加固核心辅助对象尚未加载时普通调用记录的保存与退避重试兼容性, 合入 `#381`.

### English
- Linked **Context Insights 8-Week Heatmap**, **Usage & Billing Center**, and **Quota Board** onto a unified quota and threshold foundation, merging `#375`. The 8-week insights heatmap now stays in live sync with Personal Usage fixed/quantile threshold cutoffs and 5-tier range hints; Usage & Billing reuses recorded weekly quota ledger snapshots to reconstruct multi-week drawdown/reset curves alongside approximate weekly `M`-token capacity hints; and Quota Board displays lightweight `armed / cooldown / paused` chips on untimed full pools strictly when auto-start is enabled (zero extra DOM nodes when off) across all 21 UI locales.
- Refined Personal Usage weekly quota chart aggregation to match visible date ranges, preserve empty-month axes, and format weekly equivalent token capacities concisely in `M` units, merging `#380`.
- Fixed auto-start probe status transitioning cleanly from in-progress to cooldown after the 2-minute execution lease expires, and guarded optional core probe filtering so normal call persistence and write retries continue smoothly before core helpers initialize, merging `#381`.

## v1.0.67 (2026-12-20)

### 简体中文
- 在「模型提供方」新增子代理第三方模型自定义路由, 解决 `#372`. 默认保持宿主预设零副作用, 支持切换为「跟随当前外部模型」或「自定义指定」并可按 `Flash Lite`、`Flash`、`Pro` 三个子代理槽位分别指定已启用的第三方模型, 自动豁免内部轻量标题与安全检查请求并完整覆盖 21 国界面语言.
- 个人用量活跃度日历新增周额度消耗账本、本地时间 6 小时四段对比与整周各模型等效 Token 容量估算, 合入 `#370` 并解决 `#364`. 定时快照采样默认关闭, 支持在 Token 与周额度指标之间一键切换并查看 7、14、30 天时段趋势与同池单模型等效容量参考.
- 在 `Context Viewer` 设置页新增默认全部关闭的满额未计时 `7D` 与 `5H` 额度窗口自动起计实验选项, 合入 `#371` 并解决 `#365`. 提供不发模型消息的只读预检、单次最小请求触发、冷却与异常熔断保护、空闲归属核验清理及最近 30 条脱敏审计记录.
- 加固企业与团队共享池在多入口的 `7D` 占位哨兵过滤与历史快照归一化, 解决 `#161` 最新反馈. 消除 `< 1.5%` 四舍五入 `1%` 低值占位哨兵与无重置时间空桶在账号列表、底栏、悬停详情卡与精简侧栏引发的误告警显示.

### English
- Added customizable **Subagent Model Routing** in **Model Providers**, resolving `#372`. Keeps **Host Default** by default with zero side effects, and lets users switch subagents to **Follow Active External** or **Custom DIY** with optional per-tier overrides across `Flash Lite`, `Flash`, and `Pro` slots while exempting lightweight internal host checks across all 21 UI locales.
- Added a **Weekly Quota Ledger, 6-Hour Period Comparison & Weekly Equivalent Token Capacity Estimator** to the Personal Usage calendar, merging `#370` and resolving `#364`. Scheduled snapshot sampling defaults to off while supporting seamless switching between Tokens and Weekly Quota percentage points, 7/14/30-day period trends, and per-model equivalent weekly token estimates.
- Added an opt-in experimental **Auto-Start Untimed 7D / 5H Quota Windows** setting disabled by default across all switches and pools, merging `#371` and resolving `#365`. Includes read-only dry-run previews without sending model messages, minimal single-question-mark triggers, cooldown and circuit-breaker guards, verified idle session cleanup, and a 30-entry redacted audit log.
- Hardened enterprise and team shared-pool `7D` sentinel filtering and historical snapshot normalization across account cards, bottom status bars, hover detail cards, and compact sidebars, addressing the latest `#161` feedback by eliminating `< 1.5%` rounded `1%` placeholder warnings.

## v1.0.66 (2026-12-20)

### 简体中文
- 修复官方原生插件版在 Sidecar 独立面板手动切号及后台阈值自动切号重启后凭据被误回滚回原账号的问题, 解决 `#373`. 为 `relaunchDesktopHost` 在 Windows、macOS 与 Linux 三平台成功拉起重启脚本的返回对象补齐 `supported` 标记并加固回滚契约校验.
- 修复精简胶囊第 4 槽展开统计子按钮、关闭按钮及 CLI 按钮在鼠标按住期间出现位移回弹的问题, 合入 `#374`. 将全局开关排除子句包裹进 `:where()` 零权重伪类并提权工具栏 `:active` 变换规则.
- 完善设置页与「使用情况和计费」中心在保持打开状态下跨主题换肤的实时跟随同步, 并修复浅色宿主搭配自定义深色面板底色时的反色高对比度正文可读性, 合入 `#368`.
- 保留经典热力图与各活跃度日历固定阈值的整数 Token 精度, 消除编辑回显时的两位小数舍入偏差并防止草稿与迟到异步读取覆盖新值, 合入 `#369`.

### English
- Fixed account credentials rolling back to the previous account after switching accounts from the native-plugin **Sidecar panel** or automatic quota-threshold switching, resolving `#373`. `relaunchDesktopHost()` now returns `supported: true` across Windows, macOS, and Linux so successful host relaunches never trigger false rollback recovery.
- Fixed press-state offset bounce on expanded slot-4 capsule sub-buttons, the close button, and the CLI button by wrapping global switch-exclusion selectors inside zero-specificity `:where()` and elevating toolbar `#ag-v2-mtb-root` `:active` transforms, merging `#374`.
- Improved live theme re-skinning across open **Settings** and **Usage & Billing** views and restored high foreground contrast (`16.14:1`) when pairing a light host theme with a custom dark panel background, merging `#368`.
- Preserved exact integer-token precision for fixed thresholds in the Classic Heatmap so editing and re-opening cutoffs no longer rounds boundaries to two decimals or overwrites newer edits with stale async reads, merging `#369`.

## v1.0.65 (2026-12-20)

### 简体中文
- 第三方模型接入完整支持 `HTTP` 的 `IPv4` 与 `IPv6` 地址格式及本地中转服务一键导入, 解决 `#363`. 回环网段 `127.0.0.0/8`、`localhost`、`0.0.0.0` 与 `[::1]` 默认免开关直通. 在「模型提供方」设置页补齐「允许局域网 HTTP 明文传输」开关并在输入 `http://<IP>:<端口>` 地址时自动联动开启, 完整支持局域网、Docker / WSL 桥接、Tailscale `100.64.x` 及自建 `HTTP IP` 中转端点.
- 优化本地与内网 `HTTP IP` 中转服务的模型探测与免密钥导入体验. 请求回环与私有内网 `IP` 端点时自动绕过上游系统代理直接本机直连, 同时支持免密码本地中转服务直接拉取 `/models` 模型目录并保存生效.

### English
- Added full **`HTTP` IPv4 / IPv6 literal endpoint** and local relay import support in **Model Providers**, resolving `#363`. Full loopback ranges `127.0.0.0/8`, `localhost`, `0.0.0.0`, and `[::1]` work out of the box, while entering or pasting any `http://<ip>:<port>` literal Base URL automatically enables the newly exposed **Allow plaintext LAN HTTP** toggle across LAN, Docker/WSL bridges, Tailscale CGNAT `100.64.x`, and self-hosted HTTP IP relays.
- Improved local and private-network `HTTP IP` relay detection and passwordless import. Requests targeting loopback, private LAN, CGNAT, and link-local IPs automatically bypass upstream HTTP proxy tunnels for direct socket connectivity, and passwordless local relays can detect `/models` catalogs and save without requiring a manual dummy API key.

## v1.0.64 (2026-12-20)

### 简体中文
- 修复精简模式下输入框底栏五类悬浮详情卡片与消息回复汇总悬浮卡片被连带隐藏的问题. 精简模式与完整模式下悬停底栏指标、多窗格分屏克隆底栏及回复脚标均可一致弹出实时详情浮卡, 同时保持顶栏零多余占位.
- 在 `Context Viewer` 设置页底栏分组中新增独立的「悬停详情卡片」开关并默认开启. 支持一键关闭或恢复全部底栏与回复脚标悬停浮窗, 跨重启持久化生效并完整覆盖 21 国界面语言.
- 将底栏「今日对比昨日同刻」悬浮卡片从水平横条重塑为 `Token`、`5H 已耗`、`7D 已耗` 三组纵向并排双柱对比图. 采用组内自适应饱满纵轴放大昨日同刻与今日此刻的高低落差, 配备旋转动画刷新按钮与缺样本虚线空槽保护.
- 为 `Context Viewer` 设置页顶部吸顶分类导航栏补齐与宿主设置页同色的实色吸顶遮罩消除向下滚动时的文字穿模重叠, 并补齐消息操作栏内嵌侧栏开关图标按钮的无边框透明兜底样式.

### English
- Fixed bottom-bar hover detail cards and turn-summary footer hover cards disappearing in Compact Mode. Keep the shadow host as a zero-footprint `0x0` body anchor so all 5 bottom-bar floating cards, split-pane cloned status bars, and turn-footer hover cards pop up seamlessly across both Compact Mode and Full Mode.
- Added an independent **Hover detail cards** toggle under `Context Viewer -> Sidebar & Chat -> Bottom Bar` enabled by default across all 21 UI locales with cross-restart persistence.
- Redesigned the **Today vs. Yesterday Same-Time** floating card from horizontal bars into a 3-group side-by-side vertical column comparison chart covering `Tokens`, `5H Used`, and `7D Used`, featuring per-group adaptive column scaling, an animated spinning refresh button, and dashed empty-slot indicators when prior-day samples are unavailable.
- Added a host-matched solid sticky header mask behind the `Context Viewer` settings category pill bar to eliminate scroll-under text overlap, plus transparent button reset fallback styling for inline turn-toolbar sidebar icons.

## v1.0.63 (2026-12-20)

### 简体中文
- 新增正在运行底层 7 层内核过程实时透视. 在精简面板顶部提供实时内核透视脉冲条并支持点击原地展开 L1 至 L7 微动作流水单. 在完整面板执行轨迹卡片新增时间泳道与内核透视滑动胶囊双视图, 毫秒级拆解前置规则与技能注入、上下文装配与缓存命中、首字等待与限流退避、思考流与正文流速率、本地白名单与云端安全审查耗时、原子工具动作及回环注入, 并在主聊天区运行态旁同步展示轻量微状态副标, 完整覆盖 21 国界面语言.
- 修复「使用情况和计费」三项真实数据源准确性问题. 建立四级真实消耗率回退链还原当前闲置满额账号过往数周的历史套餐消耗曲线并将重置虚线对齐柱间缝隙. 打通多源会话标题索引消除聊天用量排行中的未命名会话. 接入会话级真实工具、终端命令与技能调用统计还原工具活动四色非零趋势折线.
- 设置页左侧边栏新增独立分类 `Context Viewer`, 将插件设置项与客户端原有分组清晰分离. 模型下拉菜单底部「模型提供方」快捷入口去掉右侧冗余文字, 1 比 1 对齐客户端原生菜单字体与右箭头样式并修复点击跳转定位.
- 修复 Fork 分支会话思考态动态流光背景在顶部分支来源横条处的断层问题, 并适配新版客户端页面自绘窗口控制三键机制禁止误触发系统标题栏覆盖层, 彻底消除右上角最小化、最大化与关闭按钮区域的异色色差块.

### English
- Added real-time **L1–L7 Live Kernel X-Ray** execution transparency across all 21 UI locales. Introduces a collapsible live kernel pulse bar with per-step micro-action ledger in the Compact Pane, a **Swimlanes | Kernel X-Ray** sliding pill view in the Full Panel Execution Trace card exposing rule/skill injection tokens, cache assembly, TTFT vs. rate-limit backoff, thinking vs. output stream throughput, local allowlist vs. cloud safety review latency, atomic tool actions, and loop re-injection, plus a subtle inline micro-stage badge beside the chat running indicator.
- Fixed three **Usage & Billing** data accuracy issues. Added a 4-tier consumption rate fallback chain so currently idle `100%` accounts accurately reconstruct multi-week historical usage curves with gap-centered dashed reset markers, connected multi-source conversation title resolution to eliminate false `Untitled` rows in Chat Usage Ranking, and wired real session tool/command/skill telemetry into the 4-series Tool Activity chart.
- Added a dedicated **`Context Viewer`** section header in the Antigravity Settings sidebar, and aligned the model selector's **`Model Providers`** footer row 1:1 with native menu typography and right-chevron geometry while fixing preload click navigation and top-of-page scroll positioning.
- Fixed thinking-state dynamic background continuity across Forked-session header banners and detected `customWindowControls` in newer Antigravity builds so native page-drawn minimize/maximize/close buttons remain 100% untouched without `titleBarOverlay` color-patch artifacts.

## v1.0.62 (2026-12-20)

### 简体中文
- 1 比 1 重制并补齐「使用情况和计费」全窗口交互与组件. 全面移除原生系统下拉框并升级为圆角胶囊触发器加悬浮大圆角对勾菜单. 全部分段切换配备平滑滑动药丸底块. 近期套餐用量柱状图支持逐柱悬停原地显示精确百分比与月份日期时刻, 并配齐右侧百分比轴、重置垂直虚线及未到时间区 45 度斜纹. 用量历史记录支持悬停单柱原地切换左上角月份日期与下方 3 列图例当日占比. 聊天用量排行默认展示 4 条配显示更多胶囊, 支持点开查看模型、强度、速度占比并一键跳转打开对应会话. 套餐用量历史升级为左右双栏 5 小时与每周限额手风琴明细. 完整补齐工具活动与消息双多折线趋势图. 同步覆盖 21 国界面语言.
- 为全插件所有刷新按钮统一补齐 360 度顺滑旋转动画与按压回弹触觉反馈.
- 模型选择器底部快捷入口 1 比 1 对齐客户端原生菜单设计语言, 升级为简笔画小机器人图标加「模型提供方」与右侧「配置 ›」引导.

### English
- Rebuilt **Usage & Billing** for 1:1 visual and interactive parity. Replaced all native `<select>` controls with custom rounded pill triggers and floating checkmarked popovers, and added smooth sliding pill indicators to all segmented controls. Upgraded **Recent Plan Usage** with per-bar hover percentage/timestamp readout, right-side `100% / 50% / 0%` axis, dashed `Reset` lines, and a `45°` diagonal-hatched pending region. Upgraded **Usage History** with in-place hovered date replacement and synchronized 3-column daily legend shares. Updated **Chat Usage Ranking** to show 4 rows by default with `Show more`, expandable Model / Effort / Speed details, and direct `Open chat ↗` session navigation. Upgraded **Plan Usage History** to dual 5H / Weekly accordion columns with an independent breakdown dropdown, and added the **Tool Activity** and **Messages** multi-line trend charts across all 21 UI locales.
- Added smooth `360°` spin animations and tactile press feedback across every refresh button in the plugin.
- Aligned the model selector menu footer 1:1 with the host client's native menu row styling using the monochrome line-art robot icon, `Model Providers`, and a right-aligned `Configure ›` affordance.

## v1.0.61 (2026-12-20)

### 简体中文
- 新增「使用情况和计费」全功能中心. 同时挂载于 Antigravity 设置页左侧导航栏与个人用量详细主页顶部页签. 涵盖概览与分析双视图. 5 小时与每周套餐限额同时展示下次重置倒计时及上次重置精确时刻. 提供近 30 天重置历史记录、近期套餐消耗走势、7 天与 30 天多维圆角堆叠柱状图、各重置周期消耗明细表以及本地聊天用量排行榜. 完整覆盖 21 国界面语言.
- 修复 Antigravity v2.42.0 下 AI 接管操作内置浏览器期间右侧网页区域黑屏的问题 (#354). 工作区底色统一规则与全屏动态背景画布现已严格避让 `.browser-hole-ancestor` 与激活的 `[data-browser-hole]` 透明挖洞链路, 确保底层网页画面全程透出零黑屏.
- 修复原生语音输入与输入框预测提示字重叠的问题. 补齐编辑器微任务级文本变更监听与麦克风录音态识别, 点击语音按钮或语音首字上屏瞬间预测字即刻 0 延迟清除.
- 修复企业订阅账号在无个人重置窗口时底栏偶发显示 `7D 1%` 占位值的问题, 并在精简模式右侧上下文标题栏补充一键导出会话入口 (#161).

### English
- Added the full **Usage & Billing** center in both the Antigravity Settings sidebar and the Personal Usage Profile header tabs. Includes Overview and Analytics views, 5-hour and weekly quota bars displaying both next-reset countdowns and exact last-reset timestamps, a 30-day reset history journal, recent consumption trajectory, 7-day / 30-day rounded stacked bar charts (grouped by Interface, Model, Thinking Effort, or Token Breakdown), per-period consumption history, and a local chat usage leaderboard across all 21 UI locales.
- Fixed right-pane built-in browser blackout while AI controls the browser on Antigravity v2.42.0 (#354). Workspace surface color rules and the full-viewport dynamic background canvas now preserve `.browser-hole-ancestor` transparency and punch an `evenodd` hole over active `[data-browser-hole]` bounds.
- Fixed inline prediction ghost text overlapping with native voice dictation. Added microtask Lexical DOM mutation tracking and active microphone detection so predictions clear immediately (`0ms`) when voice input starts or emits its first character.
- Filtered out `<= 1%` placeholder sentinel values on enterprise shared quota pools without individual reset buckets, and added a quick session export icon to the Compact right-pane Context header (#161).

