# v0.9.6

**简体中文** · [English](#v096-en)

<details open>
<summary><b>简体中文</b></summary>

### 五槽位胶囊与界面布局优化

- 新增「五槽位胶囊读数字号」独立设置（8–14 px，默认 10 px）. 支持在设置页即时预览、调整生成速度（tok/s）与首字等待时间（TTFT）的实际像素字号以及恢复默认值，保持「图标在上、数字在下」结构且不切底，且与底栏及回复尾标字号相互独立（[#181](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/181)）.
- 修复开启「放大」底栏字号并在窄窗口显示较长状态数据时，底栏左端状态点与「就绪」被挤出左边界裁切的问题，保留用户所选字号并允许窄屏自然折行（[#171](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/171)）.
- 修复分屏场景及打开/关闭「侧边提问」后顶部面板切换按钮与插件顶栏位置错位或残留在错误窗格的问题，支持在缺少「Open IDE」按钮时回退锚定到右侧原生工具栏左侧，并准确扣减右侧窗口控制区已有留白（[PR #169](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/169)、[PR #177](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/177)、[PR #178](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/178)、[PR #182](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/182)）.
- 修复五槽位胶囊展开后的子按钮在鼠标按住期间位置位移被通用按压样式覆盖导致点击失效的问题（[PR #176](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/176)）.
- 优化三态主题开关轨道视觉，为非激活档位补充浅色/跟随系统/深色状态提示图标.

### 经典顶栏、侧栏双弧额度环与个人用量调色

- 恢复经典顶栏紧凑视觉及原版交互：鼠标悬停第一个「额度圆环」可显示八项指标快捷列表，开启独立设置的「顶栏径向展开」后点击第二个「上下文圆环」可向下展开 180° 扇形快捷菜单，并与底栏径向开关及五槽位胶囊样式保持相互独立.
- 在左侧栏底部账号区新增精简套餐徽章与 5 小时 / 每周双弧配额圆环，支持上下弧独立悬停切换提示、点击打开详情卡并直达额度看板，悬停与跨弧移动仅读取当前缓存快照，不触发额外额度请求（[PR #180](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/180)）.
- 在个人用量主页的「色阶自定义」入口恢复五档热力图调色抽屉（紫、黄、绿、蓝、红五套预设、五档逐格独立选色、图例点击直选、单档/五档恢复以及「少／多」两端自动插值），并使图例与热力格共用同一最终色阶.

### 多客户端隔离、远程 SSH 与 CLI 兼容修复

- 修复多客户端同时运行时，额度查询可能连到另一客户端服务、导致刷新失败的问题（已通过同账号双开实机命中各自实例，以及双模拟服务跨账号隔离测试验证）.
- 修复远程 SSH 窗口初始化时本地端口恢复逻辑误判已存活或远端会话 URL，导致 Connect over SSH 连接受阻的问题（[PR #174](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/174)）.
- 修复 CLI 伴随安装器在非 Windows 平台改写原生可执行文件并损坏备份的问题，增加原生二进制识别保护（[Issue #144](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/144)）.

感谢 [@zhao33079-zhao](https://github.com/zhao33079-zhao)、[@Leo-John233](https://github.com/Leo-John233)、[@JacyWang1128](https://github.com/JacyWang1128)、[@Boyi-Yu](https://github.com/Boyi-Yu)、[@feizaodemon](https://github.com/feizaodemon)、[@lautumn1990](https://github.com/lautumn1990)、[@mbzmr](https://github.com/mbzmr) 和 [@wyl2607](https://github.com/wyl2607) 提供的 PR 修复与问题定位.

Antigravity 界面汉化基于 Antigravity-Chinese-Localization. 感谢 aabbWei 与 antigravity-cn-community 贡献者.

</details>

<details id="v096-en">
<summary><b>English</b></summary>

### 5-Slot Capsule & Layout Improvements

- Added an independent "Capsule Metric Font Size" setting (8–14 px, default 10 px) with live preview and reset-to-default in Settings, rendering tok/s and TTFT directly in pixels without sub-pixel scaling while preserving the stacked icon-above-value layout and keeping footer font settings separate ([#181](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/181)).
- Fixed left-edge clipping of the green status indicator and "Ready" label in narrow windows when "Large" footer font scaling is active by allowing natural wrapping and safe flex alignment ([#171](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/171)).
- Fixed topbar anchor placement and button alignment in split panes as well as after opening/sending/closing Side Ask, with a fallback anchor left of the native header action buttons when "Open IDE" is absent and accurate right-side Window Controls Overlay clearance ([PR #169](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/169), [PR #177](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/177), [PR #178](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/178), [PR #182](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/182)).
- Fixed expanded capsule sub-button `:active` press styles overriding `translateX`/`translateY` positioning during pointer hold ([PR #176](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/176)).
- Added subtle inactive-stop icons inside the tri-state theme switch track.

### Classic Topbar, Sidebar Dual-Arc Quota Ring & Profile Heatmap Palette

- Restored the compact Classic Topbar appearance and original interactions: hovering the quota ring opens the 8-item quick metrics menu, and clicking the context ring opens the downward 180-degree radial menu when the independent "Topbar Radial Menu" switch is enabled.
- Added a compact plan tier badge and dual-arc 5h/weekly quota ring to the sidebar account footer with split-arc hover tooltips, a details popover, and direct quota dashboard navigation using cached snapshots only ([PR #180](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/180)).
- Restored the full 5-stop heatmap palette drawer (5 presets, per-stop color picking, legend swatch selection, reset controls, and endpoint interpolation) on the Personal Usage page so legend swatches and heatmap cells share one color source.

### Multi-Client Isolation, Remote SSH & CLI Fixes

- Fixed quota refresh failures caused by a window querying another running Antigravity client's local service instead of its own instance (verified against concurrent same-account live instances and dual mock Language Servers for cross-account isolation).
- Fixed `resolveStaleHubUrlBeforeLoad` intercepting live or remote SSH hub URLs and blocking Connect over SSH ([PR #174](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/174)).
- Added native binary detection in the CLI proxy adapter to avoid overwriting native executables or corrupting backups on non-Windows platforms ([Issue #144](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/144)).

Thanks to [@zhao33079-zhao](https://github.com/zhao33079-zhao), [@Leo-John233](https://github.com/Leo-John233), [@JacyWang1128](https://github.com/JacyWang1128), [@Boyi-Yu](https://github.com/Boyi-Yu), [@feizaodemon](https://github.com/feizaodemon), [@lautumn1990](https://github.com/lautumn1990), [@mbzmr](https://github.com/mbzmr), and [@wyl2607](https://github.com/wyl2607) for their PRs and issue reports.

Antigravity UI localization is based on Antigravity-Chinese-Localization. Thanks to aabbWei and the antigravity-cn-community contributors.

</details>
