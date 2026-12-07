# v1.0.8

**简体中文** · [English](#v108-en)

<details open>
<summary><b>简体中文</b></summary>

### 修复与优化

- **修复跨会话自动状态串态问题 #212**. 补齐 `syncSessionStatusPill` 快速路径路由与胶囊绑定会话一致性校验. 切回首页时立即卸载状态胶囊并保留运行中会话状态. 新增统一 DOM 归属校验与 400ms 路由切换过渡保护. 防止切页瞬间拿未卸载旧 DOM 误写新会话. 收窄审批暂停按钮探测范围至当前聚焦窗格. 后台会话完成信号不再被前台审批按钮污染也不再劫持前台顶栏状态胶囊. 同屏切换快照恢复时自动清洗过期 `lastSpeedEval` 实时阶段. 侧栏右键手动修改或清除状态同步锁定手动状态标记.
- **修复 Windows 11 窗口化客户端左、右、下白框**. 当 Windows 系统为浅色主题而 Antigravity 为深色主题时. 自动同步 `nativeTheme.themeSource` 与窗口底层背景色. 并通过原生辅助程序调用 `DwmSetWindowAttribute` 同步 `DWMWA_USE_IMMERSIVE_DARK_MODE`、`DWMWA_BORDER_COLOR` 与 `DWMWA_CAPTION_COLOR`. 深色模式下消除左、右、下亮银白边框. 浅色模式下恢复系统默认边框. 完整保留 Windows 11 原生圆角、阴影、拖边缩放与贴边分屏.

### 致谢

- Antigravity 界面汉化基于 Antigravity-Chinese-Localization. 感谢 aabbWei 与 antigravity-cn-community 贡献者.

</details>

<details id="v108-en">
<summary><b>English</b></summary>

### Fixes & Polish

- **Fixed Cross-Session Auto-Status Corruption #212**. Hardened the `syncSessionStatusPill` fast path to verify active conversation view, route alignment, and bound pill session ID before reuse. Unmounted the status pill immediately on Home navigation without marking running sessions as `in_review`. Added unified DOM ownership checks with a 400ms route-switch settle window to prevent stale DOM from writing to newly opened sessions. Scoped pause/approval button detection to the focused pane, stopped background completion signals from being polluted by foreground approval buttons or hijacking the foreground pill, sanitized stale live phases in restored `lastSpeedEval` snapshots, and synced `manualLock` for sidebar context-menu status edits.
- **Fixed Windows 11 Windowed Left, Right, and Bottom White Border**. When Windows uses Light mode while Antigravity uses Dark mode, synced `nativeTheme.themeSource` and window surface color and applied Windows 11 `DwmSetWindowAttribute` (`DWMWA_USE_IMMERSIVE_DARK_MODE`, `DWMWA_BORDER_COLOR`, and `DWMWA_CAPTION_COLOR`) via the compiled Windows helper. Eliminated the light border on left, right, and bottom edges in Dark mode while restoring default framing in Light mode and preserving native rounded corners, shadows, edge resizing, and snapping.

</details>
