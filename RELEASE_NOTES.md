# v1.0.7

**简体中文** · [English](#v107-en)

<details open>
<summary><b>简体中文</b></summary>

### 新增功能

- **右栏精简模式与原生概览融合**. 新增精简模式与完整模式双态切换. 支持在原生概览旁或设置页一键切换. 精简模式直接嵌入右侧原生概览自然文档流. 直观展示当前上下文占用 分类明细 MCP 与记忆文件清单 延迟加载项及模型剩余额度. 并保留原生子智能体与已使用技能交互.
- **精简额度耗尽预测与 10 格五档进度条**. 精简面板 5H 与 7D 额度栏升级为 10 格分块进度条并按使用率分为五档色阶. 新增基于当前周期消耗速度的耗尽预测. 预计提前用完时直接在额度条下提示预计剩余时长. 悬停或键盘聚焦显示预计耗尽时刻 重置时刻及提前时长. 正常速度在详情显示预计重置时剩余比例. 零余额显示已耗尽. 切号 额度重置或快照过期时自动清除旧预测.
- **Claude 额度池实时联动与橙色主题**. 切换到 Claude 模型时. 右栏精简面板与顶栏同步切换至 Claude 5H 与 Claude 7D 额度池并采用专属橙色系色阶.
- **自动压缩阈值控制与上下文快速调节**. 精简面板支持自动压缩预设与自定义阈值选择 手动发送 `/compact` 压缩会话 基于历史自动压缩样本的观测线估算 以及折叠式模型上下文长度调节. 原生侧栏插件菜单新增 Context Meter 完整面板入口以便在精简模式下随时呼出完整视图.
- **双模式独立预设编辑**. 设置页新增精简模式与完整模式的模块预设编辑器. 支持按模式分别定制顶栏 状态胶囊 悬浮球 底部状态栏 四视角与侧栏入口的显示组合.
- **个人 Token 用量活动视图升级**. 个人用量页在每天 每周 今年与累计总量四个周期新增 10 套可视化视图样式. 保留默认年度经典热力图并优化月视图切换名称.

### 修复与优化

- **修复个人用量页分账号数据同步与入口问题**. 切至单个账号或来源时模型占比 日统计与来源拆分严格按当前账号隔离. 同步修复精简模式下个人 Token 用量主页无法打开的问题.
- **强化 Ultra 20x 套餐档位识别**. 补齐套餐描述 积分量级与自定义档位配置在多账号列表 侧栏徽章 设置页与个人主页间的跨视图同步.
- **修复侧栏会话筛选归档与折叠异常**. 归档会话自动从状态筛选条计数中剔除. 分组或项目收起时点选状态筛选自动展开对应会话. 清除筛选或关闭筛选条后恢复原折叠态.
- **视觉与交互统一化**. 修复精简模式刷新冷却倒计时卡在 2 秒的问题. 修正底部原生上下文弹窗定位与聚焦输入防干扰. 统一设置侧栏字体样式 付费会员头像圆环 全插件主题滚动条 圆润无衬线字体及分段圆角环形图. 插件总开关禁用时同步卸载全部精简模式组件.

### 致谢

- Antigravity 界面汉化基于 Antigravity-Chinese-Localization. 感谢 aabbWei 与 antigravity-cn-community 贡献者.

</details>

<details id="v107-en">
<summary><b>English</b></summary>

### New Features

- **Compact Right-Pane Mode Integrated with Native Overview**. Added one-click Compact and Full mode switching from the Overview bar or Settings. Compact mode embeds directly into the native Overview flow with categorized context usage, MCP and memory inventories, deferred tools, and remaining quota while keeping native subagent and skill entries interactive.
- **Quota Depletion Forecast and 10-Cell 5-Tier Progress Bars**. Upgraded compact 5H and 7D quota bars to 10-cell segmented bars with 5 usage-based color tiers. Added cycle-pace depletion estimates showing estimated run-out time inline when over pace, hover and keyboard focus details with local depletion and reset times, projected remaining percentage at reset under normal pace, exhausted status at zero balance, and automatic clearing on account switch, reset, or stale snapshots.
- **Live Claude Pool Sync with Orange Theme**. Switching to a Claude model updates the compact right pane and top bar to Claude 5H and Claude 7D with an orange color scale.
- **Auto-Compact Threshold Controls and Context Length Panel**. Added auto-compact preset and custom threshold picker, manual `/compact` trigger, observed compaction threshold estimation, collapsible model context length controls, and a Context Meter Full Panel entry in the native Plugins menu.
- **Independent Presets for Compact and Full Modes**. Added per-mode module preset editing in Settings so Compact and Full modes can maintain separate visibility combinations for top bar, status pill, floating orb, bottom bar, four views, and sidebar entries.
- **Expanded Token Activity Visualizations**. Added 10 new chart styles across Daily, Weekly, Yearly, and Cumulative tabs in the Personal Usage page while keeping the classic yearly heatmap as default.

### Fixes & Polish

- **Fixed Per-Account Sync and Profile Home Access**. Isolated model breakdowns, daily totals, and desktop vs CLI splits by selected account and source, and fixed opening Personal Token Usage while in Compact mode.
- **Improved Ultra 20x Tier Detection**. Unified tier parsing from plan descriptions, credit tiers, and account overrides across the sidebar badge, account list, Settings, and Profile Home.
- **Fixed Sidebar Status Filter Archive and Collapse Handling**. Excluded archived conversations from status filter counts, auto-expanded collapsed groups and projects when filtering, and restored collapse state when clearing or disabling the filter bar.
- **UI Consistency and Lifecycle Fixes**. Fixed compact refresh cooldown sticking at 2s, improved native context popover positioning and input focus preservation, unified native Settings sidebar typography, added paid tier rings on avatars across plugin views, themed plugin scrollbars, upgraded rounded typography and segmented donut charts, and wired Compact mode components into the global plugin disable gate.

</details>
