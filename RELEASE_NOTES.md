# v1.0.11

**简体中文** · [English](#v1011-en)

<details open>
<summary><b>简体中文</b></summary>

### 问题修复与体验优化

- **修复 Remote SSH 远程模式下账号与额度无法识别的问题**. 针对 Antigravity 2.38 远程窗口会话隔离策略拦截本地回环请求导致的 `Failed to fetch` 与账号空态，免改盘监视模式新增本地调试通道转发与同源状态查询，直接穿透远程会话安全限制并识别当前远程账号与额度. 同步补全桌面端改盘模式在远程窗口中的账号概览、刷新、导入与并发窗口隔离链路.
- **重构侧栏会话状态唯一互斥、自动清理与独立筛选面板**. 统一每个会话仅保留唯一状态，切换状态时自动取消先前状态，不再出现同一会话同时存在于两个状态列表中的情况. 改用外置筛选条与独立筛选结果面板并在虚拟列表外安全直达对应会话，消除切换状态筛选后点击会话导致客户端黑屏的问题，同时保留筛选结果行右键菜单. 重写自动状态判断逻辑，仅在会话确实正在思考或回答时自动标记进行中，任务结束、停止或离开后自动清除状态，消除已完成短回复高频闪烁与任务完成后状态滞留，同时完整保留用户手动选定的状态与老版本升级后的既有手动标记.
- **修复新会话开关左侧栏时画布边缘黑边与细缝**. 改为同帧对齐画布边界、过渡期逐帧追随并在高缩放屏幕下自动吸附边缘，同步补全页面隐藏停帧与底板主题色兜底.

### 致谢

- Antigravity 界面汉化基于 Antigravity-Chinese-Localization. 感谢 aabbWei 与 antigravity-cn-community 贡献者.
- 感谢社区反馈者 @xiaohaocn 与 @Sunny5250.

</details>

<details id="v1011-en">
<summary><b>English</b></summary>

### Fixes & Improvements

- **Fixed Account & Quota Detection in Remote SSH Windows**. Added a local DevTools bridge transport and same-origin user status lookup for no-patch watch mode so Remote SSH windows hardened by Antigravity 2.38 bypass blocked loopback HTTP fetches instead of failing with `Failed to fetch` and showing an empty account list. Completed remote session authentication forwarding, same-origin fallback, and multi-window isolation across desktop patched mode account overview and refresh flows.
- **Rebuilt Sidebar Session Status Exclusivity, Auto-Cleanup & Standalone Filter Panel**. Enforced a single active status per conversation so switching status immediately clears any prior state and never leaves a conversation listed under two filters. Replaced virtual-list DOM mutations with an external filter bar and standalone filter results panel with context menu support and safe router navigation, preventing client black screens when switching filters and opening sessions. Reworked auto-status tracking to mark conversations in progress only while actively thinking or responding, automatically clear finished or idle auto states, eliminate rapid blinking on short completed replies, and preserve manual selections including legacy upgraded records.
- **Fixed Dark Edge Gap When Toggling the Left Sidebar in New Conversations**. Synchronized dynamic background bounds in the same frame, added transition frame chasing and high-DPI edge snapping, and ensured rendering pauses cleanly when the window is hidden.

### Credits

- Antigravity UI localization is based on Antigravity-Chinese-Localization. Thanks to aabbWei and antigravity-cn-community contributors.
- Thanks to community reporters @xiaohaocn and @Sunny5250.

</details>
