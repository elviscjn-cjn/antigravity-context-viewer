# v1.0.1

**简体中文** · [English](#v101-en)

<details open>
<summary><b>简体中文</b></summary>

### 面板语言重启持久化与多语言设置行排版修复

- 调整面板语言冷启动恢复顺序，优先读取磁盘持久化配置 `window.__AGContextMeterSettings`，避免客户端重启切换端口后被旧端口 `localStorage` 覆盖上次选择的语言.
- 切换面板语言时同步更新本地语言快照并在 UI 刷新前发起持久化保存，同时为 `getPluginSettings` / `savePluginSettings` 补齐 `settingsPath` 隔离支持.
- 优化设置页行容器在长文案语言下的自适应换行与最小可读宽度，避免右侧控件挤压左侧标题，并修复处于 `hidden` 状态的自定义颜色项仍被弹性布局显示的问题.

### Antigravity 2.38.0 右侧辅助栏与四视角栏兼容修复

- 适配 Antigravity 2.38.0 右侧辅助栏三层滑动分栏结构，修复拖宽右栏、切换页签、最大化与还原过程中出现的右侧黑块、半屏锁死及双输入框重叠问题，并在内置浏览器原生视图与普通页签中完成实机核验 ([PR #196](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/196) · [Issue #195](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/195)).
- 修复从已有会话切回「新建会话」首页（含 Obsidian Prism Studio 布局）时顶部四视角栏未及时卸载遮挡首页的问题，同时区分分隔条拖拽瞬态避免会话页闪烁；打开右侧概览面板时自动收缩四视角栏右缘留出间距，返回会话后恢复单次挂载 ([Issue #192](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/192)).

### 账号重新授权分流与 20 语言错误文案对齐

- 导入的企业账号即使在初始阶段被推断为默认 OAuth 客户端，在未验证前遇到授权拒绝时也会继续尝试企业客户端；已验证绑定遇到 `invalid_grant` 则立即停止回退并保留原始原因，不把 `429` / `503` / 超时等普通网络或服务异常误判为授权失效 ([PR #191](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/191)).
- 将后端错误与重新授权提示适配至全部 20 种面板语言，修正非中文语言下回落至繁体中文的问题.

### 大体积账本流式读写与增量写入优化

- 针对百 MB 级 `pricing_ledger_v1.json` 账本新增流式读取与分块原子写盘机制，并用 `(mtimeMs, size, ino)` 校验复用缓存与写时增量追踪替代全量拷贝和全量分片重写，在保持既有 JSON 格式与全量历史记录不变的前提下显著降低内存峰值与并发写锁等待 ([Issue #193](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/193)).
- 说明：该优化已在 Windows 约 106.7 MB / 7.2 万条记录的合成账本中验证内存与锁等待降幅；原报告的 Linux 实机环境闪退表现仍欢迎在更新后继续反馈.

### 贡献者致谢

- 感谢 [@wenbaolu6666-design](https://github.com/wenbaolu6666-design) (PR #196 / Issue #195)、[@rikfish163-rgb](https://github.com/rikfish163-rgb) (PR #191)、[@awasllll0317](https://github.com/awasllll0317) (Issue #192) 与 [@EucalyZ](https://github.com/EucalyZ) (Issue #193) 的代码提交与问题定位.
- Antigravity 界面汉化基于 Antigravity-Chinese-Localization. 感谢 aabbWei 与 antigravity-cn-community 贡献者.

</details>

<details id="v101-en">
<summary><b>English</b></summary>

### Panel Language Persistence & Multilingual Settings Layout Fixes

- Prioritized the persisted on-disk settings snapshot (`window.__AGContextMeterSettings`) over `localStorage` during cold startup so restarting the client on a new port does not revert the saved panel language.
- Synced the in-memory and local language snapshots ahead of UI updates when changing panel language, and added `settingsPath` isolation support in `getPluginSettings` / `savePluginSettings`.
- Allowed settings rows to wrap cleanly with a minimum readable title width for long-label languages, and enforced `display: none !important` on hidden custom color items.

### Antigravity 2.38.0 Aux Sidebar & Four-Views Bar Fixes

- Adapted to Antigravity 2.38.0's three-layer sliding auxiliary split structure to fix right-side voids, half-screen lockups, and duplicate composer overlaps when widening, switching tabs, maximizing, or restoring across regular tabs and the native built-in browser view ([PR #196](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/196) · [Issue #195](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/195)).
- Unmounted the top four-views bar immediately when returning from a session to the New Conversation home page (including Obsidian Prism Studio layout) without causing flicker during active splitter drags, and trimmed the right edge of the bar to avoid overlapping the right overview panel ([Issue #192](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/192)).

### OAuth Re-Auth Routing & 20-Language Error Messages

- Retained OAuth client fallback for inferred enterprise account bindings until verified, stopped fallback immediately on verified `invalid_grant` failures, and kept `429` / `503` / network timeout errors separate from re-authorization prompts ([PR #191](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/191)).
- Aligned backend re-auth and error translations across all 20 panel languages so non-Chinese locales no longer fall back to Traditional Chinese text.

### Streaming I/O & Incremental Writes for Large Ledgers

- Added streaming JSON reader and chunked atomic writer for multi-hundred-MB `pricing_ledger_v1.json` files, along with `(mtimeMs, size, ino)` cache reuse and incremental write-time copy-on-write tracking, reducing peak memory usage and concurrent write-lock wait times without truncating history or changing the ledger schema ([Issue #193](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/193)).
- Note: Memory and lock-wait reductions were measured on a synthetic ~106.7 MB / 72k-record ledger on Windows; feedback from Linux environments reported in Issue #193 remains welcome.

### Contributors

- Thanks to [@wenbaolu6666-design](https://github.com/wenbaolu6666-design) (PR #196 / Issue #195), [@rikfish163-rgb](https://github.com/rikfish163-rgb) (PR #191), [@awasllll0317](https://github.com/awasllll0317) (Issue #192), and [@EucalyZ](https://github.com/EucalyZ) (Issue #193).
- Antigravity UI localization is based on Antigravity-Chinese-Localization. Thanks to aabbWei and the antigravity-cn-community contributors.

</details>
