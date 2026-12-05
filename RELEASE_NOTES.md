# v1.0.4

**简体中文** · [English](#v104-en)

<details open>
<summary><b>简体中文</b></summary>

### Issue 与核心问题修复

- **Issue #161 免 TUN 关闭后加载模型失败修复**. 修复代理绕过列表中反向规则导致本地 `language_server` 回环请求误进代理、环境变量未将 `socks5h://` 统一转为 Go 内核认可的 `socks5://`，以及原生设置页新填代理端口被旧默认值覆盖三个问题. 新增跨平台系统代理自动检测，在端口未监听时直接提示本机真实代理端口，并补充 Windows 含托盘完全退出重启与 macOS 免改盘 `.app` 启动提醒.
- **Issue #203 汉化误译文档路径与按键提示修复**. 为反斜杠路径如 `xx-admin-ui\apps`、前导斜杠路径如 `/xx-admin-ui/docs/`、拆分 DOM 路径节点以及文件树小写目录名如 `apps` / `docs` 增加防误译保护，保留界面按钮 `Apps` / `Docs` 正常汉化；同时将预测补全按键提示 `Tab` 恢复显示为 `Tab`，不再误译为「制表符」.
- **Issue #202 Windows 后台唤醒休眠 WSL 修复**. 后台统计前先查询当前正在运行的 WSL 发行版，已停止的发行版直接跳过，不再每 45 秒访问未运行发行版的网络路径唤醒休眠 WSL 与 `vmmem`.
- **Issue #194 对话文件链接右键定位增强**. 扩展对话正文、工具输出与行内代码中的本地文件路径识别，右键可直接在资源管理器或 Finder 中打开所在位置，同时保留围栏代码块原生右键菜单.
- **Issue #189 macOS 窗口遮罩释放加固**. 加固常驻内嵌浏览视图在隐藏、切页或失焦时的遮罩与拖拽层释放逻辑并校验视口边界，避免透明捕获层残留拦截点击与快捷键.
- **延续已合入修复**. 包含此前已合入的 **Issue #201** 账号探测补存刷新凭据与切号前置诊断、**Issue #193** 百 MB 超大账本流式读写防内存溢出，以及 **Issue #144**、**Issue #119** 相关问题修复.

### 显示细节与交互优化

- **思考与生成期间全界面透明毛玻璃（深浅双模式）**. 思考与流式生成极光期间，除输入框外，左侧栏新建会话按钮、当前选定会话行、悬停会话行、左上角深浅切换三态滑钮、标题栏会话状态胶囊、左侧栏状态筛选胶囊、右上角主胶囊与打开 IDE / 切换侧面板按钮、对话区用户消息气泡及右下角悬浮计时圆球均自动切换为透明毛玻璃材质，极光退场后无损还原.
- **左侧栏会话行与图标精细打磨**. 移除已置顶会话行图钉背后的实心黑灰渐变遮罩，时间标签自动左移与图钉清爽并排；指针悬停其他会话行时整行亮起毛玻璃高亮，时间标签平滑让位，完整保留图钉、归档与更多三个点正常显示与点击，鼠标移开零粘连残留；优化侧栏状态筛选胶囊与「进行中」旋转圆弧的合成层与相位对齐，消除思考期图标频闪.
- **输入框深浅模式质感区分**. 深色模式输入框保持原生实体质感不透明化；浅色模式输入框主体在动态背景激活期间应用轻度微毛玻璃通透质感，且不改动输入框边框.
- **打开设置时保持动态背景开关**. 在外观 -> 动态光学背景新增默认开启的「打开设置时保持动态背景」开关，等待思考时打开设置页背景动画继续流动不中断，不喜欢常驻可随时一键关闭.
- **当前会话状态自动化监测与清除状态**. 生成或思考开始自动切为「进行中」，顺利完成自动更新为「待确认」，中止、失败或等待审批确认时自动监测为「已暂停」；下拉菜单新增「自动监测状态」开关与「清除状态」按钮，无需再通过归档移除状态，未设或清除状态后不再强行显示「草稿」，同一轮内手动修改或清除状态不会被自动覆写，新一轮生成自动重新接管.

### 支持平台与致谢

- 支持 macOS / Windows / Linux 全平台使用.
- Antigravity 界面汉化基于 Antigravity-Chinese-Localization. 感谢 aabbWei 与 antigravity-cn-community 贡献者.

</details>

<details id="v104-en">
<summary><b>English</b></summary>

### Issue Fixes

- **Issue #161 No-TUN Proxy Model-Load Fixes**. Fixed inverted loopback bypass rules that routed local `language_server` RPC traffic into the proxy, normalized `socks5h://` to `socks5://` in runtime environment variables for Go `language_server`, and fixed native settings proxy URL input precedence so newly entered ports are not overwritten by stale defaults. Added cross-platform system proxy detection plus clearer Windows full-quit restart and macOS `.app` launcher guidance.
- **Issue #203 Path Localization & Tab Key Guard**. Protected Windows backslash paths such as `xx-admin-ui\apps`, leading-slash POSIX paths such as `/xx-admin-ui/docs/`, split-DOM path fragments, and standalone lowercase directory names (`apps`, `docs`) while keeping Title Case UI buttons (`Apps`, `Docs`) translated, and restored the prediction key hint so `Tab` stays `Tab` instead of translating to `制表符`.
- **Issue #202 Prevent Waking Stopped WSL Distros**. Queried `wsl.exe --list --running --quiet` before background scans so stopped WSL distros and `vmmem` are never woken every 45 seconds.
- **Issue #194 Conversation File-Link Context Menu**. Expanded Markdown, tool-step, and inline `<code>` local path matching so right-clicking opens the item in File Explorer or Finder while preserving native fenced `<pre>` context menus.
- **Issue #189 macOS Overlay Release Hardening**. Hardened pinned embedded view overlay and drag-shield cleanup with viewport bounds checks on hide, tab switch, and blur so transparent catcher layers do not block clicks or shortcuts.
- **Included Mainline Fixes**. Includes mainline **Issue #201** credential hydration and preflight diagnostics, **Issue #193** streaming large pricing ledger I/O, and the fixes for **Issue #144** and **Issue #119**.

### Visual Polish & Interaction Improvements

- **Full-Interface Frosted Glass During Thinking & Generation (Dark & Light)**. Applied translucent frosted glass across the New Chat button, active and hovered sidebar rows, top-left theme tri-switch, header session status pill, sidebar status filter chips, top-right morph capsule, Open IDE and side-panel toggle buttons, user message bubbles, and floating radial orb while cleanly restoring on exit.
- **Sidebar Row & Icon Polish**. Removed solid dark gradient patches behind pinned row icons and shifted trailing timestamps cleanly to the left of the pin; hovering other rows highlights the row in frosted glass while keeping pin, archive, and more buttons visible and clickable with zero sticky hover state; isolated sidebar status icons and phase-locked the spinning in-progress arc to eliminate flicker during thinking.
- **Theme-Aware Composer Surface**. Kept the Dark-mode composer solid while giving the Light-mode composer body subtle frosted translucency without altering borders.
- **Keep Dynamic Background in Settings Toggle**. Added a default-on toggle under Appearance -> Dynamic Optical Background so thinking and generation animations keep running smoothly behind Settings and can be turned off anytime.
- **Auto Session Status & Clear Status**. Automatically sets the active session to In Progress while generating/thinking, Pending Review upon completion, and Paused on interruption or approval prompts, with an in-menu Auto Status toggle and explicit Clear Status action so users no longer need to archive a conversation to remove its status.

### Platforms & Credits

- Supports macOS, Windows, and Linux.
- Chinese UI localization builds on Antigravity-Chinese-Localization. Thanks to aabbWei and the antigravity-cn-community contributors.

</details>
