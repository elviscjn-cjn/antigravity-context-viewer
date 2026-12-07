# v1.0.9

**简体中文** · [English](#v109-en)

<details open>
<summary><b>简体中文</b></summary>

### 新增与优化

- **精简模式顶栏减法、图标化切换与首次引导**. 移除精简模式下顶栏冗余的进度胶囊条. 将右上角「精简 / 完整」切换入口升级为与宿主原生工具栏风格一致的纯 SVG 双态图标按钮并保留 20 种语言悬停提示. 更新后首次进入客户端时弹出指向右上角切换图标的轻量引导卡片. 支持全部 20 种语言且仅展示一次. 点击确认、点击切换图标或按 `Esc` 后永久记住不再重复提示.
- **20 种语言词典全量补齐**. 将精简右栏上下文面板、额度耗尽预测与时间格式化、切换图标提示、首次引导卡片、会话四视角标签、模型速度对比页、订阅方案页与 Token 活动子视图等 575 条新词条全量接入 20 种语言词典. 修复非中英文环境下部分模块意外回退中文以及切换语言后精简面板与侧栏状态未即时重绘的问题.
- **新增左上角明暗主题切换显示开关 #215**. 在设置页「外观与主题」中新增「左上角明暗主题切换」开关并支持设置搜索与 20 语. 关闭后立即隐藏窗口左上角深浅主题快捷切换入口并跨重启记住偏好.

### 问题修复

- **修复 5 项状态与偏好冷重启换端口丢失 #210**. 将每条会话的状态表独立持久化至 `session_status_v1.json` 并将上限提升至 1000 条. 同步将自动监测状态开关、记住的侧栏状态筛选条件、隐藏邮箱隐私开关、额度看板配色模式以及首次引导标记全部接入后端磁盘持久化并无损迁移旧 `localStorage` 数据.
- **修复归档会话状态统计遗漏与筛选未加载提示 #211 & PR #213**. 只读扫描宿主 `annotations/*.pbtxt` 并剥离字符串字面量防标题误判. 将真实手动归档标记叠加至会话摘要索引与全量 `archivedConversationIds`. 侧栏状态筛选器大小写无关剔除归档会话. 顶栏胶囊归档后即时更新侧栏计数. 当匹配会话位于折叠或未加载分组时在筛选横幅补充明确说明.
- **包含 v1.0.8 全部修复**. 延续跨会话自动状态隔离修复 #212 与 Windows 11 窗口化深色模式 DWM 外框同步修复.

### 致谢

- Antigravity 界面汉化基于 Antigravity-Chinese-Localization. 感谢 aabbWei 与 antigravity-cn-community 贡献者.
- 感谢社区贡献者与反馈者 #210 #211 #212 #213 #215.

</details>

<details id="v109-en">
<summary><b>English</b></summary>

### New & Improvements

- **Compact Topbar Cleanup, Icon Mode Switcher & One-Time Onboarding Guide**. Removed the redundant compact-mode topbar usage strip. Replaced the top-right text toggle with a clean dual-state SVG icon button matching the native toolbar with 20-language tooltips. Added a one-time onboarding tip pointing to the top-right icon on first launch after update across all 20 languages, dismissed permanently on confirmation, icon click, or `Esc`.
- **Complete 20-Language Localization Coverage**. Wired all 575 previously missing keys across the compact right pane, quota depletion forecast and time formatters, icon switcher tooltips, onboarding guide, session four-view tabs, model speed comparison, plan redesign page, and token activity subviews into all 20 locales. Fixed non-Chinese locales falling back to Chinese in activity charts and ensured switching languages immediately re-renders the compact pane, mode switcher, and sidebar status controls.
- **Added Top-Left Theme Switcher Visibility Toggle #215**. Added a toggle under Appearance & Theme settings with search and 20-language support to show or hide the top-left Light/Auto/Dark switcher with disk persistence.

### Fixes

- **Fixed 5 Preferences & Session Status Map Lost Across Cold Restarts #210**. Persisted the per-session status map to a dedicated `session_status_v1.json` store with a 1,000-entry cap, and moved auto-status monitoring, remembered sidebar status filter selections, hide-email privacy mode, quota board color mode, and the onboarding guide flag into disk persistence with automatic `localStorage` migration.
- **Fixed Archived Session Status Filtering & Unloaded Match Notice #211 & PR #213**. Added a read-only parser for host `annotations/*.pbtxt` that strips quoted literals before matching top-level `archived:true`, overlays archived flags onto the summaries index and `archivedConversationIds`, excludes archived sessions case-insensitively in sidebar counts, refreshes immediately after pill archive actions, and notes hidden matches in collapsed or unloaded groups.
- **Includes v1.0.8 Fixes**. Carries forward cross-session auto-status isolation #212 and Windows 11 windowed dark-mode DWM border synchronization.

### Credits

- Antigravity UI localization is based on Antigravity-Chinese-Localization. Thanks to aabbWei and antigravity-cn-community contributors.
- Thanks to community contributors and reporters for #210, #211, #212, #213, and #215.

</details>
