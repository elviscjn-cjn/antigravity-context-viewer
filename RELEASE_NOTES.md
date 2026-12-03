# v0.9.7

**简体中文** · [English](#v097-en)

<details open>
<summary><b>简体中文</b></summary>

### 导航、用量子页与侧栏入口修复

- 修复设置弹窗未打开时点击「插件设置」停留在宿主通用页的问题, 改为异步轮询并在设置弹窗出现后一次直达 Context Meter 设置页 ([PR #183](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/183)).
- 修复从快捷入口点击「实时请求」「模型分布」「费用」时个人用量子页路由丢失的问题, 转发目标 `subtab` 并在普通用量统计入口自动回到 Token 概览页 ([PR #183](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/183)).
- 修复左侧栏「详细上下文」入口在自定义扩展锚点尚未渲染时误插进项目标题水平行并造成挤压的问题, 回退挂载时独占一行并在正式锚点出现后自动归位 ([PR #183](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/183)).

感谢贡献者 [@mbzmr](https://github.com/mbzmr) 提交并定位本次修复.

Antigravity 界面汉化基于 Antigravity-Chinese-Localization. 感谢 aabbWei 与 antigravity-cn-community 贡献者.

</details>

<details id="v097-en">
<summary><b>English</b></summary>

### Settings Navigation, Usage Subtab Routing & Sidebar Mount Fixes

- Fixed clicking Plugin Settings while the host settings dialog is closed landing on the generic settings page by polling until the modal mounts and switching directly to Context Meter ([PR #183](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/183)).
- Fixed shortcut entries for Live Requests, Model Breakdown, and Cost losing their target usage subtab by forwarding `subtab` and resetting normal Token stats entries back to the tokens subtab ([PR #183](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/183)).
- Fixed the sidebar Context Details button being inserted inside the horizontal Projects header row during fallback mount; it now occupies its own row and relocates automatically once the primary anchor appears ([PR #183](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/183)).

Thanks to [@mbzmr](https://github.com/mbzmr) for contributing these fixes.

Antigravity UI localization is based on Antigravity-Chinese-Localization. Thanks to aabbWei and the antigravity-cn-community contributors.

</details>
