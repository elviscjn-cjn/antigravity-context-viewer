# v1.0.2

**简体中文** · [English](#v102-en)

<details open>
<summary><b>简体中文</b></summary>

### 会话动态背景、气泡表现与四视图入口

- 重构会话动态背景渲染链路，WebGL 底色自动采样宿主真实背景色，让动态渐变从会话顶部连续覆盖到底部输入框与状态行背后，并隐藏中间 48px 滚动渐隐暗带，消除横贯黑带与上下分层.
- 区分用户消息外层行与原生圆角气泡，仅保留右侧原生圆角气泡并消除整行宽暗底，同时保留底部输入框原生圆角、聚焦轮廓与流光表现.
- 收紧动态背景触发策略为「新会话首次发言播放一次」，对话结束或首轮中止后释放画布并恢复宿主原生底色，第二次发言、历史会话、切深浅主题与开关侧栏不再额外重复触发.
- 将主会话左上角的四视图入口（对话 / 时间线 / 上下文 / Swarm）收紧为按内容宽度排列的一组，去掉通栏底色、边线、阴影与拦截层，并以根属性 CSS 规则锁定顶部留白，确保首条消息完整可见，在浅色主题、窄窗与右栏展开态下均正常切换.
- 合并深色模式下聊天输入框收窄外晕改动，同步设置页实时预览效果与简化光效样式名（彗星 / 包围 / 呼吸），并兼容本地亮度、锐利度与色板扩展 ([PR #200](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/200)).

### 模型分档横评与个人主页套餐设置

- 升级模型横向比较页为本机实测口径，支持按思考/推理档位分组对比、可拖拽双把手时间滑条与预设区间切换，保留完整去重键与缺失速度统计桶，使页面统计与本地账本口径保持一致.
- 将个人用量主页中的「套餐设置」拆分为独立子页，修复 3D 国家/地区与币种滚轮筛选点击及拖出防误关问题，补齐按账号范围切换个人主页的账本匹配逻辑，并以 Google 彩色头像圆环区分付费与 Free 账号.
- 统一左下侧栏、账号设置页右上角、账号列表行与个人用量主页四处的金属套餐铁牌样式，严格执行深色主题白字、浅色主题黑字并随主题即时刷新，同时增加邮箱冲突校验避免切号前后跨账号串档.

### 设置、会话操作与账号体验

- 新增跨项目个人回复指令编辑器并接入原生 General 设置页，支持多项目复用、取消保留原文、清空仅移除专用规则文件、冲突保留草稿、切换界面语言保留草稿与选区，并适配 20 种面板语言与插件启停门禁 ([PR #199](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/199)).
- 针对自动识别账号切出后缺少 `refreshToken` 导致无法快捷切回的问题，新增同源凭据补存、切出前拦截确认、快捷切号菜单「未备份凭据」「缺少授权」标识与行内「立即重新授权」入口，并写入不含任何令牌的脱敏诊断日志 `oauth_diagnostics.jsonl` ([Issue #201](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/201)).
- 新增侧栏会话状态图标与筛选条、快捷置顶图钉、会话导出（Markdown / 自包含 HTML）、右侧辅助栏会话详情与右键文件定位菜单，以及实时行内打字预测引擎与光束配色重命名.
- 新增多目标自动切号策略、防回滚版本守卫、重启控制与原生 Plugins 列表受管注册及统一启停门禁；更新 `AGY-Context` 原生插件列表图标为原版 512px 浅色 PNG，并修复打包脚本误对 PNG 二进制执行行尾文本转换导致压缩包内图标损坏的问题.
- 全量更新 20 种语言 README 介绍文档与动态演示素材，并补充 Windows 免改盘挂载验证边界说明.

### 验证范围与已知边界

- **Windows 实测**：本版全部功能、界面微调、全量自动化测试、6 平台离线打包与本机 D 盘日用客户端实装均在 Windows 11（Antigravity `2.38.0`）上完成实机与隔离验证；其中 PR #199 跨项目写入与 Issue #201 切号/缺授权场景在隔离目录与测试凭据下完成，未触碰本机日常登录态.
- **macOS 真机验收**：macOS（Apple Silicon / Intel）真机安装、签名与免改盘 `watch` 体验验收将在本次正式版发布后基于公开 Release 资产独立进行，不作为本版发版前置.

### 贡献者致谢

- 感谢 [@NUTTCHGROUP](https://github.com/NUTTCHGROUP)（Git 署名 `GigabyteZhang`）提交跨项目个人回复指令编辑器与深色输入框收窄外晕 ([PR #199](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/199) · [PR #200](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/200)).
- 感谢 [@larva2333](https://github.com/larva2333) 定位自动识别账号切走后缺失 `refreshToken` 导致快捷切号报错与缺少诊断日志的问题 ([Issue #201](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/201)).
- Antigravity 界面汉化基于 Antigravity-Chinese-Localization. 感谢 aabbWei 与 antigravity-cn-community 贡献者.

</details>

<details id="v102-en">
<summary><b>English</b></summary>

### Session Dynamic Background, Native Bubbles & Four-Views Bar

- Rebuilt the session dynamic background pipeline to sample the host's actual canvas background color in WebGL, extend the gradient continuously from the top of the conversation through the composer and bottom status strip, and hide the 48px scroll fade mask to eliminate horizontal dark bands and layering seams.
- Separated the outer user-message row from the native rounded user bubble so only the right-aligned native bubble remains visible without a full-row dark box, while preserving composer rounding, focus rings, and glow rendering.
- Restricted dynamic background playback to once per new conversation's first turn, releasing the canvas and restoring the host background once the turn completes or aborts without re-triggering on follow-up turns, historical sessions, theme switches, or sidebar toggles.
- Compacted the top-left four-views bar (Chat / Timeline / Context / Swarm) to content width without full-width bars, borders, shadows, or hit overlays, and locked a 36px top viewport inset via CSS so the first message stays unobscured across dark/light themes, narrow windows, and expanded auxiliary panes.
- Integrated tightened dark-mode composer outer halo styling with synchronized settings preview and simplified style labels while preserving local brightness, sharpness, and color palette controls ([PR #200](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/200)).

### Tiered Model Speed Comparison & Profile Plan Settings

- Upgraded the Model Comparison view to local measured statistics with grouped reasoning-tier selection, a dual-handle date range slider, and consistent deduplication/missing-speed buckets matching the local ledger.
- Moved Plan Settings into a dedicated subtab in Profile Home, fixed 3D region/currency wheel filtering and drag-out dismissal, resolved account-scoped ledger selection when switching accounts, and distinguished paid vs. Free accounts with the Google color avatar ring.
- Unified metallic tier badges across the bottom-left sidebar, Accounts Settings header, account rows, and Profile Home with white text in dark theme and dark text in light theme, plus cross-account email conflict guards to prevent stale tier bleed during account switches.

### Settings, Session Actions & Account Workflows

- Added the cross-project Personal Reply Instructions editor in General Settings with 20-language localization, plugin-gate cleanup, safe cancel/clear semantics, and draft/selection preservation across conflicts and language switches ([PR #199](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/199)).
- Addressed unrecoverable quick-switches for auto-detected accounts missing a backed-up `refreshToken` by hydrating matching credentials, guarding unrecoverable switches with confirmation, showing Missing Auth / Unbacked Credential badges with inline re-authorization buttons in the quick-switch menu, and writing token-free sanitized diagnostics to `oauth_diagnostics.jsonl` ([Issue #201](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/201)).
- Added sidebar session status icons and filter bar, quick-pin action, Markdown/self-contained HTML session export, right-pane session details, context-menu file reveal, and an inline typing predictor engine with renamed beam palettes.
- Added multi-target auto-switch policies, anti-rollback version guards, restart controls, managed native Plugins registration with unified enable/disable gating, the updated 512px light `AGY-Context` plugin icon, and a fix in `scripts/package-release.js` preventing binary PNG assets from being corrupted by UTF-8 line-ending conversion.
- Refreshed README documentation across 20 languages with animated WebP previews and documented Windows live-only mount verification boundaries.

### Verification Scope

- **Windows**: Full test suite, UI polish verification, 6-platform local packaging, and daily client installation were verified on Windows 11 (Antigravity `2.38.0`). PR #199 cross-project writes and Issue #201 account-switch / missing-credential flows were verified in isolated storage without touching live OAuth sessions.
- **macOS**: Physical macOS (Apple Silicon / Intel) verification against the published GitHub Release archives will run immediately after release publication.

### Contributors

- Thanks to [@NUTTCHGROUP](https://github.com/NUTTCHGROUP) (Git author `GigabyteZhang`) for cross-project personal reply instructions and dark-mode composer halo refinement ([PR #199](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/199) · [PR #200](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/200)).
- Thanks to [@larva2333](https://github.com/larva2333) for reporting and diagnosing the auto-detected account quick-switch credential gap ([Issue #201](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/201)).
- Antigravity UI localization is based on Antigravity-Chinese-Localization. Thanks to aabbWei and the antigravity-cn-community contributors.

</details>
