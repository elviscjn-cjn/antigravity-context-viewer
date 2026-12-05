# v1.0.3

**简体中文** · [English](#v103-en)

<details open>
<summary><b>简体中文</b></summary>

### 深浅色开场点阵与全窗口思考极光

- 新增深浅色开场点阵动画并自动融入当前主题底色. 触发方式支持仅冷启动或冷启动加每次新建会话. 切换历史会话、切换设置页与返回不补播.
- 新增全窗口沉浸思考极光. 背景挂载范围可在仅对话主画布与全窗口沉浸穿透间切换，思考期间动态背景覆盖顶栏、输入区、消息区与已展开的左右侧栏并保持文字按钮清晰. 思考动画支持仅每个会话首次思考或每次思考两种模式，提供三种持续时间预设，思考结束、中止或切走切回后自动恢复原生界面并停帧.
- 修复输入框上方残留黑带与新建空会话闪黑问题.

### 打字预测柔光、实时预览卡与模型横向比较

- 重构打字预测字柔光与 1px 平行细光线，增强浅色主题下的 Google 四色光雾与细光线辨识度，并修复切到全屏设置页或插件页时的流光穿模.
- 动态背景与打字预测光束设置页新增吸顶实时预览卡，支持深浅色与参数即时预览，同时对齐浅色模式下的预览卡外框表面变量与文字对比度.
- 优化模型横向比较页双把手时间滑块与预设切换手感，清理鼠标点击后的多余焦点框，将 14 视角深入分析实验室移至顶部并修正无本机实测记录时的空态说明文案.

### macOS 兼容性、免 TUN 与切号稳定性修复

- 修复渲染层 7 处调用未定义 `callLiveHttpRoute` 改为统一走 `postLiveHttpEndpoint` 并对齐 `live-host.js` 路由白名单，恢复免改盘模式下的浅色宿主主题同步、Markdown 与 HTML 会话导出、Finder 文件定位及宿主守护状态查询.
- 修复 `--force-mac-asar` 安装与还原在 `app.asar.lock` 尚未释放前执行封签导致 `codesign` 校验失败的问题，将互斥锁与临时文件移至 `.app` Bundle 外部状态目录.
- 修复免改盘切号在 `live-host` 同进程下触发 120 秒假回滚、账号列表把待重启目标误标为当前，以及待手动重启弹窗显示绿色已核实标题的问题. 兼容 macOS 2.38.0 无 `User/` 子目录的 `state.vscdb` 多路径探测与清晰跳过诊断.
- 恢复 macOS 免 TUN 实时开关反馈与 `proxy:launcher` 生成的 `Antigravity (No-TUN).app` 启动应用，补回 Dock 可固定一键启动器命令 `launcher:install` / `launcher:status` / `launcher:remove` / `launcher:run`，补齐 `autostart` 的 `launchd bootout` 等待卸载与 `Bootstrap failed: 5 (EIO)` 自动重试.
- 补充 `watch --persistent` 遇到无 CDP 客户端启动时的提示与 macOS 启动引导，LaunchAgent 与启动器脚本自动兜底 `~/.local/bin/node` 与 `node22`. 修复侧边栏上下文汇总按钮重复渲染及 `install-cli` 在 macOS/Linux 的终端提示文案.

### 主线集成与贡献者致谢

- 保留并同步 `origin/main` 已合入的 PR #199 跨项目个人回复指令编辑器、PR #200 深色输入框收窄外晕以及 20 语 README 宣传素材链接更新.
- 感谢 [@NUTTCHGROUP](https://github.com/NUTTCHGROUP)（Git 署名 `GigabyteZhang`）提交 [PR #199](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/199) 与 [PR #200](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/200).
- Antigravity 界面汉化基于 Antigravity-Chinese-Localization. 感谢 aabbWei 与 antigravity-cn-community 贡献者.

### 验证范围

- **Windows 实测**. 开场点阵、全窗口思考极光、输入框黑带修复、打字预测柔光与平行细光线、模型横向比较、20 语词典检查、全量测试与 6 平台本机打包均在 Windows 11（Antigravity `2.38.0`）上实装验证.
- **macOS 实测与发布后复验**. 全部 macOS 修复项已在 macOS 27.2.1（Apple Silicon `arm64`，Antigravity `2.38.0`）上基于 `v1.0.2` 修复基线与 `v1.0.3` 候选包完成真机验证. 本次正式版发布后将继续使用公开 `v1.0.3` 资产包做收口复验.

</details>

<details id="v103-en">
<summary><b>English</b></summary>

### Dark & Light Opening Matrix and Full-Window Thinking Aurora

- Added dark and light opening dot-matrix animations with smooth settle into the host surface. Trigger mode supports cold launch only or cold launch plus every new session without replaying on history switches, settings navigation, or back navigation.
- Added full-window immersive thinking aurora covering the topbar, composer, messages, and expanded sidebars while keeping text and controls legible. Supports first-turn-only or every-turn thinking modes, three duration presets, and immediate native surface restoration with idle frame stop when thinking ends, aborts, or navigates away.
- Fixed the residual dark band above the composer and black flash on newly created empty sessions.

### Typing Prediction Glow, Live Preview Cards & Model Comparison

- Rebuilt typing prediction soft glow and 1px parallel hairline rays with improved light-theme Google four-color visibility and full-page settings/plugins bleed protection.
- Added sticky live preview cards to Dynamic Background and Typing Prediction FX settings and aligned light-theme preview card surface tokens for crisp header contrast.
- Smoothed Model Comparison dual-handle date sliders and preset switching, removed stray click focus rings, moved the 14-perspective Deep Dive Lab to the top, and refined empty-state wording.

### macOS Compatibility, No-TUN & Account Switching Fixes

- Replaced 7 undefined `callLiveHttpRoute` calls in the renderer with `postLiveHttpEndpoint` and aligned `live-host.js` route allowlists, restoring light-theme host sync, Markdown/HTML session export, Finder file reveal, and host-guard queries in live mode.
- Fixed `--force-mac-asar` install and restore `codesign` verification failures caused by sealing `app.asar.lock` inside `.app/Contents/Resources/` by moving lock and temporary files outside the app bundle.
- Fixed live-host same-PID 120s false account-switch rollback, split active badges, and misleading verified-done modal headers when manual restart is required. Added multi-path `state.vscdb` probing for macOS `2.38.0`.
- Restored macOS No-TUN live toggle feedback and `Antigravity (No-TUN).app` generation via `proxy:launcher`, restored Dock-pinnable `launcher:install` / `status` / `remove` / `run` commands, added `launchd bootout` wait and `EIO` retry in `autostart`, added missing-CDP hints in `watch --persistent`, added `~/.local/bin/node` fallback, deduplicated `#ag-sidebar-insights-btn`, and localized `install-cli` terminal hints by platform.

### Mainline Integration & Contributors

- Preserved `origin/main` updates including PR #199 cross-project personal reply instructions, PR #200 tightened dark composer halo, and 20-language README promo asset links.
- Thanks to [@NUTTCHGROUP](https://github.com/NUTTCHGROUP) (`GigabyteZhang`) for [PR #199](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/199) and [PR #200](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/200).
- Antigravity UI localization is based on Antigravity-Chinese-Localization. Thanks to aabbWei and the antigravity-cn-community contributors.

### Verification Scope

- **Windows**: Opening matrix, full-window thinking aurora, composer band fix, typing prediction glow, model comparison, 20-locale checks, full test suite, and 6-platform local packaging were verified on Windows 11 (Antigravity `2.38.0`).
- **macOS**: All macOS fixes were verified on physical macOS 27.2.1 (`arm64`, Antigravity `2.38.0`) against the `v1.0.2` verified baseline and `v1.0.3` RC archive, with follow-up verification scheduled against the published `v1.0.3` Release assets.

</details>
