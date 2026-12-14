# v1.0.32

**简体中文** · [English](#v1032-en)

<details open>
<summary><b>简体中文</b></summary>

### 本次提供以下安装包

- **插件版** `antigravity-context-viewer_1.0.32_plugin.zip`. 跨平台通用, 解压后目录名为 `context-viewer`, 放入 `~/.gemini/config/plugins/` 后在 Antigravity 左侧 Customizations / Plugins 中启用即可.
- **旧版自动更新兼容包** `antigravity-context-viewer_1.0.32_native-plugin.zip`. 供留在 `context-meter` 文件夹的旧版插件应用内自动更新使用, 手动下载插件版请优先选择上方的 `_plugin.zip`.
- **标准版** `antigravity-context-viewer_1.0.32_<os>_<arch>.zip`. 保持原有安装与使用方式.
- **VS Code 扩展包** `antigravity-context-viewer_1.0.32.vsix`. 供 Visual Studio Code 通过 `code --install-extension` 或从 VSIX 安装使用, 并写入同一份 `checksums.txt`.

### 主要更新

- **彻底根治完整工作台顶部被宿主标题栏遮挡, 底部漏原生聊天与无法切去其他视图卡死 Bug**. 将四界面条的 `studio` (`完整工作台`) 正式纳入四界面统一状态机, 保留进入前用户原有停靠偏好 (`popover` / `aux`), 激活 `studio` 时同步高亮页签并原地保活隐藏底层 `conversation-view`. 全面重构 `page` / `studio` 舞台几何定位, 以精确 `fixed` 舞台紧贴四界面条下沿并严丝合缝铺满至会话底边, 与 44px 宿主标题栏保持 0px 重叠, 顶排 `复制交接词` 等按钮完整无削头, 四界面条 0px 跳动. 从 `完整工作台` 点击 `时间线`, `请求流谱`, `上下文解剖`, `编队` 或 `对话` 时立即干净退出完整工作台并无缝切换, 切回 `对话` 原位保留 `scrollTop`.
- **彻底根治切换预设 (`核心三视图` / `执行排障` / `成本与耗时`) 无限抽搐死循环**. 为 `#panel` 启用 `scrollbar-gutter: stable` 锁定滚动条槽宽, 在 `layout()` 中精确扣除 `#fsp-stage` 上下内边距与安全余量避免 `核心三视图` 出现假滚动条. 修正 `computeOverviewRequiredMinH(w)` 在 920px 处的反单调跳涨, 为 600px / 920px / 1120px / 1200px 全断点补齐 ±16px 迟滞保护 (`Hysteresis`). 统一 `setupSelfResizeObserver` 的 `stage.clientWidth` 盒模型口径并加入 250ms 乒乓振荡阻尼熔断器, 同时移除 `auxHeaderResizeObs` 对 `fspRoot` 的无意义交叉监听, 彻底阻断双环路重排死循环.
- **重构 620px 窄分屏详情抽屉与卡片防裁切**. 窄屏 `fsp-float` 抽屉自适应钳制宽度至约 58% (`[268px, 400px]`), 新增深浅主题适配的半透明毛玻璃背板遮罩 (`#fsp-drawer-backdrop`) 支持点击空白或按 `Esc` 一键关闭. 补齐 `token-breakdown` / `overview-kpi` / `request-cost` 紧凑高度下的标签切换与内部滚动保护, 自动清理跨会话僵尸 `req` 筛选, 并修复分层趋势图在分类审计未就绪时主图区空白的隐蔽缺陷.
- **单请求 `1R` 图表空态与顶栏排版协调升级**. 单请求态 `上下文趋势` 仅绘唯一居中 `R1` 标签并增加柔和水平参考基线带, `请求明细` 迷你图增加水平虚线导轨与紧凑数值摘要. 统一预设顶栏 6px 圆角, 22px 按钮高度, 精准 `cubic-bezier(0.23, 1, 0.32, 1)` 过渡与 `:active` `scale(0.97)` 按压反馈, 切至非全景预设时自动收起冗余引导横幅.
- **新增真机级无头 Chromium 全场景回归测试**. 新增 `tests/meter-v1032-fsp-fourviews-geometry-and-noflicker-browser.test.js` 并接入 `npm test`, 覆盖宽屏与 920px / 620px / 600px 分屏临界断点, 40R 与 1R 会话, 深浅双主题与全页签往返点击硬断言.

### 致谢

- Antigravity 界面汉化基于 Antigravity-Chinese-Localization. 感谢 aabbWei 与 antigravity-cn-community 贡献者.

</details>

<details id="v1032-en">
<summary><b>English</b></summary>

### Included Packages

- **Plugin Edition** `antigravity-context-viewer_1.0.32_plugin.zip`. Cross-platform bundle extracting to `context-viewer/` inside `~/.gemini/config/plugins/` and activating from Antigravity Customizations / Plugins.
- **Legacy Auto-Update Compatibility Bundle** `antigravity-context-viewer_1.0.32_native-plugin.zip`. Used for in-app auto-updates from older plugin installs remaining in the `context-meter` folder. For manual downloads, choose `_plugin.zip` above.
- **Standard Edition** `antigravity-context-viewer_1.0.32_<os>_<arch>.zip`. Preserves the standard installation flow.
- **VS Code Extension** `antigravity-context-viewer_1.0.32.vsix`. Installable in Visual Studio Code via `code --install-extension` or Install from VSIX, included in `checksums.txt`.

### Highlights

- **Fix Full Session Workbench top clipping, bottom native chat leak, and tab-switch soft lock**. Integrates `studio` into the unified four-views state machine while preserving the user's prior dock preference (`popover` / `aux`). Replaces flow-pushing `page` mounting with exact fixed stage geometry aligned directly below the four-views rail down to the conversation bottom with 0px header overlap, 0px rail jump, and in-place hidden `conversation-view`. Switching from `studio` to `trace`, `stream`, `context`, `collab`, or `chat` now exits cleanly and restores `scrollTop` on return to `chat`.
- **Eliminate infinite layout flicker loop across preset switches**. Locks scrollbar width via `scrollbar-gutter: stable`, subtracts exact `#fsp-stage` vertical padding in `layout()` so `triad` fits cleanly in one viewport, fixes the non-monotonic `computeOverviewRequiredMinH(w)` jump at 920px, adds ±16px hysteresis across 600/920/1120/1200px breakpoints, aligns `setupSelfResizeObserver` to `stage.clientWidth` with a 250ms ping-pong oscillation circuit breaker, and decouples `auxHeaderResizeObs` from `fspRoot`.
- **Upgrade narrow-split detail drawer and card overflow safety**. Clamps `fsp-float` drawer width adaptively to ~58% (`[268px, 400px]`) with a blurred scrim backdrop (`#fsp-drawer-backdrop`) supporting click-outside and `Esc` dismissal. Prevents vertical text clipping in compact cards, prunes stale cross-session `req` filters on ledger updates, and falls back layered trend charts cleanly when category tokens are all zero.
- **Refine 1R single-request charts and preset header bar polish**. Removes duplicate `R1 ... R1` axis labels on single-request trend charts, adds reference guide bands and compact summaries to single-request `reqpulse`, unifies 6px radius / 22px height / `cubic-bezier(0.23, 1, 0.32, 1)` press feedback across header controls, and auto-hides the redundant guide banner on non-panorama presets.
- **Add full-scene headless Chromium regression coverage**. Adds `tests/meter-v1032-fsp-fourviews-geometry-and-noflicker-browser.test.js` wired into `npm test`, asserting geometry, 0-flicker convergence across wide/920px/600px widths, 620px drawer backdrop dismissal, 1R rendering, and light/dark round-trip tab switching.

### Credits

- Antigravity UI localization is based on Antigravity-Chinese-Localization. Thanks to aabbWei and antigravity-cn-community contributors.

</details>
