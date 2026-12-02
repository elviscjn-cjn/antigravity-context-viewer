# v0.9.4

[English](#v094-english)

### 额度查询与风控防护

- v0.9.4 默认关闭所有由插件直接发起的 Google 接口请求，以降低账号被标记或受限的风险。受影响的功能包括：查询备用账号额度、通过 Google 登录添加账号与下一句预测。默认情况下，备用账号仅展示上次使用时的记录（重置时间已过时显示 `≈ 已重置`）。如确需使用上述功能，可在「设置 → 账号与额度」中开启「允许插件直接请求 Google 接口（有封号风险）」并确认风险提示；也可以先在 Antigravity 客户端登录账号后点击「导入当前账号」，无需开启此开关。
- 新增「自动查询额度」开关与查询间隔设置（可选 15 分钟、30 分钟、60 分钟）。默认自动查询间隔从 60 秒调整为 15 分钟（后台窗口至少 30 分钟），关闭后仅读取本地缓存，手动刷新不受影响，降低高频查询触发平台风控的风险（[#164](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/164)）。
- 恢复当前账号每轮对话前后的实时额度统计（默认开启「每轮额度统计」）。刷新由 Antigravity 客户端自身发起，两次刷新至少间隔 60 秒；暂时拿不到真实读数时先显示估算值，拿到真实读数后自动重算并更新今日用量。
- 修复非当前账号凭据失效或缺少 5 小时额度数据时被误标为周配额且不提示的问题。凭据失效时会在账号列表与自动切号提示中明确提示重新登录，请求头版本号改为实时读取当前已安装的 Antigravity 客户端版本。
- 完善备用账号的已重置判断：无论是否开启插件直接请求 Google 接口，只要记录的重置时间已过或记录时间超过 5 小时 / 7 天对应周期，账号列表均显示 `≈ 已重置`（拉取到新数据时显示最新读数），自动切号评估也会将其视为已重置。

### 速度统计与界面体验

- 修复短耗时请求产生异常偏高生成速度（例如上万 tok/s）的问题。流式时间不足 0.45 秒时自动改用端到端速度并标注「端到端」，超出合理上限（1500 tok/s）时显示 `—` 并从历史平均与速度对比统计中排除（[#166](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/166)）。
- 调整「详细上下文」与「个人用量主页」等整页视图的布局范围，使其落在客户端标题栏下方与侧边栏右侧的主内容区内。打开页面时标题栏保持完整显示，拖动窗口、双击最大化/还原、右上角窗口按钮与页面顶部工具栏均可正常操作；同时修复侧边栏「详细上下文」在浅色主题下选中态发淡的问题。
- 修复左上角深浅色开关选「跟随系统」时颜色未随系统深浅色变化、浅色标题栏下仍显示黑色轨道的问题，系统切换深浅色后开关会立即同步变色。
- 精简会话标签栏「…」菜单，移除重复的「打开详细上下文」项，保留左侧边栏入口。
- 为按钮、下拉菜单、开关与禁用项补充统一的悬停、按压、焦点、加载态与操作结果提示，补全此前点击无响应的开关整行、套餐价格胶囊与口径帮助按钮。
- 降低长会话滚动与流式输出过程中的卡顿与掉帧，减少页面空闲与输出期间插件引发的监听、布局检查与整页样式重算，状态栏指示灯仅在运行中或等待中播放呼吸动画。

## v0.9.4 English

- Disabled direct plugin-to-Google API requests by default to lower account-flagging risk. Backup accounts show their last recorded quota (`≈ Reset` once the reset window passes). Direct calls for backup quota refresh, Google Sign-In account addition, and next-prompt prediction can be opted in under Settings → Accounts & Quota, or accounts can be imported locally via "Import current account".
- Added an "Auto-query quota" toggle with configurable intervals (15 / 30 / 60 minutes), changing the default foreground interval from 60 seconds to 15 minutes (30 minutes in background) while keeping manual refresh unaffected ([#164](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/164)).
- Restored per-turn quota tracking for the active account via the host client with a 60-second minimum gap, and improved backup account credential-expiry prompts and dynamic client version headers.
- Improved expired quota detection for backup accounts regardless of whether direct Google API queries are enabled: once a saved reset time passes or the 5-hour / 7-day window elapses without a saved reset time, the list displays `≈ Reset` (replaced by fresh values when updated) and auto-switch treats the account as reset.
- Fixed abnormal token-per-second spikes on short streaming responses by falling back to end-to-end speed below 0.45s, hiding values above 1500 tok/s as `—`, and excluding outliers from averages and speed comparisons ([#166](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/166)).
- Scoped full-page views (such as Detailed Context and Personal Usage Home) to the main content area below the titlebar and to the right of the sidebar so the titlebar stays visible for window dragging, double-click maximize/restore, and window buttons while keeping the page toolbar clickable; fixed the faded active state of the Detailed Context sidebar item in light theme, removed the duplicate Detailed Context item from the session tab overflow menu, and unified hover/active/focus/loading/toast feedback across interactive controls.
- Fixed the top-left theme switch showing a dark track on a light titlebar when set to Follow System and ensured it updates immediately when the system appearance changes.
- Reduced stutter and frame drops during long-session scrolling and streaming output by lowering idle and streaming DOM observation, layout checks, and full-page style recalculation overhead, and by playing the status dot breathing animation only while running or waiting.

---

# v0.9.3

[English](#english)

### 原生设置与界面交互

- 插件设置以同级独立页接入 Antigravity 2.35.1 原生设置侧栏. 支持单击直达. 页签往返切换恢复与键盘操作.
- 统一原生设置页与面板内的下拉菜单和候选账号滑动开关视觉. 修复深色主题下原生下拉菜单白底白字与卡片裁切问题.
- 修复 Windows 桌面端标题栏空白区无法拖动窗口的问题. 补齐顶栏额度圆环左右键分工与输入框底栏隐藏规则.
- 客户端语言切换的重启确认升级为顶层原生弹窗. 解决设置弹窗打开时确认控件不可操作的问题.

### 多账号与体验改进

- 多账号自动切号监控项收敛为 Gemini 与 Claude / GPT 的 5 小时和周额度四项并按池分组.
- 持久化自动切号成功提示的消费记录. 修复历史切号提示在重启后重复弹出的问题.
- 移出自绘模型选择器并复用 Antigravity 原生模型菜单. 新增下一句预测建议. 默认关闭并可在设置中按需开启.
- 同步主分支代码与安装产物到 0.9.3. 修复直接从默认分支安装时的版本错配问题.

感谢 [@Evander-8](https://github.com/Evander-8). [@zhao33079-zhao](https://github.com/zhao33079-zhao). [@IpiggyI](https://github.com/IpiggyI) 和 [@jzPPP3333](https://github.com/jzPPP3333). 贡献来源和采纳范围见 [Contributors](https://github.com/elviscjn-cjn/antigravity-context-viewer/blob/v0.9.3/CONTRIBUTORS.md).

Antigravity 界面汉化基于 Antigravity-Chinese-Localization. 感谢 aabbWei 与 antigravity-cn-community 贡献者.

## English

- Integrated Context Meter as a peer page in Antigravity 2.35.1 native Settings with single-click navigation, tab switch recovery and keyboard support.
- Unified custom dropdown menus and candidate toggle switches across native Settings and the panel, fixing white-background native select popups and card clipping in dark mode.
- Fixed Windows titlebar drag regions when the title menu bar is present, and upgraded the language-switch restart prompt to a top-layer native dialog.
- Scoped auto-switch targets to Gemini and Claude / GPT 5-hour and weekly quotas, persisted consumed switch notice IDs across cold restarts, removed the custom model picker in favor of the native menu, and added opt-in next-prompt suggestions.
- Synced the default branch with 0.9.3 so repository-based installations match the latest release.
