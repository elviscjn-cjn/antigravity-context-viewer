# v1.0.17

**简体中文** · [English](#v1017-en)

<details open>
<summary><b>简体中文</b></summary>

### 本次提供以下安装包

- **插件版** `antigravity-context-viewer_1.0.17_plugin.zip`. 跨平台通用，解压后目录名为 `context-viewer`，放入 `~/.gemini/config/plugins/` 后在 Antigravity 左侧 Customizations / Plugins 中启用即可.
- **旧版自动更新兼容包** `antigravity-context-viewer_1.0.17_native-plugin.zip`. 供留在 `context-meter` 文件夹的旧版插件应用内自动更新使用，手动下载插件版请优先选择上方的 `_plugin.zip`.
- **标准版** `antigravity-context-viewer_1.0.17_<os>_<arch>.zip`. 保持原有安装与使用方式.
- **VS Code 扩展包** `antigravity-context-viewer_1.0.17.vsix`. 供 Visual Studio Code 通过 `code --install-extension` 或「从 VSIX 安装」使用，并写入同一份 `checksums.txt`.

### 新功能与体验改进

- **全新完整模式 12 张卡片上下文工作台**. 重构完整上下文面板为总览、请求明细、上下文趋势、执行轨迹、Token 与费用、耗时与速度、上下文来源、上下文事件、文件、命令、子代理、技术信息与附件 12 张可自由拖拽缩放卡片. 支持 4 套内置布局预设（支持单独删除与一键重置）、方形发光磁贴定制弹窗与列表和网格双端拖拽排序、跨图表时间区间框选联动、全局实时搜索与详情抽屉、历史长会话时间轴自动锚定与单步真实净增统计，以及全 12 卡自然呼吸光点与实时延迟心电微动态.
- **双模式并排预览选择卡、对称互切与原地文件预览**. 首次升级展示「精简模式 vs 完整模式」并排预览选择引导卡（设置页支持随时重看），双模式面板顶栏同位置一键互切，点击上下文注入规则、记忆、`SKILL.md` 或会话触达源码文件直接在面板内带行号只读预览.
- **模型设置迁入原生设置侧栏**. 移除上下文面板内冗余的速度对比页签并将模型设置迁入宿主原生 Settings 左侧导航栏独立分页，使上下文面板独享右侧完整空间.

### 性能优化与问题修复

- **聊天框多行打字预测自动撑高与动态背景右上角标题栏零色差**. 幽灵续写预测文本折至第 2 行或多行时自动平滑撑高聊天输入框以完整显示全部预测内容与 `Tab` 提示，清空或采纳后自动恢复原生单行高度. 修复开启动态极光或流式回答光瀑背景时窗口右上角功能按钮外框与窗口控制区的方形底色色差.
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

### New Features

- **Redesigned Full Mode 12-card context workbench**. Rebuilt the full context panel into 12 freely draggable and resizable cards covering Overview, Request Details, Context Trend, Execution Trace, Tokens & Cost, Latency & Speed, Context Sources, Context Events, Files, Commands, Subagents, and Technical Info & Attachments. Includes 4 built-in layout presets (with per-preset removal and one-click reset), a square glowing-tile customize modal with synchronized list and grid drag-to-reorder, cross-chart time-range brush linking, global live search and detail drawers, automatic timeline anchoring with true per-step net delta metrics for long historical sessions, and subtle breathing indicators plus live latency pulse micro-motion across all 12 cards.
- **Side-by-side mode preview selector, symmetric mode switching, and in-place file preview**. First-time upgrades display a side-by-side Compact vs. Full mode preview selector card (reopenable anytime from Settings), both panels share a symmetric one-click toggle at the same header position, and clicking injected rules, memories, `SKILL.md`, or session-touched source files opens a read-only line-numbered preview directly inside the panel.
- **Model settings migrated into native Settings sidebar**. Removed the redundant speed comparison tab from the context panel and moved Model Settings into a dedicated page inside the host's native Settings sidebar, giving the context panel full use of the right-hand space.

### Performance & Fixes

- **Auto-expanding composer for multi-line typing predictions and seamless top-right titlebar under dynamic backgrounds**. Automatically expands the chat composer smoothly when ghost typing predictions wrap onto two or more lines so the full prediction and `Tab` hint stay visible, and restores the native single-line height once cleared or accepted. Fixed rectangular background color mismatch around top-right action buttons and window controls when dynamic aurora or streaming waterfall backgrounds are enabled.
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
