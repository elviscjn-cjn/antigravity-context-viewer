# v1.0.5

**简体中文** · [English](#v105-en)

<details open>
<summary><b>简体中文</b></summary>

### Issue 与 PR 修复

- **合并 PR #205 修复 Issue #204 与 Issue #110**. 感谢 @XiangYu-BD 贡献. 将 `language_server` 写锁探测限定仅在 Windows 执行，避免 macOS 以 `r+` 模式打开官方签名二进制刷新 `ctime` 导致签名缓存失效与进程被系统终止.
- **修复 Issue #206 切号与刷新额度 15000ms 超时**. 接入统一代理链，未开启免 TUN 时自动继承系统代理与环境变量代理，遇到未监听的失效端口安全回退直连，同时补齐代理环境下的账号头像拉取.
- **修复 Issue #207 流式生成期间底部输入框偶发错位或悬浮遮挡**. 加固动态背景舞台与预测提示定位逻辑，不覆写宿主原有非 `static` 定位，禁止底栏挂入脱离文档流或消息滚动区容器，并消除滚动区顶部内边距重复叠加.
- **修复浅色主题动态背景下输入框外层方框**. 区分输入框外层容器与圆角卡片，保持外层直角容器透明，仅对圆角输入框本体应用轻透质感.
- **修复账号与额度页筛选、翻页与卡片模式失效**. 修复多账号跨页刷新时第 2 页无 DOM 触发列表锁定的问题，恢复 Pro / Ultra 筛选、分页翻页与卡片视图切换，并统一套餐徽章识别口径.
- **修复打开设置弹窗时顶栏状态与分享隐藏**. 取消打开设置弹窗对顶栏会话状态胶囊与分享按钮的隐藏条件，打开与退出设置全程保持常驻显示.

### 新增功能

- **原生会话分享与多格式导出**. 采纳留言板 #161 中 @liujunchao-nju 提出的三条导出建议. 支持 PDF 导出、内置带插件标识的排版模板、在对话界面直接放置快捷导出入口，本版已全部落地. 感谢 @liujunchao-nju 的细心建议与排版参考.
  - **显眼快捷入口**. 无需再反复进入设置或右键侧栏，在活动会话中提供原生分享按钮，同时在每轮助手回复底部工具栏内置快捷分享图标，点击中间轮次可自动预选截至该轮导出.
  - **PDF 导出与内置排版模板**. 弹窗实时跟随客户端强调色与深浅双主题，提供 **PDF 文档 `.pdf`**、**Markdown `.md`** 与 **单文件 HTML `.html`** 三种格式与适用场景建议，内置包含 `Antigravity Context Viewer` 插件标识与页脚落款的出版级排版模板并支持自由开关，支持自定义角色称呼、9–14pt 字号调节、一键复制 Markdown 与保存后直接打开所在文件夹. 桌面改盘模式支持离屏生成矢量 PDF 落盘，macOS 免改盘模式提供排版打印视图一键另存为 PDF，并同步补全 20 种面板语言.
- **分享按钮 4 位置预设与文字显示开关**. 可在 **设置 -> 上下文视图 -> 会话 -> 导出当前会话** 下方自由定制分享按钮的外观与停靠位置.
  - **4 个停靠位置**. 支持 **右上角** 默认紧贴顶栏 `⋮` 按钮左侧、**左上角** 紧贴顶栏状态胶囊右侧、**右下角** 紧贴会话主区右下角并自动避让可见悬浮球、**左下角** 紧贴会话主区左下角.
  - **纯图标 / 显示文字可选**. 默认关闭「分享按钮显示文字」仅展示简洁分享图标节省界面空间，开启该开关后在右上角、左上角、右下角与左下角 4 个位置均可同时显示图标与「分享」文字.
- **账号与额度页进度条 Token 用量预估**. 在每条 5h 与 7d 额度进度条下方新增剩余与满额预估 Token 标注，结合实时池容与历史消耗比例动态推算当前可用额度.

### 支持平台与致谢

- 支持 macOS / Windows / Linux 全平台使用.
- 感谢 @XiangYu-BD 提交 PR #205 与反馈 Issue #204，感谢 @liujunchao-nju 在留言板 #161 提出 PDF 导出、内置排版模板与对话快捷入口建议，感谢 @test00000012035 与 @43823845 分别反馈 Issue #206 与 #207.
- Antigravity 界面汉化基于 Antigravity-Chinese-Localization. 感谢 aabbWei 与 antigravity-cn-community 贡献者.

</details>

<details id="v105-en">
<summary><b>English</b></summary>

### Issue & PR Fixes

- **Merged PR #205 fixing Issue #204 and Issue #110**. Thanks to @XiangYu-BD. Restricted the `language_server` write-lock probe to Windows only so macOS no longer opens the signed binary in `r+` mode, preventing code-signature cache invalidation and `SIGKILL` crashes on Apple Silicon.
- **Fixed Issue #206 account refresh and switch 15000ms timeout**. Unified proxy resolution so non-No-TUN users automatically inherit system and environment proxies with safe direct fallback on dead ports, and routed avatar fetches through the same proxy chain.
- **Fixed Issue #207 bottom composer misplacement during streaming**. Hardened dynamic background and typing-prediction positioning guards so host non-`static` layouts are never overwritten, prevented invalid out-of-flow composer mounts, and made scroll container top insets idempotent.
- **Fixed Light-theme composer outer box**. Kept the outer rectangular composer wrapper transparent under Light dynamic backgrounds while preserving subtle frosted glass on the rounded composer card.
- **Fixed Accounts & Quota filter, pagination, and card view lockups**. Resolved stale refresh-motion locks across pages so Pro / Ultra filtering, multi-page navigation, and card mode work reliably with consistent tier badge detection.
- **Kept header Status and Share persistent while Settings is open**. Stopped hiding the header status pill and share button when the Settings modal opens so both stay visible without flicker.

### New Features

- **Native Conversation Share & Multi-Format Export**. Implemented all three export suggestions from @liujunchao-nju in discussion #161: native PDF export, a built-in formatted template with plugin attribution, and direct in-conversation quick export triggers. Thanks to @liujunchao-nju for the detailed feedback and layout reference.
  - **Direct In-Chat Access**. No longer hidden behind settings or sidebar right-click menus: added a native share button in active conversations plus per-turn share icons in each assistant response toolbar with automatic turn-range prefill when triggered from an earlier turn.
  - **PDF Export & Built-In Branded Template**. The export dialog follows the host accent color and light/dark themes, presenting **PDF `.pdf`**, **Markdown `.md`**, and **Standalone HTML `.html`** format recommendations, an optional `Antigravity Context Viewer` header badge and footer template toggle, custom role labels, 9–14pt typography sizing, one-click Copy Markdown, and Show in Folder after save. Desktop mode renders native vector PDFs offscreen, macOS no-patch mode provides a print-ready view to save as PDF, and all 20 panel locales are updated.
- **Share Button 4-Position Presets & Label Toggle**. Customize placement and label display under **Settings -> Context Viewer -> Session** right below **Export current conversation**.
  - **4 dock positions**. Choose **Top right** docked next to the native `⋮` button by default, **Top left** next to the header status pill, **Bottom right** anchored to the lower-right corner of the conversation with automatic floating orb avoidance, or **Bottom left** anchored to the lower-left corner.
  - **Icon-only or icon with label**. **Show share button label** defaults to off for a compact icon-only button, and turning it on displays the Share text label across all four positions.
- **Estimated Token Capacity on Accounts & Quota Bars**. Added remaining and full-pool token estimates beneath each 5h and 7d quota progress bar based on live pool capacity and historical usage ratios.

### Platforms & Credits

- Supports macOS, Windows, and Linux.
- Thanks to @XiangYu-BD for PR #205 and Issue #204, @liujunchao-nju for the discussion #161 PDF export, built-in template, and quick-entry suggestions, and @test00000012035 and @43823845 for reporting Issues #206 and #207.
- Chinese UI localization builds on Antigravity-Chinese-Localization. Thanks to aabbWei and the antigravity-cn-community contributors.

</details>
